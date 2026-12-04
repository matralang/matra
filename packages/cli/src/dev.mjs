import { realpathSync, unwatchFile, watch, watchFile } from "node:fs"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { join, relative, resolve, sep } from "node:path"
import { buildSitePreview } from "@matra/site-generation"
import mime from "mime-types"
import { buildProject } from "./project.mjs"

const assets = [
  ["index.html", "text/html; charset=utf-8"],
  ["matra.css", "text/css; charset=utf-8"],
  ["matra.css.LICENSE", "text/plain; charset=utf-8"],
]

export async function startDev(
  directory,
  { port = 3000, site = false, onBuild = console.log, onError = console.error } = {},
) {
  const root = resolve(directory)
  let snapshot
  let routes = new Set()
  let basePath = ""
  let fallback
  let failure
  let timer
  let building
  let pending = false
  let closed = false
  const watched = new Set()
  const directories = new Map()

  function fileChanged(current, previous) {
    if (current.nlink || previous.nlink) schedule()
  }

  function watchPath(path) {
    if (watched.has(path)) return
    watchFile(path, { interval: 200 }, fileChanged)
    watched.add(path)
  }

  async function refreshSite() {
    const filesSeen = new Set()
    const dirsSeen = new Set()
    const result = await buildSitePreview(root, (path, directory) => {
      if (!directory) {
        filesSeen.add(path)
        watchPath(path)
      } else if (!dirsSeen.has(path)) {
        dirsSeen.add(path)
        // Windowsでは8.3形式のパスを渡すと、長い通知パスとの比較でlibuvが異常終了する。
        const directoryPath = process.platform === "win32" ? realpathSync.native(path) : path
        const watcher = watch(directoryPath, schedule)
        watcher.on("error", onError)
        // ディレクトリ自体が置き換わった場合も新しい inode を監視する。
        directories.get(path)?.close()
        directories.set(path, watcher)
      }
    })
    for (const path of watched) {
      if (filesSeen.has(path)) continue
      unwatchFile(path, fileChanged)
      watched.delete(path)
    }
    for (const [path, watcher] of directories) {
      if (dirsSeen.has(path)) continue
      watcher.close()
      directories.delete(path)
    }
    const entries = new Map()
    for (const path of result.files) {
      const url = `${result.basePath}/${relative(result.outputDirectory, path).split(sep).join("/")}`
      const type = mime.lookup(path)
      entries.set(url, {
        type: type ? mime.contentType(type) : "application/octet-stream",
        body: await readFile(path),
      })
    }
    for (const [route, path] of result.routes) {
      entries.set(
        result.basePath + route,
        entries.get(`${result.basePath}/${path.split(sep).join("/")}`),
      )
    }
    snapshot = entries
    routes = new Set([...result.routes.keys()].map(route => result.basePath + route))
    basePath = result.basePath
    fallback = result.notFound ? entries.get(`${basePath}/404.html`) : undefined
    failure = undefined
    onBuild(`Generated ${result.files.length} site file(s)`)
  }

  async function refresh() {
    if (site) return refreshSite()
    const output = await buildProject(root)
    const entries = await Promise.all(
      assets.map(async ([name, type]) => [
        `/${name}`,
        { type, body: await readFile(join(root, "dist", name)) },
      ]),
    )
    snapshot = new Map(entries)
    failure = undefined
    onBuild(`Generated: ${output}`)
  }

  async function rebuild() {
    pending = false
    try {
      await refresh()
    } catch (error) {
      failure = `${error.code ? `${error.code}: ` : ""}${error.message}`
      onError(`Build failed: ${failure}\nWaiting for changes.`)
    }
  }

  function schedule() {
    if (closed) return
    pending = true
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (building) return
      building = rebuild().finally(() => {
        building = undefined
        if (pending && !closed) schedule()
      })
    }, 100)
  }

  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store")
    response.setHeader("X-Content-Type-Options", "nosniff")
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" })
      response.end()
      return
    }
    const [url] = request.url.split("?")
    let path
    try {
      path = site ? decodeURIComponent(url) : url
    } catch (error) {
      if (!(error instanceof URIError)) throw error
      response.writeHead(400)
      response.end()
      return
    }
    const asset = snapshot?.get(!site && path === "/" ? "/index.html" : path)
    if (site && !failure && !asset && snapshot?.has(`${path}/`)) {
      response.writeHead(308, { Location: `${url}/${request.url.slice(url.length)}` })
      response.end()
      return
    }
    if (
      site &&
      !failure &&
      !asset &&
      url.endsWith("/") &&
      path.length > 1 &&
      routes.has(path.slice(0, -1))
    ) {
      response.writeHead(301, { Location: `${url.slice(0, -1)}${request.url.slice(url.length)}` })
      response.end()
      return
    }
    const status = failure ? 503 : !asset ? 404 : 200
    const content = asset ?? fallback
    const body = status === 503 ? `Build failed: ${failure}\n` : (content?.body ?? "Not found\n")
    response.writeHead(status, {
      "Content-Type": status !== 503 && content ? content.type : "text/plain; charset=utf-8",
    })
    response.end(request.method === "HEAD" ? undefined : body)
  })

  if (!site)
    for (const name of ["index.md", "matra.css", "matra.css.LICENSE"]) watchPath(join(root, name))

  async function close() {
    closed = true
    clearTimeout(timer)
    if (building) await building
    for (const path of watched) unwatchFile(path, fileChanged)
    for (const watcher of directories.values()) watcher.close()
    if (server.listening) {
      await new Promise((resolveClose, reject) => {
        server.close(error => (error ? reject(error) : resolveClose()))
        server.closeAllConnections()
      })
    }
  }

  try {
    building = refresh()
    try {
      await building
    } finally {
      building = undefined
    }
    if (pending) schedule()
    await new Promise((resolveListen, reject) => {
      server.once("error", reject)
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject)
        resolveListen()
      })
    })
  } catch (error) {
    await close()
    throw error
  }
  server.on("error", onError)
  return { url: `http://127.0.0.1:${server.address().port}${basePath}/`, close }
}

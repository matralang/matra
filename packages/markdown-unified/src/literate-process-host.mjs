import { spawn } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { readExecutionLimits } from "./literate-isolation.mjs"

function runtimeReads(descriptors) {
  const allowed = new Set(),
    visited = new Set()
  const visit = entry => {
    let root = realpathSync(entry)
    if (!existsSync(join(root, "package.json"))) root = dirname(root)
    while (!existsSync(join(root, "package.json"))) {
      const parent = dirname(root)
      if (parent === root) throw new Error("Runtime module has no package manifest")
      root = parent
    }
    root = realpathSync(root)
    if (visited.has(root)) return
    visited.add(root)
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
    allowed.add(join(root, "package.json"))
    if (root.includes(`${sep}node_modules${sep}`)) allowed.add(root)
    else {
      if (!Array.isArray(manifest.files))
        throw new Error("Runtime packages must declare distributed files")
      for (const path of manifest.files) {
        if (isAbsolute(path) || path.split(/[\\/]/).includes("..") || /[*?{}]/.test(path))
          throw new Error("Unsupported runtime package file pattern")
        allowed.add(join(root, path))
      }
    }
    const require = createRequire(join(root, "package.json"))
    for (const name of Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
    })) {
      const directory = require.resolve
        .paths(name)
        ?.map(path => join(path, name))
        .find(path => existsSync(join(path, "package.json")))
      if (!directory) {
        if (Object.hasOwn(manifest.optionalDependencies ?? {}, name)) continue
        throw new Error(`Runtime dependency is missing: ${name}`)
      }
      allowed.add(directory)
      visit(directory)
    }
  }
  visit(fileURLToPath(import.meta.url))
  for (const descriptor of descriptors.filter(Boolean)) visit(fileURLToPath(descriptor.module))
  if ([...allowed].some(path => /[*,?{}]/.test(path)))
    throw new Error("Runtime paths with permission metacharacters are unsupported")
  return [...allowed]
}

function descriptor(adapter) {
  const value = adapter?.worker
  if (!value || typeof value.module !== "string" || typeof value.factory !== "string")
    return undefined
  try {
    if (new URL(value.module).protocol !== "file:") return undefined
  } catch {
    return undefined
  }
  return { module: value.module, factory: value.factory }
}

export async function runInProcess(index, options, makeError) {
  const limits = { rssMb: 512, ...readExecutionLimits(options.limits) }
  if (
    !process.allowedNodeEnvironmentFlags.has("--allow-net") ||
    typeof index.code.createHostBroker !== "function"
  )
    throw makeError(
      "UNSUPPORTED_CAPABILITIES",
      "This profile requires Node network permissions and a capability-aware code adapter",
    )
  const code = descriptor(index.code),
    math = index.math ? descriptor(index.math) : undefined
  if (!code || (index.math && !math))
    throw makeError("UNSUPPORTED_CAPABILITIES", "This profile requires adapter Worker descriptors")
  const signal = options.signal
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TypeError("signal must be an AbortSignal")
  if (signal?.aborted) throw makeError("CANCELLED", "Execution was cancelled")
  const cancellation = new AbortController()
  const broker = await index.code.createHostBroker(
    options.capabilities === undefined ? {} : options.capabilities,
    cancellation.signal,
  )
  let paths
  try {
    paths = runtimeReads([code, math])
  } catch (error) {
    throw makeError("UNSUPPORTED_CAPABILITIES", error.message)
  }
  // OSが必要とする環境だけを渡し、認証情報やNode起動設定を引き継がない。
  const env = {
    NODE_OPTIONS: "",
    ...(process.platform === "win32"
      ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
      : {}),
  }
  const started = performance.now()
  const child = spawn(
    process.execPath,
    [
      "--permission",
      "--allow-worker",
      ...paths.map(path => `--allow-fs-read=${path}`),
      fileURLToPath(new URL("./literate-process.mjs", import.meta.url)),
    ],
    {
      cwd: tmpdir(),
      env,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    },
  )
  child.stdout.resume()
  let stderr = ""
  child.stderr.on("data", chunk => {
    stderr = (stderr + chunk.toString()).slice(-16384)
  })
  const closed = new Promise(resolve => child.once("close", resolve))
  let timer,
    abort,
    progress,
    settled = false
  const send = message => {
    if (!settled && child.connected) child.send(message, () => {})
  }
  try {
    return await new Promise((resolve, reject) => {
      const finish = (error, result) => {
        if (settled) return
        settled = true
        if (error) reject(error)
        else resolve(result)
      }
      timer = setTimeout(
        () =>
          finish(makeError("LIMIT_TIME", `Execution exceeded ${limits.timeoutMs} ms`, progress)),
        Math.max(0, limits.timeoutMs - (performance.now() - started)),
      )
      abort = () => finish(makeError("CANCELLED", "Execution was cancelled", progress))
      signal?.addEventListener("abort", abort, { once: true })
      if (signal?.aborted) abort()
      child.once("error", error => finish(makeError("PROCESS_FAILURE", error.message, progress)))
      child.once("exit", (code, signal) =>
        finish(
          makeError(
            "PROCESS_FAILURE",
            `Execution process exited without a result (${signal ?? code}): ${stderr}`,
            progress,
          ),
        ),
      )
      child.on("message", message => {
        if (settled) return
        if (message.type === "progress") progress = message.progress
        else if (message.type === "capability") {
          void broker.call(message.method, message.args).then(
            value => send({ type: "capabilityResult", id: message.id, record: { value } }),
            error =>
              send({
                type: "capabilityResult",
                id: message.id,
                record: {
                  error: {
                    code: error.code ?? "CAPABILITY_IO",
                    capability: error.capability,
                    message: error.message,
                  },
                },
              }),
          )
        } else if (message.type === "result") finish(undefined, message.result)
        else if (message.type === "error")
          finish(makeError(message.code, message.message, progress, message.diagnostics))
      })
      send({
        type: "start",
        data: { source: index.source, id: index.id, document: index.document, code, math, limits },
      })
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener("abort", abort)
    cancellation.abort()
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
    await closed
  }
}

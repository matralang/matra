import { randomUUID } from "node:crypto"
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises"
import { createRequire } from "node:module"
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { types } from "node:util"
import { Worker } from "node:worker_threads"
import { evaluateStatic, isMatraAST, parse, staticValueToAST } from "@matra/core"
import {
  buildLiterate,
  buildMatraComponent,
  buildMatraProgram,
  runLiterate,
} from "@matra/core/experimental/literate"
import { toHTML } from "@matra/html"
import { load as loadYaml } from "js-yaml"
import { isSafeMarkdownUrl, markdownToNodes } from "./markdown.mjs"

const CONFIG_NAMES = ["matra.site.yaml", "matra.site.json", "matra.site.matra"]
const SITE_KEYS = new Set(["route", "layout", "data"])
const OUTPUT_MANIFEST = ".matra-site-manifest.json"

export async function renderLiterateDocument(markdown, options = {}) {
  const bundle = await buildLiterate(markdown, {
    document: options.document,
    moduleRoot: options.moduleRoot,
  })
  const value = await runLiterate(bundle, {
    globals: options.globals,
    moduleRoot: options.moduleRoot,
    components: options.components,
  })
  return staticValueToAST(value)
}

export async function buildSite(directory) {
  return (await buildSitePreview(directory)).files
}

export async function buildSitePreview(directory, onInputs) {
  const root = resolve(directory)
  for (const name of CONFIG_NAMES) onInputs?.(join(root, name))
  const config = await readConfig(root)
  const settings = normalizeSettings(config, root)
  if (settings.hooks) return buildSiteInWorker(root, onInputs)
  return buildSiteInProcess(root, onInputs, config, settings)
}

export async function buildSiteInProcess(root, onInputs, config, settings) {
  config ??= await readConfig(root)
  settings ??= normalizeSettings(config, root)
  const site = await loadSite(root, onInputs, config, settings)
  const components = []
  if (settings.componentsDirectory) {
    for (const path of await walkFiles(settings.componentsDirectory, settings.observeDirectory)) {
      if (!path.endsWith(".matra")) continue
      components.push({
        source: await readFile(path, "utf8"),
        document: relative(root, path).split(sep).join("/"),
      })
    }
  }
  let templates = new Map()
  let hookAssets = []
  if (settings.hooks) {
    const hooks = await loadHooks(root, settings, onInputs)
    if (hooks.markdown) {
      if (settings.markdown) {
        throw new Error("site.markdown cannot be combined with the markdown hook")
      }
      settings.markdown = hooks.markdown
      settings.markdownLabel = `markdown hook (${settings.hooks.module})`
    }
    if (hooks.pages) {
      let registrations
      try {
        registrations = await hooks.pages({ root })
      } catch (error) {
        throw new Error(
          `pages hook (${settings.hooks.module}): ${error?.message ?? String(error)}`,
          {
            cause: error,
          },
        )
      }
      let direct
      try {
        assertPlainData(registrations, "pages hook result")
        const returned = Array.isArray(registrations) ? { pages: registrations } : registrations
        if (!isRecord(returned)) throw new TypeError("pages hook must return an array or object")
        rejectUnknownKeys(returned, new Set(["pages", "templates", "data"]), "pages hook result")
        if (returned.data !== undefined) {
          if (!isRecord(returned.data)) throw new TypeError("pages hook data must be an object")
          settings.data = { ...structuredClone(returned.data), ...settings.data }
        }
        direct = normalizeDirectSite(
          {
            root,
            output: relative(root, settings.outputDirectory),
            format: settings.format,
            defaultLayout: settings.defaultLayout,
            pages: returned.pages,
            ...(returned.templates === undefined ? {} : { templates: returned.templates }),
          },
          site.layouts,
        )
        sortAndValidateRoutes([...site.pages, ...direct.pages])
        const existing = [...site.documents, ...site.pages, ...site.layouts.values(), ...components]
        const existingPaths = new Set(
          existing.map(source => (source.path ?? resolve(root, source.document)).toLowerCase()),
        )
        for (const template of direct.templates.values()) {
          if (existingPaths.has(template.path.toLowerCase())) {
            throw new Error(`Template conflicts with a site input: ${template.document}`)
          }
        }
        await addDirectDocuments(direct.pages, site.documents, settings, [
          ...site.pages,
          ...site.layouts.values(),
          ...components,
          ...direct.templates.values(),
        ])
      } catch (error) {
        throw new Error(`pages hook (${settings.hooks.module}): ${error.message}`, { cause: error })
      }
      site.pages.push(...direct.pages)
      sortAndValidateRoutes(site.pages)
      templates = direct.templates
    }
    if (hooks.assets) hookAssets = await collectHookAssets(hooks.assets, root, settings, onInputs)
  }
  const result = await generateLoadedSite({ ...site, components, templates, hookAssets })
  return {
    ...result,
    outputDirectory: settings.outputDirectory,
    basePath: settings.basePath,
    notFound: settings.notFound,
  }
}

function buildSiteInWorker(root, onInputs) {
  return new Promise((resolveBuild, rejectBuild) => {
    const worker = new Worker(new URL("./site-worker.mjs", import.meta.url), {
      workerData: { root, observe: Boolean(onInputs) },
    })
    let settled = false
    worker.on("message", message => {
      if (message.type === "input") {
        const status = new Int32Array(message.status)
        try {
          onInputs?.(message.path, message.directory)
          Atomics.store(status, 0, 1)
        } catch (error) {
          Atomics.store(status, 0, 2)
          settled = true
          void worker.terminate()
          rejectBuild(error)
        } finally {
          Atomics.notify(status, 0)
        }
      } else if (message.type === "result") {
        settled = true
        worker.terminate().then(() => resolveBuild(message.result), rejectBuild)
      } else if (message.type === "error") {
        settled = true
        const error = new Error(message.message)
        if (message.code) error.code = message.code
        if (message.document) error.document = message.document
        worker.terminate().then(() => rejectBuild(error), rejectBuild)
      }
    })
    worker.on("error", error => {
      settled = true
      rejectBuild(error)
    })
    worker.on("exit", code => {
      if (!settled) rejectBuild(new Error(`Site build worker exited unexpectedly (code ${code})`))
    })
  })
}

async function loadHooks(root, settings, onInputs) {
  const { module, watch } = settings.hooks
  for (const path of [module, ...watch]) {
    const absolute = resolve(root, path)
    onInputs?.(absolute)
    assertInputOutputSeparation(absolute, settings.outputDirectory)
    await assertSafeHookPath(root, absolute)
    const info = await lstat(absolute)
    if (info.isDirectory()) {
      if (path === module) throw new Error(`Hook module must be a regular file: ${path}`)
      await walkFiles(absolute, settings.observeDirectory)
    } else if (!info.isFile()) {
      throw new Error(`Hook input must be a regular file or directory: ${path}`)
    }
  }
  let hooks
  try {
    hooks = await import(pathToFileURL(resolve(root, module)).href)
  } catch (error) {
    throw new Error(`hook module ${module}: ${error?.message ?? String(error)}`, { cause: error })
  }
  for (const name of ["pages", "markdown", "assets"]) {
    if (hooks[name] !== undefined && typeof hooks[name] !== "function") {
      throw new TypeError(`hook module ${module}: ${name} must be a function`)
    }
  }
  return hooks
}

async function collectHookAssets(hook, root, settings, onInputs) {
  try {
    const result = await hook({ root })
    if (types.isProxy(result) || !Array.isArray(result)) {
      throw new TypeError("assets must return an array")
    }
    const arrayDescriptors = Object.getOwnPropertyDescriptors(result)
    if (
      Reflect.ownKeys(arrayDescriptors).length !== result.length + 1 ||
      Object.keys(arrayDescriptors).some(key => key !== "length" && !/^(0|[1-9]\d*)$/.test(key))
    ) {
      throw new TypeError("assets must return a dense array without extra properties")
    }
    const entries = Array.from({ length: result.length }, (_, index) => {
      const descriptor = arrayDescriptors[index]
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError(`assets[${index}] must be a data property`)
      }
      const entry = descriptor.value
      const label = `assets[${index}]`
      if (types.isProxy(entry) || !isRecord(entry))
        throw new TypeError(`${label} must be an object`)
      const descriptors = Object.getOwnPropertyDescriptors(entry)
      const keys = Reflect.ownKeys(descriptors)
      for (const key of keys) {
        const property = descriptors[key]
        if (typeof key !== "string" || !property.enumerable || !Object.hasOwn(property, "value")) {
          throw new TypeError(`${label} must contain enumerable string-keyed data properties`)
        }
      }
      const values = Object.fromEntries(keys.map(key => [key, descriptors[key].value]))
      rejectUnknownKeys(values, new Set(["path", "source", "content"]), label)
      const safePath = (value, name) => {
        if (
          typeof value !== "string" ||
          value.includes("\\") ||
          value.split("/").some(part => !isSafeSegment(part))
        ) {
          throw new TypeError(`${label}.${name} must be a safe project-relative path`)
        }
        return value
      }
      const path = safePath(values.path, "path")
      if (Object.hasOwn(values, "source") === Object.hasOwn(values, "content")) {
        throw new TypeError(`${label} must specify exactly one of source or content`)
      }
      if (Object.hasOwn(values, "source")) {
        const source = resolve(root, safePath(values.source, "source"))
        assertInputOutputSeparation(source, settings.outputDirectory)
        return { output: join(...path.split("/")), source }
      }
      if (
        typeof values.content !== "string" &&
        (!(values.content instanceof Uint8Array) || types.isProxy(values.content))
      ) {
        throw new TypeError(`${label}.content must be a string or Uint8Array`)
      }
      return {
        output: join(...path.split("/")),
        content: typeof values.content === "string" ? values.content : Buffer.from(values.content),
      }
    })
    for (const entry of entries) {
      if (!entry.source) continue
      onInputs?.(entry.source)
      await assertSafeHookPath(root, entry.source)
      if (!(await lstat(entry.source)).isFile()) {
        throw new Error(`asset source must be a regular file: ${entry.source}`)
      }
      entry.content = await readFile(entry.source)
    }
    return entries
  } catch (error) {
    throw new Error(`assets hook (${settings.hooks.module}): ${error?.message ?? String(error)}`, {
      cause: error,
    })
  }
}

async function assertSafeHookPath(root, path) {
  let current = root
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    current = join(current, part)
    const info = await lstat(current)
    if (info.isSymbolicLink()) throw new Error(`Hook input must not contain a symlink: ${current}`)
  }
}

async function generateLoadedSite({
  root,
  settings,
  documents,
  layouts,
  pages,
  components,
  templates = new Map(),
  hookAssets = [],
}) {
  settings.components = []
  const names = new Set()
  for (const source of components) {
    const component = await buildMatraComponent(source.source, { document: source.document })
    warnDiscardedNodes(component.entry)
    if (source.name !== undefined && source.name !== component.name) {
      throw new Error(`${source.document}: component name must match '${source.name}'`)
    }
    const key = component.name.toLowerCase()
    if (names.has(key)) {
      throw new Error(`${source.document}: Duplicate component name: ${component.name}`)
    }
    names.add(key)
    settings.components.push(component)
  }
  const assets = [
    ...(settings.assetsDirectory
      ? await collectAssets(settings.assetsDirectory, "assets", settings.observeDirectory)
      : []),
    ...(settings.publicDirectory
      ? await collectAssets(settings.publicDirectory, "", settings.observeDirectory)
      : []),
    ...hookAssets,
  ]
  const outputPlan = planOutput(pages, assets, settings)
  settings.routes = new Map(pages.map(page => [page.path, page.route]))
  settings.routesByRoute = new Set(pages.map(page => page.route))
  settings.assetFiles = new Map()
  for (const asset of assets) {
    if (!asset.source) continue
    if (settings.assetFiles.has(asset.source)) {
      throw new Error(`Asset source is registered more than once: ${asset.source}`)
    }
    settings.assetFiles.set(asset.source, `/${asset.output.split(sep).join("/")}`)
  }
  settings.assetOutputs = new Set(assets.map(asset => `/${asset.output.split(sep).join("/")}`))
  await validateOutput(root, settings.outputDirectory, { files: [] })
  const transform =
    settings.markdown === "unified" ? await loadUnifiedPreset(root) : settings.markdown
  const pagesByPath = new Map(pages.map(page => [page.path, page]))
  settings.documents = []
  for (const document of documents) {
    const page = pagesByPath.get(document.path)
    const metadata =
      page && (transform || document.metadataIsData) ? page.data : metadataValues(document.metadata)
    const { content, data } = await convertMarkdown(document, page, settings, transform, metadata)
    if (page) {
      page.content = content
      page.data = { ...data, ...page.data }
    }
    if (settings.includeDocumentsInTemplates !== false) {
      settings.documents.push({
        id: document.id,
        path: document.id,
        route: page?.route ?? null,
        metadata: { ...data, ...metadata },
        content,
      })
    }
  }
  for (const template of [...layouts.values(), ...templates.values()]) {
    template.bundle = await buildTemplate(template, root)
  }
  for (const page of pages) {
    if (page.kind === "program") {
      page.bundle = page.template
        ? templates.get(page.template).bundle
        : await buildTemplate(page, root)
    }
  }

  const rendered = []
  for (const page of pages) {
    try {
      const content = await renderPage(page, settings)
      const document = page.layout
        ? await renderLayout(layouts.get(page.layout), content, page, settings)
        : content
      assertCompleteDocument(document, page.path)
      const html = `<!doctype html>\n${toHTML(document, { basePath: settings.basePath })}\n`
      rendered.push({ path: outputPlan.routes.get(page.route), content: html })
      if (page.route === settings.notFound && outputPlan.routes.get(page.route) !== "404.html") {
        rendered.push({ path: "404.html", content: html })
      }
    } catch (error) {
      error.message = `${page.document} (route ${page.route}): ${error.message}`
      throw error
    }
  }
  for (const asset of assets) rendered.push({ path: asset.output, content: asset.content })
  await publish(root, settings.outputDirectory, rendered)
  return {
    files: rendered.map(file => join(settings.outputDirectory, file.path)),
    routes: outputPlan.routes,
  }
}

async function buildTemplate(template, root) {
  const bundle =
    template.sourceKind === "matra"
      ? await buildMatraProgram(template.source, { document: template.document })
      : await buildLiterate(template.source, { document: template.document, moduleRoot: root })
  warnDiscardedNodes(bundle.entry)
  return bundle
}

function warnDiscardedNodes(entry) {
  if (!entry.source.includes("if")) return
  let syntax
  try {
    syntax = parse(entry.source)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    console.warn(`${entry.document}: template warning check unavailable: ${error.message}`)
    return
  }
  function visit(value) {
    if (!value || typeof value !== "object") return
    if (value.kind === "if") {
      for (const branch of [value.thenBody, value.elseBody]) {
        for (const statement of branch.slice(0, -1)) {
          if (statement.kind === "expression" && statement.expression.kind === "node") {
            console.warn(
              `${entry.document}: if branch discards <${statement.expression.tag}>. Return a List to emit multiple nodes.`,
            )
          }
        }
      }
    }
    Object.values(value).forEach(visit)
  }
  visit(syntax)
}

async function loadUnifiedPreset(root) {
  let path
  try {
    path = createRequire(join(root, "package.json")).resolve("@matra/markdown-unified")
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error
    throw new Error(
      "markdown: unified requires @matra/markdown-unified installed in the site project",
      { cause: error },
    )
  }
  const { createUnifiedMarkdown } = await import(pathToFileURL(path).href)
  return createUnifiedMarkdown()
}

async function convertMarkdown(document, page, settings, transform, metadata) {
  const path = relative(settings.root, document.path).split(sep).join("/")
  const firstLine = document.bodyLine
  const location = line =>
    `${path}:${firstLine + line - 1}${page ? ` (route ${page.route})` : ""}${settings.markdownLabel ? `: ${settings.markdownLabel}` : ""}`
  let result
  if (transform) {
    try {
      result = await transform({
        body: document.body,
        document: path,
        metadata: structuredClone(metadata),
      })
    } catch (error) {
      throw new Error(`${location(error?.line ?? 1)}: ${error?.message ?? String(error)}`, {
        cause: error,
      })
    }
    assertPlainData(result, `${location(1)}: Markdown transform result`)
    result = structuredClone(result)
  } else {
    result = markdownToNodes(document.body)
  }
  const { content, data = {} } = Array.isArray(result) ? { content: result } : (result ?? {})
  if (!Array.isArray(content) || !isRecord(data)) {
    throw new TypeError(
      `${location(1)}: expected Markdown nodes or { content: nodes, data?: object }`,
    )
  }
  function resolveNode(node, parentLine) {
    if (node === null || ["string", "number", "boolean"].includes(typeof node)) return node
    if (!isMatraAST(node))
      throw new TypeError(`${location(parentLine)}: invalid Markdown document node`)
    const line = node.position?.start?.line ?? parentLine
    if (!Number.isSafeInteger(line) || line < 1)
      throw new TypeError(`${location(parentLine)}: invalid Markdown node line`)
    const props = { ...node.props }
    for (const name of ["href", "src"]) {
      if (!Object.hasOwn(props, name)) continue
      const href = props[name]
      if (typeof href !== "string" || !isSafeMarkdownUrl(href)) {
        throw new TypeError(`${location(line)}: invalid Markdown ${name}: ${href}`)
      }
      if (page || transform) {
        props[name] = resolveMarkdownLink(
          href,
          name === "src" ? "image" : "link",
          document,
          settings,
          location(line),
        )
      }
    }
    return { tag: node.tag, props, children: node.children.map(child => resolveNode(child, line)) }
  }
  return { content: content.map(node => resolveNode(node, 1)), data }
}

export async function generateSite(options) {
  const site = normalizeDirectSite(options)
  const { root, settings } = site
  const info = await lstat(root)
  if (!info.isDirectory()) throw new Error(`Expected a project directory: ${root}`)
  for (const directory of [
    ...settings.documentDirectories,
    ...(settings.assetsDirectory ? [settings.assetsDirectory] : []),
    ...(settings.publicDirectory ? [settings.publicDirectory] : []),
  ]) {
    assertInputOutputSeparation(directory, settings.outputDirectory)
    await assertDirectory(root, directory)
  }
  const documents = await collectDocuments(root, settings)
  await addDirectDocuments(
    site.pages,
    documents,
    settings,
    [...site.layouts.values(), ...site.templates.values(), ...site.components],
    true,
  )
  return (await generateLoadedSite({ ...site, documents })).files
}

async function addDirectDocuments(
  pages,
  documents,
  settings,
  existingSources,
  checkAllSources = false,
) {
  const existingPaths = new Set(
    [...documents, ...existingSources]
      .filter(source => source.path || source.document)
      .map(source => (source.path ?? resolve(settings.root, source.document)).toLowerCase()),
  )
  for (const page of pages) {
    if (existingPaths.has(page.path.toLowerCase())) {
      throw new Error(`Collected document conflicts with a logical document: ${page.document}`)
    }
  }
  const logicalPaths = new Set(
    [...pages, ...(checkAllSources ? existingSources : [])].map(source =>
      source.path.toLowerCase(),
    ),
  )
  for (const document of documents) {
    if (logicalPaths.has(document.path.toLowerCase())) {
      throw new Error(`Collected document conflicts with a logical document: ${document.path}`)
    }
  }
  const ids = new Set(documents.map(document => document.id.toLowerCase()))
  for (const page of pages.filter(page => page.kind === "markdown")) {
    const id = page.document
    if (ids.has(id.toLowerCase())) throw new Error(`Duplicate document ID ignoring case: ${id}`)
    ids.add(id.toLowerCase())
    const parsed = settings.markdown
      ? parseFrontMatter(page.body, id, page.route)
      : { body: page.body, bodyLine: 1, metadata: {} }
    page.data = { ...parsed.metadata, ...page.data }
    documents.push({
      id,
      path: page.path,
      body: parsed.body,
      bodyLine: parsed.bodyLine,
      metadata: page.data,
      metadataIsData: true,
    })
  }
  documents.sort((left, right) => left.id.localeCompare(right.id, "en"))
}

function normalizeDirectSite(input, inheritedLayouts) {
  if (types.isProxy(input) || !isRecord(input))
    throw new TypeError("generateSite options must be an object")
  const descriptors = Object.getOwnPropertyDescriptors(input)
  const transform =
    descriptors.markdown?.enumerable && typeof descriptors.markdown.value === "function"
      ? descriptors.markdown.value
      : undefined
  if (transform) delete descriptors.markdown
  const data = Object.defineProperties({}, descriptors)
  assertPlainData(data, "generateSite options")
  const options = structuredClone(data)
  rejectUnknownKeys(
    options,
    new Set([
      "root",
      "output",
      "format",
      "assets",
      "publicDir",
      "notFound",
      "markdown",
      "basePath",
      "data",
      "defaultLayout",
      "pages",
      "layouts",
      "templates",
      "components",
      "documents",
      "includeDocumentsInTemplates",
    ]),
    "generateSite",
  )
  if (
    Object.hasOwn(options, "includeDocumentsInTemplates") &&
    typeof options.includeDocumentsInTemplates !== "boolean"
  ) {
    throw new TypeError("includeDocumentsInTemplates must be a boolean")
  }
  if (options.root !== undefined && (typeof options.root !== "string" || !options.root)) {
    throw new TypeError("root must be a non-empty path")
  }
  const root = resolve(options.root ?? process.cwd())
  const siteOptions = Object.fromEntries(
    [
      "output",
      "format",
      "assets",
      "publicDir",
      "notFound",
      "markdown",
      "basePath",
      "data",
      "defaultLayout",
      "documents",
    ]
      .filter(key => Object.hasOwn(options, key))
      .map(key => [key, options[key]]),
  )
  const settings = normalizeSettings({ version: 1, site: siteOptions }, root)
  settings.includeDocumentsInTemplates = options.includeDocumentsInTemplates ?? true
  if (transform) settings.markdown = transform
  if (settings.outputDirectory === root) throw new Error("site.output must not be the project root")
  const documentDirectories =
    typeof options.documents === "string" ? [options.documents] : (options.documents ?? [])
  settings.documentDirectories = [...new Set(documentDirectories.map(path => resolve(root, path)))]
  const documents = new Set()
  const sourceEntry = (entry, fallback, label) => {
    if (!isRecord(entry)) throw new TypeError(`${label} must be an object`)
    if (!Object.hasOwn(entry, "template") && typeof entry.source !== "string")
      throw new TypeError(`${label}.source must be a string`)
    const document = entry.document === undefined ? fallback : entry.document
    if (
      typeof document !== "string" ||
      !document ||
      isAbsolute(document) ||
      document.includes("\\") ||
      document.includes("%") ||
      document.split("/").some(part => !isSafeSegment(part))
    ) {
      throw new TypeError(`${label}.document must be a safe project-relative logical path`)
    }
    const key = document.toLowerCase()
    if (documents.has(key))
      throw new Error(`Duplicate logical document path ignoring case: ${document}`)
    documents.add(key)
    const path = resolve(root, document)
    assertInputOutputSeparation(path, settings.outputDirectory)
    return { source: entry.source, document, path, sourceKind: "matra" }
  }
  const namedSources = (entries, label) => {
    if (entries === undefined) return new Map()
    if (!isRecord(entries)) throw new TypeError(`${label} must be an object`)
    const names = new Set()
    return new Map(
      Object.entries(entries).map(([name, entry]) => {
        if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(name)) {
          throw new TypeError(`Invalid ${label} name: ${name}`)
        }
        if (names.has(name.toLowerCase())) throw new Error(`Duplicate ${label} name: ${name}`)
        names.add(name.toLowerCase())
        if (!isRecord(entry)) throw new TypeError(`${label}.${name} must be an object`)
        rejectUnknownKeys(entry, new Set(["source", "document"]), `${label}.${name}`)
        return [name, { ...sourceEntry(entry, `${label}/${name}.matra`, `${label}.${name}`), name }]
      }),
    )
  }
  const layouts = inheritedLayouts ?? namedSources(options.layouts, "layouts")
  const templates = namedSources(options.templates, "templates")
  selectedLayout(undefined, settings.defaultLayout, layouts, "defaultLayout")
  const components = [...namedSources(options.components, "components").values()]
  if (!Array.isArray(options.pages)) throw new TypeError("pages must be an array")
  const pages = options.pages.map((entry, index) => {
    const label = `pages[${index}]`
    if (!isRecord(entry)) throw new TypeError(`${label} must be an object`)
    rejectUnknownKeys(
      entry,
      new Set(["kind", "route", "source", "template", "layout", "data", "document"]),
      label,
    )
    if (!["matra", "markdown"].includes(entry.kind))
      throw new TypeError(`${label}.kind must be 'matra' or 'markdown'`)
    if (typeof entry.route !== "string") throw new TypeError(`${label}.route must be a string`)
    if (Object.hasOwn(entry, "template")) {
      if (entry.kind !== "matra" || Object.hasOwn(entry, "source")) {
        throw new TypeError(`${label}: template replaces source on a matra page only`)
      }
      if (!templates.has(entry.template))
        throw new TypeError(`${label}: unknown template '${entry.template}'`)
    }
    const route = normalizeRoute(entry.route, settings.format, label)
    const stem = route === "/" ? "index" : route.slice(1).replace(/\/$/, "")
    const source = sourceEntry(
      entry,
      `pages/${stem}.${entry.kind === "matra" ? "matra" : "md"}`,
      label,
    )
    const controls = siteControls(
      {
        site: {
          ...(Object.hasOwn(entry, "layout") ? { layout: entry.layout } : {}),
          ...(Object.hasOwn(entry, "data") ? { data: entry.data } : {}),
        },
      },
      `${source.document} (route ${route})`,
    )
    return {
      ...source,
      kind: entry.kind === "matra" ? "program" : "markdown",
      id: source.document,
      body: entry.source,
      template: entry.template,
      route,
      data: controls.data ?? {},
      layout: selectedLayout(controls.layout, settings.defaultLayout, layouts, source.document),
    }
  })
  sortAndValidateRoutes(pages)
  return { root, settings, layouts, templates, pages, components }
}

function assertInputOutputSeparation(input, output) {
  if (
    input === output ||
    input.startsWith(`${output}${sep}`) ||
    output.startsWith(`${input}${sep}`)
  ) {
    throw new Error("site.output must not overlap a site input directory or logical document")
  }
}

export async function getSiteProgramDocuments(directory) {
  const { layouts, pages } = await loadSite(resolve(directory))
  return [
    ...[...layouts.values()].map(layout => layout.document),
    ...pages.filter(page => page.kind === "program").map(page => page.document),
  ].sort((left, right) => left.localeCompare(right, "en"))
}

async function loadSite(root, onInputs, config, normalizedSettings) {
  for (const name of CONFIG_NAMES) onInputs?.(join(root, name))
  config ??= await readConfig(root)
  const settings = normalizedSettings ?? normalizeSettings(config, root)
  const inputs = [
    settings.pagesDirectory,
    ...settings.documentDirectories,
    settings.layoutsDirectory,
    ...(settings.componentsDirectory ? [settings.componentsDirectory] : []),
    ...(settings.assetsDirectory ? [settings.assetsDirectory] : []),
    ...(settings.publicDirectory ? [settings.publicDirectory] : []),
  ]
  for (const input of inputs) {
    assertInputOutputSeparation(input, settings.outputDirectory)
    onInputs?.(input)
  }
  if (onInputs) settings.observeDirectory = path => onInputs(path, true)
  const pagesExist = await assertDirectory(root, settings.pagesDirectory, {
    optional: Boolean(settings.hooks),
  })
  if (!pagesExist) {
    settings.documentDirectories = settings.documentDirectories.filter(
      path => path !== settings.pagesDirectory,
    )
  }
  await Promise.all([
    ...settings.documentDirectories.map(path => assertDirectory(root, path)),
    assertDirectory(root, settings.layoutsDirectory, { optional: true }),
    ...(settings.componentsDirectory ? [assertDirectory(root, settings.componentsDirectory)] : []),
    ...(settings.assetsDirectory ? [assertDirectory(root, settings.assetsDirectory)] : []),
    ...(settings.publicDirectory ? [assertDirectory(root, settings.publicDirectory)] : []),
  ])
  const documents = await collectDocuments(root, settings)
  const layouts = await collectLayouts(root, settings)
  const pages = pagesExist ? await collectPages(root, settings, documents, layouts) : []
  return { root, settings, documents, layouts, pages }
}

async function readConfig(root) {
  const found = []
  for (const name of CONFIG_NAMES) {
    try {
      const info = await lstat(join(root, name))
      if (!info.isFile()) throw new Error(`Site configuration must be a regular file: ${name}`)
      found.push(name)
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  if (found.length !== 1) {
    throw new Error(
      found.length
        ? `Use exactly one site configuration file: ${found.join(", ")}`
        : `Missing site configuration. Expected one of: ${CONFIG_NAMES.join(", ")}`,
    )
  }
  const name = found[0]
  const source = await readFile(join(root, name), "utf8")
  let config
  try {
    if (name.endsWith(".json")) config = JSON.parse(source)
    else if (name.endsWith(".matra")) config = evaluateStatic(parse(source))
    else config = loadYaml(source)
  } catch (error) {
    throw new SyntaxError(`${name}: ${error.message}`, { cause: error })
  }
  assertPlainData(config, name)
  if (!isRecord(config)) throw new TypeError(`${name}: configuration must be an object`)
  return config
}

function normalizeSettings(config, root) {
  rejectUnknownKeys(config, new Set(["version", "site"]), "configuration")
  if (config.version !== 1) throw new TypeError("Site configuration must set version: 1")
  if (!isRecord(config.site)) throw new TypeError("Configuration must define a site object")
  rejectUnknownKeys(
    config.site,
    new Set([
      "pages",
      "documents",
      "layouts",
      "components",
      "defaultLayout",
      "output",
      "format",
      "assets",
      "publicDir",
      "notFound",
      "markdown",
      "basePath",
      "data",
      "hooks",
      "includeDocumentsInTemplates",
    ]),
    "site",
  )
  const site = config.site
  const resolveDirectory = (value, label, fallback) => {
    const name = value === undefined ? fallback : value
    if (typeof name !== "string" || !name || isAbsolute(name) || name.includes("\\")) {
      throw new TypeError(`site.${label} must be a non-empty relative path`)
    }
    const path = resolve(root, name)
    if (path !== root && !path.startsWith(`${root}${sep}`)) {
      throw new TypeError(`site.${label} must stay inside the project directory`)
    }
    return path
  }
  const pagesDirectory = resolveDirectory(site.pages, "pages", "pages")
  const documentsValue = site.documents === undefined ? [] : site.documents
  const documentNames = typeof documentsValue === "string" ? [documentsValue] : documentsValue
  if (!Array.isArray(documentNames)) {
    throw new TypeError("site.documents must be a path or a list of paths")
  }
  const documentDirectories = [
    ...new Set([
      pagesDirectory,
      ...documentNames.map((name, index) => resolveDirectory(name, `documents[${index}]`, name)),
    ]),
  ]
  const layoutsDirectory = resolveDirectory(site.layouts, "layouts", "layouts")
  const componentsDirectory =
    site.components === undefined
      ? undefined
      : resolveDirectory(site.components, "components", site.components)
  const outputDirectory = resolveDirectory(site.output, "output", "dist")
  let hooks
  if (site.hooks !== undefined) {
    if (!isRecord(site.hooks)) throw new TypeError("site.hooks must be an object")
    rejectUnknownKeys(site.hooks, new Set(["module", "watch"]), "site.hooks")
    if (typeof site.hooks.module !== "string" || !site.hooks.module.endsWith(".mjs")) {
      throw new TypeError("site.hooks.module must be a project-relative .mjs path")
    }
    resolveDirectory(site.hooks.module, "hooks.module")
    const watch = site.hooks.watch ?? []
    if (!Array.isArray(watch)) throw new TypeError("site.hooks.watch must be an array of paths")
    for (const path of watch) resolveDirectory(path, "hooks.watch")
    hooks = { module: site.hooks.module, watch }
  }
  const assetsDirectory =
    site.assets === undefined ? undefined : resolveDirectory(site.assets, "assets", site.assets)
  const publicDirectory =
    site.publicDir === undefined
      ? undefined
      : resolveDirectory(site.publicDir, "publicDir", site.publicDir)
  if (
    assetsDirectory &&
    publicDirectory &&
    (assetsDirectory === publicDirectory ||
      assetsDirectory.startsWith(`${publicDirectory}${sep}`) ||
      publicDirectory.startsWith(`${assetsDirectory}${sep}`))
  ) {
    throw new TypeError("site.publicDir and site.assets must not overlap")
  }
  if (site.markdown !== undefined && site.markdown !== "unified") {
    throw new TypeError("site.markdown must be 'unified'")
  }
  if (site.notFound !== undefined && typeof site.notFound !== "string") {
    throw new TypeError("site.notFound must be a page route")
  }
  if (site.format !== undefined && !["directory", "flat"].includes(site.format)) {
    throw new TypeError("site.format must be 'directory' or 'flat'")
  }
  const format = site.format ?? "directory"
  const basePath = normalizeBasePath(site.basePath === undefined ? "" : site.basePath)
  if (site.data !== undefined) assertPlainData(site.data, "site.data")
  if (site.data !== undefined && !isRecord(site.data)) {
    throw new TypeError("site.data must be an object")
  }
  if (
    site.includeDocumentsInTemplates !== undefined &&
    typeof site.includeDocumentsInTemplates !== "boolean"
  ) {
    throw new TypeError("site.includeDocumentsInTemplates must be a boolean")
  }
  if (
    site.defaultLayout !== undefined &&
    site.defaultLayout !== false &&
    (typeof site.defaultLayout !== "string" || !site.defaultLayout)
  ) {
    throw new TypeError("site.defaultLayout must be a layout name or false")
  }
  return {
    root,
    pagesDirectory,
    documentDirectories,
    layoutsDirectory,
    componentsDirectory,
    outputDirectory,
    assetsDirectory,
    publicDirectory,
    notFound:
      site.notFound === undefined
        ? undefined
        : normalizeRoute(site.notFound, format, "site.notFound"),
    markdown: site.markdown,
    hooks,
    defaultLayout: site.defaultLayout === undefined ? false : site.defaultLayout,
    format,
    basePath,
    data: site.data ?? {},
    includeDocumentsInTemplates: site.includeDocumentsInTemplates ?? true,
  }
}

async function assertDirectory(root, path, { optional = false } = {}) {
  if (path !== root && !path.startsWith(`${root}${sep}`)) {
    throw new Error(`Input directory escapes project root: ${path}`)
  }
  let current = root
  const parts = relative(root, path).split(sep).filter(Boolean)
  for (const part of parts) {
    current = join(current, part)
    try {
      const info = await lstat(current)
      if (!info.isDirectory())
        throw new Error(`Expected a directory, not a symlink or file: ${current}`)
    } catch (error) {
      if (error.code === "ENOENT" && optional) return false
      throw error
    }
  }
  return true
}

async function walkFiles(directory, observeDirectory) {
  const results = []
  async function visit(current) {
    observeDirectory?.(current)
    const entries = await readdir(current, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name, "en"))
    for (const entry of entries) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) await visit(path)
      else if (entry.isFile()) results.push(path)
      else throw new Error(`Unsupported input file type: ${path}`)
    }
  }
  await visit(directory)
  return results
}

async function collectDocuments(root, settings) {
  const documents = []
  const ids = new Map()
  for (const directory of settings.documentDirectories) {
    await assertDirectory(root, directory)
    for (const path of await walkFiles(directory, settings.observeDirectory)) {
      if (!path.endsWith(".md") || path.endsWith(".matra.md")) continue
      const id = relative(directory, path).split(sep).join("/")
      const key = id.toLocaleLowerCase("en-US")
      if (ids.has(key)) {
        if (ids.get(key) !== path) throw new Error(`Duplicate document ID ignoring case: ${id}`)
        continue
      }
      ids.set(key, path)
      const source = await readFile(path, "utf8")
      const parsed = parseFrontMatter(source, path)
      documents.push({
        id,
        path,
        source,
        body: parsed.body,
        bodyLine: parsed.bodyLine,
        metadata: parsed.metadata,
      })
    }
  }
  documents.sort((left, right) => left.id.localeCompare(right.id, "en"))
  return documents
}

async function collectLayouts(root, settings) {
  const layouts = new Map()
  if (!(await assertDirectory(root, settings.layoutsDirectory, { optional: true }))) return layouts
  for (const path of await walkFiles(settings.layoutsDirectory, settings.observeDirectory)) {
    if (!path.endsWith(".matra.md")) continue
    const name = relative(settings.layoutsDirectory, path)
      .split(sep)
      .join("/")
      .slice(0, -".matra.md".length)
    if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(name)) {
      throw new Error(`Invalid layout name in ${path}: ${name}`)
    }
    if (layouts.has(name)) throw new Error(`Duplicate layout: ${name}`)
    const source = await readFile(path, "utf8")
    const frontMatter = parseFrontMatter(source, path)
    if (!frontMatter.present) throw new Error(`${path}: layout requires Matra front matter`)
    layouts.set(name, {
      name,
      path,
      source,
      document: relative(root, path).split(sep).join("/"),
    })
  }
  return layouts
}

async function collectPages(root, settings, documents, layouts) {
  const pages = []
  for (const path of await walkFiles(settings.pagesDirectory, settings.observeDirectory)) {
    if (path.endsWith(".matra.md")) {
      const source = await readFile(path, "utf8")
      const frontMatter = parseFrontMatter(source, path)
      if (!frontMatter.present) throw new Error(`${path}: program page requires Matra front matter`)
      const controls = siteControls(frontMatter.metadata, path)
      const relativePath = relative(settings.pagesDirectory, path).split(sep).join("/")
      const id = relativePath.slice(0, -".matra.md".length) + ".md"
      const route = normalizeRoute(controls.route ?? routeFromId(id), settings.format, path)
      pages.push({
        kind: "program",
        id,
        path,
        source,
        document: relative(root, path).split(sep).join("/"),
        data: controls.data ?? {},
        route,
        layout: selectedLayout(controls.layout, settings.defaultLayout, layouts, path),
      })
      continue
    }
    if (!path.endsWith(".md")) continue
    const document = documents.find(entry => entry.path === path)
    if (!document) throw new Error(`Page document was not collected: ${path}`)
    const controls = siteControls(document.metadata, path)
    const metadata = metadataValues(document.metadata)
    if (controls.data && Object.keys(metadata).length) {
      throw new Error(`${path}: use either site.data or ordinary front matter values, not both`)
    }
    const id = relative(settings.pagesDirectory, path).split(sep).join("/")
    pages.push({
      kind: "markdown",
      id,
      path,
      source: document.source,
      document: relative(root, path).split(sep).join("/"),
      data: controls.data ?? metadata,
      route: normalizeRoute(controls.route ?? routeFromId(id), settings.format, path),
      layout: selectedLayout(controls.layout, settings.defaultLayout, layouts, path),
    })
  }
  sortAndValidateRoutes(pages)
  return pages
}

function sortAndValidateRoutes(pages) {
  pages.sort((left, right) => left.route.localeCompare(right.route, "en"))
  const routes = new Set()
  for (const page of pages) {
    const key = page.route.toLocaleLowerCase("en-US")
    if (routes.has(key)) throw new Error(`Duplicate route: ${page.route}`)
    routes.add(key)
  }
}

function parseFrontMatter(source, path, route) {
  const opening = /^(?:\uFEFF)?---[ \t]*\r?\n/.exec(source)
  if (!opening) return { present: false, metadata: {}, body: source, bodyLine: 1 }
  const rest = source.slice(opening[0].length)
  const closing = /(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(rest)
  const at = line => `${path}:${line}${route ? ` (route ${route})` : ""}`
  if (!closing) throw new SyntaxError(`${at(1)}: unclosed YAML front matter`)
  const yaml = rest.slice(0, closing.index)
  let metadata
  try {
    metadata = loadYaml(yaml)
  } catch (error) {
    throw new SyntaxError(
      `${at((error.mark?.line ?? 0) + 2)}: invalid YAML front matter: ${error.message}`,
      { cause: error },
    )
  }
  if (metadata === undefined) metadata = {}
  assertPlainData(metadata, `${at(2)} front matter`)
  if (!isRecord(metadata)) throw new TypeError(`${at(2)}: front matter must be an object`)
  const end = closing.index + closing[0].length
  const bodyLine = 2 + (rest.slice(0, end).match(/\n/g)?.length ?? 0)
  return { present: true, metadata, body: rest.slice(end), bodyLine }
}

function siteControls(metadata, path) {
  const value = Object.hasOwn(metadata, "site") ? metadata.site : {}
  if (!isRecord(value)) throw new TypeError(`${path}: site front matter must be an object`)
  rejectUnknownKeys(value, SITE_KEYS, `${path} site front matter`)
  if (value.route !== undefined && typeof value.route !== "string") {
    throw new TypeError(`${path}: site.route must be a string`)
  }
  if (
    value.layout !== undefined &&
    value.layout !== false &&
    (typeof value.layout !== "string" || !value.layout)
  ) {
    throw new TypeError(`${path}: site.layout must be a layout name or false`)
  }
  if (value.data !== undefined) {
    assertPlainData(value.data, `${path} site.data`)
    if (!isRecord(value.data)) throw new TypeError(`${path}: site.data must be an object`)
  }
  return value
}

function metadataValues(metadata) {
  const values = { ...metadata }
  delete values.site
  return values
}

function selectedLayout(pageLayout, defaultLayout, layouts, path) {
  const name = pageLayout === false ? false : (pageLayout ?? defaultLayout)
  if (name && !layouts.has(name)) throw new Error(`${path}: unknown layout '${name}'`)
  return name || false
}

function routeFromId(id) {
  const noExtension = id.replace(/\.md$/, "")
  if (noExtension === "index") return "/"
  const route = noExtension.endsWith("/index")
    ? noExtension.slice(0, -"/index".length)
    : noExtension
  return `/${route}/`
}

function normalizeRoute(route, format, path) {
  if (
    !route.startsWith("/") ||
    route.includes("\\") ||
    route.includes("?") ||
    route.includes("#") ||
    route.includes("%")
  ) {
    throw new TypeError(`${path}: invalid site route '${route}'`)
  }
  const parts = route.split("/").slice(1)
  if (parts.at(-1) === "") parts.pop()
  if (parts.some(part => !isSafeSegment(part))) {
    throw new TypeError(`${path}: invalid site route '${route}'`)
  }
  if (parts.length === 0) return "/"
  const normalized = `/${parts.join("/")}`
  return format === "directory" ? `${normalized}/` : normalized
}

function normalizeBasePath(value) {
  if (
    typeof value !== "string" ||
    value.includes("?") ||
    value.includes("#") ||
    value.includes("\\")
  ) {
    throw new TypeError("site.basePath must be a URL path")
  }
  const parts = value.split("/").filter(Boolean)
  if (parts.some(part => part.includes("%") || !isSafeSegment(part))) {
    throw new TypeError("site.basePath contains an invalid path segment")
  }
  return parts.length ? `/${parts.join("/")}` : ""
}

async function renderPage(page, settings) {
  if (page.kind === "markdown") {
    return { tag: "$root", props: {}, children: page.content }
  }
  const value = await runLiterate(page.bundle, {
    globals: globalsFor(page, settings, []),
    moduleRoot: settings.root,
    components: settings.components,
  })
  return staticValueToAST(value)
}

async function renderLayout(layout, content, page, settings) {
  if (content.tag === "html") {
    throw new TypeError(`${page.path}: a complete HTML document cannot be placed inside a layout`)
  }
  const pageContent = content.tag === "$root" ? content.children : [content]
  const globals = globalsFor(page, settings, pageContent)
  const value = await runLiterate(layout.bundle, {
    globals,
    moduleRoot: settings.root,
    components: settings.components,
  })
  return staticValueToAST(value)
}

// JavaScript/YAMLの列を、template境界で共通のList nodeへ変換する。
function templateValue(value) {
  if (Array.isArray(value)) return { tag: "List", props: {}, children: value.map(templateValue) }
  if (isMatraAST(value))
    return {
      ...value,
      props: Object.fromEntries(
        Object.entries(value.props).map(([key, item]) => [key, templateValue(item)]),
      ),
      children: value.children.map(templateValue),
    }
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, templateValue(item)]),
    )
  return value
}

function globalsFor(page, settings, content) {
  return templateValue({
    site: {
      data: settings.data,
      documents: settings.documents,
    },
    page: {
      data: page.data,
      route: page.route,
      content,
    },
  })
}

function resolveMarkdownLink(href, kind, document, settings, location) {
  if (/^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/.test(href) || href.startsWith("#")) return href
  const suffixStart = href.search(/[?#]/)
  const pathname = suffixStart === -1 ? href : href.slice(0, suffixStart)
  const suffix = suffixStart === -1 ? "" : href.slice(suffixStart)
  if (!pathname) return href
  let decodedPath
  try {
    decodedPath = decodeURIComponent(pathname)
  } catch (error) {
    throw new Error(`${location}: invalid encoded local reference: ${href}`, { cause: error })
  }
  if (pathname.startsWith("/")) {
    if (settings.assetOutputs.has(decodedPath)) return `${pathname}${suffix}`
    if (kind === "link") {
      if (settings.notFound && pathname === "/404.html") return href
      const route = normalizeRoute(decodedPath, settings.format, location)
      if (settings.routesByRoute.has(route)) return `${route}${suffix}`
    }
    throw new Error(`${location}: local reference does not resolve: ${href}`)
  }
  const target = resolve(dirname(document.path), decodedPath)
  const asset = settings.assetFiles.get(target)
  if (asset !== undefined) return `${asset.split("/").map(encodeURIComponent).join("/")}${suffix}`
  for (const directory of [settings.assetsDirectory, settings.publicDirectory]) {
    if (directory && (target === directory || target.startsWith(`${directory}${sep}`))) {
      throw new Error(`${location}: local asset does not exist: ${href}`)
    }
  }
  if (kind === "image")
    throw new Error(`${location}: local image is not in site.assets or site.publicDir: ${href}`)
  if (settings.routes.has(target) || extname(target) === ".md") {
    const route = settings.routes.get(target)
    if (!route) throw new Error(`${location}: local Markdown link does not resolve: ${href}`)
    return `${route}${suffix}`
  }
  throw new Error(`${location}: local reference does not resolve: ${href}`)
}

function documentChildren(items) {
  return items.flatMap(item => {
    if (Array.isArray(item)) return documentChildren(item)
    if (isMatraAST(item) && item.tag === "List") {
      if (Object.keys(item.props).length) throw new TypeError("Expected a props-free List")
      return documentChildren(item.children)
    }
    return [item]
  })
}

function assertCompleteDocument(ast, source) {
  if (ast.tag !== "html") throw new TypeError(`${source}: generated page must have one html root`)
  const children = documentChildren(ast.children)
  const heads = children.filter(child => child && typeof child === "object" && child.tag === "head")
  const bodies = children.filter(
    child => child && typeof child === "object" && child.tag === "body",
  )
  if (heads.length !== 1 || bodies.length !== 1 || children.length !== 2) {
    throw new TypeError(`${source}: generated html must contain exactly one head and one body`)
  }
}

async function collectAssets(directory, prefix, observeDirectory) {
  const assets = []
  for (const source of await walkFiles(directory, observeDirectory)) {
    const name = relative(directory, source).split(sep).join("/")
    if (name.includes("\\") || name.split("/").some(part => !isSafeSegment(part))) {
      throw new Error(`Invalid asset path: ${name}`)
    }
    assets.push({
      source,
      output: join(prefix, ...name.split("/")),
      content: await readFile(source),
    })
  }
  return assets.sort((left, right) => left.output.localeCompare(right.output, "en"))
}

function planOutput(pages, assets, settings) {
  const routes = new Map()
  const outputs = []
  for (const page of pages) {
    const route = page.route
    const path =
      route === "/"
        ? "index.html"
        : settings.format === "flat"
          ? `${route.slice(1)}.html`
          : join(...route.slice(1, -1).split("/"), "index.html")
    routes.set(route, path)
    outputs.push(path)
  }
  if (settings.notFound !== undefined) {
    if (!routes.has(settings.notFound))
      throw new Error(`site.notFound: unknown page route '${settings.notFound}'`)
    if (routes.get(settings.notFound) !== "404.html") outputs.push("404.html")
  }
  outputs.push(...assets.map(asset => asset.output))
  const seen = new Map()
  for (const output of outputs) {
    const normalized = output.split(sep).join("/").toLocaleLowerCase("en-US")
    if (normalized === OUTPUT_MANIFEST || normalized.startsWith(`${OUTPUT_MANIFEST}/`)) {
      throw new Error(`Reserved site output path: ${output}`)
    }
    if (seen.has(normalized))
      throw new Error(`Output collision: ${output} and ${seen.get(normalized)}`)
    seen.set(normalized, output)
  }
  for (const output of outputs) {
    const parts = output.split(sep)
    for (let index = 1; index < parts.length; index++) {
      const prefix = parts.slice(0, index).join("/").toLocaleLowerCase("en-US")
      if (seen.has(prefix)) {
        throw new Error(`File and directory output collision: ${seen.get(prefix)} and ${output}`)
      }
    }
  }
  return { routes, files: outputs }
}

async function validateOutput(root, outputDirectory, plan) {
  let current = root
  const parts = relative(root, outputDirectory).split(sep).filter(Boolean)
  for (const part of parts) {
    current = join(current, part)
    try {
      const info = await lstat(current)
      if (!info.isDirectory()) throw new Error(`Unsafe site output path: ${current}`)
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  try {
    await lstat(outputDirectory)
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    return
  }
  for (const file of plan.files) await validateOutputFile(outputDirectory, file)
}

async function validateOutputFile(output, relativePath) {
  let current = output
  const parts = relativePath.split(sep)
  for (let index = 0; index < parts.length; index++) {
    current = join(current, parts[index])
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || (index < parts.length - 1 && !info.isDirectory())) {
        throw new Error(`Unsafe site output path: ${current}`)
      }
      if (index === parts.length - 1 && !info.isFile()) {
        throw new Error(`Expected a regular output file: ${current}`)
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error
      break
    }
  }
}

async function publish(root, outputDirectory, rendered) {
  const parent = dirname(outputDirectory)
  await ensureDirectoryPath(root, parent)
  await validateOutput(root, outputDirectory, { files: [] })
  const stage = await mkdtemp(join(parent, `.${basename(outputDirectory)}-stage-`))
  const backup = join(parent, `.${basename(outputDirectory)}-backup-${randomUUID()}`)
  try {
    let existingOutput
    try {
      existingOutput = await lstat(outputDirectory)
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    if (existingOutput) {
      if (!existingOutput.isDirectory())
        throw new Error(`Unsafe site output path: ${outputDirectory}`)
      await validateTree(outputDirectory)
      await cp(outputDirectory, stage, { recursive: true, force: true })
    }
    const previousFiles = await readOutputManifest(stage)
    const files = rendered.map(file => file.path.split(sep).join("/")).sort()
    const currentFiles = new Set(files)
    for (const file of previousFiles) {
      if (!currentFiles.has(file)) await removeGeneratedFile(stage, file)
    }
    await validateOutput(root, stage, { files: rendered.map(file => file.path) })
    for (const file of rendered) {
      const stagedPath = join(stage, file.path)
      await mkdir(dirname(stagedPath), { recursive: true })
      await writeFile(stagedPath, file.content)
    }
    await writeFile(
      join(stage, OUTPUT_MANIFEST),
      `${JSON.stringify({ version: 1, files }, null, 2)}\n`,
    )
    let hadOutput = false
    try {
      await rename(outputDirectory, backup)
      hadOutput = true
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    try {
      await rename(stage, outputDirectory)
    } catch (error) {
      if (hadOutput) await rename(backup, outputDirectory)
      throw error
    }
    if (hadOutput) await rm(backup, { recursive: true, force: true })
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

async function readOutputManifest(output) {
  const path = join(output, OUTPUT_MANIFEST)
  let source
  try {
    source = await readFile(path, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return []
    throw error
  }
  let manifest
  try {
    manifest = JSON.parse(source)
  } catch (error) {
    throw new SyntaxError(`Invalid site output manifest: ${path}`, { cause: error })
  }
  if (
    !isRecord(manifest) ||
    manifest.version !== 1 ||
    Object.keys(manifest).some(key => !["version", "files"].includes(key)) ||
    !Array.isArray(manifest.files)
  ) {
    throw new TypeError(`Invalid site output manifest: ${path}`)
  }
  const seen = new Set()
  for (const file of manifest.files) {
    if (
      typeof file !== "string" ||
      file.includes("\\") ||
      file.split("/").some(part => !isSafeSegment(part)) ||
      file.toLocaleLowerCase("en-US") === OUTPUT_MANIFEST ||
      file.toLocaleLowerCase("en-US").startsWith(`${OUTPUT_MANIFEST}/`)
    ) {
      throw new TypeError(`Invalid generated file path in site output manifest: ${path}`)
    }
    const key = file.toLocaleLowerCase("en-US")
    if (seen.has(key))
      throw new TypeError(`Duplicate generated file in site output manifest: ${path}`)
    seen.add(key)
    await validateOutputFile(output, file.split("/").join(sep))
  }
  return manifest.files
}

async function removeGeneratedFile(output, file) {
  const path = join(output, ...file.split("/"))
  await rm(path, { force: true })
  let directory = dirname(path)
  while (directory !== output) {
    try {
      await rmdir(directory)
    } catch (error) {
      if (error.code === "ENOTEMPTY" || error.code === "EEXIST") break
      if (error.code !== "ENOENT") throw error
    }
    directory = dirname(directory)
  }
}

async function ensureDirectoryPath(root, path) {
  if (path !== root && !path.startsWith(`${root}${sep}`)) {
    throw new Error(`Site output parent escapes project root: ${path}`)
  }
  let current = root
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    current = join(current, part)
    try {
      const info = await lstat(current)
      if (!info.isDirectory()) throw new Error(`Unsafe site output path: ${current}`)
    } catch (error) {
      if (error.code !== "ENOENT") throw error
      await mkdir(current)
    }
  }
}

async function validateTree(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await validateTree(path)
    else if (!entry.isFile()) throw new Error(`Unsafe site output entry: ${path}`)
  }
}

function rejectUnknownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new TypeError(`Unknown ${label} setting: ${key}`)
  }
}

function assertPlainData(value, label, active = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return
  if (typeof value === "number" && Number.isFinite(value)) return
  if (typeof value !== "object" || active.has(value) || types.isProxy(value)) {
    throw new TypeError(`${label} must contain only finite plain data`)
  }
  if (!Array.isArray(value) && !isRecord(value)) {
    throw new TypeError(`${label} must contain only plain objects and arrays`)
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const keys = Reflect.ownKeys(descriptors)
  const array = Array.isArray(value)
  if (
    array &&
    (keys.length !== value.length + 1 ||
      keys.some(
        key => key !== "length" && (typeof key !== "string" || !/^(0|[1-9]\d*)$/.test(key)),
      ))
  ) {
    throw new TypeError(`${label} must contain dense arrays without extra properties`)
  }
  active.add(value)
  for (const key of keys) {
    if (array && key === "length") continue
    const descriptor = descriptors[key]
    if (typeof key !== "string" || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
      throw new TypeError(`${label} must contain enumerable string-keyed data properties`)
    }
    assertPlainData(descriptor.value, label, active)
  }
  active.delete(value)
}

function isRecord(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  )
}

function isSafeSegment(value) {
  return (
    value !== "" &&
    value !== "." &&
    value !== ".." &&
    !/[<>:"|?*]/.test(value) &&
    ![...value].some(character => character.charCodeAt(0) < 0x20) &&
    !/[. ]$/.test(value) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(value)
  )
}

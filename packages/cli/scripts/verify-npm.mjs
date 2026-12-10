import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { runLauncher } from "./distribution-platform.mjs"

const archives = process.argv.slice(2)
if (archives.length !== 7 || !process.env.npm_execpath) {
  throw new Error(
    "Run via npm with CLI, Styles, Command, Core, Site Generation, HTML, and Markdown Unified tarball paths (in that order)",
  )
}
const [
  cliArchive,
  stylesArchive,
  commandArchive,
  coreArchive,
  siteGenerationArchive,
  htmlArchive,
  presetArchive,
] = archives.map(path => resolve(path))
const npm = process.env.npm_execpath
const work = await mkdtemp(join(tmpdir(), "matra-npm-"))
const prefix = join(work, "prefix")

function run(command, args, cwd = work) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" })
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${command}: ${result.stderr}`)
  return result.stdout
}

function launch(args, cwd = work) {
  const home = process.platform === "win32" ? prefix : join(prefix, "bin")
  return runLauncher(home, args, { cwd, env: process.env, encoding: "utf8" })
}

function npmInstall(args, cwd = work) {
  run(
    process.execPath,
    [npm, "install", "--strict-peer-deps", "--no-audit", "--no-fund", "--ignore-scripts", ...args],
    cwd,
  )
}

function expectFailure(args, cwd, message) {
  const result = spawnSync(process.execPath, [join(modules, "@matra/cli/src/cli.mjs"), ...args], {
    cwd,
    encoding: "utf8",
  })
  if (result.error) throw result.error
  assert.equal(result.status, 1, result.stderr)
  assert.equal(result.stdout, "")
  assert.match(result.stderr, message)
}

const modules = join(prefix, process.platform === "win32" ? "node_modules" : "lib/node_modules")

async function resolvedEntry(specifier, entry) {
  const resolved = run(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `console.log(import.meta.resolve(${JSON.stringify(specifier)}))`,
    ],
    dirname(join(modules, "@matra", entry)),
  ).trim()
  return realpath(fileURLToPath(resolved))
}

try {
  npmInstall([
    "--global",
    "--prefix",
    prefix,
    cliArchive,
    stylesArchive,
    commandArchive,
    coreArchive,
    siteGenerationArchive,
    htmlArchive,
  ])
  const cli = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  const core = JSON.parse(
    await readFile(new URL("../../core/package.json", import.meta.url), "utf8"),
  )
  const generator = JSON.parse(
    await readFile(new URL("../../site-generation/package.json", import.meta.url), "utf8"),
  )
  const html = JSON.parse(
    await readFile(new URL("../../html/package.json", import.meta.url), "utf8"),
  )
  const styles = JSON.parse(
    await readFile(new URL("../../styles/package.json", import.meta.url), "utf8"),
  )
  const command = JSON.parse(
    await readFile(new URL("../../command/package.json", import.meta.url), "utf8"),
  )
  const preset = JSON.parse(
    await readFile(new URL("../../markdown-unified/package.json", import.meta.url), "utf8"),
  )
  const installed = {}
  for (const [name, version] of [
    ["cli", cli.version],
    ["core", core.version],
    ["site-generation", generator.version],
    ["command", command.version],
    ["styles", styles.version],
  ]) {
    installed[name] = JSON.parse(
      await readFile(join(modules, "@matra", name, "package.json"), "utf8"),
    )
    assert.equal(installed[name].version, version)
  }
  assert.equal(installed.cli.dependencies["@matra/core"], core.version)
  assert.equal(installed.cli.dependencies["@matra/site-generation"], generator.version)
  assert.equal(installed.cli.dependencies["@matra/html"], html.version)
  assert.equal(installed.cli.dependencies["@matra/command"], installed.command.version)
  assert.equal(installed.cli.dependencies["@matra/styles"], installed.styles.version)
  assert.equal(installed["site-generation"].dependencies["@matra/html"], `^${html.version}`)
  assert.equal(installed.cli.dependencies[preset.name], undefined)
  assert.equal(installed["site-generation"].dependencies[preset.name], undefined)
  const coreEntry = await realpath(join(modules, "@matra/core/dist/index.js"))
  for (const entry of [
    "cli/src/cli.mjs",
    "site-generation/src/index.mjs",
    "command/dist/index.js",
  ]) {
    assert.equal(await resolvedEntry("@matra/core", entry), coreEntry)
  }
  for (const entry of ["cli/src/cli.mjs", "site-generation/src/index.mjs"]) {
    const htmlEntry = await resolvedEntry("@matra/html", entry)
    const installedHtml = JSON.parse(
      await readFile(resolve(dirname(htmlEntry), "../package.json"), "utf8"),
    )
    assert.equal(installedHtml.version, html.version)
  }
  assert.match(
    await readFile(join(modules, "@matra/html/examples/form.matra"), "utf8"),
    /autocomplete/,
  )
  assert.equal(launch(["--version"]).trim(), cli.version)
  launch(["init", "hello"])
  const project = join(work, "hello")
  launch(["build"], project)
  assert.match(launch(["install"], project), /No dependencies declared/)
  assert.match(await readFile(join(project, "dist/index.html"), "utf8"), /Hello, Matra!/)
  assert.match(await readFile(join(project, "dist/matra.css"), "utf8"), /:focus-visible/)
  assert.ok((await readFile(join(project, "dist/matra.css.LICENSE"))).length > 0)

  const site = join(work, "site")
  await Promise.all(
    ["pages", "layouts", "components"].map(path => mkdir(join(site, path), { recursive: true })),
  )
  await writeFile(
    join(site, "matra.site.json"),
    JSON.stringify({
      version: 1,
      site: {
        pages: "pages",
        layouts: "layouts",
        components: "components",
        defaultLayout: "default",
        basePath: "/preview",
      },
    }),
  )
  await writeFile(
    join(site, "layouts", "default.matra.md"),
    `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html { head {}; body { Frame({ title: "Layout" }, page.content) } }
\`\`\`
`,
  )
  const cardPath = join(site, "components", "Card.matra")
  await writeFile(
    cardPath,
    'fn Card(props, children) { article.card { h2 { props.title }; a(href="/guide/") { "Guide" }; ...children; if (true) { ["List", em { "one" }, strong { "two" }] } } }',
  )
  await writeFile(
    join(site, "components", "Frame.matra"),
    "fn Frame(props, children) { main { Card(props, children) } }",
  )
  await writeFile(join(site, "pages", "index.md"), "# Packed site\n")
  await writeFile(
    join(site, "pages", "about.matra.md"),
    `---
matra:
  entry: main.matra
site:
  data:
    title: "<Packed component>"
---
\`\`\`main.matra
let target = "/docs/"
Card(title=page.data.title) { p { "<Body>" }; <a href=target title=page.data.title>Documentation</a> }
\`\`\`
`,
  )
  const installOutput = launch(["site", "install", "--yes"], site).replaceAll("\\", "/")
  assert.match(installOutput, /pages\/about\.matra\.md/)
  assert.doesNotMatch(installOutput, /components\/|Card\.matra|Frame\.matra/)
  launch(["site", "build"], site)
  const home = await readFile(join(site, "dist/index.html"), "utf8")
  const about = await readFile(join(site, "dist/about/index.html"), "utf8")
  const manifest = await readFile(join(site, "dist/.matra-site-manifest.json"), "utf8")
  assert.match(home, /<h1>Packed site<\/h1>/)
  assert.match(home, /<article class="card"><h2>Layout<\/h2>/)
  assert.match(about, /<h2>&lt;Packed component&gt;<\/h2>/)
  assert.match(about, /<p>&lt;Body&gt;<\/p>/)
  assert.match(
    about,
    /<a href="\/preview\/docs\/" title="&lt;Packed component&gt;">Documentation<\/a>/,
  )
  assert.match(about, /href="\/preview\/guide\/"/)
  assert.match(about, /<em>one<\/em><strong>two<\/strong>/)
  assert.doesNotMatch(about, /&amp;lt;/)
  assert.equal((about.match(/<article class="card">/g) ?? []).length, 2)
  await writeFile(cardPath, "fn Card(props, children) { Card(props, children) }")
  expectFailure(["site", "build"], site, /Card -> Card/)
  assert.equal(await readFile(join(site, "dist/index.html"), "utf8"), home)
  assert.equal(await readFile(join(site, "dist/about/index.html"), "utf8"), about)
  assert.equal(await readFile(join(site, "dist/.matra-site-manifest.json"), "utf8"), manifest)

  const hookSite = join(work, "hook-site")
  await Promise.all(
    ["pages", "layouts", "scripts"].map(path => mkdir(join(hookSite, path), { recursive: true })),
  )
  await writeFile(
    join(hookSite, "matra.site.json"),
    JSON.stringify({
      version: 1,
      site: {
        defaultLayout: "default",
        hooks: { module: "scripts/hooks.mjs", watch: ["scripts"] },
      },
    }),
  )
  await writeFile(join(hookSite, "pages/index.md"), "File page")
  await writeFile(
    join(hookSite, "layouts/default.matra.md"),
    "---\nmatra:\n  entry: main.matra\n---\n```main.matra\nhtml { head {}; body { header { site.data.label }; ...page.content } }\n```\n",
  )
  const hookPath = join(hookSite, "scripts/hooks.mjs")
  const hookSource = `export async function pages() {
  return { data: { label: "Packed data" },
    pages: [{ kind: "markdown", route: "/generated/", source: "Registered page" }] }
}
export async function markdown({ body }) {
  return [{ tag: "p", props: {}, children: [body.trim()] }]
}
export async function assets() {
  return [{ path: "generated.bin", content: new Uint8Array([0, 128, 255]) }]
}
`
  await writeFile(hookPath, hookSource)
  launch(["site", "build"], hookSite)
  const generated = await readFile(join(hookSite, "dist/generated/index.html"), "utf8")
  assert.match(generated, /<p>Registered page<\/p>/)
  assert.match(generated, /<header>Packed data<\/header>/)
  assert.deepEqual(await readFile(join(hookSite, "dist/generated.bin")), Buffer.from([0, 128, 255]))
  assert.match(await readFile(join(hookSite, "dist/index.html"), "utf8"), /<p>File page<\/p>/)
  await writeFile(hookPath, 'export function pages() { throw new Error("packed hook failed") }')
  expectFailure(["site", "build"], hookSite, /pages hook.*hooks\.mjs.*packed hook failed/)
  assert.equal(await readFile(join(hookSite, "dist/generated/index.html"), "utf8"), generated)
  await writeFile(hookPath, hookSource)

  launch(["init", "--template", "blog", "blog"])
  const blog = join(work, "blog")
  launch(["site", "build"], blog)
  const blogOutput = path => readFile(join(blog, "dist", path), "utf8")
  assert.match(await blogOutput("index.html"), /href="\/posts\/hello\/"/)
  assert.equal(await blogOutput("404.html"), await blogOutput("404/index.html"))
  assert.equal(
    await blogOutput("prose.css"),
    await readFile(await resolvedEntry("@matra/styles/prose.css", "cli/src/cli.mjs"), "utf8"),
  )
  const config = join(blog, "matra.site.yaml")
  await writeFile(
    config,
    `${await readFile(config, "utf8")}  markdown: unified\n  basePath: /blog\n`,
  )
  expectFailure(
    ["site", "build"],
    blog,
    /requires @matra\/markdown-unified installed in the site project/,
  )
  await writeFile(join(blog, "package.json"), JSON.stringify({ private: true, type: "module" }))
  npmInstall([presetArchive], blog)
  const localManifest = name => join(blog, "node_modules", name, "package.json")
  await assert.rejects(realpath(localManifest(generator.name)), { code: "ENOENT" })
  const localPreset = JSON.parse(await readFile(localManifest(preset.name), "utf8"))
  assert.equal(localPreset.version, preset.version)
  assert.equal(localPreset.peerDependenciesMeta[generator.name].optional, true)
  await writeFile(
    join(blog, "pages/posts/packed.md"),
    "---\ntitle: Packed\nsite: { layout: post }\n---\n## Packed heading\n\n$x^2$ ~~removed~~ [Hello](hello.md)\n",
  )
  launch(["site", "build"], blog)
  const post = await blogOutput("posts/packed/index.html")
  assert.match(post, /<h2 id="packed-heading">Packed heading<\/h2>/)
  assert.match(post, /<math\b/)
  assert.match(post, /<del>removed<\/del>/)
  assert.match(post, /href="\/blog\/posts\/hello\/"/)

  npmInstall([siteGenerationArchive, coreArchive, htmlArchive], blog)
  const direct = join(work, "direct")
  await mkdir(direct)
  await writeFile(
    join(blog, "verify-direct.mjs"),
    `
import assert from "node:assert/strict"
import { readFile, readdir } from "node:fs/promises"
import { generateSite } from "@matra/site-generation"
import { createUnifiedMarkdown } from "@matra/markdown-unified"
const root = ${JSON.stringify(direct)}
const products = [
  { slug: "first", title: "<Direct>", body: "Body & details" },
  { slug: "second", title: "Second", body: "Another body" },
]
const options = {
  root,
  defaultLayout: "default",
  layouts: { default: { source: "html { head {}; body { ...page.content } }" } },
  components: { Card: { source: "fn Card(props, children) { article { h2 { props.title }; ...children } }" } },
  markdown: createUnifiedMarkdown(),
  templates: { product: { source: 'Card({ title: page.data.title }, ["List", ["List", p { page.data.body }], if (true) { ["List", em { "one" }, strong { "two" }] }])' } },
  pages: [...products.map(product => ({
    kind: "matra", route: "/" + product.slug + "/", data: product,
    template: "product",
  })), { kind: "markdown", route: "/news/", source: "# Packed news" }],
}
await generateSite(options)
const first = await readFile(root + "/dist/first/index.html", "utf8")
assert.ok(first.includes("<h2>&lt;Direct&gt;</h2>"))
assert.ok(first.includes("<p>Body &amp; details</p>"))
assert.ok(first.includes("<em>one</em><strong>two</strong>"))
assert.ok((await readFile(root + "/dist/second/index.html", "utf8")).includes("<h2>Second</h2>"))
assert.match(await readFile(root + "/dist/news/index.html", "utf8"), /<h1 id="packed-news">/)
assert.deepEqual(await readdir(root), ["dist"])
const manifest = await readFile(root + "/dist/.matra-site-manifest.json", "utf8")
await generateSite({ ...options, includeDocumentsInTemplates: false })
assert.equal(await readFile(root + "/dist/first/index.html", "utf8"), first)
assert.equal(await readFile(root + "/dist/.matra-site-manifest.json", "utf8"), manifest)
const listOptions = {
  ...options,
  templates: { product: { source: 'article { ...for (doc in site.documents) { p { doc.id } } }' } },
}
await generateSite(listOptions)
assert.match(await readFile(root + "/dist/first/index.html", "utf8"), /pages\\/news.md/)
await generateSite({ ...listOptions, includeDocumentsInTemplates: false })
assert.match(await readFile(root + "/dist/first/index.html", "utf8"), /<article><\\/article>/)
await generateSite(options)
options.templates.product.source = "invalid {"
await assert.rejects(generateSite(options))
assert.equal(await readFile(root + "/dist/first/index.html", "utf8"), first)
assert.equal(await readFile(root + "/dist/.matra-site-manifest.json", "utf8"), manifest)
`,
  )
  run(process.execPath, [join(blog, "verify-direct.mjs")], blog)

  const registryConsumer = join(work, "registry-consumer")
  await mkdir(registryConsumer)
  await writeFile(
    join(registryConsumer, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  )
  npmInstall(
    [presetArchive, "@matra/site-generation@0.2.0", "@matra/core@0.3.1", "@matra/html@0.3.1"],
    registryConsumer,
  )
  await writeFile(
    join(registryConsumer, "verify-preset.mjs"),
    `
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createUnifiedMarkdown } from "@matra/markdown-unified"
import { generateSite } from "@matra/site-generation"

const metadata = {}
const body = "$あ$"
const warnings = []
const warn = console.warn
console.warn = message => warnings.push(message)
try {
  await createUnifiedMarkdown()({ document: "article.md", body, metadata })
  assert.ok(warnings.some(message => message.includes("unicodeTextInMathMode")))
  warnings.length = 0
  await generateSite({
    root: process.cwd(),
    markdown: createUnifiedMarkdown({ katexStrict: "ignore" }),
    defaultLayout: "default",
    layouts: { default: { source: "html { head {}; body { ...page.content } }" } },
    pages: [{ kind: "markdown", document: "article.md", route: "/", source: body }],
  })
  assert.deepEqual(warnings, [])
  assert.match(await readFile("dist/index.html", "utf8"), /<math\\b/)
} finally {
  console.warn = warn
}
await assert.rejects(
  createUnifiedMarkdown({ katexStrict: "ignore" })({
    document: "article.md", metadata, body: "$\\\\invalidcommand{x}$",
  }),
  /Could not render math.*Undefined control sequence/,
)
`,
  )
  run(process.execPath, [join(registryConsumer, "verify-preset.mjs")], registryConsumer)
  await verifyDev(project, ["dev"], "/", /Hello, Matra!/)
  await verifyDev(blog, ["site", "dev"], "/blog/posts/packed/", /<h2 id="packed-heading">/)
  await verifyDev(hookSite, ["site", "dev"], "/generated/", /<p>Registered page<\/p>/)
  console.log(
    "Packed npm CLI and preset passed isolated install, build, preview, and registry generator compatibility checks.",
  )
} finally {
  await rm(work, { recursive: true, force: true })
}

async function verifyDev(cwd, args, path, expected) {
  const listener = createServer()
  listener.listen(0, "127.0.0.1")
  await once(listener, "listening")
  const port = listener.address().port
  await new Promise((resolve, reject) =>
    listener.close(error => (error ? reject(error) : resolve())),
  )
  const child = spawn(
    process.execPath,
    [join(modules, "@matra/cli/src/cli.mjs"), ...args, "--port", String(port)],
    { cwd, stdio: ["ignore", "pipe", "pipe"] },
  )
  let output = ""
  child.stdout.on("data", chunk => {
    output += chunk
  })
  child.stderr.on("data", chunk => {
    output += chunk
  })
  try {
    const deadline = Date.now() + 15000
    let response
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`dev exited early: ${output}`)
      if (output.includes("Serving:")) {
        response = await fetch(`http://127.0.0.1:${port}${path}`)
        break
      }
      await new Promise(done => setTimeout(done, 100))
    }
    assert.ok(response, `dev did not start: ${output}`)
    assert.equal(response.status, 200)
    assert.match(await response.text(), expected)
  } finally {
    if (child.exitCode === null) {
      child.kill()
      await once(child, "exit")
    }
  }
}

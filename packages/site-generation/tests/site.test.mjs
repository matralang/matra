import assert from "node:assert/strict"
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { getLiterateDependencyDirectory } from "@matra/core/experimental/literate"
import { buildSite, buildSitePreview, getSiteProgramDocuments } from "../src/site.mjs"

const layout = `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html(lang="en") {
  head { title { page.data.title } }
  body {
    header { site.data.label }
    main { ...page.content }
    footer {
      ...for (document in site.documents) {
        span { document.id }
      }
    }
  }
}
\`\`\`
`

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "matra-site-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  await Promise.all([
    mkdir(join(root, "pages"), { recursive: true }),
    mkdir(join(root, "content"), { recursive: true }),
    mkdir(join(root, "layouts"), { recursive: true }),
  ])
  await writeFile(join(root, "layouts", "default.matra.md"), layout)
  await writeFile(
    join(root, "matra.site.yaml"),
    `version: 1
site:
  pages: pages
  documents: content
  layouts: layouts
  defaultLayout: default
  data:
    label: Shared
`,
  )
  return root
}

async function enableComponents(root) {
  await mkdir(join(root, "components"))
  const configPath = join(root, "matra.site.yaml")
  const config = await readFile(configPath, "utf8")
  await writeFile(
    configPath,
    config.replace("  layouts: layouts", "  layouts: layouts\n  components: components"),
  )
}

test("configured hooks merge registered and file pages and share Markdown conversion", async t => {
  const root = await project(t)
  await writeFile(join(root, "pages/index.md"), "---\ntitle: File\n---\nFile body")
  await writeFile(
    join(root, "matra.site.yaml"),
    `${await readFile(join(root, "matra.site.yaml"), "utf8")}  includeDocumentsInTemplates: false\n  hooks:\n    module: hooks.mjs\n    watch: [content]\n`,
  )
  await writeFile(
    join(root, "hooks.mjs"),
    `export async function pages({ root }) {
  if (!root) throw new Error("missing root")
  return [{ kind: "markdown", route: "/generated/", document: "virtual/generated.md",
    source: "Generated body", data: { title: "Generated" } }]
}
export async function markdown({ body }) {
  return { content: [{ tag: "p", props: {}, children: [body.trim()] }] }
}
`,
  )
  await buildSite(root)
  assert.match(await readFile(join(root, "dist/index.html"), "utf8"), /<p>File body<\/p>/)
  const generated = await readFile(join(root, "dist/generated/index.html"), "utf8")
  assert.match(generated, /<title>Generated<\/title>/)
  assert.match(generated, /<p>Generated body<\/p>/)
  assert.doesNotMatch(generated, /<span>virtual\/generated\.md<\/span>/)

  const manifest = await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8")
  await assert.rejects(
    buildSitePreview(root, path => {
      if (path === join(root, "content")) throw new Error("monitor failed")
    }),
    /monitor failed/,
  )
  assert.equal(await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8"), manifest)
  await writeFile(
    join(root, "hooks.mjs"),
    `export function pages() {
  return [{ kind: "markdown", route: "/", source: "Duplicate" }]
}`,
  )
  await assert.rejects(buildSite(root), /Duplicate route: \//)
  assert.equal(await readFile(join(root, "dist/generated/index.html"), "utf8"), generated)
  assert.equal(await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8"), manifest)

  await writeFile(
    join(root, "hooks.mjs"),
    `export function pages() {
  return {
    templates: { post: { source: 'p { page.data.title }' } },
    pages: [{ kind: "matra", route: "/templated/", template: "post", data: { title: "Template" } }]
  }
}`,
  )
  await buildSite(root)
  assert.match(await readFile(join(root, "dist/templated/index.html"), "utf8"), /<p>Template<\/p>/)
  const updatedManifest = await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8")

  await writeFile(
    join(root, "hooks.mjs"),
    `export function markdown() { throw new Error("conversion failed") }`,
  )
  await assert.rejects(
    buildSite(root),
    /pages\/index\.md:4 \(route \/\): markdown hook.*conversion failed/,
  )
  assert.equal(
    await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8"),
    updatedManifest,
  )
})

test("hook-only sites and invalid hook configuration are handled explicitly", async t => {
  const root = await project(t)
  await rm(join(root, "pages"), { recursive: true })
  await writeFile(
    join(root, "matra.site.json"),
    JSON.stringify({ version: 1, site: { hooks: { module: "hooks.mjs" } } }),
  )
  await rm(join(root, "matra.site.yaml"))
  await writeFile(
    join(root, "hooks.mjs"),
    `export function pages() {
  return [{ kind: "matra", route: "/", source: 'html { head {}; body { "Hook" } }' }]
}`,
  )
  await buildSite(root)
  assert.match(await readFile(join(root, "dist/index.html"), "utf8"), /<body>Hook<\/body>/)
  await writeFile(join(root, "hooks.mjs"), `export const pages = "not a function"`)
  await assert.rejects(buildSite(root), /hooks\.mjs: pages must be a function/)
  await writeFile(
    join(root, "matra.site.json"),
    JSON.stringify({ version: 1, site: { hooks: { module: "../outside.mjs" } } }),
  )
  await assert.rejects(buildSite(root), /hooks\.module must stay inside/)
})

test("page hook site data and asset hook inputs use shared rendering and atomic publication", async t => {
  const root = await project(t)
  await writeFile(
    join(root, "matra.site.yaml"),
    `${await readFile(join(root, "matra.site.yaml"), "utf8")}  hooks:\n    module: hooks.mjs\n`,
  )
  await writeFile(
    join(root, "layouts/default.matra.md"),
    layout.replace(
      "header { site.data.label }",
      "header { site.data.label; ...for (tag in site.data.tags) { span { tag } } }",
    ),
  )
  await writeFile(join(root, "content/picture.png"), Buffer.from([1, 2, 3]))
  const hooks = `export function pages() {
  return {
    data: { label: "Hook", tags: ["dynamic"] },
    pages: [{ kind: "markdown", route: "/", document: "virtual/post.md",
      data: { title: "Page" }, source: "![Picture](../content/picture.png)" }]
  }
}
export function assets() {
  return [
    { path: "images/picture.png", source: "content/picture.png" },
    { path: "generated/data.bin", content: new Uint8Array([0, 128, 255]) },
    { path: "robots.txt", content: "User-agent: *" },
  ]
}
`
  await writeFile(join(root, "hooks.mjs"), hooks)
  await buildSite(root)
  const html = await readFile(join(root, "dist/index.html"), "utf8")
  assert.match(html, /<header>Shared<span>dynamic<\/span><\/header>/)
  assert.match(html, /src="\/images\/picture\.png"/)
  assert.deepEqual(await readFile(join(root, "dist/images/picture.png")), Buffer.from([1, 2, 3]))
  assert.deepEqual(
    await readFile(join(root, "dist/generated/data.bin")),
    Buffer.from([0, 128, 255]),
  )
  assert.equal(await readFile(join(root, "dist/robots.txt"), "utf8"), "User-agent: *")
  const manifest = await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8")

  const invalid = [
    [
      hooks.replace('data: { label: "Hook", tags: ["dynamic"] }', 'data: ["bad"]'),
      /pages hook.*data must be an object/,
    ],
    [
      hooks.replace('source: "content/picture.png"', 'source: "../outside.png"'),
      /assets hook.*source must be a safe/,
    ],
    [
      hooks.replace('path: "robots.txt"', 'path: "../robots.txt"'),
      /assets hook.*path must be a safe/,
    ],
    [
      hooks.replace('content: "User-agent: *"', "content: {}"),
      /assets hook.*content must be a string or Uint8Array/,
    ],
    [
      hooks.replace(
        "export function assets() {",
        "export function assets() { return Array(1) }\nexport function unusedAssets() {",
      ),
      /assets hook.*dense array/,
    ],
    [
      hooks.replace('content: "User-agent: *"', 'source: "content/picture.png"'),
      /Asset source is registered more than once: .*picture\.png/,
    ],
    [hooks.replace('path: "robots.txt"', 'path: "index.html"'), /Output collision: index\.html/],
    [hooks.replace('source: "content/picture.png"', 'source: "link.png"'), /assets hook.*symlink/],
  ]
  await symlink(join(root, "content/picture.png"), join(root, "link.png"))
  for (const [source, expected] of invalid) {
    await writeFile(join(root, "hooks.mjs"), source)
    await assert.rejects(buildSite(root), expected)
    assert.equal(await readFile(join(root, "dist/index.html"), "utf8"), html)
    assert.equal(await readFile(join(root, "dist/.matra-site-manifest.json"), "utf8"), manifest)
  }
  await rm(join(root, "link.png"))
  await writeFile(
    join(root, "hooks.mjs"),
    hooks.replace('{ path: "robots.txt", content: "User-agent: *" },', ""),
  )
  await buildSite(root)
  await assert.rejects(readFile(join(root, "dist/robots.txt")), { code: "ENOENT" })
})

test("reuses function components in program pages and Markdown layouts without intermediate files", async t => {
  const root = await project(t)
  await enableComponents(root)
  await mkdir(join(root, "components", "shared"))
  await writeFile(
    join(root, "components", "shared", "card.matra"),
    `fn Card(props, children) {
  article.card {
    h2 { props.title }
    a(href="/guide/") { "Guide" }
    ...children
  }
}`,
  )
  await writeFile(
    join(root, "components", "Frame.matra"),
    `fn Frame(props, children) {
  main { Card(title=props.title) { ...children } }
}`,
  )
  await writeFile(
    join(root, "layouts", "default.matra.md"),
    layout.replace("main { ...page.content }", "Frame(title=page.data.title) { ...page.content }"),
  )
  const configPath = join(root, "matra.site.yaml")
  await writeFile(configPath, `${await readFile(configPath, "utf8")}  basePath: /preview\n`)
  await writeFile(join(root, "pages", "index.md"), '---\ntitle: "<Markdown>"\n---\n# Body')
  await writeFile(
    join(root, "pages", "about.matra.md"),
    `---
matra:
  entry: main.matra
site:
  data:
    title: About
---
\`\`\`main.matra
Card(title=page.data.title) {
  p { "<Body>" }
  <Card title="Nested"><p>XML</p></Card>
}
\`\`\`
`,
  )

  await buildSite(root)

  const home = await readFile(join(root, "dist", "index.html"), "utf8")
  const about = await readFile(join(root, "dist", "about", "index.html"), "utf8")
  assert.match(home, /<article class="card"><h2>&lt;Markdown&gt;<\/h2>/)
  assert.match(home, /<h1>Body<\/h1>/)
  assert.match(home, /href="\/preview\/guide\/"/)
  assert.doesNotMatch(home, /&amp;lt;/)
  assert.equal((about.match(/<article class="card">/g) ?? []).length, 3)
  assert.match(about, /<p>&lt;Body&gt;<\/p>/)
  assert.match(about, /<h2>Nested<\/h2>.*<p>XML<\/p>/)
  assert.doesNotMatch(about, /Markdown/)
  assert.deepEqual(await getSiteProgramDocuments(root), [
    "layouts/default.matra.md",
    "pages/about.matra.md",
  ])
  const previous = home
  await writeFile(
    join(root, "components", "shared", "card.matra"),
    `fn Card(props, children) {
  article.updated { h2 { props.title }; ...children }
}`,
  )
  await buildSite(root)
  assert.match(await readFile(join(root, "dist", "index.html"), "utf8"), /class="updated"/)
  assert.notEqual(await readFile(join(root, "dist", "index.html"), "utf8"), previous)
})

test("component failures preserve previous HTML, assets, and the ownership manifest", async t => {
  const root = await project(t)
  await enableComponents(root)
  await mkdir(join(root, "public"))
  await writeFile(join(root, "public", "keep.txt"), "asset")
  const configPath = join(root, "matra.site.yaml")
  await writeFile(configPath, `${await readFile(configPath, "utf8")}  assets: public\n`)
  const componentPath = join(root, "components", "Card.matra")
  await writeFile(componentPath, "fn Card(props, children) { article { ...children } }")
  await writeFile(
    join(root, "layouts", "default.matra.md"),
    layout.replace("main { ...page.content }", "main { Card({}, page.content) }"),
  )
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Original\n---\n# Original")
  await buildSite(root)
  await writeFile(join(root, "dist", "keep.txt"), "keep")
  const previous = await readFile(join(root, "dist", "index.html"), "utf8")
  const manifest = await readFile(join(root, "dist", ".matra-site-manifest.json"), "utf8")
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Changed\n---\n# Changed")
  for (const [source, expected] of [
    ["fn Card(props, children) {", /components\/Card\.matra:1:27: parse error/],
    ["fn Card(props) { p {} }", /two parameters/],
    ["fn Card(props, children) { Card(props, children) }", /Card -> Card/],
    ['fn Card(props, children) { "not a node" }', /Expected one document node/],
    ["fn Card(props, children) { p { props.missing } }", /Unknown member: missing/],
  ]) {
    await writeFile(componentPath, source)
    await assert.rejects(buildSite(root), expected)
    assert.equal(await readFile(join(root, "dist", "index.html"), "utf8"), previous)
    assert.equal(await readFile(join(root, "dist", ".matra-site-manifest.json"), "utf8"), manifest)
    assert.equal(await readFile(join(root, "dist", "keep.txt"), "utf8"), "keep")
    assert.equal(await readFile(join(root, "dist", "assets", "keep.txt"), "utf8"), "asset")
  }
})

test("component registration is explicit and duplicate names are rejected even without pages", async t => {
  const root = await project(t)
  await mkdir(join(root, "components"))
  await writeFile(join(root, "components", "ignored.matra"), "invalid component source")
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Page\n---\n# Page")
  await buildSite(root)
  await rm(join(root, "components", "ignored.matra"))
  await rm(join(root, "pages", "index.md"))
  await writeFile(join(root, "components", "first.matra"), "fn Card(props, children) { p {} }")
  await writeFile(join(root, "components", "second.matra"), "fn card(props, children) { p {} }")
  const configPath = join(root, "matra.site.yaml")
  await writeFile(configPath, `${await readFile(configPath, "utf8")}  components: components\n`)
  await assert.rejects(buildSite(root), /Duplicate component name: card/)
})

test("component directories and files follow existing input path protections", async t => {
  const root = await project(t)
  const configPath = join(root, "matra.site.yaml")
  const config = await readFile(configPath, "utf8")
  for (const [directory, expected] of [
    ["../outside", /inside the project/],
    ["dist/components", /must not overlap/],
    ["missing", /ENOENT/],
    [false, /relative path/],
  ]) {
    await writeFile(configPath, `${config}  components: ${JSON.stringify(directory)}\n`)
    await assert.rejects(buildSite(root), expected)
  }
  await mkdir(join(root, "components"))
  await symlink(join(root, "layouts"), join(root, "linked-components"), "dir")
  await writeFile(configPath, `${config}  components: linked-components\n`)
  await assert.rejects(buildSite(root), /not a symlink/)
  await symlink(join(root, "layouts", "default.matra.md"), join(root, "components", "Card.matra"))
  await writeFile(configPath, `${config}  components: components\n`)
  await assert.rejects(buildSite(root), /Unsupported input file type/)
})

test("builds Markdown and Matra pages with isolated data and a shared layout", async t => {
  const root = await project(t)
  await writeFile(
    join(root, "pages", "index.md"),
    `---
title: "<Home>"
---
# Hello

This is **Markdown**.

\`\`\`example.matra
not executed
\`\`\`
`,
  )
  await writeFile(
    join(root, "pages", "about.matra.md"),
    `---
matra:
  entry: main.matra
site:
  data:
    title: About
---
\`\`\`main.matra
article { h1 { page.data.title }; p { site.data.label } }
\`\`\`
`,
  )
  await writeFile(join(root, "content", "draft.md"), "# Draft")

  const outputs = await buildSite(root)

  assert.equal(outputs.length, 2)
  const home = await readFile(join(root, "dist", "index.html"), "utf8")
  const about = await readFile(join(root, "dist", "about", "index.html"), "utf8")
  assert.match(home, /<title>&lt;Home&gt;<\/title>/)
  assert.match(home, /<h1>Hello<\/h1>/)
  assert.match(home, /<strong>Markdown<\/strong>/)
  assert.match(home, /not executed/)
  assert.match(home, /<header>Shared<\/header>/)
  assert.match(home, /<span>draft\.md<\/span>/)
  assert.match(about, /<h1>About<\/h1>/)
  assert.match(about, /<p>Shared<\/p>/)
  assert.doesNotMatch(about, /Hello/)
  assert.equal(
    await readFile(join(root, "dist", "draft", "index.html"), "utf8").catch(() => ""),
    "",
  )
})

test("resolves preinstalled npm packages from the page-specific dependency store", async t => {
  const root = await project(t)
  const dependencyRoot = getLiterateDependencyDirectory(root, "pages/npm.matra.md", "javascript")
  const packageDirectory = join(dependencyRoot, "node_modules", "matra-site-package")
  await mkdir(packageDirectory, { recursive: true })
  await writeFile(
    join(packageDirectory, "package.json"),
    JSON.stringify({
      name: "matra-site-package",
      type: "module",
      exports: { ".": "./index.js" },
    }),
  )
  await writeFile(join(packageDirectory, "index.js"), 'export const answer = "from npm"\n')
  await writeFile(
    join(root, "pages", "npm.matra.md"),
    `---
matra:
 entry: main.matra
 values: [value.js]
 javascript:
   packages: [matra-site-package]
site:
 data:
   title: npm
---
\`\`\`main.matra
article { p { value.answer } }
\`\`\`
\`\`\`value.js
import { answer } from "matra-site-package"
export { answer }
\`\`\`
`,
  )

  await buildSite(root)

  assert.match(await readFile(join(root, "dist", "npm", "index.html"), "utf8"), /from npm/)
})

test("supports JSON and static Matra configuration files", async t => {
  for (const [filename, source] of [
    [
      "matra.site.json",
      JSON.stringify({
        version: 1,
        site: {
          pages: "pages",
          layouts: "layouts",
          defaultLayout: "default",
          data: { label: "JSON" },
        },
      }),
    ],
    [
      "matra.site.matra",
      '({ version: 1, site: { pages: "pages", layouts: "layouts", defaultLayout: "default", data: { label: "Matra" } } })',
    ],
  ]) {
    const root = await project(t)
    await rm(join(root, "matra.site.yaml"))
    await writeFile(join(root, filename), source)
    await writeFile(join(root, "pages", "index.md"), `---\ntitle: Config\n---\n# Config`)
    await buildSite(root)
    assert.match(
      await readFile(join(root, "dist", "index.html"), "utf8"),
      new RegExp(`<header>${filename.endsWith(".json") ? "JSON" : "Matra"}</header>`),
    )
  }
})

test("supports flat routes, explicit route overrides, and index pages", async t => {
  const root = await project(t)
  await writeFile(
    join(root, "matra.site.yaml"),
    `version: 1
site:
  pages: pages
  layouts: layouts
  defaultLayout: default
  format: flat
  data:
    label: Shared
`,
  )
  await writeFile(join(root, "pages", "index.md"), `---\ntitle: Home\n---\n# Home`)
  await mkdir(join(root, "pages", "blog"), { recursive: true })
  await writeFile(join(root, "pages", "blog", "index.md"), `---\ntitle: Blog\n---\n# Blog`)
  await writeFile(
    join(root, "pages", "about.md"),
    `---
title: About
site:
  route: /company/
---
# About
`,
  )

  const outputs = await buildSite(root)

  assert.deepEqual(outputs.map(path => path.replace(`${root}/dist/`, "")).sort(), [
    "blog.html",
    "company.html",
    "index.html",
  ])
  assert.match(await readFile(join(root, "dist", "company.html"), "utf8"), /<h1>About<\/h1>/)
})

test("reports route collisions and leaves existing output untouched on generation failure", async t => {
  const root = await project(t)
  await writeFile(join(root, "pages", "index.md"), `---\ntitle: First\n---\n# First`)
  await buildSite(root)
  await writeFile(join(root, "dist", "keep.txt"), "keep")
  await writeFile(join(root, "pages", "index.md"), `---\ntitle: Second\n---\n# Second`)
  await buildSite(root)
  const previous = await readFile(join(root, "dist", "index.html"), "utf8")
  assert.match(previous, /Second/)
  assert.equal(await readFile(join(root, "dist", "keep.txt"), "utf8"), "keep")
  await writeFile(
    join(root, "pages", "index.md"),
    `---
title: Changed
site:
  route: /about/
---
# Changed
`,
  )
  await writeFile(join(root, "pages", "about.md"), "# Duplicate")
  await assert.rejects(buildSite(root), /Duplicate route/)
  assert.equal(await readFile(join(root, "dist", "index.html"), "utf8"), previous)
  assert.equal(await readFile(join(root, "dist", "keep.txt"), "utf8"), "keep")
})

test("a later page runtime failure does not publish an earlier rendered page", async t => {
  const root = await project(t)
  await writeFile(join(root, "pages", "index.md"), `---\ntitle: Home\n---\n# Home`)
  const programPath = join(root, "pages", "about.matra.md")
  const validProgram = `---
matra:
  entry: main.matra
site:
  data:
    title: About
---
\`\`\`main.matra
article { h1 { page.data.title } }
\`\`\`
`
  await writeFile(programPath, validProgram)
  await buildSite(root)
  const previousHome = await readFile(join(root, "dist", "index.html"), "utf8")
  const previousAbout = await readFile(join(root, "dist", "about", "index.html"), "utf8")
  await writeFile(programPath, validProgram.replace("page.data.title", "page.data.missing.value"))

  await assert.rejects(buildSite(root), /Unknown member: missing/)

  assert.equal(await readFile(join(root, "dist", "index.html"), "utf8"), previousHome)
  assert.equal(await readFile(join(root, "dist", "about", "index.html"), "utf8"), previousAbout)
})

test("rewrites local page and asset links and applies the configured base path", async t => {
  const root = await project(t)
  await mkdir(join(root, "public"), { recursive: true })
  await writeFile(join(root, "public", "logo.svg"), "<svg/>")
  await writeFile(
    join(root, "matra.site.yaml"),
    `version: 1
site:
  pages: pages
  layouts: layouts
  defaultLayout: default
  assets: public
  basePath: /preview
  data:
    label: Shared
`,
  )
  await writeFile(
    join(root, "pages", "index.md"),
    `---
title: Home
---
[About](about.matra.md)

![Logo](../public/logo.svg)

<script>shown as text</script>
`,
  )
  await writeFile(
    join(root, "pages", "about.matra.md"),
    `---
matra:
  entry: main.matra
site:
  data:
    title: About
---
\`\`\`main.matra
article { h1 { page.data.title } }
\`\`\`
`,
  )
  await buildSite(root)
  const home = await readFile(join(root, "dist", "index.html"), "utf8")
  assert.match(home, /href="\/preview\/about\/"/)
  assert.match(home, /src="\/preview\/assets\/logo\.svg"/)
  assert.match(home, /&lt;script&gt;shown as text&lt;\/script&gt;/)
  assert.equal(await readFile(join(root, "dist", "assets", "logo.svg"), "utf8"), "<svg/>")
})

test("publicDir and the 404 alias share collision checks, binary copying and manifest cleanup", async t => {
  const root = await project(t)
  const config = join(root, "matra.site.yaml")
  const original = await readFile(config, "utf8")
  await writeFile(
    config,
    `${original}  publicDir: static\n  notFound: /missing/\n  basePath: /blog\n`,
  )
  await mkdir(join(root, "static/img"), { recursive: true })
  const icon = Buffer.from([0, 255, 13, 10])
  await writeFile(join(root, "static/favicon.ico"), icon)
  await writeFile(join(root, "static/img/cover art.png"), icon)
  await writeFile(
    join(root, "pages/missing.md"),
    "---\ntitle: Missing\n---\n![Cover](/img/cover%20art.png)\n\n[Icon](../static/favicon.ico)",
  )
  await buildSite(root)
  const output = path => readFile(join(root, "dist", path))
  const html = await output("404.html")
  const manifest = await output(".matra-site-manifest.json")
  assert.deepEqual(html, await output("missing/index.html"))
  assert.match(html.toString(), /src="\/blog\/img\/cover%20art\.png"/)
  assert.match(html.toString(), /href="\/blog\/favicon\.ico"/)
  assert.deepEqual(await output("img/cover art.png"), icon)
  assert.deepEqual(JSON.parse(manifest).files, [
    "404.html",
    "favicon.ico",
    "img/cover art.png",
    "missing/index.html",
  ])
  for (const [file, message] of [
    ["404.HTML", /Output collision/],
    ["missing", /directory output collision/],
    [".matra-site-manifest.json", /Reserved/],
  ]) {
    await writeFile(join(root, "static", file), "conflict")
    await assert.rejects(buildSite(root), message)
    assert.deepEqual(await output("404.html"), html)
    assert.deepEqual(await output(".matra-site-manifest.json"), manifest)
    await rm(join(root, "static", file))
  }
  await writeFile(join(root, "dist/keep"), "untracked")
  await writeFile(join(root, "pages/missing.md"), "---\ntitle: Missing\n---\n# Missing")
  await writeFile(config, original)
  await buildSite(root)
  assert.equal((await output("keep")).toString(), "untracked")
  for (const file of ["404.html", "favicon.ico", "img/cover art.png"]) {
    await assert.rejects(output(file), { code: "ENOENT" })
  }
  await writeFile(config, `${original}  notFound: /typo/\n`)
  await assert.rejects(buildSite(root), /unknown page route/)
  await writeFile(config, `${original}  publicDir: dist\n`)
  await assert.rejects(buildSite(root), /must not overlap/)
  if (process.platform !== "win32") {
    await writeFile(config, `${original}  publicDir: static\n`)
    await symlink(config, join(root, "static/input.yaml"))
    await assert.rejects(buildSite(root), /Unsupported input file type/)
  }
})

test("default Markdown diagnostics use the original line including YAML, multiline inline code and table rows", async t => {
  const root = await project(t)
  const page = join(root, "pages/index.md")
  for (const body of ["`two\nlines` [link](bad.md)", "| x |\n| - |\n| ![x](/bad.png) |"]) {
    await writeFile(page, `---\r\ntitle: Home\r\n---\r\n${body.replaceAll("\n", "\r\n")}`)
    await assert.rejects(
      buildSite(root),
      new RegExp(`pages/index\\.md:${3 + body.split("\n").length} \\(route /\\): local`),
    )
  }
})

test("rejects output symlinks", { skip: process.platform === "win32" }, async t => {
  const root = await project(t)
  const outside = await mkdtemp(join(tmpdir(), "matra-site-outside-"))
  t.after(() => rm(outside, { recursive: true, force: true }))
  await writeFile(join(root, "pages", "index.md"), "# Page")
  await symlink(outside, join(root, "dist"), "dir")
  await assert.rejects(buildSite(root), /Unsafe site output path/)
})

test("removes deleted pages and assets while preserving unrelated files", async t => {
  const root = await project(t)
  const config = join(root, "matra.site.yaml")
  await writeFile(config, `${await readFile(config, "utf8")}  assets: public\n`)
  await mkdir(join(root, "public"))
  await writeFile(join(root, "public", "old.txt"), "asset")
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Home\n---\n# Home")
  await writeFile(join(root, "pages", "old.md"), "---\ntitle: Old\n---\n# Old")
  await buildSite(root)
  await writeFile(join(root, "dist", "old", "keep.txt"), "keep")
  await writeFile(join(root, "dist", "legacy.html"), "untracked")
  await rm(join(root, "pages", "old.md"))
  await rm(join(root, "public", "old.txt"))
  await buildSite(root)

  await assert.rejects(lstat(join(root, "dist", "old", "index.html")), { code: "ENOENT" })
  await assert.rejects(lstat(join(root, "dist", "assets")), { code: "ENOENT" })
  assert.equal(await readFile(join(root, "dist", "old", "keep.txt"), "utf8"), "keep")
  assert.equal(await readFile(join(root, "dist", "legacy.html"), "utf8"), "untracked")
  const manifest = JSON.parse(
    await readFile(join(root, "dist", ".matra-site-manifest.json"), "utf8"),
  )
  assert.deepEqual(manifest, { version: 1, files: ["index.html"] })
  await rm(join(root, "pages", "index.md"))
  assert.deepEqual(await buildSite(root), [])
  await assert.rejects(lstat(join(root, "dist", "index.html")), { code: "ENOENT" })
})

test("removes old routes and handles directory/flat output transitions", async t => {
  const root = await project(t)
  const page = join(root, "pages", "about.md")
  await writeFile(page, "---\ntitle: About\n---\n# About")
  await buildSite(root)
  await writeFile(page, "---\ntitle: About\nsite:\n  route: /company/\n---\n# About")
  await buildSite(root)
  await assert.rejects(lstat(join(root, "dist", "about")), { code: "ENOENT" })
  const config = join(root, "matra.site.yaml")
  const source = await readFile(config, "utf8")
  await writeFile(config, `${source}  format: flat\n`)
  await buildSite(root)
  await assert.rejects(lstat(join(root, "dist", "company")), { code: "ENOENT" })
  assert.match(await readFile(join(root, "dist", "company.html"), "utf8"), /<h1>About<\/h1>/)
  await writeFile(config, source)
  await buildSite(root)
  await assert.rejects(lstat(join(root, "dist", "company.html")), { code: "ENOENT" })
  assert.match(
    await readFile(join(root, "dist", "company", "index.html"), "utf8"),
    /<h1>About<\/h1>/,
  )
})

test("a failed rebuild preserves deleted-page outputs and the previous manifest", async t => {
  const root = await project(t)
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Home\n---\n# Home")
  await writeFile(join(root, "pages", "old.md"), "---\ntitle: Old\n---\n# Old")
  await buildSite(root)
  const manifestPath = join(root, "dist", ".matra-site-manifest.json")
  const manifest = await readFile(manifestPath, "utf8")
  const old = await readFile(join(root, "dist", "old", "index.html"), "utf8")
  await rm(join(root, "pages", "old.md"))
  await writeFile(join(root, "pages", "index.md"), "# Missing layout data")
  await assert.rejects(buildSite(root), /Unknown member: title/)
  assert.equal(await readFile(manifestPath, "utf8"), manifest)
  assert.equal(await readFile(join(root, "dist", "old", "index.html"), "utf8"), old)
})

test("rejects invalid output manifests without deleting any files", async t => {
  const root = await project(t)
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Home\n---\n# Home")
  await buildSite(root)
  const path = join(root, "dist", ".matra-site-manifest.json")
  const home = await readFile(join(root, "dist", "index.html"), "utf8")
  await writeFile(join(root, "keep.txt"), "outside")
  for (const source of [
    "{",
    JSON.stringify({ version: 2, files: [] }),
    JSON.stringify({ version: 1, files: ["../keep.txt"] }),
    JSON.stringify({ version: 1, files: ["/keep.txt"] }),
    JSON.stringify({ version: 1, files: ["a\\b"] }),
    JSON.stringify({ version: 1, files: [".matra-site-manifest.json"] }),
    JSON.stringify({ version: 1, files: ["index.html", "INDEX.html"] }),
  ]) {
    await writeFile(path, source)
    await assert.rejects(buildSite(root), /site output manifest/)
    assert.equal(await readFile(path, "utf8"), source)
    assert.equal(await readFile(join(root, "dist", "index.html"), "utf8"), home)
    assert.equal(await readFile(join(root, "keep.txt"), "utf8"), "outside")
  }
})

test("does not infer ownership of old output when a manifest is absent", async t => {
  const root = await project(t)
  await mkdir(join(root, "dist"))
  await writeFile(join(root, "dist", "old.html"), "legacy")
  await writeFile(join(root, "pages", "index.md"), "---\ntitle: Home\n---\n# Home")
  await buildSite(root)
  assert.equal(await readFile(join(root, "dist", "old.html"), "utf8"), "legacy")
  await rm(join(root, "pages", "index.md"))
  await buildSite(root)
  assert.equal(await readFile(join(root, "dist", "old.html"), "utf8"), "legacy")
})

test("prunes generated file/directory conflicts but never removes an untracked blocker", async t => {
  const root = await project(t)
  const config = join(root, "matra.site.yaml")
  await writeFile(config, `${await readFile(config, "utf8")}  format: flat\n`)
  const page = join(root, "pages", "page.md")
  await writeFile(page, "---\ntitle: Page\nsite:\n  route: /company/\n---\n# Page")
  await buildSite(root)
  await writeFile(page, "---\ntitle: Page\nsite:\n  route: /company.html/team/\n---\n# Team")
  await buildSite(root)
  assert.match(await readFile(join(root, "dist", "company.html", "team.html"), "utf8"), /Team/)
  await writeFile(page, "---\ntitle: Page\nsite:\n  route: /company/\n---\n# Page")
  await buildSite(root)
  assert.match(await readFile(join(root, "dist", "company.html"), "utf8"), /Page/)
  await mkdir(join(root, "dist", "blocked.html"))
  await writeFile(join(root, "dist", "blocked.html", "keep.txt"), "keep")
  const manifestPath = join(root, "dist", ".matra-site-manifest.json")
  const manifest = await readFile(manifestPath, "utf8")
  await writeFile(page, "---\ntitle: Page\nsite:\n  route: /blocked/\n---\n# Page")
  await assert.rejects(buildSite(root), /Expected a regular output file/)
  assert.equal(await readFile(manifestPath, "utf8"), manifest)
  assert.match(await readFile(join(root, "dist", "company.html"), "utf8"), /Page/)
  assert.equal(await readFile(join(root, "dist", "blocked.html", "keep.txt"), "utf8"), "keep")
})

test("rejects reserved manifest routes and symlinks in tracked stale output", async t => {
  const root = await project(t)
  const page = join(root, "pages", "index.md")
  await writeFile(
    page,
    "---\ntitle: Home\nsite:\n  route: /.matra-site-manifest.json/\n---\n# Home",
  )
  await assert.rejects(buildSite(root), /Reserved site output path/)
  if (process.platform === "win32") return
  await writeFile(page, "---\ntitle: Home\n---\n# Home")
  await buildSite(root)
  await writeFile(join(root, "keep.txt"), "outside")
  await rm(join(root, "dist", "index.html"))
  await symlink(join(root, "keep.txt"), join(root, "dist", "index.html"))
  await rm(page)
  await assert.rejects(buildSite(root), /Unsafe site output entry/)
  assert.equal(await readFile(join(root, "keep.txt"), "utf8"), "outside")
})

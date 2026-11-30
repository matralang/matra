import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { getLiterateDependencyDirectory } from "@matra/core/experimental/literate"
import { buildProject, initProject } from "../src/project.mjs"

const cli = fileURLToPath(new URL("../src/cli.mjs", import.meta.url))
const graphicsPackage = fileURLToPath(new URL("../../graphics", import.meta.url))
const css = new URL(import.meta.resolve("@matra/styles/matra.css"))

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), "matra-cli-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

function invoke(cwd, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PATH: "" },
  })
  if (result.error) throw result.error
  return result
}

test("CLI initializes and builds an offline page outside the checkout without external tools", async t => {
  const root = await temporary(t)
  const created = invoke(root, "init", "hello world")
  assert.equal(created.status, 0, created.stderr)
  assert.match(created.stdout, /matra build/)
  const project = join(root, "hello world")
  assert.deepEqual((await readdir(project)).sort(), [
    ".gitignore",
    "index.md",
    "matra.css",
    "matra.css.LICENSE",
  ])
  assert.equal(
    await readFile(join(project, ".gitignore"), "utf8"),
    `/dist/
.matra/*
!.matra/deps/
.matra/deps/*
!.matra/deps/*/
.matra/deps/*/javascript/**
!.matra/deps/*/javascript/package-lock.json
.matra/deps/*/python/**
!.matra/deps/*/python/matra.python.lock.json
!.matra/deps/*/python/wheels/
!.matra/deps/*/python/wheels/*.whl
`,
  )
  assert.deepEqual(await readFile(join(project, "matra.css")), await readFile(css))
  assert.deepEqual(
    await readFile(join(project, "matra.css.LICENSE")),
    await readFile(new URL("LICENSE", css)),
  )

  const built = invoke(project, "build")
  assert.equal(built.status, 0, built.stderr)
  assert.match(built.stdout, /index\.html/)
  const output = join(project, "dist")
  const html = await readFile(join(output, "index.html"), "utf8")
  assert.ok(html.startsWith("<!doctype html>\n<html"))
  assert.match(html, /<title>Hello, Matra!<\/title>/)
  assert.match(html, /<h1>Hello, Matra!<\/h1>/)
  assert.match(html, /href="\.\/matra\.css"/)
  assert.match(html, /Your first Matra page is ready\./)
  assert.equal((html.match(/<li>/g) ?? []).length, 3)
  assert.doesNotMatch(html, /https?:\/\//)
  assert.deepEqual(await readFile(join(output, "matra.css")), await readFile(css))
  assert.deepEqual(
    await readFile(join(output, "matra.css.LICENSE")),
    await readFile(new URL("LICENSE", css)),
  )

  const source = await readFile(join(project, "index.md"), "utf8")
  await writeFile(join(project, "index.md"), source.replaceAll("Hello, Matra!", "Hello & <World>"))
  await writeFile(join(project, "matra.css"), "body { color: red; }\n")
  assert.equal(invoke(project, "build").status, 0)
  assert.match(await readFile(join(output, "index.html"), "utf8"), /Hello &amp; &lt;World&gt;/)
  assert.equal(await readFile(join(output, "matra.css"), "utf8"), "body { color: red; }\n")
  assert.equal(
    await readFile(join(project, "index.md"), "utf8"),
    source.replaceAll("Hello, Matra!", "Hello & <World>"),
  )
  assert.equal(invoke(project, "build").status, 0)
})

test("the blog starter builds its post index, shared shell, styled article and Cloudflare Pages fallback offline", async t => {
  const root = await temporary(t)
  const created = invoke(root, "init", "--template", "blog", "blog")
  assert.equal(created.status, 0, created.stderr)
  assert.match(created.stdout, /matra site dev/)
  const blog = join(root, "blog")
  const built = invoke(blog, "site", "build")
  assert.equal(built.status, 0, built.stderr)
  const text = path => readFile(join(blog, path), "utf8")
  assert.match(await text("dist/index.html"), /<a href="\/posts\/hello\/">Hello, Matra!<\/a>/)
  assert.match(
    await text("dist/posts/hello/index.html"),
    /<article class="matra-prose"><h1>Hello, Matra!<\/h1>/,
  )
  assert.equal(
    await text("dist/prose.css"),
    await readFile(new URL(import.meta.resolve("@matra/styles/prose.css")), "utf8"),
  )
  assert.equal(await text("dist/404.html"), await text("dist/404/index.html"))
  assert.match(await text("wrangler.toml"), /pages_build_output_dir = "\.\/dist"/)
  assert.match(invoke(root, "init", "blog", "--template", "blog").stderr, /EEXIST/)
})

test("CLI embeds Matra SVG output inline in the generated HTML", async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  await writeFile(
    join(project, "index.md"),
    `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html {
  head { title { "SVG example" } }
  body {
    svg(width=64 height=64 viewBox="0 0 64 64") {
      circle(cx=32 cy=32 r=20 fill="tomato") {}
    }
  }
}
\`\`\`
`,
  )

  const result = invoke(project, "build")
  assert.equal(result.status, 0, result.stderr)

  const html = await readFile(join(project, "dist", "index.html"), "utf8")
  assert.match(html, /<svg width="64" height="64" viewBox="0 0 64 64">/)
  assert.match(html, /<circle cx="32" cy="32" r="20" fill="tomato"><\/circle>/)
})

test("CLI renders a chart from @matra/graphics as inline SVG", async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  await writeFile(
    join(project, "index.md"),
    `---
matra:
  entry: main.matra
  values: [charts.js]
  javascript:
    packages: ["@matra/graphics"]
---
\`\`\`main.matra
html {
  head { title { "Quarterly sales" } }
  body {
    main {
      h1 { "Quarterly sales" }
      charts.chart
    }
  }
}
\`\`\`
\`\`\`charts.js
import { lineChart } from "@matra/graphics"

export const chart = lineChart(
  [
    { x: 1, y: 24 },
    { x: 2, y: 32 },
    { x: 3, y: 28 },
  ],
  {
    width: 320,
    height: 200,
    title: "Quarterly sales",
    xLabel: "Quarter",
    yLabel: "Sales",
  },
)
\`\`\`
`,
  )

  const dependencyRoot = getLiterateDependencyDirectory(project, "index.md", "javascript")
  const packageDirectory = join(dependencyRoot, "node_modules", "@matra")
  await mkdir(packageDirectory, { recursive: true })
  await symlink(
    graphicsPackage,
    join(packageDirectory, "graphics"),
    process.platform === "win32" ? "junction" : "dir",
  )

  const result = invoke(project, "build")
  assert.equal(result.status, 0, result.stderr)

  const html = await readFile(join(project, "dist", "index.html"), "utf8")
  assert.match(html, /<svg[^>]*width="320"[^>]*height="200"/)
  assert.match(html, /<title>Quarterly sales<\/title>/)
  assert.match(html, /<polyline[^>]*points="[^"]+"/)
  assert.doesNotMatch(html, /&lt;svg/)
})

test("init refuses existing files, empty directories, and nonempty directories without changing them", async t => {
  const root = await temporary(t)
  await writeFile(join(root, "file"), "keep")
  await mkdir(join(root, "empty"))
  const project = await initProject(join(root, "project"))
  const before = await readFile(join(project, "index.md"), "utf8")
  for (const name of ["file", "empty", "project"]) {
    const result = invoke(root, "init", name)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /EEXIST/)
  }
  assert.equal(await readFile(join(root, "file"), "utf8"), "keep")
  assert.deepEqual(await readdir(join(root, "empty")), [])
  assert.equal(await readFile(join(project, "index.md"), "utf8"), before)
})

test("CLI reports invalid usage, help, and version without creating files", async t => {
  const root = await temporary(t)
  for (const args of [
    [],
    ["init"],
    ["init", "hello", "extra"],
    ["build", "extra"],
    ["deps"],
    ["install", "--unknown"],
    ["install", "--yes", "--yes"],
    ["install", "index.md", "extra"],
    ["site", "install", "extra"],
    ["deps", "install", "npm"],
    ["deps", "update"],
    ["deps", "install", "index.md", "extra"],
    ["dev", "extra"],
    ["dev", "--port"],
    ["dev", "--port", "nope"],
    ["unknown"],
  ]) {
    const result = invoke(root, ...args)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Usage: matra/)
  }
  const help = invoke(root, "--help")
  assert.equal(help.status, 0)
  assert.match(help.stdout, /matra site install/)
  assert.match(help.stdout, /JavaScript and Python execution/)
  for (const port of ["0", "65536", "99999999999999999999"]) {
    const result = invoke(root, "dev", "--port", port)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Port must be/)
  }
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(invoke(root, "--version").stdout.trim(), pkg.version)
  assert.deepEqual(await readdir(root), [])
})

test("build reports missing inputs and configuration errors without success output", async t => {
  const root = await temporary(t)
  const missing = invoke(root, "build")
  assert.equal(missing.status, 1)
  assert.equal(missing.stdout, "")
  assert.match(missing.stderr, /ENOENT.*index\.md/)
  const project = await initProject(join(root, "project"))
  await writeFile(join(project, "index.md"), "No selected entry.\n")
  const invalid = invoke(project, "build")
  assert.equal(invalid.status, 1)
  assert.equal(invalid.stdout, "")
  assert.match(invalid.stderr, /index\.md/)
  assert.ok(!(await readdir(project)).includes("dist"))
  await rm(join(project, "matra.css"))
  await assert.rejects(buildProject(project), /ENOENT.*matra\.css/)
})

test("site build is an explicit CLI command and does not replace single-page build", async t => {
  const root = await temporary(t)
  await mkdir(join(root, "pages"))
  await mkdir(join(root, "layouts"))
  await mkdir(join(root, "components"))
  await writeFile(
    join(root, "matra.site.json"),
    JSON.stringify({
      version: 1,
      site: {
        pages: "pages",
        layouts: "layouts",
        components: "components",
        defaultLayout: "default",
      },
    }),
  )
  await writeFile(
    join(root, "layouts", "default.matra.md"),
    `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html { head {}; body { Card({}, page.content) } }
\`\`\`
`,
  )
  await writeFile(join(root, "pages", "index.md"), "# Multi-page")
  await writeFile(
    join(root, "components", "Card.matra"),
    "fn Card(props, children) { article.card { ...children } }",
  )

  const result = invoke(root, "site", "build")

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Generated 1 site file/)
  assert.match(await readFile(join(root, "dist", "index.html"), "utf8"), /<h1>Multi-page<\/h1>/)
  assert.match(await readFile(join(root, "dist", "index.html"), "utf8"), /<article class="card">/)
  assert.match(invoke(root, "build").stderr, /index\.md/)
})

test("site install prepares only executable pages and layouts from configured directories", async t => {
  const root = await temporary(t)
  await Promise.all(
    ["routes", "content", "shells", "ui"].map(path => mkdir(join(root, path), { recursive: true })),
  )
  await writeFile(
    join(root, "matra.site.json"),
    JSON.stringify({
      version: 1,
      site: {
        pages: "routes",
        documents: "content",
        layouts: "shells",
        components: "ui",
        defaultLayout: "default",
      },
    }),
  )
  await writeFile(
    join(root, "routes", "index.matra.md"),
    `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html { head {}; body {} }
\`\`\`
`,
  )
  await writeFile(join(root, "routes", "about.md"), `# Ordinary Markdown\n`)
  await writeFile(join(root, "content", "shared.md"), `# Content data\n`)
  await writeFile(
    join(root, "ui", "Card.matra"),
    "fn Card(props, children) { article { ...children } }",
  )
  await writeFile(
    join(root, "shells", "default.matra.md"),
    `---
matra:
  entry: main.matra
---
\`\`\`main.matra
html { head {}; body { ...page.content } }
\`\`\`
`,
  )

  const result = invoke(root, "site", "install", "--yes")

  assert.equal(result.status, 0, result.stderr)
  const output = result.stdout.replaceAll("\\", "/")
  assert.match(output, /No dependencies declared in routes\/index\.matra\.md/)
  assert.match(output, /No dependencies declared in shells\/default\.matra\.md/)
  assert.doesNotMatch(result.stdout, /about\.md|shared\.md|Card\.matra/)
})

test("build suggests installing dependencies when a Python lock is missing", async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  await writeFile(
    join(project, "index.md"),
    `---
matra:
  entry: main.matra
  values: [value.py]
  python:
    packages: [idna]
---
\`\`\`main.matra
p { value.domain }
\`\`\`
\`\`\`value.py
import idna
domain = idna.encode("example.com").decode()
__all__ = ["domain"]
\`\`\`
`,
  )

  const result = invoke(project, "build")

  assert.equal(result.status, 1)
  assert.match(result.stderr, /Cannot read matra\.python\.lock\.json/)
  assert.match(result.stderr, /Run `matra install index\.md` to prepare its dependencies\./)
  assert.equal(result.stdout, "")
})

test("failed compilation or execution preserves previous output and unrelated files", async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  await buildProject(project)
  const output = join(project, "dist")
  const previous = await readFile(join(output, "index.html"), "utf8")
  await writeFile(join(output, "keep.txt"), "keep")
  const source = await readFile(join(project, "index.md"), "utf8")
  for (const invalid of [
    source.replace('html(lang="en") {', 'html(lang="en") { ]'),
    source.replace(
      '"Your first Matra page is ready."',
      '(() => { throw new Error("template failure") })()',
    ),
  ]) {
    await writeFile(join(project, "index.md"), invalid)
    const result = invoke(project, "build")
    assert.equal(result.status, 1)
    assert.equal(result.stdout, "")
    assert.match(result.stderr, /index\.md/)
    assert.equal(await readFile(join(output, "index.html"), "utf8"), previous)
  }
  await writeFile(join(project, "index.md"), source)
  await buildProject(project)
  assert.equal(await readFile(join(output, "keep.txt"), "utf8"), "keep")
})

test("build refuses a file at dist and does not change it", async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  await writeFile(join(project, "dist"), "keep")
  await assert.rejects(buildProject(project), /Expected an output directory/)
  assert.equal(await readFile(join(project, "dist"), "utf8"), "keep")
})

test("build refuses symlink outputs and init refuses a symlink destination", {
  skip: process.platform === "win32",
}, async t => {
  const root = await temporary(t)
  const project = await initProject(join(root, "project"))
  const outside = join(root, "outside")
  await mkdir(outside)
  await symlink(outside, join(project, "dist"), "dir")
  await assert.rejects(buildProject(project), /Expected an output directory/)
  assert.deepEqual(await readdir(outside), [])
  await assert.rejects(initProject(join(project, "dist")), { code: "EEXIST" })
  await rm(join(project, "dist"))
  await mkdir(join(project, "dist"))
  const protectedFile = join(outside, "keep")
  await writeFile(protectedFile, "keep")
  for (const name of ["index.html", "matra.css", "matra.css.LICENSE"]) {
    const link = join(project, "dist", name)
    await symlink(protectedFile, link)
    await assert.rejects(buildProject(project), /Expected a regular file/)
    assert.equal(await readFile(protectedFile, "utf8"), "keep")
    await rm(link)
  }
})

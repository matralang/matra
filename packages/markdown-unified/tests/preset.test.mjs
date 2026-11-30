import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { createUnifiedMarkdown } from "@matra/markdown-unified"
import { buildSite, generateSite } from "@matra/site-generation"

const shell = `html {
  head { title { page.data.title } }
  body {
    nav { ...for (item in page.data.toc) { a(href=item.href) { item.title } } }
    main { ...page.content }
    footer { page.data.excerpt }
  }
}`
async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "matra-unified-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test("the official preset produces safe GFM and MathML nodes, matching IDs, TOC and a plain-text excerpt", async t => {
  const root = await project(t)
  const source = `---
title: Article
site: { route: /ignored/ }
---
## 日本語

First **paragraph**.

Second paragraph.

<!--more-->

## 日本語

| Math | Task |
| ---- | ---- |
| $x^2$ | ~~done~~ |

- [x] checked

<script>not executable</script>
`
  await generateSite({
    root,
    markdown: createUnifiedMarkdown(),
    layouts: { shell: { source: shell } },
    defaultLayout: "shell",
    pages: [{ kind: "markdown", source, route: "/" }],
  })
  const html = await readFile(join(root, "dist/index.html"), "utf8")
  assert.match(html, /<title>Article<\/title>/)
  assert.match(html, /<nav><a href="#日本語">日本語<\/a><a href="#日本語-1">日本語<\/a><\/nav>/)
  assert.match(html, /<h2 id="日本語-1">日本語<\/h2>/)
  assert.match(html, /<footer>First paragraph\. Second paragraph\.<\/footer>/)
  assert.match(html, /<table>/)
  assert.match(html, /<math[^>]*><semantics>.*<msup>/)
  assert.match(html, /<del>done<\/del>/)
  assert.match(html, /<input type="checkbox" checked disabled>/)
  assert.match(html, /&lt;script&gt;not executable&lt;\/script&gt;/)
  assert.doesNotMatch(html, /<script>|<!--more-->|&lt;!--more|&lt;math/)
})

test("site plugins receive metadata and cannot bypass post-transform asset diagnostics", async t => {
  const root = await project(t)
  const markdown = createUnifiedMarkdown({
    remarkPlugins: [
      () => (tree, file) => {
        tree.children[0].children[0].value = file.data.metadata.title
      },
    ],
    rehypePlugins: [
      () => tree => {
        const heading = tree.children[0]
        heading.properties.id = "custom"
        const link = tree.children.at(-1).children[0]
        link.tagName = "img"
        link.properties = { src: "/images/missing.png" }
      },
    ],
  })

  const body = "## Heading\n\n[link](https://example.org/)"
  const result = await markdown({
    document: "posts/a.md",
    body,
    metadata: { title: "Plugin title" },
  })
  assert.deepEqual(result.data.toc, [
    { depth: 2, id: "custom", href: "#custom", title: "Plugin title" },
  ])
  await assert.rejects(
    generateSite({
      root,
      markdown,
      pages: [
        {
          kind: "markdown",
          route: "/post",
          document: "posts/a.md",
          source: `---\ntitle: A\n---\n${body}`,
        },
      ],
    }),
    /posts\/a\.md:6 \(route \/post\/\).*\/images\/missing\.png/,
  )
})

test("math headings use TeX once, excerpts truncate by code point, and block math errors include the source line", async t => {
  const root = await project(t)
  const markdown = createUnifiedMarkdown()
  const lead = "あ".repeat(179) + "🌸"
  const result = await markdown({
    document: "article.md",
    metadata: {},
    body: `# $x^2$\n\n${lead}終`,
  })
  assert.equal(result.data.toc[0].title, "x^2")
  assert.equal(result.data.excerpt, `${lead}…`)
  await assert.rejects(
    generateSite({
      root,
      markdown,
      pages: [
        {
          kind: "markdown",
          document: "posts/math.md",
          route: "/math/",
          source: "---\ntitle: Math\n---\nIntroduction\n\n$$\n\\invalidcommand{x}\n$$",
        },
      ],
    }),
    /posts\/math\.md:6 \(route \/math\/\): Could not render math.*Undefined control sequence/,
  )
})

test("file configuration loads the site-local preset and reports Markdown source lines after frontmatter", async t => {
  const root = await project(t)
  await Promise.all(
    ["pages", "layouts", "node_modules/@matra"].map(dir =>
      mkdir(join(root, dir), { recursive: true }),
    ),
  )
  await writeFile(
    join(root, "matra.site.json"),
    JSON.stringify({ version: 1, site: { markdown: "unified", defaultLayout: "post" } }),
  )
  const post = join(root, "pages/post.md")
  await writeFile(post, "---\ntitle: File\n---\n# Heading\n\nText")
  await writeFile(
    join(root, "layouts/post.matra.md"),
    `---\nmatra: { entry: main.matra }\n---\n\`\`\`main.matra\n${shell}\n\`\`\`\n`,
  )
  const missing = await project(t)
  await assert.rejects(
    generateSite({ root: missing, pages: [], markdown: "unified" }),
    /requires @matra\/markdown-unified installed in the site project/,
  )
  await symlink(
    fileURLToPath(new URL("../", import.meta.url)),
    join(root, "node_modules/@matra/markdown-unified"),
    "junction",
  )
  await buildSite(root)
  assert.match(
    await readFile(join(root, "dist/post/index.html"), "utf8"),
    /<h1 id="heading">Heading<\/h1>/,
  )
  await writeFile(post, "---\ntitle: File\n---\nFirst line\n[bad](missing.md)")
  await assert.rejects(buildSite(root), /pages\/post\.md:5 .*local Markdown link does not resolve/)
})

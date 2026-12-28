# @matra/markdown-unified

The official, optional Markdown preset for `@matra/site-generation` **0.2.x**, **0.3.x**, and **0.4.x**.
Install the preset **in the site project**, not in the language core or globally alongside the CLI:

```sh
npm install @matra/markdown-unified@^0.1.3
```

The global CLI provides the generator: installing this preset alone does not install a second copy.
For the JavaScript API, also install `@matra/site-generation@^0.4.0` locally.
To use the stable site-generation package and this preset together in one project, install both:

```sh
npm install --save-dev @matra/site-generation@0.4.1 @matra/markdown-unified@0.1.4
npm ls @matra/site-generation @matra/markdown-unified
```

The install updates the lockfile; `npm ci` alone cannot change it.

In a file-based site, set `site.markdown: unified`. In JavaScript, pass `markdown: "unified"` to
`generateSite()`, or use the factory to add trusted plugins:

```js
import { createUnifiedMarkdown } from "@matra/markdown-unified"
import { generateSite } from "@matra/site-generation"

await generateSite({
  markdown: createUnifiedMarkdown(),
  layouts: { post: { source: "html { head { title { page.data.title } }; body { article.matra-prose { ...page.content } } }" } },
  defaultLayout: "post",
  pages: [{
    kind: "markdown", document: "posts/first.md", route: "/first/",
    source: "---\ntitle: First post\n---\n## Energy\n\nThe equation is $E=mc^2$.",
  }],
})
```

The site engine reads optional YAML frontmatter. The preset adds GFM (including tables, task lists
and strikethrough), inline and display math as MathML (no client JS or KaTeX stylesheet), and heading IDs.
`page.data.toc` is an ordered list of `{ depth, title, id, href }` for `h1`–`h6`.
Heading IDs support Unicode, distinguish duplicate titles and preserve IDs assigned by plugins.
`page.data.excerpt` is the first top-level paragraph as text, or the paragraphs preceding a standalone
`<!--more-->`. Whitespace is collapsed; after 180 Unicode code points an ellipsis is appended.
These fields are also available on `site.documents` entries as `metadata.toc` and `metadata.excerpt`.

The hook returns document nodes, **not HTML**. Source HTML is escaped as text; code fences are not
executed. Plugins are trusted build-time JavaScript, not a way to turn on arbitrary article HTML.
Pass unified plugin lists as `remarkPlugins` (Markdown tree) or `rehypePlugins` (HTML tree).
The VFile has the logical article path and `file.data.metadata`. Plugin diagnostics fail the build.

## KaTeX strictness

The JavaScript factory accepts KaTeX's `strict` setting as `katexStrict`:

```js
const markdown = createUnifiedMarkdown({ katexStrict: "ignore" })
```

It accepts `true`, `false`, `"error"`, `"warn"`, `"ignore"`, or a KaTeX strict callback.
The default is KaTeX's default (`"warn"`), including warnings for some Unicode text and array
constructs. `"ignore"` suppresses these strictness warnings, not invalid TeX errors; use a callback
to allow selected cases instead. Math remains MathML and `trust` remains `false`. Other KaTeX
options are not exposed. This option and plugins require the JavaScript factory with `generateSite`;
`site.markdown: unified` uses the defaults.

## Migrating legacy HTML and embeds

Raw HTML remains escaped by default, even in otherwise trusted articles. To migrate a known legacy
block, explicitly map the exact block to a fixed node in a trusted plugin. Unrecognized HTML remains
text; this example does not parse or pass through arbitrary HTML:

```js
function legacyNotice() {
  const approved = '<div class="legacy-note">Archived notice</div>'
  return tree => {
    tree.children = tree.children.map(node => {
      if (node.type !== "text" || node.value.trim() !== approved) return node
      return {
        type: "element", tagName: "aside", position: node.position,
        properties: { className: ["legacy-note"] },
        children: [{ type: "text", value: "Archived notice" }],
      }
    })
  }
}

const markdown = createUnifiedMarkdown({ rehypePlugins: [legacyNotice] })
```

This only matches that standalone block, not inline fragments or arbitrary attributes. Maintain an
explicit allowlist for each legacy form; do not copy article-provided HTML, attributes, scripts,
event handlers or URLs into executable nodes. Plugins execute with the build's privileges.

For example, a site can allow **one specific embed** by replacing a standalone link in a rehype plugin:

```js
function featuredDemo() {
  const allowed = "https://video.example/embed/introduction"
  return tree => {
    for (const paragraph of tree.children) {
      const link = paragraph.children?.[0]
      if (paragraph.tagName !== "p" || paragraph.children.length !== 1 ||
          link?.tagName !== "a" || link.properties.href !== allowed) continue
      paragraph.children = [{
        type: "element", tagName: "iframe", position: link.position, children: [],
        properties: { src: allowed, title: "Introduction", loading: "lazy", sandbox: "" },
      }]
    }
  }
}

const markdown = createUnifiedMarkdown({ rehypePlugins: [featuredDemo] })
```

Keep original node positions when replacing links or images. Matra resolves their URLs after **all**
plugins and reports the original filename and line. External URLs are not fetched or checked for
safety. Embeds can load third-party content; choose a trusted origin, an appropriate sandbox and
content-security policy for the site. Legacy cards, embeds, ads and analytics remain site-specific.
See the [site contract](../../spec/site-generation.md) / [日本語](../../spec/site-generation.ja.md).

## Experimental literate Markdown

The Node.js subpath `@matra/markdown-unified/experimental/literate` implements the first prototype
milestone in the [work plan](../../spec/literate-markdown-plan.md). Install `@matra/core` alongside
this package for execution. Use trusted documents only: capability restrictions and total memory
limits are not enforced. Optional Worker budgets are described below. Ordinary Markdown conversion remains inert.

```js
import { readFile } from "node:fs/promises"
import {
  buildMarkdownLiterate,
  runMarkdownLiterate,
} from "@matra/markdown-unified/experimental/literate"

const source = await readFile("addition.md", "utf8")
const index = await buildMarkdownLiterate(source, { id: "demo", document: "addition.md" })
const result = await runMarkdownLiterate(index, { trusted: true })
console.log(result.markdown)
console.log(result.stats) // { blocks: 1, bindings: 2, calls: 1 }
```

Try [addition.md](./examples/addition.md). `buildMarkdownLiterate` (also exported as
`indexMarkdownLiterate`) indexes the Markdown AST and validates unused executable fences without
initializing them. `resolveMarkdownReference(index, uri)` resolves names or block positions without
execution. `runMarkdownLiterate` returns a new Markdown string and per-run counters. The index is an
in-memory object containing Maps, parsed code and adapters, not a portable JSON bundle. Do not run
its generated Markdown a second time as source; it is intended for display through a Markdown renderer.
Definitions are removed from displayed output; source fences and ordinary links/images remain intact.

For [golden-ratio.md](./examples/golden-ratio.md), also install `@matra/math-compute-engine`, then
pass `math: createMarkdownMathAdapter()` from that package to the build options. The adapter preserves
exact expressions and serializes expanded values to TeX. The [English contract](../../spec/markdown-literate.md)
and [日本語の契約](../../spec/markdown-literate.ja.md) describe supported syntax, scoping, URI rules,
structured diagnostics, compatibility, and pending stages 5–6. `MarkdownLiterateError.diagnostics`
contains the original document, position and related definition locations.

### Optional execution budgets

```js
const result = await runMarkdownLiterate(index, {
  trusted: true,
  limits: { timeoutMs: 10_000, heapMb: 128, maxCallDepth: 64 },
  signal: controller.signal,
})
```

Create `controller` with `new AbortController()` if cancellation is needed, or omit `signal`.
Supplying `limits` or `signal` rebuilds and runs the source in a fresh Worker. Defaults are 30 seconds,
128 MiB of V8 old-generation heap, and 128 nested document function calls. Time includes startup,
Python preparation, evaluation and output serialization. The parent terminates the Worker on timeout
or cancellation; recursive calls inside each supported language share a depth budget.
Custom adapters must provide a Worker descriptor; bounded execution never falls back to the current thread.

Errors include `LIMIT_TIME`, `LIMIT_HEAP`, `LIMIT_RECURSION`, `CANCELLED`, `UNSUPPORTED_ADAPTER`, and
`LIMIT_CONFIGURATION` (a parent V8 heap flag overrides Worker limits). Worker descriptors must load
ordinary JavaScript without relying on parent preloads or loaders. The heap budget excludes ArrayBuffer,
Wasm and total process memory. This is a trusted-input execution budget, not a permission sandbox.
Capability enforcement and dependency initialization remain stage 5 work; see the bilingual contract above.

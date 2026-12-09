# @matra/site-generation

`@matra/site-generation` generates static websites from Markdown content and
Matra pages and layouts. It provides a file-based API for projects configured
with `matra.site.yaml`, `matra.site.json`, or `matra.site.matra`, as well as a
JavaScript API for registering pages directly.

## Requirements

Node.js 22 or later is recommended. Install the package in a project:

```sh
npm install @matra/site-generation
```

## File-based generation

Create a site configuration in the project root:

```yaml
version: 1
site:
  pages: pages
  layouts: layouts
  defaultLayout: default
  output: dist
```

Add Markdown pages under `pages/`. Ordinary `.md` files are published as
content. Executable Matra pages and layouts use the `.matra.md` extension and
declare their entry point with `matra.entry` front matter. Then build the site:

```js
import { buildSite } from "@matra/site-generation"

const outputs = await buildSite(process.cwd())
console.log(`Generated ${outputs.length} files`)
```

`buildSite()` reads the site configuration, collects pages, layouts, and
documents, renders the site, and returns the generated file paths. The
`matra.site.yaml`, `matra.site.json`, and `matra.site.matra` formats use the
same versioned schema.

`buildSitePreview(directory)` performs the same build and additionally returns its `files`,
`outputDirectory`, `routes` (route to relative output path), `basePath`, and `notFound` for local serving.

Set `site.hooks.module` to a trusted `.mjs` file to combine `pages`, `markdown`, and `assets` hooks with
file-based generation. See the [hook contract](https://github.com/matralang/matra/blob/main/spec/site-generation.md#cli-page-and-markdown-hooks)
for inputs, outputs, and watching. Hooks execute without an OS sandbox or timeout.
The `assets` hook and shared `data` returned by `pages` require `0.4.1` or later.

## Direct JavaScript API

Use `generateSite()` when page data is already available in JavaScript and
should be passed directly to Matra without writing intermediate files:

```js
import { generateSite } from "@matra/site-generation"

const products = [
  { slug: "first", title: "First product", description: "Product details" },
  { slug: "second", title: "Second product", description: "More details" },
]

const outputs = await generateSite({
  root: process.cwd(),
  defaultLayout: "default",
  layouts: {
    default: { source: "html { head {}; body { ...page.content } }" },
  },
  templates: { product: { source: "main { h1 { page.data.title }; p { page.data.description } }" } },
  pages: products.map(product => ({
    kind: "matra",
    route: `/products/${product.slug}/`,
    template: "product",
    data: product,
  })),
})
console.log(`Generated ${outputs.length} files`)
```

Each page specifies `kind` (`"matra"` or `"markdown"`), a `route`, and a
`source` string (or a named `template` instead of `source` for a Matra page).
Templates compile once; `templates.product.document` identifies the template, while the
page's `document` and `route` identify the article in runtime errors. Optional `data`, `layout`, and `document` fields provide page
data, select a layout (or disable it with `layout: false`), and set the
logical document path used for diagnostics and relative links. `layouts` and
`components` map names to `{ source, document? }` objects.

When templates and layouts do not use `site.documents`, set
`includeDocumentsInTemplates: false` to pass them an empty List and avoid copying
the full document list during rendering. The default is `true`. Markdown conversion,
link validation, page data and content, routes, and output management are unaffected.

Both APIs support layouts, assets, a base path, and reusable Matra components.
Matra components are defined as `fn Name(props, children) { ... }` and return
one document node. Use `Name(props)` or `Name(props, List())` when there are no children. See the
[site-generation contract](https://github.com/matralang/matra/blob/main/spec/site-generation.md)
for the complete configuration schema, input rules, component behavior, and
output guarantees.

HTML output recursively flattens props-free List children, so List values returned by conditional expressions do not need `...`.
An `if` branch returns only its last expression, so group multiple elements in `["List", ...elements]`.
The document value retains its List nodes. Lists with props are rejected by the HTML renderer.

## Markdown and blog outputs

The default Markdown behavior is unchanged. For frontmatter, GFM, math, heading IDs, TOC and
excerpts, use site-generation `0.4.x` and install the [optional unified preset](https://github.com/matralang/matra/blob/main/packages/markdown-unified/README.md) (`@matra/markdown-unified@^0.1.3`) in the site
and set `markdown: "unified"` (under `site` in file configuration).
`generateSite({ markdown: async ({ body, document, metadata }) => ..., ... })` also accepts a
custom hook returning a node sequence or `{ content: nodes, data: derivedFields }`.
Supply `position.start.line` on link/image nodes relative to the body (first line is 1).
Matra resolves and validates URLs after conversion and adds the frontmatter line offset.
Raw HTML strings are never injected into the page.

Set `publicDir: "public"` to copy files such as `public/favicon.ico` to `/favicon.ico`,
alongside the existing `assets` mount. Set `notFound: "/404/"` to also publish that page's
HTML at `/404.html` without breaking its regular route. Both outputs use the ordinary
collision checks, symlink rejection, staging and stale-file manifest.

## Output safety

The generator validates inputs and renders pages before publishing. Generated
files are staged and published together; generation or validation failures
preserve the previous output. A manifest tracks generated files so obsolete
generated files can be removed on a later successful build without deleting
untracked files. Input symlinks and paths outside the project root are
rejected.

JavaScript/YAML arrays in template `page` and `site` data are converted recursively to List nodes.
This includes `page.content` and `site.documents`; use `length(list)` for their size.

## License

MIT

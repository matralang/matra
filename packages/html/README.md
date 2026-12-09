# @matra/html

[English](./README.md) | [日本語](./README.ja.md)

HTML semantics for the domain-neutral Matra AST.

Core `^0.3.0 || ^0.3.1-site.0 || ^0.4.0` is accepted as an optional peer.
The prerelease range is kept because `^0.3.0` alone excludes `0.3.1-site.*` prereleases.

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"
import { toHTML } from "@matra/html"

const source = '<p.lead>Hello <strong>Matra</strong>!</p>'
const ast = staticValueToAST(evaluateStatic(parse(source)))
toHTML(ast)
// <p class="lead">Hello <strong>Matra</strong>!</p>
```

Markup suits static text, links, and empty elements. Since `parse()` returns syntax,
retrieve its static value and convert it to a document AST before rendering.
Quoted markup attributes are strings; unquoted markup attributes are Matra variable references.
Whitespace and newlines in content are retained as children.
`<a.button.primary>` uses the existing Matra `.class` shorthand. Close it with `</a>`, without classes.
Classes are deduplicated and joined with spaces, overriding an explicit `class` attribute.
Use existing node construction for operators, function calls, numeric attributes, and boolean attributes;
both forms can be mixed.
Parenthesized node attributes also accept HTML-like whitespace/newline separators; commas remain supported.
Commas are still required in function arguments, arrays, and objects.

```matra
let target = "/docs/"
<a href=target>Documentation</a>
```

Quoted `href="target"` remains a string literal. Unquoted markup attribute values are limited to variable references.

HTML output recursively flattens props-free List nodes without changing the Matra document value.
A root List renders as a fragment. Lists with props are rejected. Scalar Lists in attributes
are joined with spaces; Lists containing nodes or maps are rejected in attributes.
The JavaScript API continues to accept child arrays.

```matra
let title = "Matra"
article.card(lang="ja" title=title) {
  h1 { title }
  <p.lead>Structure first. <strong>Domain later.</strong></p>
  <hr />
}
```

The outer `{ ... }` separates Matra statements, so indentation does not become text children.
In contrast, indentation inside `<article> ... </article>` is retained.
Check attribute types and whitespace in the AST, not just appearance, when rewriting.

## Component example

[examples/form.matra](./examples/form.matra) demonstrates a form with associated labels, hint text, and required/optional indicators.
It is informed by the [DADS input text guidance](https://design.digital.go.jp/dads/components/input-text/), but does not copy DADS code or claim DADS conformance.
The `/contact` action is illustrative; replace it with an appropriate URL before using the form.
Run `pnpm --filter @matra/html test` to validate the rendered HTML.

For a static-site base path, pass `basePath`. Site-root `href` and `src` values are prefixed, while absolute and protocol-relative URLs remain unchanged.

```ts
const link = staticValueToAST(evaluateStatic(parse('<a href="/docs/">Docs</a>')))
toHTML(link, { basePath: "/website" })
// <a href="/website/docs/">Docs</a>
```

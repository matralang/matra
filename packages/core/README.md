# Matra Core

[English](./README.md) | [日本語](./README.ja.md)

Matra Core provides source parsing and evaluation, and the domain-neutral document
tree shared by HTML, Math, and Graphics. Output rules belong to domain packages.

## v0.3 source and document trees

Public `parse(source)` returns a `MatraModule` containing statements and expressions.
It does not directly return a renderer-ready `MatraAST` or MatraJSON.
[Grammar v0.3 for Core 0.5.0](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/grammar.md) defines source syntax and evaluation.

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"

const module = parse(`
let title = "Matra"
article {
  h1 { title }
  <p.lead>Hello <strong>Matra</strong>!</p>
}
`)
const ast = staticValueToAST(evaluateStatic(module))
```

`evaluateStatic()` retrieves static values, references, and nodes. Calls, operators,
and control flow that require execution throw `EvaluationRequiredError`.
Use `evaluate(module)` for explicit execution.
For JavaScript values and functions, use the separate
[literate host](../../spec/literate-modules.md).

```ts
import { evaluate, parse, staticValueToAST } from "@matra/core"

const ast = staticValueToAST(evaluate(parse(`
fn double(n) { return n * 2 }
ul {
  ...for (n in ["List", 1, 2, 3]) { li { double(n) } }
}
`)))
```

Node construction includes a body: `circle(cx=10, cy=20, r=5) {}`.
`Sin(x)` is a function call, distinct from document node construction.
Syntax errors use `ProgramSyntaxError` with a source offset in the message.
Current `parse()` has no `locations` or `sourceId` options; `parseWith()` is not exported.

## Browser entry point

Browser applications can import the browser-safe subset from `@matra/core/browser`.
It provides Matra parsing, explicit or static document evaluation, and conversion
to the document AST without loading the Node.js file loader. Pair it with a domain
renderer such as `@matra/html`.

```js
import { evaluate, parse, staticValueToAST } from "@matra/core/browser"
import { toHTML } from "@matra/html"

const ast = staticValueToAST(evaluate(parse('article { h1 { "Hello" } }')))
const html = toHTML(ast)
```

This entry point does not include `loadMatra()`, the Node.js literate API, or
JavaScript module loading. Evaluation executes Matra control flow synchronously;
use an appropriate Worker if the application needs to remain responsive. It is
not a general-purpose sandbox for untrusted programs.

For applications that can use an asynchronous parser, `@matra/core/browser-async`
offers the same exports and grammar, except that `parse()` returns a Promise:

```js
import { evaluate, parse, staticValueToAST } from "@matra/core/browser-async"

const ast = staticValueToAST(evaluate(await parse('article { "Hello" }')))
```

The parser loads Acorn only when it encounters a JavaScript `nodejs(...)` block.
Parsing then restarts with the same tokenizer as the synchronous entry. Module
loading errors reject the Promise; syntax errors retain the same type and message.
Bundlers must support dynamic imports and ESM code splitting to keep Acorn in a
separate file. Without splitting it can still be included in the initial bundle.
When using it in a Worker, use a module Worker and serve all emitted chunks.
When the tokenizer is needed, its chunk adds to the total downloaded bytes:
splitting does not reduce the total size or guarantee a site's own bundle budgets.
The Core regression test measures a minified Core-only sample with esbuild, not
the complete application or Worker.

## Morphion document model

Represent each document node as finite terms with an exponent and coefficient
`val`. Exponent 0 denotes the tag, positive integer n denotes children[n - 1],
and string key denotes props[key].

```ts
import { astToMorphion, getMorphionValue, morphionToAST, replaceMorphionValue } from "@matra/core"

const terms = astToMorphion({ tag: "p", props: { class: "lead" }, children: ["Hello"] })
// [{ exponent: 0, val: "p" }, { exponent: 1, val: "Hello" },
//  { exponent: "class", val: "lead" }]
const ast = morphionToAST(terms)
getMorphionValue(terms, "class") // "lead"
const updated = replaceMorphionValue(terms, 1, "World")
```

Both conversions copy values and omit node positions. Zero coefficients remain
part of the document. This is a node-local correspondence with nested nodes
retained as document ASTs. See the
[Data Model](../../spec/data-model.md#morphion-correspondence) for the contract.
Retrieval and replacement also copy values without mutating inputs. Replacement
only accepts an existing exponent; a missing exponent throws `RangeError` and an
invalid value throws `TypeError`.
It is distinct from the expression-expansion `MorphionForm` in
`@matra/math-compute-engine`.

`getDocumentMorphionPart(ast, exponent)` retrieves a part by Morphion exponent.
In Matra Program, `obj[0]` returns the first child of any node, regardless of tag or props.
`Morphion.get/has/with` retrieve, test, or replace node parts by Morphion
exponent, including on Lists; `Morphion.get(obj, 0)` returns the tag.
`obj["title"]` and `obj.title` return a property;
`obj.tag`, `obj.props`, and `obj.children` also retrieve same-named props.
Sequences use `["List", ...elements]` or the ordinary constructor `List(...)`;
`length(obj)`, `for`, and spread also operate on the children of any node. See the
[grammar for Core 0.5.0](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/grammar.md#document-node-part-access) for details.

`hasDocumentMorphionPart(ast, exponent)` checks whether a part exists. Parts
containing values such as `null` or `false` are present. Invalid nodes and
exponents throw `TypeError`.

```ts
import { hasDocumentMorphionPart } from "@matra/core"

hasDocumentMorphionPart(ast, "class") // true
hasDocumentMorphionPart(ast, "missing") // false
```

`equalDocumentMorphions(left, right)` checks document Morphions for structural
equality. It ignores term and map key order and node positions, but distinguishes
child order and value types. Invalid inputs throw `TypeError`.

```ts
import { equalDocumentMorphions } from "@matra/core"

equalDocumentMorphions(terms, [...terms].reverse()) // true
```

`findDocumentMorphionNodes(terms, predicate)` returns matching document nodes as
`{ node, path }` entries, with paths made of exponents from the root. It visits
the root depth-first, children before props, without descending into arrays or
maps. Predicate inputs and results are copies; the input is not modified. The
predicate must return a boolean.

```ts
import { findDocumentMorphionNodes } from "@matra/core"

const matches = findDocumentMorphionNodes(terms, node => node.tag === "p")
// [{ node: { tag: "p", props: { class: "lead" }, children: ["Hello"] }, path: [] }]
```

Paths from searches can also retrieve or replace parts of a document node:

```ts
import {
  getDocumentMorphionPartAtPath,
  hasDocumentMorphionPartAtPath,
  replaceDocumentMorphionPartAtPath,
} from "@matra/core"

getDocumentMorphionPartAtPath(ast, ["class"]) // "lead"
hasDocumentMorphionPartAtPath(ast, ["class"]) // true
hasDocumentMorphionPartAtPath(ast, ["missing"]) // false
const changed = replaceDocumentMorphionPartAtPath(ast, [1], "World")
```

An empty path identifies the root and exists; replacing it requires a document
node. The path does not traverse arrays or maps. A missing part returns `false`
from the existence check, but retrieval and replacement throw `RangeError`.
Invalid paths or intermediate non-node values throw `TypeError`. Results do not share
mutable data with inputs or replacement values. See the
[value contract](../../spec/morphion-values.md#document-part-path-operations) for details.

`mapDocumentMorphionNodes(ast, predicate, transform)` visits document nodes
bottom-up and returns a new root with matching nodes transformed. Callbacks
receive copies of the node with transformed children and its path from the
original root. It does not traverse arrays or ordinary maps, or revisit nodes
added by the transform.

```ts
import { mapDocumentMorphionNodes } from "@matra/core"

const mapped = mapDocumentMorphionNodes(
  ast,
  node => node.tag === "p",
  node => ({ ...node, tag: "paragraph" }),
)
```

See the [value contract](../../spec/morphion-values.md#document-node-transformation)
for callback return values and error handling.

See the [Morphion migration guide for Core 0.5.0](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/morphion-migration.md) for the breaking v0.x value changes.

## Two document tree representations

`staticValueToAST()` converts a document value into the object-shaped AST used by
visitors, transformers, and renderers.

```ts
const ast = {
  tag: "article",
  props: { lang: "ja" },
  children: ["text", { tag: "p", props: {}, children: ["Hello"] }],
}
```

MatraJSON uses `[head, ...children]`; a head is a tag string or a tag-to-props object:

```ts
[{ article: { lang: "ja" } }, "text", ["p", "Hello"]]
```

Use `astToMatraJSON(ast)` and `matraJSONToAST(tuple)` to convert between them.
`visit()` and `transform()` also operate on document ASTs, not `MatraModule`.
See the [Data Model](../../spec/data-model.md) for document values.

## HTML and SVG

```ts
import { evaluateStatic, parse, renderWith, staticValueToAST } from "@matra/core"
import { toHTML } from "@matra/html"

const ast = staticValueToAST(evaluateStatic(parse('<p.lead>Hello</p>')))
toHTML(ast)
// <p class="lead">Hello</p>
```

Domain packages implement `MatraRenderer`, also callable through
`renderWith(renderer, ast, options)`. Evaluate source expressions before rendering.
`evaluatePropExpressions(ast, evaluator)` is a separate helper for property
expressions in document ASTs constructed by the host.

## JSONMatra file family

```text
.matra.json  = strict JSON-compatible Matra exchange format
.matra.js    = JavaScript-compatible Matra generation module
.jsonm       = experimental source placeholders
```

`loadMatra(path)` reads `.matra.json` with `JSON.parse`, and loads the default
export of a trusted JavaScript module for `.matra.js`. The latter executes
arbitrary JavaScript. Currently `.jsonm` only preserves tagged `matra.doc` and
`matra.expr` sources as placeholders; it is not a general JSON superset parser
or evaluator.

```js
import { matra, normalizeMatra } from "@matra/core"

export default matra.ast({
  tag: "article",
  props: {},
  children: ["Hello"],
})
```

`normalizeMatra()` and `matra.ast()` normalize host values. Their acceptance
boundary is not document data model validation. Use JSON-compatible values for
interchange and output, and satisfy each renderer's input contract.
`matra.doc` and `matra.expr` preserve source without executing it.

## Markdown documents

`extractMatraMarkdown(markdown, { entry: "page.matra" })` extracts a named fence.
It does not resolve or execute JavaScript dependencies. Pass its `.source` to
`parse()`. `extractMarkdownFences()` lists named fences.

### Experimental Node.js literate API

`@matra/core/experimental/literate` provides compilation and execution for Node.js 22/24.
Extraction into a standalone package is planned. The ordinary Core entry does
not load the Node-specific host or compiler.
This is a documented and tested public API, but stable-API compatibility is not
guaranteed. Changes or moves will include migration instructions.

```js
import { readFile } from "node:fs/promises"
import { staticValueToAST } from "@matra/core"
import { buildLiterate, runLiterate } from "@matra/core/experimental/literate"
import { toHTML } from "@matra/html"

const markdown = await readFile("web-page.md", "utf8")
const bundle = await buildLiterate(markdown, { document: "web-page.md" })
const value = await runLiterate(bundle)
const html = toHTML(staticValueToAST(value))
```

Configure `matra.entry` and optional `matra.values` in leading YAML FrontMatter.
Build does not execute document code; run returns the execution result.
Ordinary use requires no intermediate files. The subpath also exports function,
options, bundle, and error types. `LiterateError` has `code`, `document`, `path`,
`line`, and an available `cause`. JSON-serializable bundles use
`format: "matra-literate-1"` and `abi: "matra-value-1"`. Rebuild older internal
bundles that lack the ABI field.

Alongside `.js.part` value fences, `.js` fences can expose standard ESM named
exports or a default export alone. Static relative imports/re-exports between
fences in the same document and bare imports of preinstalled npm packages are
supported. Install dependencies before running; they resolve from
`runLiterate`'s `moduleRoot` (default: `process.cwd()`). The CLI uses its `ROOT`.
No automatic installation occurs. Direct Node builtin imports, dynamic imports,
cycles, and top-level await are not supported. Standard modules execute in the Node.js
process and are not sandboxed; run trusted documents only. Matra nodes are not
first-class runtime values and currently cross only as plain data.

Python `.py` fences run through the bundled Pyodide runtime. Each selected module
must declare `__all__` as a literal list/tuple of strings; its listed names are
exposed below the module path. Python
imports may target other fences in the same document or the standard library.
Declare third-party packages by name in front matter; dependency preparation
resolves versions and stores them with SHA-256 entries in per-document locks
under `.matra/deps/`. Only local
`py3-none-any` wheels are supported; build and run do not access the network.
Python values are copied through the common data subset, and synchronous functions
may be called from Matra. Python modules execute in a fresh runtime per run.
Pyodide is not a security sandbox.

The matching compiler Wasm and a version/SHA-256/ABI manifest are bundled.
After installation, Rust, a checkout, and compiler downloads are unnecessary.
Package development, build, and packing require Rust; compiler generation verifies
Stage 2/3 byte equality. `pnpm test:literate:package` validates installation outside
the checkout and Rust-free API/CLI execution. Generated Wasm is distributed but
not committed to source control.

The CLI uses the same API.

```sh
pnpm exec matra-literate build . web-page.md bundle.json
pnpm exec matra-literate run . bundle.json
```

Execute trusted documents/bundles only; there is no OS sandbox or timeout
guarantee. See the [public API contract](../../spec/literate-modules.md#v03-public-api-and-distribution-contract).
Compiler regeneration, checksums, and release provenance are documented in
the [distribution procedure](../../spec/literate-modules.md#compiler-acquisition-regeneration-and-provenance).

See [literate programming](../../spec/literate-modules.md) for execution with
published values and functions. The [Web page validation example](../html/examples/web-page.md)
generates HTML from Markdown through JavaScript integration and Wasm execution.

## TypeScript templates

The `matra` template returns source text. Ordinary string interpolation is quoted
and escaped. `matra.raw()` inserts a trusted source fragment verbatim.

```ts
import { evaluateStatic, matra, parse, staticValueToAST } from "@matra/core"

const title = "Matra & Web"
const source = matra`article { h1 { ${title} } }`
const ast = staticValueToAST(evaluateStatic(parse(source)))
```

## Standard collection functions

`Range` creates an inclusive sequence; `Map` applies a JavaScript function.

```ts
import { Map, Range, evaluateStandard } from "@matra/core"

Map(value => Number(value) ** 2, Range(1, 4))
// [1, 4, 9, 16]
evaluateStandard({ tag: "Range", props: {}, children: [1, 4] })
// [1, 2, 3, 4]
```

`evaluateStandard()` handles document ASTs containing `Range`, `Map`, `Lambda`,
`Var`, and registered functions. It is not the evaluator for the `MatraModule`
returned by v0.3 `parse()`.

## Package structure

```text
src/
├── ast/        # document types, conversion, traversal, transformation
├── program.ts  # synchronous parser entry
├── parser/     # public parse export, historical Peggy grammar assets
├── jsonmatra.ts # file input and host value helpers
├── markdown.ts # source fence extraction
├── render.ts   # renderer boundary
└── standard.ts # standard functions on document ASTs
```

Current `parse()` uses `program-base.ts`. The Peggy parser regenerated during builds
is not the current public parser. Do not edit generated files directly.

## Documentation languages

English documents use `name.md`; Japanese counterparts use `name.ja.md`.
Keep heading structure and code examples aligned.

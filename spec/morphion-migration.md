# Morphion node migration

[日本語](./morphion-migration.ja.md) | [Data model](./data-model.md)

This is a breaking v0.x change for ordinary Matra Programs and MatraJSON.
The native compiler-source profile, expression MorphionForm, and existing
`astToMorphion()` / `morphionToAST()` term-array formats are unchanged.

| Before | After |
| --- | --- |
| `[1, 2]` as a sequence | `["List", 1, 2]`, `List(1, 2)`, or `List { 1; 2 }` |
| `[]` as an empty sequence | `List()` or `List {}` |
| `if ready { [a, b] }` returning several nodes | `if ready { List { a; b } }` |
| JavaScript AST array `children: [a, b]` | `astToMatraJSON()` recursively converts it to `["List", a, b]` |
| JavaScript array `[a, b]` returned by a host function | Return an explicit `{tag: "List", props: {}, children: [a, b]}` |
| `node.length` for a node's child count | `length(node)` |
| `node[1]` for the first child | `node[0]` |
| `node[0]` for the tag | `Morphion.get(node, 0)` |
| `node.props.name` | `node.name` or `node["name"]` |
| `node.children` for iteration | Keep the List value, or construct one explicitly |
| `Card(props, [])` for empty component children | `Card(props)` or `Card(title="x") { ... }` |
| Nested arrays among HTML children | Props-free Lists are recursively expanded; Lists cannot have props |
| `["p", {"class": "lead"}, ["Hello"]]` in JSON | `[{"p": {"class": "lead"}}, "Hello"]` |

Dot names `tag`, `props`, and `children` now address same-named props.
`node[i]` on any node is a zero-based child index; Morphion exponents are unchanged.
Use `Morphion.get`, `Morphion.has`, and `Morphion.with` to access List tags and
children by exponent.
`for`, child spread, and `length(node)` accept any node. A for expression
returns a props-free List, including when no iterations complete. Host functions returning
JavaScript arrays must explicitly return nodes to participate in these operations.
Use `List { ... }` to return several nodes from a branch. Its body uses ordinary node-body
separators, not function-argument commas. The HTML renderer recursively expands props-free
Lists among children; a List with props is rejected.

`astToMatraJSON()` recursively converts ordinary JavaScript arrays inside a JavaScript AST to
List nodes. A JavaScript array returned directly by a host function is not automatically a node.
Return a node such as `{tag: "List", props: {}, children: values}` if the value must support
iteration, `length()`, or child spread. Distinguish the input contract of each API boundary.
`List` and `Rational` are ordinary shadowable constructors, not math evaluation.
The old `[]` error suggests `List()`, and a missing node `.length` suggests `length(value)`.
Both are runtime diagnostics. The current evaluator does not retain expression source positions,
so these errors do not include an offset.

Affected repository surfaces include `spec/fixtures/grammar.json`, Core parser,
conversion and browser tests, Rust seed document tests, bootstrap conformance,
`crates/matra-seed/examples/document.matra`, literate and CLI document examples,
and the root/Core READMEs. Historical archives and native array type syntax
such as `[i32]` are not migrated. The JavaScript AST stays `{tag, props, children}`.

Existing MathJSON APIs still accept MathJSON values from JavaScript value modules or math declarations.
A bracket expression such as `["Add", "x", "x"]` now constructs a Matra node and is rejected
by those APIs; it is not implicitly converted to MathJSON.

`normalizeMatra({tag: "p"})` now remains an ordinary map. Construct an empty node with
`["p"]` or the complete JavaScript AST `{tag: "p", props: {}, children: []}`.
Values must be finite JSON data: undefined, bigint, functions, symbols, cycles, sparse arrays,
and non-plain maps are rejected rather than repaired or silently omitted.

## Grouping multiple nodes

Matra Programs do not have a dedicated Fragment syntax. The existing `List { ... }` node syntax
groups multiple nodes into one List value. An if expression returns the selected block's final
expression, so wrap multiple returned nodes in a List.

```matra
let related = if showRelated {
  List {
    h2 { "Related articles" };
    p { "Excerpt" };
    a(href="/article/") { "Read more" }
  }
}
```

`List(...)` is also available, but like an ordinary function call it requires comma-separated
arguments. For a block of multiple nodes, `List { ... }` needs no argument commas.

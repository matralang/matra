# Markdown literate programming prototype

[English](./markdown-literate.md) | [日本語](./markdown-literate.ja.md)

## Scope and compatibility

Explicitly opt in through `buildMarkdownLiterate` and `runMarkdownLiterate` from
`@matra/markdown-unified/experimental/literate` on Node.js.
This implements stages 1–4 and execution budgets from stage 5 of the [work plan](./literate-markdown-plan.md).
Ordinary Markdown conversion, FrontMatter execution, Matra Program and compiler source grammar,
and the Wasm ABI remain compatible. Use trusted documents only. JavaScript VM and Pyodide are not
OS sandboxes. Enforced capabilities, total memory limits, external expansion and package imports
are outside this prototype's guarantees. Execution in the current thread has no time or call-depth limit;
optional Worker execution budgets are defined below. Stages 5–6 remain pending. No automatic fetch or install is added.

## Input and index

Supply a document ID through `buildMarkdownLiterate(source, { id, document, math })`.
The entry point is the entire document's prose, evaluated in document order. Multi-document builds
are unsupported initially. If the first AST element is H1, omit it from paths as the document title.
Subsequent headings form lexical scopes according to depth. Headings inside lists and quotes do not
introduce scopes; their contents belong to the enclosing section. Normalize display text to NFC and
compare case-sensitively. Duplicate sibling headings and reserved headings `code` and `math` are errors.
Children can access parent bindings; parents cannot implicitly access children.

Only `matra://ID/heading/name` URIs are accepted: no shorthand, query, fragment, userinfo or port.
Split raw paths before percent-decoding each segment exactly once and normalizing to NFC, without
URL normalization. Reject empty segments, `.` and `..`. Compare document IDs by the same rule.
Unknown documents produce diagnostics without network resolution. Multiple matching kinds or
languages are ambiguous, regardless of order. Qualified names are `code/python/name/add`,
`code/javascript/name/add`, `code/matra/name/add`, and `math/name/f`.
Positional forms are `code/python/1`, `code/javascript/1`, `code/matra/1`, `math/display/1`,
and `math/inline/1`, counted from 1 directly within the scope. A position selects a block, not a function.
The index retains the AST and original lines, columns and offsets.

## Binding and execution

`[f](matra://demo/calc/add)` creates a lazy binding in the link's scope.
A whole paragraph matching `**name**: expression` defines a binding only when its name is an ASCII
identifier and its right side is exactly one inline code or math node. Otherwise strong emphasis
remains ordinary Markdown. Definition paragraphs are removed from output.
Reject duplicate explicit bindings, their collisions with code/math definitions, and duplicate
names within a language in the same scope.

Prose inline code must be a single Matra expression, for example `1 + 2`, `add(3, 5)` or
`"add(3, 5)"`. Never execute the contents of a string. Use a `text` fence for literal code examples.
Binding expressions stay unevaluated until demanded and are cached per run. Function calls run
on every call. `![](matra://demo/main/sum)` also demands a value. Direct function output produces
`FUNCTION_OUTPUT`; a definitions-only block produces `NO_VALUE`. Missing values differ from `null`.
Keep ordinary links and images without fetching them. Do not evaluate code in link labels or image alt text.

Executable fences use `matra`, `javascript` (`js`), and `python` (`py`). Untagged and other fences
are display-only. Index top-level Matra `let` and `fn`, JavaScript simple variable and function declarations,
and Python functions and simple assignments. Reject import/export, asynchronous constructs and
destructuring initially. Fences are independent and receive only visible explicit bindings for
cross-block access. A final expression yields the block value. Initialize a block only on first demand
in a run. Validate unused executable fences as well. Aggregate static errors where possible and
reject the build before execution. Cyclic values produce `VALUE_CYCLE`. Stop on the first runtime
failure with reference and definition locations. Safe recursion limits belong to a later stage.

`runMarkdownLiterate(bundle, { trusted: true })` creates a fresh run and returns `markdown` and
`stats` (block initialization, binding evaluation and call counts). The explicit trust acknowledgement
is required. Serialize values into safely escaped Markdown code spans: quote strings using JSON and
use JSON for compound values. Escape expanded `|` characters inside GFM tables. Validate data without invoking accessors and reject symbol keys, proxies and non-JSON properties.
Serialize math values back into TeX math. Preserve definition sources.
Never share values or Python/JavaScript state across runs.

## Math adapter

Pass `createMarkdownMathAdapter()` from `@matra/math-compute-engine` as `math`.
Parse inline/display math and individual rows of `aligned`. Variables and parameters are single
ASCII letters; functions use a single letter or `\operatorname{fib}`. Document bindings may use
longer names. Allow same-scope acyclic references such as `f(x)=x^2` and `g(x)=f(x)+1` and access to
parent definitions. Identically named definitions in different scopes are independent.
Definitions-only math blocks have no return value. Preserve exact MathJSON for anonymous expressions,
without decimal approximation. Diagnose direct/indirect math cycles (including math binding right-hand sides), conditionals, and unresolved
user functions at build time. Preserve free symbolic variables as symbolic expressions.

## Examples and rendering

The [addition example](../packages/markdown-unified/examples/addition.md) outputs `8` twice, with one
`sum` evaluation and one Python block initialization. Removing both references makes both counts zero.
A new run evaluates again. `**sum**: add` remains ordinary emphasis.
`matra://demo/calc/code/python/99` produces `UNRESOLVED_REFERENCE` at the reference.
Static diagnostics include `code`, `document`, `position`, and definition locations in `related`.

The [golden ratio example](../packages/markdown-unified/examples/golden-ratio.md) retains the exact
square root and fraction. Source uses standard fences and math for VS Code and GitHub.
CommonMark alone does not specify math rendering and shows the original TeX.
Ordinary previews have no service to resolve `matra://` images, so empty alt text may render invisibly.
Actual VS Code and GitHub previews are not covered by automated tests.

## Stage 5: execution budgets for trusted inputs

`runMarkdownLiterate(index, { trusted: true, limits: { timeoutMs, heapMb, maxCallDepth } })`
rebuilds and executes the original source in a separate Worker using the adapters' Worker descriptors.
Omitting `limits` preserves the existing execution in the current thread. Reject bounded runs using
custom adapters without Worker descriptors with `UNSUPPORTED_ADAPTER`; never fall back to an unbounded run.
Grammar, AST semantics, and the Wasm ABI do not change.

Each limit is an integer from 1 through `2^31-1`, defaulting to `timeoutMs: 30000`, `heapMb: 128`, and `maxCallDepth: 128`.
Wall time includes Worker startup, validation, Python setup, execution, and serialization.
The parent terminates the Worker on expiration and returns `LIMIT_TIME`. V8 old-generation heap
exhaustion produces `LIMIT_HEAP`. This uses [Node Worker resourceLimits](https://nodejs.org/api/worker_threads.html#new-workerfilename-options)
and limits JavaScript heap, not ArrayBuffer, Wasm memory, or total process memory.
Reject parent V8 heap flags that override the Worker configuration with `LIMIT_CONFIGURATION`.
Do not inherit parent preloads, loaders or `NODE_OPTIONS`; adapters must be distributed JavaScript.
Pass an `AbortSignal` as `signal` to cancel before or during execution with `CANCELLED`.
Wait for Worker termination on success, failure, and cancellation.

Count Matra functions, ordinary JavaScript functions/arrows/methods, and Python document functions
against one call depth. Exceeding it produces `LIMIT_RECURSION`, including self-recursion inside a fence.
Depth accounting covers functions defined in fences; dynamically generated code such as `eval` is outside this guarantee.
Allow terminating mutual recursion across blocks and languages. Value cycles still produce `VALUE_CYCLE`.
Catching a budget exception in document code cannot turn a failed run into a success. Report the
reference and last known definition. Send Worker progress on evaluation demands and block initialization,
not on every recursive call.

This remains a trusted-input facility. Workers, VM and Pyodide do not provide a permission sandbox.
There is no guarantee that clock, randomness, files, or network access through standard APIs is denied.
Enforceable capabilities, explicit host APIs, dependency initialization, and total memory limits
including Wasm remain stage 5 work. This does not complete stage 5 or support untrusted inputs.

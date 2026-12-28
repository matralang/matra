# Markdown literate programming work plan

[English](./literate-markdown-plan.md) | [日本語](./literate-markdown-plan.ja.md)

Status: A trusted-input prototype of stages 1–4 is implemented; see the [prototype contract](./markdown-literate.md).
Stage 5 includes Worker budgets, brokered capabilities and RSS monitoring, plus hard memory limits
through Linux cgroup v2 and Windows Job Objects. macOS RSS monitoring, untrusted inputs, stage 6
dependencies and release decisions remain pending. [Specification index](./README.md)

## Goals and compatibility

Authors should be able to arrange prose, equations, and code in the order that best suits readers
and compute results from the same document. They should not have to rearrange the text to match
execution order or write an equation for display and then implement it again in code.
Prioritize rendering in VS Code and on GitHub, followed by CommonMark and then specialized environments.
Keep the source readable even where math rendering is unavailable. Previews need not execute the document.

The [current literate programming model](./literate-modules.md) selects virtual files through
`matra.entry` and `matra.values` in FrontMatter. The existing TeX adapter exposes definitions
under their mathematical names and disallows implicit references to other definitions.
This plan instead discovers definitions from the document structure and evaluates only the values needed.
Test the new rules as an opt-in experiment without changing ordinary Markdown rendering or how existing
documents run. The work concerns Markdown loading and the runtime host. We do not expect changes to
the Matra Program grammar, compiler source grammar, or Wasm ABI.

## First examples to support

The following prototype input has the document ID `demo`. It explains the calculation before defining it.

````markdown
# Addition example

## main

[add](matra://demo/calc/add)

**sum**: `add(3, 5)`

The sum is `sum`. Referencing it again gives `sum`.

## calc

```python
def add(x, y):
    return x + y
```
````

The preview shows the original code. At runtime, the link binds the function. The `sum` definition
neither performs the calculation nor produces output. The first reference in the prose triggers
the addition. Both references display `8` as inline code, but the addition runs only once per run.
Removing both references leaves syntax validation in place without initializing the Python block or calling `add`.

The next example references an anonymous display equation without adding an identifier to the TeX itself.

```markdown
## constants

$$
\frac{1+\sqrt{5}}{2}
$$

## result

[golden_ratio](matra://demo/constants/math/display/1)

The golden ratio is ![](matra://demo/result/golden_ratio).
```

Serialize the exact result back to TeX rather than approximating it as a decimal.
Ordinary previews can show the original equation but may not resolve `matra://` image references.
Check how links and alternative text appear as well.

## Agreed design principles

### Document structure and name resolution

- Index the Markdown AST rather than the rendered DOM. Retain each element's source location.
  Headings introduce lexical scopes. Children can see parent definitions, but parents cannot
  implicitly reference child definitions. Duplicate headings under the same parent are errors.
- In `matra://demo/...`, `demo` identifies a document or namespace within the build, not a DNS or HTTP destination.
  Use the heading's display text rather than a renderer-generated slug. Prefer ASCII letters, digits,
  `_`, and `-`, but allow characters such as Japanese text. Percent-encode other punctuation and symbols.
  Split the path into segments before decoding each segment exactly once.
- Normally resolve references by definition name, as in `calc/add`. Report ambiguity rather than choosing
  by source order. Reject duplicate definitions within the same scope, kind, and language, as well as
  collisions between explicit bindings and code definitions.
- Interim positional references include `calc/code/python/1`, `calc/code/javascript/1`, and `calc/math/display/1`.
  Count from 1 separately for each kind and language directly in the specified scope, excluding child sections.
  Prefer names because insertions can change positions. A block number selects the entire block, not a function within it.

### Binding, evaluation, and output

| Markdown | Meaning at runtime |
| --- | --- |
| `[f](matra://demo/calc/add)` | `Bind`: bind the target to `f` without calling it. |
| `**name**: expression` | Bind lazily only when both an identifier and an expression are present. Otherwise retain ordinary strong emphasis. |
| `` `f(3, 5)` `` | In prose, request the value and display the result as code. On the right-hand side of a binding, capture the expression. |
| `` `"f(3, 5)"` `` | Treat the value as a string without executing its contents. |
| `![](matra://demo/main/sum)` | `Expand`: insert the value without automatically calling functions. |

- Each code fence is an independent unit of evaluation. Discover definition names statically and pass
  dependencies between blocks through explicit `Bind` operations. If the last statement is an expression,
  return its value. Definitions in a definitions-only block are accessible by name, but requesting a value
  for the block itself produces a diagnostic.
- Validate syntax in executable languages even for unreferenced blocks. Do not parse display-only fences
  such as `text` as executable code. Collect static errors where possible and do not start execution if any
  exist. Stop at the first runtime failure and report both the reference and definition locations.
- Initialize values, blocks, and dependency modules on first demand and reuse them only within that run.
  Execute each function call separately. Reject cyclic value dependencies. Allow direct recursion in code
  and mutual recursion across blocks, subject to resource limits.
- Quote strings, distinguish numbers from booleans in the output, and use JSON for compound values by default.
  Distinguish the absence of a value from `null`. Never turn a missing value into an empty string.

### TeX math

- Support inline and display math. Variable names consist of one character. Function names use one character
  or an explicit name such as `\operatorname{fib}`. Document bindings may have longer names.
- Index each definition in an `aligned` environment separately. A math block containing only definitions
  has no single return value. Allow acyclic references within a scope, as in `f(x)=x^2` and `g(x)=f(x)+1`.
- Preserve symbolic expressions and exact values in MathJSON. Approximate only on explicit request.
  Serialize math values back to TeX on expansion. Initially, report diagnostics for conditionals and
  direct or indirect recursion. Recursive TeX definitions of the Fibonacci sequence are future work.

### Runtime host and external dependencies

- Grant no external capabilities by default. Expose only those the host grants for a run through explicit APIs:
  clock access, randomness, workspace file reads and writes, and network access to approved origins.
  Report unauthorized use as a structured error naming the capability and the source of the request.
  The host controls execution time, memory, and recursion depth limits.
- Matra does not automatically fetch ordinary external links or images. Fetch display resources or data only
  when the document explicitly requests external expansion and the host grants network access. Never execute
  fetched code. Reuse responses to external expansions within a run. A retrieval timestamp does not establish
  content identity. Use content hashes or saved responses when reproducibility across runs matters.
- Manage future npm and Python dependencies through native `import` statements and project lockfiles.
  Do not automatically install packages at runtime. Apply the same capability restrictions during dependency initialization.

## Implementation stages and acceptance criteria

| Stage | Work | Acceptance criteria |
| --- | --- | --- |
| 1. Specification and examples | Draft Japanese and English specifications covering differences from current behavior, the open questions below, and accepted and rejected inputs. | Reviewers can check the preview, runtime result, evaluation count, and diagnostic locations for each example. |
| 2. Document index | Review existing Markdown parsing. Collect headings, definitions, and locations from the AST before rendering and resolve URIs. | Tests cover forward references, Japanese names, nesting, duplicates, ambiguity, and out-of-range positions without executing code. |
| 3. Minimal execution path | Connect `Bind`, inline expressions, value caching, and output. Start with Matra expressions, then support the Python addition example. | The example performs no addition when unused, one addition for two references, and a fresh calculation on a new run. |
| 4. Math integration | Extend the existing Compute Engine adapter with scopes, multiple definitions, dependency resolution, and TeX output. | Tests verify the exact golden ratio, independent functions sharing a name, acyclic references, and diagnostics for cycles and conditionals. |
| 5. Multilingual execution and limits | Verify independent fences, explicit dependencies, module initialization, capabilities, and resource limits for each language. Apply hard memory limits through cgroup v2 on Linux and Job Objects on Windows. | Unauthorized operations, value cycles, and exceeded limits stop execution. Authorized operations and terminating mutual recursion work. Fail closed when an OS memory limit cannot be configured. |
| 6. Integration and release decision | Test external expansion and dependency management separately. Check existing APIs and CLI for regressions, rendering compatibility, and migration steps. | Document supported environments and guarantees. Existing documents trigger no additional implicit execution or network requests. |

Stages 3 and 4 form the first prototype milestone. Neither networking nor package management is a prerequisite.
Start investigating the feasibility of stage 5 alongside stage 1. Simply withholding injected APIs does not
prevent access through standard APIs. Limit the prototype to trusted inputs. Do not advertise restricted
execution in environments that cannot enforce the restrictions.

## Open questions before specification

The [prototype contract](./markdown-literate.md) settles initial rules for IDs, entry points, headings,
URIs, binding right-hand sides and supported languages. External expansion, dependency management
and enforceable runtime restrictions remain open.

1. How are document IDs and entry points supplied? When does the title heading appear in a path?
   What shorthand should references within the same document use?
2. How should heading names be normalized in Unicode? How should reserved path collisions be resolved?
   How can references distinguish functions with the same name in different languages without relying on positions?
3. Where does a binding's right-hand side end? How should fences without language tags be handled?
   Which code definitions should be indexed? What diagnostic should direct expansion of a function value produce?
4. What syntax distinguishes explicit external expansion from ordinary external images? Which requests can share
   a response? Where should synchronous evaluation meet asynchronous retrieval?
5. How will the new model coexist with existing dependency declarations and locking? Which environments can
   enforce restrictions? What limits and diagnostic formats should the host use?

General AST queries, TeX recurrences and conditionals, and an image service for previews are outside the initial scope.

## Verification

- [Markdown conversion](../packages/markdown-unified/src/index.mjs): `pnpm --filter @matra/markdown-unified run test`
- [Execution budgets](../packages/markdown-unified/tests/literate-limits.test.mjs): `node --test packages/markdown-unified/tests/literate-limits.test.mjs`
- [Math adapter](../packages/math-compute-engine/): `pnpm --filter @matra/math-compute-engine run test`
- [Literate runtime](../packages/core/src/literate/): `node --test crates/matra-seed/tests/literate-runtime.test.mjs`
- During integration, run `pnpm run typecheck`, `pnpm run lint`, and `git diff --check`.
  Run `pnpm test:literate:package` in one environment for release preparation or distribution-boundary
  changes (`exports`, `files`, dependencies, bundled compiler, etc.). Ordinary feature changes can skip package verification.
  Preview the examples in VS Code and on GitHub, and record differences in CommonMark rendering.

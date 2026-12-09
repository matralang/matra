# Matra Command

[English](./README.md) | [日本語](./README.ja.md)

`@matra/command` turns Matra `command(...)` nodes into explicit, inspectable
execution plans. Parsing and planning are side-effect free. A local process is
started only after the plan has passed an explicit capability policy and the
caller invokes `executePlan()`.

Matra sequence props such as `args`, `requires`, and capability paths accept props-free List nodes.
The JavaScript API also accepts arrays. Lists in `stdin` are converted recursively to JSON arrays
when constructing the execution plan; other unevaluated nodes are rejected.

```matra
command(
  program="python",
  args=["List", "scripts/solve.py", "--format", "json"],
  stdin={problem: 42},
  stdout="json",
  bind="solution",
  timeout=30000,
  capabilities={
    read: ["List", "./data"],
    write: ["List", "./out"],
    network: false
  }
) {}
```

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"
import { authorizePlan, executePlan, planCommands } from "@matra/command"

const source = `command(
  program="python",
  args=["scripts/solve.py", "--format", "json"],
  stdin={problem: 42},
  stdout="json",
  bind="solution",
  timeout=30000,
  capabilities={read: ["./data"], write: ["./out"], network: false}
) {}`
const ast = staticValueToAST(evaluateStatic(parse(source, { locations: true })))
const plan = planCommands(ast)

// Display or audit `plan` before granting authority.
const authorized = authorizePlan(plan, {
  commands: ["python"],
  read: ["./data"],
  write: ["./out"],
  network: false,
})

const result = await executePlan(authorized)
```

## Node.js code blocks

For small integration code, `nodejs` is a managed convenience adapter. The
block receives parsed standard input as `input`; either return a value or call
`emit(value)`. Async code and `await` are supported.

```matra
nodejs(stdout="json", bind="answer") {
return { answer: 6 * 7 }
}
```

The body is preserved as JavaScript source. A `}` inside a string, comment,
regular expression, or template literal does not close the block. Browser
applications can import `@matra/command/browser` and call
`executeNodejsBlock()`. Browser blocks run in a disposable Web Worker; Node
APIs and arbitrary terminal commands are unavailable. This is not an OS
security sandbox, so only execute code the user has chosen to run.
The old `nodejs[...]` form with a backtick-delimited body is not accepted.

## Protocol v0.1

The standard node is `command` with no children and these props:

| Prop | Type | Default |
| --- | --- | --- |
| `program` | non-empty string | required |
| `args` | string array | `[]` |
| `cwd` | string | process default |
| `env` | string map | `{}` |
| `stdin` | JSON-compatible value or `{ref: "binding"}` | none |
| `stdout` | `text`, `json`, `ndjson`, or `binary` | `text` |
| `stderr` | `text` or `ignore` | `text` |
| `timeout` | non-negative milliseconds | none |
| `allowFail` | boolean | `false` |
| `id` | string | generated |
| `bind` | string | none; also becomes the default id |
| `requires` | id/binding string array | `[]` |
| `produces` | path string array | `[]` |
| `capabilities` | `{commands, read, write, network}` | inferred/minimal |

`program` and `args` are passed directly to `child_process.spawn()` with
`shell: false`. Shell parsing, interpolation, and implicit command execution
are intentionally absent. File declarations are authorization metadata; the
runtime does not claim to sandbox the child process by itself. For a hard
sandbox, supply a restricted process adapter or run Matra inside an OS/container
sandbox.

Commands are topologically ordered by `requires`. A failed command produces a
structured result, and dependent commands are marked `skipped`. JSON and NDJSON
outputs are validated as JSON-compatible Matra values.

The CLI's `matra install [DOCUMENT]` (alias: `matra deps install [DOCUMENT]`),
`matra deps install npm DOCUMENT`, and
`matra deps install python DOCUMENT` workflows also use Matra Command to run
each planned dependency preparation step after explicit user confirmation.
Combined installation confirms the whole plan once, then runs npm followed by Python.
They request network access, disable npm lifecycle scripts, and store separate
per-document npm and Python manifests and locks under `.matra/deps/`.

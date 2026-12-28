import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import {
  buildMarkdownLiterate,
  runMarkdownLiterate,
} from "@matra/markdown-unified/experimental/literate"
import { createMarkdownMathAdapter } from "@matra/math-compute-engine"

const build = source =>
  buildMarkdownLiterate(source, {
    id: "demo",
    document: "math.md",
    math: createMarkdownMathAdapter(),
  })
const run = async source => runMarkdownLiterate(await build(source), { trusted: true })
const rejects = (source, code) =>
  assert.rejects(build(source), error => {
    assert.ok(
      error.diagnostics.some(item => item.code === code),
      error.message,
    )
    return true
  })

test("anonymous golden ratio remains exact through Bind and Expand", async () => {
  const source = await readFile(
    new URL("../../markdown-unified/examples/golden-ratio.md", import.meta.url),
    "utf8",
  )
  const result = await run(source)
  assert.match(result.markdown, /黄金比は \$.*\\sqrt\{5\}.*\$ です。/)
  assert.doesNotMatch(result.markdown, /1\.618/)
  assert.deepEqual(result.stats, { blocks: 1, bindings: 1, calls: 0 })
  assert.equal((await run(source)).markdown, result.markdown)
})

test("aligned definitions have separate names, acyclic forward dependencies and exact output", async () => {
  const source =
    String.raw`## calc

$$
\begin{aligned}
g(x) &= f(x) + 1 \\
f(x) &= x^2
\end{aligned}
$$

` + "`g(3)` `f(3)`"
  const result = await run(source)
  assert.match(result.markdown, /\$10\$ \$9\$$/)
  assert.deepEqual(result.stats, { blocks: 1, bindings: 0, calls: 3 })
  await assert.rejects(
    run(`${source}\n\n![](matra://demo/calc/math/display/1)`),
    error => error.code === "NO_VALUE",
  )
})

test("independent scopes and parent math dependencies resolve without global name collisions", async () => {
  const source =
    "## first\n\n$f(x)=x^2$\n\n### child\n\n$g(x)=f(x)+1$\n\n`g(3)`\n\n## second\n\n$f(x)=x+2$\n\n`f(3)`\n\n## main\n\n[a](matra://demo/first/math/name/f)\n\n[b](matra://demo/second/math/name/f)\n\n`a(4)` `b(4)`"
  assert.match((await run(source)).markdown, /\$16\$ \$6\$$/)
})

test("inline expressions, explicit function names, value declarations and math binding RHS", async () => {
  const source = String.raw`## calc

$a=2$

$\operatorname{square}(x)=x^2+a$

**answer**: $\operatorname{square}(3)$

![](matra://demo/calc/answer)
`
  assert.match((await run(source)).markdown, /\$11\$\s*$/)
  const anonymous = await run("## calc\n\n$\\frac{1}{3}$\n\n![](matra://demo/calc/math/inline/1)")
  assert.match(anonymous.markdown, /\$\\frac\{1\}\{3\}\$$/)
})

test("math cycles, conditionals, unsupported names, duplicate declarations and unknown functions fail statically", async () => {
  await rejects("$f(x)=f(x)+1$", "TEX_CYCLE")
  await rejects("$f(x)=g(x)+1$\n\n$g(x)=f(x)+1$", "TEX_CYCLE")
  await rejects("$a=b+1$\n\n$b=a+1$", "TEX_CYCLE")
  await rejects(String.raw`$f(x)=\begin{cases}1&x=0\\x&x>0\end{cases}$`, "TEX_CONDITIONAL")
  await rejects("$f(x)=g(x)+1$", "TEX_UNRESOLVED_FUNCTION")
  await rejects("$fib(x)=x+1$", "TEX_DECLARATION")
  await rejects("$f(x,x)=x$", "TEX_DECLARATION")
  await rejects("$f(x)=x$\n\n$f(x)=x+1$", "DUPLICATE_DEFINITION")
})

test("free variables stay symbolic, normal math functions work and function values are not auto-called", async () => {
  const symbolic = await run("$x^2+1$\n\n![](matra://demo/math/inline/1)")
  assert.match(symbolic.markdown, /x\^\{?2\}?/)
  const builtin = await run("$\\sin(0)$\n\n![](matra://demo/math/inline/1)")
  assert.match(builtin.markdown, /\$0\$$/)
  await assert.rejects(
    run("$f(x)=x$\n\n![](matra://demo/f)"),
    error => error.code === "FUNCTION_OUTPUT",
  )
  await assert.rejects(
    run("$\\frac{1}{0}$\n\n![](matra://demo/math/inline/1)"),
    error => error.code === "MATH_DOMAIN",
  )
})

test("math validates cycles before simplification and accepts sized parentheses", async () => {
  await rejects("$f(x)=0*f(x)$", "TEX_CYCLE")
  const result = await run("$f(x)=x^2$\n\n$g(x)=f\\left(x\\right)+1$\n\n`g(3)`")
  assert.match(result.markdown, /\$10\$$/)
  await assert.rejects(build("## calc\n\n$f(x)=g(x)$"), error => {
    assert.equal(error.diagnostics[0].position.start.line, 3)
    return true
  })
})

test("unused math cycles through binding right-hand sides and URI aliases fail during build", async () => {
  await rejects("**a**: $b+1$\n\n$b=a+1$", "TEX_CYCLE")
  await rejects("**a**: $b+1$\n\n**b**: $a+1$", "TEX_CYCLE")
  await rejects(
    "[a](matra://demo/other/b)\n\n$f(x)=a(x)$\n\n## other\n\n[f](matra://demo/f)\n\n$b(x)=f(x)$",
    "TEX_CYCLE",
  )
  const result = await run("**a**: $b+1$\n\n$b=2$\n\n![](matra://demo/a)")
  assert.match(result.markdown, /\$3\$$/)
})

test("math adapter reconstructs in a Worker with the same exact output", async () => {
  const index = await build("$f(x)=x^2$\n\n$g(x)=f(x)+1$\n\n`g(3)`")
  const expected = await runMarkdownLiterate(index, { trusted: true })
  assert.deepEqual(
    await runMarkdownLiterate(index, { trusted: true, limits: { timeoutMs: 10000 } }),
    expected,
  )
})

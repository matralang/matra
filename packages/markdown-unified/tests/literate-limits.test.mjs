import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import {
  buildMarkdownLiterate,
  MarkdownLiterateError,
  runMarkdownLiterate,
} from "../src/literate.mjs"

const fence = (language, source) => `\`\`\`${language}\n${source}\n\`\`\``
const build = source => buildMarkdownLiterate(source, { id: "demo", document: "limits.md" })
const run = (index, limits = {}, extra = {}) =>
  runMarkdownLiterate(index, { trusted: true, limits, ...extra })
const recursion = {
  matra: "fn f(n) { if (n == 0) { return 1 }; return f(n - 1) }",
  javascript: "function f(n) { if (n === 0) return 1; return f(n-1) }",
  python: "def f(n):\n    if n == 0:\n        return 1\n    return f(n-1)",
}

function failure(code) {
  return error => {
    assert.ok(error instanceof MarkdownLiterateError, error.message)
    assert.equal(error.code, code, error.message)
    assert.equal(error.diagnostics[0].document, "limits.md")
    assert.ok(error.diagnostics[0].position.start.line > 0)
    return true
  }
}

test("bounded runs preserve results, counts, laziness and fresh state for all three languages", async () => {
  for (const [language, source] of Object.entries(recursion)) {
    const index = await build(
      `${fence(language, source)}\n\n**answer**: \`f(8)\`\n\n\`answer\` \`answer\``,
    )
    const expected = await runMarkdownLiterate(index, { trusted: true })
    assert.deepEqual(await run(index, { maxCallDepth: 9 }), expected)
    assert.deepEqual(await run(index, { maxCallDepth: 9 }), expected)
    await assert.rejects(run(index, { maxCallDepth: 8 }), error => {
      failure("LIMIT_RECURSION")(error)
      assert.ok(error.diagnostics[0].related.length)
      return true
    })
    const unused = await run(await build(fence(language, source)), { maxCallDepth: 1 })
    assert.deepEqual(unused.stats, { blocks: 0, bindings: 0, calls: 0 })
  }
})

test("JavaScript arrows, nested expressions and methods keep directives and enforce depth", async () => {
  for (const source of [
    "const f = n => n === 0 ? 1 : f(n-1)",
    "const f = n => (n === 0 ? 1 : f(n-1))",
    "const f = function(n) { 'use strict'; if(n === 0) return this === undefined ? 1 : 0; return f(n-1) }",
    "const object = { f(n) { if(n === 0) return 1; return this.f(n-1) } }; const f = n => object.f(n)",
    "const f = (() => n => n === 0 ? 1 : f(n-1))()",
    "const __matra_enter = 4; const __matra_leave = 5; const f = n => n === 0 ? __matra_enter + __matra_leave : f(n-1)",
  ]) {
    const index = await build(`${fence("js", source)}\n\n\`f(6)\``)
    assert.deepEqual(
      await run(index, { maxCallDepth: 20 }),
      await runMarkdownLiterate(index, { trusted: true }),
    )
    await assert.rejects(run(index, { maxCallDepth: 3 }), failure("LIMIT_RECURSION"))
  }
})

test("terminating mutual recursion crosses independent Matra, JavaScript and Python fences", async () => {
  const source = `## first\n\n[next](matra://demo/second/g)\n\n${fence("matra", "fn f(n) { if (n == 0) { return true }; return next(n - 1) }")}\n\n## second\n\n[next](matra://demo/third/h)\n\n${fence("js", "function g(n) { if (n === 0) return false; return next(n - 1) }")}\n\n## third\n\n[next](matra://demo/first/f)\n\n${fence("python", "def h(n):\n    if n == 0:\n        return True\n    return next(n-1)")}\n\n## main\n\n[start](matra://demo/first/f)\n\n\`start(6)\` \`start(7)\``
  const index = await build(source)
  assert.match((await run(index, { maxCallDepth: 20 })).markdown, /`true` `false`$/)
  await assert.rejects(run(index, { maxCallDepth: 4 }), failure("LIMIT_RECURSION"))
})

test("catching depth exceptions cannot turn an exceeded budget into a successful run", async () => {
  const sources = {
    javascript: "function f(n) { try { return f(n+1) } catch { return 1 } }",
    python: "def f(n):\n    try:\n        return f(n+1)\n    except Exception:\n        return 1",
  }
  for (const [language, source] of Object.entries(sources)) {
    await assert.rejects(
      run(await build(`${fence(language, source)}\n\n\`f(0)\``), { maxCallDepth: 5 }),
      failure("LIMIT_RECURSION"),
    )
  }
})

test("wall time terminates top-level and called infinite loops without blocking the parent", async () => {
  const loops = {
    matra: "while (true) {}",
    javascript: "while (true) {}",
    python: "while True:\n    pass",
  }
  for (const [language, source] of Object.entries(loops)) {
    const index = await build(`${fence(language, source)}\n\n![](matra://demo/code/${language}/1)`)
    let heartbeat = false
    const timer = setTimeout(() => {
      heartbeat = true
    }, 20)
    try {
      await assert.rejects(
        run(index, { timeoutMs: language === "python" ? 8000 : 1000 }),
        error => {
          failure("LIMIT_TIME")(error)
          assert.ok(error.diagnostics[0].related.length, "The loop started before the deadline")
          return true
        },
      )
      assert.equal(heartbeat, true)
    } finally {
      clearTimeout(timer)
    }
  }
  const index = await build(`${fence("js", "function f() { while (true) {} }")}\n\n\`f()\``)
  await assert.rejects(run(index, { timeoutMs: 1000 }), error => {
    failure("LIMIT_TIME")(error)
    assert.equal(error.diagnostics[0].position.start.line, 5)
    assert.equal(error.diagnostics[0].related[0].position.start.line, 1)
    return true
  })
})

test("heap exhaustion is reported and later runs still work", async () => {
  const index = await build(
    `${fence("js", 'const values = []; while(true) values.push({ value: "x".repeat(1024) })')}\n\n![](matra://demo/code/javascript/1)`,
  )
  await assert.rejects(run(index, { heapMb: 32, timeoutMs: 10000 }), failure("LIMIT_HEAP"))
  assert.equal((await run(await build("`1+2`"))).markdown, "`3`")
})

test("cancellation works before startup and during computation, including signal-only runs", async () => {
  const index = await build(
    `${fence("js", "while (true) {} ")}\n\n![](matra://demo/code/javascript/1)`,
  )
  await assert.rejects(run(index, {}, { signal: AbortSignal.abort() }), failure("CANCELLED"))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1000)
  try {
    await assert.rejects(
      runMarkdownLiterate(index, { trusted: true, signal: controller.signal }),
      failure("CANCELLED"),
    )
  } finally {
    clearTimeout(timer)
  }
  assert.equal((await run(await build("`3`"))).markdown, "`3`")
})

test("invalid limits and adapters without Worker descriptors fail before execution", async () => {
  const index = await build("`1+2`")
  for (const limits of [
    null,
    [],
    { timeoutMs: 0 },
    { timeoutMs: NaN },
    { heapMb: -1 },
    { maxCallDepth: 1.5 },
    { memoryMb: 0 },
    { typo: 1 },
    { timeoutMs: 2 ** 31 },
  ]) {
    await assert.rejects(run(index, limits), TypeError)
  }
  await assert.rejects(run(index, {}, { signal: {} }), TypeError)
  await assert.rejects(runMarkdownLiterate(index, { limits: {} }), /trusted/)
  const custom = { ...index, code: { ...index.code, worker: undefined } }
  await assert.rejects(run(custom), failure("UNSUPPORTED_ADAPTER"))
})

test("hard memory limits fail closed without an OS memory-limit backend", {
  skip: process.platform === "win32",
}, async () => {
  const configuredRoot = process.env.MATRA_CGROUP_ROOT
  delete process.env.MATRA_CGROUP_ROOT
  try {
    await assert.rejects(
      run(await build("`1+2`"), { memoryMb: 128 }),
      failure("UNSUPPORTED_MEMORY_LIMIT"),
    )
  } finally {
    if (configuredRoot !== undefined) process.env.MATRA_CGROUP_ROOT = configuredRoot
  }
})

test("parent heap flags cannot silently override the requested Worker budget", () => {
  const entry = new URL("../src/literate.mjs", import.meta.url).href
  const source = `import {buildMarkdownLiterate,runMarkdownLiterate} from ${JSON.stringify(entry)};
    const index = await buildMarkdownLiterate("", { id: "demo" });
    try { await runMarkdownLiterate(index, { trusted: true, limits: {} }); process.exitCode = 1; }
    catch (error) { if (error.code !== "LIMIT_CONFIGURATION") throw error; }`
  const result = spawnSync(
    process.execPath,
    ["--max-old-space-size=512", "--input-type=module", "--eval", source],
    { encoding: "utf8", timeout: 10000 },
  )
  assert.equal(result.status, 0, result.stderr)
})

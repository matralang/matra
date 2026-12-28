import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { createUnifiedMarkdown } from "../src/index.mjs"
import {
  buildMarkdownLiterate,
  MarkdownLiterateError,
  resolveMarkdownReference,
  runMarkdownLiterate,
} from "../src/literate.mjs"

const build = (source, options = {}) => buildMarkdownLiterate(source, { id: "demo", ...options })
const run = index => runMarkdownLiterate(index, { trusted: true })
const fence = (language, source) => `\`\`\`${language}\n${source}\n\`\`\`\n`
const rejects = (source, code) =>
  assert.rejects(build(source), error => {
    assert.ok(error instanceof MarkdownLiterateError)
    assert.ok(
      error.diagnostics.some(item => item.code === code),
      error.message,
    )
    assert.ok(error.diagnostics.every(item => item.position?.start.line > 0))
    return true
  })

test("Python addition is lazy, cached within a run, and reset between runs", async () => {
  const source = await readFile(new URL("../examples/addition.md", import.meta.url), "utf8")
  const index = await build(source)
  const first = await run(index)
  assert.equal((first.markdown.match(/`8`/g) ?? []).length, 2)
  assert.deepEqual(first.stats, { blocks: 1, bindings: 2, calls: 1 })
  assert.deepEqual(await run(index), first)
  const unused = await run(
    await build(source.replace("合計は `sum` です。もう一度参照しても `sum` です。", "")),
  )
  assert.deepEqual(unused.stats, { blocks: 0, bindings: 0, calls: 0 })
  await assert.rejects(runMarkdownLiterate(index), /trusted/)
})

test("Matra and JavaScript fences expose names and independent final values", async () => {
  for (const [language, source] of [
    ["matra", "fn add(x, y) { return x + y }"],
    ["javascript", "function add(x, y) { return x + y }"],
  ]) {
    const index = await build(
      `## main\n\n[f](matra://demo/calc/add)\n\n**sum**: \`f(3, 5)\`\n\n\`sum\` \`sum\` \`f(1,2)\`\n\n## calc\n\n${fence(language, source)}`,
    )
    const result = await run(index)
    assert.match(result.markdown, /`8` `8` `3`/)
    assert.deepEqual(result.stats, { blocks: 1, bindings: 2, calls: 2 })
  }
  for (const language of ["matra", "javascript", "python"]) {
    const source =
      language === "matra"
        ? "let x = 5\nx + 3"
        : language === "javascript"
          ? "const x = 5;\nx + 3"
          : "x = 5\nx + 3"
    const result = await run(
      await build(
        `## calc\n\n${fence(language, source)}\n![](matra://demo/calc/code/${language}/1)`,
      ),
    )
    assert.match(result.markdown, /`8`$/)
  }
})

test("forward URI references, Unicode normalization, encoded path segments, lexical scopes", async () => {
  const index = await build(
    "# Title\n\n## main\n\n[v](matra://demo/%E8%A8%88%E7%AE%97%2F%E5%BC%8F/value)\n\n`v`\n\n## 計算/式\n\n**value**: `8`\n\n### 子\n\n`value`\n",
  )
  assert.match((await run(index)).markdown, /`8`/)
  assert.equal(resolveMarkdownReference(index, "matra://demo/計算%2F式/value").name, "value")
  const normalized = await build("## cafe\u0301\n\n**n**: `3`\n\n![](matra://demo/caf%C3%A9/n)")
  assert.match((await run(normalized)).markdown, /`3`$/)
  const once = await build("## %2F\n\n**n**: `7`\n\n![](matra://demo/%252F/n)")
  assert.match((await run(once)).markdown, /`7`$/)
  const hidden = await build("## parent\n\n`n`\n\n### child\n\n**n**: `2`")
  await assert.rejects(run(hidden), error => error.code === "UNRESOLVED_REFERENCE")
})

test("numbering is local to each kind and language and excludes child sections", async () => {
  const index = await build(
    `## calc\n\n${fence("js", "3")}\n### child\n\n${fence("js", "4")}\n## result\n\n![](matra://demo/calc/code/javascript/1)`,
  )
  assert.match((await run(index)).markdown, /`3`$/)
  assert.throws(
    () => resolveMarkdownReference(index, "matra://demo/calc/code/javascript/2"),
    /Unknown reference/,
  )
  for (const uri of [
    "matra://other/calc/n",
    "matra://demo/calc/code/javascript/0",
    "matra://demo/calc/code/javascript/99",
    "matra://demo/../n",
    "matra://demo/%ZZ",
    "matra://demo/calc/n?q=1",
    "matra://demo//n",
    "matra://demo/calc/n#fragment",
  ]) {
    assert.throws(
      () => resolveMarkdownReference(index, uri),
      error => error.code === "UNRESOLVED_REFERENCE",
    )
  }
})

test("duplicates and language ambiguity fail without executing document code", async () => {
  await rejects("## a\n\n## a", "DUPLICATE_HEADING")
  await rejects("## café\n\n## cafe\u0301", "DUPLICATE_HEADING")
  await rejects("## code", "INVALID_HEADING")
  await rejects("**n**: `1`\n\n**n**: `2`", "DUPLICATE_DEFINITION")
  await rejects(`**n**: \`1\`\n\n${fence("js", "const n = 2")}`, "DUPLICATE_DEFINITION")
  await rejects(
    `${fence("js", "const n = 1")}\n${fence("js", "const n = 2")}`,
    "DUPLICATE_DEFINITION",
  )
  const both = `## calc\n\n${fence("js", "function add(x,y) { return x+y }")}\n${fence("python", "def add(x,y):\n    return x+y")}\n## main\n\n`
  await rejects(`${both}[f](matra://demo/calc/add)`, "AMBIGUOUS_REFERENCE")
  const qualified = await run(
    await build(`${both}[f](matra://demo/calc/code/javascript/name/add)\n\n\`f(3,5)\``),
  )
  assert.match(qualified.markdown, /`8`$/)
})

test("unused executable syntax errors aggregate; display fences and source HTML stay inert", async () => {
  await assert.rejects(
    build(`${fence("js", "const =")}\n${fence("matra", "let =")}`),
    error => error.diagnostics.length === 2,
  )
  await rejects(fence("python", "def add(:"), "SYNTAX")
  await rejects(fence("python", "import os"), "SYNTAX")
  await rejects(fence("javascript", "import x from 'x'"), "SYNTAX")
  await rejects(fence("javascript", "const {x} = {}"), "SYNTAX")
  const source = `${fence("text", "def add(:")}\n${fence("", "bad syntax")}\n<script>doSomething()</script>\n\n[\`not evaluated\`](https://example.com)\n\n![\`not evaluated\`](https://example.com/a.png)`
  const result = await run(await build(source))
  assert.equal(result.markdown, source)
  assert.deepEqual(result.stats, { blocks: 0, bindings: 0, calls: 0 })
})

test("independent fences require explicit bindings for dependencies", async () => {
  for (const language of ["matra", "javascript", "python"]) {
    const read =
      language === "matra"
        ? "fn get() { return n }"
        : language === "javascript"
          ? "function get() { return n }"
          : "def get():\n    return n"
    const source = `## parent\n\n[n](matra://demo/data/n)\n\n### codeblock\n\n${fence(language, read)}\n\`get()\`\n\n## data\n\n**n**: \`8\``
    assert.match((await run(await build(source))).markdown, /`8`/)
    const noBind = source.replace("[n](matra://demo/data/n)", "")
    await assert.rejects(run(await build(noBind)))
  }
})

test("cycles, no value, function output and runtime errors retain reference and definition", async () => {
  const cyclic = await build("**a**: `b`\n\n**b**: `a`\n\n`a`", { document: "cycle.md" })
  await assert.rejects(run(cyclic), error => {
    assert.equal(error.code, "VALUE_CYCLE")
    assert.equal(error.diagnostics[0].document, "cycle.md")
    assert.equal(error.diagnostics[0].position.start.line, 5)
    assert.ok(error.diagnostics[0].related.some(item => item.position.start.line === 1))
    return true
  })
  const definitions = `## calc\n\n${fence("js", "function f() { return 1 }")}`
  await assert.rejects(
    run(await build(`${definitions}\n![](matra://demo/calc/code/javascript/1)`)),
    error => error.code === "NO_VALUE",
  )
  await assert.rejects(
    run(await build(`${definitions}\n![](matra://demo/calc/f)`)),
    error => error.code === "FUNCTION_OUTPUT",
  )
  const failed = await build(
    `## calc\n\n${fence("js", 'function f() { throw new Error("failed") }')}\n\`f()\``,
    { document: "failed.md" },
  )
  await assert.rejects(run(failed), error => {
    assert.equal(error.code, "EVALUATION")
    assert.ok(error.diagnostics[0].related.length)
    return true
  })
})

test("strings stay quoted, null differs from missing, and code delimiters are escaped", async () => {
  const result = await run(
    await build('`"f(3, 5)"` `null` `true` `{a: 1, b: 2}` `"a`b"`'.replace('`"a`b"`', '``"a`b"``')),
  )
  assert.equal(result.markdown, '`"f(3, 5)"` `null` `true` `{"a":1,"b":2}` ``"a`b"``')
})

test("ordinary Markdown conversion never executes fences or inline code", async () => {
  const converter = createUnifiedMarkdown()
  const result = await converter({
    body: "`unknown()`\n\n```python\ninvalid syntax !\n```",
    document: "preview.md",
    metadata: {},
  })
  assert.equal(result.content[0].children[0].tag, "code")
  assert.equal(result.content[0].children[0].children[0], "unknown()")
})

test("syntax diagnostics point inside the original fence, including nested Markdown", async () => {
  for (const source of [
    "## calc\n\n```js\nconst x = 1\nconst =\n```",
    "## calc\n\n> ```js\n> const x = 1\n> const =\n> ```",
    "## calc\n\n```python\nx = 1\ndef (:\n```",
    "## calc\n\n```matra\nlet x = 1\nlet =\n```",
    "## main\n\n`1 + )`",
  ]) {
    await assert.rejects(build(source), error => {
      const position = error.diagnostics[0].position.start
      assert.equal(position.line, source.includes("```") ? 5 : 3)
      assert.ok(position.column > 1)
      assert.equal(source.slice(0, position.offset).split("\n").length, position.line)
      return true
    })
  }
})

test("block side effects are deferred and foreign outputs reject lossy JSON conversion", async () => {
  for (const [language, source] of [
    ["js", 'throw new Error("must stay unused")'],
    ["python", 'raise RuntimeError("must stay unused")'],
  ]) {
    const result = await run(await build(fence(language, source)))
    assert.equal(result.stats.blocks, 0)
  }
  for (const expression of [
    "new Date()",
    "[1,,3]",
    "({ get value() { return 1 } })",
    "Promise.resolve(1)",
    "Infinity",
    "({ value: undefined })",
  ]) {
    const index = await build(`${fence("js", expression)}\n![](matra://demo/code/javascript/1)`)
    await assert.rejects(run(index), error => error.code === "VALUE_CONVERSION")
  }
})

test("actual function state confirms one lazy call, separate calls, and fresh runs", async () => {
  const sources = {
    matra:
      "let calls = 0\nfn add(x, y) { calls = calls + 1; return x + y }\nfn count() { return calls }",
    javascript:
      "let calls = 0;\nfunction add(x, y) { calls++; return x + y }\nfunction count() { return calls }",
    python:
      "calls = 0\ndef add(x, y):\n    global calls\n    calls += 1\n    return x + y\ndef count():\n    return calls",
  }
  for (const [language, source] of Object.entries(sources)) {
    const index = await build(
      `## calc\n\n${fence(language, source)}\n**sum**: \`add(3,5)\`\n\n\`sum\` \`sum\` \`count()\` \`add(1,2)\` \`count()\``,
    )
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await run(index)
      assert.match(result.markdown, /`8` `8` `1` `3` `2`$/)
      assert.deepEqual(result.stats, { blocks: 1, bindings: 1, calls: 4 })
    }
  }
  await rejects(fence("python", "return 1"), "SYNTAX")
})

test("GFM table expansion escapes pipes without changing the displayed code value", async () => {
  const source = `${fence("js", 'function pipe() { return "a|b" }')}\n| value |\n| --- |\n| \`pipe()\` |`
  const result = await run(await build(source))
  assert.match(result.markdown, /`"a\\\|b"`/)
  const rendered = await createUnifiedMarkdown()({
    body: result.markdown,
    document: "table.md",
    metadata: {},
  })
  const cells = []
  const visit = node => {
    if (node.tag === "td") cells.push(node)
    if (typeof node === "object") node.children?.forEach(visit)
  }
  rendered.content.forEach(visit)
  assert.equal(cells.length, 1)
  assert.equal(cells[0].children[0].children[0], '"a|b"')
})

test("JSON boundary rejects symbol keys, hidden data, accessors and proxies without calling getters", async () => {
  for (const expression of [
    '({ [Symbol("key")]: 1 })',
    'Object.defineProperty({}, "hidden", { value: 1 })',
    'Object.defineProperty([], "0", { get() { throw new Error("getter invoked") }, enumerable: true })',
    'new Proxy({}, { getOwnPropertyDescriptor() { throw new Error("proxy invoked") } })',
  ]) {
    const index = await build(`${fence("js", expression)}\n![](matra://demo/code/javascript/1)`)
    await assert.rejects(run(index), error => {
      assert.equal(error.code, "VALUE_CONVERSION")
      assert.doesNotMatch(error.message, /invoked/)
      return true
    })
  }
})

test("Python None is null in values, functions and nested data, but definitions-only blocks have no value", async () => {
  const source =
    "## values\n\n" +
    fence("python", 'nothing = None\ndef result():\n    return [None, {"key": None}]') +
    "\n![](matra://demo/values/nothing) `result()`"
  const index = await build(source)
  assert.match((await run(index)).markdown, /`null` `\[null,\{"key":null\}\]`$/)
  assert.match(
    (await run(await build(fence("python", "None") + "\n![](matra://demo/code/python/1)")))
      .markdown,
    /`null`$/,
  )
  assert.match(
    (await run(await build(fence("python", "def result():\n    return None") + "\n`result()`")))
      .markdown,
    /`null`$/,
  )
  await assert.rejects(
    run(await build(source + "\n![](matra://demo/values/code/python/1)")),
    error => error.code === "NO_VALUE",
  )
})

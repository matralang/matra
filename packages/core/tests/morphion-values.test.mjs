import assert from "node:assert/strict"
import { test } from "node:test"
import {
  astToMatraJSON,
  evaluate,
  evaluateStatic,
  isMatraJSON,
  matraJSONToAST,
  normalizeMatra,
  parse,
} from "../dist/index.js"
import { instantiateMatra } from "../dist/literate/value-host.mjs"
import { buildMatraProgram } from "../dist/literate.js"

const node = (tag, children = [], props = {}) => ({ tag, props, children })

test("node JSON preserves addresses, empty coefficients and normalizes empty props", () => {
  const json = [{ p: { class: "lead", 0: "zero", children: false } }, 0, false, null, "", ["List"]]
  const ast = matraJSONToAST(json)
  assert.deepEqual(astToMatraJSON(ast), json)
  assert.deepEqual(astToMatraJSON(matraJSONToAST([{ hr: {} }])), ["hr"])
  assert.deepEqual(astToMatraJSON(node("List", ["a", "b"])), ["List", "a", "b"])
  assert.deepEqual(astToMatraJSON(node("p", [], { values: [1, [2]] })), [
    { p: { values: ["List", 1, ["List", 2]] } },
  ])
  assert.deepEqual(evaluateStatic(parse('["Rational", 1, 2]')), node("Rational", [1, 2]))
  assert.deepEqual(matraJSONToAST(["p", {}, ["List"]]), node("p", [{}, node("List")]))
})

test("node JSON rejects invalid heads and nested invalid values without repair", () => {
  for (const value of [
    [],
    [1, 2],
    [["a"], "b"],
    [{}, "b"],
    [{ a: {}, b: {} }, "c"],
    [{ p: 1 }],
    [0, "p"],
    [""],
    [{ "": {} }],
    ["p", { data: [] }],
    ["p", undefined],
    ["p", Infinity],
    ["p", () => 1],
    ["p", 1n],
    ["p", new Date()],
    ["p"].concat(new Array(1)),
  ]) {
    assert.equal(isMatraJSON(value), false)
    assert.throws(() => matraJSONToAST(value), TypeError)
    assert.throws(() => normalizeMatra(value), TypeError)
  }
  for (const value of [
    Object.assign(["p"], { extra: 1 }),
    ["p", { [Symbol("hidden")]: 1 }],
    ["p", Object.defineProperty({}, "hidden", { value: 1 })],
  ]) {
    assert.throws(() => matraJSONToAST(value), TypeError)
    assert.throws(() => normalizeMatra(value), TypeError)
  }
  const cyclic = ["p"]
  cyclic.push(cyclic)
  assert.throws(() => matraJSONToAST(cyclic), /cycles/)
  const ast = node("p")
  ast.children.push(ast)
  assert.throws(() => astToMatraJSON(ast), /cycles/)
  assert.throws(() => normalizeMatra(ast), /cycles/)
})

test("legacy empty List and node .length errors suggest their replacements in TypeScript and Wasm", async () => {
  const cases = [
    ["[]", /empty node literal.*Use List\(\)/i],
    ["let value = p {}\nvalue.length", /Morphion exponent not found: length.*length\(value\)/],
  ]
  for (const [source, diagnostic] of cases) {
    assert.throws(() => evaluate(parse(source)), diagnostic)
    const bundle = await buildMatraProgram(source)
    const wasm = await instantiateMatra(Buffer.from(bundle.wasm, "base64"))
    assert.throws(() => wasm.run(), diagnostic)
  }
  assert.equal(evaluate(parse("let value = p(length=3) {}\nvalue.length")), 3)
})

test("node conversion copies results and does not share input or independent values", () => {
  const ast = node("p", [node("em", ["x"])], { data: { list: node("List", [0]) } })
  const first = astToMatraJSON(ast)
  const second = astToMatraJSON(ast)
  first[0].p.data.list[1] = 9
  assert.equal(ast.props.data.list.children[0], 0)
  assert.equal(second[0].p.data.list[1], 0)
  const restored = matraJSONToAST(second)
  restored.children[0].children[0] = "changed"
  assert.equal(second[1][1], "x")
})

test("TypeScript and Wasm evaluate every operand before validating a node head", async () => {
  const source = "[1, effect()]"
  let calls = 0
  const bundle = await buildMatraProgram(source)
  const program = await instantiateMatra(Buffer.from(bundle.wasm, "base64"), {
    globals: {
      effect: () => {
        calls++
        return null
      },
    },
  })
  assert.throws(() => program.run(), TypeError)
  assert.equal(calls, 1)
  const failing = "fn effect() { missing }\n[1, effect(), later()]"
  assert.throws(() => evaluate(parse(failing)), /Unknown name: missing/)
  const compiled = await buildMatraProgram(failing)
  const wasm = await instantiateMatra(Buffer.from(compiled.wasm, "base64"))
  assert.throws(() => wasm.run(), /Unknown name: missing/)
})

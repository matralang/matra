import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { runLiterate } from "@matra/core/experimental/literate"
import {
  getMathMorphionCoefficientByBasis,
  getMathMorphionExponentRange,
  getMathMorphionExponents,
  getMorphionBases,
  getMorphionCoefficient,
  getMorphionTerms,
  selectMathMorphionTerms,
} from "@matra/math"
import {
  buildMathLiterate,
  evaluate,
  evaluateContentMathML,
  evaluateMatra,
  listStandardMathCommands,
  morphionize,
  numericEvaluateMatra,
  numericEvaluateProps,
  runMathLiterate,
  simplifyMatra,
} from "../dist/index.js"

const call = (tag, ...children) => ({ tag, props: {}, children })

describe("Cortex Compute Engine adapter", () => {
  it("parses inline TeX declarations into MathJSON values", async () => {
    const markdown = `---
matra:
  entry: main.matra
description: "$ignored = 99$"
---
\`\`\`main.matra
p { x }
\`\`\`

The value is $x = \\frac12$.
`
    const bundle = await buildMathLiterate(markdown, { document: "example.md" })
    assert.deepEqual(await runLiterate(bundle), {
      tag: "p",
      props: {},
      children: [["Rational", 1, 2]],
    })
    assert.deepEqual(
      bundle.values.map(value => value.path),
      ["x.js.part"],
    )
  })

  it("exposes display-math functions and ignores code examples", async () => {
    const markdown = `---
matra:
  entry: main.matra
---
\`\`\`main.matra
p { f(3, 4) }
\`\`\`

\`$ignored = 99$\`

\`\`\`tex
$alsoIgnored = 100$
\`\`\`

$$
f(x, y) = x + y
$$
`
    const bundle = await buildMathLiterate(markdown)
    assert.deepEqual(await runLiterate(bundle), {
      tag: "p",
      props: {},
      children: [["Add", 3, 4]],
    })

    const invalidCall = await buildMathLiterate(markdown.replace("f(3, 4)", "f({})"))
    await assert.rejects(runLiterate(invalidCall), { code: "JS_CALL" })
  })

  it("evaluates math expressions only through explicit Matra function calls", async () => {
    const markdown = `---
matra:
  entry: main.matra
---
\`\`\`main.matra
p { f(x, y) }
\`\`\`

$x = \\frac{1}{2}$

$y = \\frac{3}{4}$

$$
f(a, b) = a + b
$$
`
    const bundle = await buildMathLiterate(markdown)
    assert.deepEqual(await runMathLiterate(bundle), {
      tag: "p",
      props: {},
      children: [["Add", ["Rational", 1, 2], ["Rational", 3, 4]]],
    })
    const evaluatedBundle = await buildMathLiterate(
      markdown.replace("f(x, y)", "Evaluate(f(x, y))"),
    )
    assert.deepEqual(await runMathLiterate(evaluatedBundle), {
      tag: "p",
      props: {},
      children: [["Rational", 5, 4]],
    })
    await assert.rejects(runLiterate(evaluatedBundle), { code: "MATRA_RUNTIME" })
  })

  it("provides explicit simplify and numeric-evaluation calls", async () => {
    const simplifyBundle = await buildMathLiterate(`---
matra:
  entry: main.matra
  values: [expression.js.part]
---
\`\`\`main.matra
p { Simplify(expression) }
\`\`\`
\`\`\`expression.js.part
["Add", "x", "x"]
\`\`\`
`)
    assert.deepEqual(await runMathLiterate(simplifyBundle), {
      tag: "p",
      props: {},
      children: [["Multiply", 2, "x"]],
    })

    const numericBundle = await buildMathLiterate(`---
matra:
  entry: main.matra
  values: [expression.js.part]
---
\`\`\`main.matra
p { NumericEvaluate(expression) }
\`\`\`
\`\`\`expression.js.part
["Divide", 1, 2]
\`\`\`
`)
    assert.deepEqual(await runMathLiterate(numericBundle), {
      tag: "p",
      props: {},
      children: [0.5],
    })
  })

  it("reports domain and argument errors from explicit math functions", async () => {
    const markdown = `---
matra:
  entry: main.matra
---
\`\`\`main.matra
p { Evaluate(f(x)) }
\`\`\`
$x = 0$
$f(a) = \\frac{1}{a}$
`
    const bundle = await buildMathLiterate(markdown)
    await assert.rejects(runMathLiterate(bundle), {
      code: "MATH_DOMAIN",
    })

    const infiniteResult = await buildMathLiterate(
      markdown
        .replace("  entry: main.matra", "  entry: main.matra\n  values: [expression.js.part]")
        .replace("Evaluate(f(x))", "Evaluate(expression)") +
        '\n```expression.js.part\n["Negate", "Infinity"]\n```\n',
    )
    await assert.rejects(runMathLiterate(infiniteResult), { code: "MATH_DOMAIN" })

    const invalidArgument = await buildMathLiterate(
      markdown.replace("Evaluate(f(x))", "Evaluate({})"),
    )
    await assert.rejects(runMathLiterate(invalidArgument), { code: "MATH_ARGUMENT" })

    const nodeArgument = await buildMathLiterate(
      markdown.replace("Evaluate(f(x))", 'Simplify(["Add", "x", "x"])'),
    )
    await assert.rejects(runMathLiterate(nodeArgument), { code: "MATH_ARGUMENT" })

    const invalidArity = await buildMathLiterate(markdown.replace("Evaluate(f(x))", "Evaluate()"))
    await assert.rejects(runMathLiterate(invalidArity), { code: "MATH_ARGUMENT" })
  })

  it("keeps non-declaration math display-only and diagnoses invalid declarations", async () => {
    const markdown = `---
matra:
  entry: main.matra
---
\`\`\`main.matra
p { "ok" }
\`\`\`

$$x^2 + 1$$
`
    const bundle = await buildMathLiterate(markdown)
    assert.deepEqual(bundle.values, [])
    assert.deepEqual(await runLiterate(bundle), { tag: "p", props: {}, children: ["ok"] })

    await assert.rejects(
      buildMathLiterate(markdown.replace("$$x^2 + 1$$", "$f(x) = x + y$"), {
        document: "invalid.md",
      }),
      error =>
        error.code === "TEX_UNDECLARED_SYMBOL" &&
        error.document === "invalid.md" &&
        error.line === 9,
    )
    await assert.rejects(
      buildMathLiterate(markdown.replace("$$x^2 + 1$$", "$x = \\unknowncommand{y}$")),
      { code: "TEX_PARSE" },
    )
    await assert.rejects(buildMathLiterate(markdown.replace("$$x^2 + 1$$", "$x = \\frac{1}{0}$")), {
      code: "TEX_DOMAIN",
    })
    await assert.rejects(
      buildMathLiterate(markdown.replace("$$x^2 + 1$$", "$x = 1$ and $x = 2$")),
      { code: "TEX_DUPLICATE_DECLARATION" },
    )
  })

  it("lists callable symbols from the installed Compute Engine standard library", () => {
    const commands = new Map(listStandardMathCommands().map(command => [command.name, command]))
    assert.equal(commands.get("Sin").kind, "function")
    assert.equal(commands.get("Factorial").kind, "function")
    assert.equal(commands.get("Complex").kind, "function")
    assert.equal(commands.get("Pi").kind, "constant")
    assert.ok(commands.get("Add").properties.includes("associative"))
    assert.ok(commands.get("Add").properties.includes("commutative"))
    assert.ok(commands.get("Add").wikidata)
    assert.ok(commands.has("Mandelbrot"))
    assert.ok(commands.size > 300)
  })

  it("normalizes polynomial terms over symbol and function-call bases", () => {
    assert.deepEqual(morphionize(["Multiply", ["Add", "x", 1], ["Add", "x", 2]]), {
      head: "MorphionForm",
      attributes: {
        bases: ["x"],
        terms: [
          { key: [2], coeff: 1 },
          { key: [1], coeff: 3 },
          { key: [0], coeff: 2 },
        ],
      },
    })

    assert.deepEqual(morphionize(["Add", ["Sin", "x"], ["Cos", "x"]]), {
      head: "MorphionForm",
      attributes: {
        bases: [
          ["Cos", "x"],
          ["Sin", "x"],
        ],
        terms: [
          { key: [1, 0], coeff: 1 },
          { key: [0, 1], coeff: 1 },
        ],
      },
    })
  })

  it("exposes generated Morphion bases, terms, and coefficients through Matra Math", () => {
    const form = morphionize(["Multiply", ["Add", "x", 1], ["Add", "x", 2]])
    assert.deepEqual(getMorphionBases(form), ["x"])
    assert.deepEqual(
      getMorphionTerms(form).map(term => term.key),
      [[2], [1], [0]],
    )
    assert.equal(getMorphionCoefficient(form, [1]), 3)
    assert.throws(() => getMorphionCoefficient(form, [3]), RangeError)
    assert.deepEqual(getMathMorphionExponents(form, "x"), [0, 1, 2])
    assert.deepEqual(getMathMorphionExponentRange(form, "x"), { min: 0, max: 2 })
    assert.deepEqual(getMathMorphionCoefficientByBasis(form, "x", 1), {
      head: "MorphionForm",
      attributes: { bases: [], terms: [{ key: [], coeff: 3 }] },
    })
    assert.deepEqual(
      selectMathMorphionTerms(form, term => term.key[0] > 0),
      [
        { key: [2], coeff: 1 },
        { key: [1], coeff: 3 },
      ],
    )
  })

  it("orders bases deterministically by their JSON representation", () => {
    const expression = ["Add", "ä", "z", "a", "Z", "A"]
    const reordered = ["Add", ...expression.slice(1).reverse()]
    const result = morphionize(expression)

    assert.deepEqual(result.attributes.bases, ["A", "Z", "a", "z", "ä"])
    assert.deepEqual(morphionize(reordered), result)
  })

  it("converts complex numbers into real and imaginary Morphion terms", () => {
    assert.deepEqual(morphionize(["Complex", 1, 2]), {
      head: "MorphionForm",
      attributes: {
        bases: ["ImaginaryUnit"],
        terms: [
          { key: [1], coeff: 2 },
          { key: [0], coeff: 1 },
        ],
      },
    })
  })

  it("keeps negative powers, non-integer powers, and non-monomial division well-defined", () => {
    assert.deepEqual(morphionize(["Divide", 1, "x"]).attributes, {
      bases: ["x"],
      terms: [{ key: [-1], coeff: 1 }],
    })
    assert.deepEqual(morphionize(["Power", "x", ["Rational", 1, 2]]).attributes, {
      bases: [["Power", "x", ["Rational", 1, 2]]],
      terms: [{ key: [1], coeff: 1 }],
    })
    assert.deepEqual(morphionize(["Divide", 1, ["Add", "x", 1]]).attributes, {
      bases: [["Divide", 1, ["Add", "x", 1]]],
      terms: [{ key: [1], coeff: 1 }],
    })
    assert.deepEqual(morphionize(["Divide", 1, 1.5]).attributes, {
      bases: [],
      terms: [{ key: [], coeff: ["Rational", 2, 3] }],
    })
  })

  it("rejects Morphion expansion beyond the configured term limit", () => {
    const sumOfBases = ["Add", ...Array.from({ length: 24 }, (_, index) => `x${index}`)]
    assert.throws(
      () => morphionize(["Power", sumOfBases, 2]),
      /Morphion expansion exceeds 256 terms/,
    )
  })

  it("evaluates MathJSON without going through the Matra parser", () => {
    assert.equal(evaluate(["Add", 1, 2, 3]), 6)
  })

  it("evaluates Content MathML and returns the CD-aware semantic form", () => {
    assert.deepEqual(
      evaluateContentMathML(
        '<math xmlns="http://www.w3.org/1998/Math/MathML"><apply><plus/><cn>1</cn><cn>2</cn></apply></math>',
      ),
      { kind: "number", type: "integer", value: "3" },
    )
  })

  it("rejects non-finite results at numeric property and Content MathML boundaries", () => {
    const division = (numerator, denominator) => call("Divide", numerator, denominator)
    const mathMLDivision = (numerator, denominator) =>
      `<math xmlns="http://www.w3.org/1998/Math/MathML"><apply><divide/><cn>${numerator}</cn><cn>${denominator}</cn></apply></math>`

    for (const [numerator, denominator] of [
      [1, 0],
      [0, 0],
    ]) {
      assert.throws(
        () =>
          numericEvaluateProps({
            tag: "circle",
            props: { r: division(numerator, denominator) },
            children: [],
          }),
        { name: "TypeError", message: "Computed prop value must be finite" },
      )
      assert.throws(() => evaluateContentMathML(mathMLDivision(numerator, denominator)), {
        name: "RangeError",
      })
    }
  })

  it("evaluates Matra syntax through @matra/math", () => {
    assert.equal(evaluateMatra("Multiply(4, Add(1, 2))"), 12)
    assert.equal(evaluateMatra("Abs(-7)"), 7)
  })

  it("simplifies symbolic Matra expressions", () => {
    assert.deepEqual(simplifyMatra("Add(x, x)"), ["Multiply", 2, "x"])
  })

  it("computes numeric approximations", () => {
    assert.equal(numericEvaluateMatra("Divide(1, 2)"), 0.5)
  })

  it("binds scoped values into Matra formulas", () => {
    assert.equal(numericEvaluateMatra("Add(Power(x, 2), y)", { x: 3, y: 4 }), 13)
  })

  it("evaluates math expressions embedded in props", () => {
    assert.deepEqual(
      numericEvaluateProps(
        {
          tag: "circle",
          props: { cx: call("Cos", "theta"), r: call("Divide", 3, 8) },
          children: [],
        },
        {
          theta: ["Divide", "Pi", 3],
        },
      ),
      {
        tag: "circle",
        props: {
          cx: 0.5,
          r: 0.375,
        },
        children: [],
      },
    )
  })

  it("falls back to approximation when an exact expression is not scalar", () => {
    assert.deepEqual(
      numericEvaluateProps({
        tag: "circle",
        props: { cx: call("Sqrt", 4), cy: call("Sqrt", 3) },
        children: [],
      }),
      {
        tag: "circle",
        props: { cx: 2, cy: "1.73205080756887729353" },
        children: [],
      },
    )
  })
})

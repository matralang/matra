import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  astToMathJson,
  equalMathMorphionForms,
  getMathMorphionCoefficientByBasis,
  getMathMorphionExponentRange,
  getMathMorphionExponents,
  getMorphionBases,
  getMorphionCoefficient,
  getMorphionTerms,
  mathJsonToAST,
  parseMath,
  selectMathMorphionTerms,
} from "../dist/index.js"

describe("数式Morphionの項操作", () => {
  const form = {
    head: "MorphionForm",
    attributes: {
      bases: [["Sin", "x"], "y"],
      terms: [
        { key: [1, -1], coeff: ["Rational", 1, 2] },
        { key: [0, 0], coeff: 0 },
      ],
    },
  }

  it("基底・項・係数をcopyして取得し、指数と零係数を保持する", () => {
    const bases = getMorphionBases(form)
    const terms = getMorphionTerms(form)
    const coefficient = getMorphionCoefficient(form, [1, -1])
    assert.deepEqual(bases, [["Sin", "x"], "y"])
    assert.deepEqual(terms, form.attributes.terms)
    assert.deepEqual(coefficient, ["Rational", 1, 2])
    assert.equal(getMorphionCoefficient(form, [0, 0]), 0)
    bases[0][1] = "changed"
    terms[0].key[0] = 5
    terms[0].coeff[1] = 9
    coefficient[1] = 7
    assert.deepEqual(form.attributes.bases, [["Sin", "x"], "y"])
    assert.deepEqual(form.attributes.terms[0], { key: [1, -1], coeff: ["Rational", 1, 2] })
  })

  it("存在しない項、不正なvectorと不正な値を拒否する", () => {
    assert.throws(() => getMorphionCoefficient(form, [1, 0]), RangeError)
    assert.throws(() => getMorphionCoefficient(form, [1]), TypeError)
    assert.throws(() => getMorphionCoefficient(form, [1, 0.5]), TypeError)
    assert.throws(
      () => getMorphionBases({ ...form, attributes: { ...form.attributes, bases: ["x", "x"] } }),
      TypeError,
    )
    assert.throws(
      () =>
        getMorphionTerms({
          ...form,
          attributes: {
            ...form.attributes,
            terms: [form.attributes.terms[0], form.attributes.terms[0]],
          },
        }),
      TypeError,
    )
    assert.throws(
      () =>
        getMorphionTerms({
          ...form,
          attributes: { ...form.attributes, terms: [{ key: [1], coeff: 1 }] },
        }),
      TypeError,
    )
    assert.throws(
      () =>
        getMorphionBases({
          ...form,
          attributes: { ...form.attributes, bases: [Infinity] },
        }),
      TypeError,
    )
    assert.throws(() => getMorphionTerms(Object.assign(new Date(), form)), TypeError)
    assert.throws(
      () =>
        getMorphionTerms({
          ...form,
          attributes: { ...form.attributes, terms: [{ key: [0, -0], coeff: NaN }] },
        }),
      TypeError,
    )
    const cyclic = ["Sin"]
    cyclic.push(cyclic)
    assert.throws(
      () =>
        getMorphionCoefficient(
          {
            ...form,
            attributes: { ...form.attributes, bases: [cyclic], terms: [] },
          },
          [0],
        ),
      TypeError,
    )
  })

  it("基底がない定数項と空の項列を扱う", () => {
    const constant = {
      head: "MorphionForm",
      attributes: { bases: [], terms: [{ key: [], coeff: 3 }] },
    }
    assert.equal(getMorphionCoefficient(constant, []), 3)
    assert.throws(
      () =>
        getMorphionCoefficient(
          {
            head: "MorphionForm",
            attributes: { bases: [], terms: [] },
          },
          [],
        ),
      RangeError,
    )
  })

  it("構造で指定した基底の指数を重複なく昇順で調べる", () => {
    const input = {
      head: "MorphionForm",
      attributes: {
        bases: ["x", ["Sin", "x"], "y"],
        terms: [
          { key: [2, 0, 1], coeff: 0 },
          { key: [-1, -2, 0], coeff: false },
          { key: [2, 1, -1], coeff: 1 },
          { key: [-0, 1, 1], coeff: null },
        ],
      },
    }
    const before = structuredClone(input)
    assert.deepEqual(getMathMorphionExponents(input, "x"), [-1, 0, 2])
    assert.deepEqual(getMathMorphionExponentRange(input, "x"), { min: -1, max: 2 })
    assert.deepEqual(getMathMorphionExponents(input, ["Sin", "x"]), [-2, 0, 1])
    assert.deepEqual(getMathMorphionExponentRange(input, ["Sin", "x"]), { min: -2, max: 1 })
    assert.deepEqual(getMathMorphionCoefficientByBasis(input, "x", 0), {
      head: "MorphionForm",
      attributes: { bases: [["Sin", "x"], "y"], terms: [{ key: [1, 1], coeff: null }] },
    })
    const empty = { head: "MorphionForm", attributes: { bases: ["x"], terms: [] } }
    assert.deepEqual(getMathMorphionExponents(empty, "x"), [])
    assert.equal(getMathMorphionExponentRange(empty, "x"), null)
    const scalarBases = {
      head: "MorphionForm",
      attributes: { bases: [0, "0", false], terms: [{ key: [-1, 2, 0], coeff: 0 }] },
    }
    assert.deepEqual(getMathMorphionExponents(scalarBases, -0), [-1])
    assert.deepEqual(getMathMorphionExponents(scalarBases, "0"), [2])
    assert.deepEqual(getMathMorphionExponentRange(scalarBases, 0), { min: -1, max: -1 })
    assert.deepEqual(input, before)
  })

  it("指定基底・指数の係数を残りの基底と項順を保つMorphionFormで返す", () => {
    const input = {
      head: "MorphionForm",
      attributes: {
        bases: ["x", ["Sin", "x"], "y"],
        terms: [
          { key: [2, 0, 1], coeff: ["Rational", 1, 2] },
          { key: [-1, 0, 0], coeff: false },
          { key: [2, 1, -1], coeff: 0 },
          { key: [2, -2, 0], coeff: 2 },
        ],
      },
    }
    const result = getMathMorphionCoefficientByBasis(input, "x", 2)
    assert.deepEqual(result, {
      head: "MorphionForm",
      attributes: {
        bases: [["Sin", "x"], "y"],
        terms: [
          { key: [0, 1], coeff: ["Rational", 1, 2] },
          { key: [1, -1], coeff: 0 },
          { key: [-2, 0], coeff: 2 },
        ],
      },
    })
    assert.deepEqual(getMathMorphionCoefficientByBasis(input, ["Sin", "x"], -2), {
      head: "MorphionForm",
      attributes: { bases: ["x", "y"], terms: [{ key: [2, 0], coeff: 2 }] },
    })
    const independent = getMathMorphionCoefficientByBasis(input, "x", 2)
    result.attributes.bases[0][1] = "changed"
    result.attributes.terms[0].key[0] = 9
    result.attributes.terms[0].coeff[1] = 9
    assert.deepEqual(input.attributes.bases[1], ["Sin", "x"])
    assert.deepEqual(input.attributes.terms[0], { key: [2, 0, 1], coeff: ["Rational", 1, 2] })
    assert.deepEqual(independent.attributes.terms[0], { key: [0, 1], coeff: ["Rational", 1, 2] })

    const oneBasis = {
      head: "MorphionForm",
      attributes: { bases: ["x"], terms: [{ key: [-1], coeff: false }] },
    }
    assert.deepEqual(getMathMorphionCoefficientByBasis(oneBasis, "x", -1), {
      head: "MorphionForm",
      attributes: { bases: [], terms: [{ key: [], coeff: false }] },
    })
  })

  it("欠けた基底・指数と不正な入力を明示的に拒否する", () => {
    const empty = { head: "MorphionForm", attributes: { bases: ["x"], terms: [] } }
    const cycle = ["Sin"]
    cycle.push(cycle)
    for (const get of [
      (value, basis) => getMathMorphionExponents(value, basis),
      (value, basis) => getMathMorphionExponentRange(value, basis),
      (value, basis) => getMathMorphionCoefficientByBasis(value, basis, 0),
    ]) {
      assert.throws(() => get(form, "missing"), RangeError)
      assert.throws(() => get(empty, "missing"), RangeError)
      assert.throws(() => get(form, ["Sin", "y"]), RangeError)
      assert.throws(() => get(form, cycle), TypeError)
      assert.throws(() => get(form, {}), TypeError)
      assert.throws(() => get({ ...form, attributes: null }, "x"), TypeError)
    }
    assert.throws(() => getMathMorphionCoefficientByBasis(empty, "x", 0), RangeError)
    assert.throws(() => getMathMorphionCoefficientByBasis(form, "y", 9), RangeError)
    for (const exponent of [0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1, "1", null]) {
      assert.throws(() => getMathMorphionCoefficientByBasis(form, "y", exponent), TypeError)
    }
  })

  it("数式MorphionFormの基底・指数・係数を順序を含めて比較する", () => {
    const left = {
      head: "MorphionForm",
      attributes: {
        bases: [["Sin", ["Add", "x", -0]], "y"],
        terms: [
          { key: [1, -1], coeff: ["Rational", 1, 2] },
          { key: [-0, 0], coeff: -0 },
        ],
      },
    }
    const right = {
      head: "MorphionForm",
      attributes: {
        bases: [["Sin", ["Add", "x", 0]], "y"],
        terms: [
          { key: [1, -1], coeff: ["Rational", 1, 2] },
          { key: [0, -0], coeff: 0 },
        ],
      },
    }
    const original = structuredClone([left, right])
    assert.equal(equalMathMorphionForms(left, right), true)
    assert.deepEqual([left, right], original)
    const empty = { head: "MorphionForm", attributes: { bases: [], terms: [] } }
    const constant = {
      head: "MorphionForm",
      attributes: { bases: [], terms: [{ key: [], coeff: 0 }] },
    }
    assert.equal(equalMathMorphionForms(empty, empty), true)
    assert.equal(equalMathMorphionForms(constant, structuredClone(constant)), true)
    assert.equal(equalMathMorphionForms(empty, constant), false)
  })

  it("並べ替え、指数、係数やMathJSONの構造の違いを数学的に同一視しない", () => {
    const changed = attributes => ({ head: "MorphionForm", attributes })
    for (const other of [
      changed({ bases: [...form.attributes.bases].reverse(), terms: form.attributes.terms }),
      changed({ bases: form.attributes.bases, terms: [...form.attributes.terms].reverse() }),
      changed({ bases: [["Sin", "z"], "y"], terms: form.attributes.terms }),
      changed({
        bases: form.attributes.bases,
        terms: [{ key: [1, 1], coeff: ["Rational", 1, 2] }, form.attributes.terms[1]],
      }),
      changed({
        bases: form.attributes.bases,
        terms: [{ key: [1, -1], coeff: 0.5 }, form.attributes.terms[1]],
      }),
      changed({
        bases: form.attributes.bases,
        terms: [{ key: [1, -1], coeff: ["Rational", 2, 1] }, form.attributes.terms[1]],
      }),
      changed({
        bases: form.attributes.bases,
        terms: [{ key: [1, -1], coeff: ["Rational", "1", 2] }, form.attributes.terms[1]],
      }),
    ]) {
      assert.equal(equalMathMorphionForms(form, other), false)
      assert.equal(equalMathMorphionForms(other, form), false)
    }
  })

  it("両方の入力を検証し、値の項数に展開時の上限を適用しない", () => {
    const cyclic = ["Sin"]
    cyclic.push(cyclic)
    const invalid = [
      null,
      { head: "MorphionForm", attributes: { bases: ["x", "x"], terms: [] } },
      { head: "MorphionForm", attributes: { bases: ["x"], terms: [{ key: [], coeff: 0 }] } },
      {
        head: "MorphionForm",
        attributes: {
          bases: ["x"],
          terms: [
            { key: [0], coeff: 1 },
            { key: [-0], coeff: 2 },
          ],
        },
      },
      { head: "MorphionForm", attributes: { bases: [], terms: [{ key: [], coeff: Infinity }] } },
      { head: "MorphionForm", attributes: { bases: [cyclic], terms: [] } },
    ]
    for (const value of invalid) {
      assert.throws(() => equalMathMorphionForms(value, form), TypeError)
      assert.throws(() => equalMathMorphionForms(form, value), TypeError)
      assert.throws(() => equalMathMorphionForms(value, value), TypeError)
    }
    const large = {
      head: "MorphionForm",
      attributes: {
        bases: ["x"],
        terms: Array.from({ length: 257 }, (_, exponent) => ({ key: [exponent], coeff: 1 })),
      },
    }
    assert.equal(equalMathMorphionForms(large, structuredClone(large)), true)
  })

  it("条件に合う項を元の順序で選び、入力やpredicateと共有しない", () => {
    const selected = selectMathMorphionTerms(form, term => {
      const matches = term.key[0] === 1
      term.key[0] = 9
      if (Array.isArray(term.coeff)) term.coeff[1] = 9
      return matches
    })
    assert.deepEqual(selected, [{ key: [1, -1], coeff: ["Rational", 1, 2] }])
    selected[0].coeff[1] = 8
    assert.deepEqual(form.attributes.terms[0], { key: [1, -1], coeff: ["Rational", 1, 2] })
    assert.deepEqual(
      selectMathMorphionTerms(form, () => false),
      [],
    )
    assert.deepEqual(
      selectMathMorphionTerms(form, () => true),
      form.attributes.terms,
    )
    assert.deepEqual(
      selectMathMorphionTerms(form, term => term.coeff === 0),
      [{ key: [0, 0], coeff: 0 }],
    )
  })

  it("不正な検索入力やpredicateを拒否し、predicateのerrorを伝える", () => {
    const error = new Error("predicate error")
    assert.throws(
      () => selectMathMorphionTerms({ ...form, attributes: null }, () => true),
      TypeError,
    )
    assert.throws(() => selectMathMorphionTerms(form, null), TypeError)
    assert.throws(() => selectMathMorphionTerms(form, () => "yes"), TypeError)
    assert.throws(
      () =>
        selectMathMorphionTerms(form, () => {
          throw error
        }),
      caught => caught === error,
    )
  })
})

describe("Matra MathJSON bridge", () => {
  it("parses Matra functions through @matra/core", () => {
    assert.deepEqual(parseMath("Add(1, Power(x, 2), -3)"), ["Add", 1, ["Power", "x", 2], -3])
  })
  it("preserves signed numeric operands without executing arbitrary unary expressions", () => {
    assert.deepEqual(parseMath("point(-.5, -0)"), ["point", -0.5, -0])
    assert.throws(() => parseMath("-value"), /does not support Matra unary/)
  })
  it("unwraps the optional Formula document node", () => {
    assert.deepEqual(parseMath("Formula(Divide(1, 2))"), ["Divide", 1, 2])
  })
  it("rejects node construction instead of silently treating it as MathJSON", () => {
    assert.throws(() => parseMath('Add(axis="x") { 1; 2 }'), /does not support Matra node/)
  })
  it("round-trips nested MathJSON through the Core AST", () => {
    const expression = ["Add", ["Power", "x", 2], -1]
    assert.deepEqual(astToMathJson(mathJsonToAST(expression)), expression)
  })
  it("represents a MathJSON symbol as a leaf node", () => {
    assert.deepEqual(mathJsonToAST("Pi"), { tag: "Pi", props: {}, children: [] })
  })
})

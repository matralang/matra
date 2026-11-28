import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  astToMathJson,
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

import type { MathJson, MathJsonFunction, MorphionForm, MorphionTerm } from "./types.js"

/** 数式Morphionの基底を検証し、copyして返す。 */
export function getMorphionBases(form: MorphionForm): MathJson[] {
  return copyForm(form).attributes.bases
}

/** 数式Morphionの項を検証し、copyして返す。 */
export function getMorphionTerms(form: MorphionForm): MorphionTerm[] {
  return copyForm(form).attributes.terms
}

/** 指数vectorに対応する係数をcopyして取得する。 */
export function getMorphionCoefficient(form: MorphionForm, key: readonly number[]): MathJson {
  const { bases, terms } = copyForm(form).attributes
  const vector = copyVector(key, bases.length)
  const term = terms.find(item => item.key.every((exponent, index) => exponent === vector[index]))
  if (!term) throw new RangeError(`Morphion term not found: ${JSON.stringify(vector)}`)
  return term.coeff
}

/** 指定した基底に現れる指数を重複なく昇順で返す。 */
export function getMathMorphionExponents(form: MorphionForm, basis: MathJson): number[] {
  const { terms, index } = copyFormWithBasis(form, basis)
  return [...new Set(terms.map(term => term.key[index]))].sort((a, b) => a - b)
}

/** 指定した基底に現れる指数の範囲を返す。項がなければnullを返す。 */
export function getMathMorphionExponentRange(
  form: MorphionForm,
  basis: MathJson,
): { min: number; max: number } | null {
  const exponents = getMathMorphionExponents(form, basis)
  return exponents.length === 0 ? null : { min: exponents[0], max: exponents[exponents.length - 1] }
}

/** 基底と指数に一致する項を、指定基底を除いたMorphionFormとして返す。 */
export function getMathMorphionCoefficientByBasis(
  form: MorphionForm,
  basis: MathJson,
  exponent: number,
): MorphionForm {
  if (typeof exponent !== "number" || !Number.isSafeInteger(exponent)) {
    throw new TypeError("Morphion exponent must be a safe integer")
  }
  const { bases, terms, index } = copyFormWithBasis(form, basis)
  const selected = terms.filter(term => term.key[index] === exponent)
  if (selected.length === 0) throw new RangeError(`Morphion exponent not found: ${exponent}`)
  return {
    head: "MorphionForm",
    attributes: {
      bases: bases.filter((_, basisIndex) => basisIndex !== index),
      terms: selected.map(term => ({
        key: term.key.filter((_, basisIndex) => basisIndex !== index),
        coeff: term.coeff,
      })),
    },
  }
}

function copyFormWithBasis(
  form: MorphionForm,
  basis: MathJson,
): { bases: MathJson[]; terms: MorphionTerm[]; index: number } {
  const { bases, terms } = copyForm(form).attributes
  const candidate = copyMathJson(basis)
  const index = bases.findIndex(item => equalMathJson(item, candidate))
  if (index === -1) throw new RangeError("Morphion basis not found")
  return { bases, terms, index }
}

/** 数式MorphionFormを検証し、基底と項の順序を含めて構造的に比較する。 */
export function equalMathMorphionForms(left: MorphionForm, right: MorphionForm): boolean {
  const leftAttributes = copyForm(left).attributes
  const rightAttributes = copyForm(right).attributes
  return (
    leftAttributes.bases.length === rightAttributes.bases.length &&
    leftAttributes.terms.length === rightAttributes.terms.length &&
    leftAttributes.bases.every((base, index) =>
      equalMathJson(base, rightAttributes.bases[index]),
    ) &&
    leftAttributes.terms.every((term, index) => {
      const other = rightAttributes.terms[index]
      return (
        term.key.every((exponent, keyIndex) => exponent === other.key[keyIndex]) &&
        equalMathJson(term.coeff, other.coeff)
      )
    })
  )
}

function equalMathJson(left: MathJson, right: MathJson): boolean {
  if (left === right) return true
  return (
    Array.isArray(left) &&
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((value, index) => equalMathJson(value, right[index]))
  )
}

/** 数式Morphionの項を元の順序で選択する。 */
export function selectMathMorphionTerms(
  form: MorphionForm,
  predicate: (term: MorphionTerm) => boolean,
): MorphionTerm[] {
  if (typeof predicate !== "function") throw new TypeError("Expected a term predicate")
  const terms = copyForm(form).attributes.terms
  const selected: MorphionTerm[] = []
  for (const term of terms) {
    const candidate = { key: [...term.key], coeff: copyMathJson(term.coeff) }
    const matches = predicate(candidate)
    if (typeof matches !== "boolean") throw new TypeError("Term predicate must return a boolean")
    if (matches) selected.push(term)
  }
  return selected
}

function copyForm(value: unknown): MorphionForm {
  if (
    !isRecord(value) ||
    value.head !== "MorphionForm" ||
    !isRecord(value.attributes) ||
    !Array.isArray(value.attributes.bases) ||
    !Array.isArray(value.attributes.terms)
  ) {
    throw new TypeError("Expected a MorphionForm")
  }
  const bases: MathJson[] = []
  const baseKeys = new Set<string>()
  for (const rawBase of value.attributes.bases) {
    const base = copyMathJson(rawBase)
    const key = JSON.stringify(base)
    if (baseKeys.has(key)) throw new TypeError("Morphion bases must be distinct")
    baseKeys.add(key)
    bases.push(base)
  }

  const terms: MorphionTerm[] = []
  const termKeys = new Set<string>()
  for (const rawTerm of value.attributes.terms) {
    if (!isRecord(rawTerm)) throw new TypeError("Invalid Morphion term")
    const key = copyVector(rawTerm.key, bases.length)
    const serialized = JSON.stringify(key)
    if (termKeys.has(serialized)) throw new TypeError("Morphion term vectors must be distinct")
    termKeys.add(serialized)
    terms.push({ key, coeff: copyMathJson(rawTerm.coeff) })
  }
  return { head: "MorphionForm", attributes: { bases, terms } }
}

function copyVector(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new TypeError("Morphion exponent vector must match the number of bases")
  }
  const result: number[] = []
  for (const exponent of value) {
    if (typeof exponent !== "number" || !Number.isSafeInteger(exponent)) {
      throw new TypeError("Morphion exponents must be safe integers")
    }
    result.push(exponent)
  }
  return result
}

function copyMathJson(value: unknown, active = new Set<object>()): MathJson {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (!Array.isArray(value) || typeof value[0] !== "string") {
    throw new TypeError("Morphion bases and coefficients must be finite MathJSON values")
  }
  if (active.has(value)) throw new TypeError("Morphion MathJSON must not contain cycles")
  active.add(value)
  try {
    const result: MathJsonFunction = [value[0]]
    for (let index = 1; index < value.length; index++) {
      result.push(copyMathJson(value[index], active))
    }
    return result
  } finally {
    active.delete(value)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

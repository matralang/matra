import { isMatraAST } from "./convert.js"
import {
  cloneCoefficient,
  getDocumentMorphionPartReference,
  hasDocumentMorphionPartReference,
} from "./node-value.mjs"
import type { MatraAST, MatraASTChild } from "./types.js"

export { getDocumentMorphionPart } from "./node-value.mjs"

/** 文書nodeの指数と係数。0はtag、正整数はchild、文字列はpropertyを表す。 */
export interface MatraMorphionTerm {
  readonly exponent: number | string
  readonly val: MatraASTChild
}

/** node単位の有限項表現。係数内の子nodeは既存の文書ASTで保持する。 */
export type MatraMorphion = readonly MatraMorphionTerm[]

export interface DocumentMorphionNodeMatch {
  node: MatraAST
  path: (number | string)[]
}

/** 文書ASTを0、1…n、文字列keyの順でMorphion項へ写す。 */
export function astToMorphion(ast: MatraAST): MatraMorphion {
  if (!isMatraAST(ast)) throw new TypeError("Morphion conversion requires a document AST")
  const node = cloneCoefficient(ast) as MatraAST
  return [
    { exponent: 0, val: node.tag },
    ...node.children.map((val, index) => ({ exponent: index + 1, val })),
    ...Object.keys(node.props)
      .sort()
      .map(exponent => ({ exponent, val: node.props[exponent] })),
  ]
}

/** 項の入力順に依存せず文書ASTへ戻す。重複指数やchildの欠番は拒否する。 */
export function morphionToAST(terms: MatraMorphion): MatraAST {
  if (!Array.isArray(terms)) throw new TypeError("Morphion must be an array of terms")
  const seen = new Set<number | string>()
  const children = new Map<number, MatraASTChild>()
  const props: [string, MatraASTChild][] = []
  let tag: string | undefined
  for (const term of terms) {
    if (term === null || typeof term !== "object") throw new TypeError("Invalid Morphion term")
    const { exponent, val } = term
    validateExponent(exponent)
    if (seen.has(exponent)) throw new TypeError("Duplicate Morphion exponent")
    seen.add(exponent)
    if (exponent === 0) {
      if (typeof val !== "string")
        throw new TypeError("Morphion exponent 0 must contain a tag string")
      tag = val
    } else if (typeof exponent === "number") children.set(exponent, cloneCoefficient(val))
    else props.push([exponent, cloneCoefficient(val)])
  }
  if (tag === undefined) throw new TypeError("Morphion requires a tag at exponent 0")
  for (const exponent of children.keys()) {
    if (exponent > children.size)
      throw new TypeError("Morphion child exponents must be contiguous from 1")
  }
  return {
    tag,
    props: Object.fromEntries(
      props.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
    ),
    children: Array.from(
      { length: children.size },
      (_, index) => children.get(index + 1) as MatraASTChild,
    ),
  }
}

/** 指数に対応する係数をcopyして取得する。 */
export function getMorphionValue(terms: MatraMorphion, exponent: number | string): MatraASTChild {
  validateExponent(exponent)
  const normalized = astToMorphion(morphionToAST(terms))
  const term = normalized.find(item => item.exponent === exponent)
  if (!term) throw new RangeError(`Morphion exponent not found: ${String(exponent)}`)
  return term.val
}

/** 既存の指数の係数を置換し、正規順の新しい項列を返す。 */
export function replaceMorphionValue(
  terms: MatraMorphion,
  exponent: number | string,
  value: MatraASTChild,
): MatraMorphion {
  validateExponent(exponent)
  const normalized = astToMorphion(morphionToAST(terms))
  if (!normalized.some(item => item.exponent === exponent)) {
    throw new RangeError(`Morphion exponent not found: ${String(exponent)}`)
  }
  const replaced = normalized.map(item =>
    item.exponent === exponent ? { exponent, val: value } : item,
  )
  return astToMorphion(morphionToAST(replaced))
}

/** 文書nodeに指数に対応するパートが存在するかを判定する。 */
export function hasDocumentMorphionPart(node: MatraAST, exponent: number | string): boolean {
  validateExponent(exponent)
  return hasDocumentMorphionPartReference(copyDocumentNode(node), exponent)
}

/** 文書Morphionを検証し、項の順序によらず構造的に比較する。 */
export function equalDocumentMorphions(left: MatraMorphion, right: MatraMorphion): boolean {
  const leftNode = morphionToAST(left)
  const rightNode = morphionToAST(right)
  return equalDocumentValues(leftNode, rightNode)
}

function equalDocumentValues(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => equalDocumentValues(value, right[index]))
    )
  }
  if (!isValueMap(left) || !isValueMap(right)) return false
  const keys = Object.keys(left)
  return (
    keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && equalDocumentValues(left[key], right[key]))
  )
}

function isValueMap(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** rootから指数pathをたどり、パートのcopyを返す。 */
export function getDocumentMorphionPartAtPath(
  node: MatraAST,
  path: readonly (number | string)[],
): MatraASTChild {
  validatePath(path)
  let value: MatraASTChild = copyDocumentNode(node)
  for (const exponent of path) {
    if (!isMatraAST(value)) throw new TypeError("Morphion path requires a document node")
    value = getDocumentMorphionPartReference(value, exponent)
  }
  return value
}

/** rootから指数pathをたどり、パートの存在を判定する。 */
export function hasDocumentMorphionPartAtPath(
  node: MatraAST,
  path: readonly (number | string)[],
): boolean {
  validatePath(path)
  let value: MatraASTChild = copyDocumentNode(node)
  for (const exponent of path) {
    if (!isMatraAST(value)) throw new TypeError("Morphion path requires a document node")
    if (!hasDocumentMorphionPartReference(value, exponent)) return false
    value = getDocumentMorphionPartReference(value, exponent)
  }
  return true
}

/** rootから指数pathをたどり、既存のパートを置換した新しいrootを返す。 */
export function replaceDocumentMorphionPartAtPath(
  node: MatraAST,
  path: readonly (number | string)[],
  value: MatraASTChild,
): MatraAST {
  validatePath(path)
  const root = copyDocumentNode(node)
  if (path.length === 0) return copyDocumentNode(value)

  let parent: MatraASTChild = root
  for (let index = 0; index < path.length - 1; index++) {
    if (!isMatraAST(parent)) throw new TypeError("Morphion path requires a document node")
    parent = getDocumentMorphionPartReference(parent, path[index])
  }
  if (!isMatraAST(parent)) throw new TypeError("Morphion path requires a document node")
  const exponent = path[path.length - 1]
  getDocumentMorphionPartReference(parent, exponent)
  if (exponent === 0) {
    if (typeof value !== "string")
      throw new TypeError("Morphion exponent 0 must contain a tag string")
    parent.tag = value
  } else if (typeof exponent === "number") {
    parent.children[exponent - 1] = cloneCoefficient(value)
  } else {
    parent.props[exponent] = cloneCoefficient(value)
  }
  return root
}

function copyDocumentNode(value: unknown): MatraAST {
  if (!isMatraAST(value)) throw new TypeError("Morphion path requires a document node")
  const copy = cloneCoefficient(value)
  if (!isMatraAST(copy)) throw new TypeError("Morphion path requires a document node")
  return copy
}

function validatePath(path: readonly (number | string)[]): void {
  if (!Array.isArray(path)) throw new TypeError("Morphion path must be an array")
  for (const exponent of path) validateExponent(exponent)
}

/** 文書Morphionのnodeを深さ優先で検索する。 */
export function findDocumentMorphionNodes(
  terms: MatraMorphion,
  predicate: (node: MatraAST, path: readonly (number | string)[]) => boolean,
): DocumentMorphionNodeMatch[] {
  if (typeof predicate !== "function") throw new TypeError("Expected a node predicate")
  const root = morphionToAST(terms)
  const matches: DocumentMorphionNodeMatch[] = []

  function walk(node: MatraAST, path: (number | string)[]): void {
    const candidate = morphionToAST(astToMorphion(node))
    const selected = predicate(candidate, [...path])
    if (typeof selected !== "boolean") throw new TypeError("Node predicate must return a boolean")
    if (selected) matches.push({ node: morphionToAST(astToMorphion(node)), path: [...path] })

    node.children.forEach((child, index) => {
      if (isMatraAST(child)) walk(child, [...path, index + 1])
    })
    for (const key of Object.keys(node.props).sort()) {
      const value = node.props[key]
      if (isMatraAST(value)) walk(value, [...path, key])
    }
  }

  walk(root, [])
  return matches
}

/** 文書nodeを子から親へ走査し、条件に合うnodeを変換する。 */
export function mapDocumentMorphionNodes(
  node: MatraAST,
  predicate: (node: MatraAST, path: readonly (number | string)[]) => boolean,
  transform: (node: MatraAST, path: readonly (number | string)[]) => MatraAST,
): MatraAST {
  if (typeof predicate !== "function") throw new TypeError("Expected a node predicate")
  if (typeof transform !== "function") throw new TypeError("Expected a node transform")
  const root = copyDocumentNode(node)

  function walk(current: MatraAST, path: (number | string)[]): MatraAST {
    current.children.forEach((child, index) => {
      if (isMatraAST(child)) current.children[index] = walk(child, [...path, index + 1])
    })
    for (const key of Object.keys(current.props).sort()) {
      const value = current.props[key]
      if (isMatraAST(value)) current.props[key] = walk(value, [...path, key])
    }

    const selected = predicate(copyDocumentNode(current), [...path])
    if (typeof selected !== "boolean") throw new TypeError("Node predicate must return a boolean")
    if (!selected) return current
    return copyDocumentNode(transform(copyDocumentNode(current), [...path]))
  }

  return walk(root, [])
}

function validateExponent(exponent: unknown): asserts exponent is number | string {
  if (
    typeof exponent !== "string" &&
    !(typeof exponent === "number" && Number.isSafeInteger(exponent) && exponent >= 0)
  ) {
    throw new TypeError("Morphion exponent must be a string or a non-negative safe integer")
  }
}

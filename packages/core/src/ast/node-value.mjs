/** @param {unknown} value */
export function isNodeShape(value) {
  return (
    isRecord(value) &&
    typeof value.tag === "string" &&
    isRecord(value.props) &&
    Array.isArray(value.children)
  )
}

/** @param {unknown} value */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

// 係数直下のみをnodeとして扱い、配列・mapの内部は値としてcopyする。
/**
 * @param {unknown} value
 * @param {Set<object>} [active]
 * @returns {import("./types.js").MatraASTChild}
 */
export function cloneCoefficient(value, active = new Set()) {
  if (!isNodeShape(value)) return cloneValue(value, active)
  enter(value, active)
  assertValueContainer(value.props)
  assertValueContainer(value.children)
  try {
    return {
      tag: value.tag,
      props: Object.fromEntries(
        Object.entries(value.props).map(([key, val]) => [key, cloneCoefficient(val, active)]),
      ),
      children: Array.from(value.children, child => cloneCoefficient(child, active)),
    }
  } finally {
    active.delete(value)
  }
}

/** @returns {import("./types.js").MatraValue} */
function cloneValue(value, active) {
  if (value === null) return null
  if (typeof value === "string" || typeof value === "boolean") return value
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value !== "object" || value === null)
    throw new TypeError("Morphion coefficients must be JSON-compatible values or document nodes")
  enter(value, active)
  assertValueContainer(value)
  try {
    if (Array.isArray(value)) return Array.from(value, item => cloneValue(item, active))
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
      throw new TypeError("Morphion coefficient maps must be plain objects")
    return Object.fromEntries(
      Object.entries(value).map(([key, val]) => [key, cloneValue(val, active)]),
    )
  } finally {
    active.delete(value)
  }
}

function enter(value, active) {
  if (active.has(value)) throw new TypeError("Morphion coefficients must not contain cycles")
  active.add(value)
}

/**
 * @param {import("./types.js").MatraAST} node
 * @param {number | string} exponent
 * @returns {import("./types.js").MatraASTChild}
 */
export function getDocumentMorphionPart(node, exponent) {
  if (!isNodeShape(node)) throw new TypeError("Morphion part requires a document node")
  validateExponent(exponent)
  return getDocumentMorphionPartReference(cloneCoefficient(node), exponent)
}

/**
 * @param {import("./types.js").MatraAST} node
 * @param {number | string} exponent
 * @returns {boolean}
 */
export function hasDocumentMorphionPart(node, exponent) {
  if (!isNodeShape(node)) throw new TypeError("Morphion part requires a document node")
  validateExponent(exponent)
  return hasDocumentMorphionPartReference(cloneCoefficient(node), exponent)
}

/**
 * @param {import("./types.js").MatraAST} node
 * @param {number | string} exponent
 * @param {import("./types.js").MatraASTChild} value
 * @returns {import("./types.js").MatraAST}
 */
function replaceDocumentMorphionPart(node, exponent, value) {
  if (!isNodeShape(node)) throw new TypeError("Morphion part requires a document node")
  validateExponent(exponent)
  const copy = cloneCoefficient(node)
  if (!hasDocumentMorphionPartReference(copy, exponent)) {
    throw new RangeError(`Morphion exponent not found: ${String(exponent)}`)
  }
  if (exponent === 0) {
    if (typeof value !== "string")
      throw new TypeError("Morphion exponent 0 must contain a tag string")
    copy.tag = value
  } else if (typeof exponent === "number") {
    copy.children[exponent - 1] = cloneCoefficient(value)
  } else {
    copy.props[exponent] = cloneCoefficient(value)
  }
  return copy
}

/**
 * @param {import("./types.js").MatraAST} node
 * @param {number | string} exponent
 * @returns {import("./types.js").MatraASTChild}
 */
export function getDocumentMorphionPartReference(node, exponent) {
  if (!hasDocumentMorphionPartReference(node, exponent)) {
    throw new RangeError(`Morphion exponent not found: ${String(exponent)}`)
  }
  if (exponent === 0) return node.tag
  if (typeof exponent === "number") return node.children[exponent - 1]
  return node.props[exponent]
}

/**
 * @param {import("./types.js").MatraAST} node
 * @param {number | string} exponent
 * @returns {boolean}
 */
export function hasDocumentMorphionPartReference(node, exponent) {
  if (!isNodeShape(node)) throw new TypeError("Morphion part requires a document node")
  validateExponent(exponent)
  if (exponent === 0) return true
  return typeof exponent === "number"
    ? exponent <= node.children.length
    : Object.hasOwn(node.props, exponent)
}

function validateExponent(exponent) {
  if (
    typeof exponent !== "string" &&
    !(typeof exponent === "number" && Number.isSafeInteger(exponent) && exponent >= 0)
  ) {
    throw new TypeError("Morphion exponent must be a string or a non-negative safe integer")
  }
}

/** @param {unknown} target @param {string} name */
export function getMatraMember(target, name) {
  if (isNodeShape(target)) {
    if (name === "length" && !Object.hasOwn(target.props, name)) {
      throw new RangeError(
        "Morphion exponent not found: length. Use length(value) to count node children.",
      )
    }
    return getDocumentMorphionPart(target, name)
  }
  if (target == null || !Object.hasOwn(Object(target), name))
    throw new ReferenceError(`Unknown member: ${name}`)
  return target[name]
}

/**
 * 評価済みの要素列を検証してnodeを構築する。
 * @returns {import("./types.js").MatraAST}
 */
export function nodeFromItems(items) {
  if (items.length === 0) {
    throw new TypeError("An empty node literal has no tag. Use List() to construct an empty List.")
  }
  const [head, ...children] = items
  const { tag, props } = readNodeHead(head)
  return cloneCoefficient({ tag, props, children })
}

/** headの検証と係数のcopyを分け、JSONの再帰変換でも同じ契約を使う。 */
export function readNodeHead(head) {
  let tag
  let props
  if (typeof head === "string" && head.length > 0) {
    tag = head
    props = {}
  } else if (isPlainMap(head)) {
    assertValueContainer(head)
    const keys = Object.keys(head)
    if (keys.length === 1 && keys[0].length > 0 && isPlainMap(head[keys[0]])) {
      tag = keys[0]
      props = head[tag]
    }
  }
  if (tag === undefined)
    throw new TypeError("Node head must be a nonempty tag string or a single tag-to-props object")
  assertValueContainer(props)
  return { tag, props }
}

/** JSONに保存できないkeyや疎な配列を黙って落とさない。 */
export function assertValueContainer(value) {
  const array = Array.isArray(value)
  const keys = Reflect.ownKeys(value)
  if (array && keys.length !== value.length + 1)
    throw new TypeError("Matra arrays must be dense and have no extra properties")
  for (const key of keys) {
    if (array && key === "length") continue
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (
      typeof key !== "string" ||
      !descriptor.enumerable ||
      !("value" in descriptor) ||
      (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))
    )
      throw new TypeError("Matra values require enumerable string data keys")
  }
}

export function isPlainMap(value) {
  return (
    isRecord(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  )
}

/** nodeの内部配列を公開せず、通常の値操作と同じcopy契約を保つ。 */
export function nodeItems(value) {
  if (!isNodeShape(value)) throw new TypeError("Expected a document node")
  return cloneCoefficient(value).children
}

/** Matraの添字参照。数値は0始まりのchild indexを使う。 */
export function getMatraPart(target, key) {
  if (typeof key === "number") {
    if (!Number.isSafeInteger(key) || key < 0) {
      throw new TypeError("Child index must be a non-negative safe integer")
    }
    const items = nodeItems(target)
    if (key >= items.length) throw new RangeError(`Child index not found: ${key}`)
    return items[key]
  }
  return getDocumentMorphionPart(target, key)
}

export const documentBuiltins = {
  List: (...children) => nodeFromItems(["List", ...children]),
  Rational: (...children) => nodeFromItems(["Rational", ...children]),
  length: value => nodeItems(value).length,
  Morphion: {
    get: getDocumentMorphionPart,
    has: hasDocumentMorphionPart,
    with: replaceDocumentMorphionPart,
  },
}

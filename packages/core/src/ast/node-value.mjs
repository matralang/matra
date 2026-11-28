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
  if (isNodeShape(target) && name !== "tag" && name !== "props" && name !== "children") {
    return getDocumentMorphionPart(target, name)
  }
  if (target == null || !Object.hasOwn(Object(target), name))
    throw new ReferenceError(`Unknown member: ${name}`)
  return target[name]
}

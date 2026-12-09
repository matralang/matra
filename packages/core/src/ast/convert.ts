import { assertValueContainer, isNodeShape, isPlainMap, readNodeHead } from "./node-value.mjs"
import type { MatraAST, MatraJSON } from "./types.js"

export function isMatraAST(value: unknown): value is MatraAST {
  return isNodeShape(value)
}

export function isMatraJSON(value: unknown): value is MatraJSON {
  if (!Array.isArray(value)) return false
  try {
    matraJSONToAST(value as MatraJSON)
    return true
  } catch {
    return false
  }
}

/** object形式のASTをMorphion nodeの交換表現に変換する。 */
export function astToMatraJSON(ast: MatraAST): MatraJSON {
  if (!isMatraAST(ast)) throw new TypeError("Expected a document node")
  return encode(ast, new Set()) as MatraJSON
}

/** JSONの全配列をnodeとして検証し、object形式のASTへ変換する。 */
export function matraJSONToAST(node: MatraJSON): MatraAST {
  if (!Array.isArray(node)) throw new TypeError("Expected a MatraJSON node array")
  return decode(node, new Set()) as MatraAST
}

function enter(value: object, active: Set<object>): void {
  if (active.has(value)) throw new TypeError("MatraJSON values must not contain cycles")
  assertValueContainer(value)
  active.add(value)
}

function scalar(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number" && Number.isFinite(value)) return true
  throw new TypeError("MatraJSON values must be finite JSON values")
}

// JavaScript APIのnodeを再帰変換し、既存の配列値はListへ移行する。
function encode(value: unknown, active: Set<object>): unknown {
  if (value === null || typeof value !== "object") {
    scalar(value)
    return value
  }
  enter(value, active)
  try {
    if (isMatraAST(value)) {
      if (value.tag.length === 0 || !isPlainMap(value.props))
        throw new TypeError("Expected a nonempty tag and plain props object")
      enter(value.props, active)
      let props: Record<string, unknown>
      try {
        props = Object.fromEntries(
          Object.entries(value.props).map(([key, item]) => [key, encode(item, active)]),
        )
      } finally {
        active.delete(value.props)
      }
      enter(value.children, active)
      try {
        const head = Object.keys(props).length ? { [value.tag]: props } : value.tag
        return [head, ...Array.from(value.children, child => encode(child, active))]
      } finally {
        active.delete(value.children)
      }
    }
    if (Array.isArray(value)) return ["List", ...Array.from(value, item => encode(item, active))]
    if (!isPlainMap(value)) throw new TypeError("MatraJSON maps must be plain objects")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, encode(item, active)]),
    )
  } finally {
    active.delete(value)
  }
}

function decode(value: unknown, active: Set<object>): unknown {
  if (value === null || typeof value !== "object") {
    scalar(value)
    return value
  }
  enter(value, active)
  try {
    if (Array.isArray(value)) {
      // headのobjectは通常mapとは別に扱い、props内の値だけを再帰変換する。
      const shape = readNodeHead(value[0])
      let props = {}
      if (typeof value[0] !== "string") {
        enter(value[0], active)
        const rawProps = shape.props
        try {
          props = decode(rawProps, active)
        } finally {
          active.delete(value[0])
        }
      }
      return {
        tag: shape.tag,
        props,
        children: Array.from(value.slice(1), child => decode(child, active)),
      }
    }
    if (!isPlainMap(value)) throw new TypeError("MatraJSON maps must be plain objects")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, decode(item, active)]),
    )
  } finally {
    active.delete(value)
  }
}

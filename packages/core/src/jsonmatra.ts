import { readFile } from "node:fs/promises"
import { extname, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { isMatraAST, matraJSONToAST } from "./ast/convert.js"
import { assertValueContainer, isPlainMap } from "./ast/node-value.mjs"
import type { SourcePosition } from "./ast/types.js"
import { isMatraTemplateStrings, type MatraRawSource, matra as matraTemplate } from "./template.js"

export type JSONMatraPrimitive = string | number | boolean | null

export type MatraDocumentSource = {
  kind: "MatraDocumentSource"
  source: string
}

export type MatraExpressionSource = {
  kind: "MatraExpressionSource"
  source: string
}

export type { MatraRawSource } from "./template.js"

export interface JSONMatraNode {
  tag: string
  props: Record<string, JSONMatraValue>
  children: JSONMatraValue[]
  position?: SourcePosition
}

export type JSONMatraValue =
  | JSONMatraPrimitive
  | JSONMatraValue[]
  | { [key: string]: JSONMatraValue }
  | JSONMatraNode
  | MatraDocumentSource
  | MatraExpressionSource

type TemplateInput = TemplateStringsArray | string

export async function loadMatra(path: string): Promise<JSONMatraValue> {
  if (path.endsWith(".matra.json")) {
    return normalizeMatra(JSON.parse(await readFile(path, "utf8")))
  }

  if (path.endsWith(".matra.js")) {
    const moduleUrl = pathToFileURL(resolve(path)).href
    const module = await import(moduleUrl)
    if (!("default" in module)) {
      throw new Error(`Matra module must have a default export: ${path}`)
    }
    return normalizeMatra(module.default)
  }

  if (path.endsWith(".jsonm")) {
    return normalizeMatra(parseJSONMSource(await readFile(path, "utf8"), path))
  }

  throw new Error(`Unsupported Matra file extension: ${extname(path) || "(none)"}`)
}

export function normalizeMatra(input: unknown): JSONMatraValue {
  return normalizeValue(input, new Set())
}

function normalizeValue(input: unknown, active: Set<object>, nodePosition = true): JSONMatraValue {
  if (input === null || typeof input === "string" || typeof input === "boolean")
    return input as JSONMatraPrimitive
  if (typeof input === "number" && Number.isFinite(input)) return input
  if (typeof input !== "object") throw new TypeError("Expected a finite JSON Matra value")
  if (active.has(input)) throw new TypeError("Matra values must not contain cycles")
  active.add(input)
  try {
    if (Array.isArray(input)) {
      return matraJSONToAST(input as import("./ast/types.js").MatraJSON) as JSONMatraNode
    }
    assertValueContainer(input)
    if (Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null)
      throw new TypeError("Matra maps must be plain objects")
    if (nodePosition && isMatraAST(input)) {
      if (!input.tag) throw new TypeError("Expected a nonempty tag")
      assertValueContainer(input.children)
      return {
        tag: input.tag,
        props: normalizeValue(input.props, active, false) as Record<string, JSONMatraValue>,
        children: Array.from(input.children, child => normalizeValue(child, active)),
        ...(input.position ? { position: structuredClone(input.position) } : {}),
      }
    }
    if (nodePosition && isSourceNode(input)) return { kind: input.kind, source: input.source }
    return Object.fromEntries(
      Object.entries(input).map(([key, value]) => [key, normalizeValue(value, active)]),
    )
  } finally {
    active.delete(input)
  }
}

export interface MatraFactory {
  (input: unknown): JSONMatraValue
  (strings: TemplateStringsArray, ...values: unknown[]): string
  doc(strings: TemplateInput, ...values: unknown[]): MatraDocumentSource
  expr(strings: TemplateInput, ...values: unknown[]): MatraExpressionSource
  ast(input: unknown): JSONMatraValue
  tuple(tag: string, props?: unknown, children?: unknown[]): JSONMatraNode
  raw(source: string): MatraRawSource
}

export const matra = Object.assign(
  (input: unknown, ...values: unknown[]) =>
    isMatraTemplateStrings(input) ? matraTemplate(input, ...values) : normalizeMatra(input),
  {
    doc(strings: TemplateInput, ...values: unknown[]): MatraDocumentSource {
      return { kind: "MatraDocumentSource", source: templateSource(strings, values) }
    },

    expr(strings: TemplateInput, ...values: unknown[]): MatraExpressionSource {
      return { kind: "MatraExpressionSource", source: templateSource(strings, values) }
    },

    ast(input: unknown): JSONMatraValue {
      return normalizeMatra(input)
    },

    tuple(tag: string, props: unknown = {}, children: unknown[] = []): JSONMatraNode {
      if (typeof tag !== "string" || !tag || !isPlainMap(props) || !Array.isArray(children))
        throw new TypeError("Expected a nonempty tag, plain props, and a children array")
      return normalizeMatra({ tag, props, children }) as JSONMatraNode
    },

    raw: matraTemplate.raw,
  },
) as MatraFactory

function parseJSONMSource(source: string, path: string): JSONMatraValue {
  const doc = parseTaggedSource(source, "doc")
  if (doc !== undefined) return matra.doc(doc)

  const expr = parseTaggedSource(source, "expr")
  if (expr !== undefined) return matra.expr(expr)

  throw new Error(
    `.jsonm parsing is not implemented for this syntax: ${path}. ` +
      "Only matra.doc`...` and matra.expr`...` placeholders are supported.",
  )
}

function parseTaggedSource(source: string, tag: "doc" | "expr"): string | undefined {
  const match = source.match(new RegExp(`^\\s*matra\\.${tag}\\s*\`([\\s\\S]*)\`\\s*;?\\s*$`))
  return match?.[1]
}

function templateSource(strings: TemplateInput, values: unknown[]): string {
  if (typeof strings === "string") return strings
  return strings.reduce((source, chunk, index) => {
    const value = index < values.length ? String(values[index]) : ""
    return source + chunk + value
  }, "")
}

function isSourceNode(input: unknown): input is MatraDocumentSource | MatraExpressionSource {
  return (
    isRecord(input) &&
    (input.kind === "MatraDocumentSource" || input.kind === "MatraExpressionSource") &&
    typeof input.source === "string"
  )
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input)
}

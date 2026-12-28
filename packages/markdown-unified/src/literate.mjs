import { types } from "node:util"
import { toString as textContent } from "mdast-util-to-string"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { IN_PROCESS_LIMITS, runInWorker } from "./literate-isolation.mjs"
import { runInProcess } from "./literate-process-host.mjs"

const identifier = /^[A-Za-z_$][\w$]*$/
const languages = {
  matra: "matra",
  javascript: "javascript",
  js: "javascript",
  python: "python",
  py: "python",
}
const normalize = value => value.normalize("NFC")

export class MarkdownLiterateError extends Error {
  constructor(diagnostics) {
    super(
      diagnostics
        .map(
          item =>
            `${item.document}:${item.position?.start.line ?? 1}:${item.position?.start.column ?? 1}: ${item.code}: ${item.message}`,
        )
        .join("\n"),
    )
    this.name = "MarkdownLiterateError"
    this.code = diagnostics.length === 1 ? diagnostics[0].code : "STATIC_ERRORS"
    this.diagnostics = diagnostics
  }
}

function diagnostic(index, node, code, message, related = []) {
  return {
    code,
    message,
    document: index.document,
    position: node?.position,
    related: related.map(item => ({
      document: index.document,
      position: item.node?.position ?? item.position,
    })),
  }
}

function raise(index, node, code, message, related) {
  throw new MarkdownLiterateError([diagnostic(index, node, code, message, related)])
}

function decodeSegment(value) {
  const decoded = normalize(decodeURIComponent(value))
  if (!decoded || decoded === "." || decoded === ".." || /[\p{Cc}]/u.test(decoded))
    throw new Error("Invalid URI segment")
  return decoded
}

function candidates(scope, name, inherit = false) {
  for (let current = scope; current; current = inherit ? current.parent : undefined) {
    const found = current.definitions.get(name)
    if (found) return found
  }
  return []
}

function unique(index, found, node, name) {
  if (!found.length) raise(index, node, "UNRESOLVED_REFERENCE", `Unknown reference: ${name}`)
  if (found.length > 1)
    raise(index, node, "AMBIGUOUS_REFERENCE", `Ambiguous reference: ${name}`, found)
  return found[0]
}

export function resolveMarkdownReference(index, uri, node = index.tree) {
  try {
    const match = /^matra:\/\/([^/?#:@]+)\/([^?#]+)$/.exec(uri)
    if (!match) throw new Error("Expected matra://ID/path without query or fragment")
    const id = decodeSegment(match[1])
    const parts = match[2].split("/").map(decodeSegment)
    if (id !== index.id) throw new Error(`Unknown document: ${id}`)
    let scope = index.root
    while (parts.length > 1 && scope.children.has(parts[0]))
      scope = scope.children.get(parts.shift())
    if (parts.length === 1) return unique(index, candidates(scope, parts[0]), node, uri)
    let kind, language, name
    if (parts[0] === "code" && parts.length === 4 && parts[2] === "name") {
      ;[kind, language, , name] = parts
    } else if (parts[0] === "math" && parts.length === 3 && parts[1] === "name") {
      kind = "math"
      name = parts[2]
    }
    if (name)
      return unique(
        index,
        candidates(scope, name).filter(
          item => item.kind === kind && (!language || item.language === language),
        ),
        node,
        uri,
      )
    if (parts.length === 3 && /^(?:[1-9]\d*)$/.test(parts[2])) {
      const blocks = scope.blocks.filter(
        block => block.kind === parts[0] && (block.language ?? block.mode) === parts[1],
      )
      const block = blocks[Number(parts[2]) - 1]
      if (block) {
        block.reference ??= { kind: "block", block, scope, node: block.node }
        return block.reference
      }
    }
    throw new Error(`Unknown reference: ${uri}`)
  } catch (error) {
    if (error instanceof MarkdownLiterateError) throw error
    raise(index, node, "UNRESOLVED_REFERENCE", error?.message ?? String(error))
  }
}

function binding(node) {
  if (node.type !== "paragraph" || node.children.length !== 3) return undefined
  const [strong, colon, expression] = node.children
  if (
    strong.type !== "strong" ||
    colon.type !== "text" ||
    !/^:\s*$/.test(colon.value) ||
    !["inlineCode", "inlineMath"].includes(expression.type)
  )
    return undefined
  const name = textContent(strong)
  return identifier.test(name) ? { name, expression } : undefined
}

function addDefinition(index, scope, definition) {
  const existing = scope.definitions.get(definition.name) ?? []
  const collision = existing.filter(
    item =>
      item.kind === "binding" ||
      definition.kind === "binding" ||
      (item.kind === definition.kind && item.language === definition.language),
  )
  if (collision.length)
    index.diagnostics.push(
      diagnostic(
        index,
        definition.node,
        "DUPLICATE_DEFINITION",
        `Duplicate definition: ${definition.name}`,
        collision,
      ),
    )
  existing.push(definition)
  scope.definitions.set(definition.name, existing)
}

function errorPosition(index, node, error) {
  if (error?.position) return { position: error.position }
  if (!error?.loc || !node?.position) return node
  const lines = index.source.split("\n")
  let line, column
  if (node.type === "code") {
    line = node.position.start.line + error.loc.line
    const logical = node.value.split("\n")[error.loc.line - 1] ?? ""
    const raw = (lines[line - 1] ?? "").replace(/\r$/, "")
    column = Math.max(0, raw.lastIndexOf(logical)) + error.loc.column + 1
  } else if (node.type === "inlineCode") {
    const raw = index.source.slice(node.position.start.offset, node.position.end.offset)
    const delimiter = /^`+/.exec(raw)[0].length
    const padded = raw.slice(delimiter, -delimiter).replace(/\r?\n/g, " ")
    const trim = padded.startsWith(" ") && padded.endsWith(" ") && padded.trim() ? 1 : 0
    const offset = node.position.start.offset + delimiter + trim + (error.pos ?? error.loc.column)
    const before = index.source.slice(0, offset).split("\n")
    line = before.length
    column = before.at(-1).length + 1
  } else return node
  const offset =
    lines.slice(0, line - 1).reduce((length, text) => length + text.length + 1, 0) + column - 1
  const point = { line, column, offset }
  return { position: { start: point, end: point } }
}

export async function buildMarkdownLiterate(source, options = {}) {
  if (
    typeof source !== "string" ||
    typeof options.id !== "string" ||
    !options.id ||
    [".", ".."].includes(options.id) ||
    /[\p{Cc}]/u.test(options.id)
  )
    throw new TypeError("Expected Markdown source and a nonempty document id")
  const root = { name: "", children: new Map(), definitions: new Map(), blocks: [] }
  const index = {
    format: "matra-markdown-literate-1",
    source,
    id: normalize(options.id),
    document: options.document ?? "<markdown>",
    root,
    tree: unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(source),
    blocks: [],
    outputs: [],
    bindings: [],
    diagnostics: [],
    math: options.math,
  }
  const code =
    options.code ?? (await import("@matra/core/experimental/literate")).createMarkdownCodeAdapter()
  index.code = code
  const attempt = async (node, action) => {
    try {
      return await action()
    } catch (error) {
      if (error instanceof MarkdownLiterateError) index.diagnostics.push(...error.diagnostics)
      else
        index.diagnostics.push(
          diagnostic(
            index,
            errorPosition(index, node, error),
            error?.code ?? "SYNTAX",
            error?.message ?? String(error),
          ),
        )
      return undefined
    }
  }
  const collect = async (node, scope, inTable = false) => {
    if (node.type === "code" && Object.hasOwn(languages, node.lang)) {
      const language = languages[node.lang]
      const plan = await attempt(node, () => code.analyze(language, node.value))
      if (plan) {
        const block = { kind: "code", language, plan, scope, node }
        index.blocks.push(block)
        scope.blocks.push(block)
        for (const name of plan.names)
          addDefinition(index, scope, { name, kind: "code", language, block, scope, node })
      }
      return
    }
    const bound = binding(node)
    if (bound) {
      const definition = { kind: "binding", ...bound, scope, node }
      if (bound.expression.type === "inlineCode")
        definition.plan = await attempt(bound.expression, () =>
          code.parseExpression(bound.expression.value),
        )
      else
        definition.mathPlan = await attempt(bound.expression, () => {
          if (!index.math) throw new Error("Math requires createMarkdownMathAdapter()")
          const plan = index.math.analyze(bound.expression.value)
          if (plan.names.length)
            throw new Error("A binding requires a math expression, not a declaration")
          return plan
        })
      addDefinition(index, scope, definition)
      index.bindings.push(definition)
      index.outputs.push({ kind: "remove", node, scope })
      return
    }
    if (node.type === "math" || node.type === "inlineMath") {
      const plan = await attempt(node, () => {
        if (!index.math) throw new Error("Math requires createMarkdownMathAdapter()")
        return index.math.analyze(node.value)
      })
      if (plan) {
        const block = {
          kind: "math",
          mode: node.type === "math" ? "display" : "inline",
          plan,
          scope,
          node,
        }
        index.blocks.push(block)
        scope.blocks.push(block)
        for (const name of plan.names)
          addDefinition(index, scope, { name, kind: "math", block, scope, node })
      }
      return
    }
    if (node.type === "link") {
      if (node.url.startsWith("matra:")) {
        const name = textContent(node)
        if (!identifier.test(name))
          index.diagnostics.push(
            diagnostic(index, node, "INVALID_BINDING", "Link binding requires an ASCII identifier"),
          )
        else {
          const definition = { name, kind: "binding", uri: node.url, scope, node }
          addDefinition(index, scope, definition)
          index.bindings.push(definition)
          index.outputs.push({ kind: "remove", node, scope })
        }
      }
      return
    }
    if (node.type === "image") {
      if (node.url.startsWith("matra:"))
        index.outputs.push({ kind: "expand", uri: node.url, node, scope, inTable })
      return
    }
    if (node.type === "inlineCode") {
      const plan = await attempt(node, () => code.parseExpression(node.value))
      if (plan) index.outputs.push({ kind: "expression", plan, node, scope, inTable })
      return
    }
    for (const child of node.children ?? [])
      await collect(child, scope, inTable || node.type === "table")
  }
  const stack = [{ depth: 0, scope: root }]
  for (const [offset, node] of index.tree.children.entries()) {
    if (node.type === "heading") {
      if (offset === 0 && node.depth === 1) continue
      while (stack.at(-1).depth >= node.depth) stack.pop()
      const parent = stack.at(-1).scope
      const name = normalize(textContent(node))
      if (["code", "math"].includes(name) || !name || name === "." || name === "..")
        index.diagnostics.push(
          diagnostic(index, node, "INVALID_HEADING", `Reserved or empty heading: ${name}`),
        )
      if (parent.children.has(name))
        index.diagnostics.push(
          diagnostic(index, node, "DUPLICATE_HEADING", `Duplicate heading: ${name}`, [
            parent.children.get(name),
          ]),
        )
      const scope = { name, parent, node, children: new Map(), definitions: new Map(), blocks: [] }
      parent.children.set(name, scope)
      stack.push({ depth: node.depth, scope })
    } else await collect(node, stack.at(-1).scope)
  }
  for (const item of [...index.bindings, ...index.outputs]) {
    if (item.uri)
      item.target = await attempt(item.node, () =>
        resolveMarkdownReference(index, item.uri, item.node),
      )
  }
  if (index.math)
    await attempt(index.tree, () =>
      index.math.validate(
        [
          ...index.blocks.filter(block => block.kind === "math"),
          ...index.bindings
            .filter(item => item.mathPlan)
            .map(item => ({
              plan: item.mathPlan,
              scope: item.scope,
              node: item.node,
              definition: item,
            })),
        ],
        (scope, name, node = scope.node) =>
          unique(index, candidates(scope, name, true), node, name),
      ),
    )
  if (index.diagnostics.length) throw new MarkdownLiterateError(index.diagnostics)
  return index
}

// buildはユーザーコードを実行せず、索引と構文検証を作る。
export const indexMarkdownLiterate = buildMarkdownLiterate

function codeSpan(text) {
  const runs = text.match(/`+/g) ?? []
  const fence = "`".repeat(Math.max(0, ...runs.map(run => run.length)) + 1)
  const padding = /^[ `]|[ `]$/.test(text) ? " " : ""
  return `${fence}${padding}${text}${padding}${fence}`
}

function serialize(index, node, value, definition) {
  const related = definition ? [definition] : []
  if (value === undefined)
    raise(index, node, "NO_VALUE", "The referenced block has no value", related)
  if (typeof value === "function")
    raise(
      index,
      node,
      "FUNCTION_OUTPUT",
      "Call the function explicitly before expanding it",
      related,
    )
  if (value && typeof value === "object" && types.isProxy(value))
    raise(index, node, "VALUE_CONVERSION", "Output cannot contain proxies", related)
  if (index.math?.isValue(value)) return `$${index.math.toTeX(value)}$`
  const validate = (item, active = new Set()) => {
    if (item === null || typeof item === "string" || typeof item === "boolean") return
    if (typeof item === "number" && Number.isFinite(item)) return
    if (typeof item !== "object" || active.has(item))
      throw new TypeError("Output must be finite JSON data")
    if (types.isProxy(item)) throw new TypeError("Output cannot contain proxies")
    if (Object.getOwnPropertySymbols(item).length)
      throw new TypeError("Output cannot contain symbol keys")
    if (Array.isArray(item)) {
      if (Object.keys(item).length !== item.length)
        throw new TypeError("Output arrays must be dense")
      for (let index = 0; index < item.length; index++) {
        if (!Object.hasOwn(item, index)) throw new TypeError("Output arrays must be dense")
      }
    } else {
      const prototype = Object.getPrototypeOf(item)
      if (prototype !== null && Object.getPrototypeOf(prototype) !== null)
        throw new TypeError("Output objects must be plain JSON data")
    }
    active.add(item)
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(item))) {
      if (!descriptor.enumerable && !(Array.isArray(item) && key === "length"))
        throw new TypeError("Output properties must be enumerable")
      if (!Object.hasOwn(descriptor, "value"))
        throw new TypeError("Output cannot contain accessors")
      validate(descriptor.value, active)
    }
    active.delete(item)
  }
  try {
    validate(value)
    const text = JSON.stringify(value)
    if (text === undefined) throw new TypeError("Output must have a value")
    return codeSpan(text.replaceAll("\n", " "))
  } catch (error) {
    raise(index, node, "VALUE_CONVERSION", error?.message ?? String(error), related)
  }
}

export async function runMarkdownLiterate(index, options = {}) {
  if (index?.format !== "matra-markdown-literate-1")
    throw new TypeError("Expected a Markdown literate index")
  if (options.trusted !== true)
    throw new TypeError("Markdown execution requires { trusted: true } and trusted input")
  if (
    !options[IN_PROCESS_LIMITS] &&
    (options.limits !== undefined ||
      options.signal !== undefined ||
      options.capabilities !== undefined)
  ) {
    const isolate =
      options.capabilities !== undefined ||
      options.limits?.rssMb !== undefined ||
      options.limits?.memoryMb !== undefined
        ? runInProcess
        : runInWorker
    return isolate(
      index,
      options,
      (code, message, progress, diagnostics) =>
        new MarkdownLiterateError(
          diagnostics ?? [
            {
              code,
              message,
              document: index.document,
              position: progress?.reference ?? index.tree.position,
              related: progress?.definition
                ? [{ document: index.document, position: progress.definition }]
                : [],
            },
          ],
        ),
    )
  }
  const execution = options[IN_PROCESS_LIMITS]
  let reference, lastDefinition, failure
  const capabilities = execution?.capabilities
  if (capabilities) {
    const check = scope => {
      const [definition] = scope.definitions.get("runtime") ?? []
      if (definition)
        raise(
          index,
          definition.node,
          "HOST_NAME_COLLISION",
          "runtime is reserved by the capability host",
        )
      for (const child of scope.children.values()) check(child)
    }
    check(index.root)
  }
  const capabilityFailure = () => {
    const record = capabilities?.failure
    if (record && !failure) {
      const item = diagnostic(
        index,
        reference?.node ?? index.tree,
        record.code,
        record.message,
        lastDefinition ? [lastDefinition] : [],
      )
      item.capability = record.capability
      failure = new MarkdownLiterateError([item])
    }
    return failure
  }
  const notePermission = error => {
    if (capabilities && error?.name === "EvalError")
      capabilities.deny("code.generate", error.message)
    if (capabilities && error?.code === "ERR_ACCESS_DENIED") {
      const capability =
        {
          FileSystemRead: "file.read",
          FileSystemWrite: "file.write",
          Network: "network",
          WorkerThreads: "worker",
          ChildProcess: "process",
        }[error.permission] ||
        error.permission ||
        "process"
      capabilities.deny(capability, error.message)
    }
  }
  let depth = 0
  const hooks = execution
    ? {
        enter() {
          if (depth >= execution.limits.maxCallDepth) {
            failure ??= new MarkdownLiterateError([
              diagnostic(
                index,
                reference?.node,
                "LIMIT_RECURSION",
                `Call depth exceeded ${execution.limits.maxCallDepth}`,
                lastDefinition ? [lastDefinition] : [],
              ),
            ])
            throw failure
          }
          depth++
        },
        leave() {
          depth--
        },
        checkpoint() {
          return depth
        },
        restore(value) {
          depth = value
        },
      }
    : undefined
  const progress = definition =>
    execution?.progress({
      reference: reference?.node.position,
      definition: definition?.node.position,
    })
  const session = await index.code.createSession(
    index.blocks.filter(block => block.kind === "code").map(block => block.plan),
    hooks,
    capabilities,
  )
  const cache = new Map(),
    active = new Set(),
    functions = new WeakMap()
  const stats = { blocks: 0, bindings: 0, calls: 0 }
  const instrument = (value, node) => {
    if (typeof value !== "function") return value
    if (!functions.has(value)) {
      const wrapped = (...args) => {
        stats.calls++
        progress({ node })
        try {
          return value(...args)
        } catch (error) {
          notePermission(error)
          if (error instanceof MarkdownLiterateError) throw error
          raise(
            index,
            reference?.node ?? node,
            error?.code ?? "EVALUATION",
            error?.message ?? String(error),
            [{ node }],
          )
        }
      }
      functions.set(value, wrapped)
      functions.set(wrapped, wrapped)
    }
    return functions.get(value)
  }
  const resolver = (scope, explicitOnly = false) => {
    const resolve = name => {
      if (capabilities && name === "runtime") return capabilities.runtime
      let found = candidates(scope, name, true)
      if (explicitOnly) found = found.filter(item => item.kind === "binding")
      return demand(unique(index, found, reference?.node, name))
    }
    const names = new Set()
    for (let current = scope; current; current = current.parent) {
      for (const [name, definitions] of current.definitions)
        if (!explicitOnly || definitions.some(item => item.kind === "binding")) names.add(name)
    }
    if (capabilities) names.add("runtime")
    resolve.names = [...names]
    return resolve
  }
  const once = (key, node, action) => {
    if (cache.has(key)) return cache.get(key)
    if (active.has(key))
      raise(index, reference?.node ?? node, "VALUE_CYCLE", "Cyclic value dependency", [{ node }])
    active.add(key)
    try {
      const value = action()
      cache.set(key, value)
      return value
    } catch (error) {
      notePermission(error)
      if (error instanceof MarkdownLiterateError) {
        error.diagnostics[0].related.push({ document: index.document, position: node.position })
        throw error
      }
      raise(
        index,
        reference?.node ?? node,
        error?.code ?? "EVALUATION",
        error?.message ?? String(error),
        [{ node }],
      )
    } finally {
      active.delete(key)
    }
  }
  const blockValue = block =>
    once(block, block.node, () => {
      stats.blocks++
      progress(block)
      return session.evaluate(block.plan, resolver(block.scope, true))
    })
  const mathResolve = scope => name =>
    demand(unique(index, candidates(scope, name, true), reference?.node, name))
  const demand = definition => {
    lastDefinition = definition
    progress(definition)
    return once(definition, definition.node, () => {
      if (definition.kind === "binding") {
        stats.bindings++
        if (definition.target) return demand(definition.target)
        if (definition.mathPlan)
          return index.math.evaluate(definition.mathPlan, undefined, mathResolve(definition.scope))
        return instrument(
          session.expression(definition.plan, resolver(definition.scope)),
          definition.node,
        )
      }
      const block = definition.block
      if (block.kind === "math") {
        once(block, block.node, () => {
          stats.blocks++
          return true
        })
        return instrument(
          index.math.evaluate(
            block.plan,
            definition.kind === "block" ? undefined : definition.name,
            mathResolve(block.scope),
          ),
          definition.node,
        )
      }
      const result = blockValue(block)
      return instrument(
        definition.kind === "block" ? result.value : result.exports[definition.name],
        definition.node,
      )
    })
  }
  const replacements = []
  try {
    for (const output of index.outputs) {
      reference = output
      lastDefinition = undefined
      progress()
      let text = ""
      if (output.kind !== "remove") {
        try {
          const value =
            output.kind === "expand"
              ? demand(output.target)
              : session.expression(output.plan, resolver(output.scope))
          if (capabilityFailure()) throw failure
          text = serialize(index, output.node, value, lastDefinition)
          if (output.inTable) text = text.replaceAll("|", "\\|")
        } catch (error) {
          notePermission(error)
          if (capabilityFailure()) throw failure
          if (error instanceof MarkdownLiterateError) throw error
          raise(
            index,
            output.node,
            "EVALUATION",
            error?.message ?? String(error),
            [...active].map(item => ({ node: item.node })),
          )
        }
      }
      replacements.push({ ...output.node.position, text })
    }
    let markdown = index.source
    for (const replacement of replacements.sort((a, b) => b.start.offset - a.start.offset))
      markdown =
        markdown.slice(0, replacement.start.offset) +
        replacement.text +
        markdown.slice(replacement.end.offset)
    return { markdown, stats }
  } finally {
    session.close()
  }
}

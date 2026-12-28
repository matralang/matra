import { createContext, Script } from "node:vm"
import { parse as parseJavaScript } from "acorn"
import { parse } from "../program.js"
import { evaluateWithBindings } from "../program-base.js"
import { createMarkdownCapabilityBroker } from "./markdown-capabilities.mjs"
import { analyzeMarkdownPython, createMarkdownPythonSession } from "./python-runtime.mjs"

function rejectUnsupported(node) {
  if (!node || typeof node !== "object") return
  if (
    /^(Import|Export)/.test(node.type) ||
    node.type === "AwaitExpression" ||
    node.async ||
    node.generator
  ) {
    throw new SyntaxError(
      "Imports, exports, async and generators are unsupported in Markdown fences",
    )
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(rejectUnsupported)
    else if (value && typeof value === "object") rejectUnsupported(value)
  }
}

function parseMatra(source) {
  try {
    return parse(source)
  } catch (error) {
    const offset = Number(/at offset (\d+)/.exec(error.message)?.[1] ?? 0)
    const before = source.slice(0, offset).split("\n")
    error.loc = { line: before.length, column: before.at(-1).length }
    error.pos = offset
    throw error
  }
}

function visitJavaScript(node, visitor) {
  if (!node || typeof node !== "object") return
  if (typeof node.type === "string") visitor(node)
  for (const value of Object.values(node)) {
    if (Array.isArray(value))
      value.forEach(child => {
        visitJavaScript(child, visitor)
      })
    else if (value && typeof value === "object") visitJavaScript(value, visitor)
  }
}

function scriptFor(source, names) {
  const syntax = parseJavaScript(source, { ecmaVersion: "latest", sourceType: "script" })
  const last = syntax.body.at(-1)
  const hasValue = last?.type === "ExpressionStatement"
  const prefix = hasValue ? source.slice(0, last.start) : source
  const value = hasValue ? source.slice(last.expression.start, last.expression.end) : "undefined"
  return new Script(
    `(function() {\n${prefix}\nreturn {exports: {${names.join(",")}}, value: (${value})}\n})()`,
  )
}

function guardedScript(plan, bindings) {
  const identifiers = new Set(bindings)
  const tokens = []
  const syntax = parseJavaScript(plan.source, {
    ecmaVersion: "latest",
    sourceType: "script",
    onToken: tokens,
  })
  visitJavaScript(syntax, node => {
    if (node.type === "Identifier") identifiers.add(node.name)
  })
  const fresh = initial => {
    let name = initial
    while (identifiers.has(name)) name += "_"
    identifiers.add(name)
    return name
  }
  const enter = fresh("__matra_enter"),
    leave = fresh("__matra_leave")
  const edits = []
  visitJavaScript(syntax, node => {
    if (
      !["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"].includes(node.type)
    )
      return
    if (node.body.type === "BlockStatement") {
      let start = node.body.start + 1
      for (const statement of node.body.body) {
        if (!statement.directive) break
        start = statement.end
      }
      edits.push({ offset: start, text: `\n${enter}();try{\n` })
      edits.push({ offset: node.body.end - 1, text: `\n}finally{${leave}()}\n` })
    } else {
      const arrow = tokens
        .filter(
          token =>
            token.type.label === "=>" && token.start >= node.start && token.end <= node.body.start,
        )
        .at(-1)
      edits.push({ offset: arrow.end, text: `{${enter}();try{return (\n` })
      edits.push({ offset: node.end, text: `\n)}finally{${leave}()}}` })
    }
  })
  let source = plan.source
  for (const edit of edits.sort((a, b) => b.offset - a.offset))
    source = source.slice(0, edit.offset) + edit.text + source.slice(edit.offset)
  return { script: scriptFor(source, plan.names), enter, leave }
}

export function createMarkdownCodeAdapter() {
  return {
    worker: { module: import.meta.url, factory: "createMarkdownCodeAdapter" },
    createHostBroker: createMarkdownCapabilityBroker,
    parseExpression(source) {
      const module = parseMatra(source)
      if (module.statements.length !== 1 || module.statements[0].kind !== "expression") {
        throw new SyntaxError("Expected a single Matra expression")
      }
      return module
    },
    async analyze(language, source) {
      if (language === "python")
        return { ...(await analyzeMarkdownPython(source)), source, language }
      if (language === "matra") {
        const module = parseMatra(source)
        const names = module.statements
          .filter(statement => statement.kind === "let" || statement.kind === "fn")
          .map(statement => statement.name)
        const hasValue = module.statements.at(-1)?.kind === "expression"
        return { names, hasValue, module, language }
      }
      const syntax = parseJavaScript(source, {
        ecmaVersion: "latest",
        sourceType: "script",
        locations: true,
      })
      rejectUnsupported(syntax)
      const names = []
      for (const node of syntax.body) {
        if (node.type === "FunctionDeclaration") names.push(node.id.name)
        if (node.type === "VariableDeclaration") {
          for (const declaration of node.declarations) {
            if (declaration.id.type !== "Identifier") {
              throw new SyntaxError("Top-level destructuring is unsupported")
            }
            names.push(declaration.id.name)
          }
        }
      }
      const last = syntax.body.at(-1)
      const hasValue = last?.type === "ExpressionStatement"
      return { names, hasValue, script: scriptFor(source, names), source, language }
    },
    async createSession(plans, hooks = undefined, capabilities = undefined) {
      const python = plans.some(plan => plan.language === "python")
        ? await createMarkdownPythonSession(hooks, capabilities)
        : undefined
      return {
        expression(module, resolve) {
          return evaluateWithBindings(module, resolve, hooks)
        },
        evaluate(plan, resolve) {
          if (plan.language === "python") return python.evaluate(plan, resolve)
          if (plan.language === "javascript") {
            const globals = Object.create(null)
            // VMのglobal lookupから明示束縛だけを遅延取得する。
            for (const name of resolve.names) {
              Object.defineProperty(globals, name, { get: () => resolve(name), configurable: true })
            }
            let script = plan.script
            if (hooks) {
              const guarded = guardedScript(plan, resolve.names)
              Object.defineProperty(globals, guarded.enter, { value: hooks.enter })
              Object.defineProperty(globals, guarded.leave, { value: hooks.leave })
              script = guarded.script
            }
            if (capabilities) {
              const deny = capability => {
                function denied() {
                  return capabilities.deny(capability, "Use the explicit runtime API")
                }
                return denied
              }
              const math = Object.create(null)
              Object.defineProperties(math, Object.getOwnPropertyDescriptors(Math))
              math.random = deny("random")
              function date() {
                return capabilities.deny("clock", "Use runtime.now()")
              }
              date.now = deny("clock")
              date.parse = Date.parse
              date.UTC = Date.UTC
              const performance = Object.create(null)
              Object.defineProperties(performance, {
                now: { value: deny("clock") },
                timeOrigin: { get: deny("clock") },
              })
              const defaults = {
                Date: date,
                Math: math,
                performance,
                crypto: Object.freeze({
                  getRandomValues: deny("random"),
                  randomUUID: deny("random"),
                }),
                fetch: deny("network"),
                WebSocket: deny("network"),
                XMLHttpRequest: deny("network"),
                require: deny("module.import"),
                eval: deny("code.generate"),
                Function: deny("code.generate"),
              }
              for (const [name, value] of Object.entries(defaults))
                if (!Object.hasOwn(globals, name)) Object.defineProperty(globals, name, { value })
              if (!Object.hasOwn(globals, "process"))
                Object.defineProperty(globals, "process", { get: deny("process") })
            }
            try {
              return script.runInContext(
                createContext(
                  globals,
                  capabilities ? { codeGeneration: { strings: false, wasm: false } } : undefined,
                ),
              )
            } catch (error) {
              if (capabilities && error.name === "EvalError")
                capabilities.deny("code.generate", error.message)
              throw error
            }
          }
          const statements = [...plan.module.statements]
          let value = { kind: "literal", value: null }
          if (plan.hasValue) value = statements.pop().expression
          const result = evaluateWithBindings(
            {
              kind: "module",
              statements: [
                ...statements,
                {
                  kind: "expression",
                  expression: {
                    kind: "object",
                    entries: [
                      { key: "value", value },
                      {
                        key: "exports",
                        value: {
                          kind: "object",
                          entries: plan.names.map(name => ({
                            key: name,
                            value: { kind: "reference", name },
                          })),
                        },
                      },
                    ],
                  },
                },
              ],
            },
            resolve,
            hooks,
          )
          if (!plan.hasValue) result.value = undefined
          return result
        },
        close() {
          python?.close()
        },
      }
    },
  }
}

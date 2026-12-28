import { createContext, Script } from "node:vm"
import { parse as parseJavaScript } from "acorn"
import { parse } from "../program.js"
import { evaluateWithBindings } from "../program-base.js"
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

export function createMarkdownCodeAdapter() {
  return {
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
      const prefix = hasValue ? source.slice(0, last.start) : source
      const value = hasValue
        ? source.slice(last.expression.start, last.expression.end)
        : "undefined"
      const script = new Script(
        `(function() {\n${prefix}\nreturn {exports: {${names.join(",")}}, value: (${value})}\n})()`,
      )
      return { names, hasValue, script, language }
    },
    async createSession(plans) {
      const python = plans.some(plan => plan.language === "python")
        ? await createMarkdownPythonSession()
        : undefined
      return {
        expression(module, resolve) {
          return evaluateWithBindings(module, resolve)
        },
        evaluate(plan, resolve) {
          if (plan.language === "python") return python.evaluate(plan, resolve)
          if (plan.language === "javascript") {
            const globals = Object.create(null)
            // VMのglobal lookupから明示束縛だけを遅延取得する。
            for (const name of resolve.names) {
              Object.defineProperty(globals, name, { get: () => resolve(name), configurable: true })
            }
            return plan.script.runInContext(createContext(globals))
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

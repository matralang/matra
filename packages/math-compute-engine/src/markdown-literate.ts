import { ComputeEngine } from "@cortex-js/compute-engine"
import type { MathJson } from "@matra/math"

interface Declaration {
  name: string
  parameters: string[]
  expression: MathJson
}
interface MathPlan {
  names: string[]
  declarations: Declaration[]
  expression?: MathJson
  functions: string[]
  dependencies: Map<string, Set<string>>
}
interface MathBlock {
  plan: MathPlan
  scope: unknown
  node: { position?: unknown }
  definition?: Definition
}
interface Definition {
  kind: string
  name: string
  block?: MathBlock
  node?: { position?: unknown }
  target?: Definition
}
const mathValue = Symbol("Matra Markdown math")
interface MathValue {
  [mathValue]: true
  expression: MathJson
}

/** 信頼済みMarkdown試作向けの、厳密なMathJSONとTeXの接続。 */
export function createMarkdownMathAdapter() {
  const namePattern = String.raw`(?:[A-Za-z]|\\operatorname\{[A-Za-z][A-Za-z0-9_]*\})`
  const nameOf = (source: string) => /\\operatorname\{([^}]+)\}/.exec(source)?.[1] ?? source
  const failure = (code: string, message: string, position?: unknown): never => {
    const error = new Error(message)
    Object.assign(error, { code, position })
    throw error
  }
  const isValue = (value: unknown): value is MathValue =>
    typeof value === "object" && value !== null && mathValue in value
  const unwrap = (value: unknown): MathJson => {
    if (isValue(value)) return value.expression
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string" || typeof value === "boolean" || value === null) return value
    return failure("MATH_ARGUMENT", "Expected a finite scalar or math value")
  }
  const exact = (expression: MathJson): MathValue => {
    const engine = new ComputeEngine()
    const result = engine.box(expression).evaluate()
    const json = result.toMathJson() as MathJson
    const invalid = (value: MathJson): boolean =>
      typeof value === "number"
        ? !Number.isFinite(value)
        : typeof value === "string"
          ? ["NaN", "ComplexInfinity", "PositiveInfinity", "NegativeInfinity"].includes(value)
          : Array.isArray(value) && value.some(invalid)
    if (result.errors.length || invalid(json))
      failure("MATH_DOMAIN", "Math evaluation produced an invalid or non-finite value")
    return { [mathValue]: true, expression: json }
  }
  const references = (expression: MathJson, parameters: string[], functions: string[]) => {
    const result = new Set<string>()
    const visit = (value: MathJson) => {
      if (typeof value === "string" && /^[A-Za-z]$/.test(value) && !parameters.includes(value))
        result.add(value)
      if (Array.isArray(value)) {
        if (functions.includes(value[0])) result.add(value[0])
        value.slice(1).forEach(visit)
      }
    }
    visit(expression)
    return result
  }
  return {
    worker: { module: import.meta.url, factory: "createMarkdownMathAdapter" },
    isValue,
    toTeX(value: unknown): string {
      if (!isValue(value)) throw new TypeError("Expected a math value")
      return new ComputeEngine().box(value.expression).latex
    },
    analyze(source: string): MathPlan {
      source = source.replace(/\\(?:left|right)\s*(?=[()])/g, "")
      if (
        /\\begin\{cases\}|\\(?:piecewise|cases)\b|\\operatorname\{(?:if|Piecewise)\}/.test(source)
      )
        failure("TEX_CONDITIONAL", "Conditional TeX definitions are unsupported")
      const aligned = /^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/.exec(source)
      const rows = aligned
        ? aligned[1]
            .split(/\\\\(?:\[[^\]]*\])?/)
            .map(row => row.replaceAll("&", "").trim())
            .filter(Boolean)
        : [source.trim()]
      const functions = [
        ...new Set(
          [...source.matchAll(new RegExp(`(${namePattern})\\s*\\(`, "g"))].map(match =>
            nameOf(match[1]),
          ),
        ),
      ]
      const engine = new ComputeEngine()
      for (const name of functions) engine.declare(name, "function")
      const declarations: Declaration[] = []
      let expression: MathJson | undefined
      const parse = (text: string): MathJson => {
        const parsed = engine.parse(text, { canonical: false })
        if (!parsed || parsed.errors.length) failure("TEX_PARSE", `Unsupported TeX: ${text}`)
        return parsed.toMathJson() as MathJson
      }
      for (const row of rows) {
        const fn = new RegExp(`^(${namePattern})\\s*\\(([^()]*)\\)\\s*=(?!=)\\s*([\\s\\S]+)$`).exec(
          row,
        )
        const scalar = /^([A-Za-z])\s*=(?!=)\s*([\s\S]+)$/.exec(row)
        if (fn) {
          const parameters = fn[2].split(",").map(value => value.trim())
          if (
            !parameters.every(value => /^[A-Za-z]$/.test(value)) ||
            new Set(parameters).size !== parameters.length
          )
            failure("TEX_DECLARATION", "Math parameters must be distinct single letters")
          declarations.push({ name: nameOf(fn[1]), parameters, expression: parse(fn[3]) })
        } else if (scalar)
          declarations.push({
            name: nameOf(scalar[1]),
            parameters: [],
            expression: parse(scalar[2]),
          })
        else {
          if (rows.length !== 1 || row.includes("="))
            failure("TEX_DECLARATION", "An aligned block must contain only supported definitions")
          expression = parse(row)
        }
      }
      return {
        names: declarations.map(item => item.name),
        declarations,
        expression,
        functions,
        dependencies: new Map(),
      }
    },
    validate(
      blocks: MathBlock[],
      lookup: (scope: unknown, name: string, node?: MathBlock["node"]) => Definition,
    ) {
      const edges = new Map<Definition, Definition[]>()
      for (const block of blocks) {
        const expressions = block.plan.declarations.length
          ? block.plan.declarations
          : [
              {
                name: "",
                parameters: [],
                expression: block.plan.expression ?? failure("NO_VALUE", "Empty math block"),
              },
            ]
        for (const declaration of expressions) {
          const dependencies = new Set<string>()
          const targets: Definition[] = []
          for (const name of references(
            declaration.expression,
            declaration.parameters,
            block.plan.functions,
          )) {
            let target: Definition | undefined
            try {
              target = lookup(block.scope, name, block.node)
            } catch (error) {
              if ((error as { code?: string }).code !== "UNRESOLVED_REFERENCE") throw error
              if (block.plan.functions.includes(name))
                failure(
                  "TEX_UNRESOLVED_FUNCTION",
                  `Unknown math function: ${name}`,
                  block.node.position,
                )
            }
            if (target) {
              dependencies.add(name)
              targets.push(target)
            }
          }
          block.plan.dependencies.set(declaration.name, dependencies)
          if (block.definition) edges.set(block.definition, targets)
          else if (declaration.name)
            edges.set(lookup(block.scope, declaration.name, block.node), targets)
        }
      }
      const active = new Set<Definition>(),
        done = new Set<Definition>()
      const visit = (definition: Definition) => {
        if (active.has(definition))
          failure(
            "TEX_CYCLE",
            `Cyclic math definition: ${definition.name}`,
            definition.node?.position,
          )
        if (done.has(definition)) return
        active.add(definition)
        if (definition.target) visit(definition.target)
        for (const target of edges.get(definition) ?? []) visit(target)
        active.delete(definition)
        done.add(definition)
      }
      for (const definition of edges.keys()) visit(definition)
    },
    evaluate(
      plan: MathPlan,
      name: string | undefined,
      resolve: (name: string) => unknown,
    ): unknown {
      const declaration =
        name === undefined ? undefined : plan.declarations.find(item => item.name === name)
      const expression =
        declaration?.expression ??
        plan.expression ??
        failure("NO_VALUE", "A definitions-only math block has no value")
      const apply = (...args: unknown[]) => {
        const parameters = declaration?.parameters ?? []
        if (args.length !== parameters.length)
          failure("MATH_ARGUMENT", `Expected ${parameters.length} math arguments`)
        const dependencies = plan.dependencies.get(name ?? "") ?? new Set<string>()
        const substitute = (value: MathJson): MathJson => {
          if (typeof value === "string") {
            const parameter = parameters.indexOf(value)
            if (parameter >= 0) return unwrap(args[parameter])
            return dependencies.has(value) ? unwrap(resolve(value)) : value
          }
          if (!Array.isArray(value)) return value
          const [head, ...operands] = value
          const children = operands.map(substitute)
          if (dependencies.has(head)) {
            const fn = resolve(head)
            if (typeof fn !== "function") return failure("MATH_ARGUMENT", `${head} is not callable`)
            return unwrap(fn(...children.map(exact)))
          }
          return [head, ...children]
        }
        return exact(substitute(expression))
      }
      return declaration?.parameters.length ? apply : apply()
    },
  }
}

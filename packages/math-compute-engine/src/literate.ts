import {
  ComputeEngine,
  evaluate as computeEvaluate,
  N as computeNumericEvaluate,
  simplify as computeSimplify,
} from "@cortex-js/compute-engine"
import type { StaticValue } from "@matra/core"
import {
  buildLiterate,
  type LiterateBuildOptions,
  type LiterateBundle,
  LiterateError,
  type LiterateRunOptions,
  runLiterate,
} from "@matra/core/experimental/literate"
import type { MathJson } from "@matra/math"

export type MathLiterateBuildOptions = Pick<LiterateBuildOptions, "document" | "moduleRoot">

export type MathLiterateRunOptions = Omit<LiterateRunOptions, "hostFunctions">

interface MathFragment {
  source: string
  line: number
}

interface MathDeclaration {
  name: string
  parameters: string[]
  expression: MathJson
  line: number
}

export async function buildMathLiterate(
  markdown: string,
  options: MathLiterateBuildOptions = {},
): Promise<LiterateBundle> {
  const document = options.document ?? "<markdown>"
  const generatedValues = declarations(markdown, document).map(declaration => ({
    path: `${declaration.name}.js.part`,
    source: valueSource(declaration.expression, declaration.parameters),
    line: declaration.line,
  }))
  return buildLiterate(markdown, { ...options, generatedValues })
}

export async function runMathLiterate(
  bundle: LiterateBundle,
  options: MathLiterateRunOptions = {},
): Promise<Awaited<ReturnType<typeof runLiterate>>> {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("Expected literate run options")
  }
  if (Object.hasOwn(options, "hostFunctions")) {
    throw new TypeError("Math host functions are managed by runMathLiterate")
  }
  return runLiterate(bundle, {
    ...options,
    hostFunctions: mathHostFunctions(bundle.entry),
  })
}

function mathHostFunctions(
  block: LiterateBundle["entry"],
): Record<string, (...args: StaticValue[]) => StaticValue> {
  return {
    Evaluate: (...args) => applyMathOperation("Evaluate", args, computeEvaluate, block),
    Simplify: (...args) => applyMathOperation("Simplify", args, computeSimplify, block),
    NumericEvaluate: (...args) =>
      applyMathOperation("NumericEvaluate", args, computeNumericEvaluate, block),
  }
}

function applyMathOperation(
  name: string,
  args: StaticValue[],
  operation: (expression: MathJson) => { toMathJson(): unknown },
  block: LiterateBundle["entry"],
): MathJson {
  if (args.length !== 1) {
    failMath(
      block.document,
      block.line,
      "MATH_ARGUMENT",
      `${name} expects exactly one MathJSON value`,
    )
  }
  const [expression] = args
  if (!isMathJson(expression)) {
    failMath(block.document, block.line, "MATH_ARGUMENT", `${name} expects a MathJSON value`)
  }
  try {
    const result: unknown = operation(expression).toMathJson()
    if (!isMathJson(result)) {
      failMath(block.document, block.line, "MATH_EVALUATION", `${name} returned invalid MathJSON`)
    }
    if (containsNonFiniteValue(result)) {
      failMath(
        block.document,
        block.line,
        "MATH_DOMAIN",
        `${name} produced a non-finite or indeterminate result`,
      )
    }
    return result
  } catch (error) {
    if (error instanceof LiterateError) throw error
    failMath(
      block.document,
      block.line,
      "MATH_EVALUATION",
      error instanceof Error ? error.message : String(error),
      error,
    )
  }
}

function declarations(markdown: string, document: string): MathDeclaration[] {
  const engine = new ComputeEngine()
  const declarations = new Map<string, MathDeclaration>()
  for (const fragment of mathFragments(markdown)) {
    const declaration = parseDeclaration(fragment, engine, document)
    const parsed = parseTeX(
      engine,
      declaration?.expressionSource ?? fragment.source,
      document,
      fragment.line,
    )
    if (!declaration) continue

    const undeclared = parsed.symbols.filter(symbol => !declaration.parameters.includes(symbol))
    if (undeclared.length) {
      failMath(
        document,
        fragment.line,
        "TEX_UNDECLARED_SYMBOL",
        `Undeclared symbol${undeclared.length === 1 ? "" : "s"}: ${undeclared.join(", ")}`,
      )
    }

    const previous = declarations.get(declaration.name)
    if (previous) {
      failMath(
        document,
        fragment.line,
        "TEX_DUPLICATE_DECLARATION",
        `Math name '${declaration.name}' was already declared on line ${previous.line}`,
      )
    }
    declarations.set(declaration.name, {
      name: declaration.name,
      parameters: declaration.parameters,
      expression: parsed.expression,
      line: fragment.line,
    })
  }
  return [...declarations.values()]
}

function parseDeclaration(
  fragment: MathFragment,
  engine: ComputeEngine,
  document: string,
): (Pick<MathDeclaration, "name" | "parameters"> & { expressionSource: string }) | undefined {
  const functionMatch = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*\(([^()]*)\)\s*=(?!=)\s*([\s\S]+?)\s*$/.exec(
    fragment.source,
  )
  if (functionMatch) {
    const rawParameters = functionMatch[2].split(",").map(parameter => parameter.trim())
    if (
      rawParameters.length === 0 ||
      rawParameters.some(parameter => !/^[A-Za-z][A-Za-z0-9_]*$/.test(parameter)) ||
      new Set(rawParameters).size !== rawParameters.length
    ) {
      failMath(
        document,
        fragment.line,
        "TEX_DECLARATION",
        "Function declarations require distinct ASCII identifier parameters",
      )
    }
    const parameters = rawParameters.map(parameter =>
      parseParameter(engine, parameter, document, fragment.line),
    )
    if (new Set(parameters).size !== parameters.length) {
      failMath(
        document,
        fragment.line,
        "TEX_DECLARATION",
        "Function parameters must resolve to distinct MathJSON symbols",
      )
    }
    return {
      name: functionMatch[1],
      parameters,
      expressionSource: functionMatch[3],
    }
  }

  const valueMatch = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*=(?!=)\s*([\s\S]+?)\s*$/.exec(fragment.source)
  if (!valueMatch) return undefined
  return { name: valueMatch[1], parameters: [], expressionSource: valueMatch[2] }
}

function parseParameter(
  engine: ComputeEngine,
  source: string,
  document: string,
  line: number,
): string {
  const parsed = parseTeX(engine, source, document, line)
  if (
    typeof parsed.expression !== "string" ||
    parsed.symbols.length !== 1 ||
    parsed.symbols[0] !== parsed.expression
  ) {
    failMath(
      document,
      line,
      "TEX_DECLARATION",
      `Function parameter '${source}' must be a single TeX symbol`,
    )
  }
  return parsed.expression
}

function parseTeX(
  engine: ComputeEngine,
  source: string,
  document: string,
  line: number,
): { expression: MathJson; symbols: string[] } {
  try {
    const parsed = engine.parse(source)
    if (!parsed) failMath(document, line, "TEX_PARSE", "TeX expression is empty or invalid")
    if (parsed.errors.length) {
      failMath(document, line, "TEX_PARSE", `Unsupported TeX: ${parsed.errors.join("; ")}`)
    }
    const expression: unknown = parsed.toMathJson()
    if (!isMathJson(expression)) {
      failMath(document, line, "TEX_PARSE", "TeX did not produce a supported MathJSON value")
    }
    if (containsNonFiniteValue(expression)) {
      failMath(document, line, "TEX_DOMAIN", "TeX expression produced a non-finite math value")
    }
    return { expression, symbols: parsed.symbols }
  } catch (error) {
    if (error instanceof LiterateError) throw error
    failMath(
      document,
      line,
      "TEX_PARSE",
      error instanceof Error ? error.message : String(error),
      error,
    )
  }
}

function isMathJson(value: unknown): value is MathJson {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return true
  }
  return Array.isArray(value) && typeof value[0] === "string" && value.slice(1).every(isMathJson)
}

function containsNonFiniteValue(value: MathJson): boolean {
  if (typeof value === "string") {
    return ["ComplexInfinity", "NaN", "NegativeInfinity"].includes(value)
  }
  return Array.isArray(value) && value.some(containsNonFiniteValue)
}

function valueSource(expression: MathJson, parameters: string[]): string {
  if (parameters.length === 0) return JSON.stringify(expression)
  return `((expression, parameters) => (...args) => {
    if (args.length !== parameters.length) {
      throw new RangeError(\`Expected \${parameters.length} math argument(s), received \${args.length}\`)
    }
    const isMathJson = value =>
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value)) ||
      (Array.isArray(value) &&
        typeof value[0] === "string" &&
        value.slice(1).every(isMathJson))
    if (!args.every(isMathJson)) {
      throw new TypeError("Math function arguments must be MathJSON values")
    }
    const substitute = value => {
      if (typeof value === "string") {
        const index = parameters.indexOf(value)
        return index < 0 ? value : args[index]
      }
      if (!Array.isArray(value)) return value
      if (value[0] === "String" || value[0] === "LatexString") return value
      return [value[0], ...value.slice(1).map(substitute)]
    }
    return substitute(expression)
  })(${JSON.stringify(expression)}, ${JSON.stringify(parameters)})`
}

function mathFragments(markdown: string): MathFragment[] {
  const fragments: MathFragment[] = []
  let index = 0
  const frontMatter = /^(?:\uFEFF)?---[ \t]*\r?\n/.exec(markdown)
  if (frontMatter) {
    const rest = markdown.slice(frontMatter[0].length)
    const closing = /(?:^|\r?\n)---[ \t]*(?:\r?\n|$)/.exec(rest)
    if (!closing) return fragments
    index = frontMatter[0].length + closing.index + closing[0].length
  }
  while (index < markdown.length) {
    if (index === 0 || markdown[index - 1] === "\n") {
      const lineEnd = markdown.indexOf("\n", index)
      const end = lineEnd < 0 ? markdown.length : lineEnd
      const line = markdown.slice(index, end)
      const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)
      if (fence) {
        const closing = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}[ \\t]*$`)
        let nextLine = lineEnd < 0 ? markdown.length : lineEnd + 1
        while (nextLine < markdown.length) {
          const nextEnd = markdown.indexOf("\n", nextLine)
          const nextStop = nextEnd < 0 ? markdown.length : nextEnd
          if (closing.test(markdown.slice(nextLine, nextStop))) {
            index = nextEnd < 0 ? markdown.length : nextEnd + 1
            break
          }
          nextLine = nextEnd < 0 ? markdown.length : nextEnd + 1
        }
        if (nextLine >= markdown.length) index = markdown.length
        continue
      }
      if (/^(?: {4,}|\t)/.test(line)) {
        index = lineEnd < 0 ? markdown.length : lineEnd + 1
        continue
      }
    }

    if (markdown[index] === "`" && !isEscaped(markdown, index)) {
      const length = runLength(markdown, index, "`")
      const closing = findRun(markdown, index + length, "`", length)
      index = closing < 0 ? markdown.length : closing + length
      continue
    }

    if (markdown[index] !== "$" || isEscaped(markdown, index)) {
      index++
      continue
    }

    const length = runLength(markdown, index, "$")
    if (length !== 1 && length !== 2) {
      index += length
      continue
    }
    const closing = findMathClose(markdown, index + length, length)
    if (closing < 0) {
      index += length
      continue
    }
    const source = markdown.slice(index + length, closing)
    if (length === 1 && (source.includes("\n") || !source.trim())) {
      index = closing + length
      continue
    }
    fragments.push({
      source,
      line: markdown.slice(0, index).split("\n").length,
    })
    index = closing + length
  }
  return fragments
}

function findMathClose(markdown: string, start: number, length: number): number {
  for (let index = start; index < markdown.length; index++) {
    if (
      markdown[index] === "$" &&
      !isEscaped(markdown, index) &&
      runLength(markdown, index, "$") === length
    ) {
      if (length === 1 && index > 0 && markdown[index - 1] === "$") continue
      return index
    }
  }
  return -1
}

function findRun(markdown: string, start: number, character: string, length: number): number {
  for (let index = start; index < markdown.length; index++) {
    if (markdown[index] === character && runLength(markdown, index, character) === length) {
      return index
    }
  }
  return -1
}

function runLength(source: string, start: number, character: string): number {
  let end = start
  while (source[end] === character) end++
  return end - start
}

function isEscaped(source: string, index: number): boolean {
  let backslashes = 0
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor--) {
    backslashes++
  }
  return backslashes % 2 === 1
}

function failMath(
  document: string,
  line: number,
  code: string,
  message: string,
  cause?: unknown,
): never {
  throw new LiterateError(code, { document, path: "<markdown-math>", line }, message, cause)
}

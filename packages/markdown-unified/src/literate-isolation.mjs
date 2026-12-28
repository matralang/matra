import { Worker } from "node:worker_threads"

// Worker内だけで使う実行状態。公開APIのlimitsとは分けて再起動を防ぐ。
export const IN_PROCESS_LIMITS = Symbol("Markdown Worker execution")

export function readExecutionLimits(value = {}) {
  const defaults = { timeoutMs: 30000, heapMb: 128, maxCallDepth: 128 }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("limits must be an object")
  }
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(defaults, key) && key !== "rssMb" && key !== "memoryMb")
      throw new TypeError(`Unknown execution limit: ${key}`)
  }
  const limits = { ...defaults, ...value }
  for (const [key, limit] of Object.entries(limits)) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 2147483647) {
      throw new TypeError(`${key} must be a positive 32-bit integer`)
    }
  }
  return limits
}

function descriptor(adapter) {
  const worker = adapter?.worker
  if (!worker || typeof worker.module !== "string" || typeof worker.factory !== "string") {
    return undefined
  }
  try {
    if (new URL(worker.module).protocol !== "file:") return undefined
  } catch {
    return undefined
  }
  return { module: worker.module, factory: worker.factory }
}

export async function runInWorker(index, options, makeError) {
  const limits = readExecutionLimits(options.limits)
  const signal = options.signal
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TypeError("signal must be an AbortSignal")
  if (signal?.aborted) throw makeError("CANCELLED", "Execution was cancelled")
  const code = descriptor(index.code)
  const math = index.math ? descriptor(index.math) : undefined
  if (!code || (index.math && !math)) {
    throw makeError("UNSUPPORTED_ADAPTER", "Bounded execution requires adapter Worker descriptors")
  }
  if (
    process.execArgv.some(value =>
      /^--max[-_]old[-_]space[-_]size(?:[-_]percentage)?(?:[=\s]|$)/.test(value),
    ) ||
    /(?:^|[\s"'])--max[-_]old[-_]space[-_]size(?:[-_]percentage)?(?:[=\s]|$)/.test(
      process.env.NODE_OPTIONS ?? "",
    )
  ) {
    throw makeError(
      "LIMIT_CONFIGURATION",
      "The parent V8 heap flag overrides Worker resource limits",
    )
  }
  const started = performance.now()
  const worker = new Worker(new URL("./literate-worker.mjs", import.meta.url), {
    workerData: {
      source: index.source,
      id: index.id,
      document: index.document,
      code,
      math,
      limits,
    },
    resourceLimits: { maxOldGenerationSizeMb: limits.heapMb },
    execArgv: [],
    env: { ...process.env, NODE_OPTIONS: "" },
    // 文書からのconsole出力で親のstdioを埋めない。
    stdout: true,
    stderr: true,
  })
  worker.stdout.resume()
  worker.stderr.resume()
  let timer, abort, progress
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(makeError("LIMIT_TIME", `Execution exceeded ${limits.timeoutMs} ms`, progress)),
        Math.max(0, limits.timeoutMs - (performance.now() - started)),
      )
      abort = () => reject(makeError("CANCELLED", "Execution was cancelled", progress))
      signal?.addEventListener("abort", abort, { once: true })
      if (signal?.aborted) abort()
      worker.on("message", message => {
        if (message.type === "progress") progress = message.progress
        else if (message.type === "result") resolve(message.result)
        else if (message.type === "error")
          reject(makeError(message.code, message.message, progress, message.diagnostics))
      })
      worker.once("error", error =>
        reject(
          makeError(
            error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "LIMIT_HEAP" : "WORKER_FAILURE",
            error.message,
            progress,
          ),
        ),
      )
      worker.once("exit", code =>
        reject(
          makeError(
            "WORKER_FAILURE",
            `Execution Worker exited without a result (${code})`,
            progress,
          ),
        ),
      )
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener("abort", abort)
    await worker.terminate()
  }
}

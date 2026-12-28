import { parentPort, workerData } from "node:worker_threads"
import { buildMarkdownLiterate, runMarkdownLiterate } from "./literate.mjs"
import { createCapabilityClient } from "./literate-capability-client.mjs"
import { IN_PROCESS_LIMITS } from "./literate-isolation.mjs"

async function adapter(descriptor) {
  const module = await import(descriptor.module)
  if (typeof module[descriptor.factory] !== "function")
    throw new TypeError("Invalid adapter factory")
  return module[descriptor.factory]()
}

try {
  if (
    workerData.capabilities &&
    (!process.permission ||
      process.permission.has("net") ||
      process.permission.has("fs.write") ||
      process.permission.has("worker"))
  ) {
    throw Object.assign(new Error("Document Worker permissions are not enforced"), {
      code: "UNSUPPORTED_CAPABILITIES",
    })
  }
  const capabilities = workerData.capabilities ? createCapabilityClient(parentPort) : undefined
  const index = await buildMarkdownLiterate(workerData.source, {
    id: workerData.id,
    document: workerData.document,
    code: await adapter(workerData.code),
    math: workerData.math ? await adapter(workerData.math) : undefined,
  })
  let lastReference
  let seenDefinitions = new Set()
  const progress = value => {
    const reference = value.reference?.start.offset
    if (reference !== lastReference) {
      lastReference = reference
      seenDefinitions = new Set()
    }
    const definition = value.definition?.start.offset
    if (seenDefinitions.has(definition)) return
    seenDefinitions.add(definition)
    parentPort.postMessage({ type: "progress", progress: value })
  }
  const result = await runMarkdownLiterate(index, {
    trusted: true,
    [IN_PROCESS_LIMITS]: {
      limits: workerData.limits,
      progress,
      capabilities,
    },
  })
  parentPort.postMessage({ type: "result", result })
} catch (error) {
  parentPort.postMessage({
    type: "error",
    code: error?.code ?? "EVALUATION",
    message: error?.message ?? String(error),
    diagnostics: error?.diagnostics,
  })
}

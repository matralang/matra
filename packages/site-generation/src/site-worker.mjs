import { parentPort, workerData } from "node:worker_threads"
import { buildSiteInProcess } from "./site.mjs"

try {
  const result = await buildSiteInProcess(
    workerData.root,
    workerData.observe
      ? (path, directory) => {
          const status = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
          parentPort.postMessage({ type: "input", path, directory, status: status.buffer })
          Atomics.wait(status, 0, 0)
          if (Atomics.load(status, 0) !== 1) throw new Error("Site input monitoring failed")
        }
      : undefined,
  )
  parentPort.postMessage({ type: "result", result })
} catch (error) {
  parentPort.postMessage({
    type: "error",
    message: error?.message ?? String(error),
    code: error?.code,
    document: error?.document,
  })
}

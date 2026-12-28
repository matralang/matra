import { Worker } from "node:worker_threads"
import { answerCapability } from "./literate-capability-client.mjs"

let worker,
  monitor,
  finished = false,
  nextId = 0
const stdioTransport = process.argv[2] === "--matra-ipc-stdio-v1"
const pending = new Map()
const send = message => {
  if (stdioTransport) process.stdout.write(`${JSON.stringify(message)}\n`)
  else if (process.connected) process.send(message)
}
const receive = message => {
  if (message.type === "stop") {
    process.exit(1)
    return
  }
  if (message.type === "capabilityResult") {
    const buffer = pending.get(message.id)
    if (buffer) {
      pending.delete(message.id)
      answerCapability(buffer, message.record)
    }
    return
  }
  if (message.type !== "start" || worker) return
  const data = message.data
  const end = result => {
    if (finished) return
    finished = true
    clearInterval(monitor)
    send(result)
  }
  const memory = () => {
    if (data.limits.rssMb === undefined) return true
    const rss = process.memoryUsage.rss()
    if (rss > data.limits.rssMb * 1024 * 1024) {
      end({
        type: "error",
        code: "LIMIT_MEMORY",
        message: `Process RSS exceeded ${data.limits.rssMb} MiB`,
      })
      void worker?.terminate()
      return false
    }
    return true
  }
  worker = new Worker(new URL("./literate-worker.mjs", import.meta.url), {
    workerData: { ...data, capabilities: true },
    resourceLimits: { maxOldGenerationSizeMb: data.limits.heapMb },
    execArgv: process.execArgv.filter(value => value !== "--allow-worker"),
    stdout: true,
    stderr: true,
  })
  worker.stdout.resume()
  worker.stderr.resume()
  monitor = setInterval(memory, 20)
  worker.on("message", value => {
    if (finished) return
    if (value.type === "capability") {
      const id = nextId++
      pending.set(id, value.buffer)
      send({ type: "capability", id, method: value.method, args: value.args })
    } else if (value.type === "result" || value.type === "error") {
      if (memory()) end(value)
    } else send(value)
  })
  worker.once("error", error =>
    end({
      type: "error",
      code: error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "LIMIT_HEAP" : "WORKER_FAILURE",
      message: error.message,
    }),
  )
  worker.once("exit", code =>
    end({
      type: "error",
      code: "WORKER_FAILURE",
      message: `Document Worker exited without a result (${code})`,
    }),
  )
  memory()
}
if (stdioTransport) {
  let input = ""
  process.stdin.setEncoding("utf8")
  process.stdin.on("data", chunk => {
    input += chunk
    let newline = input.indexOf("\n")
    while (newline !== -1) {
      const line = input.slice(0, newline)
      input = input.slice(newline + 1)
      if (line) receive(JSON.parse(line))
      newline = input.indexOf("\n")
    }
  })
  process.stdin.on("end", () => process.exit(1))
  send({ type: "ready" })
} else {
  process.on("disconnect", () => process.exit(1))
  process.on("message", receive)
}

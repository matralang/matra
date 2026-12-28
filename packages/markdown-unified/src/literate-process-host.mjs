import { spawn } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { createMemoryCgroup } from "./literate-cgroup.mjs"
import { readExecutionLimits } from "./literate-isolation.mjs"

function runtimeReads(descriptors) {
  const allowed = new Set(),
    visited = new Set()
  const addDependencyReadRoot = path => {
    const pnpmRoot = `${sep}node_modules${sep}.pnpm${sep}`
    const pnpmIndex = path.indexOf(pnpmRoot)
    if (pnpmIndex !== -1) {
      allowed.add(path.slice(0, pnpmIndex + `${sep}node_modules`.length))
      return
    }
    const nodeModules = `${sep}node_modules${sep}`
    const nodeModulesIndex = path.indexOf(nodeModules)
    if (nodeModulesIndex !== -1)
      allowed.add(path.slice(0, nodeModulesIndex + `${sep}node_modules`.length))
  }
  const visit = entry => {
    addDependencyReadRoot(entry)
    let root = realpathSync(entry)
    if (!existsSync(join(root, "package.json"))) root = dirname(root)
    while (!existsSync(join(root, "package.json"))) {
      const parent = dirname(root)
      if (parent === root) throw new Error("Runtime module has no package manifest")
      root = parent
    }
    root = realpathSync(root)
    if (visited.has(root)) return
    visited.add(root)
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
    if (!root.includes(`${sep}node_modules${sep}`)) {
      allowed.add(join(root, "package.json"))
      if (!Array.isArray(manifest.files))
        throw new Error("Runtime packages must declare distributed files")
      for (const path of manifest.files) {
        if (isAbsolute(path) || path.split(/[\\/]/).includes("..") || /[*?{}]/.test(path))
          throw new Error("Unsupported runtime package file pattern")
        allowed.add(join(root, path))
      }
    }
    const require = createRequire(join(root, "package.json"))
    for (const name of Object.keys({
      ...manifest.dependencies,
      ...manifest.optionalDependencies,
    })) {
      const directory = require.resolve
        .paths(name)
        ?.map(path => join(path, name))
        .find(path => existsSync(join(path, "package.json")))
      if (!directory) {
        if (Object.hasOwn(manifest.optionalDependencies ?? {}, name)) continue
        throw new Error(`Runtime dependency is missing: ${name}`)
      }
      visit(directory)
    }
  }
  visit(fileURLToPath(import.meta.url))
  for (const descriptor of descriptors.filter(Boolean)) visit(fileURLToPath(descriptor.module))
  if ([...allowed].some(path => /[*,?{}]/.test(path)))
    throw new Error("Runtime paths with permission metacharacters are unsupported")
  return [...allowed]
}

function descriptor(adapter) {
  const value = adapter?.worker
  if (!value || typeof value.module !== "string" || typeof value.factory !== "string")
    return undefined
  try {
    if (new URL(value.module).protocol !== "file:") return undefined
  } catch {
    return undefined
  }
  return { module: value.module, factory: value.factory }
}

export async function runInProcess(index, options, makeError) {
  const limits = readExecutionLimits(options.limits)
  if (limits.memoryMb !== undefined && process.platform !== "linux" && process.platform !== "win32")
    throw makeError(
      "UNSUPPORTED_MEMORY_LIMIT",
      "Hard memory limits are supported only on Linux with cgroup v2 or Windows with Job Objects",
    )
  if (
    limits.memoryMb !== undefined &&
    process.platform === "linux" &&
    !process.env.MATRA_CGROUP_ROOT
  )
    throw makeError(
      "UNSUPPORTED_MEMORY_LIMIT",
      "Set MATRA_CGROUP_ROOT to a writable delegated cgroup v2 directory",
    )
  if (
    !process.allowedNodeEnvironmentFlags.has("--allow-net") ||
    typeof index.code.createHostBroker !== "function"
  )
    throw makeError(
      "UNSUPPORTED_CAPABILITIES",
      "This profile requires Node network permissions and a capability-aware code adapter",
    )
  const code = descriptor(index.code),
    math = index.math ? descriptor(index.math) : undefined
  if (!code || (index.math && !math))
    throw makeError("UNSUPPORTED_CAPABILITIES", "This profile requires adapter Worker descriptors")
  const signal = options.signal
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TypeError("signal must be an AbortSignal")
  if (signal?.aborted) throw makeError("CANCELLED", "Execution was cancelled")
  const cancellation = new AbortController()
  const broker = await index.code.createHostBroker(
    options.capabilities === undefined ? {} : options.capabilities,
    cancellation.signal,
  )
  let paths
  try {
    paths = runtimeReads([code, math])
  } catch (error) {
    throw makeError("UNSUPPORTED_CAPABILITIES", error.message)
  }
  let memoryCgroup
  if (limits.memoryMb !== undefined) {
    if (process.platform === "linux") {
      try {
        memoryCgroup = createMemoryCgroup(limits.memoryMb)
      } catch (error) {
        if (error.code === "UNSUPPORTED_MEMORY_LIMIT") throw makeError(error.code, error.message)
        throw error
      }
    }
  }
  const windowsMemoryLimit = limits.memoryMb !== undefined && process.platform === "win32"
  const processLimits = {
    ...limits,
    rssMb: limits.rssMb ?? (limits.memoryMb === undefined ? 512 : undefined),
  }
  // OSが必要とする環境だけを渡し、認証情報やNode起動設定を引き継がない。
  const env = {
    NODE_OPTIONS: "",
    ...(process.platform === "win32"
      ? {
          SystemRoot: process.env.SystemRoot ?? "C:\\Windows",
          WINDIR: process.env.WINDIR ?? process.env.SystemRoot ?? "C:\\Windows",
          PATH: process.env.PATH,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
        }
      : {}),
  }
  const started = performance.now()
  const nodeArgs = [
    "--permission",
    "--allow-worker",
    ...paths.map(path => `--allow-fs-read=${path}`),
    fileURLToPath(new URL("./literate-process.mjs", import.meta.url)),
    ...(windowsMemoryLimit ? ["--matra-ipc-stdio-v1"] : []),
  ]
  let child
  try {
    child = spawn(
      windowsMemoryLimit
        ? join(
            process.env.SystemRoot ?? "C:\\Windows",
            "System32",
            "WindowsPowerShell",
            "v1.0",
            "powershell.exe",
          )
        : memoryCgroup
          ? "/bin/sh"
          : process.execPath,
      windowsMemoryLimit
        ? [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            fileURLToPath(new URL("./literate-windows-job.ps1", import.meta.url)),
            "-MemoryBytes",
            String(limits.memoryMb * 1024 * 1024),
            "-Executable",
            process.execPath,
            "-ArgumentsBase64",
            Buffer.from(nodeArgs.join("\0"), "utf8").toString("base64"),
          ]
        : memoryCgroup
          ? [
              "-c",
              'printf "%s\\n" "$$" > "$1" || { printf "%s\\n" "MATRA_CGROUP_JOIN_FAILED" >&2; exit 125; }; shift; exec "$@"',
              "matra-cgroup-launcher",
              memoryCgroup.procsPath,
              process.execPath,
              ...nodeArgs,
            ]
          : nodeArgs,
      {
        cwd: tmpdir(),
        env,
        stdio: windowsMemoryLimit ? ["pipe", "pipe", "pipe"] : ["ignore", "pipe", "pipe", "ipc"],
      },
    )
  } catch (error) {
    try {
      memoryCgroup?.dispose()
    } catch (cleanupError) {
      throw makeError(
        "PROCESS_FAILURE",
        `Could not start execution process: ${error.message}; cgroup cleanup failed: ${cleanupError.message}`,
      )
    }
    throw makeError("PROCESS_FAILURE", error.message)
  }
  if (!windowsMemoryLimit) child.stdout.resume()
  let stderr = ""
  child.stderr.on("data", chunk => {
    stderr = (stderr + chunk.toString()).slice(-16384)
  })
  const closed = new Promise(resolve => child.once("close", resolve))
  let timer,
    abort,
    progress,
    phase = windowsMemoryLimit ? "waiting-for-ready" : undefined,
    settled = false
  const send = message => {
    if (settled) return
    if (windowsMemoryLimit) {
      if (message.type === "start") phase = "start-sent"
      else if (message.type === "capabilityResult") phase = "capability-result-sent"
      else if (message.type === "stop") phase = "stop-sent"
      if (!child.stdin.destroyed && child.stdin.writable)
        child.stdin.write(`${JSON.stringify(message)}\n`)
    } else if (child.connected) child.send(message, () => {})
  }
  const startMessage = {
    type: "start",
    data: {
      source: index.source,
      id: index.id,
      document: index.document,
      code,
      math,
      limits: processLimits,
    },
  }
  try {
    return await new Promise((resolve, reject) => {
      const finish = (error, result) => {
        if (settled) return
        settled = true
        if (error) reject(error)
        else resolve(result)
      }
      timer = setTimeout(
        () =>
          finish(
            makeError(
              "LIMIT_TIME",
              `Execution exceeded ${limits.timeoutMs} ms${phase ? ` (${phase})` : ""}`,
              progress,
            ),
          ),
        Math.max(0, limits.timeoutMs - (performance.now() - started)),
      )
      abort = () => finish(makeError("CANCELLED", "Execution was cancelled", progress))
      signal?.addEventListener("abort", abort, { once: true })
      if (signal?.aborted) abort()
      child.once("error", error =>
        finish(
          makeError(
            windowsMemoryLimit ? "UNSUPPORTED_MEMORY_LIMIT" : "PROCESS_FAILURE",
            error.message,
            progress,
          ),
        ),
      )
      let pendingExecutionError
      child.once("exit", (code, signal) => {
        if (windowsMemoryLimit && code === 125 && stderr.includes("MATRA_JOB_MEMORY_LIMIT")) {
          finish(
            makeError(
              "LIMIT_MEMORY",
              `Process exceeded the ${limits.memoryMb} MiB hard memory limit`,
              progress,
            ),
          )
          return
        }
        if (windowsMemoryLimit && code === 124 && stderr.includes("MATRA_JOB_SETUP_FAILED")) {
          finish(
            makeError(
              "UNSUPPORTED_MEMORY_LIMIT",
              stderr
                .slice(stderr.indexOf("MATRA_JOB_SETUP_FAILED:") + "MATRA_JOB_SETUP_FAILED:".length)
                .trim(),
              progress,
            ),
          )
          return
        }
        if (pendingExecutionError) {
          finish(pendingExecutionError)
          return
        }
        if (code === 125 && stderr.includes("MATRA_CGROUP_JOIN_FAILED")) {
          finish(
            makeError(
              "UNSUPPORTED_MEMORY_LIMIT",
              "The execution process could not enter its delegated cgroup",
              progress,
            ),
          )
          return
        }
        if (signal === "SIGKILL" && memoryCgroup) {
          try {
            if (memoryCgroup.wasOomKilled()) {
              finish(
                makeError(
                  "LIMIT_MEMORY",
                  `Process exceeded the ${limits.memoryMb} MiB hard memory limit`,
                  progress,
                ),
              )
              return
            }
          } catch (error) {
            finish(makeError("PROCESS_FAILURE", error.message, progress))
            return
          }
        }
        finish(
          makeError(
            "PROCESS_FAILURE",
            `Execution process exited without a result (${signal ?? code}): ${stderr}`,
            progress,
          ),
        )
      })
      const handleMessage = message => {
        if (settled) return
        if (message.type === "ready") {
          phase = "ready"
          send(startMessage)
        } else if (message.type === "progress") {
          phase = "progress"
          progress = message.progress
        } else if (message.type === "capability") {
          phase = "waiting-for-capability"
          void broker.call(message.method, message.args).then(
            value => send({ type: "capabilityResult", id: message.id, record: { value } }),
            error =>
              send({
                type: "capabilityResult",
                id: message.id,
                record: {
                  error: {
                    code: error.code ?? "CAPABILITY_IO",
                    capability: error.capability,
                    message: error.message,
                  },
                },
              }),
          )
        } else if (message.type === "result") finish(undefined, message.result)
        else if (message.type === "error") {
          const error = makeError(message.code, message.message, progress, message.diagnostics)
          if (windowsMemoryLimit) {
            pendingExecutionError = error
            send({ type: "stop" })
          } else finish(error)
        }
      }
      if (windowsMemoryLimit) {
        let output = ""
        child.stdout.setEncoding("utf8")
        child.stdout.on("data", chunk => {
          output += chunk
          let newline = output.indexOf("\n")
          while (newline !== -1) {
            const line = output.slice(0, newline)
            output = output.slice(newline + 1)
            if (line) {
              let message
              try {
                message = JSON.parse(line)
              } catch (error) {
                finish(
                  makeError(
                    "PROCESS_FAILURE",
                    `Invalid execution process message: ${error.message}`,
                    progress,
                  ),
                )
                return
              }
              handleMessage(message)
            }
            newline = output.indexOf("\n")
          }
        })
        child.stdin.on("error", error => {
          if (!settled) finish(makeError("PROCESS_FAILURE", error.message, progress))
        })
      } else child.on("message", handleMessage)
      if (!windowsMemoryLimit) send(startMessage)
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener("abort", abort)
    cancellation.abort()
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
    await closed
    memoryCgroup?.dispose()
  }
}

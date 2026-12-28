import { readFileSync, statSync, writeFileSync } from "node:fs"
import { realpath } from "node:fs/promises"
import { projectPath } from "./node-runtime.mjs"

const MAX_BYTES = 256 * 1024
const methods = {
  now: "clock",
  random: "random",
  read_text: "file.read",
  write_text: "file.write",
  fetch_text: "network",
}

function error(code, capability, message) {
  return Object.assign(new Error(message), { code, capability })
}

function mapping(value, keys, name) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some(key => !keys.includes(key))
  )
    throw new TypeError(`Invalid ${name}`)
  // 継承propertyを許可として扱わず、設定objectを直接参照し続けない。
  return Object.assign(Object.create(null), value)
}

function text(value, capability) {
  if (typeof value !== "string" || !value.isWellFormed())
    throw error("CAPABILITY_ARGUMENT", capability, "Expected well-formed Unicode text")
  if (Buffer.byteLength(value) > MAX_BYTES)
    throw error("CAPABILITY_LIMIT", capability, "Text exceeds 256 KiB")
  return value
}

export async function createMarkdownCapabilityBroker(grants = {}, signal = undefined) {
  grants = mapping(grants, ["clock", "random", "files", "network"], "capabilities")
  for (const key of ["clock", "random"])
    if (grants[key] !== undefined && typeof grants[key] !== "boolean")
      throw new TypeError(`${key} must be boolean`)
  const files =
    grants.files === undefined
      ? Object.create(null)
      : mapping(grants.files, ["root", "read", "write"], "file capabilities")
  for (const key of ["read", "write"])
    if (files[key] !== undefined && typeof files[key] !== "boolean")
      throw new TypeError(`files.${key} must be boolean`)
  if ((files.read || files.write) && (typeof files.root !== "string" || !files.root))
    throw new TypeError("File capabilities require a workspace root")
  const root = files.root === undefined ? undefined : await realpath(files.root)
  if (root && !statSync(root).isDirectory())
    throw new TypeError("File capability root must be a directory")
  const network =
    grants.network === undefined
      ? Object.create(null)
      : mapping(grants.network, ["origins"], "network capabilities")
  const origins = network.origins ?? []
  if (!Array.isArray(origins)) throw new TypeError("network.origins must be an array")
  const allowed = new Set(
    origins.map(origin => {
      if (typeof origin !== "string") throw new TypeError("Expected an HTTP(S) origin")
      const url = new URL(origin)
      if (!["http:", "https:"].includes(url.protocol) || origin !== url.origin)
        throw new TypeError("Expected an HTTP(S) origin without path or credentials")
      return url.origin
    }),
  )
  const responses = new Map()
  const permitted = capability => {
    const yes =
      capability === "clock"
        ? grants.clock
        : capability === "random"
          ? grants.random
          : capability === "file.read"
            ? files.read
            : capability === "file.write"
              ? files.write
              : allowed.size > 0
    if (!yes) throw error("CAPABILITY_DENIED", capability, `Capability not granted: ${capability}`)
  }
  const fetchText = async source => {
    const url = new URL(text(source, "network"))
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      !allowed.has(url.origin)
    )
      throw error("CAPABILITY_DENIED", "network", "Origin or URL not granted")
    if (responses.has(url.href)) return responses.get(url.href)
    if (responses.size >= 64)
      throw error("CAPABILITY_LIMIT", "network", "A run may fetch at most 64 distinct URLs")
    const request = (async () => {
      const response = await fetch(url, { signal, redirect: "manual" })
      if (!response.ok) {
        await response.body?.cancel()
        throw error(
          "CAPABILITY_IO",
          "network",
          `HTTP response rejected: ${response.status}; redirects are unsupported`,
        )
      }
      const chunks = []
      let length = 0
      const reader = response.body?.getReader()
      if (reader) {
        try {
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            length += value.byteLength
            if (length > MAX_BYTES)
              throw error("CAPABILITY_LIMIT", "network", "Response exceeds 256 KiB")
            chunks.push(value)
          }
        } finally {
          await reader.cancel()
          reader.releaseLock()
        }
      }
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        Buffer.concat(chunks, length),
      )
    })()
    responses.set(url.href, request)
    return request
  }
  return {
    async call(method, args) {
      const capability = Object.hasOwn(methods, method) ? methods[method] : undefined
      if (!capability) throw error("CAPABILITY_DENIED", "unknown", "Unknown capability method")
      permitted(capability)
      if (!Array.isArray(args)) throw error("CAPABILITY_ARGUMENT", capability, "Expected arguments")
      const arity = method === "write_text" ? 2 : ["now", "random"].includes(method) ? 0 : 1
      if (args.length !== arity)
        throw error("CAPABILITY_ARGUMENT", capability, `Expected ${arity} arguments`)
      try {
        if (signal?.aborted) throw error("CANCELLED", capability, "Execution was cancelled")
        if (method === "now") return Date.now()
        if (method === "random") return Math.random()
        if (method === "fetch_text") return await fetchText(args[0])
        const path = projectPath(root, text(args[0], capability), {
          write: method === "write_text",
        })
        if (method === "write_text") {
          writeFileSync(path, text(args[1], capability), "utf8")
          return null
        }
        if (statSync(path).size > MAX_BYTES)
          throw error("CAPABILITY_LIMIT", capability, "File exceeds 256 KiB")
        const bytes = readFileSync(path)
        if (bytes.byteLength > MAX_BYTES)
          throw error("CAPABILITY_LIMIT", capability, "File exceeds 256 KiB")
        return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
      } catch (cause) {
        if (cause.capability) throw cause
        const code = ["INVALID_PATH", "CASE_MISMATCH", "SYMLINK"].includes(cause.code)
          ? "CAPABILITY_DENIED"
          : "CAPABILITY_IO"
        throw error(code, capability, cause.message)
      }
    },
  }
}

const MAX_BYTES = 256 * 1024
const BUFFER_BYTES = 2 * 1024 * 1024
const methods = {
  now: "clock",
  random: "random",
  read_text: "file.read",
  write_text: "file.write",
  fetch_text: "network",
}

export function createCapabilityClient(port) {
  let failure
  const fail = record => {
    failure ??= record
    throw Object.assign(new Error(record.message), record)
  }
  const deny = (capability, message) => fail({ code: "CAPABILITY_DENIED", capability, message })
  const call = (method, args) => {
    const capability = methods[method]
    const arity = method === "write_text" ? 2 : ["now", "random"].includes(method) ? 0 : 1
    if (
      args.length !== arity ||
      args.some(value => typeof value !== "string" || !value.isWellFormed())
    ) {
      return fail({ code: "CAPABILITY_ARGUMENT", capability, message: "Invalid runtime arguments" })
    }
    if (args.some(value => Buffer.byteLength(value) > MAX_BYTES))
      return fail({ code: "CAPABILITY_LIMIT", capability, message: "Text exceeds 256 KiB" })
    const buffer = new SharedArrayBuffer(BUFFER_BYTES)
    const state = new Int32Array(buffer, 0, 2)
    port.postMessage({ type: "capability", method, args, buffer })
    Atomics.wait(state, 0, 0)
    const length = Atomics.load(state, 1)
    if (length < 1 || length > BUFFER_BYTES - 8)
      return fail({ code: "CAPABILITY_IO", capability, message: "Invalid broker response" })
    const record = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length)))
    if (record.error) return fail(record.error)
    return record.value
  }
  const runtime = Object.create(null)
  for (const method of Object.keys(methods)) {
    const fn = (...args) => call(method, args)
    Object.setPrototypeOf(fn, null)
    Object.defineProperty(runtime, method, { value: fn, enumerable: true })
  }
  return {
    runtime: Object.freeze(runtime),
    deny,
    get failure() {
      return failure
    },
  }
}

export function answerCapability(buffer, record) {
  const state = new Int32Array(buffer, 0, 2)
  let bytes = new TextEncoder().encode(JSON.stringify(record))
  if (bytes.byteLength > buffer.byteLength - 8)
    bytes = new TextEncoder().encode(
      JSON.stringify({
        error: {
          code: "CAPABILITY_LIMIT",
          capability: "response",
          message: "Broker response is too large",
        },
      }),
    )
  new Uint8Array(buffer, 8, bytes.byteLength).set(bytes)
  Atomics.store(state, 1, bytes.byteLength)
  Atomics.store(state, 0, 1)
  Atomics.notify(state, 0)
}

import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { createMarkdownCodeAdapter } from "@matra/core/experimental/literate"
import {
  buildMarkdownLiterate,
  MarkdownLiterateError,
  runMarkdownLiterate,
} from "../src/literate.mjs"

const supported = process.allowedNodeEnvironmentFlags.has("--allow-net")
const profile = { skip: !supported }
const cgroupProfile = {
  skip: !supported || process.platform !== "linux" || !process.env.MATRA_CGROUP_ROOT,
}
const windowsMemoryProfile = { skip: !supported || process.platform !== "win32" }
const fence = (language, source) => `\`\`\`${language}\n${source}\n\`\`\``
const build = (source, extra = {}) =>
  buildMarkdownLiterate(source, { id: "demo", document: "capabilities.md", ...extra })
const run = (index, capabilities = {}, extra = {}) =>
  runMarkdownLiterate(index, { trusted: true, capabilities, ...extra })
const denied =
  (capability, code = "CAPABILITY_DENIED") =>
  error => {
    assert.ok(error instanceof MarkdownLiterateError, error.message)
    assert.equal(error.code, code, error.message)
    assert.equal(error.diagnostics[0].capability, capability, error.message)
    assert.equal(error.diagnostics[0].document, "capabilities.md")
    assert.ok(error.diagnostics[0].position.start.line > 0)
    return true
  }

test("stdio process transport returns JSON messages", { timeout: 10000 }, async () => {
  const script = fileURLToPath(new URL("../src/literate-process.mjs", import.meta.url))
  const child = spawn(process.execPath, [script, "--matra-ipc-stdio-v1"], {
    stdio: ["pipe", "pipe", "pipe"],
  })
  const lines = createInterface({ input: child.stdout })
  const ready = once(lines, "line")
  const [readyLine] = await ready
  assert.equal(JSON.parse(readyLine).type, "ready")
  const message = once(lines, "line")
  child.stdin.write(
    `${JSON.stringify({
      type: "start",
      data: {
        source: "",
        id: "stdio",
        document: "stdio.md",
        code: { module: "file:///missing-adapter.mjs", factory: "create" },
        limits: { heapMb: 64, rssMb: 512 },
      },
    })}\n`,
  )
  const [line] = await message
  assert.equal(JSON.parse(line).type, "error")
  const closed = once(child, "close")
  child.stdin.end('{"type":"stop"}\n')
  const [code] = await closed
  lines.close()
  assert.equal(code, 1)
})

test("unsupported capability hosts and adapters fail before executing document code", async () => {
  const index = await build("`runtime.now()`")
  const custom = { ...index, code: { ...index.code, createHostBroker: undefined } }
  await assert.rejects(run(custom), error => error.code === "UNSUPPORTED_CAPABILITIES")
  if (!supported)
    await assert.rejects(run(index), error => error.code === "UNSUPPORTED_CAPABILITIES")
})

test(
  "clock and random grants use one explicit synchronous API in all languages",
  profile,
  async () => {
    const sources = {
      matra: "fn sample() { return runtime.now() }",
      javascript: "function sample() { return runtime.now() }",
      python: "def sample():\n    return runtime.now()",
    }
    for (const [language, source] of Object.entries(sources)) {
      const index = await build(`${fence(language, source)}\n\n\`sample()\``)
      await assert.rejects(run(index), error => {
        denied("clock")(error)
        assert.ok(error.diagnostics[0].related.length)
        return true
      })
      const start = Date.now()
      const output = await run(index, { clock: true })
      const value = Number(/`(\d+)`$/.exec(output.markdown)[1])
      assert.ok(value >= start && value <= Date.now())
    }
    const inherited = await build("`runtime.now()`")
    await assert.rejects(run(inherited, Object.create({ clock: true })), denied("clock"))
    const random = await build("`runtime.random()`")
    await assert.rejects(run(random), denied("random"))
    const value = Number((await run(random, { random: true })).markdown.slice(1, -1))
    assert.ok(value >= 0 && value < 1)
  },
)

test(
  "standard entry points stay denied even when the explicit capability is granted",
  profile,
  async () => {
    for (const [expression, capability] of [
      ["Date.now()", "clock"],
      ["new Date()", "clock"],
      ['new WebSocket("ws://127.0.0.1:1")', "network"],
      ["performance.now()", "clock"],
      ["performance.timeOrigin", "clock"],
      ["Math.random()", "random"],
      ["crypto.randomUUID()", "random"],
      ['fetch("http://127.0.0.1:1")', "network"],
      ['eval("1")', "code.generate"],
      ["process.env", "process"],
    ]) {
      const index = await build(
        `${fence("js", `function value() { return ${expression} }`)}\n\n\`value()\``,
      )
      await assert.rejects(run(index, { clock: true, random: true }), denied(capability))
    }
    for (const expression of ['open("missing")', '__import__("time")', 'eval("1")']) {
      const capability = expression.startsWith("open")
        ? "file.read"
        : expression.startsWith("eval")
          ? "code.generate"
          : "module.import"
      const index = await build(
        `${fence("python", `def value():\n    return ${expression}`)}\n\n\`value()\``,
      )
      await assert.rejects(run(index), denied(capability))
    }
  },
)

test(
  "caught capability errors still fail the run and runtime names cannot collide",
  profile,
  async () => {
    for (const [language, source] of [
      ["js", "function f() { try { return runtime.now() } catch { return 1 } }"],
      [
        "python",
        "def f():\n    try:\n        return runtime.now()\n    except Exception:\n        return 1",
      ],
    ]) {
      await assert.rejects(
        run(await build(`${fence(language, source)}\n\n\`f()\``)),
        denied("clock"),
      )
    }
    await assert.rejects(
      run(await build("**runtime**: `1`\n\n`runtime`")),
      error => error.code === "HOST_NAME_COLLISION",
    )
  },
)

test(
  "workspace files require explicit independent grants and portable paths",
  profile,
  async () => {
    const root = await mkdtemp(join(tmpdir(), "matra-capabilities-"))
    try {
      await writeFile(join(root, "input.txt"), "こんにちは\n")
      const read = await build('`runtime.read_text("input.txt")`')
      await assert.rejects(run(read), denied("file.read"))
      await assert.rejects(
        run(read, { files: Object.create({ root, read: true }) }),
        denied("file.read"),
      )
      assert.equal((await run(read, { files: { root, read: true } })).markdown, '`"こんにちは\\n"`')
      const write = await build('`runtime.write_text("output.txt", "written")`')
      await assert.rejects(run(write, { files: { root, read: true } }), denied("file.write"))
      assert.equal((await run(write, { files: { root, write: true } })).markdown, "`null`")
      assert.equal(await readFile(join(root, "output.txt"), "utf8"), "written")
      const pythonWrite = await build(
        `${fence("python", 'def write():\n    return runtime.write_text("python.txt", "written")')}\n\n\`write()\``,
      )
      assert.match((await run(pythonWrite, { files: { root, write: true } })).markdown, /`null`$/)
      assert.equal(await readFile(join(root, "python.txt"), "utf8"), "written")
      for (const path of ["../input.txt", "/input.txt", "INPUT.txt"])
        await assert.rejects(
          run(await build(`\`runtime.read_text(${JSON.stringify(path)})\``), {
            files: { root, read: true },
          }),
          denied("file.read"),
        )
      if (process.platform !== "win32") {
        await symlink(join(root, "input.txt"), join(root, "link.txt"))
        await assert.rejects(
          run(await build('`runtime.read_text("link.txt")`'), { files: { root, read: true } }),
          denied("file.read"),
        )
      }
      await writeFile(join(root, "invalid.txt"), Buffer.from([255]))
      await assert.rejects(
        run(await build('`runtime.read_text("invalid.txt")`'), { files: { root, read: true } }),
        denied("file.read", "CAPABILITY_IO"),
      )
      await writeFile(join(root, "large.txt"), "x".repeat(256 * 1024 + 1))
      await assert.rejects(
        run(await build('`runtime.read_text("large.txt")`'), { files: { root, read: true } }),
        denied("file.read", "CAPABILITY_LIMIT"),
      )
      const python = await build(
        `${fence("python", 'def read():\n    return runtime.read_text("input.txt")')}\n\n\`read()\``,
      )
      assert.match((await run(python, { files: { root, read: true } })).markdown, /こんにちは/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test(
  "direct Node file access in the execution process stays denied while the broker can read",
  profile,
  async () => {
    const root = await mkdtemp(join(tmpdir(), "matra-capability-native-"))
    try {
      const workspace = join(root, "workspace"),
        adapterRoot = join(root, "adapter")
      await mkdir(workspace)
      await mkdir(join(adapterRoot, "node_modules", "@matra"), { recursive: true })
      await writeFile(join(workspace, "data.txt"), "broker only")
      await writeFile(
        join(adapterRoot, "package.json"),
        JSON.stringify({
          type: "module",
          files: ["adapter.mjs"],
          dependencies: { "@matra/core": "*" },
        }),
      )
      await symlink(
        fileURLToPath(new URL("../../core/", import.meta.url)),
        join(adapterRoot, "node_modules", "@matra", "core"),
        process.platform === "win32" ? "junction" : "dir",
      )
      const builtin = createMarkdownCodeAdapter()
      const source = `import { readFileSync } from "node:fs";
      import { createMarkdownCodeAdapter } from ${JSON.stringify(builtin.worker.module)};
      export function create() {
        const adapter = createMarkdownCodeAdapter();
        adapter.worker = { module: import.meta.url, factory: "create" };
        const createSession = adapter.createSession;
        adapter.createSession = async (...args) => {
          const session = await createSession(...args);
          const evaluate = session.evaluate;
          session.evaluate = (...values) => {
            const result = evaluate(...values);
            result.exports.rawBinding = () => process.binding("constants");
            result.exports.rawRead = () => readFileSync(${JSON.stringify(join(workspace, "data.txt"))}, "utf8");
            return result;
          };
          return session;
        };
        return adapter;
      }`
      const modulePath = join(adapterRoot, "adapter.mjs")
      await writeFile(modulePath, source)
      const { create } = await import(pathToFileURL(modulePath))
      const index = await build(
        `${fence("js", "function rawRead() { return null }")}\n\n\`rawRead()\``,
        { code: create() },
      )
      await assert.rejects(
        run(index, { files: { root: workspace, read: true } }),
        denied("file.read"),
      )
      const afterPython = await build(
        `${fence("js", "function rawBinding() { return null }")}\n\n${fence("python", "def placeholder():\n    return 1")}\n\n\`rawBinding()\``,
        { code: create() },
      )
      await assert.rejects(run(afterPython), denied("process"))
      const safe = await build('`runtime.read_text("data.txt")`')
      assert.equal(
        (await run(safe, { files: { root: workspace, read: true } })).markdown,
        '`"broker only"`',
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

async function server(handler) {
  const instance = createServer(handler)
  await new Promise((resolve, reject) => {
    instance.once("error", reject)
    instance.listen(0, "127.0.0.1", resolve)
  })
  return {
    origin: `http://127.0.0.1:${instance.address().port}`,
    close: () =>
      new Promise(resolve => {
        instance.closeAllConnections()
        instance.close(resolve)
      }),
  }
}

test(
  "network grants cache identical URLs per run and reject origins, redirects and large responses",
  profile,
  async () => {
    let requests = 0
    const http = await server((request, response) => {
      requests++
      if (request.url === "/redirect") {
        response.writeHead(302, { Location: "http://127.0.0.1:1/" })
        response.end()
      } else if (request.url === "/large") response.end("x".repeat(256 * 1024 + 1))
      else response.end(`response ${requests}`)
    })
    try {
      const index = await build(
        `\`runtime.fetch_text("${http.origin}/data")\` \`runtime.fetch_text("${http.origin}/data")\``,
      )
      await assert.rejects(run(index), denied("network"))
      assert.equal(requests, 0)
      const grants = { network: { origins: [http.origin] } }
      assert.equal((await run(index, grants)).markdown, '`"response 1"` `"response 1"`')
      assert.equal(requests, 1)
      assert.equal((await run(index, grants)).markdown, '`"response 2"` `"response 2"`')
      for (const path of ["/redirect", "/large"])
        await assert.rejects(
          run(await build(`\`runtime.fetch_text("${http.origin}${path}")\``), grants),
          denied("network", path === "/large" ? "CAPABILITY_LIMIT" : "CAPABILITY_IO"),
        )
      const before = requests
      for (const url of [
        "http://127.0.0.1:1/",
        `${http.origin}/#fragment`,
        `http://user:pass@127.0.0.1:${new URL(http.origin).port}/`,
      ])
        await assert.rejects(
          run(await build(`\`runtime.fetch_text("${url}")\``), grants),
          denied("network"),
        )
      assert.equal(requests, before)
      const many = await build(
        `${fence("js", `function many() { for(let i=0;i<65;i++) runtime.fetch_text("${http.origin}/"+i); return 1 }`)}\n\n\`many()\``,
      )
      await assert.rejects(run(many, grants), denied("network", "CAPABILITY_LIMIT"))
      assert.equal(requests, before + 64)
    } finally {
      await http.close()
    }
  },
)

test("process RSS includes resident ArrayBuffer and Wasm allocations", profile, async () => {
  for (const allocation of [
    "new ArrayBuffer(16*1024*1024)",
    "new WebAssembly.Memory({ initial: 256 }).buffer",
  ]) {
    const index = await build(
      `${fence("js", `const values=[]; while(true) { const buffer=${allocation}; new Uint8Array(buffer).fill(1); values.push(buffer) }`)}\n\n![](matra://demo/code/javascript/1)`,
    )
    await assert.rejects(
      runMarkdownLiterate(index, { trusted: true, limits: { rssMb: 128, timeoutMs: 10000 } }),
      error => {
        assert.equal(error.code, "LIMIT_MEMORY", error.message)
        assert.equal(error.diagnostics[0].position.start.line, 5)
        return true
      },
    )
  }
  assert.equal((await run(await build("`1+2`"))).markdown, "`3`")
})

test("cgroup v2 hard memory limits stop the execution process", cgroupProfile, async () => {
  const index = await build(
    `${fence("js", "const memory = new WebAssembly.Memory({ initial: 1 }); while (true) { const previous = memory.buffer.byteLength; memory.grow(128); new Uint8Array(memory.buffer, previous).fill(1) }")}\n\n![](matra://demo/code/javascript/1)`,
  )
  await assert.rejects(
    runMarkdownLiterate(index, {
      trusted: true,
      limits: { memoryMb: 256, timeoutMs: 20000 },
    }),
    error => error.code === "LIMIT_MEMORY",
  )
})

test("Windows Job Objects hard-limit the execution process", windowsMemoryProfile, async () => {
  const index = await build(
    `${fence("js", "const memory = new WebAssembly.Memory({ initial: 1 }); while (true) { const previous = memory.buffer.byteLength; memory.grow(128); new Uint8Array(memory.buffer, previous).fill(1) }")}\n\n![](matra://demo/code/javascript/1)`,
  )
  await assert.rejects(
    runMarkdownLiterate(index, {
      trusted: true,
      limits: { memoryMb: 256, timeoutMs: 20000 },
    }),
    error => error.code === "LIMIT_MEMORY",
  )
})

test("process timeout and cancellation stop pending network requests", profile, async () => {
  let started, disconnected
  const requestStarted = new Promise(resolve => {
    started = resolve
  })
  const requestClosed = new Promise(resolve => {
    disconnected = resolve
  })
  const http = await server((request, _response) => {
    started()
    request.once("close", disconnected)
  })
  try {
    const index = await build(`\`runtime.fetch_text("${http.origin}/wait")\``)
    const controller = new AbortController()
    const running = run(
      index,
      { network: { origins: [http.origin] } },
      { signal: controller.signal },
    )
    const assertion = assert.rejects(running, error => error.code === "CANCELLED")
    await requestStarted
    controller.abort()
    await assertion
    await requestClosed
    await assert.rejects(
      run(index, { network: { origins: [http.origin] } }, { limits: { timeoutMs: 1000 } }),
      error => error.code === "LIMIT_TIME",
    )
  } finally {
    await http.close()
  }
})

test(
  "invalid grants fail before document execution and oversized arguments fail locally",
  profile,
  async () => {
    const index = await build("`1`")
    for (const grants of [
      null,
      { typo: true },
      { clock: "yes" },
      { files: { read: true } },
      { network: { origins: ["*"] } },
      { network: { origins: ["https://example.com/path"] } },
    ])
      await assert.rejects(run(index, grants), TypeError)
    const large = await build(
      `${fence("js", 'function f() { return runtime.write_text("file.txt", "x".repeat(256*1024+1)) }')}\n\n\`f()\``,
    )
    await assert.rejects(run(large), denied("file.write", "CAPABILITY_LIMIT"))
  },
)

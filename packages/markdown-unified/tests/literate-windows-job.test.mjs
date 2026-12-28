import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const windows = process.platform === "win32"
const launcher = fileURLToPath(new URL("../src/literate-windows-job.ps1", import.meta.url))
const run = (memoryMb, source, args = [], input, permissionFlags = false) => {
  const directory = mkdtempSync(join(tmpdir(), "matra-job-"))
  const script = join(directory, "program.cjs")
  writeFileSync(script, source)
  try {
    return spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        launcher,
        "-MemoryBytes",
        String(memoryMb * 1024 * 1024),
        "-Executable",
        process.execPath,
        "-ArgumentsBase64",
        Buffer.from(
          [
            ...(permissionFlags
              ? ["--permission", "--allow-worker", `--allow-fs-read=${directory}`]
              : []),
            script,
            ...args,
          ].join("\0"),
        ).toString("base64"),
      ],
      {
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
        input,
      },
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test("Windows Job Object launcher runs a Node script", { skip: !windows }, () => {
  const result = run(
    512,
    'process.stdin.once("data", input => process.stdout.write(JSON.stringify(process.argv.slice(2)) + ":" + input))',
    ["--matra-ipc-stdio-v1", "job-ready"],
    "stdin-ready",
    true,
  )
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout, '["--matra-ipc-stdio-v1","job-ready"]:stdin-ready')
})

test("Windows Job Object terminates a process at its committed-memory limit", {
  skip: !windows,
}, () => {
  const result = run(
    128,
    "const blocks=[]; for(;;) { const block=Buffer.alloc(8*1024*1024); block.fill(1); blocks.push(block) }",
  )
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.status, 125, result.stderr)
  assert.match(result.stderr, /MATRA_JOB_MEMORY_LIMIT/)
})

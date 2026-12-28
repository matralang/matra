import { randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  writeFileSync,
} from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"

function unsupported(message) {
  const error = new Error(message)
  error.code = "UNSUPPORTED_MEMORY_LIMIT"
  return error
}

function decodeMountPath(value) {
  return value.replace(/\\([0-7]{3})/g, (_match, octal) =>
    String.fromCharCode(Number.parseInt(octal, 8)),
  )
}

function cgroup2Mounts() {
  return readFileSync("/proc/self/mountinfo", "utf8")
    .split("\n")
    .flatMap(line => {
      const [mount, filesystem] = line.split(" - ")
      if (!filesystem?.startsWith("cgroup2 ")) return []
      const mountPath = mount.split(" ")[4]
      return mountPath ? [realpathSync(decodeMountPath(mountPath))] : []
    })
}

function isBelowMount(path, mount) {
  const pathFromMount = relative(mount, path)
  return pathFromMount !== "" && pathFromMount !== ".." && !pathFromMount.startsWith(`..${sep}`)
}

function oomKillCount(path) {
  const events = readFileSync(join(path, "memory.events"), "utf8")
  const count = /^oom_kill\s+(\d+)$/m.exec(events)?.[1]
  if (count === undefined) throw new Error("cgroup v2 memory.events has no oom_kill counter")
  return Number(count)
}

export function createMemoryCgroup(memoryMb) {
  if (process.platform !== "linux")
    throw unsupported("Hard memory limits are supported only on Linux with cgroup v2")
  const configuredRoot = process.env.MATRA_CGROUP_ROOT
  if (!configuredRoot)
    throw unsupported("Set MATRA_CGROUP_ROOT to a writable delegated cgroup v2 directory")
  if (!isAbsolute(configuredRoot)) throw unsupported("MATRA_CGROUP_ROOT must be an absolute path")

  let directory,
    created = false
  try {
    const root = realpathSync(configuredRoot)
    if (!cgroup2Mounts().some(mount => isBelowMount(root, mount)))
      throw new Error("MATRA_CGROUP_ROOT must be below a cgroup v2 mount")
    directory = join(root, `matra-${process.pid}-${randomUUID()}`)
    mkdirSync(directory)
    created = true
    if (!existsSync(join(directory, "memory.max")))
      throw new Error("The delegated cgroup does not expose the memory controller")
    writeFileSync(join(directory, "memory.max"), String(memoryMb * 1024 * 1024))
    const oomKillCountAtStart = oomKillCount(directory)
    return {
      procsPath: join(directory, "cgroup.procs"),
      wasOomKilled() {
        return oomKillCount(directory) > oomKillCountAtStart
      },
      dispose() {
        rmdirSync(directory)
      },
    }
  } catch (error) {
    if (created && existsSync(directory)) {
      try {
        rmdirSync(directory)
      } catch (cleanupError) {
        throw unsupported(
          `Could not configure a hard memory limit: ${error.message}; cgroup cleanup failed: ${cleanupError.message}`,
        )
      }
    }
    throw unsupported(`Could not configure a hard memory limit: ${error.message}`)
  }
}

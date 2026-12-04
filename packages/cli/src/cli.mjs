#!/usr/bin/env node
import { readFile } from "node:fs/promises"
import { buildSite, getSiteProgramDocuments } from "@matra/site-generation"
import { installDependencies } from "./deps.mjs"
import { startDev } from "./dev.mjs"
import { buildProject, initProject } from "./project.mjs"

const usage = `Usage: matra init DIRECTORY
       matra init --template blog DIRECTORY
       matra build
       matra install [DOCUMENT] [--yes]
       matra deps install [DOCUMENT] [--yes]
       matra deps install (npm|python) DOCUMENT [--yes]
       matra deps update (npm|python) DOCUMENT [--yes]
       matra site install [--yes]
       matra site build
       matra site dev [--port PORT]
       matra dev [--port PORT]
       matra --version

init   Create a new project directory.
build  Build index.md and matra.css into dist/ in the current directory.
site install  Install dependencies for executable site pages and layouts.
site   Build the configured multi-page site into dist/.
site dev  Watch site inputs and preview the generated routes locally.
dev    Serve on 127.0.0.1:3000 and rebuild on changes. Refresh the browser to view changes.
deps   Install or update npm/Python packages declared by the selected document.
install  Install both ecosystems (default document: index.md); alias of deps install.

matra build executes selected JavaScript and Python in index.md.
matra site build executes .matra.md pages/layouts and explicitly configured .matra components.
Configured site hooks execute trusted JavaScript during site build and dev.
matra deps install prompts before network access; npm lifecycle scripts are disabled.
Only build trusted programs; JavaScript and Python execution has no OS sandbox or timeout.`

const args = process.argv.slice(2)
if (args[0] === "--") args.shift()

try {
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(usage)
  } else if (args.length === 1 && (args[0] === "--version" || args[0] === "-v")) {
    const { version } = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    )
    console.log(version)
  } else if (args[0] === "init") {
    let operands = args.slice(1)
    let name = "basic"
    const option = operands.indexOf("--template")
    if (option !== -1) {
      if (operands[option + 1] !== "blog") throw new Error(usage)
      name = "blog"
      operands = operands.toSpliced(option, 2)
    }
    if (operands.length !== 1 || operands[0].startsWith("-")) throw new Error(usage)
    const root = await initProject(operands[0], name)
    console.log(
      `Created: ${root}\nNext: cd ${JSON.stringify(operands[0])}\n      matra ${name === "blog" ? "site dev" : "build"}`,
    )
  } else if (args[0] === "build" && args.length === 1) {
    const output = await buildProject(process.cwd())
    console.log(`Generated: ${output}`)
  } else if (
    args[0] === "site" &&
    args[1] === "install" &&
    (args.length === 2 || (args.length === 3 && args[2] === "--yes"))
  ) {
    const yes = args.length === 3
    const documents = await getSiteProgramDocuments(process.cwd())
    if (documents.length === 0) {
      console.log("No executable site pages or layouts found.")
    } else {
      for (const document of documents) {
        console.log(`Installing dependencies for ${document}`)
        await installDependencies(process.cwd(), "all", document, yes)
      }
    }
  } else if (
    args[0] === "install" ||
    (args[0] === "deps" && ["install", "update"].includes(args[1]))
  ) {
    const update = args[0] === "deps" && args[1] === "update"
    const operands = args.slice(args[0] === "deps" ? 2 : 1)
    const yes = operands.at(-1) === "--yes"
    if (yes) operands.pop()
    const ecosystem = ["npm", "python"].includes(operands[0]) ? operands.shift() : "all"
    if (
      operands.length > 1 ||
      operands.some(value => !value || value.startsWith("-")) ||
      (ecosystem !== "all" && operands.length !== 1) ||
      (update && ecosystem === "all")
    ) {
      throw new Error(usage)
    }
    await installDependencies(process.cwd(), ecosystem, operands[0] ?? "index.md", yes, update)
  } else if (args[0] === "site" && args[1] === "build" && args.length === 2) {
    const outputs = await buildSite(process.cwd())
    console.log(`Generated ${outputs.length} site file(s)`)
  } else if (args[0] === "dev" || (args[0] === "site" && args[1] === "dev")) {
    const site = args[0] === "site"
    const operands = args.slice(site ? 2 : 1)
    if (
      operands.length !== 0 &&
      !(operands.length === 2 && operands[0] === "--port" && /^[0-9]+$/.test(operands[1]))
    )
      throw new Error(usage)
    const port = operands.length === 0 ? 3000 : Number(operands[1])
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Port must be an integer between 1 and 65535")
    }
    const dev = await startDev(process.cwd(), { port, site })
    console.log(`Serving: ${dev.url}\nWatching for changes. Refresh the browser. Ctrl+C to stop.`)
    let stop
    try {
      await new Promise(resolve => {
        stop = resolve
        process.once("SIGINT", stop)
        process.once("SIGTERM", stop)
      })
    } finally {
      process.removeListener("SIGINT", stop)
      process.removeListener("SIGTERM", stop)
      await dev.close()
    }
  } else {
    throw new Error(usage)
  }
} catch (error) {
  let message = error.message
  const missingDependencies =
    (error.code === "PY_PACKAGE_LOCK" &&
      /Cannot read matra\.python\.lock\.json|Package is not locked/.test(message)) ||
    (error.code === "JS_INITIALIZE" && /Cannot find package/.test(message))
  if (missingDependencies && error.document) {
    message += `\nRun \`matra install ${error.document}\` to prepare its dependencies.`
  }
  console.error(`${error.code ? `${error.code}: ` : ""}${message}`)
  process.exitCode = 1
}

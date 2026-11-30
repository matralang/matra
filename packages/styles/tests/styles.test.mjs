import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

const stylesheet = await readFile(new URL("../matra.css", import.meta.url), "utf8")
assert.match(stylesheet, /classless foundation/)
assert.match(stylesheet, /\.matra-nav > ul/)
assert.match(stylesheet, /li::marker/)

const prose = await readFile(new URL(import.meta.resolve("@matra/styles/prose.css")), "utf8")
for (const [, selector] of prose.matchAll(/(?:^|})\s*([^{}]+)\{/g)) {
  assert.match(
    selector,
    /^:where\(\.matra-prose\)(?:\s|$)/,
    `Unscoped article selector: ${selector}`,
  )
}

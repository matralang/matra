import assert from "node:assert/strict"
import { test } from "node:test"
import {
  buildLiterate,
  buildMatraComponent,
  buildMatraProgram,
  LiterateError,
  runLiterate,
} from "@matra/core/experimental/literate"

const page = source =>
  buildLiterate(`---\nmatra:\n  entry: main.matra\n---\n\`\`\`main.matra\n${source}\n\`\`\`\n`, {
    document: "pages/index.matra.md",
  })
const component = (source, document = "components/Card.matra") =>
  buildMatraComponent(source, { document })
const card = "fn Card(props, children) { article { h2 { props.title }; ...children } }"

test("raw Matra programs compile without Markdown and use globals and component bundles", async () => {
  const bundle = await buildMatraProgram('Card({ title: page.title }, ["List", p { "Body" }])', {
    document: "pages/raw.matra",
  })
  assert.equal(bundle.entry.source, 'Card({ title: page.title }, ["List", p { "Body" }])')
  assert.equal(bundle.entry.line, 1)
  assert.deepEqual(bundle.values, [])
  assert.deepEqual(
    await runLiterate(JSON.parse(JSON.stringify(bundle)), {
      globals: { page: { title: "From JS" } },
      components: [await component(card)],
    }),
    {
      tag: "article",
      props: {},
      children: [
        { tag: "h2", props: {}, children: ["From JS"] },
        { tag: "p", props: {}, children: ["Body"] },
      ],
    },
  )
  assert.equal((await buildMatraProgram("p {}")).entry.document, "program.matra")
  await assert.rejects(buildMatraProgram("p {\n", { document: "pages/raw.matra" }), error => {
    assert.equal(error.code, "MATRA_COMPILE")
    assert.match(error.message, /pages\/raw\.matra:2:1/)
    return true
  })
  for (const [source, options] of [
    [null, {}],
    ["p {}", null],
    ["p {}", { document: "" }],
    ["p {}", { values: [] }],
  ]) {
    await assert.rejects(buildMatraProgram(source, options), { code: "INVALID_OPTIONS" })
  }
})

test("component bundles survive JSON round trips and compose with props and children", async () => {
  const components = await Promise.all([
    component(card),
    component(
      "fn Panel(props, children) { section { Card({ title: props.title }, children) } }",
      "components/Panel.matra",
    ),
  ])
  const bundle = await page(
    'main { Panel({ title: page.title }, ["List", p { "Body" }, a(href="/guide/") { "Guide" }]); Card({ title: "Empty" }, ["List"]) }',
  )
  const options = {
    components: JSON.parse(JSON.stringify(components)),
    globals: { page: { title: "<Title>" } },
  }
  const expected = {
    tag: "main",
    props: {},
    children: [
      {
        tag: "section",
        props: {},
        children: [
          {
            tag: "article",
            props: {},
            children: [
              { tag: "h2", props: {}, children: ["<Title>"] },
              { tag: "p", props: {}, children: ["Body"] },
              { tag: "a", props: { href: "/guide/" }, children: ["Guide"] },
            ],
          },
        ],
      },
      { tag: "article", props: {}, children: [{ tag: "h2", props: {}, children: ["Empty"] }] },
    ],
  }
  assert.deepEqual(await runLiterate(bundle, options), expected)
  assert.deepEqual(await runLiterate(bundle, options), expected)
  assert.deepEqual(options.globals, { page: { title: "<Title>" } })
})

test("registered component nodes evaluate props and children in both syntaxes", async () => {
  const definition = await component("fn Card(props, children) { article { props; ...children } }")
  const bundle = await page(`fn Other(props, children) { span {} }
main {
  Card {}
  Card.featured#item(title=page.title) { p { "Body" }; ...page.extra }
  <Card title=page.title> Hello <strong>world</strong> </Card>
  <Card />
  card {}
  <Other />
}`)
  const result = await runLiterate(bundle, {
    components: [definition],
    globals: { page: { title: "Title", extra: { tag: "List", props: {}, children: ["extra"] } } },
  })
  assert.deepEqual(result, {
    tag: "main",
    props: {},
    children: [
      { tag: "article", props: {}, children: [{}] },
      {
        tag: "article",
        props: {},
        children: [
          { id: "item", title: "Title", class: "featured" },
          { tag: "p", props: {}, children: ["Body"] },
          "extra",
        ],
      },
      {
        tag: "article",
        props: {},
        children: [
          { title: "Title" },
          " Hello ",
          { tag: "strong", props: {}, children: ["world"] },
          " ",
        ],
      },
      { tag: "article", props: {}, children: [{}] },
      { tag: "card", props: {}, children: [] },
      { tag: "Other", props: {}, children: [] },
    ],
  })
  assert.deepEqual(await runLiterate(await page("Card {}")), {
    tag: "Card",
    props: {},
    children: [],
  })
})

test("component node calls compose, ignore local shadowing, and diagnose cycles", async () => {
  const components = await Promise.all([
    component("fn Card(props, children) { article { ...children } }"),
    component(
      "fn Panel(props, children) { section { let Card = 1; Card { ...children } } }",
      "components/Panel.matra",
    ),
  ])
  assert.deepEqual(await runLiterate(await page('Panel { p { "Body" } }'), { components }), {
    tag: "section",
    props: {},
    children: [
      { tag: "article", props: {}, children: [{ tag: "p", props: {}, children: ["Body"] }] },
    ],
  })
  const recursive = await component("fn Card(props, children) { <Card /> }")
  await assert.rejects(runLiterate(await page("Card {}"), { components: [recursive] }), {
    code: "COMPONENT_CYCLE",
  })
  const invalid = await component('fn Card(props, children) { "not a node" }')
  await assert.rejects(runLiterate(await page("<Card />"), { components: [invalid] }), {
    code: "COMPONENT_RESULT",
  })
})

test("component node attributes and children evaluate before the call in source order", async () => {
  const definition = await component("fn Card(props, children) { article { props; ...children } }")
  const bundle = await page(
    'Card(first=mark("attribute") second=mark("attribute2")) { mark("child"); ...["List", mark("spread")] }',
  )
  const calls = []
  assert.deepEqual(
    await runLiterate(bundle, {
      components: [definition],
      hostFunctions: {
        mark(value) {
          calls.push(value)
          return value
        },
      },
    }),
    {
      tag: "article",
      props: {},
      children: [{ first: "attribute", second: "attribute2" }, "child", "spread"],
    },
  )
  assert.deepEqual(calls, ["attribute", "attribute2", "child", "spread"])
  for (const source of ["Card(title=) {}", "<Card title= />"]) {
    await assert.rejects(page(source), { code: "MATRA_COMPILE" })
  }
  await assert.rejects(runLiterate(await page("Card { ...1 }"), { components: [definition] }), {
    code: "MATRA_RUNTIME",
  })
})

test("omitted component children default to an empty List, including nested calls", async () => {
  const components = await Promise.all([
    component(card),
    component(
      "fn Panel(props, children) { section { Card(props); Card(props, children) } }",
      "components/Panel.matra",
    ),
  ])
  const bundle = await page(
    'main { Panel({ title: "Nested" }); Card({ title: "Explicit" }, ["List"]) }',
  )
  const result = await runLiterate(bundle, { components })
  assert.deepEqual(result, {
    tag: "main",
    props: {},
    children: [
      {
        tag: "section",
        props: {},
        children: [
          { tag: "article", props: {}, children: [{ tag: "h2", props: {}, children: ["Nested"] }] },
          { tag: "article", props: {}, children: [{ tag: "h2", props: {}, children: ["Nested"] }] },
        ],
      },
      { tag: "article", props: {}, children: [{ tag: "h2", props: {}, children: ["Explicit"] }] },
    ],
  })
})

test("components support ordinary helper functions and fresh local variables", async () => {
  const counter = await component(
    `fn Counter(data, nodes) {
  let count = 0
  fn next() { count = count + 1; count }
  p { next(); next(); data.label; ...nodes }
}`,
    "components/Counter.matra",
  )
  const bundle = await page(
    'main { Counter({ label: "A" }, ["List"]); Counter({ label: "B" }, ["List"]) }',
  )
  assert.deepEqual(await runLiterate(bundle, { components: [counter] }), {
    tag: "main",
    props: {},
    children: [
      { tag: "p", props: {}, children: [1, 2, "A"] },
      { tag: "p", props: {}, children: [1, 2, "B"] },
    ],
  })
})

test("component definitions require one top-level function with two parameters", async () => {
  for (const source of [
    "",
    "p {}",
    "fn Card(props) { p {} }",
    "fn Card(props, children, extra) { p {} }",
    "fn Card(props, children) { p {} }\nCard",
    "let title = 1\nfn Card(props, children) { p {} }",
    "fn Card(props, children) { p {} }\nfn Other(props, children) { p {} }",
  ]) {
    await assert.rejects(component(source), { code: "COMPONENT_DEFINITION" })
  }
  await assert.rejects(component("fn Card(props, children) {\n  p {\n}"), error => {
    assert.equal(error.code, "MATRA_COMPILE")
    assert.match(error.message, /components\/Card\.matra/)
    return true
  })
  for (const [source, options] of [
    [null, {}],
    [card, null],
    [card, { document: "" }],
    [card, { unknown: true }],
  ]) {
    await assert.rejects(buildMatraComponent(source, options), { code: "INVALID_OPTIONS" })
  }
})

test("component calls validate arity, props, children, and the node result", async () => {
  const definition = await component(card)
  for (const call of [
    "Card()",
    "Card(null)",
    'Card(["List"])',
    "Card(1)",
    'Card({ title: 1 }, ["List"], 3)',
    'Card(null, ["List"])',
    'Card(["List"], ["List"])',
    'Card(1, ["List"])',
    "Card({}, null)",
    "Card({}, {})",
  ]) {
    await assert.rejects(runLiterate(await page(call), { components: [definition] }), error => {
      assert.equal(error.code, "COMPONENT_ARGUMENTS")
      assert.equal(error.document, "components/Card.matra")
      assert.match(error.message, /pages\/index\.matra\.md/)
      return true
    })
  }
  for (const result of ['"text"', "null", "1", '{ tag: "p", props: null, children: null }']) {
    const invalid = await component(`fn Card(props, children) { ${result} }`)
    await assert.rejects(runLiterate(await page('Card({}, ["List"])'), { components: [invalid] }), {
      code: "COMPONENT_RESULT",
    })
  }
  const bundle = await page(`fn helper() { 1 }
Card({ callback: helper }, ["List"])`)
  await assert.rejects(runLiterate(bundle, { components: [definition] }), {
    code: "COMPONENT_VALUE",
  })
})

test("component names cannot collide with components, globals, value modules, or local declarations", async () => {
  const definition = await component(card)
  const bundle = await page('Card({ title: "Title" }, ["List"])')
  const lower = await component("fn card(props, children) { p {} }", "components/other.matra")
  await assert.rejects(runLiterate(bundle, { components: [definition, lower] }), {
    code: "COMPONENT_COLLISION",
  })
  await assert.rejects(runLiterate(bundle, { components: [definition], globals: { Card: {} } }), {
    code: "COMPONENT_COLLISION",
  })
  const values = await buildLiterate(`---
matra:
  entry: main.matra
  values: [Card.js.part]
---
\`\`\`main.matra
p {}
\`\`\`
\`\`\`Card.js.part
({})
\`\`\`
`)
  await assert.rejects(runLiterate(values, { components: [definition] }), {
    code: "COMPONENT_COLLISION",
  })
  await assert.rejects(
    runLiterate(await page("fn Card(props, children) { p {} }\np {}"), {
      components: [definition],
    }),
    /Duplicate binding: Card/,
  )
})

test("components cannot implicitly access caller globals, value modules, or locals", async () => {
  for (const name of ["page", "site", "secret"]) {
    const definition = await component(`fn Card(props, children) { p { ${name}.title } }`)
    await assert.rejects(
      runLiterate(
        await page(`let secret = { title: "local" }
Card({}, ["List"])`),
        {
          components: [definition],
          globals: { page: { title: "page" }, site: { title: "site" } },
        },
      ),
      error => {
        assert.equal(error.code, "COMPONENT_RUNTIME")
        assert.equal(error.document, "components/Card.matra")
        assert.match(error.message, new RegExp(`Unknown name: ${name}`))
        assert.match(error.message, /called from pages\/index\.matra\.md/)
        return true
      },
    )
  }
  await assert.rejects(runLiterate(await page("p {}"), { globals: { Card: () => {} } }), {
    code: "UNSUPPORTED_VALUE",
  })
})

test("component cycles and nested failures preserve the originating document and call chain", async () => {
  const recursive = await component("fn Card(props, children) { Card(props, children) }")
  await assert.rejects(
    runLiterate(await page('Card({}, ["List"])'), { components: [recursive] }),
    error => {
      assert.equal(error.code, "COMPONENT_CYCLE")
      assert.match(error.message, /Card -> Card/)
      return true
    },
  )
  const panel = await component(
    "fn Panel(props, children) { Card(props, children) }",
    "components/Panel.matra",
  )
  const indirect = await component("fn Card(props, children) { Panel(props, children) }")
  await assert.rejects(
    runLiterate(await page('Card({}, ["List"])'), { components: [indirect, panel] }),
    error => {
      assert.equal(error.code, "COMPONENT_CYCLE")
      assert.match(error.message, /Card -> Panel -> Card/)
      return true
    },
  )
  const invalid = await component("fn Card(props, children) { p { props.missing } }")
  await assert.rejects(
    runLiterate(await page('Panel({}, ["List"])'), { components: [invalid, panel] }),
    error => {
      assert.equal(error.document, "components/Card.matra")
      assert.match(error.message, /Panel -> Card/)
      assert.match(error.message, /Unknown member: missing/)
      return true
    },
  )
})

test("invalid component bundles and options fail explicitly", async () => {
  const definition = await component(card)
  const bundle = await page("p {}")
  for (const invalid of [
    null,
    { ...definition, format: "unknown" },
    { ...definition, abi: "unknown" },
    { ...definition, name: "Other" },
    { ...definition, wasm: "not base64" },
    { ...definition, wasm: Buffer.from("invalid").toString("base64") },
    { ...definition, wasm: "AGFzbQEAAAA=" },
  ]) {
    await assert.rejects(
      runLiterate(bundle, { components: [invalid] }),
      error => error instanceof LiterateError && error.code === "INVALID_BUNDLE",
    )
  }
  await assert.rejects(runLiterate(bundle, { components: {} }), { code: "INVALID_OPTIONS" })
})

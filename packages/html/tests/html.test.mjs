import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { describe, it } from "node:test"
import { evaluate, evaluateStatic, parse, staticValueToAST } from "@matra/core"

const htmlSource = await import("../dist/index.js")
const { toHTML } = htmlSource
const parseStaticDocument = source => staticValueToAST(evaluateStatic(parse(source)))
const formExample = await readFile(new URL("../examples/form.matra", import.meta.url), "utf8")

describe("@matra/html", () => {
  it("renders whitespace-separated Matra attributes with unchanged value types", () => {
    const source = 'a.button(href="/spec/" title="Matra" hidden=true count=3) { "Read" }'
    assert.equal(
      toHTML(parseStaticDocument(source)),
      '<a href="/spec/" title="Matra" hidden count="3" class="button">Read</a>',
    )
  })
  it("renders AST using HTML semantics", () => {
    const ast = {
      tag: "div",
      props: { class: "card", hidden: true },
      children: [
        { tag: "p", props: {}, children: ["<Hello>"] },
        { tag: "br", props: {}, children: [] },
      ],
    }
    assert.equal(toHTML(ast), '<div class="card" hidden><p>&lt;Hello&gt;</p><br></div>')
  })

  it("renders output from the Core parser", () => {
    assert.equal(toHTML(parseStaticDocument('p { "Hello" }')), "<p>Hello</p>")
  })

  it("renders Matra variable references in markup attributes", () => {
    const ast = parseStaticDocument('let target = "/docs/"\n<a href=target>Documentation</a>')
    assert.equal(toHTML(ast), '<a href="/docs/">Documentation</a>')
  })

  it("renders the form example with associated labels and hints", () => {
    const html = toHTML(parseStaticDocument(formExample))
    assert.match(html, /<form action="\/contact" method="post">/)
    assert.match(html, /<label for="name">氏名 <span>必須<\/span><\/label>/)
    assert.match(
      html,
      /<input id="name" name="name" type="text" autocomplete="name" required="" aria-describedby="name-hint">/,
    )
    assert.match(html, /<p id="name-hint">姓と名を入力してください。<\/p>/)
    assert.match(html, /<label for="phone">電話番号 <span>任意<\/span><\/label>/)
  })

  it("recursively renders child Lists without changing document values", () => {
    const ast = parseStaticDocument(
      'div { ["List", "<", ["List", span { "A & B" }, null, ["List"]], {value: 1}] }',
    )
    const before = structuredClone(ast)
    assert.equal(toHTML(ast), "<div>&lt;<span>A &amp; B</span>{&quot;value&quot;:1}</div>")
    assert.deepEqual(ast, before)
    assert.equal(
      toHTML([["one", [null, { tag: "b", props: {}, children: ["two"] }]]]),
      "one<b>two</b>",
    )
  })

  it("preserves ordinary nodes while expanding only explicitly spread children", () => {
    const ast = parseStaticDocument(
      'div { section(title="kept") { "one" }; ...section(title="discarded") { "two" }; ["List", "three"] }',
    )
    assert.equal(toHTML(ast), '<div><section title="kept">one</section>twothree</div>')
  })

  it("treats nested Lists like spread children in pretty output and scripts", () => {
    const nested = parseStaticDocument('div { ["List", ["List", p { "one" }], p { "two" }] }')
    const spread = parseStaticDocument('div { p { "one" }; p { "two" } }')
    assert.equal(toHTML(nested, { pretty: true }), toHTML(spread, { pretty: true }))
    assert.equal(
      toHTML(parseStaticDocument('script { ["List", ["List", "if (a < b) "], "run()"] }')),
      "<script>if (a < b) run()</script>",
    )
  })

  it("renders root Lists and scalar attribute Lists and rejects List props", () => {
    assert.equal(
      toHTML(parseStaticDocument('["List", p { "one" }, p { "two" }]')),
      "<p>one</p><p>two</p>",
    )
    assert.equal(
      toHTML(parseStaticDocument('p(class=["List", "a", "b"]) {}')),
      '<p class="a b"></p>',
    )
    assert.throws(() => toHTML(parseStaticDocument("List(a=1) {}")), /props-free List/)
    assert.throws(
      () => toHTML(parseStaticDocument('p(class=["List", p {}]) {}')),
      /scalar children/,
    )
  })

  it("renders a List block returned by a conditional as multiple nodes", () => {
    const branch = evaluate(
      parse(`if true {
  List {
    h2 { "Title" };
    p { "Excerpt" };
    a(href="/") { "Read" }
  }
}`),
    )
    assert.equal(toHTML(branch), '<h2>Title</h2><p>Excerpt</p><a href="/">Read</a>')
  })

  it("renders markup nodes with decoded text and HTML void semantics", () => {
    const source =
      '<article><p title="A &amp; B">Hello <strong>Matra</strong> &lt;3</p><img src="image.png" /></article>'
    assert.equal(
      toHTML(parseStaticDocument(source)),
      '<article><p title="A &amp; B">Hello <strong>Matra</strong> &lt;3</p><img src="image.png"></article>',
    )
  })

  it("renders class shorthand through the existing node semantics", () => {
    assert.equal(
      toHTML(
        parseStaticDocument(
          '<a.matra-button.primary.matra-button href="/spec/" class="ignored">Read the spec</a>',
        ),
      ),
      '<a href="/spec/" class="matra-button primary">Read the spec</a>',
    )
    assert.equal(toHTML(parseStaticDocument("<hr.divider />")), '<hr class="divider">')
  })

  it("preserves the card AST and output after markup refinement", () => {
    const source = `article.matra-frame {
  <p.eyebrow>MATRA</p>
  <h2>Structure first.</h2>
  <p>Edit this source and watch it render.</p>
  <a.matra-button href="/spec/">Read the spec</a>
  <hr />
}`
    const previous = `article.matra-frame {
  p.eyebrow { "MATRA" }
  h2 { "Structure first." }
  p { "Edit this source and watch it render." }
  a.matra-button(href="/spec/") { "Read the spec" }
  hr {}
}`
    assert.deepEqual(parseStaticDocument(source), parseStaticDocument(previous))
    for (const options of [{}, { pretty: true }, { basePath: "/website/" }]) {
      assert.equal(
        toHTML(parseStaticDocument(source), options),
        toHTML(parseStaticDocument(previous), options),
      )
    }
  })

  it("preserves inline script content", () => {
    assert.equal(
      toHTML(parseStaticDocument('script { "window.dataLayer = window.dataLayer || [];" }')),
      "<script>window.dataLayer = window.dataLayer || [];</script>",
    )
  })

  it("pretty-prints element structure without changing code content", () => {
    const ast = {
      tag: "html",
      props: {},
      children: [
        {
          tag: "body",
          props: {},
          children: [
            {
              tag: "main",
              props: {},
              children: [
                {
                  tag: "pre",
                  props: {},
                  children: [{ tag: "code", props: {}, children: ["one\ntwo"] }],
                },
              ],
            },
          ],
        },
      ],
    }
    assert.equal(
      toHTML(ast, { pretty: true }),
      "<html>\n" +
        "  <body>\n" +
        "    <main>\n" +
        "      <pre><code>one\ntwo</code></pre>\n" +
        "    </main>\n" +
        "  </body>\n" +
        "</html>",
    )
  })

  it("prefixes site-root links for static deployments", () => {
    const ast = [
      parseStaticDocument('a(href="/docs/") { "Docs" }'),
      parseStaticDocument('img(src="/image.svg") {}'),
      parseStaticDocument('a(href="https://example.com/") { "External" }'),
      parseStaticDocument('img(src="//cdn.example.com/image.svg") {}'),
    ]
    assert.equal(
      toHTML(ast, { basePath: "/website/" }),
      '<a href="/website/docs/">Docs</a><img src="/website/image.svg"><a href="https://example.com/">External</a><img src="//cdn.example.com/image.svg">',
    )
  })
})

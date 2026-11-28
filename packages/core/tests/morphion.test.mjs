import assert from "node:assert/strict"
import { describe, it } from "node:test"
import core, {
  astToMatraJSON,
  astToMorphion,
  equalDocumentMorphions,
  findDocumentMorphionNodes,
  getDocumentMorphionPart,
  getDocumentMorphionPartAtPath,
  getMorphionValue,
  hasDocumentMorphionPart,
  hasDocumentMorphionPartAtPath,
  mapDocumentMorphionNodes,
  morphionToAST,
  replaceDocumentMorphionPartAtPath,
  replaceMorphionValue,
} from "../dist/index.js"

describe("文書nodeとモーフィオンの対応", () => {
  it("指数0にtag、1からchildren、文字列にpropsを対応させる", () => {
    const ast = { tag: "p", props: { class: "lead", 0: "property zero" }, children: ["Hello", 0] }
    const expected = [
      { exponent: 0, val: "p" },
      { exponent: 1, val: "Hello" },
      { exponent: 2, val: 0 },
      { exponent: "0", val: "property zero" },
      { exponent: "class", val: "lead" },
    ]
    assert.deepEqual(astToMorphion(ast), expected)
    assert.deepEqual(morphionToAST([...expected].reverse()), ast)
    assert.equal(core.astToMorphion, astToMorphion)
    assert.equal(core.morphionToAST, morphionToAST)
  })

  it("ゼロ係数・空値・node・配列・mapを落とさずMatraJSONの意味を保存する", () => {
    const ast = {
      tag: "article",
      props: { empty: "", disabled: false, data: { items: [["p", {}, []], null] } },
      children: [0, false, null, "", [], {}, { tag: "p", props: {}, children: ["文書"] }],
    }
    assert.deepEqual(astToMatraJSON(morphionToAST(astToMorphion(ast))), astToMatraJSON(ast))
    assert.deepEqual(morphionToAST([{ exponent: 0, val: "empty" }]), {
      tag: "empty",
      props: {},
      children: [],
    })
  })

  it("property順序に依存せず、入出力を共有せず、nodeのpositionを除外する", () => {
    const position = {
      start: { offset: 0, line: 1, column: 1 },
      end: { offset: 1, line: 1, column: 2 },
    }
    const ast = {
      tag: "p",
      props: { z: { list: [1] }, A: 0, a: 2 },
      children: [{ tag: "b", props: {}, children: ["text"], position }],
      position,
    }
    const terms = astToMorphion(ast)
    assert.deepEqual(
      terms.map(term => term.exponent),
      [0, 1, "A", "a", "z"],
    )
    const decoded = morphionToAST(terms)
    assert.equal(decoded.position, undefined)
    assert.equal(decoded.children[0].position, undefined)
    decoded.props.z.list.push(2)
    decoded.children[0].children[0] = "changed"
    assert.deepEqual(ast.props.z.list, [1])
    assert.deepEqual(terms.find(term => term.exponent === "z").val.list, [1])
    assert.equal(terms[1].val.children[0], "text")
  })

  it("特殊なproperty keyを通常のデータとして保持する", () => {
    const terms = [
      { exponent: 0, val: "p" },
      { exponent: "__proto__", val: { answer: 42 } },
      { exponent: "", val: null },
    ]
    const ast = morphionToAST(terms)
    assert.equal(Object.hasOwn(ast.props, "__proto__"), true)
    assert.deepEqual(Object.getOwnPropertyDescriptor(ast.props, "__proto__").value, { answer: 42 })
    assert.equal(Object.getPrototypeOf(ast.props), Object.prototype)
    assert.deepEqual(
      astToMorphion(ast).map(term => term.exponent),
      [0, "", "__proto__"],
    )
  })

  it("重複・欠番・不正なtagと指数を黙って修復しない", () => {
    const tag = { exponent: 0, val: "p" }
    for (const terms of [
      [],
      [tag, tag],
      [tag, { exponent: "x", val: 1 }, { exponent: "x", val: 2 }],
      [tag, { exponent: 2, val: "gap" }],
      [{ exponent: 0, val: 1 }],
      ...[-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, {}, []].map(exponent => [
        tag,
        { exponent, val: 1 },
      ]),
    ])
      assert.throws(() => morphionToAST(terms), TypeError)
  })

  it("非JSON値と循環を両方向で拒否する", () => {
    const cycle = {}
    cycle.self = cycle
    for (const val of [undefined, 1n, Infinity, () => 1, new Date(), [undefined], cycle]) {
      assert.throws(() => astToMorphion({ tag: "p", props: {}, children: [val] }), TypeError)
      assert.throws(
        () =>
          morphionToAST([
            { exponent: 0, val: "p" },
            { exponent: 1, val },
          ]),
        TypeError,
      )
    }
  })

  it("指数で係数を取得・置換し、空値と数値・文字列の指数を区別する", () => {
    const terms = astToMorphion({
      tag: "p",
      props: { 0: null, active: false },
      children: [0, { tag: "b", props: {}, children: ["text"] }],
    })
    assert.equal(getMorphionValue(terms, 0), "p")
    assert.equal(getMorphionValue(terms, "0"), null)
    assert.equal(getMorphionValue(terms, 1), 0)
    assert.equal(getMorphionValue(terms, "active"), false)

    const child = getMorphionValue(terms, 2)
    child.children[0] = "changed"
    const replacement = { tag: "i", props: {}, children: ["new"] }
    const updated = replaceMorphionValue([...terms].reverse(), 2, replacement)
    replacement.children[0] = "changed"
    assert.deepEqual(getMorphionValue(terms, 2).children, ["text"])
    assert.deepEqual(getMorphionValue(updated, 2).children, ["new"])
    assert.deepEqual(
      updated.map(term => term.exponent),
      [0, 1, 2, "0", "active"],
    )
    assert.equal(core.getMorphionValue, getMorphionValue)
    assert.equal(core.replaceMorphionValue, replaceMorphionValue)
  })

  it("存在しない指数、不正な入力、tagの不正な置換を拒否する", () => {
    const terms = astToMorphion({ tag: "p", props: {}, children: [0] })
    assert.throws(() => getMorphionValue(terms, 2), RangeError)
    assert.throws(() => replaceMorphionValue(terms, "missing", 1), RangeError)
    assert.throws(() => getMorphionValue(terms, -1), TypeError)
    assert.throws(() => replaceMorphionValue(terms, 0, 1), TypeError)
    assert.throws(() => getMorphionValue([...terms, terms[0]], 1), TypeError)
    assert.throws(() => replaceMorphionValue(terms, 1, Infinity), TypeError)
  })

  it("文書nodeのパート取得はMorphionの取得と同じ値とcopyを返す", () => {
    const node = {
      tag: "p",
      props: { tag: "property", 0: null },
      children: [{ tag: "b", props: {}, children: ["text"] }],
    }
    const terms = astToMorphion(node)
    for (const exponent of [0, "0", "tag", 1]) {
      assert.deepEqual(getDocumentMorphionPart(node, exponent), getMorphionValue(terms, exponent))
    }
    const child = getDocumentMorphionPart(node, 1)
    child.children[0] = "changed"
    assert.deepEqual(node.children[0].children, ["text"])
    assert.throws(() => getDocumentMorphionPart(node, "missing"), RangeError)
    assert.throws(() => getDocumentMorphionPart(node, -1), TypeError)
    assert.throws(() => getDocumentMorphionPart({}, 0), TypeError)
  })

  it("空値を持つパートと存在しないパートを区別する", () => {
    const node = {
      tag: "p",
      props: Object.fromEntries([
        ["0", null],
        ["empty", ""],
        ["disabled", false],
        ["__proto__", 0],
      ]),
      children: [0, false, null, ""],
    }
    for (const exponent of [0, "0", 1, 2, 3, 4, "empty", "disabled", "__proto__"]) {
      assert.equal(hasDocumentMorphionPart(node, exponent), true)
    }
    for (const exponent of [5, "1", "missing", "constructor"]) {
      assert.equal(hasDocumentMorphionPart(node, exponent), false)
    }
    assert.equal(hasDocumentMorphionPart({ tag: "p", props: {}, children: [] }, "0"), false)
    assert.equal(core.hasDocumentMorphionPart, hasDocumentMorphionPart)
  })

  it("存在確認では不正な指数とnodeを拒否する", () => {
    const node = { tag: "p", props: {}, children: [] }
    for (const exponent of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null, {}, []]) {
      assert.throws(() => hasDocumentMorphionPart(node, exponent), TypeError)
    }
    assert.throws(() => hasDocumentMorphionPart({}, 0), TypeError)
    assert.throws(
      () =>
        hasDocumentMorphionPart({ tag: "p", props: { bad: Infinity }, children: [] }, "missing"),
      TypeError,
    )
    const cycle = {}
    cycle.self = cycle
    assert.throws(
      () => hasDocumentMorphionPart({ tag: "p", props: { cycle }, children: [] }, 0),
      TypeError,
    )
  })

  it("文書Morphionを項順やmapのkey順によらず構造的に比較する", () => {
    const position = {
      start: { offset: 0, line: 1, column: 1 },
      end: { offset: 1, line: 1, column: 2 },
    }
    const left = astToMorphion({
      tag: "p",
      props: { 0: null, data: { a: 1, b: [false, -0] }, empty: "" },
      children: [{ tag: "b", props: { a: 1, b: 2 }, children: ["text"], position }, 0],
    })
    const right = astToMorphion({
      tag: "p",
      props: { empty: "", data: { b: [false, 0], a: 1 }, 0: null },
      children: [{ tag: "b", props: { b: 2, a: 1 }, children: ["text"] }, -0],
    }).reverse()
    left.find(term => term.exponent === 1).val.position = position
    const before = structuredClone([left, right])
    assert.equal(equalDocumentMorphions(left, right), true)
    assert.deepEqual([left, right], before)
    assert.equal(core.equalDocumentMorphions, equalDocumentMorphions)
  })

  it("欠けた項、異なる指数・値・順序や通常map内のnode形状データを区別する", () => {
    const make = (props = {}, children = []) => astToMorphion({ tag: "p", props, children })
    const nodeLike = { tag: "b", props: {}, children: [], position: "metadata" }
    for (const [left, right] of [
      [make({ value: null }), make()],
      [make({ value: false }), make({ value: 0 })],
      [make({ 0: "value" }), make({}, ["value"])],
      [make({}, [1, 2]), make({}, [2, 1])],
      [make({ data: [1, 2] }), make({ data: [2, 1] })],
      [make({ data: { a: 1 } }), make({ data: { b: 1 } })],
      [make({ data: Object.fromEntries([["__proto__", 1]]) }), make({ data: { constructor: 1 } })],
      [make({ data: [nodeLike] }), make({ data: [{ tag: "b", props: {}, children: [] }] })],
      [
        make({ data: { item: nodeLike } }),
        make({ data: { item: { tag: "b", props: {}, children: [] } } }),
      ],
    ]) {
      assert.equal(equalDocumentMorphions(left, right), false)
      assert.equal(equalDocumentMorphions(right, left), false)
    }
  })

  it("比較前に両方のMorphionを検証する", () => {
    const valid = astToMorphion({ tag: "p", props: {}, children: [] })
    const invalid = [
      [],
      [
        { exponent: 0, val: "p" },
        { exponent: 0, val: "p" },
      ],
      [
        { exponent: 0, val: "p" },
        { exponent: 2, val: 0 },
      ],
      [
        { exponent: 0, val: "p" },
        { exponent: 1, val: Infinity },
      ],
    ]
    for (const terms of invalid) {
      assert.throws(() => equalDocumentMorphions(terms, valid), TypeError)
      assert.throws(() => equalDocumentMorphions(valid, terms), TypeError)
      assert.throws(() => equalDocumentMorphions(terms, terms), TypeError)
    }
  })

  it("検索結果のpathを含む指数列でパートを取得し、値を共有しない", () => {
    const node = {
      tag: "root",
      props: { 0: null, section: { tag: "section", props: { title: "Hi" }, children: ["text"] } },
      children: [{ tag: "p", props: { title: "Hello" }, children: ["child"] }],
      position: {
        start: { offset: 0, line: 1, column: 1 },
        end: { offset: 1, line: 1, column: 2 },
      },
    }
    const matches = findDocumentMorphionNodes(astToMorphion(node), () => true)
    for (const match of matches) {
      assert.deepEqual(getDocumentMorphionPartAtPath(node, match.path), match.node)
    }
    assert.equal(getDocumentMorphionPartAtPath(node, [0]), "root")
    assert.equal(getDocumentMorphionPartAtPath(node, ["0"]), null)
    assert.equal(getDocumentMorphionPartAtPath(node, [1, "title"]), "Hello")
    assert.equal(getDocumentMorphionPartAtPath(node, ["section", 1]), "text")
    const copy = getDocumentMorphionPartAtPath(node, [])
    const child = getDocumentMorphionPartAtPath(node, [1])
    assert.equal(copy.position, undefined)
    copy.children[0].children[0] = "changed"
    child.children[0] = "changed"
    assert.equal(node.children[0].children[0], "child")
    assert.equal(core.getDocumentMorphionPartAtPath, getDocumentMorphionPartAtPath)
  })

  it("pathでroot・入れ子・空値の存在を確認し、欠けたパートと区別する", () => {
    const node = {
      tag: "root",
      props: Object.fromEntries([
        ["0", null],
        ["__proto__", { tag: "p", props: { empty: "", disabled: false }, children: [0] }],
      ]),
      children: [{ tag: "child", props: {}, children: [null] }],
    }
    const before = structuredClone(node)
    for (const path of [
      [],
      [0],
      ["0"],
      [1],
      [1, 0],
      [1, 1],
      ["__proto__", "empty"],
      ["__proto__", "disabled"],
      ["__proto__", 1],
    ]) {
      assert.equal(hasDocumentMorphionPartAtPath(node, path), true)
    }
    for (const path of [
      [2],
      ["missing"],
      ["missing", "deeper"],
      [1, 2],
      ["__proto__", "constructor"],
    ]) {
      assert.equal(hasDocumentMorphionPartAtPath(node, path), false)
    }
    for (const match of findDocumentMorphionNodes(astToMorphion(node), () => true)) {
      assert.equal(hasDocumentMorphionPartAtPath(node, match.path), true)
    }
    assert.deepEqual(node, before)
    assert.equal(core.hasDocumentMorphionPartAtPath, hasDocumentMorphionPartAtPath)
  })

  it("path存在確認は不正なnode・pathと途中の非nodeを拒否する", () => {
    const node = {
      tag: "root",
      props: { list: [{ tag: "p", props: {}, children: [] }], map: { value: 1 } },
      children: [false, null],
    }
    const sparsePath = []
    sparsePath.length = 1
    for (const path of [
      null,
      "1",
      [-1],
      [0.5],
      [NaN],
      [Number.MAX_SAFE_INTEGER + 1],
      [null],
      sparsePath,
      ["missing", -1],
    ]) {
      assert.throws(() => hasDocumentMorphionPartAtPath(node, path), TypeError)
    }
    for (const path of [
      [0, 0],
      [1, 0],
      [2, 0],
      ["list", 0],
      ["map", "value"],
    ]) {
      assert.throws(() => hasDocumentMorphionPartAtPath(node, path), TypeError)
    }
    assert.throws(() => hasDocumentMorphionPartAtPath({}, []), TypeError)
    assert.throws(
      () =>
        hasDocumentMorphionPartAtPath({ tag: "p", props: { invalid: Infinity }, children: [] }, [
          "missing",
        ]),
      TypeError,
    )
    const cycle = {}
    cycle.self = cycle
    assert.throws(
      () => hasDocumentMorphionPartAtPath({ tag: "p", props: { cycle }, children: [] }, []),
      TypeError,
    )
  })

  it("既存パートとrootを置換し、入力・置換値・結果を共有しない", () => {
    const node = {
      tag: "root",
      props: Object.fromEntries([["__proto__", { tag: "b", props: {}, children: ["old"] }]]),
      children: [{ tag: "p", props: { title: "old" }, children: ["child"] }],
    }
    const value = { tag: "i", props: { label: "new" }, children: ["value"] }
    const updated = replaceDocumentMorphionPartAtPath(node, [1, "title"], value)
    const special = replaceDocumentMorphionPartAtPath(node, ["__proto__", 0], "strong")
    const replacedRoot = replaceDocumentMorphionPartAtPath(node, [], value)
    const replacedChild = replaceDocumentMorphionPartAtPath(node, [1, 1], false)
    value.children[0] = "modified"
    updated.children[0].props.title.children[0] = "updated"
    assert.equal(node.children[0].props.title, "old")
    assert.equal(replacedRoot.children[0], "value")
    assert.equal(replacedChild.children[0].children[0], false)
    assert.equal(node.children[0].children[0], "child")
    assert.equal(Object.getOwnPropertyDescriptor(special.props, "__proto__").value.tag, "strong")
    assert.equal(Object.getOwnPropertyDescriptor(node.props, "__proto__").value.tag, "b")
    assert.equal(Object.getPrototypeOf(special.props), Object.prototype)
    assert.equal(core.replaceDocumentMorphionPartAtPath, replaceDocumentMorphionPartAtPath)
  })

  it("不正なpath・中間値・置換値と存在しないパートを拒否する", () => {
    const node = {
      tag: "root",
      props: { list: [{ tag: "p", props: {}, children: [] }], map: { nested: "value" } },
      children: [null, { tag: "p", props: {}, children: [] }],
    }
    const sparsePath = []
    sparsePath.length = 1
    for (const path of [
      null,
      "1",
      [-1],
      [1.5],
      [Number.MAX_SAFE_INTEGER + 1],
      [null],
      sparsePath,
    ]) {
      assert.throws(() => getDocumentMorphionPartAtPath(node, path), TypeError)
      assert.throws(() => replaceDocumentMorphionPartAtPath(node, path, "value"), TypeError)
    }
    for (const path of [[3], ["missing"], [2, "missing"]]) {
      assert.throws(() => getDocumentMorphionPartAtPath(node, path), RangeError)
      assert.throws(() => replaceDocumentMorphionPartAtPath(node, path, "value"), RangeError)
    }
    for (const path of [
      [1, 0],
      [0, 0],
      ["list", 0],
      ["map", "nested"],
    ]) {
      assert.throws(() => getDocumentMorphionPartAtPath(node, path), TypeError)
      assert.throws(() => replaceDocumentMorphionPartAtPath(node, path, "value"), TypeError)
    }
    assert.throws(() => getDocumentMorphionPartAtPath({}, []), TypeError)
    assert.throws(() => replaceDocumentMorphionPartAtPath({}, [], node), TypeError)
    assert.throws(() => replaceDocumentMorphionPartAtPath(node, [], null), TypeError)
    assert.throws(() => replaceDocumentMorphionPartAtPath(node, [2, 0], 42), TypeError)
    assert.throws(() => replaceDocumentMorphionPartAtPath(node, [1], Infinity), TypeError)
    const cycle = {}
    cycle.self = cycle
    assert.throws(() => replaceDocumentMorphionPartAtPath(node, [1], cycle), TypeError)
    assert.throws(
      () => getDocumentMorphionPartAtPath({ tag: "p", props: { cycle }, children: [] }, []),
      TypeError,
    )
    assert.deepEqual(node.children[0], null)
  })

  it("root・children・propsのnodeを指数pathと深さ優先順で検索する", () => {
    const node = tag => ({ tag, props: {}, children: [] })
    const terms = astToMorphion({
      tag: "root",
      props: {
        z: node("z"),
        a: node("a"),
        0: node("property-zero"),
        data: [node("inside-array")],
        map: { nested: node("inside-map") },
      },
      children: [0, { tag: "child", props: {}, children: [node("grandchild")] }],
    })
    const matches = findDocumentMorphionNodes(terms, () => true)
    assert.deepEqual(
      matches.map(({ node, path }) => [node.tag, path]),
      [
        ["root", []],
        ["child", [2]],
        ["grandchild", [2, 1]],
        ["property-zero", ["0"]],
        ["a", ["a"]],
        ["z", ["z"]],
      ],
    )
    assert.deepEqual(
      findDocumentMorphionNodes(terms, node => node.tag === "missing"),
      [],
    )
    assert.equal(core.findDocumentMorphionNodes, findDocumentMorphionNodes)
  })

  it("predicateと結果の変更を入力・走査・他の結果に共有しない", () => {
    const terms = astToMorphion({
      tag: "root",
      props: {},
      children: [{ tag: "child", props: {}, children: ["original"] }],
    })
    const matches = findDocumentMorphionNodes(terms, (node, path) => {
      node.tag = "changed"
      path.push("changed")
      return true
    })
    assert.deepEqual(
      matches.map(({ node, path }) => [node.tag, path]),
      [
        ["root", []],
        ["child", [1]],
      ],
    )
    matches[0].node.children[0].children[0] = "changed"
    matches[0].path.push("changed")
    assert.deepEqual(matches[1].node.children, ["original"])
    assert.deepEqual(getMorphionValue(terms, 1).children, ["original"])
  })

  it("childrenとpropsを子から親へ走査し、変換済みの子を親へ渡す", () => {
    const leaf = tag => ({ tag, props: {}, children: [] })
    const input = {
      tag: "root",
      props: {
        z: leaf("z"),
        a: leaf("a"),
        0: leaf("zero"),
        data: [leaf("inside-array")],
        map: { nested: leaf("inside-map") },
      },
      children: [0, { tag: "branch", props: {}, children: [leaf("child")] }],
    }
    const before = structuredClone(input)
    const visited = []
    const transformed = []
    const output = mapDocumentMorphionNodes(
      input,
      (node, path) => {
        const tag = node.tag
        visited.push([tag, [...path]])
        if (tag === "branch") assert.equal(node.children[0].tag, "child!")
        if (tag === "root") assert.equal(node.children[1].tag, "branch!")
        node.tag = "predicate mutation"
        path.push("predicate mutation")
        return tag !== "a"
      },
      (node, path) => {
        transformed.push([node.tag, [...path]])
        if (node.tag === "child") node.children.push(leaf("inserted"))
        node.tag += "!"
        path.push("transform mutation")
        return node
      },
    )
    assert.deepEqual(visited, [
      ["child", [2, 1]],
      ["branch", [2]],
      ["zero", ["0"]],
      ["a", ["a"]],
      ["z", ["z"]],
      ["root", []],
    ])
    assert.deepEqual(transformed, [
      ["child", [2, 1]],
      ["branch", [2]],
      ["zero", ["0"]],
      ["z", ["z"]],
      ["root", []],
    ])
    assert.equal(output.tag, "root!")
    assert.equal(output.props.a.tag, "a")
    assert.equal(output.children[1].children[0].children[0].tag, "inserted")
    assert.equal(output.props.data[0].tag, "inside-array")
    assert.equal(output.props.map.nested.tag, "inside-map")
    assert.deepEqual(input, before)
    assert.equal(core.mapDocumentMorphionNodes, mapDocumentMorphionNodes)
  })

  it("callbackに渡す値と返却値を入力や独立した結果と共有しない", () => {
    const input = {
      tag: "root",
      props: Object.fromEntries([["__proto__", { tag: "p", props: {}, children: ["property"] }]]),
      children: [{ tag: "p", props: {}, children: ["old"] }],
    }
    const replacement = { tag: "b", props: {}, children: ["new"] }
    const candidates = []
    const output = mapDocumentMorphionNodes(
      input,
      node => node.tag === "p",
      node => {
        candidates.push(node)
        return replacement
      },
    )
    const unchanged = mapDocumentMorphionNodes(
      input,
      () => false,
      () => {
        throw new Error("not selected")
      },
    )
    replacement.children[0] = "changed"
    candidates[0].children[0] = "changed"
    unchanged.children[0].children[0] = "changed"
    assert.equal(output.children[0].children[0], "new")
    output.children[0].children[0] = "independent"
    assert.equal(
      Object.getOwnPropertyDescriptor(output.props, "__proto__").value.children[0],
      "new",
    )
    assert.equal(Object.getPrototypeOf(output.props), Object.prototype)
    assert.equal(input.children[0].children[0], "old")
  })

  it("不正な入力とcallbackの戻り値を拒否し、callbackのerrorを伝える", () => {
    const node = { tag: "p", props: {}, children: [] }
    const error = new Error("callback error")
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          {},
          () => true,
          value => value,
        ),
      TypeError,
    )
    assert.throws(() => mapDocumentMorphionNodes(node, null, value => value), TypeError)
    assert.throws(() => mapDocumentMorphionNodes(node, () => true, null), TypeError)
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          node,
          () => 1,
          value => value,
        ),
      TypeError,
    )
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          node,
          () => true,
          () => null,
        ),
      TypeError,
    )
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          node,
          () => true,
          () => ({ tag: "p", props: {}, children: [Infinity] }),
        ),
      TypeError,
    )
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          node,
          () => {
            throw error
          },
          value => value,
        ),
      caught => caught === error,
    )
    assert.throws(
      () =>
        mapDocumentMorphionNodes(
          node,
          () => true,
          () => {
            throw error
          },
        ),
      caught => caught === error,
    )
  })

  it("不正な検索入力やpredicateを拒否し、predicateのerrorを伝える", () => {
    const terms = astToMorphion({ tag: "p", props: {}, children: [] })
    const error = new Error("predicate error")
    assert.throws(() => findDocumentMorphionNodes([], () => true), TypeError)
    assert.throws(() => findDocumentMorphionNodes(terms, null), TypeError)
    assert.throws(() => findDocumentMorphionNodes(terms, () => 1), TypeError)
    assert.throws(
      () =>
        findDocumentMorphionNodes(terms, () => {
          throw error
        }),
      caught => caught === error,
    )
  })
})

# Matra Core

[English](./README.md) | [日本語](./README.ja.md)

Matra Coreは、ソースの構文解析と評価、およびHTML・Math・Graphicsで共有する
ドメイン非依存な文書ツリーを提供します。HTMLやSVGの出力規則は各domain packageに置きます。

## v0.3のソースと文書ツリー

公開`parse(source)`は、文と式からなる`MatraModule`を返します。
renderer用の`MatraAST`やMatraJSONを直接返すAPIではありません。
文法と評価の正本は[Core 0.5.0のGrammar v0.3](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/grammar.ja.md)です。

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"

const module = parse(`
let title = "Matra"
article {
  h1 { title }
  <p.lead>Hello <strong>Matra</strong>!</p>
}
`)
const ast = staticValueToAST(evaluateStatic(module))
```

`evaluateStatic()`は静的な値・参照・ノードを取得します。関数呼び出し、演算、制御構文など、
実行が必要な式は`EvaluationRequiredError`で拒否します。
明示的に実行する場合は`evaluate(module)`を使います。
JavaScriptとの値・関数の連携には別途[文芸的プログラミングのhost](../../spec/literate-modules.ja.md)を使います。

```ts
import { evaluate, parse, staticValueToAST } from "@matra/core"

const ast = staticValueToAST(evaluate(parse(`
fn double(n) { return n * 2 }
ul {
  ...for (n in ["List", 1, 2, 3]) { li { double(n) } }
}
`)))
```

ノード構築は`circle(cx=10, cy=20, r=5) {}`のように本文の`{}`を付けます。
`Sin(x)`は関数呼び出しであり、文書ノードの構築とは区別します。
文法エラーは`ProgramSyntaxError`で、メッセージにsource offsetを含みます。
現在の`parse()`は`locations`・`sourceId`オプションや`parseWith()`を提供しません。

## Browser entrypoint

Browser applicationでは、Node.jsのfile loaderを読み込まない部分API
`@matra/core/browser`を利用できます。Matraのparse、静的または明示的な文書評価、
document ASTへの変換を提供します。HTMLには`@matra/html`などのdomain rendererを組み合わせます。

```js
import { evaluate, parse, staticValueToAST } from "@matra/core/browser"
import { toHTML } from "@matra/html"

const ast = staticValueToAST(evaluate(parse('article { h1 { "Hello" } }')))
const html = toHTML(ast)
```

`loadMatra()`、Node.js向けliterate API、JavaScript module loaderは含みません。
Matraの評価は同期的にcontrol flowを実行します。UIの応答性が必要な場合はWorkerを利用してください。
信頼できないprogramに対する汎用sandboxではありません。

非同期parserを利用できるapplicationでは、`@matra/core/browser-async`を選択できます。
同じexportと文法を提供しますが、`parse()`はPromiseを返します。

```js
import { evaluate, parse, staticValueToAST } from "@matra/core/browser-async"

const ast = staticValueToAST(evaluate(await parse('article { "Hello" }')))
```

JavaScriptの`nodejs(...)` blockに到達した場合だけAcornを読み込み、同期entryと同じ
tokenizerを使って先頭からparseし直します。moduleの読み込みエラーはPromiseをrejectし、
文法エラーの型とメッセージは変わりません。Acornを別ファイルに分けるには、
bundlerでdynamic importとESM code splittingを有効にする必要があります。
分割しなければ初期bundleに含まれる場合があります。Workerではmodule Workerを使用し、
生成されたすべてのchunkを配信してください。tokenizerが必要な場合はそのchunkも
ダウンロードされるため、分割しても総容量は減らず、サイト固有の予算達成も保証しません。
Coreの回帰testはesbuildでminifyしたCoreのみの例を計測し、applicationやWorker全体は計測しません。

## モーフィオン文書モデル

文書nodeを指数と係数`val`の有限項として表します。
指数0はtag、正整数nはchildren[n - 1]、文字列keyはprops[key]です。

```ts
import { astToMorphion, getMorphionValue, morphionToAST, replaceMorphionValue } from "@matra/core"

const terms = astToMorphion({ tag: "p", props: { class: "lead" }, children: ["Hello"] })
// [{ exponent: 0, val: "p" }, { exponent: 1, val: "Hello" },
//  { exponent: "class", val: "lead" }]
const ast = morphionToAST(terms)
getMorphionValue(terms, "class") // "lead"
const updated = replaceMorphionValue(terms, 1, "World")
```

両方向でcopyし、nodeのpositionを除外します。係数0も文書の値として保持します。
取得と置換も入力を変更せず、値をcopyします。置換は既存の指数のみを対象にし、
存在しない指数には`RangeError`、不正な値には`TypeError`を返します。
係数内の子nodeは文書ASTで保持するnode単位の対応です。
[Data Model](../../spec/data-model.ja.md#モーフィオンとの対応)が契約を定めます。
数式展開用の`@matra/math-compute-engine`の`MorphionForm`とは区別します。

`getDocumentMorphionPart(ast, exponent)`は文書nodeからMorphion指数のパートを取得します。
Matra Programではtagやpropsに関係なく、`obj[0]`が最初のchildです。
`Morphion.get/has/with`を使うと、Listを含むどのnodeもMorphion指数で取得・確認・置換でき、
`Morphion.get(obj, 0)`はtagを返します。`obj["title"]`と`obj.title`はpropertyを返し、
`obj.tag`・`obj.props`・`obj.children`も同名propertyを返します。
列は`["List", ...elements]`または通常のconstructor `List(...)`で構築し、
`length(obj)`・`for`・child展開も任意のnodeのchildrenを扱います。詳細は
[Core 0.5.0の文法](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/grammar.ja.md#文書nodeのパート参照)を参照してください。

`hasDocumentMorphionPart(ast, exponent)`はパートの存在を確認します。`null`や
`false`などの値を持つパートも存在すると判定し、不正なnode・指数は`TypeError`で拒否します。

```ts
import { hasDocumentMorphionPart } from "@matra/core"

hasDocumentMorphionPart(ast, "class") // true
hasDocumentMorphionPart(ast, "missing") // false
```

`equalDocumentMorphions(left, right)`は文書Morphionの構造的等価性を判定します。
項やmapのkeyの順序、nodeのpositionは比較せず、子の順序や値の型は区別します。
不正な入力は`TypeError`で拒否します。

```ts
import { equalDocumentMorphions } from "@matra/core"

equalDocumentMorphions(terms, [...terms].reverse()) // true
```

`findDocumentMorphionNodes(terms, predicate)`は条件に合う文書nodeを検索し、
`{ node, path }`の配列を返します。pathはrootからの指数列です。rootを含めて深さ優先で
children、次にpropsを走査しますが、配列・map内部はたどりません。predicateと結果はcopyを
受け取り、入力は変更しません。predicateはbooleanを返す必要があります。

```ts
import { findDocumentMorphionNodes } from "@matra/core"

const matches = findDocumentMorphionNodes(terms, node => node.tag === "p")
// [{ node: { tag: "p", props: { class: "lead" }, children: ["Hello"] }, path: [] }]
```

検索結果のpathは文書nodeからの取得・置換にも使えます。

```ts
import {
  getDocumentMorphionPartAtPath,
  hasDocumentMorphionPartAtPath,
  replaceDocumentMorphionPartAtPath,
} from "@matra/core"

getDocumentMorphionPartAtPath(ast, ["class"]) // "lead"
hasDocumentMorphionPartAtPath(ast, ["class"]) // true
hasDocumentMorphionPartAtPath(ast, ["missing"]) // false
const changed = replaceDocumentMorphionPartAtPath(ast, [1], "World")
```

空pathはrootを指し、存在確認は`true`を返し、置換時は新しい文書nodeを指定します。
途中の配列・mapはたどらず、存在しないパートには存在確認は`false`を返し、
取得・置換は`RangeError`を送出します。不正なpathや途中の非node値は`TypeError`です。
結果は入力・置換値と共有しません。詳細は[値の契約](../../spec/morphion-values.ja.md#文書パートのpath操作)を参照してください。

`mapDocumentMorphionNodes(ast, predicate, transform)`は文書nodeを子から親へ走査し、
条件に合うnodeを変換した新しいrootを返します。callbackには変換済みの子を含むnodeと
元のrootからのpathのcopyを渡します。配列・通常mapの内部はたどらず、
transformが追加したnodeも再走査しません。

```ts
import { mapDocumentMorphionNodes } from "@matra/core"

const mapped = mapDocumentMorphionNodes(
  ast,
  node => node.tag === "p",
  node => ({ ...node, tag: "paragraph" }),
)
```

callbackの戻り値などの契約は[値の契約](../../spec/morphion-values.ja.md#文書nodeの変換)を参照してください。

v0.xの破壊的な値表現の変更は[Core 0.5.0のMorphion移行ガイド](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/morphion-migration.ja.md)を参照してください。

## 2つの文書ツリー表現

評価結果の文書値を`staticValueToAST()`で変換すると、Visitor、Transformer、Renderer用の
オブジェクト形式のASTになります。

```ts
const ast = {
  tag: "article",
  props: { lang: "ja" },
  children: ["text", { tag: "p", props: {}, children: ["Hello"] }],
}
```

交換用MatraJSONは`[head, ...children]`です。headはtagのstringまたはtagからpropsへのobjectです。

```ts
[{ article: { lang: "ja" } }, "text", ["p", "Hello"]]
```

相互変換には`astToMatraJSON(ast)`と`matraJSONToAST(tuple)`を使います。
`visit()`と`transform()`もこの文書ASTを対象とし、`MatraModule`は受け取りません。
文書値の仕様は[Data Model](../../spec/data-model.ja.md)を参照してください。

## HTMLとSVG

```ts
import { evaluateStatic, parse, renderWith, staticValueToAST } from "@matra/core"
import { toHTML } from "@matra/html"

const ast = staticValueToAST(evaluateStatic(parse('<p.lead>Hello</p>')))
toHTML(ast)
// <p class="lead">Hello</p>
```

各domain packageの`MatraRenderer`は`renderWith(renderer, ast, options)`でも呼び出せます。
式を含むソースは先に評価してください。`evaluatePropExpressions(ast, evaluator)`は、
ホスト側で組み立てた文書ASTのproperty式を変換するための別の補助APIです。

## JSONMatraファイルファミリー

```text
.matra.json  = strict JSON-compatible Matra exchange format
.matra.js    = JavaScript-compatible Matra generation module
.jsonm       = experimental source placeholders
```

`loadMatra(path)`は`.matra.json`を`JSON.parse`で読み、`.matra.js`では信頼済みJavaScript
moduleのdefault exportを読みます。後者は任意のJavaScriptを実行します。
`.jsonm`は現状`matra.doc`と`matra.expr`のタグ付きsourceをplaceholderとして保持するだけで、
汎用JSON supersetのparserや評価器ではありません。

```js
import { matra, normalizeMatra } from "@matra/core"

export default matra.ast({
  tag: "article",
  props: {},
  children: ["Hello"],
})
```

`normalizeMatra()`と`matra.ast()`はホスト値を正規化する補助APIです。
これらの受理範囲は文書data modelの検証とは同一ではありません。交換・出力時には
JSON互換値を使い、rendererごとの入力条件を満たしてください。
`matra.doc`・`matra.expr`はソースを保持し、自動実行はしません。

## Markdown文書

`extractMatraMarkdown(markdown, { entry: "page.matra" })`は名前付きfenceからsourceを抽出します。
これはJavaScriptの依存解決・実行を行いません。抽出結果の`.source`を`parse()`へ渡します。
`extractMarkdownFences()`は名前付きfenceの一覧を返します。

### 実験的なNode.js向けliterate API

`@matra/core/experimental/literate`は文書のコンパイルと実行を提供します。Node.js 22/24を対象とし、
将来は独立packageへ分離予定です。通常のCore入口はNode.js固有のhostやcompilerを読み込みません。
文書化・テストされた公開APIですが、安定APIとしての互換性は保証しません。変更・移動時には移行手順を示します。

```js
import { readFile } from "node:fs/promises"
import { staticValueToAST } from "@matra/core"
import { buildLiterate, runLiterate } from "@matra/core/experimental/literate"
import { toHTML } from "@matra/html"

const markdown = await readFile("web-page.md", "utf8")
const bundle = await buildLiterate(markdown, { document: "web-page.md" })
const value = await runLiterate(bundle)
const html = toHTML(staticValueToAST(value))
```

文書先頭のYAML FrontMatterで`matra.entry`と省略可能な`matra.values`を指定します。
buildは文書コードを実行せず、runは実行結果の値を返します。通常の利用に中間ファイルは不要です。
値fenceの`.js.part`に加え、`.js` fenceは標準ESMのnamed exportまたはdefault-only exportを公開できます。
同文書内の相対static import/re-exportと、事前install済みnpm packageのimportに対応します。
依存は`runLiterate`の`moduleRoot`（省略時は`process.cwd()`）から解決し、自動installはしません。
直接のNode builtin import、dynamic import、循環依存、top-level awaitは未対応です。
標準moduleはNode.js process内で実行され、sandboxではありません。
信頼した文書だけを実行してください。Matra nodeは第一級実行時値ではなく、現状はplain dataとして渡ります。
Pythonの`.py` fenceは同梱Pyodide runtimeで実行します。各moduleは文字列のliteral list/tupleによる`__all__`を宣言し、
そこに列挙した名前をmodule pathの下に公開します。同一文書内のPython fenceと標準ライブラリをimportできます。
外部packageはFront Matterへpackage名だけを記述し、versionは依存準備時に自動解決します。
解決結果とSHA-256は文書ごとの`.matra/deps/`内のlockへ記録します。
localの`py3-none-any` wheelだけに対応し、build/run時にnetwork accessはありません。共通data valueと同期関数を境界越しに利用でき、
runごとに新しいruntimeを作ります。Pyodideはsecurity sandboxではありません。
関数・options・bundle・errorの型定義もサブパスから提供します。
`LiterateError`は`code`・`document`・`path`・`line`・利用可能な`cause`を持ちます。
bundleは`format: "matra-literate-1"`と`abi: "matra-value-1"`を持ち、JSON保存・復元が可能です。
ABIのない旧内部bundleは再buildしてください。

対応するcompiler Wasmとversion・SHA-256・ABIを記録したmanifestを同梱します。
導入後の利用にRust、checkout、compilerの追加downloadは不要です。
packageの開発・build・packにはRustが必要で、Stage 2/3のbyte一致を確認してWasmを生成します。
`pnpm test:literate:package`はcheckout外へのpack導入と、RustなしのAPI/CLI実行を検証します。
生成Wasmは配布物へ含めますが、ソース管理へは追加しません。

CLIも同じAPIを使います。

```sh
pnpm exec matra-literate build . web-page.md bundle.json
pnpm exec matra-literate run . bundle.json
```

信頼した文書・bundleだけを実行してください。OS sandboxやtimeoutは保証しません。
詳細は[公開API契約](../../spec/literate-modules.ja.md#v03の公開api配布契約)を参照してください。
compilerの再生成、checksum、release provenanceは
[配布手順](../../spec/literate-modules.ja.md#compilerの取得再生成とprovenance)を参照してください。

値と関数の公開を含めて実行する経路は[文芸的プログラミング](../../spec/literate-modules.ja.md)を
参照してください。検証用の[Webページ作例](../html/examples/web-page.md)は、
MarkdownからJavaScript連携・Wasm実行を経てHTMLを生成します。

## TypeScriptテンプレート

`matra`テンプレートはソース文字列を返します。通常の文字列挿入は引用・escapeし、
`matra.raw()`は信頼済みのソース断片をそのまま挿入します。

```ts
import { evaluateStatic, matra, parse, staticValueToAST } from "@matra/core"

const title = "Matra & Web"
const source = matra`article { h1 { ${title} } }`
const ast = staticValueToAST(evaluateStatic(parse(source)))
```

## 標準コレクション関数

`Range`は終端を含む数列、`Map`はJavaScript関数を適用する補助APIです。

```ts
import { Map, Range, evaluateStandard } from "@matra/core"

Map(value => Number(value) ** 2, Range(1, 4))
// [1, 4, 9, 16]
evaluateStandard({ tag: "Range", props: {}, children: [1, 4] })
// [1, 2, 3, 4]
```

`evaluateStandard()`は文書AST上の`Range`・`Map`・`Lambda`・`Var`と登録済み関数を扱います。
v0.3の`parse()`が返す`MatraModule`用の評価器ではありません。

## パッケージ構造

```text
src/
├── ast/        # 文書の型、相互変換、走査、変換
├── program.ts  # 同期parser entry
├── parser/     # 公開parse export、旧Peggy grammarの資産
├── jsonmatra.ts # ファイル入力とホスト値の補助API
├── markdown.ts # source fenceの抽出
├── render.ts   # renderer境界
└── standard.ts # 文書AST上の標準関数
```

現行`parse()`は`program-base.ts`を使用します。build時に再生成するPeggy parserは
現行公開parserではありません。生成ファイルを直接編集しないでください。

## ドキュメントの言語

英語文書は`name.md`、対応する日本語文書は`name.ja.md`とし、見出しとコード例を揃えます。

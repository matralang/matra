# Morphion nodeへの移行

[English](./morphion-migration.md) | [Data Model](./data-model.ja.md)

一般Matra ProgramとMatraJSONを対象とするv0.xの破壊的変更です。
native compiler source、数式MorphionForm、既存の`astToMorphion()`と
`morphionToAST()`の項配列形式は変更しません。

| 変更前 | 変更後 |
| --- | --- |
| 列としての`[1, 2]` | `["List", 1, 2]`、`List(1, 2)`、または`List { 1; 2 }` |
| 空の列としての`[]` | `List()`または`List {}` |
| 複数nodeを分岐から返す`if ready { [a, b] }` | `if ready { List { a; b } }` |
| JavaScript AST内の配列`children: [a, b]` | `astToMatraJSON()`で再帰的に`["List", a, b]`へ変換 |
| host functionが返すJavaScript配列`[a, b]` | 明示的な`{tag: "List", props: {}, children: [a, b]}`を返す |
| nodeの子数`node.length` | `length(node)` |
| 最初のchildを取得する`node[1]` | `node[0]` |
| tagを取得する`node[0]` | `Morphion.get(node, 0)` |
| `node.props.name` | `node.name`または`node["name"]` |
| 反復に使う`node.children` | List値を保持するか明示的に構築する |
| componentの空children引数`Card(props, [])` | `Card(props)`または`Card(title="x") { ... }` |
| nested arrayを子に含むHTML | propsなしListを再帰展開。Listのpropsは不可 |
| JSONの`["p", {"class": "lead"}, ["Hello"]]` | `[{"p": {"class": "lead"}}, "Hello"]` |

`tag`・`props`・`children`のドット参照も同名のpropを取得します。
すべてのnodeの`node[i]`は0始まりのchild参照ですが、Morphion指数は変更しません。
`Morphion.get`・`Morphion.has`・`Morphion.with`でList tagやchildを指数から操作できます。
`for`、child展開、`length(node)`は任意のnodeを受理し、forの結果はpropsなしListです。
完了反復がなくても空Listを返します。分岐から複数nodeを返す場合は、
`List { ... }`で囲みます。List bodyの式はnode bodyと同じ区切りを使い、関数引数のような
カンマは不要です。HTML rendererは子要素中のpropsなしListを再帰的に展開します。
`List`にpropsを指定するとHTML rendering errorになります。

`astToMatraJSON()`はJavaScript AST内の通常配列を再帰的にList nodeへ変換します。
一方、host functionがMatra Programへ直接返すJavaScript配列は自動でnodeになりません。
その結果を反復・`length()`・child展開に使う場合は、`{tag: "List", props: {}, children: values}`
のnodeを返してください。API境界ごとの入力形式を区別してください。
`List`と`Rational`はshadowingできる通常のconstructorであり、数式評価は行いません。

旧`[]`のエラーは`List()`を案内し、nodeの未定義`.length`は`length(value)`を案内します。
どちらも実行時診断です。現在の評価器は式のsource位置を保持しないため、エラーoffsetは表示しません。

影響する箇所は`spec/fixtures/grammar.json`、Coreのparser・変換・browserテスト、
Rust seedの文書テスト、bootstrap共通検証、`crates/matra-seed/examples/document.matra`、
literate・CLIの文書例、rootとCoreのREADMEです。過去のarchiveと`[i32]`などnativeの
配列型構文は移行しません。JavaScriptのASTは`{tag, props, children}`を維持します。

既存のMathJSON APIにはJavaScript値moduleや数式宣言からMathJSON値を渡します。
`["Add", "x", "x"]`などの括弧式はMatra nodeを構築するため、それらのAPIでは拒否します。
MathJSONへの暗黙変換は行いません。

`normalizeMatra({tag: "p"})`は通常mapのまま保持します。空nodeには`["p"]`または
完全なJavaScript AST `{tag: "p", props: {}, children: []}`を使ってください。
値は有限のJSONデータとし、undefined・bigint・function・symbol・循環・疎な配列・
通常object以外のmapを、修復や黙った省略をせず拒否します。

## 複数nodeのグループ化

Matra Programに専用Fragment構文はありません。既存の`List { ... }`が複数nodeを一つの
List値にまとめます。if式は選択されたblockの最後の式の値を返すため、分岐の値として
複数nodeを返す場合はListで囲みます。

```matra
let related = if showRelated {
  List {
    h2 { "関連記事" };
    p { "抜粋" };
    a(href="/article/") { "続きを読む" }
  }
}
```

`List(...)`も利用できますが、通常関数と同じく引数をcommaで区切ります。
複数nodeのまとまりには、commaを要しない`List { ... }`を使えます。

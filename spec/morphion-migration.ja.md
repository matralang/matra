# Morphion nodeへの移行

[English](./morphion-migration.md) | [Data Model](./data-model.ja.md)

一般Matra ProgramとMatraJSONを対象とするv0.xの破壊的変更です。
native compiler source、数式MorphionForm、既存の`astToMorphion()`と
`morphionToAST()`の項配列形式は変更しません。

| 変更前 | 変更後 |
| --- | --- |
| 列としての`[1, 2]` | `["List", 1, 2]`または`List(1, 2)` |
| 空の列としての`[]` | `["List"]`または`List()` |
| 最初のchildを取得する`node[1]` | `node[0]` |
| tagを取得する`node[0]` | `Morphion.get(node, 0)` |
| `node.props.name` | `node.name`または`node["name"]` |
| 反復に使う`node.children` | List値を保持するか明示的に構築する |
| JSONの`["p", {"class": "lead"}, ["Hello"]]` | `[{"p": {"class": "lead"}}, "Hello"]` |

`tag`・`props`・`children`のドット参照も同名のpropを取得します。
すべてのnodeの`node[i]`は0始まりのchild参照ですが、Morphion指数は変更しません。
`Morphion.get`・`Morphion.has`・`Morphion.with`でList tagやchildを指数から操作できます。
`for`、child展開、`length(node)`は任意のnodeを受理し、forの結果はpropsなしListです。
完了反復がなくても空Listを返します。JavaScript配列を返すhost関数は、これらの操作に
使う場合に明示的にnodeを返してください。`List`と`Rational`はshadowingできる
通常のconstructorであり、数式評価は行いません。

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

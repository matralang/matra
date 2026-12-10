# Morphion値の契約

[English](./morphion-values.md) | [日本語](./morphion-values.ja.md) | [索引](./README.ja.md)

## 状態と範囲

この文書は、Morphionを値として操作する今後のAPIに対する契約です。現行の
文書Morphionと数式MorphionFormを区別します。両者と、以下に挙げる種別候補との関係は
まだ定めません。
文書nodeの構築・List・番地参照・JSON表現は、v0.xの破壊的変更として
[文法](./grammar.ja.md)と[Data Model](./data-model.ja.md)へ適用済みです。
native compiler ABIと数値種別の検討案は変更しません。
以下の値の検証、等価性、交換、操作APIがすべて実装済みであることを意味しません。

文書Morphionの既存の対応と変換については[Data Model](./data-model.ja.md#モーフィオンとの対応)、
数式MorphionFormの現行の生成については
[Matra Math](../packages/math/README.ja.md#morphion)を参照してください。
両者の説明がこの将来のAPI契約と異なる場合、既存APIの動作はそれぞれの現行文書を正本とします。
現行の`astToMorphion()`と`morphionToAST()`が使う項配列形式は変更しません。
JavaScript APIの表現とMatra Programの表面構文は別の設計対象です。将来のMatra Program向け
APIは、Map操作やJSON文字列の解析を直接要求せず、簡潔に値を扱える形にすることが望まれます。
正規化JSON文字列を定める場合も、交換形式に限り、JavaScript APIやMatra ProgramでのMorphion値
そのものとしては扱いません。

## Morphionの種別（検討案）

Morphionの種別を、番地に使う値域によって分ける案があります。以下の名称と分類は検討中で、
各種別は番地の値域に加えて固有の番地演算を持つ想定です。番地演算と有限写像としての
Morphion演算は別の層として定義し、番地の演算規則からMorphion演算を暗黙に導きません。
各種別の番地演算は、表中の数体系が持つ標準的な代数構造に従う想定です。具体的な番地の表現、
番地演算の実装規則、現行の文書Morphion・数式MorphionFormとの対応は未定です。
当面のMorphion演算層は構築・検証・等価性・参照・置換などの構造操作に限定し、
pointwise演算や畳み込みなどの代数演算は含めません。
ここでいう値域は番地に使える値の集合です。値域に体の公理があるかどうかは、対応する代数構造で
別途定めます。

| 番地の値域 | 種別名の候補 |
| --- | --- |
| 整数 | 整数場Morphion — Polynarion（ポリナリオン） |
| ガウス整数 | ガウス整数場Morphion — Gridarion（グリダリオン） |
| 実数 | 実数場Morphion — Linearion（リニアリオン） |
| 複素数 | 複素数場Morphion — Planarion（プラナリオン） |
| 未特定の汎用値域 | 汎Morphion — Generion（ジェネリオン） |

番地演算の抽象的な基礎には、各値域の標準的な代数構造を用いる案です。
Polynarionは整数環、Gridarionはガウス整数環、Linearionは実数体、Planarionは複素数体に
対応します。したがって整数・ガウス整数では一般の除算は値域内で閉じず、実数・複素数の
除算は除数が0でない場合に限ります。Generionの代数構造は未定です。これらの演算は
抽象的な数学モデルに属し、初期APIでは番地算術を実行しません。初期APIは値の構築・検証・
等価性・参照・置換などの構造操作に限定します。IEEE 754やMathJSONによる番地演算の実装は
後続課題です。

「汎用」は任意のJavaScript値を番地として許すことを意味しません。各種別の番地の有効範囲、
等価性、番地演算、正規化、交換表現は、それぞれ別途定義する必要があります。Morphion演算も
番地演算とは別に定義します。pointwise演算や畳み込みを追加する場合も、その意味と係数演算を
別途定めます。

実数場・複素数場の数学モデルはそれぞれ数学的な実数・複素数ですが、初期の実用表現には
有限のIEEE 754値を使う案があります。複素数の実用表現では、実部と虚部をそれぞれ有限の
IEEE 754値とすることが考えられます。これは数学的な実数・複素数全体を表現できるものでは
ありません。MathJSONの厳密値も扱えることが理想ですが、等価性を保つ交換時の正規化は未定です。
IEEE 754値とMathJSON厳密値の両方を受け付ける場合、同じ数学値を表しても番地key
としては別種別とする方針です。厳密MathJSON値同士の等価性はMathJSON構造の構造的等価性とし、
数学的同値性は推論しません。対象候補はMathJSONが厳密な数値値として定義する表現に限り、
任意のMathJSON式は含めません。初期の厳密番地の範囲は
[将来の厳密な数値番地](#将来の厳密な数値番地)に記載します。具体的なencodingと、
有限の実数・複素数としての検証条件は未定です。

Polynarionの初期の実用表現はJavaScriptの安全な整数に制限し、
Gridarionはその範囲の整数成分からなるガウス整数とする案があります。これは整数・ガウス整数全体を
表現するものではなく、BigIntやMathJSONによる範囲拡張は定めていません。これらの範囲を
超える演算の扱いも未定です。有限IEEE 754値による演算の丸め・overflowと、抽象的な実数体・
複素数体の演算との対応も未定です。許容誤差による番地の等価性は定めていません。

## 共通の要件

- Morphionの種別を明確に区別しなければなりません（MUST）。文書Morphionと数式MorphionFormを
  含め、異なる種別を暗黙に相互解釈してはなりません（MUST NOT）。
- 値は有限の構造で、循環を含んではなりません（MUST NOT）。数値は有限でなければ
  なりません（MUST）。関数、`undefined`、big integerなどの非JSON値は含めません。
- 構築・変換・操作は不正な入力を明示的に拒否しなければなりません（MUST）。
  黙って項を捨てたり、不正な値を修復したりしてはなりません（MUST NOT）。
- 値を返すAPIは、呼び出し側の入力を変更してはなりません（MUST NOT）。返された値の
  変更が入力や他の独立した結果を変更しないようにしなければなりません（MUST）。
  内部での共有は、この振る舞いを保つ場合に限ります。
- Morphion値は概念上、不変値として扱うことが望まれます（SHOULD）。変更可能なJavaScript表現を
  受け取る場合も、その表現の変更可能な内部状態を値モデルとして公開しないことが望まれます（SHOULD）。
- 以下の等価性は値の**構造的等価性**であり、参照の同一性や一般的な数学的同値性では
  ありません。等価性判定は入力を変更してはなりません（MUST NOT）。
- 交換を提供する場合、復元値は元の値とMorphionの構造的等価性を保たなければなりません
  （MUST）。挿入順やsource positionなど、等価性に含まれない情報の保持は要求しません。
  未対応・不正な形式は明示的に拒否しなければなりません（MUST）。交換形式の具体的な
  encoding、version、API名はこの文書では定めません。構造的に等価な値がbyte単位で同じ
  交換表現になる保証は要求しません。
- 複数のMorphion種別を交換する形式は、共通envelopeに種別tagと種別固有payloadを持つ案です。
  種別tagの値とpayloadのschemaは未定です。
- 係数payloadは、scalar・順序付き配列・通常map・文書nodeを再帰的なtagged valueとして区別する案です。
  tag名とJSON shapeは未定です。

## 値の正規化

正規化は、有効なMorphionを、その種別で定める正規形に整える操作です。非正規とは、
値として有効だが正規形の条件を満たしていない状態をいいます。不正な入力は正規化対象では
ありません。種別ごとの正規形と操作の提供範囲は、以下の文書Morphionの例を除き未定です。

将来の正規化API（仮に`normalizeMorphion`）は、次の条件を満たさなければなりません（MUST）。
この名前や具体的な入力・出力型は確定しておらず、APIが実装済みであることも意味しません。

- 正規化前に入力を検証し、不正な値を明示的に拒否する。項の欠落や重複を修復しない。
- 種別を変更せず、その種別の正規形を満たす結果を返す。結果は入力と構造的に等価である。
- 結果を再度正規化しても、正規形の表現を変えない。参照の同一性は要求しない。
- 入力を変更せず、結果の変更が入力や他の独立した結果を変更しない。
- 構造的等価性を変える操作を行わない。数学的同値性に基づくMathJSON式の簡約、
  係数の集約、Morphion種別の変更は含めない。

値の正規形と交換形式のencodingは別です。正規化された値であっても、等価な値の交換表現が
byte単位で一致することは要求しません。数式MorphionFormの基底列と項列の順序は構造的等価性に
含まれるため、正規化で並べ替えません。

## 将来のnode表現とMatra Program

この節の文書profileのnode構築・番地参照・List・JSON表現は、
[文法](./grammar.ja.md)と[Data Model](./data-model.ja.md)へ適用済みです。
[移行ガイド](./morphion-migration.ja.md)も参照してください。既存リンクのため見出しは維持します。
compiler sourceのnative文法とABIは変更しません。MathJSON連携と厳密な数値番地は引き続き将来の方針です。

### Node、番地、JSON

nodeのtag・props・childrenは同じMorphionの番地に直接対応します。数値`0`はtag、
正整数`n`は`children[n - 1]`、文字列はpropsのkeyです。数値`0`と文字列`"0"`は別です。
childの番地は`1`から連続し、`0`、`false`、`null`、空文字列を持つ項も省略しません。
次のJSONと、番地・値の組は同じnodeを表します。後者は対応を示す概念的な組であり、
Matra Programのnodeリテラルや交換形式としてのKV配列を定めるものではありません。

```json
[{"p": {"class": "lead", "0": "zero"}}, "Hello"]
```

```text
0 → "p"
1 → "Hello"
"class" → "lead"
"0" → "zero"
```

新しいJSON node表現は`[head, ...children]`です。headは非空stringのtag、または
非空tagを唯一のkeyとし、propsの通常objectを値とするobjectです。空propsではstringを
正規形とします。`[{"p": {}}, "Hello"]`も有効ですが、正規化すると`["p", "Hello"]`に
なります。不正なheadを修復しません。交換時のbyte同一性は要求しません。

JSON配列はnodeとして解釈し、配列値は`["List", ...elements]`で表します。
head以外のobjectは通常mapであり、その値にも再帰的に同じ規則を適用します。
headのobjectはtagとpropsを表し、子や文字列番地そのものではありません。

| 入力例 | 意味 |
| --- | --- |
| `["Rational", 1, 2]` | tag `Rational`、children `1`と`2` |
| `["p", ["em", "x"]]` | tag `p`、childは`em` node |
| `["List", "a", "b"]` | tag `List`、children `"a"`と`"b"` |
| `["hr"]` | tag `hr`、空のpropsとchildren |

`[]`、`[1, 2]`、`[["a"], "b"]`、`[{}, "b"]`、
`[{"a": {}, "b": {}}, "c"]`、`[{"p": 1}]`はheadの欠落または不正として拒否します。
数値headは、`[0, "p"]`を含め将来の用途に備えて予約し、現時点では意味を与えません。
JSON配列による値表現とJavaScript APIのentries配列は別です。entries自体が完全な
交換形式であることを意味しません。

### Matra Programの構築と参照

`[...]`はnode構築の式です。各要素は通常の式として左から一度ずつ評価し、全要素の
評価が成功してからheadを検証します。要素の評価が失敗した場合、後続の要素は評価しません。
不正なheadは明示的にエラーにします。例えば`[1, effect()]`は`effect()`の評価が
成功した後にheadを拒否します。

```matra
let tag = "p"
let text = "Hello"
let node = [tag, text]
node[0] // "Hello"
Morphion.get(node, 0) // "p"
```

すべてのnodeの`node[i]`は数値添字を0始まりのchild indexとして扱い、
`node[0]`は最初のchildです。文字列添字と`node.name`は文字列番地を参照し、`tag`、`props`、
`children`を予約memberとして扱いません。同名propは`node["children"]`と
`node.children`のどちらでも参照できます。

Matra Programの`Morphion.get(node, exponent)`、`Morphion.has(node, exponent)`、
`Morphion.with(node, exponent, value)`は、Morphion番地を
直接取得・確認・置換します。`with`は既存番地を置換した新しいnodeを返し、入力を変更しません。
指数`0`はtag、正整数`n`は`children[n - 1]`、stringはprops keyです。tagの置換値はstringです。
存在しない番地は`get`と`with`で`RangeError`、`has`では`false`を返し、不正なnode・指数・
値は`TypeError`で拒否します。これらのnamespace関数は通常の組込みであり、shadowingできます。

`List(...)`や`Rational(...)`は通常の関数呼び出しであり、対応するconstructorを提供する
方針です。呼び出し自体を特別なnode文法にしません。`List`と`Rational`はshadowingできる通常の組込み関数として提供します。
例えば`List("a", "b")`と`List { "a"; "b" }`は同じList nodeを構築します。
`[...]`はListの省略形ではなく、`["a", "b"]`はtag `"a"`のnodeです。
既存の配列リテラル、予約member参照、配列を返すコードへの影響を移行時に確認します。

### Listとドメイン

Listは共通のnodeで、Morphionでは数値`0`番地が`"List"`、正整数番地が要素です。
Matra Programではtagやpropsに関係なく、`node[i]`はMorphion番地`i + 1`のchildを
取得します。`Morphion.get(node, 0)`ならtagを取得できます。`length(node)`はchildrenの数、
`for`とchild展開`...`はchildrenを対象とします。これらの操作はnode以外を拒否します。
`for`式の結果は各完了反復の値をchildrenとする
propsのないListで、反復ゼロなら空のListです。`break`した反復の値は含めません。
明示的なchild展開は一段だけです。通常のnodeをそのままchildとして置くと展開されません。

Coreは共通の構造を扱い、MathとHTMLなどのdomainはそれぞれ意味と処理を定めます。
MathではListを数式として扱えます。HTML内でMathを利用できるようにする方針ですが、
連携APIや描画方法は未定です。別の汎用`Array`を導入するかは保留します。
node構築と数式評価は別の操作です。

MathJSONは交換先の一つであり、Matraの値モデルをMathJSONだけに依存させません。
MathJSONの読み込みはMath側のconstructorで種類に応じて変換する方針です。
文字列とsymbolは区別し、例えばMathJSONの`"x"`はsymbol、`{"str": "x"}`は文字列です。
通常のMatra mapをMathJSONとして暗黙に解釈しません。`Symbol("x")`のような書き方と
symbolのnodeによるラッパーは暫定案であり、具体的な表現は未定です。
symbolと関数式が衝突する場合はエスケープして区別する方向ですが、その具体的な表現・
変換・診断は未定です。未登録の関数とmetadataの扱いも未定です。
対応できない値を黙って別の値に変換したり、情報を捨てたりしてはなりません。
`entries`のMatra Program APIとKV配列の具体的な表現も未定です。

### 将来の厳密な数値番地

文書nodeの番地とは別に、LinearionとPlanarionの厳密な数値番地には有理数を用いる
方針です。実数は正準有理数、複素数は正準有理数の実部と虚部の順序対とします。
有理数は既約、分母は正、ゼロは`0/1`とし、整数成分は任意精度の正準10進文字列です。
非既約の`2/4`などは不正として拒否し、正規化で修復しません。一般式の簡約は行いません。
整数成分の文字列化は厳密番地の方針であり、通常のnode operandの数値を文字列に変える
規則ではありません。

IEEE 754番地と厳密番地は数学的に同じ値でも別の表現として区別します。複合番地は
構造で比較し、重複は拒否します。JavaScript入力としてMapも受理する方針ですが、
Map構築時に上書き済みの重複を復元することはできません。将来のJavaScript APIの出力は
正規順のfreeze済みentries配列とする方針です。係数内の通常mapはstring keyに限り、
tag付きのfreeze済みentriesで表し、入力順を保ちますが、等価性では順序を無視します。
具体的なJavaScript型・tagged unionや新しいnode表現との整合は未定です。
IEEE 754番地の`+0`と`-0`の関係も未定で、上記の文書nodeの数値番地とは別の問題です。

## 文書Morphion

文書Morphionは、1つの文書nodeについて番地から係数への有限写像です。この節では、
現行の文書対応に合わせ、番地を非負の安全な整数または文字列に限ります。JavaScript APIは
Mapまたはentries配列を入力表現として受け取れますが、どちらも値モデル自体を規定しません。
Mapを使う場合、数値keyと文字列keyは別のkeyとして扱い、数値`1`と文字列`"1"`を区別します。

数値番地`0`はstringのtag、正整数`n`は`children[n - 1]`、文字列`key`は`props[key]`を表します。
childの番地は`1`から欠番なく続かなければなりません（MUST）。番地`0`はちょうど1つ必要で、
係数はstringでなければなりません（MUST）。負数、小数、安全な整数範囲外の数値key、
その他のkey型は拒否しなければなりません（MUST）。数値の`-0`と`0`は同じ番地です。
これらの対応と、係数の受理・拒否条件は
[Data Model](./data-model.ja.md#モーフィオンとの対応)に従います。

Mapまたはentries配列を受け取るAPIでは、各entryは`[address, coefficient]`の2要素配列で
なければならず、重複番地を正規化前に拒否しなければなりません（MUST）。Mapのコンストラクターは
重複keyを上書きするため、entriesからMapへ変換する前に重複を検証します。Mapの挿入順と
entries配列の順序は値の意味を持ちません。Mapを使う場合は`Array.from(map)`でentries配列に
できますが、Mapを`JSON.stringify()`に直接渡してもentriesはJSON化されません。これらは
JavaScript表現間の変換例であり、完全な交換形式ではありません。

文書Morphionの正規化では、entriesを順序付きで表す場合、数値番地`0`、childの数値番地の
昇順、文字列番地のUTF-16 code unit昇順に並べます。数値番地の`-0`は`0`として表します。
この順序は表現上の規則であり、値の等価性には影響しません。文書node内の欠番、tagの欠落、
重複番地などは非正規ではなく不正です。たとえばentries
`[["class", "lead"], [1, "Hello"], [-0, "p"]]`は有効で、番地の正規順は
`[[0, "p"], [1, "Hello"], ["class", "lead"]]`です。
`[[0, "p"], [-0, "q"]]`は重複番地があるため拒否します。

2つの文書Morphionは、番地の集合が一致し、各番地の係数が構造的に等しい場合に限り
等価です。数値番地と文字列番地は区別し、入力表現の順序は比較しません。係数の比較では、
scalarの種類と値、配列の順序、mapのkeyと値、nodeのtag・props・childrenを比較します。
mapのkey順は比較しません。nodeのsource positionは比較しません。数値の`-0`と`0`は等価です。
node係数と通常のmapは区別し、配列やmapの内部にあるnodeに似たデータをnodeとして再解釈しません。

`0`、`false`、`null`、空文字列を持つ項は存在しない項と異なります。文書項の加算、
乗算、同類項の集約、零項の除去は定義しません。
これは文書の代数演算を禁止するものではありません。位置を持つ内容の加減算を
別の値として定義する案は[文字・文書の配置代数](./document-algebra.ja.md)を
参照してください。文書ASTからの変換と往復は未定義です。

交換では、係数としての文書nodeと通常のmapや配列を区別できなければなりません（MUST）。
source positionは保持対象ではありません。entries配列に変換するだけで、
この区別を含む交換契約が満たされるとは限りません。
現行変換では係数直下のnode形状のobjectをnodeとして認識するため、同じ形状の通常mapを
そこで区別して表現するには、追加の表現が必要です。

```js
const morphion = new Map([
  [0, "p"],
  [1, "Hello"],
  [2, 0],
  ["1", "property"],
])

JSON.stringify(Array.from(morphion))
// [[0,"p"],[1,"Hello"],[2,0],["1","property"]]
```

この例では数値番地`1`のchildと文字列番地`"1"`のpropertyは別の項です。childの項を
取り除いた値とは等価ではありません。番地`0`のtagがない値、またはchild番地`1`がなく
`2`がある値は不正です。

## 数式MorphionForm

数式MorphionFormは、基底列と、係数および指数vectorを持つ順序付き項列です。既存の
`MorphionForm`のshapeを使った例を示します。

```json
{
  "head": "MorphionForm",
  "attributes": {
    "bases": ["x"],
    "terms": [
      { "key": [1], "coeff": 2 },
      { "key": [0], "coeff": 1 }
    ]
  }
}
```

この例は`2*x + 1`の項構造を表します。基底と係数は、有限数、string、boolean、
`null`、またはstringのheadと再帰的なoperandからなる配列という
[`MathJson`](../packages/math/src/types.ts)のsubsetで表します。
各指数は安全な整数で、vectorの長さは基底数と一致しなければなりません（MUST）。
同じ構造の基底、同じ指数vectorの項はそれぞれ重複してはなりません（MUST NOT）。
負の指数と空の基底列・項列は許されます。値としての項数に上限は定めません。

構造的等価性は、基底列と項列をそれぞれ**順序を含めて**再帰的に比較します。
scalarの種類と値、配列の要素と順序、指数vector、係数が一致する場合に限り等価です。
数値の`-0`と`0`は等価です。項や基底の並べ替え、係数の簡約、異なる式の数学的同値性は
この比較では推論しません。生成器が順序を正規化することと、任意の値の等価性は別です。
上記の例は項の順序を逆にすると構造的に等価ではありません。また、基底が1個のとき、
指数vectorが`[]`の項や、`[1]`の項を2つ持つ値は不正です。

関数適用を含む基底の内部の数学的意味は、この値の契約では評価しません。特定の
変換・計算APIは対応する式やdomainを制限できますが、制限と失敗を明示しなければ
なりません（MUST）。現行の`morphionize()`には展開時の256項制限があり、これは
任意のMorphionForm値の大きさの制限ではありません。

## 実装境界

現行の`astToMorphion()`と`morphionToAST()`は文書nodeの変換を提供します。
`getMorphionValue()`と`replaceMorphionValue()`は既存の指数の係数を取得・置換します。
`getDocumentMorphionPart(node, exponent)`は文書nodeから同じパートを取得します。
`hasDocumentMorphionPart(node, exponent)`は文書nodeを検証し、指定したパートが
存在するかをbooleanで返します。`0`、`false`、`null`、空文字列を持つパートも
存在すると判定します。数値の`0`と文字列の`"0"`は別の指数です。存在しない指数には
`false`を返し、不正なnodeや指数には`TypeError`を送出します。入力は変更しません。
これらのJavaScript APIは常にMorphion番地を使い、0始まりchild添字規則を適用しません。
Matra Programでは`node[i]`が0始まりのchild参照、`Morphion.get/has/with`が明示的な
番地操作です。詳細は[文法](./grammar.ja.md#文書nodeのパート参照)を参照してください。
存在しない指数は`RangeError`、不正な値は`TypeError`です。置換結果は指数`0`、
childの整数昇順、property keyのUTF-16 code unit昇順です。

`equalDocumentMorphions(left, right)`は2つの文書Morphionを検証し、上記の文書値の
構造的等価性に従ってbooleanを返します。両方の入力を検証し、不正な入力は
`TypeError`で拒否します。入力を変更せず、Matraのグローバル名は追加しません。

現行の`morphionize()`はMathJSONから数式MorphionFormを生成します。
`getMorphionBases()`、`getMorphionTerms()`、`getMorphionCoefficient()`は値を検証し、
基底・項・指数vectorに対応する係数をcopyして取得します。存在しない項は`RangeError`、
不正な値やvectorは`TypeError`です。`equalMathMorphionForms(left, right)`は両方の
数式MorphionFormを検証し、上記の構造的等価性に従ってbooleanを返します。不正な入力は
`TypeError`で拒否し、数学的同値性は推論しません。これらの操作は入力を変更せず、
Matraのグローバル名を追加しません。汎用の値検証APIと損失のない交換は提供していません。

## 数式MorphionFormの基底ごとの調査

`@matra/math`の次のJavaScript / TypeScript APIは、数式MorphionFormと基底を受け取ります。
基底は`MathJson`の構造で照合し、関数適用の内部の数学的意味は評価しません。

- `getMathMorphionExponents(form, basis)`はその基底に現れる指数を重複なく数値昇順で
  返します。`-0`と`0`は同じ指数とし、結果では`0`です。項がなければ空配列です。
- `getMathMorphionExponentRange(form, basis)`は最小・最大指数を`{ min, max }`で返し、
  項がなければ`null`を返します。
- `getMathMorphionCoefficientByBasis(form, basis, exponent)`は指定指数の項を選び、
  指定基底と各項の対応する指数を取り除いたMorphionFormを返します。残りの基底・項の
  順序と係数を保持し、基底がなくなった場合も空vectorを持つ項を返します。
  指定指数の項がなければ`RangeError`です。

いずれも零係数の項を含み、式の簡約や係数の集約を行いません。基底は構造上の原子と
して扱うため、残りの基底や係数の内部に指定基底が現れる場合も、その意味を解析せず、
一般的な数学的係数の抽出を保証しません。存在しない基底は`RangeError`、不正な
MorphionForm・基底・安全整数でない指数は`TypeError`です。入力は変更せず、
返却値は入力や他の独立した結果と可変データを共有しません。

## 文書パートのpath操作

CoreのJavaScript / TypeScript APIは文書nodeを受け取ります。
`getDocumentMorphionPartAtPath(node, path)`はパートのcopyを返し、
`hasDocumentMorphionPartAtPath(node, path)`はパートの存在をbooleanで返し、
`replaceDocumentMorphionPartAtPath(node, path, value)`は既存パートを置換した
新しいroot nodeを返します。Matraのグローバル名や文法は追加しません。

`path`はrootからの指数の配列で、`findDocumentMorphionNodes()`のpathをそのまま
使用できます。数値の`0`はtag、正整数は1始まりのchild、文字列はproperty keyです。
空配列はrootを指定し、取得はrootのcopy、存在確認は`true`を返し、置換値は
文書nodeでなければなりません。
空でないpathでは各段階の対象がnodeである必要があり、配列や通常mapの内部は
たどりません。node形状のobjectは既存の文書変換と同様にnodeとみなします。

置換は既存のパートのみを対象とし、tagの置換値は文字列でなければなりません。
入力・置換値・結果は互いに可変データを共有せず、nodeのsource positionはcopyに
含めません。存在しない指数には取得・置換は`RangeError`を送出し、存在確認は
途中・末尾のいずれでも`false`を返します。`null`や`false`などの値を持つパートは
存在すると判定します。不正なpath、node、指数、途中の非node値、置換値には
`TypeError`を送出します。path全体と文書nodeを検証し、入力を変更しません。

## 文書nodeの変換

Coreの`mapDocumentMorphionNodes(node, predicate, transform)`は文書nodeを受け取り、
新しいroot nodeを返します。rootを含めて子から親へ走査し、各nodeではchildrenを
順序どおりに走査した後、propsをUTF-16 code unit昇順で走査します。childまたは
property直下のnodeだけをたどり、配列・通常mapの内部はたどりません。

predicateとtransformには、変換済みの子を含むnodeのcopyと、元のrootからの指数pathの
copyを渡します。predicateはbooleanを返し、`true`の場合にのみtransformを呼びます。
predicateによる変更はtransformや結果には反映されません。transformは文書nodeを
返す必要があり、その結果をcopyします。transformが追加したnodeは再走査しません。
祖先の変換によって、元のpathが結果内で有効でなくなる場合があります。

入力は変更せず、結果は入力、callbackの引数、transformが返した値と可変データを
共有しません。各callbackには独立したcopyを渡し、nodeのsource positionはcopyに
含めません。不正な入力やcallback、boolean以外のpredicate結果、不正な
transform結果には`TypeError`を送出し、callbackが送出したerrorはそのまま伝えます。
Matraのグローバル名や文法は追加しません。

## 検索API

次のJavaScript / TypeScript APIは、Wolfram言語の同名関数の互換実装ではなく、
Matraのグローバル名や予約語も追加しません。

- Coreの`findDocumentMorphionNodes(terms, predicate)`は文書Morphionのrootを含めて
  深さ優先で検索し、条件に合う`{ node, path }`の配列を返します。`path`はrootからの
  指数列で、rootは`[]`、childは1始まりの整数、propertyは文字列keyです。同一nodeでは
  childrenを順序どおりに走査した後、propsをUTF-16 code unit昇順で走査します。
  childまたはproperty直下のnodeだけをたどり、配列・map内部は走査しません。
- Mathの`selectMathMorphionTerms(form, predicate)`は、条件に合う数式項を元の項順で
  配列として返します。係数の数値評価や数学的同値性の判定は行いません。

predicateは検索対象のcopyを受け取り、booleanを返さなければなりません（MUST）。
文書nodeのpredicateには指数pathのcopyも渡します。該当なしは空配列です。返された
node・path・項は入力や他の独立した結果と共有しません。不正な入力、predicateが
関数でない場合、または戻り値がbooleanでない場合は`TypeError`を送出し、
predicateが送出したerrorはそのまま伝えます。

現在のMarkdown数式連携はMathJSONの評価・簡約・数値化を提供し、
MorphionFormを受け取る契約ではありません。対応する場合は別途入出力とdiagnosticを
定義します。独自の数式symbolの意味表現は、既存のContent MathMLとOpenMath CDの
方針に従います。

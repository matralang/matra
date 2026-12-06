# Morphion値の契約

[English](./morphion-values.md) | [日本語](./morphion-values.ja.md) | [索引](./README.ja.md)

## 状態と範囲

この文書は、Morphionを値として操作する今後のAPIに対する契約です。既存の
文書Morphionと数式MorphionFormを区別し、共通の第一級組み込み型には統合しません。
新しい文法、Matra Programの評価規則、compiler ABI、交換形式は導入しません。
以下の値の検証、等価性、交換、操作APIがすべて実装済みであることを意味しません。

文書Morphionの既存の対応と変換については[Data Model](./data-model.ja.md#モーフィオンとの対応)、
数式MorphionFormの現行の生成については
[Matra Math](../packages/math/README.ja.md#morphion)を参照してください。
両者の説明がこの将来のAPI契約と異なる場合、既存APIの動作はそれぞれの現行文書を正本とします。
この契約で定める文書Morphionの実行時値はMapです。現行の`astToMorphion()`と
`morphionToAST()`が使う項配列形式は変更しません。

## 共通の要件

- 値の種類は文書Morphionと数式MorphionFormを明確に区別しなければなりません（MUST）。
  一方を他方として暗黙に解釈してはなりません（MUST NOT）。
- 値は有限の構造で、循環を含んではなりません（MUST NOT）。数値は有限でなければ
  なりません（MUST）。関数、`undefined`、big integerなどの非JSON値は含めません。
- 構築・変換・操作は不正な入力を明示的に拒否しなければなりません（MUST）。
  黙って項を捨てたり、不正な値を修復したりしてはなりません（MUST NOT）。
- 値を返すAPIは、呼び出し側の入力を変更してはなりません（MUST NOT）。返された値の
  変更が入力や他の独立した結果を変更しないようにしなければなりません（MUST）。
  内部での共有は、この振る舞いを保つ場合に限ります。
- 以下の等価性は値の**構造的等価性**であり、参照の同一性や一般的な数学的同値性では
  ありません。等価性判定は入力を変更してはなりません（MUST NOT）。
- 交換を提供する場合、種類、構造、値を失わずに復元しなければなりません（MUST）。
  未対応・不正な形式は明示的に拒否しなければなりません（MUST）。交換形式の具体的な
  encoding、version、API名はこの文書では定めません。

## 文書Morphion

文書Morphionは、1つの文書nodeについて指数から係数への有限写像です。この契約での
JavaScript実行時表現は`Map<number | string, MatraASTChild>`です。数値keyと文字列keyを
別のkeyとして扱い、数値`1`と文字列`"1"`は区別します。任意の値をkeyとして許すものでは
ありません。数値keyは非負の安全な整数、文字列keyはproperty keyでなければなりません。

指数`0`はstringのtag、正整数`n`は`children[n - 1]`、文字列`key`は`props[key]`を表します。
childの指数は`1`から欠番なく続かなければなりません（MUST）。指数`0`はちょうど1つ必要で、
係数はstringでなければなりません（MUST）。負数、小数、安全な整数範囲外の数値key、
その他のkey型は拒否しなければなりません（MUST）。Mapでは数値の`-0`と`0`は同じkeyです。
これらの対応と、係数の受理・拒否条件は
[Data Model](./data-model.ja.md#モーフィオンとの対応)に従います。

Mapの挿入順は値の意味を持ちません。JSONなどのentries配列からMapを構築する場合、
各entryは`[key, value]`の2要素配列でなければならず、重複keyはMapに変換する前に
拒否しなければなりません（MUST）。Mapのコンストラクターは重複keyを上書きするため、
そのまま構築して重複を黙認してはなりません（MUST NOT）。`Array.from(map)`はMapのentriesを
この配列形式で取得できます。Mapを`JSON.stringify()`に直接渡してもentriesはJSON化されないため、
JSON化する場合はentries配列に変換します。この配列形式は外側の指数写像の表現であり、
文書node係数と通常のmapなど、係数内部の値を区別する完全な交換形式を定めるものではありません。

2つの文書Morphionは、keyの集合が一致し、各keyの係数が構造的に等しい場合に限り
等価です。数値keyと文字列keyは区別し、Mapの挿入順は比較しません。係数の比較では、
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

この例では数値key`1`のchildと文字列key`"1"`のpropertyは別の項です。childの項を
取り除いた値とは等価ではありません。指数`0`のtagがない値、またはchild指数`1`がなく
`2`がある値は不正です。

## 数式MorphionForm

このMap表現は文書Morphionだけに適用します。数式MorphionFormは、基底列と、係数および
指数vectorを持つ順序付き項列です。既存の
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
Matra Programの添字・非予約のドット参照は取得操作を使います。詳細は
[文法](./grammar.ja.md#文書nodeのパート参照)を参照してください。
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

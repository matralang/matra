# @matra/html

[English](./README.md) | [日本語](./README.ja.md)

ドメイン非依存なMatra ASTにHTMLのセマンティクスを与えるパッケージです。

Coreの`^0.3.0 || ^0.3.1-site.0 || ^0.4.0`をoptional peerとして受理します。
`^0.3.0`だけでは`0.3.1-site.*`のprereleaseを受理しないため、範囲を維持しています。

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"
import { toHTML } from "@matra/html"

const source = '<p.lead>Hello <strong>Matra</strong>!</p>'
const ast = staticValueToAST(evaluateStatic(parse(source)))
toHTML(ast)
// <p class="lead">Hello <strong>Matra</strong>!</p>
```

静的な本文・リンク・空要素には markup が向いています。`parse()` は構文木を返すため、
静的取得と文書 AST への変換を経て renderer へ渡します。
markup 属性は引用符付きなら文字列、非引用なら Matra の変数参照です。本文中の空白・改行も child として保持されます。
`<a.button.primary>` の `.class` は既存の Matra と同じ shorthand です。終了 tag は `</a>` とし、
class は繰り返しません。重複を除去して空白で連結し、明示した `class` 属性を上書きします。
演算や関数呼び出しなどの式、数値・boolean 属性には既存のノード構築を使い、混在できます。
丸括弧内のノード属性も HTML のように空白・改行で区切れます。従来のカンマも使用可能です。
関数引数・array・object のカンマは省略しません。

```matra
let target = "/docs/"
<a href=target>ドキュメント</a>
```

引用符付きの`href="target"`は文字列リテラルです。HTML記法の属性で使える非引用値は変数参照のみです。

HTML出力ではpropsなしList nodeを再帰的に平坦化し、文書値は変更しません。
rootのListもfragmentとして描画し、props付きListは拒否します。属性のscalar Listは
空白で結合し、nodeやmapを含む属性Listは拒否します。JavaScript APIのchild配列も引き続き受理します。

```matra
let title = "Matra"
article.card(lang="ja" title=title) {
  h1 { title }
  <p.lead>Structure first. <strong>Domain later.</strong></p>
  <hr />
}
```

外側の `{ ... }` は Matra の文を区切るため、字下げを text child にしません。
一方、`<article> ... </article>` の本文の字下げは保持します。
見た目だけでなく AST の属性型と空白も確認して書き換えてください。

## コンポーネントの作例

[examples/form.matra](./examples/form.matra) は、ラベルと入力欄、補足テキスト、必須・任意の表示を含むフォーム例です。
[DADSのインプットテキストのガイド](https://design.digital.go.jp/dads/components/input-text/)を参考に、項目ごとの構造を示しています。
DADSのコードを複製したものでも、DADSへの準拠を示すものでもありません。
送信先の`/contact`は例示のため、実際に使う場合は適切なURLに置き換えてください。
`pnpm --filter @matra/html test` でHTML出力を検証できます。

静的サイトのbase pathを指定する場合は`basePath`を渡します。site-rootの`href`と`src`だけをprefixし、absolute URLとprotocol-relative URLは変更しません。

```ts
const link = staticValueToAST(evaluateStatic(parse('<a href="/docs/">Docs</a>')))
toHTML(link, { basePath: "/website" })
// <a href="/website/docs/">Docs</a>
```

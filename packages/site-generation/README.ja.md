# @matra/site-generation

`@matra/site-generation`はMarkdownコンテンツとMatraのページ・レイアウトから
静的サイトを生成します。`matra.site.yaml`、`matra.site.json`、
`matra.site.matra`で設定するファイル方式のAPIと、JavaScriptからページを
直接登録するAPIを提供します。

## 要件

Node.js 22以降を推奨します。projectにinstallします。

```sh
npm install @matra/site-generation
```

## ファイル方式での生成

project rootにsite設定を作成します。

```yaml
version: 1
site:
  pages: pages
  layouts: layouts
  defaultLayout: default
  output: dist
```

`pages/`以下にMarkdownページを配置します。通常の`.md`はcontentとして
公開されます。実行するMatraページとlayoutは`.matra.md`を使い、
FrontMatterの`matra.entry`でentry pointを指定します。次のようにbuildします。

```js
import { buildSite } from "@matra/site-generation"

const outputs = await buildSite(process.cwd())
console.log(`Generated ${outputs.length} files`)
```

`buildSite()`はsite設定を読み込み、ページ・layout・文書を収集してサイトを
生成し、生成fileのpathを返します。`matra.site.yaml`、`matra.site.json`、
`matra.site.matra`は同じversioned schemaを使用します。

`buildSitePreview(directory)`は同じビルドを実行し、ローカル配信用に`files`、
`outputDirectory`、`routes`（ルートから出力相対パスへのmap）、`basePath`、`notFound`を返します。

設定の`site.hooks.module`に信頼する`.mjs`を指定すると、`pages`・`markdown`・`assets`フックを
ファイル方式と組み合わせられます。入力、出力、監視は[フックの契約](../../spec/site-generation.ja.md#cliのページmarkdownフック)
を参照してください。フックはsandboxやtimeoutなしで実行されます。
`assets`と`pages`の戻り値の共通`data`は`0.4.1`から利用できます。

## JavaScriptからの直接登録

ページdataがすでにJavaScriptにあり、中間fileを作らずMatraに直接渡す場合は
`generateSite()`を使います。

```js
import { generateSite } from "@matra/site-generation"

const products = [
  { slug: "first", title: "First product", description: "Product details" },
  { slug: "second", title: "Second product", description: "More details" },
]

const outputs = await generateSite({
  root: process.cwd(),
  defaultLayout: "default",
  layouts: {
    default: { source: "html { head {}; body { ...page.content } }" },
  },
  templates: { product: { source: "main { h1 { page.data.title }; p { page.data.description } }" } },
  pages: products.map(product => ({
    kind: "matra",
    route: `/products/${product.slug}/`,
    template: "product",
    data: product,
  })),
})
console.log(`Generated ${outputs.length} files`)
```

各ページは`kind`（`"matra"`または`"markdown"`）、`route`、`source`文字列を
指定します。Matraページでは`source`の代わりに名前付き`template`を指定できます。
テンプレートは一度だけコンパイルし、その`document`と記事側の`document`・`route`を区別して診断します。
`data`、`layout`、`document`は任意で、ページdata、使用layout
（`layout: false`で無効化可能）、diagnosticと相対link解決に使う論理文書pathを
指定します。`layouts`と`components`は名前から`{ source, document? }`へのmapです。

テンプレートとlayoutが`site.documents`を使わない場合、
`includeDocumentsInTemplates: false`を指定すると空Listを渡し、描画時の全文書一覧のコピーを避けます。
既定値は`true`です。Markdown変換、リンク検証、ページのdataとcontent、route、出力管理は変わりません。

両APIはlayout、asset、base path、再利用可能なMatra部品に対応します。
Matra部品は`fn Name(props, children) { ... }`で定義し、単一の文書nodeを返します。
子要素なしの呼び出しは`Name(props)`または`Name(props, List())`と書きます。
markup属性では`<meta name="description" content=page.data.description />`のように
ページdataのmemberを直接参照できます。
設定schema、入力規則、部品の動作、出力保証の詳細は
[サイト生成の契約](../../spec/site-generation.ja.md)を参照してください。

HTML出力ではpropsなしListのchildrenを再帰的に平坦化するため、条件分岐などが返すListに`...`は不要です。
`if`の分岐は最後の式の値だけを返すため、複数の要素を`["List", ...elements]`にまとめます。
文書値ではList nodeを保持し、props付きListはHTML rendererが拒否します。

## Markdownとブログの出力

既定のMarkdown変換はそのままです。site-generation `0.4.x`で、サイトに`npm install @matra/markdown-unified@^0.1.3`し、
`markdown: "unified"`（ファイル設定では`site.markdown`）を指定すると、
YAML frontmatter・GFM・数式（MathML）・見出しID・目次・抜粋を利用できます。
目次は`page.data.toc`、抜粋は`page.data.excerpt`から参照できます。
独自構文が必要な場合だけ[公式プリセット](../markdown-unified/README.md)にプラグインを渡してください。

`generateSite()`の`markdown`には`async ({ body, document, metadata }) => ...`も指定できます。
戻り値は文書ノード列、または`{ content: ノード列, data: 派生フィールド }`です。
リンク・画像に本文先頭を1とする`position.start.line`を付けると、Matraが変換後のURLを検証し、
frontmatterを含めた元記事の行番号を報告します。HTML文字列をそのまま挿入することはありません。

`publicDir: "public"`は、従来の`assets`とは別に`public/favicon.ico`を`/favicon.ico`のように
元のパスで公開します。`notFound: "/404/"`は、指定ページの通常のルートを残しながら
同じHTMLを`/404.html`にも出力します。どちらも既存の衝突・symlink検証、ステージング、
manifestによる不要ファイルの削除の対象です。

## 出力の安全性

入力を検証し、公開前にページを生成します。生成fileはstageを経てまとめて公開され、
生成・検証に失敗した場合は既存出力を維持します。manifestで生成fileを追跡し、
次回の成功buildで不要になった生成fileを削除しますが、追跡されていないfileは
削除しません。入力symlinkとproject root外のpathは拒否されます。

templateへ渡す`page`・`site`内のJavaScript/YAML配列は再帰的にList nodeへ変換します。
`page.content`・`site.documents`もListで、要素数は`length(list)`で取得します。

## ライセンス

MIT

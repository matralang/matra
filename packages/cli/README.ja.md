# Matra CLI

[English](./README.md) | [日本語](./README.ja.md)

`@matra/cli`は`matra` commandを提供します。Matra projectの初期化、
単一ページ文書と複数ページサイトのbuild、front matterで宣言された
npm/Python依存関係のinstall、localの開発previewを行えます。

## インストール

Node.js 22または24が必要です。

```sh
npm install --global @matra/cli
```

## クイックスタート

```sh
matra init hello
cd hello
matra build
matra dev
```

`matra init`は、`index.md`（FrontMatter、Matra構造、JavaScript data）、
`@matra/styles`由来の編集可能な`matra.css`とそのlicense file、
`.gitignore`を生成します。出力先directoryは既存であってはなりません。

`matra build`はcurrent directoryの`index.md`をcompile・実行し、
`dist/index.html`、`dist/matra.css`、`dist/matra.css.LICENSE`を生成します。
生成されたHTMLはbrowserで直接開けます。閲覧にnetworkは不要です。

`matra dev`は`127.0.0.1:3000`（`--port`で変更可能）でprojectを配信し、
変更を検知して再buildします。browserをreloadすると変更を確認できます。

## SVG出力

Matraの出力に`svg` nodeを含めると、`matra build`は生成HTMLへinline SVGとして出力します。
SVGの属性は明示し、`viewBox`も指定してください。

```matra
html {
  head { title { "SVG example" } }
  body {
    svg(width=64 height=64 viewBox="0 0 64 64") {
      circle(cx=32 cy=32 r=20 fill="tomato") {}
    }
  }
}
```

## `@matra/graphics`でグラフを作る

JavaScript packageとして`@matra/graphics`を宣言し、build前に`matra install`を実行します。
`.js` moduleのnamed exportはMatra nodeとして使えるため、生成HTMLへinline SVGで出力されます。

````markdown
---
matra:
  entry: main.matra
  values: [charts.js]
  javascript:
    packages: ["@matra/graphics"]
---

```main.matra
html {
  head { title { "四半期売上" } }
  body {
    main {
      h1 { "四半期売上" }
      charts.chart
    }
  }
}
```

```charts.js
import { lineChart } from "@matra/graphics"

export const chart = lineChart(
  [
    { x: 1, y: 24 },
    { x: 2, y: 32 },
    { x: 3, y: 28 },
  ],
  { title: "四半期売上", xLabel: "四半期", yLabel: "売上" },
)
```
````

```sh
matra install
matra build
```

## コマンド

```text
matra init DIRECTORY
matra init --template blog DIRECTORY
matra build
matra install [DOCUMENT] [--yes]
matra deps install [DOCUMENT] [--yes]
matra deps install (npm|python) DOCUMENT [--yes]
matra deps update (npm|python) DOCUMENT [--yes]
matra site install [--yes]
matra site build
matra site dev [--port PORT]
matra dev [--port PORT]
matra --version
```

外部moduleを使うには、文書のfront matterの`matra.javascript.packages`と
`matra.python.packages`にpackage名を列挙し、`matra install`
（alias: `matra deps install`）で両ecosystemを準備します。既定の文書は
`index.md`です。`matra deps install`はnetworkアクセス前に確認を求め、
npmのlifecycle scriptは無効化されます。

## 複数ページサイト

CLIは宣言的なsite生成workflowにも対応します。`matra.site.yaml`、
`matra.site.json`、または`matra.site.matra`を作成し、`pages/`配下に
contentを置いて、`matra site install`と`matra site build`を実行すると
`dist/`配下にrouteが生成されます。設定schemaと制限は
[site-generation契約](../../spec/site-generation.ja.md)を参照してください。

CLI `0.5.0`では`matra init --template blog my-blog`でブログを開始できます。`cd my-blog`して
`matra site dev`を実行してください。記事一覧・共通レイアウト・記事テンプレート・
本文専用のCSS・公開ファイル・ルートの`404.html`を含むCloudflare Pages設定がそろいます。
プレビューは設定、記事、テンプレート、部品、画像などの追加・変更・削除を監視します。
`basePath`と404を反映し、生成したルートとファイルだけを配信します。
出力先にある未追跡ファイルは配信しません。編集後はブラウザーを再読み込みしてください。
CLIはsite-generationとstylesに依存しますが、unifiedは同梱しません。
利用する場合だけ**ブログ内**で`npm install @matra/markdown-unified@^0.1.3`を実行し、`site.markdown: unified`を指定します。

### JSフック

信頼する`.mjs`を`site.hooks.module`に明示すると、`pages`・`markdown`・`assets`フックを
`matra site build`と`matra site dev`の両方で使えます。設定・実行順・監視方法は
[サイト生成の契約](../../spec/site-generation.ja.md#cliのページmarkdownフック)を参照してください。
`assets`と`pages`の戻り値の共通`data`は生成器`0.4.1-preview.1`から利用できます。

公開済みの生成器previewとプリセットを同じプロジェクトに入れる場合、両方の対応版を指定します。
安定版プリセット`0.1.3`のpeer範囲には生成器previewは含まれません。

```sh
npm install --save-dev @matra/site-generation@0.4.1-preview.1 @matra/markdown-unified@0.1.4-preview.1
npm ls @matra/site-generation @matra/markdown-unified
```

`npm install`でlockfileを更新してください。`npm ci`だけでは依存関係は更新されません。

## セキュリティ上の注意

信頼できる文書のみをbuildしてください。build中に選択されたJavaScriptと
Pythonが実行され、OS sandboxやtimeoutはありません。

## ライセンス

MIT

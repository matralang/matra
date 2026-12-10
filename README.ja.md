# Matra

[English](./README.md) | [日本語](./README.ja.md)

Matraはpnpm workspaceのmonorepoとして管理されています。公開パッケージは
`@matra/*` scopeで提供します。

Morphion nodeの構築とJSON交換表現は`[head, ...children]`、列はList nodeに統一しました。
移行方法は[Core 0.5.0の移行ガイド](https://github.com/matralang/matra/blob/20449f57e9dc778d6497d5e2f6fd9084e5c6823d/spec/morphion-migration.ja.md)を参照してください。

## 仕様

- [Matra Language White Paper v0.3（日本語）](spec/whitepaper-v0.3.ja.md) — 設計思想、
  文書モデル、実行・出力の到達点と旧実装からの変更。
- [Matra Specification（ソース文法v0.3）](spec/README.md)
- [Matra Specification（日本語）](spec/README.ja.md)
- [v0.3の完成範囲案とrelease条件](spec/release-v0.3.ja.md)

## Webページの検証サンプル

[1つのMarkdown文書](packages/html/examples/web-page.md)に説明・Matraの構造・
JavaScriptのデータと関数をまとめ、HTML文書と同梱CSSを生成します。
Node.js 22/24、pnpm、repository指定のRust toolchainを用意して実行します。

```sh
pnpm install --frozen-lockfile
pnpm example:web-page
pnpm test:web-page
```

`packages/html/examples/dist/index.html`をブラウザで開いてください。生成後はオフラインで
閲覧できます。実装済みの`.js.part`を使う作例で、標準JavaScript module・npm・Python連携は
この経路に含みません。

## Matraのビルドツール（開発版）

`@matra/cli`の`matra init`で、設定ファイルや依存関係を手作業で組み立てずに
最初のページを作れます。macOS・Linux・Windowsのx64 / arm64向けにNode.js同梱フォルダーと
ZIPを各対象環境で作成・検証する開発用スクリプトと6構成のCIを用意しました。
commit `2056aee`の[配布CI run 41005130597](https://github.com/matralang/matra/actions/runs/41005130597)で
6構成すべてのCLI test・ZIP作成・再展開検証が成功しました。
ローカル実動確認はmacOS / arm64でも行っています。署名・公証は行っていません。

### 実験的配布を試す

[0.3.1-alpha.1 Pre-release](https://github.com/matralang/matra/releases/tag/build-tools-v0.3.1-alpha.1)から、
OS・CPUに合うZIPとchecksumを取得できます。興味のある開発者向けで、安定版ではありません。
取得・checksum確認・展開・PATH設定の案内と検証範囲はreleaseページを参照してください。
利用側のNode.js・pnpm・Rustは不要です。専用インストーラーは未提供です。

Node.js 22/24とnpmを使う別の導入経路もあります。安定版をversion固定で導入します。

```sh
npm install --global @matra/cli@0.3.2
matra init hello
cd hello
matra build
matra dev
```

詳細と公開記録は[npm導入経路](spec/build-tools-release.ja.md#npm導入経路の公開準備)を参照してください。
ブログ雛形と複数ページプレビューにはCLI `0.3.3`が必要です。上記の公開済み`0.3.2`には含まれません。
[今回のnpm候補と検証手順](spec/build-tools-release.ja.md#ブログ向けnpm候補-033)を参照してください。

**WindowsのChromeで「危険なダウンロードがブロックされました」と表示される報告があります。**
原因は未特定で、誤検知とは確認できていません。警告時は取得・実行を中止してください。
保護機能の無効化や警告の無視は推奨しません。checksumは安全性を保証するものではありません。

### repositoryから試す

Node.js 22/24、pnpm、repository指定のRust toolchainを用意し、repository rootで
次を実行します（PATHの設定例はmacOS/Linux向けです）。

```sh
pnpm install --frozen-lockfile
pnpm --filter @matra/core run build
pnpm --filter @matra/html run build
export PATH="$PWD/node_modules/.bin:$PATH"
matra init hello
cd hello
matra build
```

Windowsではrepositoryの`node_modules/.bin`をPATHに追加し、同じ`matra`コマンドを使います。
生成先は**まだ存在しないディレクトリ**を指定します。空のディレクトリも上書きしません。
親ディレクトリは事前に存在する必要があります。生成するファイルは次のとおりです。

```text
hello/
  index.md           # FrontMatter・Matra・JavaScriptデータを含む文書
  matra.css          # @matra/stylesのCSS。自由に編集可能
  matra.css.LICENSE  # CSSのライセンス
  .gitignore         # /dist/と.matra内の実行時生成物を除外
```

入口は`index.md`、CSSは`matra.css`、出力先は`dist/`に固定しています。
`matra build`は現在のディレクトリで文書をコンパイル・実行し、`dist/index.html`、
`dist/matra.css`、`dist/matra.css.LICENSE`を生成・更新します。
`dist/index.html`はブラウザで直接開け、閲覧にネットワーク接続は不要です。
未知の出力ファイルは削除せず、出力先のsymlinkは拒否します。
build時には文書内で選択されたJavaScriptとPythonが実行されます。OS sandboxやtimeoutはないため、
信頼する文書のみをbuildしてください。
通常のliterate API・`matra-literate` CLI・文法は変更していません。
`runLiterate()`には、検証済みhost dataを渡す追加の`globals` optionがあります。
利用時には同梱compiler Wasmとmanifestを使い、Rust・pnpm・ネットワークは不要です。
現在の開発版の準備とpack検証ではRust・pnpmが必要です。

Front Matterの`matra.javascript.packages`と`matra.python.packages`にはpackage名だけを記述し、
`matra install`（`matra deps install`も同義）で両方をまとめて準備します。文書の省略時は`index.md`、
別の文書は`matra install pages/example.md`で指定します。
`matra deps install npm index.md`と`matra deps install python index.md`で個別にも準備できます。
versionは初回install時に自動解決され、文書別のlockに記録されます。通常のinstallはlockを維持し、
`matra deps update npm index.md`または`matra deps update python index.md`で明示的に更新します。
生成物は`.matra/deps/`以下にまとまり、`matra build`は依存をinstallしません。
lockによる依存versionの再現が必要な場合は、`.matra/deps/`内の`package-lock.json`、
`matra.python.lock.json`とPython wheelをcommitしてください。生成時の`.gitignore`はこれらを追跡対象にし、
`node_modules`などの実行時生成物を除外します。lockは文書ごとに分かれ、Python lockはwheel本体を参照します。
network access前に確認し、npm lifecycle scriptは無効にします。Python wheel準備にはPATH上のPython 3とpip
（または`MATRA_PYTHON`）が必要で、`py3-none-any` wheelだけに対応します。

JavaScriptとPythonの外部packageを使う例です。以下を`index.md`に保存し、`matra install`の後に
`matra build`を実行します。

````markdown
---
matra:
  entry: main.matra
  values: [slug.js, domain.py]
  javascript:
    packages: [lodash-es]
  python:
    packages: [idna]
---

```main.matra
main {
  p { slug.value }
  p { domain.value }
}
```

```slug.js
import { kebabCase } from "lodash-es"
export const value = kebabCase("Hello Matra")
```

```domain.py
import idna
value = idna.encode("例え.テスト").decode()
__all__ = ["value"]
```
````

### 宣言的な複数ページサイト

別経路として、`matra.site.yaml`、`matra.site.json`、静的Matra設定の`matra.site.matra`を
使うサイト生成機能があります。`pages/`以下の通常のMarkdownは文書データとして扱い、
実行するページと共通layoutだけを`.matra.md`にします。`matra site build`で
`dist/`以下へroute形式のHTMLを生成します。schemaと制約は
[サイト生成の実装契約](./spec/site-generation.ja.md)を参照してください。
従来の単一ページ`matra build`とは独立しています。
ブログの雛形は`matra init --template blog my-blog`、プレビューは`matra site dev`で利用できます。
[公式unifiedプリセット](./packages/markdown-unified/README.md)でGFM・数式・目次・抜粋を追加でき、
[記事本文だけのCSS](./packages/styles/README.md)はサイトのテーマに合わせて設定できます。
サイト内の実行ページとlayoutの依存は、`matra site install`で一括準備できます。
確認を省略する場合は`matra site install --yes`を使います。
`site.components`で指定したディレクトリの`.matra`には`fn Card(props, children) { ... }`のように
部品を定義でき、ページ・layoutから`Card(title="見出し") { p { "本文" } }`として再利用できます。
XML風の`<Card title="見出し" />`や従来の関数呼び出しも使えます。
部品は通常のHTMLへ展開され、FrontMatterやShadow DOMは不要です。

`matra site build`と`matra site dev`では、信頼できるJSモジュールを設定してページの直接登録や
Markdown変換を行えます。設定・監視・安全上の注意は[フックの契約](./spec/site-generation.ja.md#cliのページmarkdownフック)を参照してください。

JavaScriptでページデータを管理する場合は、`@matra/site-generation`の`generateSite()`へ
直接渡せます。設定ファイル・ページごとのFrontMatter・中間Markdownは不要です。

```js
import { generateSite } from "@matra/site-generation"

await generateSite({
  defaultLayout: "default",
  layouts: {
    default: { source: "html { head {}; body { ...page.content } }" },
  },
  components: {
    Card: { source: "fn Card(props, children) { article { h2 { props.title }; ...children } }" },
  },
  pages: [{
    kind: "matra",
    route: "/",
    source: 'Card({ title: page.data.title }, ["List", p { page.data.body }])',
    data: { title: "見出し", body: "本文" },
  }],
})
```

`pages`を既存のデータ配列から`map()`で作れば、同じテンプレートを複数routeで使えます。
`source`には`readFile()`したMatraソース文字列も渡せます。
このAPIはCore `0.3.1`・site-generation `0.1.0`・CLI `0.3.2`以降に含まれます。

### ローカルプレビュー

作成したプロジェクト内で実行します。

```sh
matra dev
```

初回build後、`http://127.0.0.1:3000/`をブラウザで開きます。
`index.md`、`matra.css`、`matra.css.LICENSE`の変更を監視して自動で再buildします。
ブラウザの再読み込みは手動です。自動リロードやブラウザの自動起動は行いません。
ポートが使用中ならエラーで終了します。`matra dev --port 3001`で変更できます。
外部公開せず、`127.0.0.1`だけで待ち受けます。
配信対象は生成HTML・CSS・CSSライセンスだけで、文書sourceやその他のファイルは配信しません。

初回buildの失敗は起動エラーとして終了します。起動後のbuild失敗はターミナルに表示し、
配信対象への応答をHTTP 503（plain textのdiagnostic）にします。
前回のファイル出力は残し、修正後の再build成功で配信を再開します。
Ctrl+Cでサーバーと監視を停止します。

`pnpm test:cli`で初期化・単一ページ/サイト生成・エラー処理を、
`pnpm test:literate:package`でCLI・サイトエンジン・テンプレート・CSS・compilerをpackして
checkout外・外部コマンドなしでinit/build/site/devが動くことを検証します。

### Node.js同梱ZIPの作成

作成側にはNode.js 22/24、pnpm、repository指定のRust、`tar`・`zip`・`unzip`と
ネットワーク接続が必要です。Windowsでは`tar`と標準Windows PowerShell / .NETのZIP機能を使い、
`zip`・`unzip`コマンドは不要です。repository rootで依存を導入してから実行します。

```sh
pnpm install --frozen-lockfile
pnpm distribution:build
```

公式Node.js `24.17.0`のアーカイブを取得し、
[固定checksum](packages/cli/distribution/node.json)を検証してから展開します。
Matraのpackageをpackし、実行時依存だけを自己完結したフォルダーへまとめます。
compiler Wasmと対応manifest、テンプレート、CSS、各ライセンス、`versions.json`を含みます。
npm・pnpm自体は同梱しません。

実行しているOS・CPU向けに作成します。cross buildは行いません。
対象は`darwin-arm64`、`darwin-x64`、`linux-arm64`、`linux-x64`、`win32-arm64`、`win32-x64`です。
Linuxは公式Node.jsが対応するglibc環境向けで、Alpine / muslは対象外です。
出力は`dist/releases/matra-0.3.3-TARGET/`、同名の`.zip`と`.zip.sha256`です。
作成中のフォルダーとZIPの再展開先で、日本語・空白を含むパスへの移動、PATHが空の環境での
起動・init/build/dev・変更監視・終了、compilerとライセンスの存在を検証します。
Windowsは`matra.cmd`によるinit/buildと同梱Node.jsによるdevを検証し、
テスト終了時はdevプロセスを終了します（Ctrl+Cの対話操作は自動検証していません）。
既存の成果物は上書きしません。再作成は`pnpm distribution:build --output dist/another-release`
のように別の出力先を指定してください。ZIPのbyte単位の再現性は保証しません。
`versions.json`にはsource commitと作業ツリー変更の有無も記録します。

利用者はZIPを展開し、**展開したフォルダー**をPATHへ追加するだけで利用できます。
起動コマンドは同梱Node.jsを使うため、利用側のNode.js・pnpm・Rust・ネットワークは不要です。
手順は[配布物の説明](packages/cli/distribution/README.ja.md)を参照してください。
実体のフォルダーを指定し、起動コマンドだけを別の場所へ移動・symlinkしないでください。

```sh
export PATH="/absolute/path/to/matra-0.3.3-darwin-arm64:$PATH"
matra init hello
cd hello
matra build
matra dev
```

Windows PowerShellでは、展開したフォルダーを次のようにPATHへ追加します。

```powershell
$env:Path = "C:\path\to\matra-0.3.3-win32-x64;$env:Path"
matra init hello
cd hello
matra build
matra dev
```

展開済みフォルダーは`pnpm distribution:verify dist/releases/matra-0.3.3-darwin-arm64`
で再検証できます。macOSのdownload承認が必要になる場合があります。
開発版のため署名・公証は行っていません。
[配布CI](.github/workflows/distribution.yml)は6つのnative runnerでCLI test・ZIP作成・再展開を行い、
成功したZIPとchecksumを7日間のActions artifactとして保存します。
実験的Releaseの添付物は別に保存され、Actionsの期限では削除されません。
配布版のversionはCLIに合わせ、Core・HTML・compiler ABIとは区別します。
手動実行でDraft Pre-releaseを作成する準備は[試験配布手順](spec/build-tools-release.ja.md)を参照してください。
通常CIはDraftを作成せず、手動CIも一般公開は行いません。

## 移植性の方針

Matraの中心目標は、共通APIと対応パッケージで作った同じプロジェクトを、
Windows・macOS・Linuxでソースや設定を書き換えずに依存解決・起動・ビルド・実行できることです。
任意の外部CLIとの互換性より、依存関係を含む移植性を優先します。
Android・iOSは当面Web動作または一部サポートを想定します。

これは今後の正式サポートに向けた目標であり、現時点の動作保証ではありません。
現在の資産、保証範囲、未決のAPI設計、段階的な検証計画は
[移植性方針と共通ランタイムのロードマップ](spec/portable-runtime.ja.md)を参照してください。

v0.3の小さな実動版はNode.jsホストを使います。同じサンプルをMatra製compilerでWasmへbuildし、
共通API経由で入力fileの読み込み・Matraでの処理・結果の書き出しを実行します。
Node.js 22/24、pnpm、Rust toolchainを用意し、repository rootで実行してください。

```text
pnpm portable -- build crates/matra-seed/examples/portable main.matra main.wasm
pnpm portable -- run crates/matra-seed/examples/portable main.wasm
```

パッケージ管理、npm・Python連携、独立したruntimeの配布はこの実動版に含めません。
3 OS検証のCI定義はありますが、正式サポートの宣言ではありません。

## 文芸的プログラミング文書

`@matra/core/experimental/literate`はNode.js 22/24向けの実験的APIで、
文芸的プログラミング文書をbuild・実行します。信頼した文書コードを実行し、
OS sandboxやtimeoutは保証しません。compiler Wasmを同梱するため、導入後にRustは不要です。
標準JavaScript module・npm・Python連携は未実装です。
[Core APIと制限](packages/core/README.ja.md#実験的なnodejs向けliterate-api)と
[文芸的プログラミング仕様](spec/literate-modules.ja.md)を参照してください。

## パッケージ

- [`@matra/core`](packages/core)
- [`@matra/cli`](packages/cli)
- [`@matra/command`](packages/command)
- [`@matra/graphics`](packages/graphics)
- [`@matra/html`](packages/html)
- [`@matra/math`](packages/math)
- [`@matra/math-compute-engine`](packages/math-compute-engine)

各パッケージは、Coreが定義するツリー表現とparser / renderer境界を共有しながら、
HTML、Math、Graphics、実行環境統合などのdomain-specificな責務を分担します。

## XML-style markup

文書ノードは XML-style markup としても記述できます。属性は文字列、本文は text と子要素として
解釈し、空白を保持します。既存の `tag(attrs) { ... }` も引き続き使用できます。
`<>` は Matra node の境界を明示する補助記法で、`.class` shorthand も使用できます。

```matra
<article>
  <p.lead>Hello <strong>Matra</strong>!</p>
  <img src="image.png" />
</article>
```

XML 全体や HTML の省略・補正規則には対応しません。範囲と制約は
[文法仕様](spec/grammar.ja.md#xml-style-markup)を参照してください。

## Compiler bootstrap

Rust seed compilerとMatra製bootstrap compilerの開発状況は
[`crates/matra-seed`](crates/matra-seed/README.ja.md)を参照してください。

## Website

公式サイト・ドキュメント・Playgroundは
[`matralang/website`](https://github.com/matralang/website) で管理しています。
旧`apps/website`は削除済みで、このworkspaceのbuild・test・deploy対象には含みません。

## Development

```sh
pnpm install
pnpm run build
pnpm test
pnpm run lint
```

英語文書は`name.md`、対応する日本語文書は`name.ja.md`とします。
JavaScript / TypeScriptなどのformatにはBiomeを使用します。`pnpm run format`でformatできます。

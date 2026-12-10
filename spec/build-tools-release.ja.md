# ビルドツールの試験配布手順

[English](./build-tools-release.md) | [日本語](./build-tools-release.ja.md)

## バージョンと公開の境界

初回の候補は`0.3.1-alpha.1`です。[CLI package](../packages/cli/package.json)のversionを
配布フォルダー・ZIP・`matra --version`の正本にします。
Core・HTMLの`0.3.0`やcompiler ABIは変更しません。
`versions.json`に個別のpackage version、compiler manifest、Node.js versionとchecksum、
source commit、dirty状態、lockfile checksumを記録します。

タグ名は`build-tools-v0.3.1-alpha.1`です。言語releaseの`v0.3.0`とは区別します。
npm publishは行いません。Draft Pre-releaseの作成と一般公開は別操作です。
以下は管理者向けの手順であり、この文書を追加しただけではタグ・Draft・公開は作成されません。

## 1. 候補を固定する

変更をcommit・pushしてreviewを完了し、候補commitの通常CIを確認します。
配布CIの6対象と、既存portable CIの6構成の両方が成功している必要があります。
CLIのversionと[release notes](../packages/cli/distribution/RELEASE-NOTES.md)を確認します。
同じversionを使い回さず、修正で配布物が変わる場合は新しい候補versionを付けます。

対象commitを明示して、承認後にタグを作成します。

```sh
git tag -a build-tools-v0.3.1-alpha.1 APPROVED_FULL_COMMIT_SHA -m "Matra build tools 0.3.1-alpha.1"
git push origin refs/tags/build-tools-v0.3.1-alpha.1
```

タグは移動・上書きしません。workflowがdefault branchに存在しない間は、
GitHubのworkflow_dispatchを利用できない場合があります。先にworkflowをdefault branchへ導入するか、
利用可能になってから実行してください。

## 2. 手動CIでDraftを準備する

```sh
gh workflow run distribution.yml \
  --ref build-tools-v0.3.1-alpha.1 \
  -f create_draft=true
```

通常のpush・PR・入力なしの手動実行ではDraftを作りません。
通常CIでも6対象のZIPをLinuxへ集約し、checksum・出典・compilerの一致と展開互換性を検証します。
WindowsのZIP entryも`/`区切りで保存し、他OSで警告なく展開できることを確認します。
lockfileとCoreのparser生成元・生成先はLFでcheckoutし、Windowsの改行変換による
checksumの差異やparser再生成後のdirty sourceを防ぎます。
CoreのTypeScript出力もLFで固定し、Windowsの既定改行による追跡済み生成物の差分を防ぎます。
追跡済みの生成JS・型定義もLFでcheckoutし、再生成前後でGitの改行属性を一致させます。
手動の`create_draft=true`だけが、次のすべてを満たした後にDraftを作成します。

1. 既存タグのcommitとcheckoutしたHEADが一致し、sourceがcleanである
2. 6対象のnative CIでinit/build/dev・ZIP再展開検証が成功する
3. 今回のrunから12ファイル（ZIP 6つとchecksum 6つ）だけを取得する
4. 各ZIPのchecksum、配布version、対象、source commit、dirty=false、lockfile checksum、
   Node.js pin、package version、compiler manifestとWasmのhashを検証する
5. 日英release notesを付けて`--draft --prerelease --latest=false --verify-tag`で作成する

Draft作成jobだけに`contents: write`を与え、通常のbuildはread権限で実行します。
既存releaseは上書きしません。失敗時はrunログとDraftの実際の状態を確認してください。
Draft作成後にasset添付が失敗した場合、部分的なDraftが残る可能性があります。
自動削除・再公開はせず、承認を得てDraftを整理してから再実行します。

## 3. 公開前の確認

- Draftのタグ・commit・version・6対象のZIPとchecksumを確認する
- 同梱のライセンス、日英の導入手順、制限、署名・公証なしの記載を確認する
- DraftからZIPを実際にdownloadしてchecksumを検証する
- macOS / Windowsの実機で展開・PATH設定・init/build/devを試す
- WindowsのCtrl+CとmacOSのdownload承認は対話操作でも確認する
- Linuxはglibc環境向けであることを確認する（Alpine / muslは対象外）

自動CIはGatekeeperやWindowsの対話操作、未知の全環境を保証しません。
失敗時は公開を止めて新しい候補を作ります。ZIPのbyte再現性は保証しません。

## 4. 承認後だけ公開する

Draftの内容と実機確認結果を共有し、別途公開承認を得てから実行します。

```sh
gh release edit build-tools-v0.3.1-alpha.1 --draft=false --prerelease --latest=false
```

公開後もPre-release扱いを維持し、latestや安定版にはしません。

## 初回の実験的公開

`0.3.1-alpha.1`は興味のある開発者向けの試験配布として6対象の既存ZIPを公開する承認を得ました。
2026-10-31に[Pre-release](https://github.com/matralang/matra/releases/tag/build-tools-v0.3.1-alpha.1)として公開しました。
sourceは`164b168f8e0d38501db934ff7f79141c4c04cf3b`、
[作成CI](https://github.com/matralang/matra/actions/runs/41039927410)は全job成功です。
Draftの全12添付物の取得と出典検証、macOS arm64の実ZIP検証を完了しました。
Windows Chromeの危険ブロックは原因未特定、Windowsの対話操作とmacOSのdownload承認は未確認として、
releaseページとREADMEへ明記します。誤検知や安全性を断定せず、警告時は取得・実行を止める案内とします。
これは初回の公開判断の記録で、将来の候補の失敗を自動的に許容する規則ではありません。
release本文だけを更新し、既存ZIP・checksum・タグは変更しません。
同梱READMEには後から報告されたChromeの問題がないため、取得前にreleaseページの最新案内を確認してください。
npm公開・website deployは行いません。

## npm導入経路の公開準備

技術書典向けに、Node.js 22/24とnpmを利用する別経路を用意しました。
CLI `0.3.2-alpha.0`とStyles `0.1.0`はnpm公開済みの実験版です。
後続のCLI `0.3.2-alpha.1`も2026年11月12日に公開しました（公開記録を参照）。
キャンペーンの案内・サポート期間を限定することと、配布物の利用期限は別です。
期間やサポート内容は未決定で、公開したpackageを期間終了時に削除しません。
既存のZIPとGitタグは変更していません。

利用コマンドは次のとおりです。

```sh
npm install --global @matra/cli@0.3.2-alpha.1
matra --version
matra init hello
cd hello
matra build
matra dev
```

`hello`は存在しないディレクトリとし、`dist/index.html`または表示されたlocalhostのURLで
結果を確認します。ブラウザの再読み込みは手動、終了はCtrl+Cです。WindowsではPowerShellでも
同じコマンドを使います。グローバルコマンドが見つからない場合はnpm prefixとPATHを確認します。
PowerShellのスクリプト実行制限により失敗する場合は`npm.cmd`と`matra.cmd`を使います。
buildは文書中のJavaScriptを実行するため、信頼する文書だけを使ってください。
OS sandboxとtimeoutは保証しません。npm導入はNode.jsが必要で、同梱ZIPとは別経路です。

公開前に、cleanな候補commitを固定し、CLIが依存するCore・HTML・site-generationの
指定versionとnpm上の実物・integrityを照合します。CLI・Core・site-generationをpackし、
変更のないCommand `0.1.0`とStyles `0.1.0`はregistryのtarballを取得して、Windows/macOS × Node.js 22/24の
[専用CI](../.github/workflows/npm-cli.yml)で隔離prefixへのnpm global install、
`--version`、init/build/dev、部品の生成と失敗時の出力保持を確認します。この検証は
候補Core・site-generationのlocal tarballと既公開Command・StylesをCLIと同時にインストールするため、registry上のCLI単独installを
保証するものではありません。実機でPATH設定、ブラウザ表示とCtrl+Cも確認します。
候補の修正後は再検証します。

公開は別途承認を得た後に行います。npm上のversionが未使用であることと公開権限を確認し、
Coreを先に、その依存先のCommandとsite-generationを次に、最後にCLIを`preview`タグで公開します。
Styles `0.1.0`は公開済みです。公開後、空の環境で
CLIのみを上記コマンドでregistryから取得し、init/build/devとintegrityを再確認します。
失敗時はwebsiteを公開せず原因を調査し、必要なら新versionを準備します。
websiteの準備中表示を外すのはregistry検証と公開承認の後です。

```sh
pnpm --filter @matra/core publish --tag preview --access public
pnpm --filter @matra/command publish --tag preview --access public
pnpm --filter @matra/site-generation publish --tag preview --access public
pnpm --filter @matra/cli publish --tag preview --access public
npm view @matra/core@0.3.1-site.1 dist.integrity
npm view @matra/command@0.1.0 dist.integrity dependencies
npm view @matra/site-generation@0.1.0-site.3 dist.integrity dependencies
npm view @matra/styles@0.1.0 dist.integrity
npm view @matra/cli@0.3.2-alpha.1 dist.integrity dependencies
```

### 2026年11月7日の公開記録

承認に基づき、source commit `e378ed600a267b75cf70cafd08b7bf31246f2212`から
Styles `0.1.0`、CLI `0.3.2-alpha.0`の順にnpm公開しました。専用branchからの公開に
`--no-git-checks`を使用し、事前にcleanなcheckoutとremoteのcommit一致を確認しました。
[npm CLI CI](https://github.com/matralang/matra/actions/runs/42368119700)の4構成、
[ZIP配布CI](https://github.com/matralang/matra/actions/runs/42368119652)と
[portable CI](https://github.com/matralang/matra/actions/runs/42368119621)の6構成が成功しました。
Windows 11 x64 / Node.js 24.19.0で利用者がtarballを実機導入し、init/build、
ブラウザ表示とCtrl+Cを確認しました。macOS arm64 / Node.js 24.17.0では
registryからCLIのみを隔離prefixに導入し、init/build/devとブラウザ表示を確認しました。
両packageのregistry integrityは候補commitのpackと一致しました。

- CLI integrity: `sha512-1SBVjZgfLn2ammi+8K7j3EeYnL4CNZVRiN+UAw+ZsZQCzHurca4Qj5xx0EVBBp49L1dM/dVHwQBD9xlAqpQQeQ==`
- Styles integrity: `sha512-wwaL93dZ83xir5ygumYpcD/2DHwyuS9XxJ/Y2ar4oINthOWOlyb1Y+s+dD+SZnKolHRifDfgFF7HvzoBLiHzLw==`
- 両packageに`preview`と`latest`が付いています。CLIの`latest`は公開前の`0.0.0-stage`から
  実験版`0.3.2-alpha.0`へ変化しました。復元せず進める利用者の判断を記録します。
- 既存ZIPやGitタグは変更していません。Windows実機でのregistryからの再導入は未確認です。

### 2026年11月12日の公開記録

承認に基づき、source commit `e297c3cbfe1eacf96609da0c0e3fa46bb6ba1d41`から
Core `0.3.1-site.1`、Command `0.1.0`、site-generation `0.1.0-site.3`、
CLI `0.3.2-alpha.1`の順にnpm公開しました。公開当時の4 packageの`preview` tagは候補を指し、
`latest`は従来の値を維持しています。Styles `0.1.0`は既公開です。
[npm CLI CI](https://github.com/matralang/matra/actions/runs/43127441219)、
[配布CI](https://github.com/matralang/matra/actions/runs/43127441245)の6対象、
[portable CI](https://github.com/matralang/matra/actions/runs/43127441444)がすべて成功しました。

- Core integrity: `sha512-FIV721ltIYt8Mwyhn6aI6C+gAIR/X81LvMxqpmH97FJ2Et7LhnmklBMfnKMiZg2NMx534E6Jicna8WiwjtZ3Zw==`
- Command integrity: `sha512-u3TR7t6fzevxw818+DuoOezqqse6kW6PmYq7QNfve5p6rc5ZqgPZ88p8axkvlLtANjiUk4n+JAjZVtSz1flfrQ==`
- site-generation integrity: `sha512-jWgjfG7i247ge8IB6juGpuM3O1b7eVh2pHSflT2rxVALNTciXjHA9S5oojdg6oMWECvfAlhBvGzeo3ZUx08TQg==`
- CLI integrity: `sha512-Eszw10KYemu0VIw4CORQzCfbURWrK0AFq9FxE2l2n5b3kDaNsKsriUkWSKCkLtolBgy4pNjNua1a1uxgNJmLOA==`
- Styles integrity: `sha512-wwaL93dZ83xir5ygumYpcD/2DHwyuS9XxJ/Y2ar4oINthOWOlyb1Y+s+dD+SZnKolHRifDfgFF7HvzoBLiHzLw==`

Node.js 24.17.0 / npm 11.13.0のmacOS環境で、registryからCLI単独を一時prefixへglobal installし、
registry tarballとintegrityが一致すること、`matra --version`、init/build/devを確認しました。
Windows実機でのregistry installと対話的な操作は未確認です。npm package公開のみを行い、
website deploy、既存ZIP、Git tagは変更していません。

### Core browser向け公開記録

2026年11月12日、承認に基づきsource commit `c483462263bf5ef7abada1bcca556d03a3f5d11c`から
Core `0.3.1-site.2`をnpm公開しました。`preview`はこのversionを指し、
`latest`は`0.3.0`のままです。他package、website deploy、既存ZIP、Git tagは変更していません。
[npm CLI CI](https://github.com/matralang/matra/actions/runs/43144528020)、
[配布CI](https://github.com/matralang/matra/actions/runs/43144527886)、
[portable CI](https://github.com/matralang/matra/actions/runs/43144527820)が成功しました。

- Core integrity: `sha512-WulRgpt6STO9WgM5Sw06qzPQlUIIPvwyKSTTgsDtDORtAzruRwI8tadFaSluWBT5lkfgufrvIfXRARr1qkkl8w==`
- macOS / Node.js 24.17.0 / npm 11.13.0で、registryから新規consumerへ導入し、
  同期・非同期browser entryとJavaScript blockを確認しました。registry integrityは
  事前に検証したtarballと一致しました。
- Core単体のminify・ESM分割計測は初期16,045 bytes、追加122,139 bytes、
  総量138,184 bytesです。websiteとWorker全体の容量・browser動作は未検証です。

### Matra部品対応の公開候補と記録

関数形式のMatra部品を含むnpm候補を準備し、2026年11月12日に公開しました。
以下は準備時の契約と検証記録です。公開結果は末尾に記録します。

| Package | 候補version | pack時の関連依存 |
| --- | --- | --- |
| `@matra/core` | `0.3.1-site.3` | compiler ABIは`matra-value-1`のまま |
| `@matra/site-generation` | `0.1.0-site.4` | Core `^0.3.1-site.3`、HTML `^0.3.1-site.0` |
| `@matra/cli` | `0.3.2-alpha.2` | Core `0.3.1-site.3`、site-generation `0.1.0-site.4` |

Command `0.1.0`、HTML `0.3.1-site.0`、Styles `0.1.0`は再公開しません。
既公開CommandのCore依存`^0.3.1-site.1`は候補Coreも受理するため、
registryのCommand・Stylesと候補3 packageを使った隔離npm installで実際の解決先を検証します。
候補versionは準備時のregistry一覧では未使用です。公開直前にも再確認します。

部品は`site.components`で登録した`.matra`に`fn Card(props, children) { ... }`として定義し、
ページ・layoutから`Card({ title: "見出し" }, [p { "本文" }])`で呼び出します。
通常のHTMLへ展開し、Shadow DOM・新文法・JavaScriptからの直接ページ登録APIは含みません。
候補のpackと隔離installでは、依存version・Coreの解決先、init/build/install/dev、
Markdownと実行ページの部品再利用、入れ子、escape、basePath、
循環エラー時の旧HTML・manifest保持を確認します。

公開前には変更をcommit・pushしてcleanな候補commitを固定し、更新したnpm CLI CIの4構成、
配布CIの6対象、portable CIを確認します。ローカル検証だけで他OS・Node.js版の成功とはしません。
既存のZIP、Git tag、website deploy、npmのtagは準備作業では変更しません。
公開は別途承認を得た後、Core → site-generation → CLIの順で`preview`へ行い、
`latest`は維持します。Commandは上記の旧手順例とは異なり、この候補ではpublishしません。
公開後はregistryからCLI単独を導入して再検証します。

#### ローカルの準備検証

macOS arm64 / Node.js 24.17.0 / npm 11.13.0で、候補3 packageのpack、
既公開Command・Stylesのregistry tarballとの隔離global install、上記のsmoke検証が成功しました。
HTMLもregistryの`0.3.1-site.0`を使い、CLI・site-generation・CommandのCore解決先が
候補`0.3.1-site.3`で一致することを確認しました。
関連40 test、`pnpm run lint`（build・型checkを含む）、`git diff --check`も成功しました。
Coreのtarballには新APIの型定義とcompilerを含み、compiler manifestのversion・ABI・hashと
Stage 2/3一致の記録を確認しました。Windows、Node.js 22、remote CIはこの候補では未確認です。
検証したtarballのintegrityは次のとおりです。候補の修正・再pack後は再検証します。

- Core: `sha512-6/T6kS8NqlLZ7P5UhXmDz6zRmYENkuy85TKJaKPT9zHkqRhx6Y9pK3xycnPBTF/4KQ4f1GXvaD7G+1la7Yzc5Q==`
- site-generation: `sha512-DTFuQuiKGI048SbBq87GR5k40cJMDAQ4mFKh3I2dOxJsabooHcZqsHNPBbShlGR3oj+rhk1XVb8rkdlU/ajK/Q==`
- CLI: `sha512-quUxdEFH1M7F0NYWIxA0HCzh6BBn34miVItoBMBSkGZ4XFwLFiSn8KQ6KZr8m4om28qhb0ZvTMb3RVVpuKRRDA==`

#### 公開結果

承認に基づき、候補commit `47d59b182b0617f10e96b2a870db68d08af9ef64`の
[npm CLI CI](https://github.com/matralang/matra/actions/runs/43153547957)の4構成、
[配布CI](https://github.com/matralang/matra/actions/runs/43153547942)の6対象と出典検証、
[portable CI](https://github.com/matralang/matra/actions/runs/43153547928)の6構成の成功を確認しました。
非対話環境からのCore公開はnpmの追加認証要求で停止したため、利用者が対話環境で公開を完了しました。
registryで上記3 packageのversion・依存・integrityを照合し、
各tarballの実bytesが準備検証済みtarballと一致することを確認しました。

- 3 packageの`preview`は上記候補versionを指します。
- `latest`はCore `0.3.0`、site-generation `0.1.0-site.0`、CLI `0.3.2-alpha.0`のままです。
- macOS arm64 / Node.js 24.17.0 / npm 11.13.0で、registryからCLI
  `0.3.2-alpha.2`だけを一時prefixへglobal installし、version・init/build・site install/build、
  部品の入れ子・escape・basePath、devのHTTP 200と本文を確認しました。
- Windows実機でのregistry installと対話操作は未確認です。website deploy、既存ZIP、Git tagは変更していません。

```sh
npm install --global @matra/cli@0.3.2-alpha.2
```

### JavaScript直接ページ登録の公開候補と記録

Core `0.3.1-site.4`、site-generation `0.1.0-site.5`、CLI `0.3.2-alpha.3`を2026年11月12日に公開しました。
以下は準備時の契約と検証記録です。公開結果は末尾に記録します。
`generateSite()`と`buildMatraProgram()`を追加し、JavaScriptのroute・source・layout・dataを
中間Markdownなしで部品へ渡します。既存のファイル方式、文法、compiler ABIは維持します。
Command `0.1.0`、HTML `0.3.1-site.0`、Styles `0.1.0`は再公開しません。

候補をpackし、既公開依存との隔離npm installで直接ページ登録、複数ページへのprops連携、
escape、中間入力ファイルなし、失敗時の旧HTML・manifest保持を検証します。
通常のinit/build/site/install/devも維持し、npm CLI CIのWindows/macOS × Node.js 22/24、
配布6対象とportable CIの成功後、承認済みの公開をCore → site-generation → CLIの順で進めます。
`preview`だけを更新し、`latest`、既存ZIP、Git tag、website deployは変更しません。
追加認証で停止した場合は対話環境で公開し、公開後にregistryのintegrityとCLI単独導入を再検証します。

候補のlint、関連52テスト、`test:literate:package`、隔離npm smokeは成功しました。
検証したtarballのSHA-512 integrityは次のとおりです。

```text
@matra/core@0.3.1-site.4
sha512-wTam4blLSwrcTGyqqmOt1BNFUXOAbbvs2q6VdRcGZkTMr09mPxM2WWDLAIU3PDCOu8FyqpajOqXwMhz6l6/mIA==
@matra/site-generation@0.1.0-site.5
sha512-6hwjWxhYd2lPpbJ3pUgJT5U9qSIEcB0SeM57Iu2MMKor66evMvSuGpzYviez8GIkyfs/gG58iV0QVO/Bb+Pvzw==
@matra/cli@0.3.2-alpha.3
sha512-xfAO4F+42CV03FdOwtM/fBnS17z3M1/84FTzuMVYtOD3d0QoKt0pCPFXhVOwKj6iBJDELSGlrKCgUk1IPmN8gA==
```

#### 直接ページ登録APIの公開結果

候補commit `75b9713773b2b67fbd8787982a09555a4e5900bb`について、
[npm CLI CI](https://github.com/matralang/matra/actions/runs/43158810145)の4構成、
[配布CI](https://github.com/matralang/matra/actions/runs/43158810098)の6対象と出典検証、
[portable CI](https://github.com/matralang/matra/actions/runs/43158810116)の6構成が成功しました。
非対話環境でのCore公開はnpmの追加認証要求で停止し、利用者が対話環境で3 packageを公開しました。
registryから取得した3 tarballの実bytesとSHA-512 integrityは、上記の検証済み候補と一致しました。

- 3 packageの`preview`は上記の公開versionを指します。
- `latest`はCore `0.3.0`、site-generation `0.1.0-site.0`、CLI `0.3.2-alpha.0`のままです。
- macOS arm64 / Node.js 24.17.0 / npm 11.13.0で、registryからCLI `0.3.2-alpha.3`だけを
  一時prefixへglobal installし、依存version・Core解決先、version、init/build、site install/build、
  部品の入れ子・escape・basePath、devのHTTP 200と本文を確認しました。
- 同じ導入環境で直接ページ登録APIによる2ページ生成、props連携、escape、中間入力ファイルなし、
  不正source時の旧HTML・manifest保持を確認しました。
- Windows実機でのregistry installと対話操作は未確認です。website deploy、既存ZIP、Git tagは変更していません。

```sh
npm install --global @matra/cli@0.3.2-alpha.3
```

### 正式リリース候補 0.3.2（安定版）

CLI `0.3.2`をnpmの安定版として公開する候補です。中身は公開済み`0.3.2-alpha.3`
（候補commit `75b9713773b2b67fbd8787982a09555a4e5900bb`）と機能的に同一で、
versionとドキュメントの更新のみを含みます。文法、compiler ABI `matra-value-1`、
既存のファイル方式・直接ページ登録APIは変更しません。

| Package | 候補version | 備考 |
| --- | --- | --- |
| `@matra/core` | `0.3.1` | `0.3.1-site.4`と機能同一の安定版 |
| `@matra/html` | `0.3.1` | Core peerは`^0.3.0 \|\| ^0.3.1-site.0`を維持 |
| `@matra/site-generation` | `0.1.0` | Core `^0.3.1`、HTML `^0.3.1`に依存 |
| `@matra/cli` | `0.3.2` | 依存は候補versionへ固定 |

Command `0.1.0`とStyles `0.1.0`は再公開しません。既公開Commandの
Core依存`^0.3.1-site.1`は安定版`0.3.1`を受理します。site-generationのHTML依存が
`^0.3.1`になるため、HTMLも`0.3.1`として公開します。
[npm CLI CI](../.github/workflows/npm-cli.yml)はHTML tarballも候補としてpackし、
隔離installへ含めるよう更新しました。

公開は別途承認を得た後、Core → HTML → site-generation → CLIの順で行います。
安定版のため`--tag preview`を付けず、既定の`latest`で公開します。
これによりCLIの`latest`が実験版`0.3.2-alpha.0`を指す状態も是正されます。
`preview`タグは変更しません。

```sh
pnpm --filter @matra/core publish --access public
pnpm --filter @matra/html publish --access public
pnpm --filter @matra/site-generation publish --access public
pnpm --filter @matra/cli publish --access public
npm view @matra/core@0.3.1 dist.integrity
npm view @matra/html@0.3.1 dist.integrity peerDependencies
npm view @matra/site-generation@0.1.0 dist.integrity dependencies
npm view @matra/cli@0.3.2 dist.integrity dependencies
```

公開前にはcleanな候補commitを固定し、lint・関連test、npm CLI CIの4構成、
配布CIの6対象、portable CIの成功を確認します。公開後はregistryからCLI単独を
隔離prefixへ導入し、依存解決・version・init/build/dev・integrityを再確認します。

既知の制限と範囲は次のとおりです。

- Windows実機でのregistry installと対話操作は未確認のまま公開します。
  既知の制限としてここに明記し、報告があれば調査します。
- build-tools ZIPチャネルは引き続き未署名の実験的配布です。
  [verify-release.mjs](../packages/cli/scripts/verify-release.mjs)のprerelease必須の
  制約は安定版公開に合わせて撤廃しましたが、タグ一致・clean checkout・6対象の
  検証要件は維持します。`0.3.2`のZIP Draft作成はnpm公開とは別の判断であり、
  作成する場合も従来どおり手動承認とPre-release扱いを維持します。
  既存のZIP・Gitタグ・websiteは変更しません。

#### ローカルの準備検証

macOS arm64 / Node.js 24.17.0で、候補4 package（Core・HTML・site-generation・CLI）のpackと、
registryの既公開Command `0.1.0`・Styles `0.1.0`のtarballを使った隔離prefixへのnpm global
installが成功し、依存解決・version・init/build・部品・直接ページ登録・失敗時の出力保持・
devのsmoke検証を通過しました。CLIの37 testのうち36件が成功し、1件はskipされました。
markdownlint、biome、
`git diff --check`も成功しました。検証したtarballのSHA-512 integrityは次のとおりです。
候補の修正・再pack後は再検証します。

```text
@matra/core@0.3.1
sha512-sjaQr1EJt84OVCHFdkl/3o5oRxZ+e7DOVzTfzW208o+ehol6PBPWrucNj4SyMLNqqh1RSxczoa6amngeciG0tw==
@matra/html@0.3.1
sha512-pUbM+NYUAEVJYSQxo7unupnsqFbUd7D9q+Eyg2j3xQ+ENz2sQpnRfEuv4XHUn/r2pnmhFTS7MF7eyGS18TRh8A==
@matra/site-generation@0.1.0
sha512-InBIgSfb6kUdZ4JJlTJJ2j9Zrd77BkWAX93/Woouaa5zw/HNL6HDpzmxQCQo9fbzoKmhPGQTmWm+IS27wIqUpA==
@matra/cli@0.3.2
sha512-fTPi/tpN1EUiKoQ31SjLSZkZLCKgPKovTXP7xYCsDZ9a0um9BNxUcIAJfHcwd6eog5cIMRBQWgpeG3GuHn7TDw==
```

#### 正式版の公開結果

2026年11月21日、利用者がCore `0.3.1`、HTML `0.3.1`、site-generation `0.1.0`、
CLI `0.3.2`をnpmへ公開しました。候補commitは`e51e1f08321bb22fdcb283e50dfe5a75f0a1b807`です。
[npm CLI CI](https://github.com/matralang/matra/actions/runs/44906871324)の4構成、
[配布CI](https://github.com/matralang/matra/actions/runs/44906871375)の6対象と出典検証、
[portable CI](https://github.com/matralang/matra/actions/runs/44906871397)が成功しました。

- 4 packageの`latest`は上記の安定版を指し、Core・site-generation・CLIの`preview`は従来のままです。
- registry上のversion・依存・integrityと、取得した4 tarballのSHA-512を確認し、
  上記の検証済み候補のintegrityと一致しました。
- macOS arm64 / Node.js 24.17.0 / npm 11.13.0で、registryからCLI `0.3.2`だけを
  一時prefixへglobal installし、依存version・CoreとHTMLの解決先、version、init/build、
  devのHTTP 200と本文を確認しました。
- Windows実機でのregistry installと対話操作は引き続き未確認です。

### ブログ向けnpm候補 0.3.3

2026-12-01の**公開前**の準備記録です。ブログ機能の開発元commitは`61f1eee`、
配布候補ブランチに適用したcommitは`5cceba9`です。
下表の4つはnpmで未使用のversionであることを確認しました。今回の準備ではpublish・dist-tag更新・Gitタグ作成・ZIP公開は行いません。

| npmパッケージ | 安定版候補 | 導入先 |
| --- | --- | --- |
| `@matra/site-generation` | `0.2.0` | CLIの依存、またはJS APIを使うサイト |
| `@matra/styles` | `0.2.0` | CLIの依存、または記事用CSSを使うサイト |
| `@matra/markdown-unified` | `0.1.0`（初回） | プリセットを使うサイトだけ。CLIや言語コアには同梱しない |
| `@matra/cli` | `0.3.3` | `site-generation@0.2.0`と`styles@0.2.0`に固定 |

Core `0.3.1`・HTML `0.3.1`・Command `0.1.0`は**再公開しません**。検証にはcheckoutのビルドではなく、
public registryから取得して`dist.integrity`と照合した配布物を使いました。プリセットのsite-generationへの
peer依存は任意の`^0.2.0`です。グローバルCLIを使う場合、サイトにプリセットだけを入れても生成器のコピーは増えません。

#### tarballを検証する

新しい空ディレクトリで`pnpm pack`のworkspace依存書き換えも含めて検証します。
以下はリポジトリルートでの例です。[npm CI](../.github/workflows/npm-cli.yml)でも同じ組み合わせを使用します。

```sh
out="$(mktemp -d)"
for pkg in site-generation styles markdown-unified cli; do
  pnpm --filter "@matra/$pkg" pack --pack-destination "$out" || exit 1
done
npm pack @matra/core@0.3.1 @matra/html@0.3.1 @matra/command@0.1.0 --ignore-scripts --pack-destination "$out"
npm run verify:npm-cli -- \
  "$out/matra-cli-0.3.3.tgz" "$out/matra-styles-0.2.0.tgz" \
  "$out/matra-command-0.1.0.tgz" "$out/matra-core-0.3.1.tgz" \
  "$out/matra-site-generation-0.2.0.tgz" "$out/matra-html-0.3.1.tgz" \
  "$out/matra-markdown-unified-0.1.0.tgz"
```

macOS arm64のNode.js `22.23.5`（npm `10.9.9`）と`24.17.0`（npm `11.13.0`）で、
同じ候補ファイルを隔離prefixと空のサイトに導入しました。通常の`init/build/dev`、ブログ雛形、
公開CSS・404、プリセットなしの生成、サイトだけに追加したプリセットでの見出しID・MathML・GFM・リンク解決、
`site dev`のHTTP応答が成功しました。JS APIのローカル導入では厳密なpeer解決、公開入口からの名前付き
テンプレート・フックの利用、失敗時の出力保持も検証済みです。[今回の4つのSHA-512](./build-tools-release.md#verified-candidate-integrities)
はこの検証を通ったtarballの値です。再packして値が変わった場合は再検証してください。

[初回の配布CI](https://github.com/matralang/matra/actions/runs/46535682223)ではWindows x64・arm64で、
ブログプレビューのテスト中に8.3形式のパスを受け取ったネイティブのディレクトリ監視が異常終了しました。
CLIが監視対象を正規のパスに変換するよう修正し、CLIのtarballだけを差し替えて再検証しました。
公開には初回候補ではなく、上記リンクの更新後のintegrityを使います。

#### 公開の前後

1. 最終候補をcleanなcommitに固定し、npm CI（macOS/Windows × Node.js 22/24）、配布CIの6対象、portable CIを確認します。
   **このローカル検証はリモートCIの成功、Windows実機検証、公開後のCLI単独導入を意味しません。**
2. 4 versionの空き、`@matra`の公開権限、候補のintegrityを再確認し、別途公開承認を得ます。
3. 承認後のみ、検証済みtarballを**site-generation → styles → markdown-unified → CLI**の順に
   `npm publish ./<検証済みファイル>.tgz --access public --tag latest`で公開します。`preview`は動かしません。
4. `npm view <パッケージ>@<version> dist.integrity`と`dist-tags.latest`を照合し、空の環境でregistryから
   CLI `0.3.3`単独を導入します。ブログ雛形にプリセット `0.1.0`をローカル追加してbuild/devを再確認します。

#### npm公開結果

2026-12-01に上記4 packageをnpmの`latest`へ公開しました。registryのintegrityは
[検証済み候補の値](./build-tools-release.md#verified-candidate-integrities)と一致し、
既存の`preview`は変更されていません。macOS arm64 / Node.js 24でregistryからCLI単独を導入し、
サイトローカルにプリセットを追加したブログのbuild・devを確認しました。
Gitタグ・GitHub Release・ZIPの公開は行っていません。Windows実機でのregistry導入と対話操作は未確認です。

### Markdownプリセット 0.1.1 npm候補

対象は`@matra/markdown-unified@0.1.1`のみです。`f3e29e3`のKaTeX `katexStrict`設定と旧HTML移行例を含み、
既定のMathML、`trust: false`、生HTMLのescapeを維持します。CLI・site-generation・Core・HTML・数式packageは
公開対象ではありません。特にcheckout内の未公開Core変更を`0.3.1`としてpack・公開しません。
`^0.1.0`指定の利用者は更新可能ですが、設定とプラグインはJavaScript factoryからのみ利用できます。

候補tarballのintegrityは次のとおりです。変更後の再packでは再検証が必要です。

```text
sha512-WLVVoswy/C3K3oBGlp4bVfX6nEOdIayJ1v5f75N+2X2ljspOJAkonzfODBEmmix+8nkeLA0Lr8lss59+uynHMQ==
```

macOS arm64 / Node.js 24.17.0 / npm 11.13.0で、候補とregistryから取得したCLI `0.3.3`、
styles `0.2.0`、Command `0.1.0`、Core `0.3.1`、site-generation `0.2.0`、HTML `0.3.1`を
隔離導入しました。ブログbuild/devに加え、公開済み生成器と候補の組み合わせで既定の警告、
`katexStrict: "ignore"`、MathML、無効な数式のエラーを確認しました。
リポジトリの関連testとlintも成功しています。Node.js 22・Windows・候補commitのリモートCIは未確認です。

公開前にcleanな候補commitを固定し、[npm CI](../.github/workflows/npm-cli.yml)の4構成、
versionの空き、公開権限、tarballのintegrityを再確認します。**別途承認後のみ**検証済みtarballを
`npm publish ./<検証済みファイル>.tgz --access public --tag latest`で公開します。公開後にregistryの
integrity・`latest`と、空のconsumerで公開済み生成器との動作を確認します。npm公開・Gitタグ・ZIP公開は別操作です。

#### 0.1.1 公開結果

2026-12-01、候補commit `6ef1ef3158efdbc0f574abf0d1b5127b46bfbde6`のtarballをnpmへ公開しました。
追加認証は利用者が対話環境で完了しました。registryのintegrityは上記の候補と一致し、`latest`は`0.1.1`です。
[npm CI](https://github.com/matralang/matra/actions/runs/46550681106)のmacOS・Windows × Node.js 22・24は成功しました。
macOS arm64 / Node.js 24で、registryからプリセットと公開済み生成器を直接導入し、strict警告の制御、
MathML、HTML escapeと無効な数式のエラーを確認しました。Windows実機でのregistry導入と対話操作は未確認です。
Gitタグ・GitHub Release・ZIPの公開は行っていません。

### site-generation 0.2.1 npm候補

対象は`@matra/site-generation@0.2.1`のみです。`includeDocumentsInTemplates: false`は
テンプレート向けの文書一覧を省略し、既定動作とMarkdown処理・出力管理を維持します。
Core `0.3.1`とHTML `0.3.1`をregistryから使用し、未公開のCore変更は公開しません。
既公開CLI `0.3.3`はsite-generation `0.2.0`に固定されるため、この更新は直接登録API向けです。

macOS arm64 / Node.js 24で候補tarballと公開済みCore・HTMLを隔離導入し、
新option、出力、CLIのbuild/dev、プリセットを検証しました。候補のintegrityは次のとおりです。

```text
sha512-2t9C+OXcOjqBPNnxBA6PIhXotqb7A1KjmLbkhrW7hhYiGBaY0uTqLUAm0IsyvjbI4iks3y6rCU5JF8uTAsfGsw==
```

公開前にcleanな候補commit、npm CIの4構成、versionの空きと公開権限を確認し、
検証済みtarballを公開します。公開後にregistryのintegrity・`latest`と隔離導入を確認します。

#### 0.2.1 公開結果

2026-12-03、候補commit `25bc8885c56a6e64c95d9a51cd1f5d221ba91322`のtarballをnpmへ公開しました。
追加認証は利用者が対話環境で完了しました。registryのintegrityは上記の候補と一致し、
`latest`は`0.2.1`、既存のpreviewタグは変更されていません。
[npm CI](https://github.com/matralang/matra/actions/runs/47069764700)の4構成、
[配布CI](https://github.com/matralang/matra/actions/runs/47069764800)、
[portable CI](https://github.com/matralang/matra/actions/runs/47069764621)が成功しました。
macOS arm64 / Node.js 24でregistryから隔離導入し、既定の文書一覧、省略時の空配列、
Markdown出力を確認しました。Windows実機でのregistry導入と対話操作は未確認です。
Gitタグ・GitHub Release・ZIPの公開は行っていません。

### HTML子配列のnpm候補

対象はHTML `0.4.0`、site-generation `0.3.0`、markdown-unified `0.1.2`、CLI `0.4.0`です。
HTMLの子配列は再帰的に平坦化され、従来のJSON表示とは異なります。旧利用者へ自動適用しないよう
HTMLとsite-generationはminorを上げます。プリセットはsite-generation `0.2.x`と`0.3.x`の双方を
optional peerとして受理します。CLIは新しいHTMLとsite-generationを固定します。
Core `0.3.1`、Command `0.1.0`、styles `0.2.0`はregistryの公開済み版を使用します。
npm公開前に候補tarballの隔離導入とCIを確認し、HTML、site-generation、markdown-unified、CLIの
順に公開します。Gitタグ・GitHub Release・ZIPは対象に含みません。

macOS arm64 / Node.js 24で候補と公開済み依存を隔離導入し、CLIのbuild/dev、配列の出力、
新旧site-generationとプリセットの組み合わせを検証しました。候補のintegrityは次のとおりです。

```text
html:             sha512-nfEDusyucEnu7KfSHblqA5u/DotfYT2dMjlFOti232ulb3ibtbkpt8F5KyBZfSsg37RAgxda19IcOY2Oq7w8vA==
site-generation:  sha512-K+VOMFuJeWzA2XIxk+aTMuvPeZVg+n9USLWnChuNfpuXCNgiMdzt7ECsqmuXzY28q1Y8OlsmgjT5QlygiExbKw==
markdown-unified: sha512-BspKPdPnf2bSJhoo/GdiC+qu4seS1CcZXfS9o6yiVIGisCYDt8msyG5ZN6c3GF0ONiYmxKpd4r9jL7+gL+elCQ==
cli:              sha512-pYKDUMx4ybbHpGG+yMF4CZOvdNQZqNbJeS84AkztEQZJ45zDyCX3m3+3H69mUqUX6pdrqwdqj0YKtvof7Py0Dg==
```

#### 公開結果

2026-12-03、候補commit `f627b19934eb5ca74c8b2e904f3f699b3f7b3771`から4 packageをnpmに公開しました。
追加認証は利用者が対話環境で完了しました。registryのintegrityは候補と一致し、各`latest`は
候補versionを指します。既存のpreviewタグは変更していません。
[npm CI](https://github.com/matralang/matra/actions/runs/47113770292)、
[portable CI](https://github.com/matralang/matra/actions/runs/47113770267)、
[配布CI](https://github.com/matralang/matra/actions/runs/47113770178)は成功しました。
配布CIはmacOS Intelのcompiler生成の時間切れ後、失敗分の再実行で成功しました。
macOS arm64 / Node.js 24でregistry公開版を隔離導入し、CLI単独のブログbuild、
候補tarballのbuild/dev、子配列の出力、新旧generatorとプリセットの組み合わせを確認しました。
Windows実機でのregistry導入と対話操作は未確認です。Gitタグ・GitHub Release・ZIPの公開は行っていません。

### Core文法とフォーカス表示のnpm候補

Core `0.4.0`、Command `0.2.0`、Graphics `0.2.2`、HTML `0.4.1`、site-generation `0.4.0`、
styles `0.2.1`、markdown-unified `0.1.3`、CLI `0.5.0`を候補とします。
Coreの未公開変更には、一般文書の文法・APIの破壊的変更が含まれます。
markup属性の非引用変数参照、stylesのフォーカス表示も含みます。
詳しくは[文法仕様](./grammar.ja.md)を参照してください。

CLIが新しいCoreとstylesを使用するよう依存を更新します。HTMLのCore peerと
Markdownプリセットのsite-generation peer、およびGraphicsのCore peerは、
既存範囲を保ちつつ新versionも受理します。
公開前に各tarballを隔離環境で検証し、候補commitのnpm CI、配布CI、portable CIを確認します。
検証したtarballを依存先から順に`latest`へ公開します。Gitタグ・GitHub Release・ZIP公開は対象外です。

macOS arm64 / Node.js 24で候補tarballの隔離導入を行い、CLIのbuild/dev、markup属性の変数参照、
フォーカス表示、旧generatorとのプリセット互換性を確認しました。候補のintegrityは
[英語版の一覧](./build-tools-release.md#npm-candidates-for-core-grammar-and-focus-indicators)を参照してください。
Graphics候補と公開済みCore `0.3.1`、候補Core `0.4.0`の組み合わせも検証しました。

#### 公開結果

2026-12-04、候補commit `59b3cef1003d0674f96c624b8015f14b9f3dfdb8`の8 packageをnpmへ公開しました。
追加認証は利用者がターミナルで完了しました。registryのintegrityは候補と一致し、
各`latest`は候補versionを指します。
[npm CI](https://github.com/matralang/matra/actions/runs/47241923569)、
[配布CI](https://github.com/matralang/matra/actions/runs/47241923700)、
[portable CI](https://github.com/matralang/matra/actions/runs/47241923647)は成功しました。
macOS arm64 / Node.js 24で公開済みCLIを単独導入し、init/build、markup属性の変数参照、
フォーカス表示を確認しました。GraphicsとMarkdownプリセットも公開版で検証しました。
Windows実機でのregistry導入と対話操作は未確認です。Gitタグ・GitHub Release・ZIPの公開は行っていません。

### markup属性のmember参照のnpm候補

Core `0.4.1`とCLI `0.5.1`を候補とします。Coreはmarkup属性のドットによるmember参照を
互換拡張し、CLIは新しいCoreを固定します。site-generation `0.4.0`は既存のCore依存範囲で
新versionを受理します。候補tarballの隔離検証と候補commitのCI確認後、Core、CLIの順に
`latest`へ公開します。Gitタグ・GitHub Release・ZIP公開は対象外です。

macOS arm64 / Node.js 24で候補tarballと公開済み依存を隔離導入し、CLIのサイトbuild、
markup属性のmember参照とHTML escapingを検証しました。候補のintegrityは次のとおりです。

```text
core: sha512-gF/e/xTFzzAY8SDbHNmlFUBERmt9YdPGh3lrl1tUziPMImvMjKNAGxgjacbmcPj7NhZghwIv5RZO0C/EPY8F2Q==
cli:  sha512-nBMIWlTRol86WkEr+1oCWaM/IPIRZa2V++EKLuxyqRWqsRgxsYLwl88knulOhkcNXEGykg1cMvw80K+CXdkS9A==
```

#### 公開結果

2026-12-04、候補commit `322a42aae33dbc48b9d2b9f73f632e7831070ac3`から両packageをnpmに公開しました。
追加認証は利用者がターミナルで完了しました。registryのintegrityは候補と一致し、
各`latest`は候補versionを指します。[npm CI](https://github.com/matralang/matra/actions/runs/47255155862)、
[portable CI](https://github.com/matralang/matra/actions/runs/47255155868)、
[配布CI](https://github.com/matralang/matra/actions/runs/47255155924)は成功しました。
npmとportableのCIはキャンセルされたmacOSジョブを再実行しました。
macOS arm64 / Node.js 24で公開済みCLIを隔離導入し、markup属性のmember参照とHTML escapingを
確認しました。Windows実機でのregistry導入と対話操作は未確認です。
Gitタグ・GitHub Release・ZIPの公開は行っていません。

### サイトフックのnpm preview候補

対象は`@matra/site-generation@0.4.1-preview.0`、`@matra/markdown-unified@0.1.4-preview.0`、
`@matra/cli@0.5.2-preview.0`です。信頼するJSモジュールによるページ登録とMarkdown変換を
`site build`・`site dev`で利用できます。プリセットのpeer範囲に生成器の候補版を追加し、
既存の安定版との互換性を維持します。Core・HTML・Command・Stylesは再公開しません。

macOS arm64 / Node.js 24で候補tarballと公開済み依存を隔離導入し、build・dev・フックの失敗時の
出力保持、候補生成器とプリセットのpeer解決を検証しました。候補のintegrityは次のとおりです。

```text
site-generation:  sha512-uDXOS/nNrhusc7hoB+W6IAoEW9SxOVOQrdxZuWtwMbyQHCFCt0W6jYF8guBW7gDYuDPDo7iZxS5PL37X5x/7LQ==
markdown-unified: sha512-RZcCRJrKFE00YyufxiCkzT6lVlddMyL7TlgB64uMnQlqFsZxmIps5ChrYKOZoTdShnOwL6Y/9aBMMuU3gLf6RQ==
cli:              sha512-LwJBosMwO03k9OrIjXWTK+z4+ZOY5mc7LgQCgy01QfYrtO7qQN3PI+hp9mpdja1x5b+V2elQbqN59x+TIt/rpA==
```

候補commitのCIを確認してから、生成器、プリセット、CLIの順にnpmの`preview`へ公開します。
`latest`、Gitタグ、GitHub Release、ZIP、websiteは変更しません。
公開後はregistryのintegrity・dist-tagと、公開版の隔離導入を確認します。

#### 公開結果

2026-12-04、候補commit `f71d992694d7066cf45c1205e6f7b50694571efa`の3 packageをnpmの
`preview`へ公開しました。追加認証は利用者がターミナルで完了しました。
registryのtarballは検証済み候補とbyte単位で一致し、各`latest`は変更されていません。
[npm CI](https://github.com/matralang/matra/actions/runs/47273441403)、
[配布CI](https://github.com/matralang/matra/actions/runs/47273441497)、
[portable CI](https://github.com/matralang/matra/actions/runs/47273441622)が成功しました。
macOS arm64 / Node.js 24で公開済みCLIを単独導入し、フックによるbuild・dev・監視再buildを確認しました。
生成器とプリセットの公開版もstrict peer解決で導入しました。
Windows実機でのregistry導入と対話操作は未確認です。Gitタグ・GitHub Release・ZIPの公開は行っていません。

### サイトフック改善のnpm preview

2026-12-04、候補commit `0273ab6`から次の3 packageをnpmの`preview`へ公開しました。
追加認証は利用者がターミナルで完了しました。

- `@matra/site-generation@0.4.1-preview.1`
- `@matra/markdown-unified@0.1.4-preview.1`
- `@matra/cli@0.5.2-preview.1`

ローカルのlint・関連testと候補tarballの隔離検証に成功しました。registryのintegrityと
tarballは検証済み候補と一致し、各`latest`は変更されていません。macOS arm64 / Node.js 24で
公開済みCLIのbuild・dev・素材監視・転送と、生成器とプリセットのstrict peer解決を確認しました。
Windows実機でのregistry導入と対話操作は未確認です。Gitタグ・GitHub Release・ZIPは公開していません。

### サイトフック改善のnpm安定版

`@matra/site-generation@0.4.1`、`@matra/markdown-unified@0.1.4`、`@matra/cli@0.5.2`を
安定版としてnpmの`latest`へ公開しました。ディレクトリ単位のassets登録と`dev`の差分buildは
[サイト生成仕様の将来候補](./site-generation.ja.md#今後の改善候補)として記録し、今回の公開要件には含めません。
既存の`preview`タグは維持します。
Git tag、GitHub Release、ZIP公開は対象外です。

#### 公開結果

2026-12-04、候補commit `254576527f2a284856af1823c42245984a578b4c`から3 packageをnpmへ公開しました。
追加認証は利用者がターミナルで完了しました。registry上で3 packageすべての公開を確認し、
integrityは候補tarballと一致しました。
各`latest`は安定版を指し、既存の`preview`タグも維持されています。

```text
site-generation:  sha512-IGqjKFYjHaiBNxHre5ERyTr0dB5SDvXfdsECr17ZamSh+v4lgb/07RRcz7vpcXCtm8dfa4r3ub0ZHI3vjA/eTw==
markdown-unified: sha512-32ojh9OqWpsVldoCYgJFn/fqP/xlm+aQ2FHHFWV2k4EMjvrQJEgntp2ZwT64aYR60WU9CR5q7dCyC128j/Q3Yw==
cli:              sha512-k7Pm/4jgcDgoE3kijFjZOumtyi+4C6jIOGQwAaoS7FPAnejyoI+dj11ZXFh9n0kK/soskKU2AnWqdDv81/hfIQ==
```

[npm CLI CI](https://github.com/matralang/matra/actions/runs/47302291050)、
[portable CI](https://github.com/matralang/matra/actions/runs/47302291133)、
[配布CI](https://github.com/matralang/matra/actions/runs/47302291280)が成功しました。
関連test・lint、候補tarballのstrict peer隔離導入とCLI version確認も成功しました。
Git tag、GitHub Release、ZIP公開は行っていません。

### Morphion文書profileのnpm候補

2026-12-10の公開準備です。Core `0.5.0`、HTML `0.5.0`、Command `0.3.0`、
site-generation `0.5.0`、markdown-unified `0.1.5`、CLI `0.6.0`、Graphics `0.2.3`を
`latest`へ公開する方針です。
文書nodeのtag・props・children表現と、全node共通の0始まりのchildren操作、
`Morphion.get/has/with`、登録済み部品のnode構文呼び出しを含みます。
破壊的変更の範囲と移行例は[Morphion移行ガイド](./morphion-migration.ja.md)を参照してください。
HTMLのCore peerは`^0.5.0`に限定し、プリセットは旧生成器の対応を維持しつつ`^0.5.0`を追加します。

利用者のターミナルでCoreの357 test、Seed・Wasmの332 testが成功しました。
bootstrapはStage 1からStage 3まで文法適合とportable file I/Oが成功し、
Stage 2・3はキャッシュなしの再生成でもbyte単位で一致しました。Stage 1はキャッシュ利用です。
Node.js 24.17.0で関連test・lint・型チェックと候補tarballのstrict peer隔離導入が成功しました。
CLIのinit/build/dev、部品描画、サイトフック、ブログ、新旧生成器とプリセットの組み合わせを確認しました。
公開用CoreにもStage 2・3が一致するcompilerを同梱しています。
公開後のregistry照合と候補commitのCIは別途必要です。

検証済みtarballのintegrityは次のとおりです。再packで値が変わった場合は再検証してください。

```text
core:             sha512-4ua+kdk4Wd/08bif+lNn9P6d8Htw21ThWAa0spFYaxLJvLBngUz2slqRx/HzGbUzRa6g94ZwbuPGaJHmO/4dfw==
html:             sha512-8UJoOBRK/9DxK0d2CAHncnsWIHx1Hpa/OBQhjA6dpyFcACT0e2VE8P5qi4K/I2gD9zG9MA9V36+dLzMqHZaHuw==
command:          sha512-8Qztuk+2Mz0fUoHn2+Wy6Ue5Big7JHlLiArZYwFkbM1B1rBVgSF2EnDe2pM4qzoYiQckwMXno33k8ueb07S5Pg==
site-generation:  sha512-E9p6+KAtv5wYFO+WPz7f74ydWd4uWZbRYAx5t2KmHDzU86TBrpHcRHBQ9cFIRsuVHejcN5hu+xT8PsmpII0dMg==
markdown-unified: sha512-L2n+eoPR8Zjo9ihnNinuSZmjQPMxiKrzpAx80/OnqVF0OsPnslLuczSiFXB9u3pEiP3xHExB384S5pMw6ep0xA==
graphics:         sha512-0+OZYUB1NISIQ2MyVx3+8zpyiVQpBkrm81pBWSmtbLxJ8rta5QwInhlzlNBf77xPpSizzU8BLbjzM4EPDr1yxA==
cli:              sha512-x6XeLquxdE8601lRLW9yUPc06lTmCSR1ZPgTczDa893YRCwwje7zWKdsIDvLcAv1SPMXLzFEilLb1Rf578YC2Q==
```

未実装・未確定のMorphion種別、汎用正規化・交換形式、MathJSON連携は保留とし、
今回の公開要件には含めません。Styles、数式、Kernelのpackageは公開しません。
既存の`preview`、Git tag、GitHub Release、ZIP、websiteも変更しません。

候補tarballの隔離導入と関連test・lint、候補commitのCIを確認してから、
Core、HTML、Command、site-generation、markdown-unified、Graphics、CLIの順に検証済みtarballを公開します。
追加認証は利用者がターミナルで完了し、認証情報をチャットへ送らないでください。
公開後はversion・`latest`・integrityを照合し、registryからCLI単独を隔離導入してbuild/devを確認します。

初回候補`6592732`のnpm CIと配布CIは成功しましたが、portable CIはGraphicsのCore peer範囲で停止しました。
Graphics `0.2.3`に`^0.5.0`を追加して旧版対応を維持し、利用者の承認により公開対象へ追加します。
packed検証のpeer照合と旧配列構文の部品サンプルも更新して、候補commitのCIを再検証します。
修正後のGraphics 21 test・lint・型チェック、packed applied-route検証、packed literate検証が
Node.js 24で成功しました。公開用Graphics tarballもCore `0.5.0`とのstrict peer導入とSVG描画を確認しました。

#### Morphion文書profileの公開結果

2026-12-10、候補commit `20449f57e9dc778d6497d5e2f6fd9084e5c6823d`の7 packageを
利用者がターミナルで追加認証してnpmへ公開しました。registryのversionと各`latest`を確認し、
ダウンロードした7 tarballのSHA-512は上記の検証済みintegrityとすべて一致しました。
既存の`preview`・`next`・`site-preview`は維持されています。

[npm CI](https://github.com/matralang/matra/actions/runs/48453674501)、
[portable CI](https://github.com/matralang/matra/actions/runs/48453674428)、
[配布CI](https://github.com/matralang/matra/actions/runs/48453674606)はすべて成功しました。
macOS arm64 / Node.js 24.17.0でregistryからCLI `0.6.0`だけを隔離prefixへ導入し、
依存version、init、基本・ブログのbuild、公開プリセット追加後のbuildを確認しました。
基本・ブログのdevもHTTP 200と期待するHTMLを確認し、検証用serverは停止しました。
Windows実機でのregistry導入と対話操作は未確認です。
Git tag・GitHub Release・ZIP公開・websiteの変更は行っていません。

### Morphion移行診断のnpm patch公開

2026-12-10、Coreのみを`0.5.1`としてnpmの`latest`へ公開しました。
旧空配列とnodeの`.length`参照に移行先を案内する実行時診断を追加し、
移行ガイド・文法リンクを補正します。Core以外のpackage、Git tag、GitHub Release、
ZIP、website、VS Code Marketplaceは対象外です。

Coreの358 test、Rust seedの空node診断test、Biomeと`git diff --check`が成功しました。
候補tarballの隔離導入とregistryからの隔離導入で、TypeScriptとWasm双方の診断、
既存`length` propの挙動を確認しました。

source commit `98a06465de143d58956d06a4c9addc7fea25b76b`の候補tarballを公開しました。
追加認証は利用者がターミナルで完了しました。registryから取得したtarballのSHA-512は
候補tarballとbyte単位で一致し、`latest`は`0.5.1`を指しています。

```text
core: sha512-8piuXiJjWgAQIhsiru8lD1HQAE2IT+iLLEntf/mEzUYmZaa1/m+CvnhX9REcs0360NvOPH5iurb0De0d1/83RQ==
```

[npm CI](https://github.com/matralang/matra/actions/runs/48461581602)、
[portable CI](https://github.com/matralang/matra/actions/runs/48461581642)、
[配布CI](https://github.com/matralang/matra/actions/runs/48461582593)はすべて成功しました。
既存の`next`・`preview`・`site-preview`は維持されています。
Git tag・GitHub Release・ZIP・website・VS Code Marketplaceは変更していません。

### CLI 0.6.1のnpm公開

CLI `0.6.0`はCore `0.5.0`を厳密指定するため、Core `0.5.1`の移行診断をCLIから
利用できるよう、2026-12-10にCLI `0.6.1`のみをnpmの`latest`へ公開しました。
他のpackageは再公開せず、Git tag・GitHub Release・ZIP・websiteも変更していません。

Node.js 24.17.0で関連testとlintが成功しました。Windows専用testはローカルでは
skipしました。CLI候補tarballとregistry公開済みの依存を使う隔離検証で、
依存version、init/build/dev、サイト生成とプリセット互換性を確認しました。
CLI候補のみを別の隔離prefixに導入してもCore `0.5.1`が解決され、init/buildが成功しました。
候補commit `266d0d071345f84669c72b7e72a5ed6a6ac581d0`の
[npm CI](https://github.com/matralang/matra/actions/runs/48464590406)、
[portable CI](https://github.com/matralang/matra/actions/runs/48464590483)、
[配布CI](https://github.com/matralang/matra/actions/runs/48464590477)はすべて成功しました。
追加認証は利用者がターミナルで完了しました。

registryの`latest`は`0.6.1`で、既存の`preview`は維持されています。
公開tarballは検証済み候補とbyte単位で一致し、Core `0.5.1`を厳密指定します。
Node.js 24.17.0でregistryからCLIのみを隔離prefixへ導入し、Coreの解決、init/build、
devのHTTP応答を確認しました。Windows実機でのregistry導入と対話操作は未確認です。

```text
cli: sha512-iXyWX6G7wKxAELSqB7rgTkryPgY0JCiJoDPL+ngqZE1tIrMhLTIkCgwgDQ4d16XMBgw/znUy64979WnHhbsLUw==
```

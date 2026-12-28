# Markdown文芸的プログラミング試作

[English](./markdown-literate.md) | [日本語](./markdown-literate.ja.md)

## 範囲と互換性

`@matra/markdown-unified/experimental/literate`の`buildMarkdownLiterate`と
`runMarkdownLiterate`を明示的に呼ぶNode.js向け実験機能である。
[作業計画](./literate-markdown-plan.ja.md)の段階1〜4と、段階5の実行上限を対象とする。
通常のMarkdown変換、FrontMatter方式、Matra Program、compiler source、Wasm ABIは変更しない。
文書は信頼済み入力に限る。JavaScript VMとPyodideはOS sandboxではない。
能力API・Nodeのpermission・RSS監視を使うprofileの範囲は後節で定める。
Linuxでは設定済みのcgroup v2、WindowsではJob Objectによるhard memory上限を利用できる。
macOSはRSS監視のみである。
外部展開とpackage importはこの試作の保証範囲外である。
同一threadでの実行には時間・再帰深度上限を設けない。別Worker実行の上限は後節で定める。
非信頼入力の実行は未対応であり、段階5・6は未完了である。通信や依存の自動取得・installは実装しない。

## 入力と索引

`buildMarkdownLiterate(source, { id, document, math })`で文書IDを明示する。
入口は文書全体の本文であり、出力要求を文書順に評価する。複数文書のbuildは初版では受理しない。
最初のAST要素がH1なら文書タイトルとしてパスから除く。残りの見出しは深さに従う字句スコープを作る。
リストや引用内の見出しはスコープを作らず、そこにある要素は外側の見出しに属する。
表示テキストをNFCに正規化し、大文字小文字を区別する。同じ親の同名見出しと予約見出し`code`・`math`は拒否する。
子は親の束縛を参照できる。親は子の束縛を暗黙に参照できない。

URIは`matra://ID/見出し/名前`のみとする。短縮参照、query、fragment、userinfo、portは受理しない。
URL正規化を行わず、`/`で分割して各要素を一度だけpercent decodeしてNFCに正規化する。
空要素、`.`、`..`は拒否する。IDも同じ規則で比較する。文書の外はネットワークへ問い合わせず診断する。
名前参照が複数言語・種別に一致したら曖昧性エラーとし、出現順で選ばない。
修飾名は`code/python/name/add`、`code/javascript/name/add`、`code/matra/name/add`、
`math/name/f`。番号指定は`code/python/1`、`code/javascript/1`、`code/matra/1`、
`math/display/1`、`math/inline/1`で、各スコープ直下のみ1から数える。
番号はブロック全体を指し、関数を選ばない。索引はASTと元の行・列・offsetを保持する。

## 束縛と実行

`[f](matra://demo/calc/add)`はリンク位置のスコープに遅延束縛を置く。
`**name**: 式`はparagraph全体がその形式に一致するときだけ定義となる。
名前はASCII識別子とし、右辺は単一のinline codeか単一の数式に限る。
それ以外の太字は強調のままである。定義paragraphは出力から除去する。
同じスコープ内の明示束縛同士、明示束縛とコード・数式定義、同じ言語内の定義重複は拒否する。

本文のinline codeは単一のMatra式として解析し、初回要求で評価する。
例：`1 + 2`、`add(3, 5)`、`"add(3, 5)"`。文字列の内容を再実行しない。
コードを実行せず表示したい場合は`text`フェンスを使う。
束縛の右辺は要求まで計算せず、一つのrun内で値を再利用する。関数呼び出し自体は毎回実行する。
`![](matra://demo/main/sum)`も値を要求する。関数値の直接表示は`FUNCTION_OUTPUT`、
定義だけのブロックの要求は`NO_VALUE`として診断する。`null`と値なしを区別する。
Pythonの`None`は配列・辞書内も含めて`null`へ変換する。最終式のないブロックは値なしのままとする。
通常のリンク・画像は保持し、自動取得しない。リンクのラベル・画像の代替テキスト内のコードは評価しない。

実行フェンスは`matra`、`javascript`（`js`）、`python`（`py`）。言語なし・その他は表示専用。
Matraはtop-levelの`let`と`fn`、JavaScriptは単純識別子の変数宣言・関数宣言、
Pythonはtop-levelの関数宣言・単純代入を索引化する。import/export、非同期処理、分割代入は初版では拒否する。
各フェンスは独立し、他フェンスへのアクセスは見える明示束縛だけを注入する。
ブロックの最終文が式ならその値を返す。初期化はrunごとに初回要求時だけ行う。
使用しないフェンスも構文検証する。buildは可能な限り静的診断を集約し、エラーがあればrunを作らない。
循環する値は`VALUE_CYCLE`。実行失敗は最初で停止し、参照元と定義元を含む診断を返す。
再帰関数の安全な上限管理は後続段階に残る。

`runMarkdownLiterate(bundle, { trusted: true })`は新しいrunを作り、`markdown`と
`stats`（初期化・束縛評価・呼び出し回数）を返す。信頼済みであることの明示が必須である。
値は新しいMarkdownのcode spanとして安全にescapeし、文字列はJSONの引用符付き、複合値はJSONとする。
GFMの表内では展開した`|`もescapeする。値検証ではaccessorを呼び出さず、symbol key・proxy・非JSON propertyを拒否する。
数式値はTeXへ再直列化して数式として展開する。定義元のソースは書き換えない。
run間の値・Python/JavaScriptの状態は共有しない。

## 数式アダプター

`@matra/math-compute-engine`の`createMarkdownMathAdapter()`を`math`へ渡す。
inline/display mathと`aligned`の各行を解析する。変数・parameterは英字1文字、
関数は英字1文字または`\operatorname{fib}`。文書の束縛名は複数文字を許す。
`f(x)=x^2`と`g(x)=f(x)+1`の同じスコープ内参照、親の定義への参照を許す。
同名定義はスコープごとに独立する。定義のみの数式ブロックに戻り値はない。
無名の式はMathJSONで厳密に評価し、近似小数化しない。
数式の直接・間接循環（数式の右辺束縛を経由する場合を含む）、条件分岐、未解決のユーザー関数をbuild時に診断する。
自由な記号変数は記号式として保持する。

## 検証例と表示互換性

[加算例](../packages/markdown-unified/examples/addition.md)は二重参照で`8`を二回出力し、
`sum`の評価とPythonブロック初期化は一回。参照を削除すると両方ともゼロとなる。
別runでは再評価する。`**sum**: add`だけなら通常の強調である。
`matra://demo/calc/code/python/99`は参照位置の`UNRESOLVED_REFERENCE`となる。
静的診断は`code`、`document`、`position`を持ち、関連する定義位置を`related`で示す。

[黄金比例](../packages/markdown-unified/examples/golden-ratio.md)は厳密な平方根と分数を保つ。
元のMarkdownではVS Code・GitHub向けの標準フェンスと数式を使う。
CommonMark単体には数式描画規則がなく、元TeXが見える。
`matra://`画像を通常のプレビューで配信・解決するサービスはないため、空のaltでは画像が見えない場合がある。
VS Code・GitHubの実機プレビューは自動テストでは検証していない。

## 段階5：信頼済み入力の実行上限

`runMarkdownLiterate(index, { trusted: true, limits: { timeoutMs, heapMb, maxCallDepth } })`は、
索引の元sourceとアダプターのWorker記述子から別Workerで再build・実行する。
`limits`を省略した従来の同一thread実行は維持する。カスタムアダプターにWorker記述子がなければ、
上限付き実行は`UNSUPPORTED_ADAPTER`で拒否し、同一threadへfallbackしない。
文法、ASTの意味、Wasm ABIは変更しない。

各値は1から`2^31-1`までの整数とし、省略時は`timeoutMs: 30000`、`heapMb: 128`、`maxCallDepth: 128`。
wall timeはWorkerの起動・構文検証・Pythonの準備・実行・直列化を含み、超過時は親がWorkerを停止して
`LIMIT_TIME`を返す。V8のold-generation heapの上限超過は`LIMIT_HEAP`。
これは[Node WorkerのresourceLimits](https://nodejs.org/api/worker_threads.html#new-workerfilename-options)に基づく
JavaScript heapの制限であり、ArrayBuffer、Wasm memory、process全体のメモリ上限ではない。
親のV8 heap flagでWorkerの設定が上書きされる構成は`LIMIT_CONFIGURATION`で拒否する。
Workerには親のpreload・loader・`NODE_OPTIONS`を引き継がず、配布済みJavaScriptアダプターを使う。
ホストの`AbortSignal`を`signal`へ渡せば、実行前・実行中の中止を`CANCELLED`として扱う。
終了・失敗・中止のいずれでもWorkerの停止を待ってから返す。

Matra関数、JavaScriptの通常関数・arrow・method、Python文書関数の呼び出しを共通の深度で数える。
上限を超えたら`LIMIT_RECURSION`とし、外部呼び出しだけでなく同一ブロック内の自己再帰も対象にする。
深度計測はfence内で定義された関数を対象とし、`eval`などで動的生成したコードは保証対象外とする。
有限のブロック間・言語間の相互再帰は許す。値の循環は従来どおり`VALUE_CYCLE`。
上限違反は文書側が例外を捕捉しても成功扱いにせず、参照元と最後に判明した定義元を示す。
Workerへの進捗通知は評価要求・ブロック初期化単位で行い、再帰の各呼び出しでは送らない。

Workerだけの経路は信頼済み入力専用であり、標準API経由の外部能力を制限しない。
能力APIとRSS監視を必要とする場合は、次節の別process profileを明示的に選ぶ。
いずれも非信頼入力の実行対応や段階5全体の完了を意味しない。

## 能力APIとprocess全体のRSS監視

`runMarkdownLiterate(index, { trusted: true, capabilities: {}, limits: { rssMb: 512 } })`は、
Nodeのnetwork permissionを使える環境（Node 25以降）で、権限制御付き子processと文書用Workerを起動する。
`capabilities`または`limits.rssMb`を指定した場合にこの経路を選び、未対応環境や能力仲介・Worker記述子のないアダプターは
`UNSUPPORTED_CAPABILITIES`で拒否する。Workerのみの既存経路へfallbackしない。
子processとWorkerは両方にpermission flagを設定する。文書用Workerには追加のWorker生成も許さない。
runtimeの配布ファイルとインストール済みNode依存treeだけを読み取り可能にし、作業領域の直接読み書き、通信、
child process、native addon、WASI、FFIは許可しない。環境変数は実行に必要な最小限だけを引き継ぐ。

ホストが許可する能力は`clock: true`、`random: true`、
`files: { root, read: true, write: true }`、`network: { origins: ["https://example.com"] }`。
指定を省略した能力は不許可とし、設定の継承propertyを許可として扱わない。文書では予約名`runtime`の`now()`、`random()`、
`read_text(path)`、`write_text(path, text)`、`fetch_text(url)`からだけ要求する。
`runtime`と文書の定義が衝突する場合は`HOST_NAME_COLLISION`とする。
同じAPIをMatra・JavaScript・Pythonから同期呼び出しでき、実際の操作は親processで仲介する。
PyodideのNODEFS初期化に必要なfile定数は公開APIで供給し、初期化後は`process.binding`を復元する。
この互換処理でprivate bindingやfile操作の権限を追加しない。
未許可操作は`CAPABILITY_DENIED`とし、`capability`、参照元、定義元をdiagnosticへ含める。
文書側が例外を捕捉しても違反したrunを成功扱いにしない。

JavaScriptの標準`Date`・`performance`・`Math.random`・`crypto`・`fetch`などの入口と、
Pythonの`open`・動的import・動的code生成をこのprofileでは拒否する。
能力を許可しても標準APIは開放せず、明示的な`runtime`を使う。
通常リンクや画像は取得せず、取得したテキストも実行しない。
[Node permission](https://nodejs.org/api/permissions.html)も悪意あるコードへのsecurity boundaryではないため、信頼済み入力の条件は維持する。

file pathは既存のportable path規則を使い、親参照、絶対path、symlink、大文字小文字の不一致を拒否する。
テキストは厳密なUTF-8とし、読み書き・応答は各256 KiBまでとする。
networkはHTTP(S)の明示originだけを許可し、userinfo・fragment・redirectを拒否する。
同じ完全URLの応答はrun内で再利用し、異なるURLの取得は64件まで。別runでは取得し直す。
これは明示APIによるテキスト取得であり、Markdownの外部展開記法やpackage importは追加しない。

子processの監視threadは20 msごとと結果返却前にprocess全体のRSSを測り、
`rssMb`（省略時512 MiB）を超えたら`LIMIT_MEMORY`としてprocess全体を停止する。
V8 heapに加え、常駐したArrayBuffer・Wasm memory・実行基盤も対象に含む。
標本間の一時的な超過や未常駐の仮想memoryは制限できず、OSの割り当て上限ではない。
時間超過・中止・終了・失敗の全経路で親が子processの終了を待ち、未完の通信を中止する。

Linuxでは`limits.memoryMb`がcgroup v2 `memory.max`を使い、Node起動前に実行processへ上限を適用する。
ホストは`MATRA_CGROUP_ROOT`にmemory controllerが有効な、書き込み可能な委譲済みcgroup directoryを設定する。
WindowsではJob ObjectのNode process private commit上限を、Nodeをsuspend状態で作成してから適用し、再開する。
PowerShell launcher自体はJob Objectの上限対象外である。
system `powershell.exe`、cgroup v2、委譲、controller、設定など必要な機構が使えない場合は
`UNSUPPORTED_MEMORY_LIMIT`で拒否し、RSS監視へfallbackしない。macOSで`memoryMb`は利用できず、
`rssMb`によるRSS監視を使う。
`memoryMb`のみを指定した場合はRSS監視を無効にし、OS上限が先に作用するようにする。
`memoryMb`と`rssMb`を両方指定した場合は両方を適用する。OS上限があっても、非信頼入力には使用しない。
非信頼入力と依存packageの公開判断は引き続き未完了である。

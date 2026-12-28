# Markdown文芸的プログラミング試作

[English](./markdown-literate.md) | [日本語](./markdown-literate.ja.md)

## 範囲と互換性

`@matra/markdown-unified/experimental/literate`の`buildMarkdownLiterate`と
`runMarkdownLiterate`を明示的に呼ぶNode.js向け実験機能である。
[作業計画](./literate-markdown-plan.ja.md)の段階1〜4を対象とする。
通常のMarkdown変換、FrontMatter方式、Matra Program、compiler source、Wasm ABIは変更しない。
文書は信頼済み入力に限る。JavaScript VMとPyodideはOS sandboxではなく、標準APIの能力制限、
実行時間・メモリ・再帰深度の強制、外部展開、package importはこの試作の保証範囲外である。
これらを必要とする段階5・6は未完了である。通信や依存の自動取得・installは実装しない。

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
数式値はTeXへ再直列化して数式として展開する。定義元のソースは書き換えない。
run間の値・Python/JavaScriptの状態は共有しない。

## 数式アダプター

`@matra/math-compute-engine`の`createMarkdownMathAdapter()`を`math`へ渡す。
inline/display mathと`aligned`の各行を解析する。変数・parameterは英字1文字、
関数は英字1文字または`\operatorname{fib}`。文書の束縛名は複数文字を許す。
`f(x)=x^2`と`g(x)=f(x)+1`の同じスコープ内参照、親の定義への参照を許す。
同名定義はスコープごとに独立する。定義のみの数式ブロックに戻り値はない。
無名の式はMathJSONで厳密に評価し、近似小数化しない。
数式の直接・間接循環、条件分岐、未解決のユーザー関数をbuild時に診断する。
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

# Matra Command

[English](./README.md) | [日本語](./README.ja.md)

`@matra/command`はMatraの`command(...)` nodeを、明示的で検査可能な実行計画へ
変換します。parseとplanningには副作用がありません。local processを開始するのは、
計画が明示的なcapability policyを通過し、呼び出し側が`executePlan()`を実行した場合だけです。

`args`・`requires`・capabilityのパスなどの列はpropsなしList nodeを受理します。
JavaScript APIでは配列も使えます。`stdin`内のListは実行計画の構築時に再帰的に
JSON配列へ変換し、他の未評価nodeは拒否します。

```matra
command(
  program="python",
  args=["List", "scripts/solve.py", "--format", "json"],
  stdin={problem: 42},
  stdout="json",
  bind="solution",
  timeout=30000,
  capabilities={
    read: ["List", "./data"],
    write: ["List", "./out"],
    network: false
  }
) {}
```

```ts
import { evaluateStatic, parse, staticValueToAST } from "@matra/core"
import { authorizePlan, executePlan, planCommands } from "@matra/command"

const source = `command(
  program="python",
  args=["scripts/solve.py", "--format", "json"],
  stdin={problem: 42},
  stdout="json",
  bind="solution",
  timeout=30000,
  capabilities={read: ["./data"], write: ["./out"], network: false}
) {}`
const ast = staticValueToAST(evaluateStatic(parse(source, { locations: true })))
const plan = planCommands(ast)

// authorityを与える前にplanを表示・監査できます。
const authorized = authorizePlan(plan, {
  commands: ["python"],
  read: ["./data"],
  write: ["./out"],
  network: false,
})

const result = await executePlan(authorized)
```

## Node.js code block

小さな連携コードには、managed convenience adapterの`nodejs`を利用できます。
標準入力をparseした値は`input`へ渡されます。値を`return`するか`emit(value)`を
呼び出してください。async codeと`await`も利用できます。

```matra
nodejs(stdout="json", bind="answer") {
return { answer: 6 * 7 }
}
```

本文はJavaScript sourceとしてそのまま保持されます。外側の`}`は、文字列・comment・正規表現・
template literal内ではblockの終端として扱われません。
旧`nodejs[...]`とbacktick本文を組み合わせる記法は使用できません。
browserでは`@matra/command/browser`の`executeNodejsBlock()`を利用します。使い捨て
Web Worker内で動作し、Node APIや任意のterminal commandは利用できません。これは
OS security sandboxではないため、ユーザーが実行を選んだcodeだけを対象にしてください。

標準nodeはchildrenを持たない`command`です。`program`、`args`、`cwd`、`env`、
`stdin`、`stdout`、`stderr`、`timeout`、`allowFail`、`id`、`bind`、`requires`、
`produces`、`capabilities`をpropsとして受け取ります。

`program`と`args`は`child_process.spawn()`へ直接渡し、`shell: false`で実行します。
shellのparse、interpolation、暗黙的なcommand実行は行いません。

read/write宣言は認可用metadataであり、それ自体がchild processをOS levelで
sandbox化するわけではありません。強制的な隔離が必要な場合は、制限付きadapterまたは
OS/container sandbox内でMatraを実行してください。

commandは`requires`に従ってtopological orderへ並び替えます。失敗結果は構造化して返し、
依存commandを`skipped`にします。JSON/NDJSON出力はJSON互換Matra valueとして検証します。

CLIの`matra install [DOCUMENT]`（`matra deps install [DOCUMENT]`も同義）と
`matra deps install npm DOCUMENT`／`matra deps install python DOCUMENT`もMatra Commandを使い、
計画した依存準備を明示的なユーザー確認後に実行します。一括installでは計画全体を一度確認し、
npm、Pythonの順で実行します。network accessを要求し、
npm lifecycle scriptを無効にします。npmとPythonのmanifest・lockfileは文書ごとに分離され、
生成物は`.matra/deps/`以下に置かれます。

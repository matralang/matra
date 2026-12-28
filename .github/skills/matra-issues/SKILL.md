---
name: matra-issues
description: matralang/matra専用のGitHub Issue運用スキル。開発作業の前に関連Issueを確認し、新規作成やクローズの前にユーザーへ確認する。
---

# MatraのGitHub Issue運用

## 適用範囲とリポジトリ確認

- このスキルは`matralang/matra`だけに適用する。他プロジェクト固有のバックログスクリプト、Project、Issue運用手順は使わない。
- GitHubを操作する前に、現在のworkspaceがMatraのリポジトリであり、GitHub Issuesが有効であることを次のコマンドで確認する。

  ```sh
  git rev-parse --show-toplevel
  git remote get-url origin
  gh repo view --json nameWithOwner,hasIssuesEnabled
  ```

- origin URLを正規化する（HTTPSまたはSSH、末尾の`.git`の有無は問わない）。`github.com/matralang/matra`を指す場合に限り続行する。GitHubの照会結果は`nameWithOwner`が`matralang/matra`、`hasIssuesEnabled`が`true`でなければならない。
- originがforkまたは別のリポジトリを指す場合、操作先を`matralang/matra`へ読み替えず停止し、ユーザーに確認する。
- コマンドが失敗した場合、リポジトリが一致しない場合、または結果が曖昧な場合は、Issueを読んだり変更したりする前に停止し、理由をユーザーに伝える。
- すべての`gh issue`コマンドに`--repo matralang/matra`を指定する。現在のbranch、Issue番号、他のスキルから操作先を推測しない。

## このスキルを使う場面

- 実装、不具合修正など、リポジトリに変更を加える作業では、ファイルを変更する前に関連Issueを確認する。
- リポジトリを変更しない説明や質問への回答では使わない。
- ユーザーがIssueを指定した場合は、その内容を前提にする前に`matralang/matra`内のIssueであることを確認する。

## Issueの検索と作成

- 新しいIssueを提案する前に、OpenとClosedの両方を検索する。

  ```sh
  gh issue list --repo matralang/matra --state all --search "<検索語>"
  ```

- 一致するIssueが明確に1件ならそれを使い、番号を報告する。候補が複数ある場合は候補を示し、どれを使うかユーザーに確認する。
- 一致するIssueがなければ、新規作成するかユーザーに確認する。ユーザーが同意するか、明示的に作成を依頼した場合に限り作成する。
- Issueの題名と本文は日本語で書く。分かる範囲で目的、完了条件、実装方針、検証方法を含める。秘密情報や無関係なプロジェクト情報は記載しない。
- Issueの作成時はリポジトリを明示する。

  ```sh
  gh issue create --repo matralang/matra --title "<題名>" --body "<本文>"
  ```

## 状態と更新

- この運用ではGitHub IssueのOpen/Closed状態のみを使う。ユーザーから明示的な依頼がない限り、GitHub Project、Status field、Milestone、状態ラベルを作成・更新しない。
- 作業中のIssueはOpenのままにする。コード変更やcommitができたことだけを理由に自動でCloseせず、ユーザーに確認するか、明示的なClose依頼を待つ。
- 進捗コメントはユーザーが依頼した場合、または引き継ぎに必要な重要な更新がある場合に限る。コメントでも必ず`--repo matralang/matra`を指定する。
- Issueを使った場合は、最終報告にIssue番号と現在のOpen/Closed状態を記載する。

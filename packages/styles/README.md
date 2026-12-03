# @matra/styles

`@matra/styles` は、Matra が出力するセマンティック HTML 向けの小さな No-Class CSS です。
見出し、本文、リスト、ナビゲーション、表、フォームなどをクラスなしで整えます。

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@matra/styles@0.2.0/matra.css">
```

必要な場合だけ、`.matra-callout`、`.matra-stack`、`.matra-cluster`、`.matra-frame`、`.matra-button`、`.matra-nav` を利用できます。

Playground では `matra` を選ぶと同じスタイルが適用されます。Markdown の front matter で `matra.stylesheet` を指定すると、`water.css`、`simple.css`、`pico.css`、または HTTPS の CSS URL を文書単位で選べます。

## Design references

Some accessibility decisions in `@matra/styles` are informed by the [Digital Agency Design System (DADS)](https://design.digital.go.jp/dads/), especially its guidance on keyboard operation and visible focus indicators. For example, `matra.css` provides a `:focus-visible` outline, configurable with `--matra-focus`.

DADS is a living, evolving system intended primarily for public services. This stylesheet is not a DADS implementation and does not claim DADS or accessibility conformance. Consult the current DADS guidance when building a DADS-specific service.

## 記事本文だけに適用する

既存サイトの CSS を置き換える必要はありません。`0.2.0` で追加した `@matra/styles/prose.css` **だけ**を
読み込み、本文を `.matra-prose` で囲みます。ヘッダー、カードの配置、ページ背景は変更しません。

```html
<article class="matra-prose" lang="ja">
  <h2>見出し</h2>
  <p>本文。<a href="#details">詳細へ</a></p>
</article>
```

## テーマを設定する

テーマは CSS カスタムプロパティです。ビルドツールやユーティリティクラスは不要です。
`:root`、テーマ用の祖先、または記事に指定します。以下は Tailwind v4 のテーマ変数が
あればそれを使い、なくても動く例です。

```css
@import "@matra/styles/prose.css";

.matra-prose {
  --matra-ink: var(--color-slate-900, #172033);
  --matra-link: var(--color-sky-700, #0369a1);
  --matra-font-body: var(--font-sans, system-ui, sans-serif);
  --matra-text-h2: var(--text-2xl, 1.5rem);
  --matra-space: calc(4 * var(--spacing, 0.25rem));
  --matra-radius: var(--radius-lg, 0.5rem);
  --matra-leading: 1.9;
  --matra-focus: var(--matra-link);
}
```

文字サイズは `--matra-text-base`、`--matra-text-h1`〜`--matra-text-h3`、見出しの行間は
`--matra-heading-leading` で指定します。表や引用の罫線には `--matra-line`、
コードには `--matra-font-mono`、`--matra-code-surface`、`--matra-pre-ink`、
`--matra-pre-surface` を使えます。例えばダークテーマでは、背景に合わせて本文色・リンク色・
コードの前景色と背景色を組にして上書きしてください。キーボードフォーカスの輪郭は残ります。

# Matra blog

Use Node.js **22 or 24** and the Matra CLI that created this project.

```sh
matra site dev
```

Open the printed URL. Add a Markdown file in `pages/posts/` with `title` and
`site: { layout: post }` in its YAML frontmatter; refresh the browser to see it in the index.
The article template is `layouts/post.matra.md`, and `components/Shell.matra` is shared by all pages.
Only article bodies use `public/prose.css`. Files in `public/` retain their paths at the site root.

For GFM, math, heading IDs, TOC and excerpts, install `@matra/markdown-unified` in this directory
and add `markdown: unified` under `site` in `matra.site.yaml`.

## Cloudflare Pages

Run `matra site build` and publish `dist/`. It includes a root `404.html`.
For direct upload with Wrangler, choose your project `name` in `wrangler.toml`, then
run `npx wrangler pages deploy dist`. Local generation and preview do not need Wrangler or a network connection.

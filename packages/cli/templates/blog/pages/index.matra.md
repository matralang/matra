---
matra:
  entry: main.matra
site:
  data:
    title: Posts
---

```main.matra
section {
  h1 { page.data.title }
  ul {
    ...for (post in site.documents) {
      li { a(href=post.route) { post.metadata.title } }
    }
  }
}
```

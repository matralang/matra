---
matra:
  entry: main.matra
---

# Article template

```main.matra
Shell({ title: page.data.title, siteTitle: site.data.title }, [
  article.matra-prose { h1 { page.data.title }; ...page.content }
])
```

import GithubSlugger, { slug } from "github-slugger"
import { toString as textContent } from "mdast-util-to-string"
import { find, html, svg } from "property-information"
import rehypeKatex from "rehype-katex"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"
import { VFile } from "vfile"

function articleExcerpt() {
  return (tree, file) => {
    const more = tree.children.findIndex(
      node => node.type === "html" && node.value.trim() === "<!--more-->",
    )
    const paragraphs = tree.children
      .slice(0, more === -1 ? undefined : more)
      .filter(node => node.type === "paragraph")
    const intro = (more === -1 ? paragraphs.slice(0, 1) : paragraphs)
      .map(node => textContent(node, { includeHtml: false }))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
    if (more !== -1) tree.children.splice(more, 1)
    const characters = [...intro]
    file.data.excerpt = characters.length > 180 ? `${characters.slice(0, 180).join("")}…` : intro
  }
}

function headingText(node) {
  if (node.type === "text") return node.value
  if (node.tagName === "img") return node.properties.alt ?? ""
  if (node.tagName === "semantics") {
    const tex = node.children.find(
      child => child.tagName === "annotation" && child.properties.encoding === "application/x-tex",
    )
    if (tex) return textContent(tex)
  }
  return node.children?.map(headingText).join("") ?? ""
}

function articleHeadings(tree, file) {
  const slugger = new GithubSlugger()
  const reserved = new Map()
  const headings = []
  function collect(node) {
    if (node.type === "element") {
      const id = String(node.properties.id ?? "")
      if (id) reserved.set(id, (reserved.get(id) ?? 0) + 1)
      if (/^h[1-6]$/.test(node.tagName)) headings.push(node)
    }
    node.children?.forEach(collect)
  }
  collect(tree)
  return headings.map(node => {
    const title = headingText(node).trim()
    let id = String(node.properties.id ?? "")
    if (id && reserved.get(id) > 1) file.fail(`Duplicate heading ID: ${id}`, node.position)
    if (!id) {
      const base = slug(title) || "section"
      do {
        id = slugger.slug(base)
      } while (reserved.has(id))
      node.properties.id = id
    }
    return { depth: Number(node.tagName[1]), title, id, href: `#${id}` }
  })
}

function toNodes(children, schema = html) {
  return children.flatMap(child => {
    if (child.type === "text") return [child.value]
    if (child.type === "comment") return []
    if (child.type !== "element")
      throw new TypeError(`Unsupported Markdown output node: ${child.type}`)
    const tag = child.tagName
    const namespace = tag === "svg" ? svg : schema
    const props = Object.fromEntries(
      Object.entries(child.properties).map(([name, value]) => {
        const info = find(namespace, name)
        return [
          info.attribute,
          Array.isArray(value) ? value.join(info.commaSeparated ? ", " : " ") : value,
        ]
      }),
    )
    return [
      {
        tag,
        props,
        children: toNodes(child.children, tag === "foreignObject" ? html : namespace),
        ...(child.position ? { position: child.position } : {}),
      },
    ]
  })
}

export function createUnifiedMarkdown({
  remarkPlugins = [],
  rehypePlugins = [],
  katexStrict,
} = {}) {
  if (
    katexStrict !== undefined &&
    typeof katexStrict !== "boolean" &&
    typeof katexStrict !== "function" &&
    !["ignore", "warn", "error"].includes(katexStrict)
  ) {
    throw new TypeError('katexStrict must be a boolean, "ignore", "warn", "error", or a function')
  }
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkPlugins)
    .use(articleExcerpt)
    .use(remarkRehype, {
      handlers: {
        html: (_state, node) => ({ type: "text", value: node.value, position: node.position }),
      },
    })
    .use(rehypeKatex, {
      output: "mathml",
      trust: false,
      ...(katexStrict === undefined ? {} : { strict: katexStrict }),
    })
    .use(rehypePlugins)
    .freeze()
  return async ({ body, document, metadata }) => {
    const file = new VFile({ path: document, value: body, data: { metadata } })
    const tree = await processor.run(processor.parse(file), file)
    const [diagnostic] = file.messages
    if (diagnostic) {
      const place =
        diagnostic.place ?? diagnostic.ancestors?.findLast(node => node.position)?.position
      file.fail(
        diagnostic.cause ? `${diagnostic.reason}: ${diagnostic.cause.message}` : diagnostic.reason,
        { place, cause: diagnostic },
      )
    }
    const toc = articleHeadings(tree, file)
    return { content: toNodes(tree.children), data: { toc, excerpt: file.data.excerpt } }
  }
}

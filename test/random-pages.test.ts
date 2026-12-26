import {
  type DefaultTreeAdapterTypes,
  defaultTreeAdapter as tree,
  html as spec,
  parseFragment,
  serialize,
} from "parse5"
import { expect, it } from "vitest"
import { showVideos } from "../src/videos.js"

// Rewriting a page's HTML must change its videos and nothing else, however
// broken the HTML is: text that becomes a tag could run a script. So for pages
// put together at random, the page a browser reads from what `showVideos`
// writes is the page it reads from the original, with the videos changed in
// its tree. `PAGES=200000 SEED=2 npx vitest run test/random-pages.test.ts`
// tries more, and others.

const PAGES = Number(process.env.PAGES ?? 20_000)
const SEED = Number(process.env.SEED ?? 1)

const VIDEO = "https://media.nohead.io/0/0"
const PARTS = [
  // More often than the rest, as a page without one has nothing to change.
  ...Array<string>(4).fill(`<img src="${VIDEO}" alt="A &quot;<b>&quot; é">`),
  `<img alt='x' src=${VIDEO}>`,
  `<img src="a.png" alt="x">`,
  ...["text", "é😀", "&amp;", "&", "<", ">", '"', "'", "\r\n", "\r", "\0"],
  ...["\uFEFF", "<i title='", '<i title="', "<![CDATA[", "]]>", "</ "],
  ...["<!--", "-->", "--!>", "<!-->", "<?x ", "?>", "<!x "],
  ...["<a href=x>", "</a>", "</a/>", "<button>", "</button>", "<b>", "</b>"],
  ...["<p>", "</p>", "<h1>", "</h1>", "<ul>", "<li>", "</ul>", "<body>"],
  ...["<table>", "<caption>", "<colgroup>", "<col>", "<tbody>", "<tr>", "<td>"],
  ...["</table>", "<template>", "</template>", "<select>", "</select>"],
  ...["<textarea>", "</textarea>", "<textarea/>", "<title>", "</title>"],
  ...["<script>", "</script x>", "<style>", "</style>", "<xmp>", "</xmp>"],
  ...["<iframe>", "</iframe>", "<noscript>", "</noscript>", "<plaintext>"],
  ...["<svg>", "</svg>", "<svg/>", "<svg a=1 a=b/>", "<path>", "<path/>"],
  ...["<title/>", "<desc>", "<foreignObject>", "</foreignObject>"],
  ...["<math>", "</math>", "<math/>", "<mi>", "</mi>", "<mglyph>", "<mglyph/>"],
]

/** Numbers below a limit, the same ones for a seed (mulberry32). */
function numbers(seed: number) {
  let state = seed
  return (limit: number) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % limit
  }
}

type Parent = DefaultTreeAdapterTypes.ParentNode

const BODY = tree.createElement("body", spec.NS.HTML, [])
const read = (html: string) => parseFragment(BODY, html, {})

/** Makes players of the videos in a page's tree. */
function changeVideos(parent: Parent, still = false): void {
  for (const node of [...parent.childNodes]) {
    if (!("tagName" in node)) continue
    const inStill = still || ["a", "button"].includes(node.tagName)
    if ("content" in node) changeVideos(node.content)
    else changeVideos(node, inStill)

    const attributes = new Map(node.attrs.map((a) => [a.name, a.value]))
    if (node.tagName !== "img" || attributes.get("src") !== VIDEO) continue
    const alt = attributes.get("alt") ?? ""
    const video = tree.createElement("video", spec.NS.HTML, [
      { name: "src", value: `${VIDEO}#t=0.001` },
      ...(still ? [] : [{ name: "controls", value: "" }]),
      { name: "playsinline", value: "" },
      { name: "preload", value: "metadata" },
      { name: "loading", value: "lazy" },
      { name: "aria-label", value: alt },
    ])
    const link = tree.createElement("a", spec.NS.HTML, [
      { name: "href", value: VIDEO },
    ])
    if (!still) tree.appendChild(video, link)
    tree.insertText(still ? video : link, alt)
    tree.insertBefore(parent, video, node)
    tree.detachNode(node)
  }
}

/** Takes out the spans that end an open SVG or formula before a video. */
function withoutSpans(parent: Parent): void {
  for (const node of [...parent.childNodes]) {
    if (!("tagName" in node)) continue
    withoutSpans("content" in node ? node.content : node)
    const [video, ...more] = node.childNodes
    if (node.tagName !== "span" || video?.nodeName !== "video") continue
    expect(more).toEqual([])
    tree.insertBefore(parent, video, node)
    tree.detachNode(node)
  }
}

it("changes only the videos of a page, however broken", () => {
  const next = numbers(SEED)
  let changed = 0
  for (let page = 0; page < PAGES; page++) {
    const html = Array.from(
      { length: 1 + next(9) },
      () => PARTS[next(PARTS.length)]
    ).join("")
    const expected = read(html)
    changeVideos(expected)
    const shown = showVideos(html)
    const actual = read(shown)
    withoutSpans(actual)
    if (serialize(actual) !== serialize(expected))
      expect.fail(`${JSON.stringify(html)} became ${JSON.stringify(shown)}`)
    if (shown !== html) changed++
  }
  expect(changed).toBeGreaterThan(PAGES / 20)
})

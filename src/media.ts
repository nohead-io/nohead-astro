import { toHtml } from "hast-util-to-html"
import {
  type DefaultTreeAdapterTypes,
  defaultTreeAdapter,
  html as spec,
  parseFragment,
} from "parse5"

/** Where Nohead serves video to play in a page. */
const MEDIA = "https://media.nohead.io/"

/**
 * For an image whose URL the site's `image.domains` or `remotePatterns` take,
 * Astro 7's default Markdown processor puts the attributes in this one, as
 * JSON, for Astro to optimise it when the entry renders. Astro only does that
 * for entries read from files: any other's image would stay like this,
 * without a `src`. In lower case, as HTML reads it.
 */
const MARKER = "__astro_image_"

/**
 * A rendered Markdown body with its images at their own URLs, and its videos
 * as the players the API writes in HTML. Markdown has only images, so Nohead
 * writes a video as one, with the URL that plays it. Read as a browser reads
 * it, so that an `<img>` in code, a comment or an attribute isn't taken for
 * one, and everything else stays as it is written.
 */
export function showMedia(html: string): string {
  let shown = ""
  let end = 0
  for (const { image, linked, ends } of imagesIn(html)) {
    const values = attributesOf(image)
    const marked = markedAttributes(values[MARKER])
    const { src, alt = "" } = marked ?? values
    const at = image.sourceCodeLocation
    const marker = at?.attrs?.[MARKER]
    if (at && src?.startsWith(MEDIA)) {
      const video = player(src, alt, linked)
      shown += html.slice(end, at.startOffset)
      // An image ends an open SVG; a video doesn't, but a span does.
      shown += ends ? `<span>${video}</span>` : video
      end = at.endOffset
    } else if (marker && marked) {
      shown += html.slice(end, marker.startOffset) + written(marked)
      end = marker.endOffset
    }
  }
  return shown + html.slice(end)
}

type Element = DefaultTreeAdapterTypes.Element

/** Where a page shows the content: parsed on its own, a stray `<col>` would drop an image after it. */
const BODY = defaultTreeAdapter.createElement("body", spec.NS.HTML, [])

/** What can't hold controls or a link: a link itself, and a button. */
const HOLDS_NO_CONTROLS = new Set(["a", "button"])

interface Found {
  image: Element
  linked: boolean
  /** Whether it ends an SVG or a formula that is still open. */
  ends: boolean
}

/** The images of a page's part, in order. */
function imagesIn(html: string): Found[] {
  const images: { image: Element; linked: boolean }[] = []
  const cutOffAt = new Set<number | undefined>()
  // Goes on with what it adds, rather than calling itself: a body can nest
  // deeper than calls can.
  const parents: {
    parent: DefaultTreeAdapterTypes.ParentNode
    linked: boolean
  }[] = [
    {
      parent: parseFragment(BODY, html, { sourceCodeLocationInfo: true }),
      linked: false,
    },
  ]
  for (const { parent, linked } of parents)
    for (const node of parent.childNodes) {
      if (!("tagName" in node)) continue
      const at = node.sourceCodeLocation
      if (node.namespaceURI !== spec.NS.HTML && at && !at.endTag) {
        const closed =
          node.childNodes.length === 0 &&
          closesItself(html.slice(at.startOffset, at.endOffset))
        if (!closed) cutOffAt.add(at.endOffset)
      }
      if (node.tagName === "img") images.push({ image: node, linked })
      parents.push({
        parent: "content" in node ? node.content : node,
        // A script puts a template's content anywhere, so it isn't in a link.
        linked:
          !("content" in node) &&
          (linked || HOLDS_NO_CONTROLS.has(node.tagName)),
      })
    }
  const startOf = (image: Element) => image.sourceCodeLocation?.startOffset
  return images
    .map((found) => ({ ...found, ends: cutOffAt.has(startOf(found.image)) }))
    .sort((a, b) => (startOf(a.image) ?? 0) - (startOf(b.image) ?? 0))
}

/** Whether a tag of an SVG or a formula ends itself (`<path/>`): the text after it isn't in it. */
function closesItself(tag: string): boolean {
  // Only in an SVG or a formula does the slash count for every name.
  const [svg] = parseFragment(BODY, `<svg>${tag}.`, {}).childNodes
  return svg !== undefined && "childNodes" in svg && svg.childNodes.length > 1
}

function attributesOf(image: Element): Record<string, string> {
  return Object.fromEntries(image.attrs.map(({ name, value }) => [name, value]))
}

/** The attributes in Astro's marker. They have hast's names and types: `ariaLabel`, `hidden: true`. */
function markedAttributes(
  marker: string | undefined
): Record<string, string> | undefined {
  if (marker === undefined) return
  try {
    const marked = JSON.parse(marker) as Record<string, string> | null
    const { src, alt = "" } = marked ?? {}
    if (marked && typeof src === "string" && typeof alt === "string")
      return marked
  } catch {
    // As below.
  }
  // Not Astro's: someone wrote it, in HTML in the Markdown.
  return
}

/** Those attributes as HTML, in the marker's place. */
function written(properties: Record<string, string>): string {
  const image = toHtml(
    {
      type: "element",
      tagName: "img",
      // Without what Astro added, and the class, which is still on the tag.
      properties: {
        ...properties,
        index: undefined,
        inferSize: undefined,
        className: undefined,
      },
      children: [],
    },
    { characterReferences: { useNamedReferences: true } }
  )
  return image.slice("<img ".length, -">".length)
}

function player(src: string, alt: string, linked: boolean): string {
  const url = escaped(src)
  const text = escaped(alt.trim())
  const label = text && ` aria-label="${text}"`
  // `#t` makes Safari show the first frame, unless the URL has a time.
  const time = src.includes("#") ? "" : "#t=0.001"
  const start = `<video src="${url}${time}"${linked ? "" : " controls"} playsinline preload="metadata" loading="lazy"${label}>`
  // In a link or a button, it's a still.
  const instead = text || "Video"
  return `${start}${linked ? instead : `<a href="${url}">${instead}</a>`}</video>`
}

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

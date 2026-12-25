import { toHtml } from "hast-util-to-html"

/** Where Nohead serves video to play in a page. */
const MEDIA = "https://media.nohead.io/"

/** The rest of a tag, or of the text where it's never closed. */
const REST = `(?:[^"'>]|"[^"]*(?:"|$)|'[^']*(?:'|$))*(?:>|$)`

/**
 * A comment, an element whose content is text, an SVG, an `<img>` as a Markdown
 * processor writes it (every value in double quotes), or any other tag. All
 * are matched whole, so that an `<img` inside one (in an attribute too, where
 * processors leave < as it is) isn't taken for an image.
 */
const TAG = new RegExp(
  [
    "<!--(?:-?>|[^]*?-->|[^]*)",
    `<(script|style|textarea|title|xmp|iframe|noembed|noframes)(?=[\\s/>])${REST}(?:[^]*?</\\1(?=[\\s/>])${REST}|[^]*)`,
    `<svg(?=[\\s/>])${REST}(?<!/>)(?:[^]*?</svg(?=[\\s/>])${REST}|[^]*)`,
    `<img((?:\\s+[^\\s"'<>=/]+(?:="[^"]*")?)+)\\s*/?>`,
    `</?[a-z]${REST}`,
  ].join("|"),
  "gi"
)
const ATTRIBUTE = /\s([^\s"'<>=/]+)="([^"]*)"/g

/**
 * For an image whose URL the site's `image.domains` or `remotePatterns` take,
 * Astro 7's default Markdown processor puts the attributes in this one, as
 * JSON, for Astro to optimise it when the entry renders. Astro only does that
 * for entries read from files: any other's image would stay like this,
 * without a `src`.
 */
const MARKER = "__ASTRO_IMAGE_"

/**
 * A rendered Markdown body with its images at their own URLs, and its videos
 * as the players the API writes in HTML. Markdown has only images, so Nohead
 * writes a video as one, with the URL that plays it. Changed in the HTML
 * rather than the Markdown, as there a tag shown in code is escaped, and
 * can't be mistaken for one.
 */
export function showMedia(html: string): string {
  let linked = false
  return html.replace(TAG, (tag, _, attributes?: string) => {
    if (attributes === undefined) {
      if (/^<\/?a[\s>]/i.test(tag)) linked = tag[1] !== "/"
      return tag
    }
    const image = unmarked(tag)
    const values = valuesOf(image)
    const src = values.get("src")
    if (!src?.startsWith(MEDIA)) return image
    // Processors leave < and > as they are in an attribute.
    const alt = values.get("alt")?.replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const label = alt ? ` aria-label="${alt}"` : ""
    // `#t` makes Safari show the first frame, unless the URL has a time.
    const time = src.includes("#") ? "" : "#t=0.001"
    const start = `<video src="${src}${time}"${linked ? "" : " controls"} playsinline preload="metadata" loading="lazy"${label}>`
    const text = alt || "Video"
    // A link can't hold controls or another link: there it's a still.
    return `${start}${linked ? text : `<a href="${src}">${text}</a>`}</video>`
  })
}

/** An `<img>`'s attributes, their values as written. */
function valuesOf(tag: string): Map<string, string> {
  return new Map(
    Array.from(tag.matchAll(ATTRIBUTE), ([, name, value]) => [name!, value!])
  )
}

/** An `<img>` with the attributes in Astro's marker back in its place. */
function unmarked(tag: string): string {
  const marker = valuesOf(tag).get(MARKER)
  if (marker === undefined) return tag
  let properties
  try {
    properties = JSON.parse(decoded(marker)) as Record<string, string>
  } catch {
    // Not Astro's: someone wrote it, in HTML in the Markdown.
    return tag
  }
  // They have hast's names and types: `ariaLabel`, `hidden: true`.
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
  return tag.replace(`${MARKER}="${marker}"`, () =>
    image.slice("<img ".length, -">".length)
  )
}

/** An attribute's value, from the references processors write in one. */
function decoded(value: string): string {
  return value
    .replace(/&(?:#x22|quot);/g, '"')
    .replace(/&(?:#x27|apos);/g, "'")
    .replaceAll("&#x60;", "`")
    .replace(/&(?:#x26|amp);/g, "&")
}

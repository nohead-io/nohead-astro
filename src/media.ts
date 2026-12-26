import { type DefaultTreeAdapterTypes, parseFragment } from "parse5"

/** Where Nohead serves video to play in a page. */
const MEDIA = "https://media.nohead.io/"

/**
 * For an image Astro would optimise, its Markdown processor puts the
 * attributes in this one, as JSON. In lower case, as HTML reads it.
 */
const MARKER = "__astro_image_"

/**
 * A rendered Markdown body with its videos as the players the API writes in
 * HTML. Markdown has only images, so Nohead writes a video as one, with the
 * URL that plays it, and a deleted image or video with its asset's ID, which
 * shows nothing here, as in HTML. Read with a parser, so that an `<img>` in
 * code or an attribute isn't taken for one.
 */
export function showMedia(html: string): string {
  let shown = ""
  let end = 0
  const body = parseFragment(html, { sourceCodeLocationInfo: true })
  for (const { attrs, sourceCodeLocation: at } of imagesIn(body)) {
    const { [MARKER]: marker, ...written } = Object.fromEntries(
      attrs.map(({ name, value }) => [name, value])
    )
    const values = marker
      ? { ...written, ...(JSON.parse(marker) as Record<string, string>) }
      : written
    const { src = "", alt = "" } = values
    const deleted = src.startsWith("ast_")
    if (!at || !(deleted || src.startsWith(MEDIA))) continue
    shown += html.slice(end, at.startOffset)
    if (!deleted) shown += player(src, alt)
    end = at.endOffset
  }
  return shown + html.slice(end)
}

function imagesIn(
  parent: DefaultTreeAdapterTypes.ParentNode
): DefaultTreeAdapterTypes.Element[] {
  return parent.childNodes.flatMap((node) => {
    if (!("tagName" in node)) return []
    return node.tagName === "img" ? [node] : imagesIn(node)
  })
}

function player(src: string, alt: string): string {
  const url = escaped(src)
  const text = escaped(alt)
  const label = text && ` aria-label="${text}"`
  // `#t` makes Safari show the first frame.
  return `<video src="${url}#t=0.001" controls playsinline preload="metadata" loading="lazy"${label}><a href="${url}">${text || "Video"}</a></video>`
}

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

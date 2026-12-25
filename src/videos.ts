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
 * A rendered Markdown body with its videos as the players the API writes in
 * HTML. Markdown has only images, so Nohead writes a video as one, with the
 * URL that plays it. Changed in the HTML rather than the Markdown, as there
 * a tag shown in code is escaped, and can't be mistaken for one.
 */
export function showVideos(html: string): string {
  let linked = false
  return html.replace(TAG, (tag, _, attributes?: string) => {
    if (attributes === undefined) {
      if (/^<\/?a[\s>]/i.test(tag)) linked = tag[1] !== "/"
      return tag
    }
    const { src, alt } = imageOf(attributes)
    if (!src?.startsWith(MEDIA)) return tag
    const label = alt ? ` aria-label="${alt}"` : ""
    // `#t` makes Safari show the first frame, unless the URL has a time.
    const time = src.includes("#") ? "" : "#t=0.001"
    const start = `<video src="${src}${time}"${linked ? "" : " controls"} playsinline preload="metadata" loading="lazy"${label}>`
    const text = alt || "Video"
    // A link can't hold controls or another link: there it's a still.
    return `${start}${linked ? text : `<a href="${src}">${text}</a>`}</video>`
  })
}

/** An image's `src` and `alt`, escaped for an attribute and for text. */
function imageOf(attributes: string): { src?: string; alt?: string } {
  const values = new Map(
    Array.from(attributes.matchAll(ATTRIBUTE), ([, name, value]) => [
      name!,
      value!,
    ])
  )
  // For a URL that the site's `image.domains` or `remotePatterns` take, Astro
  // puts the attributes in this one, as JSON, to optimise the image later.
  const marker = values.get("__ASTRO_IMAGE_")
  if (marker !== undefined) {
    try {
      const image = JSON.parse(decoded(marker)) as { src: string; alt?: string }
      return { src: escaped(image.src), alt: escaped(image.alt ?? "") }
    } catch {
      // Not Astro's: someone wrote it, in HTML in the Markdown.
      return {}
    }
  }
  // Processors leave < and > as they are in an attribute.
  const alt = values.get("alt")
  return {
    src: values.get("src"),
    alt: alt?.replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
  }
}

/** An attribute's value, from the references processors write in one. */
function decoded(value: string): string {
  return value
    .replace(/&(?:#x22|quot);/g, '"')
    .replace(/&(?:#x27|apos);/g, "'")
    .replaceAll("&#x60;", "`")
    .replace(/&(?:#x26|amp);/g, "&")
}

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
}

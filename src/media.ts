/** Where Nohead serves video to play in a page. */
const MEDIA = "https://media.nohead.io/"

/**
 * Any other tag, or an `<img>` as a Markdown processor writes it: every value
 * in double quotes. Every tag is matched whole, so that an `<img` in another
 * one's attribute, where processors leave < as it is, isn't taken for one.
 */
const TAG =
  /<(?!img\s)\/?[a-z](?:[^"'>]|"[^"]*"|'[^']*')*>|<img((?:\s+[^\s"'<>=/]+(?:="[^"]*")?)+)\s*\/?>/gi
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
  return html.replace(TAG, (tag, attributes?: string) => {
    if (attributes === undefined) return tag
    const marker = valuesOf(tag).get(MARKER)
    const image =
      marker === undefined
        ? tag
        : tag.replace(`${MARKER}="${marker}"`, () => attributesOf(marker))
    const values = valuesOf(image)
    const src = values.get("src")
    if (!src?.startsWith(MEDIA)) return image
    // Processors leave < and > as they are in an attribute.
    const alt = values.get("alt")?.replace(/</g, "&lt;").replace(/>/g, "&gt;")
    const label = alt ? ` aria-label="${alt}"` : ""
    // `#t` makes Safari show the first frame.
    return `<video src="${src}#t=0.001" controls playsinline preload="metadata" loading="lazy"${label}><a href="${src}">${alt || "Video"}</a></video>`
  })
}

/** An `<img>`'s attributes, their values as written. */
function valuesOf(tag: string): Map<string, string> {
  return new Map(
    Array.from(tag.matchAll(ATTRIBUTE), ([, name, value]) => [name!, value!])
  )
}

/** The attributes in Astro's marker, as HTML, without the two it adds. */
function attributesOf(marker: string): string {
  const values = JSON.parse(decoded(marker)) as Record<string, unknown>
  return Object.entries(values)
    .filter(
      ([name, value]) =>
        // A `class` is a list here, and still on the tag too.
        !["index", "inferSize", "className"].includes(name) &&
        ["string", "number"].includes(typeof value)
    )
    .map(([name, value]) => `${name}="${escaped(String(value))}"`)
    .join(" ")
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

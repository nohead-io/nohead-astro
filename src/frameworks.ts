// What Astro's image components pass that the SDK's getImage doesn't read
// for itself: quality presets, and a format before Astro validates it.
// Internal to @nohead/astro/image-service.
import type { ImageOptions } from "@nohead/sdk/images"

const FORMATS: Record<string, ImageOptions["format"]> = {
  webp: "webp",
  avif: "avif",
  jpeg: "jpeg",
  jpg: "jpeg",
  png: "png",
}
// Astro's quality presets, as its own services read them.
const QUALITIES: Record<string, number> = {
  low: 25,
  mid: 50,
  high: 80,
  max: 100,
}

/** Any other format (an SVG's `svg`) leaves the image in its own. */
export const formatOf = (format: unknown) =>
  typeof format === "string" && Object.hasOwn(FORMATS, format)
    ? FORMATS[format]
    : undefined

const numberOf = (value: unknown) =>
  typeof value === "number"
    ? value
    : typeof value === "string" && value
      ? Number(value)
      : undefined

export const qualityOf = (quality: unknown) =>
  typeof quality === "string" && Object.hasOwn(QUALITIES, quality)
    ? QUALITIES[quality]
    : numberOf(quality)

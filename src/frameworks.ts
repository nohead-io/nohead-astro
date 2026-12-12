// What Astro's image components pass, as imageUrl's options. Internal to
// @nohead/astro/image-service.
import type { ImageOptions } from "@nohead/sdk/images"

const FORMATS: Record<string, ImageOptions["format"]> = {
  webp: "webp",
  avif: "avif",
  jpeg: "jpeg",
  jpg: "jpeg",
  png: "png",
}
// Astro's and Nuxt Image's fits, as imgproxy has them. `outside` covers
// the box uncropped only where the original's size is known (the image
// service's `outsideOf`); without it, it crops as `cover`.
const FITS: Record<string, ImageOptions["fit"]> = {
  cover: "cover",
  contain: "contain",
  fill: "fill",
  inside: "contain",
  outside: "cover",
  "scale-down": "contain",
}
// sharp's gravities, as imgproxy's.
const COMPASS: Record<string, string> = {
  north: "no",
  northeast: "noea",
  east: "ea",
  southeast: "soea",
  south: "so",
  southwest: "sowe",
  west: "we",
  northwest: "nowe",
}
// CSS object-position's keywords, as imgproxy's gravity has them.
const SIDES: Record<string, { vertical: string } | { horizontal: string }> = {
  top: { vertical: "no" },
  bottom: { vertical: "so" },
  left: { horizontal: "we" },
  right: { horizontal: "ea" },
}
// Astro's quality presets, as its own services read them.
const QUALITIES: Record<string, number> = {
  low: 25,
  mid: 50,
  high: 80,
  max: 100,
}

/**
 * The fit asked for (an unknown one as `contain`, as Astro reads it), else
 * `cover` for a box of both sizes, as Astro's and Nuxt Image's own services
 * crop to it: an image fitted inside would be stretched to the <img>'s width
 * and height.
 */
export const fitOf = (fit: unknown, width?: number, height?: number) =>
  typeof fit === "string" && fit
    ? Object.hasOwn(FITS, fit)
      ? FITS[fit]
      : "contain"
    : width && height
      ? "cover"
      : undefined

/**
 * Astro's `position` as imgproxy's gravity: the part of the image a crop
 * keeps. CSS object-position's keywords (`top`, `left bottom`), and what
 * Astro's sharp service also takes: a compass point (`northeast`), or
 * `attention` and `entropy` as imgproxy's smart crop. The centre, imgproxy's
 * default, and anything else (percentages, say) leave the URL without one.
 */
export function gravityOf(position: unknown): string | undefined {
  if (typeof position !== "string") return undefined
  const words = position.trim().toLowerCase().split(/\s+/)
  if (words.length === 1) {
    const [word] = words as [string]
    if (word === "attention" || word === "entropy") return "sm"
    if (Object.hasOwn(COMPASS, word)) return COMPASS[word]
  }
  if (words.length > 2) return undefined
  let vertical = ""
  let horizontal = ""
  for (const word of words) {
    const side = Object.hasOwn(SIDES, word) ? SIDES[word] : undefined
    if (side && "vertical" in side && !vertical) vertical = side.vertical
    else if (side && "horizontal" in side && !horizontal)
      horizontal = side.horizontal
    else if (word !== "center" && word !== "centre") return undefined
  }
  return vertical + horizontal || undefined
}

/** Any other format (an SVG's `svg`) leaves the image in its own. */
export const formatOf = (format: unknown) =>
  typeof format === "string" && Object.hasOwn(FORMATS, format)
    ? FORMATS[format]
    : undefined

export const numberOf = (value: unknown) =>
  typeof value === "number"
    ? value
    : typeof value === "string" && value
      ? Number(value)
      : undefined

export const qualityOf = (quality: unknown) =>
  typeof quality === "string" && Object.hasOwn(QUALITIES, quality)
    ? QUALITIES[quality]
    : numberOf(quality)

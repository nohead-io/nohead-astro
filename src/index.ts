/**
 * Astro's content collections from Nohead (`@nohead/astro`). In
 * src/content.config.ts:
 *
 *   import { defineCollection } from "astro:content"
 *   import { noheadLoader } from "@nohead/astro"
 *
 *   export const collections = {
 *     posts: defineCollection({
 *       loader: noheadLoader({ collection: "posts", expand: ["cover"] }),
 *     }),
 *   }
 *
 * Every published record becomes an entry, by its record ID, when the site
 * builds (and when `astro dev` starts or syncs). On Astro 6 and later, the
 * collection's fields give the entries their schema and TypeScript type.
 */
import type { ImageMetadata } from "astro"
import type { Loader, LoaderContext } from "astro/loaders"

import {
  AuthorizationError,
  InvalidRequestError,
  Nohead,
  NoheadError,
  type ClientOptions,
  type NoheadRecord,
  type RecordFilter,
} from "@nohead/sdk"
import type * as G from "@nohead/sdk"

import { collectionSchema } from "./schema.ts"
import { collectionFromFile } from "./schema-file.ts"
import { showMedia, type Video } from "./media.ts"

export interface NoheadLoaderOptions extends ClientOptions {
  /** The collection's slug or ID. */
  collection: string
  /**
   * The API key, such as `import.meta.env.NOHEAD_API_KEY` (Astro reads
   * `.env` into `import.meta.env`). Given, even empty, it is the only key
   * the loader reads; left out, the loader reads `NOHEAD_API_KEY` from the
   * environment.
   */
  apiKey?: string | undefined
  /**
   * Filters, added to the default `{ published_at: { exists: true } }`, so
   * only published records load whatever the key may read. Set
   * `published_at` to change that: `undefined` loads every record.
   */
  filter?: RecordFilter
  /**
   * Asset (or relation) fields whose IDs to replace with what they point
   * at: an asset as an `EmbeddedAsset`, a published record as an
   * `EmbeddedRecord`. At most 5. Relations otherwise stay record IDs, for
   * `reference()`.
   */
  expand?: string[]
  /**
   * A rich text field to render: it moves from `data` into the entry's
   * `rendered`, so `render(entry)` returns its `<Content />`. As HTML (the
   * default), or with `richText: "markdown"`, through Astro's Markdown
   * pipeline (your remark and rehype plugins, syntax highlighting,
   * headings), with its videos as `<video>` players, as in HTML (their
   * posters take the key's `assets:read` scope). Only these two: `"text"` is
   * not HTML, so markup an editor typed would run on the page.
   */
  body?: string
  /**
   * How rich text fields read: `"html"` by default, strings ready for
   * `set:html`, or `"markdown"`. The `"document"` form is the API's;
   * `"text"` is plain text, not HTML: never put it in `set:html`.
   */
  richText?: G.RichText
  /**
   * The Astro collection each related Nohead collection is loaded as, by
   * its slug, when the names differ: `{ people: "authors" }`. A relation is
   * a `reference()` to that collection; by default, the one named like the
   * Nohead collection.
   */
  references?: Record<string, string>
  /**
   * A schema file to read the collection's fields from, instead of the API:
   * the `nohead.schema.yaml` that `nohead schema pull` writes: a path
   * relative to the folder Astro runs in (usually the project's root), or
   * a URL such as `new URL("../nohead.schema.yaml", import.meta.url)`. The entries' schema
   * and types then need no key, so `astro check` and `astro sync` run
   * without one (in CI, or in a fork's pull request), and a load without a
   * key leaves the collection empty, with a warning. Pull the file again
   * when the fields change; `nohead schema diff --exit-code` fails while it
   * and the project differ.
   */
  schemaFile?: string | URL
}

/** An expanded asset field's value: what a page needs to show the file. */
export interface EmbeddedAsset {
  id: string
  filename: string
  content_type: string
  /** The asset's alt text, when it has some. */
  alt?: string
  /** An image's size, or a video's once it has a poster. */
  width?: number
  height?: number
  /** For images: their URL (see `@nohead/sdk/images`). */
  image_url?: string
  /**
   * For videos: a frame to show before they play, for `<video poster>`. Its
   * URL takes the options an `image_url` does. Made after the upload.
   */
  poster_url?: string
  /** The file as uploaded, for any ready asset. */
  file_url?: string
  /** For video and audio: the URL that plays inline. */
  media_url?: string
  /** A video's length in milliseconds. Read after the upload. */
  duration_ms?: number
  /** Whether a video has an audio track. Comes with `duration_ms`. */
  has_audio?: boolean
}

/** An expanded relation field's value: the related record's ID and fields. */
export interface EmbeddedRecord {
  id: string
  data: Record<string, unknown>
}

/** Formats Astro reads image metadata in, by content type. */
const IMAGE_FORMATS: Record<string, ImageMetadata["format"]> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/apng": "apng",
  "image/tiff": "tiff",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
}

/**
 * An image asset (an expanded one, or the SDK's `Asset`) as Astro's image
 * metadata, for `<Image src={imageMetadata(entry.data.cover)} alt="…" />`
 * with `@nohead/astro/image-service`. Astro then knows the original's size:
 * `width` and `height` become optional, and no `srcset` width is larger
 * than the original. Undefined for an asset without an image URL and size
 * (a file, a video, or an image still processing). Only for that service:
 * Astro's own would read it as a file of the site's.
 */
export function imageMetadata(
  asset:
    | {
        content_type: string
        image_url?: string | null
        width?: number | null
        height?: number | null
      }
    | null
    | undefined
): ImageMetadata | undefined {
  if (!asset?.image_url || !asset.width || !asset.height) return undefined
  return {
    src: asset.image_url,
    width: asset.width,
    height: asset.height,
    // Astro reads only the size; another image type is still an image.
    format: IMAGE_FORMATS[asset.content_type] ?? "png",
  }
}

/**
 * An Astro content loader for a Nohead collection. It reads the key from
 * `apiKey`, or when that's left out, `NOHEAD_API_KEY` (and the API's address
 * from `NOHEAD_API_URL`, if set, as the client does), and takes the other
 * client options too (`timeout`, `maxRetries`, `headers`…). Empty fields are
 * left out of an entry's data, so a schema's `.optional()` fits them.
 */
export function noheadLoader(options: NoheadLoaderOptions): Loader {
  const {
    collection,
    filter,
    expand,
    body,
    richText = "html",
    references = {},
    schemaFile,
    ...client
  } = options
  if (!collection) throw new TypeError("noheadLoader needs a collection")
  // Astro puts a rendered body in the page as it is: only the API's HTML
  // (every text escaped) and Astro's own Markdown rendering are safe there.
  if (body && richText !== "html" && richText !== "markdown") {
    throw new TypeError(
      'noheadLoader renders its body from HTML or Markdown: set richText to "html" or "markdown"'
    )
  }

  // Entries are published records unless the filter says otherwise.
  const publishedAt =
    filter && "published_at" in filter ? filter.published_at : { exists: true }
  const publishedOnly = !(
    publishedAt === undefined || publishedAt.exists === false
  )

  // Astro reads .env into import.meta.env, not process.env. A site that
  // gives apiKey reads with that alone: when its variable is unset, a
  // NOHEAD_API_KEY in the shell (another project's, maybe) mustn't stand in.
  const keyGiven = Object.hasOwn(options, "apiKey")
  const apiKey = () => (keyGiven ? client.apiKey : process.env.NOHEAD_API_KEY)
  const connect = () => {
    const key = apiKey()
    if (!key) {
      throw new NoheadError(
        keyGiven
          ? "Missing API key: the apiKey given to noheadLoader is empty"
          : "Missing API key: pass `apiKey: import.meta.env.NOHEAD_API_KEY` to noheadLoader, or set NOHEAD_API_KEY in the environment"
      )
    }
    return new Nohead({ ...client, apiKey: key, richText })
  }

  return {
    name: "nohead",
    // Astro 6 and later: the entries' schema and type, from the collection's
    // fields. A schema given to defineCollection takes its place.
    async createSchema() {
      const { z } = await import("astro/zod")
      const schemaOptions = {
        expand: expand ?? [],
        body,
        richText,
        publishedOnly,
      }
      if (schemaFile !== undefined) {
        const { collection: fields, slugs } = await collectionFromFile(
          schemaFile,
          collection,
          references
        )
        return collectionSchema(z, fields, { ...schemaOptions, slugs })
      }
      const nohead = connect()
      try {
        // Relations name their target by ID; references need the Astro
        // collection it loads as: its slug, unless `references` renames it.
        const slugsById = async () => {
          const slugs = new Map<string, string>()
          for await (const each of nohead.collections.list()) {
            const renamed = Object.hasOwn(references, each.slug)
            slugs.set(each.id, renamed ? references[each.slug]! : each.slug)
          }
          return slugs
        }
        const [fields, slugs] = await Promise.all([
          nohead.collections.get(collection),
          slugsById(),
        ])
        return collectionSchema(z, fields, { ...schemaOptions, slugs })
      } catch (error) {
        if (!(error instanceof AuthorizationError)) throw error
        throw new NoheadError(
          `noheadLoader reads the ${collection} collection's fields for its schema, which takes the key's schema:read scope: add it, or pass a schema to defineCollection`,
          { cause: error }
        )
      }
    },
    async load(context: LoaderContext) {
      const { store, logger } = context
      // With the types from a file, a run without a key (a check in CI)
      // has nothing to load, rather than failing. Astro keeps entries
      // between builds, so an earlier keyed build's go too.
      if (schemaFile !== undefined && !apiKey()) {
        store.clear()
        logger.warn(
          `No API key, so the ${collection} collection is empty: its types come from ${String(schemaFile)}, and its records need a key.`
        )
        return
      }
      const nohead = connect()
      const list = async (expand?: string[]) => {
        const records = []
        for await (const record of nohead.records.list(collection, {
          limit: 100,
          filter: { ...filter, published_at: publishedAt },
          expand,
        })) {
          records.push(record)
        }
        return records
      }
      // Markdown has only a video's URL: its poster and size come with the
      // body's expansion. The API refuses that to a key without assets:read,
      // past its limits, or for a field that isn't rich text: the records
      // then load as asked, and the videos have no posters.
      const markdownBody = richText === "markdown" ? body : undefined
      const records =
        markdownBody && !expand?.includes(markdownBody)
          ? await list([...(expand ?? []), markdownBody]).catch(
              (error: unknown) => {
                const refused =
                  error instanceof AuthorizationError ||
                  error instanceof InvalidRequestError
                if (!refused) throw error
                return list(expand)
              }
            )
          : await list(expand)
      // Every entry is made before the store changes, so a failure leaves
      // the entries as they were.
      const entries = await Promise.all(
        records.map(async (record) => {
          const data = entryData(record, publishedOnly)
          // A poster comes after the upload, with no change to the record.
          const videos = markdownBody ? videosIn(record, markdownBody) : []
          const digest = context.generateDigest(
            videos.length ? { data, videos } : data
          )
          if (store.get(record.id)?.digest === digest) return undefined
          let rendered
          if (body !== undefined) {
            const value = data[body]
            delete data[body]
            if (typeof value === "string") {
              if (richText === "markdown") {
                const markdown = await context.renderMarkdown(value)
                rendered = {
                  ...markdown,
                  html: showMedia(markdown.html, videos),
                }
              } else {
                rendered = { html: value }
              }
            }
          }
          const parsed = await context.parseData({ id: record.id, data })
          return { id: record.id, data: parsed, digest, rendered }
        })
      )

      const ids = new Set(records.map((record) => record.id))
      for (const id of store.keys()) if (!ids.has(id)) store.delete(id)
      for (const entry of entries) if (entry) store.set(entry)
      logger.info(`Loaded ${records.length} records from ${collection}`)
    },
  }
}

/** A record's own times, which its entry's data (or embedding's) carries too. */
function timesOf(record: NoheadRecord): Record<string, string> {
  const times: Record<string, string> = {}
  for (const key of ["published_at", "created_at", "updated_at"] as const) {
    const time = record[key]
    if (time) times[key] = time
  }
  return times
}

/**
 * A record's fields as an entry's data: without empty values, and with each
 * expanded asset or relation in place of its ID. With them, the record's own
 * times (`published_at`, `created_at`, `updated_at`), under keys Nohead
 * reserves, so no field can have them: a post can be dated by when it was
 * published, a sitemap by when it last changed.
 */
function entryData(
  record: NoheadRecord,
  publishedOnly: boolean
): Record<string, unknown> {
  const data = present(record.data)
  Object.assign(data, timesOf(record))
  // Gone since, or (as entries are) unpublished: left out.
  const shown = (
    embedded: NoheadRecord | G.Asset | null
  ): embedded is NoheadRecord | G.Asset =>
    embedded !== null &&
    !(publishedOnly && embedded.object === "record" && !embedded.published_at)
  for (const [key, embedded] of Object.entries(record.expanded ?? {})) {
    const value = record.data[key]
    // A rich text field's expansion (the images and videos it shows) is a list
    // beside a single value: the field keeps its text.
    if (Array.isArray(value) && Array.isArray(embedded)) {
      data[key] = embedded.filter(shown).map(entryValue)
    } else if (typeof value === "string" && !Array.isArray(embedded)) {
      if (shown(embedded)) data[key] = entryValue(embedded)
      else delete data[key]
    }
  }
  return data
}

/** The videos a rich text field shows, when it's expanded. */
function videosIn(record: NoheadRecord, field: string): Video[] {
  return [record.expanded?.[field] ?? []].flat().flatMap((embedded) => {
    if (embedded.object !== "asset" || !embedded.media_url) return []
    const { media_url, filename, poster_url, width, height } = embedded
    return [{ media_url, filename, poster_url, width, height }]
  })
}

function entryValue(
  embedded: NoheadRecord | G.Asset
): EmbeddedAsset | EmbeddedRecord {
  if (embedded.object === "record") {
    return {
      id: embedded.id,
      data: { ...present(embedded.data), ...timesOf(embedded) },
    }
  }
  const { id, filename, content_type } = embedded
  return {
    id,
    filename,
    content_type,
    ...present({
      alt: embedded.alt,
      width: embedded.width,
      height: embedded.height,
      image_url: embedded.image_url,
      poster_url: embedded.poster_url,
      file_url: embedded.file_url,
      media_url: embedded.media_url,
      duration_ms: embedded.duration_ms,
      has_audio: embedded.has_audio,
    }),
  }
}

/** The values that are set: Zod's `.optional()` takes undefined, not null. */
function present(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== null && value !== undefined
    )
  )
}

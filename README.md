# Nohead for Astro

[Nohead](https://nohead.io) content in [Astro](https://astro.build): a content loader that turns a Nohead collection into an Astro content collection, typed from its fields, and an image service that resizes Nohead's images through their URLs. It reads the API through the TypeScript SDK, [`@nohead/sdk`](https://www.npmjs.com/package/@nohead/sdk), which comes with it.

```bash
npm install @nohead/astro
```

It needs Astro 5.9 or newer (types from the schema need Astro 6). Until 1.0, a minor release may break your site: its changelog marks each such change **Breaking**.

## Content collections

`noheadLoader` loads collections into Astro's content collections (Astro 5.9 or later), so pages read them with `getCollection`, `getEntry`, `reference()` and `render()`. On Astro 6 or later, the loader also gives each collection its schema and TypeScript type, from the collection's fields in Nohead (on Astro 5, give each collection a `schema`, under [Schema and types](#schema-and-types)):

```ts
// src/content.config.ts
import { defineCollection } from "astro:content"
import { noheadLoader } from "@nohead/astro"

// Astro reads .env into import.meta.env, not process.env.
const apiKey = import.meta.env.NOHEAD_API_KEY

export const collections = {
  people: defineCollection({
    loader: noheadLoader({ collection: "people", apiKey }),
  }),
  posts: defineCollection({
    loader: noheadLoader({
      collection: "posts",
      expand: ["cover"],
      body: "body",
      apiKey,
    }),
  }),
}
```

```astro
---
// src/pages/posts/[slug].astro
import { getCollection, getEntry, render } from "astro:content"
import { Image } from "astro:assets"
import { imageMetadata } from "@nohead/astro"

export async function getStaticPaths() {
  const posts = await getCollection("posts")
  return posts.map((post) => ({ params: { slug: post.data.slug }, props: { post } }))
}
const { post } = Astro.props // post.data.title: string, post.data.date: Date
const { Content } = await render(post)
const authors = await Promise.all(post.data.authors.map((author) => getEntry(author)))
const cover = imageMetadata(post.data.cover) // the image's URL and original size
---
<h1>{post.data.title}</h1>
<p>By {authors.map((author) => author?.data.name).join(" and ")}</p>
{cover && <Image src={cover} widths={[480, 960, 1440]} sizes="(min-width: 60rem) 48rem, 100vw" alt={post.data.cover?.alt ?? ""} />}
<Content />
```

## Schema and types

Before, each collection repeated its fields as a Zod schema:

```ts
posts: defineCollection({
  loader: noheadLoader({ collection: "posts", expand: ["cover"], body: "body", apiKey }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    authors: z.array(reference("people")),
    cover: z.object({ image_url: z.string(), width: z.number(), height: z.number() }).optional(),
    // …and every other field
  }),
}),
```

Now the loader reads the collection's fields when Astro syncs (`astro dev`, `astro build`, `astro sync`) and writes both the schema and the type, so `getCollection("posts")` is typed with none of that:

- Text fields are strings; integers and decimals, numbers; dates, `Date`s; enums, their options; booleans, `boolean` (`false` when unset); JSON, `unknown`. A multiple field is an array.
- A required field is required, others optional. An expanded asset or relation is always optional, since one deleted or unpublished since is left out.
- A relation is a `reference()` to the Astro collection named like its target's slug, so define one for every target that relations point to (`categories` for a post's `category`), or `getEntry` has nothing to find. To load a collection under another name, say which in `references`: with the people collection loaded as `authors`, `noheadLoader({ collection: "posts", references: { people: "authors" } })`. Expanded, it is an `EmbeddedRecord`, and an expanded asset an `EmbeddedAsset`. An asset that isn't expanded stays its ID.
- The `body` field isn't in the data: `render(entry)` has it.
- The schema takes the key's `schema:read` scope, which published-only keys can have; without it the sync fails and says so.
- A `schema` given to `defineCollection` takes its place, as in any Astro loader. Use one to transform values, or on Astro 5, which doesn't ask loaders for a schema.

### From a schema file, without a key

Reading the fields from the API takes a key, so without one `astro check` and `astro sync` fail before checking anything: in CI, or in a fork's pull request. With `schemaFile`, the loader reads them from the schema file that [`nohead schema pull`](https://docs.nohead.io/guides/schema-as-code) writes (a path relative to the folder Astro runs in, usually the project's root, or a URL), and never asks the API for them:

```ts
loader: noheadLoader({ collection: "posts", schemaFile: "nohead.schema.yaml", apiKey: NOHEAD_API_KEY }),
```

- The schema and types are the same as from the API. The collection is its slug in the file.
- Without a key, a load leaves the collection empty (with none of an earlier build's entries, which Astro keeps between builds) and warns, so a check runs; with one, records load as usual. A build without a key builds no pages from the collection, so a deploy needs the key as before.
- If the site declares the key in `astro:env`, make it optional there (`envField.string({ context: "server", access: "secret", optional: true })`), or Astro refuses to run without it before the loader does.
- Commit the file and pull it again when the fields change (then restart `astro dev`, which doesn't watch the file). `npx nohead schema diff --exit-code` exits 1 while the file and the project differ, for a CI check.

- **Entries.** Each record becomes an entry whose `id` is the record ID and whose `data` is its fields, checked by the collection's schema. Collections load when the site builds and when `astro dev` starts. Each load lists the whole collection, removes the entries of records that are gone, and skips records that haven't changed.
- **Published only.** Only published records load, whatever the key may read, so a published-only key (`nohead_pk_…`) is enough. `filter` adds conditions (`{ featured: true }`); `filter: { published_at: undefined }` loads every record.
- **Rich text** reads as HTML (or Markdown with `richText: "markdown"`). `body` names the field that `render(entry)` renders: it moves out of `data` into the entry's rendered content. As Markdown, it goes through Astro's own Markdown pipeline (your plugins, syntax highlighting, `headings`), its images keep their own URLs, and its videos become `<video>` players, as in HTML. A video's poster and size come from expanding the field, which the loader does itself: it takes the key's `assets:read` scope and one of the five fields `expand` can name. Without either, the videos have no posters. A record can have several rich text fields and an entry renders one; the others stay in `data` as HTML, for `<Fragment set:html={post.data.summary} />`.
- **Order.** Astro doesn't keep an order for a collection (from Astro 6, `getCollection` returns entries by ID), so sort what it returns: `posts.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf())`.
- **Relations** stay record IDs, for `reference("people")` and `getEntry`.
- **Assets** named in `expand` replace their ID with the asset: `id`, `filename`, `content_type`, and when they have them `alt`, `width`, `height`, `image_url`, `poster_url`, `file_url`, `media_url`, `duration_ms` and `has_audio` (`EmbeddedAsset`). A video's `poster_url` is a frame to show before it plays, and comes with its size: `<video src={film.media_url} poster={film.poster_url} width={film.width} height={film.height} controls />`. Its `duration_ms` is its length in milliseconds, and `has_audio` says whether it has an audio track, even a silent one. With the image service, `@nohead/astro/image-service` (under [Images](#images)), `<Image>` writes sizes and formats into the image's URL. An expanded relation becomes `{ id, data }`. An asset or record deleted since is left out, and so is an unpublished record, unless `filter` loads unpublished entries too.
- **The record's own times** are in `data` too: `published_at` (when it was published; publishing again moves it), `created_at` and `updated_at`. Nohead reserves these keys, so no field can clash with them. Sort or date posts by `published_at`, and give a sitemap `updated_at`. With entries limited to published records (the default), every entry has `published_at`.
- **Empty fields** are left out of `data` rather than `null`, so `.optional()` fits them. Without the loader's schema, dates and times are strings: `z.coerce.date()` makes them `Date`s.
- **Dates without a time** become `Date`s at midnight UTC, as Astro makes front-matter dates. Format them in UTC, `date.toLocaleDateString("en-GB", { timeZone: "UTC" })`, or west of Greenwich they show as the day before.
- **The key** is `apiKey`. Astro keeps `.env` in `import.meta.env`, so pass the key from there as above. Given, even empty, it is the only key the loader reads, so a site whose own variable is unset never reads with another project's `NOHEAD_API_KEY` from the shell; left out, the loader reads `NOHEAD_API_KEY` from the environment. The API's address is `NOHEAD_API_URL`, if set, as for the client; the other client options (`timeout`, `maxRetries`, `headers`) apply too.

## Images

`image: { service: { entrypoint: "@nohead/astro/image-service" } }` in astro.config, then `<Image>` and `<Picture>` (and `getImage`) write each size and format into a Nohead image's URL, which makes it on request: the build never downloads or resizes a Nohead image. Your site's own images (imported ones, and remote ones in `image.domains`) go through Astro's sharp service, resized and converted at build time as Astro does by default.

```astro
---
import { Image } from "astro:assets"
import { imageMetadata } from "@nohead/astro"
import logo from "../assets/logo.png"

const cover = imageMetadata(post.data.cover) // or an `Asset` from @nohead/sdk
---
<Image src={logo} alt="" />                                  <!-- resized at build -->
<Image src={cover} widths={[480, 960]} sizes="30rem" alt="" /> <!-- Nohead's image URLs -->
<Image src={asset.image_url} width={800} height={600} alt="" />
```

- **`imageMetadata(asset)`** gives an image asset's URL and original size, as Astro's image metadata: `width` and `height` become optional, and no `srcset` width is larger than the original (a larger one becomes the original's width). It's undefined for a file, a video or an image still processing. Only for this image service: Astro's own would look for the file in your site.
- **An `image_url`** works too, with `width` and `height`; Astro can't know the original's size from a URL.
- **Fits and positions:** a box of both sizes is cropped (`cover`) unless a `fit` says otherwise. A crop keeps the part `position` names: CSS keywords (`top`, `left bottom`), a compass point (`northeast`), or `attention` for a smart crop; a percentage crops from the centre. `fit="outside"` covers the box without cropping when the original's size is known (`imageMetadata`), and crops to it otherwise.
- **Formats:** WebP unless a `format` says otherwise. Give an SVG `format="svg"` to keep it a vector (an asset's `content_type` tells).
- **Defaults** for every Nohead image go in the service's `config`, and an image's own options win: `service: { entrypoint: "@nohead/astro/image-service", config: { quality: 70 } }` (`format` too). The same `config` takes sharp's options (`jpeg`, `webp`, `avif`, `kernel`…) for your own images.
- **`sharp`** is needed for your own images, as with Astro's default service.

Needs Astro 5.9 or later.

## Development

```bash
npm install
npm test            # unit tests
npm run typecheck
npm run lint
npm run format      # Prettier
```

The client and the API's contract are `@nohead/sdk`'s, tested there; these tests cover what the loader and the image service do with the API's answers. They run against the oldest `@nohead/sdk` the package takes (the lockfile's) and, in CI, the newest in its range too.

## Releasing

A release is a version in `package.json` with its section in `CHANGELOG.md` on `main`. The Nohead API repository's "Astro release" workflow checks them and tags the commit `v<version>`; the tag starts this repository's release workflow, which stages the package on npm (trusted publishing) and drafts the GitHub release, both approved by a maintainer.

## License

MIT

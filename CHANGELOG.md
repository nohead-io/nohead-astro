# Changelog

Changes to `@nohead/astro` that you can notice. Versions follow
[Semantic Versioning](https://semver.org): additive changes are minor
releases; a change that could break your site is a major one. Before 1.0, a
minor release may also break it, and its notes mark each such change
**Breaking**. Each release's section is its GitHub release's notes.

## 0.9.0

- An expanded video has its length in milliseconds, `duration_ms`, and
  `has_audio`, whether it has an audio track, even a silent one. Nohead reads
  both a few seconds after the upload; a video whose length it can't read has
  neither. This needs `@nohead/sdk` 0.34.0, now the oldest the package takes.

## 0.8.0

- With `richText: "markdown"`, a video in the `body` field's text has its
  poster, `width` and `height` in `<Content />`, as it has with HTML, and an
  entry renders again once its video gets a poster. This takes the key's
  `assets:read` scope and one of the five fields `expand` can name; without
  either, the video shows as before.

## 0.7.0

- An expanded video has its `poster_url`, a frame to show before it plays
  (`<video poster>`), and with it the video's `width` and `height`. Nohead
  makes it a few seconds after the upload; a video over 10 minutes, or one it
  can't read, has none. This needs `@nohead/sdk` 0.32.0, now the oldest the
  package takes.

## 0.6.0

- With `richText: "markdown"`, a video in the `body` field's text is a
  `<video>` player in `<Content />`, as it is with HTML, and an image or a
  video deleted since is left out. Both used to be broken images.
- With `richText: "markdown"`, an image whose URL `image.domains` or
  `image.remotePatterns` takes shows in `<Content />`, from its own URL. It
  used to be an `<img>` without a `src`.

After upgrading, run `astro build --force` once: Astro keeps the entries that
haven't changed as an earlier version rendered them.

## 0.5.0

- The image service keeps the part of an image that `position` names when
  it crops (`position="top"`, `"left bottom"`, a compass point such as
  `"northeast"`, or `"attention"` for a smart crop). It used to crop from
  the centre whatever `position` said. Percentages still crop from the
  centre.
- `fit="outside"` scales an image with a known size (`imageMetadata`) to
  cover its box with nothing cut off, as Astro's own service does; it used
  to crop. Without the size, it still crops to the box.
- An image whose `src` is a Nohead URL that already has options, such as
  one an earlier build made, gets the image's options in their place. They
  used to be added beside the URL's own, which made a different image. This
  needs `@nohead/sdk` 0.30.0, now the oldest the package takes.

## 0.4.0

- **Breaking, security:** `body` with `richText: "text"` rendered the
  field's plain text as the entry's HTML, so markup an editor typed in it
  (a `<script>`, say) ran on the site. `body` now takes `richText: "html"`
  (the default, every text escaped) or `"markdown"`, and a loader with
  another is a config error.
- **Breaking:** an `apiKey` given to `noheadLoader` is the only key it
  reads, even when it's empty: `NOHEAD_API_KEY` from the environment counts
  only when `apiKey` is left out. A site passing
  `apiKey: import.meta.env.MY_KEY` with that variable unset used to read
  with whatever `NOHEAD_API_KEY` the shell had, maybe another project's; now
  the load fails for want of a key (with `schemaFile`, the collection is
  empty).
- With `schemaFile` and no key, a load empties the collection, as promised:
  an earlier build's entries, which Astro keeps between builds, were still
  published.
- The warning of a load without a key no longer says to set
  `NOHEAD_API_KEY`, which a site passing its own variable as `apiKey`
  doesn't read.

## 0.3.0

- `schemaFile` reads a collection's fields from the schema file that
  `nohead schema pull` writes, instead of the API:
  `noheadLoader({ collection: "posts", schemaFile: "nohead.schema.yaml" })`.
  The schema and types are the same, and need no key, so `astro check` and
  `astro sync` run without one (in CI, or a fork's pull request); a load
  without a key then leaves the collection empty, with a warning.

## 0.2.0

- **Breaking:** the image service resizes your site's own images again.
  It used to serve every image that wasn't Nohead's as it was, so an
  imported PNG stopped being resized and converted once the service was
  set. Now those go through Astro's sharp service, as with Astro's default:
  `sharp` is needed for them, as it is there, and the service's `config`
  takes sharp's options for them. Nohead's images are still made from their
  URLs, never downloaded or resized by the build.
- `imageMetadata(asset)` gives an image asset (an expanded one, or the
  SDK's `Asset`) as Astro's image metadata, for
  `<Image src={imageMetadata(entry.data.cover)} alt="…" />`: `width` and
  `height` become optional, and no `srcset` width is larger than the
  original. An image's URL is never made larger than its original either.
- On Astro 5, the service's `format` default applies to Nohead images; it
  was WebP whatever the config said.

## 0.1.0

- Nohead's Astro content loader and image service, until now in
  `@nohead/sdk` as `@nohead/sdk/astro` and `@nohead/sdk/astro/image-service`,
  as a package of their own with its own releases. Import `noheadLoader` from
  `@nohead/astro`, and use `@nohead/astro/image-service` as the image
  service's entrypoint. Nothing else changes: it is the loader of
  `@nohead/sdk` 0.17.0, `references` and the records' times included.

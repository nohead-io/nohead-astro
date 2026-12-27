import type { LoaderContext } from "astro/loaders"
import { z } from "astro/zod"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import { noheadLoader, type NoheadLoaderOptions } from "../src/index.ts"
import {
  API_HOST,
  apiError,
  exampleOf,
  mockFetch,
  page,
  record,
} from "./helpers.ts"

type Reply = Parameters<typeof mockFetch>[0][number]

interface Entry {
  id: string
  data: Record<string, unknown>
  digest?: string | number
  rendered?: { html: string }
}

const image = (id: string, fields: Record<string, unknown> = {}) =>
  exampleOf("assets_get", {
    id,
    filename: `${id}.jpg`,
    content_type: "image/jpeg",
    alt: "A chalkboard",
    width: 1200,
    height: 800,
    image_url: `https://images.nohead.io/plain/${id}`,
    file_url: `https://files.nohead.io/${id}.jpg`,
    poster_url: null,
    media_url: null,
    duration_ms: null,
    has_audio: null,
    ...fields,
  })

const film = (fields: Record<string, unknown> = {}) =>
  image("ast_5", {
    filename: "quay.mp4",
    content_type: "video/mp4",
    image_url: null,
    media_url: "https://media.nohead.io/0199/0199",
    ...fields,
  })

/** A published record's own times, which its entry's data carries too. */
const TIMES = {
  published_at: "2026-10-02T12:00:00.000Z",
  created_at: "2026-10-02T12:00:00.000Z",
  updated_at: "2026-10-02T12:00:00.000Z",
}
const UNPUBLISHED_TIMES = {
  created_at: TIMES.created_at,
  updated_at: TIMES.updated_at,
}

const published = (
  id: string,
  data: Record<string, unknown>,
  expanded?: Record<string, unknown>
) => ({
  ...record(id, data),
  published_at: "2026-10-02T12:00:00.000Z",
  ...(expanded ? { expanded } : {}),
})

/**
 * Astro's side of a load: a store kept in a Map, with parseData validating
 * against `schema` as a collection's schema does.
 */
function astro(schema: z.ZodType = z.record(z.string(), z.unknown())) {
  const entries = new Map<string, Entry>()
  const context = {
    collection: "posts",
    store: {
      keys: () => [...entries.keys()],
      get: (id: string) => entries.get(id),
      set: vi.fn((entry: Entry) => {
        entries.set(entry.id, entry)
        return true
      }),
      delete: vi.fn((id: string) => entries.delete(id)),
      clear: () => entries.clear(),
    },
    logger: { info: vi.fn(), warn: vi.fn() },
    parseData: vi.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve(schema.parse(data))
    ),
    generateDigest: (data: unknown) => JSON.stringify(data),
    renderMarkdown: vi.fn((markdown: string) =>
      Promise.resolve({ html: `<p>${markdown}</p>`, metadata: {} })
    ),
  }
  return { context, entries }
}

/** A loader of posts with a key, unless `options` says otherwise. */
function loader(replies: Reply[], options: Partial<NoheadLoaderOptions> = {}) {
  return loaderWithout(replies, { apiKey: "nohead_sk_test", ...options })
}

/** A loader of posts with no `apiKey` unless `options` has one. */
function loaderWithout(
  replies: Reply[],
  options: Partial<NoheadLoaderOptions> = {}
) {
  const { fetch, calls } = mockFetch(replies)
  const load = noheadLoader({
    collection: "posts",
    baseUrl: `https://${API_HOST}`,
    fetch,
    ...options,
  })
  return {
    calls,
    load: (context: ReturnType<typeof astro>["context"]) =>
      load.load(context as unknown as LoaderContext),
  }
}

describe("noheadLoader", () => {
  it("stores every published record, page by page, as parsed by the schema", async () => {
    const { calls, load } = loader(
      [
        page([published("rec_1", { title: "One", date: "2026-10-01" })], "c2"),
        page([published("rec_2", { title: "Two", date: "2026-10-02" })], null),
      ],
      { expand: ["cover"] }
    )
    const { context, entries } = astro(
      z.object({ title: z.string(), date: z.coerce.date() })
    )
    await load(context)

    expect(context.parseData).toHaveBeenCalledWith({
      id: "rec_1",
      data: { title: "One", date: "2026-10-01", ...TIMES },
    })
    expect(entries.get("rec_2")).toEqual({
      id: "rec_2",
      data: { title: "Two", date: new Date("2026-10-02") },
      digest: JSON.stringify({ title: "Two", date: "2026-10-02", ...TIMES }),
      rendered: undefined,
    })
    expect(context.store.set).toHaveBeenCalledTimes(2)
    expect(context.logger.info).toHaveBeenCalledWith(
      "Loaded 2 records from posts"
    )

    const [first, second] = calls.map((call) => call.url.searchParams)
    expect(calls[0]!.url.pathname).toBe("/v1/collections/posts/records")
    expect(first!.get("filter[published_at][exists]")).toBe("true")
    expect(first!.get("limit")).toBe("100")
    expect(first!.has("sort")).toBe(false)
    expect(first!.get("expand")).toBe("cover")
    expect(first!.get("rich_text")).toBe("html")
    expect(second!.get("cursor")).toBe("c2")
  })

  it("adds filters to the published one, which a filter can change", async () => {
    const { calls, load } = loader([page([], null)], {
      filter: { featured: true },
    })
    await load(astro().context)
    expect(calls[0]!.url.searchParams.get("filter[featured]")).toBe("true")
    expect(calls[0]!.url.searchParams.get("filter[published_at][exists]")).toBe(
      "true"
    )

    const all = loader([page([], null)], {
      filter: { published_at: undefined },
    })
    await all.load(astro().context)
    expect(
      all.calls[0]!.url.searchParams.has("filter[published_at][exists]")
    ).toBe(false)
  })

  it("puts expanded assets and records in place of their IDs, and leaves empty values out", async () => {
    const { load } = loader([
      page(
        [
          published(
            "rec_1",
            {
              title: "One",
              summary: null,
              cover: "ast_1",
              gallery: ["ast_2", "ast_3"],
              film: "ast_5",
              photo: "ast_gone",
              category: "rec_9",
              editor: "rec_8",
              related: ["rec_5", "rec_6"],
              authors: ["rec_7"],
              body: '<p><img src="https://images.nohead.io/plain/ast_4"></p>',
            },
            {
              cover: image("ast_1", { alt: null }),
              gallery: [image("ast_2"), image("ast_3")],
              film: image("ast_5", {
                filename: "ast_5.mp4",
                content_type: "video/mp4",
                image_url: null,
                poster_url: "https://images.nohead.io/plain/posters/ast_5",
                media_url: "https://media.nohead.io/ast_5",
                duration_ms: 82_400,
                has_audio: false,
              }),
              photo: null,
              category: published("rec_9", { name: "Studio", about: null }),
              // Unpublished, so left out as entries are.
              editor: record("rec_8", { name: "Draft" }),
              related: [published("rec_5", { title: "Five" }), record("rec_6")],
              body: [image("ast_4")],
            }
          ),
        ],
        null
      ),
    ])
    const { context, entries } = astro()
    await load(context)

    expect(entries.get("rec_1")!.data).toEqual({
      title: "One",
      cover: {
        id: "ast_1",
        filename: "ast_1.jpg",
        content_type: "image/jpeg",
        width: 1200,
        height: 800,
        image_url: "https://images.nohead.io/plain/ast_1",
        file_url: "https://files.nohead.io/ast_1.jpg",
      },
      gallery: [
        expect.objectContaining({ id: "ast_2", alt: "A chalkboard" }),
        expect.objectContaining({ id: "ast_3", width: 1200, height: 800 }),
      ],
      film: {
        id: "ast_5",
        filename: "ast_5.mp4",
        content_type: "video/mp4",
        alt: "A chalkboard",
        width: 1200,
        height: 800,
        poster_url: "https://images.nohead.io/plain/posters/ast_5",
        file_url: "https://files.nohead.io/ast_5.jpg",
        media_url: "https://media.nohead.io/ast_5",
        duration_ms: 82_400,
        has_audio: false,
      },
      // Expanded records carry their times too.
      category: { id: "rec_9", data: { name: "Studio", ...TIMES } },
      related: [{ id: "rec_5", data: { title: "Five", ...TIMES } }],
      // Not expanded: an ID, for reference("people").
      authors: ["rec_7"],
      // A rich text field keeps its text, not the images it shows.
      body: '<p><img src="https://images.nohead.io/plain/ast_4"></p>',
      // The record's own times, under keys no field can have.
      ...TIMES,
    })
  })

  it("embeds unpublished records when the filter sets published_at", async () => {
    const { load } = loader(
      [
        page(
          [
            published(
              "rec_1",
              { editor: "rec_8" },
              { editor: record("rec_8", { name: "Draft" }) }
            ),
          ],
          null
        ),
      ],
      { filter: { published_at: undefined } }
    )
    const { context, entries } = astro()
    await load(context)
    expect(entries.get("rec_1")!.data).toEqual({
      editor: { id: "rec_8", data: { name: "Draft", ...UNPUBLISHED_TIMES } },
      ...TIMES,
    })
  })

  it("gives an unpublished record's entry its times, without published_at", async () => {
    const { load } = loader(
      [page([record("rec_3", { title: "Draft" })], null)],
      {
        filter: { published_at: undefined },
      }
    )
    const { context, entries } = astro()
    await load(context)
    expect(entries.get("rec_3")!.data).toEqual({
      title: "Draft",
      ...UNPUBLISHED_TIMES,
    })
  })

  it("leaves unpublished records out when the filter keeps entries published", async () => {
    const { load } = loader(
      [
        page(
          [
            published(
              "rec_1",
              { editor: "rec_8" },
              { editor: record("rec_8", { name: "Draft" }) }
            ),
          ],
          null
        ),
      ],
      { filter: { published_at: { gte: "2026-01-01" } } }
    )
    const { context, entries } = astro()
    await load(context)
    expect(entries.get("rec_1")!.data).toEqual(TIMES)
  })

  it("renders the body as HTML, moving it out of the data", async () => {
    const { load } = loader(
      [page([published("rec_1", { title: "One", body: "<p>Hi</p>" })], null)],
      { body: "body" }
    )
    const { context, entries } = astro()
    await load(context)
    expect(entries.get("rec_1")).toMatchObject({
      data: { title: "One" },
      rendered: { html: "<p>Hi</p>" },
    })
    expect(entries.get("rec_1")!.data).not.toHaveProperty("body")
    expect(context.renderMarkdown).not.toHaveBeenCalled()
  })

  it("renders a Markdown body through Astro's pipeline", async () => {
    const { calls, load } = loader(
      [page([published("rec_1", { body: "Hi *there*" })], null)],
      { body: "body", richText: "markdown" }
    )
    const { context, entries } = astro()
    await load(context)
    expect(calls[0]!.url.searchParams.get("rich_text")).toBe("markdown")
    expect(context.renderMarkdown).toHaveBeenCalledWith("Hi *there*")
    expect(entries.get("rec_1")!.rendered).toEqual({
      html: "<p>Hi *there*</p>",
      metadata: {},
    })
  })

  // What Astro's processor makes of an image, as the build test shows: one
  // it would optimise has its attributes in __ASTRO_IMAGE_.
  const video = "https://media.nohead.io/0199/0199"
  const withPoster = `src="${video}" poster="https://images.nohead.io/rs:fit:1600:0/plain/posters/ast_5@webp" width="1200" height="800"`
  const player = (
    label: string,
    text: string,
    shown = `src="${video}#t=0.001"`
  ) =>
    `<video ${shown} controls playsinline preload="metadata" loading="lazy"${label}><a href="${video}">${text}</a></video>`
  // A link's title that opens a tag, and code that would close it: taken for
  // one, the code would become the link's attributes and run.
  const textAndTitles = `<p><a href="https://example.com/" title="<img a=">A</a> <code>" src="${video} onmouseover=alert(1) x=" alt="hi"></code></p>`
  const quay =
    '<img src="https://images.nohead.io/plain/a/b" alt="Quay" title="At dusk">'
  it.each([
    {
      name: "a video as a player",
      html: `<p><img src="${video}" alt="Planing a board"></p>`,
      shown: `<p>${player(' aria-label="Planing a board"', "Planing a board")}</p>`,
    },
    {
      name: "a video without a description",
      html: `<img src="${video}" alt="">`,
      shown: player("", "Video"),
    },
    {
      name: "a video with its poster and size",
      html: `<img src="${video}" alt="Quay">`,
      videos: [
        film({ poster_url: "https://images.nohead.io/plain/posters/ast_5" }),
      ],
      shown: player(' aria-label="Quay"', "Quay", withPoster),
    },
    {
      name: "a video without a poster or a description, by its filename",
      html: `<img src="${video}" alt="">`,
      videos: [film({ filename: "a<b>.mp4", width: null, height: null })],
      shown: player("", "a&lt;b&gt;.mp4"),
    },
    {
      name: "markup in a description as text",
      html: `<img alt="<b> src=" src="${video}">`,
      shown: player(' aria-label="&lt;b&gt; src="', "&lt;b&gt; src="),
    },
    {
      name: "a video Astro would optimise",
      html: `<img __ASTRO_IMAGE_="{&quot;alt&quot;:&quot;A \\&quot;<b>\\&quot; &amp;amp; co&quot;,&quot;src&quot;:&quot;${video}&quot;,&quot;index&quot;:0}">`,
      shown: player(
        ' aria-label="A &quot;&lt;b&gt;&quot; &amp;amp; co"',
        "A &quot;&lt;b&gt;&quot; &amp;amp; co"
      ),
    },
    {
      name: "nothing for a deleted image or video",
      html: `<p><img __ASTRO_IMAGE_="{&quot;alt&quot;:&quot;Quay&quot;,&quot;src&quot;:&quot;ast_1&quot;,&quot;index&quot;:0}"></p><p><img src="ast_2" alt=""></p>`,
      shown: "<p></p><p></p>",
    },
    {
      name: "an image Astro would optimise, at its own URL",
      html: '<img class="wide" __ASTRO_IMAGE_="{&quot;className&quot;:[&quot;wide&quot;],&quot;alt&quot;:&quot;A \\&quot;<b>\\&quot;&quot;,&quot;title&quot;:&quot;At dusk&quot;,&quot;src&quot;:&quot;https://images.nohead.io/plain/a/b&quot;,&quot;index&quot;:0,&quot;inferSize&quot;:true}">',
      shown:
        '<img class="wide" alt="A &quot;&lt;b&gt;&quot;" title="At dusk" src="https://images.nohead.io/plain/a/b">',
    },
    { name: "an image as it is", html: quay, shown: quay },
    {
      name: "text and titles as text",
      html: textAndTitles,
      shown: textAndTitles,
    },
  ])("shows in a Markdown body $name", async ({ html, videos = [], shown }) => {
    const { load } = loader(
      [page([published("rec_1", { body: "" }, { body: videos })], null)],
      { body: "body", richText: "markdown" }
    )
    const { context, entries } = astro()
    context.renderMarkdown.mockResolvedValue({ html, metadata: {} })
    await load(context)
    expect(entries.get("rec_1")!.rendered!.html).toBe(shown)
  })

  it("renders a Markdown body again when its video gets a poster, and only then", async () => {
    const { context, entries } = astro()
    const load = async (fields: Record<string, unknown>) => {
      context.store.set.mockClear()
      const { calls, load } = loader(
        [
          page(
            [
              published(
                "rec_1",
                { cover: "ast_1", body: "A film" },
                { cover: image("ast_1"), body: [film(fields)] }
              ),
            ],
            null
          ),
        ],
        { body: "body", richText: "markdown", expand: ["cover"] }
      )
      await load(context)
      expect(calls.map(({ url }) => url.searchParams.get("expand"))).toEqual([
        "cover,body",
      ])
      return context.store.set.mock.calls.length
    }
    const poster_url = "https://images.nohead.io/plain/posters/ast_5"
    expect(await load({})).toBe(1)
    expect(await load({})).toBe(0)
    expect(await load({ poster_url })).toBe(1)
    expect(await load({ poster_url })).toBe(0)
    expect(entries.get("rec_1")!.data).toEqual({
      cover: expect.objectContaining({ id: "ast_1" }),
      ...TIMES,
    })
  })

  // A key without assets:read, and a loader whose own `expand` is at the
  // API's limit (or a body that isn't rich text).
  it.each([
    { status: 403, type: "authorization_error" },
    { status: 400, type: "invalid_request" },
  ])(
    "loads a Markdown body without posters when their expansion gets $status",
    async ({ status, type }) => {
      const { calls, load } = loader(
        [
          apiError(status, type),
          page([published("rec_1", { body: "Hi" })], null),
        ],
        { body: "body", richText: "markdown", expand: ["author"] }
      )
      const { context, entries } = astro()
      await load(context)
      expect(calls.map(({ url }) => url.searchParams.get("expand"))).toEqual([
        "author,body",
        "author",
      ])
      expect(entries.get("rec_1")!.rendered!.html).toBe("<p>Hi</p>")
    }
  )

  // Plain text isn't HTML: as a body, markup an editor typed would run.
  it.each(["document", "text"])("refuses a %s body", (richText) => {
    expect(() =>
      noheadLoader({
        collection: "posts",
        body: "body",
        richText: richText as NoheadLoaderOptions["richText"],
      })
    ).toThrow(/set richText to "html" or "markdown"/)
  })

  it("refuses a loader without a collection", () => {
    expect(() => noheadLoader({ collection: "" })).toThrow(
      "noheadLoader needs a collection"
    )
  })

  it.each([
    {
      when: "apiKey is given, whatever the environment has",
      options: { apiKey: "nohead_sk_given" },
      environment: "nohead_sk_shell",
      key: "nohead_sk_given",
    },
    {
      when: "apiKey isn't given",
      options: {},
      environment: "nohead_sk_shell",
      key: "nohead_sk_shell",
    },
  ])("reads with the key from NOHEAD_API_KEY only when $when", async (row) => {
    vi.stubEnv("NOHEAD_API_KEY", row.environment)
    onTestFinished(() => void vi.unstubAllEnvs())
    const { calls, load } = loaderWithout([page([], null)], row.options)
    await load(astro().context)
    expect(calls[0]!.headers.get("authorization")).toBe(`Bearer ${row.key}`)
  })

  it.each([
    {
      when: "neither apiKey nor NOHEAD_API_KEY has one",
      options: {},
      message:
        "Missing API key: pass `apiKey: import.meta.env.NOHEAD_API_KEY` to noheadLoader, or set NOHEAD_API_KEY in the environment",
    },
    {
      // The site's own variable is unset: another project's key in the
      // shell mustn't stand in for it.
      when: "apiKey is given but empty, even with NOHEAD_API_KEY set",
      options: { apiKey: undefined },
      environment: "nohead_sk_shell",
      message: "Missing API key: the apiKey given to noheadLoader is empty",
    },
  ])("says the key is missing when $when", async (row) => {
    vi.stubEnv("NOHEAD_API_KEY", row.environment ?? "")
    onTestFinished(() => void vi.unstubAllEnvs())
    const { calls, load } = loaderWithout([page([], null)], row.options)
    await expect(load(astro().context)).rejects.toThrow(row.message)
    expect(calls).toEqual([])
  })

  it.each([
    { when: "no key", options: {} },
    {
      when: "an empty apiKey and NOHEAD_API_KEY set",
      options: { apiKey: "" },
      environment: "nohead_sk_shell",
    },
  ])(
    "empties the collection with $when when the types come from a schema file",
    async (row) => {
      vi.stubEnv("NOHEAD_API_KEY", row.environment ?? "")
      onTestFinished(() => void vi.unstubAllEnvs())
      const { calls, load } = loaderWithout([], {
        ...row.options,
        schemaFile: "nohead.schema.yaml",
      })
      const { context, entries } = astro()
      // An earlier build's entries, kept in Astro's data store.
      entries.set("rec_old", { id: "rec_old", data: {} })
      await load(context)

      expect(calls).toEqual([])
      expect(context.logger.warn).toHaveBeenCalledWith(
        "No API key, so the posts collection is empty: its types come from nohead.schema.yaml, and its records need a key."
      )
      expect([...entries.keys()]).toEqual([])
    }
  )

  it("loads as usual with a key when the types come from a schema file", async () => {
    const { calls, load } = loader([page([published("rec_1", {})], null)], {
      schemaFile: "nohead.schema.yaml",
    })
    const { context, entries } = astro()
    await load(context)

    expect(calls).toHaveLength(1)
    expect([...entries.keys()]).toEqual(["rec_1"])
  })

  it("calls the API at NOHEAD_API_URL when it is set, as the client does", async () => {
    vi.stubEnv("NOHEAD_API_URL", "http://localhost:3000")
    onTestFinished(() => void vi.unstubAllEnvs())
    const { calls, load } = loader([page([], null)], { baseUrl: undefined })
    await load(astro().context)
    expect(calls[0]!.url.origin).toBe("http://localhost:3000")
  })

  it("removes entries no longer listed and skips unchanged ones", async () => {
    const { context, entries } = astro()
    const first = loader([
      page(
        [
          published("rec_1", { title: "One" }),
          published("rec_2", { title: "Two" }),
        ],
        null
      ),
    ])
    await first.load(context)
    context.parseData.mockClear()
    context.store.set.mockClear()

    const second = loader([
      page([published("rec_2", { title: "Two, revised" })], null),
    ])
    await second.load(context)
    expect(context.store.delete).toHaveBeenCalledWith("rec_1")
    expect([...entries.keys()]).toEqual(["rec_2"])
    expect(context.store.set).toHaveBeenCalledTimes(1)

    context.store.set.mockClear()
    await loader([
      page([published("rec_2", { title: "Two, revised" })], null),
    ]).load(context)
    expect(context.store.set).not.toHaveBeenCalled()
  })

  it("leaves the entries as they were when a request fails", async () => {
    const { context, entries } = astro()
    await loader([page([published("rec_1", { title: "One" })], null)]).load(
      context
    )
    const failing = loader(
      [
        page([published("rec_2", {})], "c2"),
        apiError(401, "authentication_error"),
      ],
      { maxRetries: 0 }
    )
    await expect(failing.load(context)).rejects.toThrow()
    expect([...entries.keys()]).toEqual(["rec_1"])
    expect(context.store.delete).not.toHaveBeenCalled()
  })

  it("fails the load, changing nothing, when the schema rejects a record", async () => {
    const { context, entries } = astro(z.object({ title: z.string() }))
    await loader([page([published("rec_1", { title: "One" })], null)]).load(
      context
    )
    context.store.set.mockClear()
    const { load } = loader([
      page(
        [
          published("rec_2", { title: "Two" }),
          published("rec_3", { title: 3 }),
        ],
        null
      ),
    ])
    await expect(load(context)).rejects.toThrow(z.ZodError)
    expect([...entries.keys()]).toEqual(["rec_1"])
    expect(context.store.set).not.toHaveBeenCalled()
    expect(context.store.delete).not.toHaveBeenCalled()
  })
})

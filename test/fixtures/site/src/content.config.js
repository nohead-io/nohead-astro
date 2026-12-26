import { defineCollection } from "astro:content"

import { noheadLoader } from "../../../../src/index.ts"

const video = "https://media.nohead.io/0000/0000"

/** One post, from a stand-in for the API, read as Markdown. */
const post = {
  id: "rec_1",
  object: "record",
  published_at: "2026-10-02T12:00:00.000Z",
  data: {
    body: [
      `![Planing "Q&A" <b>](${video})`,
      "![Deleted](ast_1)",
      '![A "Q&A" <b>](https://images.nohead.io/plain/0000/0001 "At dusk")',
      `\`\`\`html\n<img src="${video}">\n\`\`\``,
      `\`<img src="${video}">\``,
    ].join("\n\n"),
  },
}

export const collections = {
  posts: defineCollection({
    loader: {
      ...noheadLoader({
        collection: "posts",
        body: "body",
        richText: "markdown",
        apiKey: "nohead_sk_test",
        fetch: () =>
          Promise.resolve(
            Response.json({
              data: [post],
              meta: { next_cursor: null, has_more: false },
            })
          ),
      }),
      // Its fields would take another answer; the post needs no schema.
      createSchema: undefined,
    },
  }),
}

import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { build } from "astro"
import sharp from "sharp"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

/**
 * A real build of a site: a page with one image of its own and one of
 * Nohead's, through the image service, and a post whose Markdown has an
 * image and a video, through the loader. The service rests on a condition inside
 * Astro's getImage (a remote `src` that getURL returns as it is gets no
 * file in the build): this keeps it true across Astro releases,
 * and so for the HTML that the loader finds images and videos in.
 */
const root = fileURLToPath(new URL("fixtures/site/", import.meta.url))
let outDir: string
let html: string
const fetched: string[] = []

beforeAll(async () => {
  // Made here, not committed (.gitignore).
  await mkdir(join(root, "src/assets"), { recursive: true })
  await sharp({
    create: { width: 2000, height: 1000, channels: 3, background: "#c33" },
  })
    .png()
    .toFile(join(root, "src/assets/local.png"))
  outDir = await mkdtemp(join(tmpdir(), "nohead-astro-build-"))
  const realFetch = globalThis.fetch
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    fetched.push(String(input instanceof Request ? input.url : input))
    return realFetch(input, init)
  })
  // Without the entries an earlier run's build kept.
  await build({ root, outDir, logLevel: "error", force: true })
  html = await readFile(join(outDir, "index.html"), "utf8")
}, 60_000)

afterAll(async () => {
  vi.restoreAllMocks()
  if (outDir) await rm(outDir, { recursive: true, force: true })
})

const img = (id: string) =>
  html.match(new RegExp(`<img[^>]*id="${id}"[^>]*>`))?.[0] ?? ""

describe("a build with the image service", () => {
  it("resizes and converts the site's own images, as Astro's default service does", async () => {
    const files = await readdir(join(outDir, "_astro"))
    expect(files.filter((file) => /^local\..*\.webp$/.test(file))).toHaveLength(
      3
    )
    expect(img("local")).toMatch(/src="\/_astro\/local\.[^"]+\.webp"/)
    expect(img("local")).toMatch(/srcset="\/_astro\/local\.[^"]+\.webp 400w, /)
  })

  it("leaves Nohead's images to their URLs: nothing downloaded, nothing in the build", async () => {
    expect(fetched.filter((url) => url.includes("images.nohead.io"))).toEqual(
      []
    )
    const files = await readdir(join(outDir, "_astro"))
    expect(files.filter((file) => !file.startsWith("local."))).toEqual([])
    // 1600 is above the 1000 px original: its own width instead.
    expect(img("nohead")).toContain(
      'src="https://images.nohead.io/rs:fill:1000:500/plain/0000/0000@webp"'
    )
    expect(img("nohead")).toContain(
      'srcset="https://images.nohead.io/rs:fill:400:200/plain/0000/0000@webp 400w, https://images.nohead.io/rs:fill:800:400/plain/0000/0000@webp 800w, https://images.nohead.io/rs:fill:1000:500/plain/0000/0000@webp 1000w"'
    )
    expect(img("nohead")).toContain('width="1000" height="500"')
  })
})

it("a build plays a video in a Markdown body, and leaves one shown in code", async () => {
  const post = await readFile(join(outDir, "post/index.html"), "utf8")
  const video = "https://media.nohead.io/0000/0000"
  expect(post.match(/<video.*?<\/video>/g)).toEqual([
    `<video src="${video}#t=0.001" controls playsinline preload="metadata" loading="lazy" aria-label="Planing “Q&amp;A” &lt;b&gt;"><a href="${video}">Planing “Q&amp;A” &lt;b&gt;</a></video>`,
  ])
  expect(post).toContain(`<code>&lt;img src="${video}"&gt;</code>`)
})

it("a build shows an image in a Markdown body, from a host the site optimises", async () => {
  const post = await readFile(join(outDir, "post/index.html"), "utf8")
  expect(post.match(/<img(?:[^">]|"[^"]*")*>/g)).toEqual([
    '<img alt="A “Q&amp;A” <b>" title="At dusk" src="https://images.nohead.io/plain/0000/0001">',
  ])
})

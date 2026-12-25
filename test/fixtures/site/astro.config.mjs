// The site test/build.test.ts builds, with the image service from source.
import { defineConfig } from "astro/config"

export default defineConfig({
  image: {
    service: { entrypoint: "../../../src/image-service.ts" },
    // Has Astro mark the Nohead images in Markdown, to optimise them.
    domains: ["images.nohead.io"],
  },
  logLevel: "error",
})

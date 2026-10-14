// @ts-check
import { defineConfig } from "astro/config";

export default defineConfig({
  site: process.env.SITE_URL ?? "https://dotpublic.org",
  output: "static",
  trailingSlash: "always",
  build: {
    format: "directory",
    // The CSP forbids inline styles and scripts, so everything ships as files.
    inlineStylesheets: "never",
  },
  vite: {
    build: { assetsInlineLimit: 0 },
  },
  devToolbar: { enabled: false },
});

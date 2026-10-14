import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the static assets: the public site's CSS and its small script, and the admin
// SPA. The Worker is bundled by wrangler from src/worker/index.ts and reads the manifest
// for the site's fingerprinted file names.
export default defineConfig({
  root: "src",
  publicDir: resolve(import.meta.dirname, "public"),
  base: "/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "~": resolve(import.meta.dirname, "src") } },
  build: {
    outDir: resolve(import.meta.dirname, "dist/client"),
    emptyOutDir: true,
    manifest: true,
    // The CSP forbids inline script and style.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        admin: resolve(import.meta.dirname, "src/admin/index.html"),
        site: resolve(import.meta.dirname, "src/site/client/site.ts"),
      },
    },
  },
});

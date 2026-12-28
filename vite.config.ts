/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
// @ts-expect-error a plain script without types
import { notices } from "./tools/notices.mjs";

const libraries = notices();
export default defineConfig({
  base: "./",
  plugins: [libraries.main],
  // Our part of PlayDrop's avatar kit lies in vendor/ and is taken from there. It brings no three of its own.
  resolve: { alias: { "@playdrop/avatar-kit": fileURLToPath(new URL("./vendor/avatar-kit/index.mjs", import.meta.url)) }, dedupe: ["three"] },
  worker: { format: "es", plugins: () => [libraries.worker()] },
  // The sign in the browser's tab stays a file: a page may forbid pictures from a data address.
  build: { target: "es2022", chunkSizeWarningLimit: 2000, assetsInlineLimit: (file) => (file.endsWith("favicon.svg") ? false : undefined) },
  // The limits check nothing, they only end what hangs. Vitest's own five seconds are over before a crowded machine has made one piece of land.
  // The Boathouse has tests of its own, see boathouse/README.md.
  test: {
    alias: { "@playdrop/server": fileURLToPath(new URL("./server/testing/social.mjs", import.meta.url)) },
    exclude: ["**/node_modules/**", "**/dist/**", "boathouse/**"], setupFiles: ["tests/breathe.ts"], testTimeout: 120_000, hookTimeout: 120_000 },
});

/// <reference types="vitest/config" />
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
// @ts-expect-error a plain script without types
import { notices } from "./tools/notices.mjs";

// Give WebKit a list of the cold files for a dynamic import. Derive it from the
// finished build so the renderer and the avatar kit always share one module URL.
const retries: Plugin = {
  name: "opencraft-module-files",
  apply: "build",
  transformIndexHtml(_html, { bundle, chunk }) {
    if (!bundle || !chunk) return;
    const files = (start: string, seen = new Set<string>()) => {
      const part = bundle[start];
      if (part?.type === "chunk" && !seen.has(start)) {
        seen.add(start);
        for (const dep of part.imports) files(dep, seen);
      }
      return seen;
    };
    const initial = files(chunk.fileName);
    return ["graphics", "icons-paint", "avatar-kit", "fit", "voxel", "toon", "real"].map((id) => {
      const entry = Object.values(bundle).find((c) => c.type === "chunk" && c.isDynamicEntry && c.name === id);
      if (!entry) throw new Error(`Missing dynamic entry for ${id}`);
      const cold = [...files(entry.fileName)].filter((file) => !initial.has(file));
      return { tag: "meta", injectTo: "head" as const, attrs: { name: `oc-${id}`, content: cold.join(" ") } };
    });
  },
};

const libraries = notices();
export default defineConfig({
  base: "./",
  plugins: [libraries.main, retries],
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

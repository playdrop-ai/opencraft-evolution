#!/usr/bin/env node
/** A dev server of its own for the pictures of the Real look: node tools/ground/serve.mjs [port]. Its cache lies outside node_modules, so several can run. */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), port = Number(process.argv[2] ?? 5341);
// Nothing watches the files, so every page that is opened begins with modules read anew. Without this an edit is never seen.
const fresh = { name: "fresh", configureServer(s) { s.middlewares.use((q, _, next) => {
  // The photo layers are asked for beside the page, and the test page does not lie at the root like the game does.
  q.url = q.url?.replace(/^\/.*\/stuff\/(512|1024)\//, "/stuff/$1/");
  if (/(\.html|\/)(\?|$)/.test(q.url ?? "")) for (const e of Object.values(s.environments)) e.moduleGraph.invalidateAll(); next(); }); } };
const server = await createServer({ root, plugins: [fresh], logLevel: "error", cacheDir: resolve(root, ".vite-ground"), server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null, fs: { strict: false } }, optimizeDeps: { include: ["three/webgpu", "three/tsl"] } });
await server.listen(); console.log(`http://127.0.0.1:${port}/`);

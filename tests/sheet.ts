/** The real interface on the page of the tools, in the installed Chrome: for tests that look and touch. One server and one browser for each file. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll } from "vitest";
import { PATIENCE, openChrome } from "./chrome";

export type { Page };
export interface Sheet { w?: number; h?: number; /** "touch" gives the page fingers as well. */ device?: "touch" | "keyboard" | "pad"; look?: string; lang?: string; /** Nothing fades in or swings, so a page counts as soon as it is there. */ quiet?: boolean }

/** Call once at the top of a file. `there` is false where no Chrome is installed: then the tests are skipped. */
export async function sheets(): Promise<{ there: boolean; open(query: string, o?: Sheet): Promise<Page> }> {
  const browser = await openChrome();
  let vite: ViteDevServer, cache = "", base = "";
  if (browser) {
    beforeAll(async () => {
      cache = await mkdtemp(join(tmpdir(), "oc-sheet-"));
      vite = await createServer({ configFile: false, root: process.cwd(), base: "/", cacheDir: cache, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
      await vite.listen(); base = vite.resolvedUrls!.local[0];
    }, PATIENCE);
    afterAll(async () => { await browser.close(); await vite?.close(); if (cache) await rm(cache, { recursive: true, force: true }); }, PATIENCE);
  }
  return {
    there: !!browser,
    async open(query, { w = 1280, h = 720, device = "keyboard", look = "voxel", lang = "en", quiet = true } = {}) {
      // Glass that is touched has two dots or more to a pixel, and the letters of the Pixel look stand on dots.
      const page = await browser!.newPage({ viewport: { width: w, height: h }, hasTouch: device === "touch", deviceScaleFactor: device === "touch" ? 2 : 1 });
      // What a test asks for in its query comes first: of two values with one name the sheet takes the first.
      await page.goto(`${base}tools/ui-sheet.html?solo&still&${query}&device=${device}&look=${look}&lang=${lang}`);
      await page.waitForFunction(() => "sheet" in window);
      if (quiet) await page.addStyleTag({ content: "*, *::before, *::after { animation: none !important; transition: none !important; }" });
      return page;
    },
  };
}
/** Runs in the page: two pictures later everything that was asked for is laid out. */
export const settled = (page: Page): Promise<void> => page.evaluate(async () => { for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r)); });

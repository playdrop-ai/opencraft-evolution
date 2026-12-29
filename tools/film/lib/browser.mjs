/** The game in Chrome, served from a print, with our clock in it. */
import { readFile, realpath } from "node:fs/promises";
import { avatarFile } from "./avatar-files.mjs";
import { createServer as createSocket } from "node:net";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { QUIET } from "../../quiet.mjs";
import { createServer } from "vite";

const FLAGS = [
  QUIET,
  "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows", "--hide-scrollbars", "--force-color-profile=srgb", "--mute-audio",
  // Lets the stage throw sent pictures away in time, see Stage.send.
  "--js-flags=--expose-gc",
  // Nothing from outside takes part in a film: the game has to look the same without a network, and its loader copes.
  // Filtering requests one by one instead would send every picture through the debugger, which takes seconds a frame.
  "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
];
if (process.platform === "darwin") FLAGS.push("--use-angle=metal");

const PACKAGES = ["three/webgpu", "three/tsl", "@colyseus/sdk"];

/** A port that nobody has. Asking the system for one, instead of counting up from a fixed number, never meets a neighbour's. */
async function freePort() {
  const probe = createSocket(), port = await new Promise((done, failed) => { probe.once("error", failed); probe.listen(0, "127.0.0.1", () => done(probe.address().port)); });
  await new Promise((done) => probe.close(done));
  return port;
}
/** Serves a print on a free port. `routes` answer requests from the page: { "/path": async (request, query) => text }. */
export async function servePrint(print, routes = {}, { sound = false } = {}) {
  const plugin = {
    name: "film", enforce: "pre",
    load: (id) => (!sound && /\/src\/audio\/index\.ts$/.test(id) ? readFile(join(print.root, "tools/film/page/silent.js"), "utf8") : null),
    configureServer(server) {
      // Optional local Avatar Kit for films with an explicit cast. Chrome stays offline.
      const source = process.env.OC_FILM_AVATARS;
      if (source) server.middlewares.use("/film-avatars", (req, res) =>
        avatarFile(source, new URL(req.url, "http://film").pathname, res));
      for (const [path, answer] of Object.entries(routes)) server.middlewares.use(path, (req, res) => {
        const query = new URL(req.url, "http://film").searchParams;
        answer(req, query).then((text) => { res.statusCode = 200; res.end(text ?? ""); }, (error) => { res.statusCode = 500; res.end(String(error?.message ?? error)); });
      });
    },
  };
  const serve = async () => createServer({
    root: print.root, configFile: join(print.root, "vite.config.ts"), logLevel: "error", cacheDir: join(print.root, ".vite"), plugins: [plugin],
    // Everything the game imports by name. Finding out would mean reading every page of the project, the unfinished ones too.
    optimizeDeps: { noDiscovery: true, include: PACKAGES },
    server: { host: "127.0.0.1", port: await freePort(), strictPort: true, hmr: false, watch: null, fs: { allow: [print.root, await realpath(join(print.root, "node_modules"))] } },
  });
  let server;
  // Somebody else may take the port in the moment between finding it and using it. Then another one is found.
  for (let tries = 5; ; tries--) { server = await serve(); try { await server.listen(); break; } catch (error) { await server.close(); if (tries <= 1 || !/in use/.test(error.message)) throw error; } }
  // Node closes a connection after five idle seconds, now and then just when a picture is sent over it.
  Object.assign(server.httpServer, { keepAliveTimeout: 3_600_000, headersTimeout: 3_660_000, requestTimeout: 0 });
  return { base: `http://127.0.0.1:${server.httpServer.address().port}/`, close: () => server.close() };
}

export const openBrowser = () => chromium.launch({ channel: "chrome", headless: true, args: FLAGS });

/**
 * A page of the game that has reached play. `params` are address parameters, see src/app/start.ts. The page has its own
 * storage, so several players do not share settings. `lang` is the language the browser asks for, and the game speaks it; English if nothing is said.
 */
export async function openGame(browser, base, params, { size, ratio = 1, touch = false, agent, lang }) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: ratio, hasTouch: touch, ...(agent ? { userAgent: agent } : {}), ...(lang ? { locale: lang } : {}) });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(120_000);
  const own = new URL(base).hostname, outside = (address) => { try { return new URL(address).hostname !== own; } catch { return false; } };
  page.on("console", (m) => { const { url } = m.location(); if (m.type() === "error" && !url.endsWith("/favicon.ico") && !outside(url)) errors.push(m.text()); });
  page.on("requestfailed", (r) => { if (!outside(r.url())) errors.push(`${r.url().slice(0, 120)}: ${r.failure()?.errorText}`); });
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  // Whoever waits for an answer of a page that has died would wait for ever. When the browser goes too, every question is answered with an error.
  page.on("crash", () => { errors.push("The page has died, most likely for want of memory"); void browser.close(); });
  await page.addInitScript(await readFile(new URL("../page/clock.js", import.meta.url), "utf8"));
  const url = new URL(base);
  for (const [k, v] of Object.entries({ debug: 1, ...params })) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  return { page, errors, context };
}
/**
 * Now and then a page fails to load one of its files in the very first second (ERR_FAILED), and works when it is opened again. Why is
 * not known. `open` opens a game and brings it to where the first frame can be drawn; it is tried once more when that goes wrong
 * before anything has been filmed, and the second failure is told as it is.
 */
export async function twice(open, say = () => undefined) {
  try { return await open(); } catch (error) {
    if (!/did not reach|ERR_FAILED|Failed to fetch dynamically/.test(error.message)) throw error;
    say(`the game did not start (${error.message.split("\n")[0]}); once more`);
    return open();
  }
}
/** Waits for the game to reach a stage, and says at once what went wrong when it cannot. */
export async function reach({ page, errors }, stage, ms = 90_000) {
  for (const end = Date.now() + ms; ;) {
    const now = await page.evaluate(() => window.__game?.stage ?? null);
    if (now === stage) return;
    if (errors.length || Date.now() > end) throw new Error(`The game did not reach "${stage}" but "${now}":\n${errors.join("\n") || "no error was reported"}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

#!/usr/bin/env node
/**
 * Plays the finished package instead of the sources: the page and the room server exactly as they would be uploaded, in the
 * installed Chrome, with tools/mock-host.html in the place of PlayDrop. Nothing leaves this machine.
 *
 *   npm run package                                   makes dist/package first
 *   node tools/rehearse.mjs [part ...]                parts: guest, account, room, party, invite, phone, conflict, recovery, adapter, webgl, slow. Default: all
 *
 *   guest     no host at all, nobody signed in: play, dig, load the page again, go on
 *   account   a guest signs in, the world joins the account and stands on a second device
 *   room      two players build in one shared world; the same account in a second window takes the place over
 *   party     PlayDrop starts the game for two friends, and the one who follows lands where the leader is
 *   invite    the host reuses a world and closes the party window before a friend accepts
 *   phone     390 x 844 and 844 x 390, with both upper corners covered by the host
 *   conflict  another device saves first
 *   recovery  a dropped renderer download, then two failures with a stalled cloud save
 *   adapter   an unusable first canvas and recovery on a fresh WebGL 2 canvas
 *   webgl     a browser without WebGPU refuses WebGL 2 briefly or for the whole visit
 *   slow      a net of 1.6 Mbit/s with 150 ms delay, from an empty cache to play
 *
 *   --package dir  default dist/package     --port n  default 5341     --room n  default 2597     --out dir  default captures/rehearse
 *   --headed       show the windows
 *
 * The page is served under rules that a strict host might set: nothing from other servers, no code from text, no sound from
 * data addresses. Which rules PlayDrop really sets is not documented, so what breaks here only might break there.
 */
import { spawn } from "node:child_process";
import { createReadStream, existsSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer as createVite } from "vite";
import { laid, sameLand } from "./land.mjs";
import { QUIET } from "./quiet.mjs";
import { KEY, WAY } from "./ways.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), argv = process.argv.slice(2);
const option = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i < 0 ? fallback : argv.splice(i, 2)[1]; };
const pack = join(resolve(root, option("package", "dist/package")), "files"), port = Number(option("port", 5341)), roomPort = Number(option("room", 2597));
const out = resolve(root, option("out", "captures/rehearse")), headed = argv.includes("--headed"), wanted = argv.filter((a) => !a.startsWith("--"));
if (!existsSync(join(pack, "index.html"))) { console.error(`${pack} holds no package. Run npm run package first.`); process.exit(2); }
await mkdir(out, { recursive: true });
const base = `http://127.0.0.1:${port}`, rooms = `ws://127.0.0.1:${roomPort}`, pause = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- Servers -------------------------------------------------------------------------------------------------------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".mp4": "video/mp4", ".txt": "text/plain; charset=utf-8" };
const RULES = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'";
const web = createServer();
// The mock host comes from Vite, whose script opens a socket. It gets this server for that, not the one port that every Vite here would want.
const vite = await createVite({ root, logLevel: "error", appType: "mpa", cacheDir: join(tmpdir(), `oce-rehearse-${process.pid}`), server: { middlewareMode: true, hmr: { server: web }, watch: null } });
web.on("request", (req, res) => {
  const path = decodeURIComponent(new URL(req.url, base).pathname);
  // The package names its files relatively, so it can stand in a folder of its own, as it does on a host.
  if (path === "/play/sdk-stand-in.js") { res.writeHead(200, { "content-type": TYPES[".js"] }); res.end("if (parent !== window && parent.mockPlaydrop) window.playdrop = parent.mockPlaydrop;"); return; }
  if (path.startsWith("/play/")) {
    const file = resolve(pack, path.slice(6) || "index.html");
    if (!file.startsWith(pack + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-security-policy": RULES, "cache-control": "no-store" });
    if (!file.endsWith("index.html")) { createReadStream(file).pipe(res); return; }
    // The one change to the package: the pretend SDK is there before the game asks for it.
    const text = []; createReadStream(file).on("data", (d) => text.push(d)).on("end", () => res.end(Buffer.concat(text).toString("utf8").replace(/<head[^>]*>/i, (m) => `${m}<script src="./sdk-stand-in.js"></script>`)));
    return;
  }
  vite.middlewares(req, res, () => { res.writeHead(404); res.end(); });
});
await new Promise((done, no) => { web.once("error", no); web.listen(port, "127.0.0.1", done); });
let roomServer = null;
async function needRooms() {
  if (roomServer) return;
  const env = { ...process.env }; delete env.NODE_USE_SYSTEM_CA;
  roomServer = spawn(process.execPath, ["server/dev.mjs", String(roomPort), join(pack, "server/index.mjs")], { cwd: root, env, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((done, no) => {
    let text = "";
    roomServer.stdout.on("data", (d) => { text += d; if (text.includes('"ready":true')) done(); });
    roomServer.once("exit", (code) => no(new Error(`the packaged room server ended with ${code}`)));
  });
}

// ---- Hands and eyes ------------------------------------------------------------------------------------------------
const browser = await chromium.launch({ channel: "chrome", headless: !headed, args: [QUIET, "--hide-scrollbars", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"] });
const results = [], trouble = [];
function check(what, ok, more = "") { results.push(!!ok); console.log(`${ok ? "ok  " : "FAIL"} ${what}${more === "" ? "" : `  (${more})`}`); }
class Player {
  constructor(page, name, hosted) {
    this.page = page; this.name = name; this.hosted = hosted; this.asked = new Set(); this.bytes = 0;
    page.on("pageerror", (e) => trouble.push(`${name}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") trouble.push(`${name}: ${m.text().slice(0, 240)}`); });
    page.on("request", (r) => { if (/^(http|ws)/.test(r.url())) this.asked.add(new URL(r.url()).host); });
  }
  /** `fields` are those of the mock host. Without them the page runs on its own. */
  static async open(context, name, fields = null) {
    const p = new Player(await context.newPage(), name, !!fields);
    p.touch = await p.page.evaluate(() => navigator.maxTouchPoints > 0);
    await p.page.goto(fields ? `${base}/tools/mock-host.html?${new URLSearchParams({ page: "/play/index.html?debug=1&seed=7", ...fields })}` : `${base}/play/index.html?debug=1&seed=7`);
    return p;
  }
  get game() { return this.hosted ? this.page.frames().find((f) => f.parentFrame()) ?? this.page.mainFrame() : this.page.mainFrame(); }
  ask(fn, arg) { return this.game.evaluate(fn, arg); }
  async until(fn, arg, ms = 60_000) {
    let last = "";
    for (const end = Date.now() + ms; ;) {
      try { const v = await this.game.evaluate(fn, arg); if (v) return v; last = String(v); } catch (error) { last = String(error.message).split("\n")[0]; }
      if (Date.now() > end) throw new Error(`${this.name} waited in vain for ${String(fn).slice(0, 120)}, last: ${last.slice(0, 160)}`);
      await pause(80);
    }
  }
  /** Presses a button of the mock host, which the captured pointer of a real click would never reach. */
  host(selector) { return this.page.evaluate((q) => document.querySelector(q).click(), selector); }
  title() { return this.until(() => window.__game?.marks.ready && window.__game.stage === "title" && window.__game.ui.current === "title"); }
  async playing({ direct = false } = {}) {
    await this.until(() => window.__game?.stage === "play"); await pause(500);
    const screen = await this.ask(() => window.__game.ui.current);
    if (direct) check(this.name + " enters play without a menu", !screen, screen);
    else if (screen) { await this.ask(() => window.__game.ui.close()); await pause(400); }
  }
  see(selector, hasText) { return this.game.locator(`.oc-ui ${selector}`, hasText ? { hasText } : {}).first(); }
  /** Presses the middle of a thing. Swaying cloth never stands still enough for click(). */
  async press(selector, hasText) {
    const el = this.see(selector, hasText);
    await el.waitFor({ timeout: 10_000 }); await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
    const at = await el.boundingBox(), x = at.x + at.width / 2, y = at.y + at.height / 2;
    await (this.touch ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y)); await pause(200);
  }
  async key(code, ms = 60) { await this.page.keyboard.down(code); await pause(ms); await this.page.keyboard.up(code); await pause(120); }
  async shot(name) { await pause(250); await this.page.screenshot({ path: join(out, `${name}.png`) }); }
  spot() { return this.ask(() => { const { x, y, z } = window.__game.session.sim.player; return { x, y, z }; }); }
  turn(yaw, pitch) { return this.ask(([y, p]) => { window.__game.hub.yaw = y; window.__game.hub.pitch = p; }, [yaw, pitch]); }
  land() { return this.ask(() => window.__game.land.world.exportEditsText()); }
  worlds() { return this.ask(() => window.__game.platform.saves.worlds().length); }
  /** Puts a block near the feet, in a Creative world. New land differs each time, so it looks around until one of its own kind stays: plants and friends change the land too. */
  async build(way = 0, kind = "stone_bricks") {
    const from = await laid(this, kind); await this.key(kind === "stone_bricks" ? "Digit1" : "Digit3");
    for (let i = 0; i < 12; i++) { await this.turn(way + i * 0.55, i % 2 ? -1.05 : -0.75); await pause(150); await this.key(KEY.place, 90); await pause(300); if (await laid(this, kind) > from) return true; }
    return false;
  }
  sound() { return this.ask(() => window.__game.audio.context?.state === "running"); }
}
// Simulate a browser that claims the first canvas but cannot create a context on it.
function failFirstSurface() {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    if (this.id === "game" && (kind === "webgpu" || kind === "webgl2")) {
      window.firstSurface ??= this;
      window.firstKind ??= kind;
      if (this === window.firstSurface) throw new DOMException("Simulated first surface failure", "NotSupportedError");
    }
    return get.call(this, kind, ...rest);
  };
}

const desk = (o = {}) => browser.newContext({ viewport: { width: 1580, height: 760 }, ...o });
const cloudHas = (p, who) => p.page.evaluate((o) => Object.keys(window.mockCloud.peek(o)?.worlds ?? {}).length, who);
async function newRoom(p) { await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-kind.is-workshop"); await p.press(".oc-newworld > .oc-btn"); await p.playing(); return p.ask(() => window.__game.friends.play.code); }

// ---- What gets played ----------------------------------------------------------------------------------------------
const parts = {
  async guest() {
    const began = Date.now(), context = await desk({ viewport: { width: 1280, height: 720 } }), p = await Player.open(context, "guest");
    await p.title(); check("the packaged page reaches its title", true, `${((Date.now() - began) / 1000).toFixed(1)} s`); await p.shot("guest-1-title");
    await p.press(WAY.first); await p.playing();
    const from = await p.spot(); await p.key("KeyW", 900); const to = await p.spot();
    check("a guest starts a Survival world and walks", Math.hypot(to.x - from.x, to.z - from.z) > 1.2);
    check("sound runs, although no sound may come from a data address", await p.sound());
    await p.shot("guest-2-survival"); await pause(3500);
    const spot = await p.spot(); await p.page.reload(); await p.title(); check("the world is still there after a reload", await p.worlds() === 1);
    await p.press(WAY.first); await p.playing(); const back = await p.spot();
    check("and the maker stands where it stood", Math.hypot(back.x - spot.x, back.z - spot.z) < 1.5);
    check("the page asked no other server for anything", [...p.asked].join() === `127.0.0.1:${port}`, [...p.asked].join());
    await context.close();
  },
  async account() {
    const context = await desk(), p = await Player.open(context, "account", {});
    await p.title(); check("the host hears ready once", await p.page.evaluate(() => window.mockPlaydrop.calls.filter((c) => /ready/i.test(c.name)).length) === 1);
    await p.press(WAY.second); await p.playing(); check("a guest builds in a Creative world", await p.build()); await pause(2500);
    await p.host("[data-player='1']"); await p.until(() => window.__game.platform.host.who.userId === 1); await p.until(() => window.__game.platform.saves.status.savedAt !== null);
    await pause(1500); check("after signing in the account holds the world", await cloudHas(p, "user1") === 1 && await p.ask(() => window.__game.stage) === "play");
    const land = await p.land(); await p.ask(() => window.__game.platform.saves.flush()); await pause(500); await p.shot("account-1-signed-in");
    // A second device: its own storage is empty and only the account is the same.
    await p.page.evaluate(() => { document.getElementById("page").value = "about:blank"; document.getElementById("player").value = "1"; document.getElementById("start").click(); }); await pause(800);
    await p.host("#forget"); await p.page.evaluate(() => { document.getElementById("page").value = "/play/index.html?debug=1"; document.getElementById("start").click(); });
    await p.title(); await p.until(() => window.__game.platform.saves.worlds().length > 0); await p.press(WAY.first); await p.playing();
    check("a second device opens the same land", await p.land() === land); await p.shot("account-2-second-device");
    await p.host("[data-player='2']"); await p.title(); check("another player starts with worlds of their own", await p.worlds() === 0);
    await context.close();
  },
  async room() {
    await needRooms();
    const [ca, cb] = [await desk(), await desk()], a = await Player.open(ca, "first", { player: 1, rooms }), b = await Player.open(cb, "second", { player: 2, rooms }); await Promise.all([a.title(), b.title()]);
    const code = await newRoom(a); check("a player opens a shared world on the packaged server", !!code, code);
    await b.press(WAY.friends); await b.see(".oc-code").fill(code); await b.page.keyboard.press("Enter"); await b.playing();
    await a.until(() => window.__game.friends.crew?.members.length === 2); check("a second one enters with the code", true);
    const [x, y] = [await a.build(0.2), await b.build(-1.2, "oak_planks")];
    check("each of the two builds", x && y, `first built ${x}, second built ${y}`); check("both see the same land", await sameLand(a, b)); await a.shot("room-1-first"); await b.shot("room-2-second");
    const twin = await Player.open(ca, "same account", { player: 1, rooms }); await twin.title();
    await twin.press(WAY.friends); await twin.see(".oc-code").fill(code); await twin.page.keyboard.press("Enter"); await twin.playing();
    await a.title(); await a.see(".oc-ask").waitFor({ timeout: 10_000 }); await a.shot("room-3-replaced");
    check("the same account in a second window takes its place over, and nobody stands there twice", await b.until(() => window.__game.friends.crew?.members.length === 2) && await sameLand(twin, b));
    await twin.page.reload(); await twin.playing(); check("a reload leads back into the shared world", await twin.ask(() => window.__game.session.shared));
    const g = await Player.open(await desk(), "signed out", { rooms }); await g.title(); await g.press(WAY.friends); await g.see(".oc-code").fill(code); await g.page.keyboard.press("Enter");
    await g.page.waitForFunction(() => window.mockPlaydrop.count("prompt") === 1, null, { timeout: 15_000 }); await g.shot("room-4-signed-out"); check("somebody signed out is offered an account by the host", await g.ask(() => window.__game.stage) === "title");
    await g.page.evaluate(() => { document.getElementById("player").value = "3"; window.mockPlaydrop.setPlayer(3); }); await g.playing(); check("and walks in once signed in", await g.ask(() => window.__game.friends.play.code) === code);
    for (const c of browser.contexts()) await c.close();
  },
  async party() {
    await needRooms();
    // Windows of one browser share the pretend party, so both friends live in one context. Each still has an account of its own.
    const context = await desk(), a = await Player.open(context, "leader", { player: 1, rooms, party: "on" }); await a.title();
    await a.host("#p-open"); await a.host("#p-invite"); await a.host("#p-accept"); await a.host("#p-start"); await a.playing({ direct: true });
    check("the leader of a party lands in a shared world", await a.ask(() => window.__game.session.shared));
    await context.addInitScript(failFirstSurface);
    const b = await Player.open(context, "follower", { player: 2, rooms, party: "on" }); await b.playing({ direct: true });
    check("a friend can still join after the first graphics context fails", await b.ask(() => window.firstSurface && !window.firstSurface.isConnected && window.__oce.stats().backend === "webgl2"));
    const [x, y] = await Promise.all([a, b].map((p) => p.ask(() => window.__game.friends.play.code))); check("the friend who follows lands in the same one", x === y && await sameLand(a, b), `${x}, ${y}`); await b.shot("party-1-follower");
    await context.close();
  },
  async invite() {
    await needRooms();
    const context = await desk();
    // This server keeps a world only while someone is in it. Keep it open on a separate account.
    const a = await Player.open(context, "host", { player: 1, rooms, party: "on" }); await a.title();
    const code = await newRoom(a);
    const keeper = await Player.open(context, "keeper", { player: 3, rooms }); await keeper.title();
    await keeper.press(WAY.friends); await keeper.see(".oc-code").fill(code); await keeper.page.keyboard.press("Enter"); await keeper.playing();
    await a.page.bringToFront(); await a.ask(() => window.__game.course.leave()); await a.title();
    // The fifth saved world is this one. Like the web host, keep the game running under the invite sheet.
    await a.ask((code) => { Object.defineProperty(window.__game.friends, "atLimit", { value: { code, name: "Hill" } }); }, code);
    await a.page.evaluate(() => { window.mockPlaydrop.pause = () => {}; });
    await a.press(WAY.friends); await a.press(".oc-door.is-party button", "PlayDrop Party");
    await a.press(".oc-ask button", "Use this world");
    await a.page.waitForFunction(() => window.mockPlaydrop.count("party") === 1, null, { timeout: 30_000 });
    await a.until(() => window.__game.course.snapshot?.members.length === 1);
    check("choosing an existing world leaves the mouse free for PlayDrop", await a.ask(() => !document.pointerLockElement));
    await a.page.locator("#p-close").click({ timeout: 3000 });
    await a.until(() => !!window.__game.invitation);
    // Re-lock before the guest arrives. Movement and jump inputs must never open this world to newcomers.
    await a.ask(() => window.__game.friends.play.lock(true));
    await a.until(() => window.__game.friends.play.info.locked, null, 5000);
    const walk = (player, axes) => player.ask((axes) => {
      const pad = window.testPad = { connected: true, id: "pad", mapping: "standard", axes, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      window.__game.hub.pad.source = () => pad;
    }, axes);
    const jump = async (player) => {
      for (const down of [true, false]) {
        await player.ask(async (pressed) => {
          window.testPad.buttons[0].pressed = pressed;
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        }, down);
      }
    };
    const stillLocked = async () => await a.ask(() => window.__game.friends.play.info.locked) &&
      await a.page.evaluate(() => window.mockPlaydrop.count("party")) === 1;
    await walk(a, [-1, 0, 0, 0]);
    await a.page.keyboard.down("ArrowLeft");
    await a.page.evaluate(() => window.mockParties.accept(2, false));
    await a.see(".oc-ask").waitFor({ timeout: 6000 });
    check("a late guest waits for permission in the same world", await a.ask((code) => !window.__game.course.snapshot.launch && window.__game.friends.play.code === code, code));
    // The browser reports repeated keydown while an arrow stays down across the interruption.
    for (let i = 0; i < 3; i++) await a.page.keyboard.down("ArrowLeft");
    await a.page.keyboard.up("ArrowLeft");
    await a.page.keyboard.press("Space"); await a.page.keyboard.press("Space");
    check("a held arrow and fresh jumps cannot accept a surprise invitation", await a.ask(() => document.activeElement?.matches(".oc-ask")));
    await jump(a);
    check("with a held stick the first gamepad press only focuses Not now", await a.ask(() => document.activeElement?.textContent === "Not now"));
    await a.press(".oc-ask button", "Play with friends");
    await a.see(".oc-ask button", "Open and invite").waitFor({ timeout: 5000 });
    await pause(550); await jump(a); await jump(a);
    check("two jumps with the stick still held leave the gate locked", await stillLocked() && !await a.see(".oc-ask").isVisible());
    await a.ask(() => { window.testPad.axes = [0, 0, 0, 0]; window.__game.ui.go("friends"); });
    await a.press(".oc-door.is-here button", "Play with friends");
    await a.see(".oc-ask button", "Open and invite").waitFor({ timeout: 5000 });
    await a.page.keyboard.press("ArrowUp");
    check("the gate defaults to Back", await a.ask(() => document.activeElement?.textContent === "Back"));
    await a.page.keyboard.press("Space");
    check("jump backs out without unlocking", await stillLocked() && !await a.see(".oc-ask").isVisible());
    // The previous button regains focus. A second Space asks the gate question again.
    await a.page.keyboard.press("Space");
    await a.see(".oc-ask button", "Open and invite").waitFor({ timeout: 5000 });
    check("a second jump cannot confirm the gate", await stillLocked() && await a.ask(() => document.activeElement?.matches(".oc-ask")));
    await a.press(".oc-ask button", "Open and invite");
    await a.page.waitForFunction(() => window.mockPlaydrop.count("party") === 2, null, { timeout: 6000 });
    await a.host("#p-start"); await a.host("#p-close");
    const b = await Player.open(context, "late guest", { player: 2, rooms, party: "on" }); await b.playing({ direct: true });
    await a.until(() => window.__game.friends.crew.members.length === 3);
    check("the late guest joins the chosen world without reloading the host", await b.ask(() => window.__game.friends.play.code) === code && await sameLand(a, b));
    await context.close();

    // A party launch can interrupt a solo build. Asking to meet does not authorize sharing this save.
    const other = await desk(), solo = await Player.open(other, "solo", { player: 1, rooms, party: "on" });
    await solo.title(); await solo.press(WAY.second); await solo.playing();
    check("the private world starts in Creative", await solo.ask(() => window.__game.session.sim.mode === "workshop"));
    await walk(solo, [0, -1, 0, 0]);
    await solo.host("#p-open"); await solo.host("#p-accept");
    await solo.see(".oc-ask button", "Open the copy").waitFor({ timeout: 7000 });
    await solo.page.keyboard.press("Space"); await pause(500);
    check("jumping with the stick forward leaves the solo copy unanswered", await solo.ask(() => document.activeElement?.matches(".oc-ask")));
    await jump(solo);
    check("the first gamepad press offers a fresh world", await solo.ask(() => document.activeElement?.textContent === "New shared world"));
    await jump(solo);
    await solo.until(() => window.__game.stage === "play" && window.__game.session.shared);
    check("a second jump starts a fresh Survival world and keeps the Creative save private",
      await solo.ask(() => window.__game.session.sim.mode === "journey" && window.__game.platform.saves.worlds().some((w) => w.mode === "workshop")));
    await other.close();
  },
  async phone() {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const context = await browser.newContext({ viewport: { width: 300 + Math.max(w, 420), height: Math.max(h, 844) }, hasTouch: true }), p = await Player.open(context, `${w} x ${h}`, { size: `${w}x${h}`, corners: "64,96,150,56" }); await p.title();
      const covered = () => p.ask(() => {
        const boxes = [[0, 0, 64, 96], [innerWidth - 150, 0, innerWidth, 56]];
        return [...document.querySelectorAll(".oc-ui button, .oc-ui .oc-goal, .oc-ui .oc-bar, .oc-ui .oc-badge, .oc-ui .oc-vitals, .oc-ui .oc-rail")].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).filter((e) => { const r = e.getBoundingClientRect(); return r.width && boxes.some(([l, t, x, b]) => r.left < x - 1 && r.right > l + 1 && r.top < b - 1 && r.bottom > t + 1); }).map((e) => e.className || e.textContent);
      });
      const pages = {}; pages.title = await covered(); await p.shot(`phone-${w}-1-title`);
      for (const tab of ["worlds", "friends", "settings"]) { await p.ask((t) => window.__game.ui.go(t), tab); await pause(300); pages[tab] = await covered(); }
      await p.ask(() => window.__game.ui.go("title")); await pause(200); await p.press(WAY.first); await p.playing(); pages.play = await covered(); await p.shot(`phone-${w}-2-play`);
      const bad = Object.entries(pages).filter(([, l]) => l.length); check(`${w} x ${h}: nothing lies under the host's corner buttons`, !bad.length, JSON.stringify(Object.fromEntries(bad)));
      check(`${w} x ${h}: nothing sticks out to the side`, await p.ask(() => document.documentElement.scrollWidth <= innerWidth));
      await context.close();
    }
  },
  async conflict() {
    const context = await desk(), p = await Player.open(context, "conflict", { player: 1 }); await p.title();
    await p.press(WAY.second); await p.playing(); await p.build(); await p.until(() => window.__game.platform.saves.status.savedAt !== null); await pause(500);
    await p.host("#conflict"); await p.build(1.5); await p.ask(() => { window.__game.platform.saves.touch(); void window.__game.platform.saves.flush(); });
    const refused = await p.page.waitForFunction(() => window.mockCloud.writes.some((w) => !w.ok) && window.mockCloud.writes.at(-1).ok, null, { timeout: 60_000 }).then(() => true, () => false);
    const both = await p.page.evaluate(() => { const d = window.mockCloud.peek("user1"); return !!d.prefs?.otherDevice && Object.keys(d.worlds).length === 1; });
    check("a save that came second is refused once, joined with the other device's, and written", refused && both); await context.close();
  },
  async adapter() {
    const context = await desk();
    let release;
    const held = new Promise((done) => { release = done; });
    try {
      await context.route("**/assets/graphics-*.js", async (route) => { await held; await route.continue(); });
      await context.addInitScript(failFirstSurface);
      const p = await Player.open(context, "adapter");
      await p.title();
      await p.ask(() => {
        const app = window.__game;
        app.platform.saves.setPref("settings", { ...app.settings, look: "toon" });
        app.adoptSettings();
      });
      check("a saved style arrives before graphics", await p.ask(() => window.__game.looks.now === "toon"));
      await p.press(WAY.first);
      await p.until(() => window.__game?.stage === "loading");
      release();
      await p.playing({ direct: true });
      check("the first context sought was WebGPU", await p.ask(() => window.firstKind === "webgpu"));
      check("a temporary fallback preserves the saved style", await p.ask(() => window.__game.platform.saves.pref("settings").look === "toon"));
      const recovered = await p.ask(() => {
        const game = document.querySelector("#game"), old = window.firstSurface;
        const menu = (el) => el.dispatchEvent(new MouseEvent("contextmenu", { cancelable: true }));
        return old && !old.isConnected && game !== old && menu(old) && !menu(game)
          && window.__oce.stats().backend === "webgl2" && window.__oce.stats().style === "pixel";
      });
      check("the fallback keeps the first click, with mouse handling on the new WebGL 2 surface", recovered);
    } finally { release(); await context.close(); }
  },
  async webgl() {
    for (const mode of ["busy", "off", "after-gpu"]) {
      const name = "webgl-" + mode;
      const context = await desk({ locale: "en-US" });
      let release;
      const held = new Promise((done) => { release = done; });
      try {
        await context.route("**/assets/graphics-*.js", async (route) => { await held; await route.continue(); });
        await context.addInitScript((mode) => {
          if (mode !== "after-gpu") Object.defineProperty(navigator, "gpu", { value: undefined });
          const get = HTMLCanvasElement.prototype.getContext;
          window.attempts = [];
          HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
            if (this.id === "game" && kind === "webgpu") {
              window.refusedGPU = true;
              throw new TypeError("Simulated adapter error");
            }
            if (this.id === "game" && kind === "webgl2") {
              window.attempts.push(performance.now());
              if (mode === "off" || performance.now() - window.attempts[0] < 200) return null;
            }
            return get.call(this, kind, ...args);
          };
        }, mode);
        const p = await Player.open(context, name);
        await p.title(); await p.press(WAY.first);
        release();
        if (mode === "off") {
          await p.see(".oc-loading button").waitFor({ timeout: 8000 });
          check("a disabled browser shows WebGL 2 guidance and a retry", await p.see(".oc-loading [role=alert]", "WebGL 2").isVisible()
            && !await p.see(".oc-loading [role=progressbar]").count() && await p.see(".oc-loading button", "Try again").isVisible());
          check("the host gets the cause without driver details", await p.ask(() => window.__game.platform.failure === "game_boot_failed: renderer_init:not_supported"));
          for (let i = trouble.length - 1; i >= 0; i--) {
            if (trouble[i].startsWith(name + ": ") && trouble[i].includes("Graphics retry failed")) trouble.splice(i, 1);
          }
        } else {
          await p.playing({ direct: true });
          if (mode === "after-gpu") check("the first WebGL refusal followed a WebGPU error", await p.ask(() => window.refusedGPU));
          check("a temporary refusal keeps the first press and its one world", await p.worlds() === 1 && await p.ask(() => window.__oce.stats().backend === "webgl2"));
        }
        check(name + " retries once after the refusal", await p.ask(() => window.attempts.length === 2 && window.attempts[1] - window.attempts[0] >= 200));
      } finally { release(); await context.close(); }
    }
  },
  async recovery() {
    for (const failures of [1, 2]) {
      const context = await desk();
      let release, attempts = 0;
      const held = new Promise((done) => { release = done; });
      await context.route("**/assets/graphics-*.js", async (route) => {
        await held;
        if (++attempts > failures) return route.continue();
        await route.fulfill({ status: 503, headers: { "cache-control": "no-store" }, body: "" });
      });
      const name = "download-" + failures;
      const p = await Player.open(context, name, failures === 2 ? { player: 1 } : null);
      await p.title();
      if (failures === 2) {
        await p.until(() => window.__game.platform.host.who.userId === 1);
        // The write is deliberately left hanging. A device copy must survive the reload.
        await p.ask(() => { window.__game.platform.sdk.me.updateAppData = () => new Promise(() => {}); });
      }
      await p.press(WAY.first);
      await p.until(() => window.__game?.stage === "loading");
      release();
      if (failures === 2) {
        const button = p.see(".oc-loading button");
        await button.waitFor({ timeout: 8000 });
        check("a failed download offers an accessible retry", await p.see(".oc-loading [role=alert]").isVisible() &&
          !await p.see(".oc-loading [role=progressbar]").count() && attempts === 2);
        const started = Date.now();
        await p.press(".oc-loading button");
        await p.until(() => window.__game?.marks.ready && window.__game.ui.current === "title", null, 8000);
        check("retry keeps the world while the cloud is stalled", await p.worlds() === 1 && Date.now() - started < 8000);
        await p.press(WAY.first);
      }
      await p.playing({ direct: true });
      check("world opens after " + failures + " failed graphics request(s)", attempts === failures + 1);
      await context.close();
      // Only the synthetic outage and its final report are expected. Keep all unrelated errors.
      for (let i = trouble.length - 1; i >= 0; i--) {
        if (trouble[i].startsWith(name + ": ") && /Failed to load resource: .*503|Could not load graphics/.test(trouble[i])) trouble.splice(i, 1);
      }
    }
  },
  async slow() {
    const context = await desk({ viewport: { width: 1280, height: 720 } }), page = await context.newPage(), cdp = await context.newCDPSession(page); let bytes = 0;
    await cdp.send("Network.enable"); cdp.on("Network.dataReceived", (e) => { bytes += e.dataLength; });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 94_000 });
    const p = new Player(page, "slow", false), began = Date.now(), at = () => ((Date.now() - began) / 1000).toFixed(1);
    await page.goto(`${base}/play/index.html?debug=1`, { waitUntil: "commit" }); await p.until(() => window.__game?.ui.current === "title", null, 120_000); const seen = at(); await p.title();
    // This server sends files as they are. A host that packs them needs about a third of it.
    check("the title is interactive within 1.5 MB on a slow net", bytes > 0 && bytes <= 1_500_000, `first seen after ${seen} s, ready after ${at()} s, ${(bytes / 1e6).toFixed(2)} MB not packed`);
    // Start while graphics are still loading. A fast title is only useful if it takes the first press.
    check("the menu works before graphics finish", await p.ask(() => !window.__game.core && !window.__game.actors));
    await p.press(WAY.first);
    await p.until(() => window.__game?.stage === "play", null, 120_000);
    check("the first press reaches a world", await p.ask(() => !!window.__game.land?.world && !!window.__game.core?.running), `playing after ${at()} s`);
    await context.close();
  },
};
const unknown = wanted.filter((w) => !parts[w]);
let failed = unknown.length > 0;
if (failed) console.error(`Not known: ${unknown.join(", ")}. There are ${Object.keys(parts).join(", ")}.`);
else for (const name of wanted.length ? wanted : Object.keys(parts)) {
  console.log(`-- ${name}`);
  try { await parts[name](); } catch (error) {
    check(name, false, String(error.message).split("\n")[0]);
    for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await page.screenshot({ path: join(out, `trouble-${name}-${i}.png`) }).catch(() => undefined);
    for (const c of browser.contexts()) await c.close().catch(() => undefined);
  }
}
await browser.close(); await vite.close(); web.closeAllConnections(); web.close(); roomServer?.removeAllListeners("exit"); roomServer?.kill("SIGTERM");
// The one refusal that is expected: the short silent sound that wakes the browser's sound early. The game goes on without it.
const real = [...new Set(trouble)].filter((t) => !/data:audio\/wav/.test(t));
if (real.length < new Set(trouble).size) console.log("note   the silent wake sound was refused, as these rules intend");
for (const t of real) console.log(`page   ${t}`);
console.log(`${results.filter(Boolean).length} of ${results.length} went well, ${real.length} message(s) from the pages`);
process.exit(failed || results.includes(false) || real.length ? 1 : 0);

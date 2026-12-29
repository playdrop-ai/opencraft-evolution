#!/usr/bin/env node
/**
 * Plays the game like a person would and says what worked: real presses on the real interface, in the installed Chrome.
 *
 *   node tools/play.mjs                 every part, one after the other
 *   node tools/play.mjs guest account   only these parts: guest, account, host, early, gates, words, together, links, again, pad, phone, looks,
 *                                       first, match, shelf, refuse, land, moments
 *
 *   guest     a player without an account: a Survival world, some digging, back to the title, a reload, and on from there
 *   account   tools/mock-host.html: a guest world joins the account at sign-in and stands on a second device
 *   host      a host that never answers, covered corners, no sound, another language, sign-in asked for at the gate
 *   early     what arrives while something loads: a press before the save answers, a party, an invite, another player
 *   gates     refused gates, a page that loads again at sign-in, eight worlds and a link, worlds of a guest
 *   words     pages that change under a finger, questions in a row, and the story in French
 *   together  two players with different looks build in one shared world; words, points, lock, send away, delete
 *   links     a party that starts from a solo world, somebody who follows it, invite links, and a line that drops
 *   again     leaving with a double press, and pages that load again while the line to the room is down
 *   pad       a controller alone: a code letter by letter, a new world, signals, and the way back
 *   phone     touch on 844x390 and 390x844, in French; a thumb walks up a step
 *   looks     every new page in all four looks (tools/ui-sheet.html)
 *   first     the first minute with keys, a controller and a thumb, at four sizes: each tag leaves with its deed and stays away
 *   match     look at a block and it comes to hand, on all three devices, in both modes, alone and in a room
 *   shelf     the seven tabs of the list in Creative, the search, what was used last, and the almanac
 *   refuse    a block that will not go down, and one that the room takes back
 *   land      worlds made on another land stay closed and whole
 *   moments   what the hand feels, with the switch, with less motion, on a phone and a controller
 *
 *   --port n  game server, default 5321     --room n  room server, default 2587     --out dir  default captures/wire
 *   --headed  show the windows
 *
 * It starts both servers when nothing answers on their ports, and stops only the ones it started. Shared worlds live in
 * the memory of the room server, and a player may own five of them. So it does not use the port that server/dev.mjs takes, where
 * somebody may have made some already.
 */
import { spawn } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { connect, createServer as listen } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { laid, sameLand } from "./land.mjs";
import { QUIET } from "./quiet.mjs";
import { KEY, WAY } from "./ways.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), argv = process.argv.slice(2);
const option = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i < 0 ? fallback : argv.splice(i, 2)[1]; };
const port = Number(option("port", 5321)), roomPort = Number(option("room", 2587)), out = resolve(root, option("out", "captures/wire"));
const headed = argv.includes("--headed"), wanted = argv.filter((a) => !a.startsWith("--"));
const base = `http://127.0.0.1:${port}/`, room = `ws://127.0.0.1:${roomPort}`;
await mkdir(out, { recursive: true });

// ---- Servers -------------------------------------------------------------------------------------------------------
const answers = async (url) => { try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; } };
const cacheDir = resolve(root, `node_modules/.vite-play-${process.pid}`);
let vite = null, rooms = null;
if (await answers(base)) {
  // Somebody else's server may show another build, and then every check says something about that one.
  const source = await fetch(`${base}@vite/client`).then((r) => /javascript/.test(r.headers.get("content-type") ?? "")).catch(() => false);
  if (!source) { console.error(`Port ${port} belongs to something that does not serve this source code. Choose another one with --port.`); process.exit(2); }
  console.log(`Uses the server that already runs on port ${port}. If it watches no files, it may show older code.`);
} else {
  const { createServer } = await import("vite");
  vite = await createServer({ root, logLevel: "error", cacheDir, server: { host: "127.0.0.1", port, strictPort: true, hmr: false, watch: null } });
  await vite.listen();
}
async function needRooms() {
  if (rooms) return;
  if (await answers(`http://127.0.0.1:${roomPort}/`)) { console.log(`Uses the room server that already runs on port ${roomPort}. It may be an older one.`); return; }
  const env = { ...process.env }; delete env.NODE_USE_SYSTEM_CA;
  rooms = spawn(process.execPath, ["server/dev.mjs", String(roomPort)], { cwd: root, env, stdio: "ignore" });
  for (let i = 0; i < 60 && !await answers(`http://127.0.0.1:${roomPort}/`); i++) await pause(250);
}

/** A stretch of network to the room server that can be cut and mended. */
async function openLine() {
  const pairs = new Set(), line = { down: false, url: "", cut() { line.down = true; for (const s of pairs) s.destroy(); }, mend() { line.down = false; }, close() { line.cut(); server.close(); } };
  const server = listen((a) => {
    if (line.down) { a.destroy(); return; }
    const b = connect(roomPort, "127.0.0.1");
    for (const [from, to] of [[a, b], [b, a]]) { pairs.add(from); from.on("error", () => undefined); from.on("close", () => { pairs.delete(from); to.destroy(); }); from.pipe(to); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  line.url = `ws://127.0.0.1:${server.address().port}`;
  server.unref();
  return line;
}

// ---- Hands and eyes ------------------------------------------------------------------------------------------------
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const browser = await chromium.launch({ channel: "chrome", headless: !headed, args: [QUIET, "--hide-scrollbars", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"] });
const results = [], trouble = [];
function check(what, ok, more = "") { results.push(!!ok); console.log(`${ok ? "ok  " : "FAIL"} ${what}${more === "" ? "" : `  (${more})`}`); }
/** A page with one player in it. `game` is the frame the game runs in: the page itself, or the mock host's frame. */
class Player {
  constructor(page, name) {
    this.page = page; this.name = name; this.host = false;
    // Vite covers the page when any file of the project is broken for a moment, also one this look does not need.
    void page.addInitScript(() => { const s = document.createElement("style"); s.textContent = "vite-error-overlay{display:none}"; document.documentElement?.append(s); });
    page.on("pageerror", (e) => trouble.push(`${name}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) trouble.push(`${name}: ${m.text().slice(0, 240)}`); });
  }
  static async open(context, name, path = "") { const p = new Player(await context.newPage(), name); p.touch = await p.page.evaluate(() => navigator.maxTouchPoints > 0); await p.page.goto(base + path); return p; }
  get game() { return this.host ? this.page.frames().find((f) => f.parentFrame()) ?? this.page.mainFrame() : this.page.mainFrame(); }
  ask(fn, arg) { return this.game.evaluate(fn, arg); }
  async until(fn, arg, ms = 45_000) {
    let last = "";
    for (const end = Date.now() + ms; ;) {
      try { const v = await this.game.evaluate(fn, arg); if (v) return v; last = String(v); } catch (error) { last = String(error.message).split("\n")[0]; /* mostly the frame is loading */ }
      if (Date.now() > end) throw new Error(`${this.name} waited in vain for ${String(fn).slice(0, 120)}${arg == null ? "" : ` with ${JSON.stringify(arg).slice(0, 60)}`}, last: ${last.slice(0, 160)}`);
      await pause(80);
    }
  }
  /** Presses a button of the mock host. While somebody plays, the game holds the pointer, so a real click would go to the game. */
  host1(selector) { return this.page.evaluate((q) => document.querySelector(q).click(), selector); }
  title() { return this.until(() => window.__game?.marks.ready && window.__game.stage === "title" && window.__game.ui.current === "title"); }
  async playing() { await this.until(() => window.__game?.stage === "play"); await pause(500); }
  see(selector, hasText) { return this.game.locator(`.oc-ui ${selector}`, hasText ? { hasText } : {}).first(); }
  /** Presses the middle of a thing, and only if the thing itself is on top there. Something that sways never stands still enough for click(). */
  async press(selector, hasText) {
    const el = this.see(selector, hasText);
    await el.waitFor({ timeout: 8000 }); await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
    // A page may draw itself again just now. What was found then no longer hangs in it, and the next look finds its successor.
    let at = null;
    for (let i = 0; i < 10 && !at; i++) {
      const seen = await el.evaluate((e) => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y); return { here: e.isConnected, free: !!top && (e.contains(top) || top.contains(e) && !top.matches(".oc-screen")), top: `${top?.tagName}.${top?.className}` }; });
      if (!seen.here) { await pause(40); continue; }
      if (!seen.free) throw new Error(`${selector} is covered by ${seen.top}`);
      at = await el.boundingBox();
    }
    if (!at) throw new Error(`${selector} is drawn again and again`);
    const x = at.x + at.width / 2, y = at.y + at.height / 2;
    await (this.touch ? this.page.touchscreen.tap(x, y) : this.page.mouse.click(x, y));
    await pause(160);
  }
  async key(code, ms = 60) { await this.page.keyboard.down(code); await pause(ms); await this.page.keyboard.up(code); await pause(120); }
  async shot(name) { await pause(250); await this.page.screenshot({ path: resolve(out, `${name}.png`) }); }
  spot() { return this.ask(() => { const { x, y, z } = window.__game.session.sim.player; return { x, y, z }; }); }
  /** Turns the head. A mouse does the same; a page without a window cannot catch the pointer. */
  turn(yaw, pitch) { return this.ask(([y, p]) => { window.__game.hub.yaw = y; window.__game.hub.pitch = p; }, [yaw, pitch]); }
  edits() { return this.ask(() => { const u = window.__game.land.world.exportEditsText(); return u; }); }
  block(x, y, z) { return this.ask(([a, b, c]) => window.__game.land.world.get(a, b, c), [x, y, z]); }
  worlds() { return this.ask(() => window.__game.platform.saves.worlds().map((w) => w.name)); }
}
const desk = (o = {}) => browser.newContext({ viewport: { width: 1280, height: 720 }, ...o });
const hand = (width, height) => browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, locale: "fr-FR", deviceScaleFactor: 2, userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36" });

/** A page inside the pretend PlayDrop. Its fields are set by their id. */
async function hosted(context, name, fields) { const p = await Player.open(context, name, `tools/mock-host.html?${new URLSearchParams(fields)}`); p.host = true; return p; }
/** The graphics guide takes the place of the survival goal until the player asks for that goal. */
const firstTask = (p) => p.ask(() => {
  const card = document.querySelector(".oc-discover");
  return card?.checkVisibility({ visibilityProperty: true }) && card.querySelector(".count")?.textContent === "0/3" && !!card.querySelector(".action")?.textContent;
});
/** A pretend controller, plugged in before the page loads. `push` presses a button, `lean` holds a stick. */
async function padded(context, name, path = "") {
  const p = new Player(await context.newPage(), name);
  await p.page.addInitScript(() => {
    const pad = window.__pad = { id: "Test pad (STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), vibrationActuator: { playEffect: (type, o) => { (window.__buzz ??= []).push(["pad", o.duration]); return Promise.resolve("complete"); } } };
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad, null, null, null] });
  });
  await p.page.goto(base + path);
  // A browser reads a controller once a picture. A press lasts at least two of them, as a thumb's does on a machine that keeps up.
  p.push = async (i, ms = 70) => { for (const on of [true, false]) { await p.ask(([n, v]) => { const b = window.__pad.buttons[n]; b.pressed = b.touched = v; b.value = v ? 1 : 0; window.__pad.timestamp = performance.now(); }, [i, on]); await pause(on ? ms : 70); await p.ask(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); } };
  p.lean = async (axis, value, ms) => { for (const v of [value, 0]) { await p.ask(([n, to]) => { window.__pad.axes[n] = to; window.__pad.timestamp = performance.now(); }, [axis, v]); await pause(v ? ms : 60); } };
  return p;
}
/** Real fingers. `slide` moves one over the glass and `hold` keeps it still. */
async function fingers(p) {
  const cdp = await p.page.context().newCDPSession(p.page), touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  p.slide = async ([x, y], [dx, dy], ms = 160, rest = 0) => { await touch("touchStart", [[x, y]]); for (let i = 1; i <= 8; i++) { await touch("touchMove", [[x + (dx * i) / 8, y + (dy * i) / 8]]); await pause(ms / 8); } await pause(rest); await touch("touchEnd", []); await pause(80); };
  p.hold = async ([x, y], ms) => { await touch("touchStart", [[x, y]]); await pause(ms); await touch("touchEnd", []); await pause(80); };
  return p;
}
/** A flat floor under the maker and free air above it, so that every run finds the same place. `wall` stands two blocks ahead. */
const stage = (p, wall = []) => p.ask(async (keys) => {
  const { BLOCK } = await import("/src/content/blocks.ts"), g = window.__game, m = g.session.sim.player, w = g.land.world, x = Math.floor(m.x), z = Math.floor(m.z), y = Math.floor(m.y);
  for (let dx = -4; dx <= 4; dx++) for (let dz = -6; dz <= 3; dz++) { w.setBlock(x + dx, y - 1, z + dz, BLOCK.dirt); for (let up = 0; up < 5; up++) w.setBlock(x + dx, y + up, z + dz, 0); }
  keys.forEach((k, i) => { w.setBlock(x + i - (keys.length >> 1), y, z - 2, BLOCK[k]); });
  m.x = m.px = x + 0.5; m.z = m.pz = z + 0.5; m.y = m.py = y; m.vx = m.vy = m.vz = 0; g.hub.yaw = 0; g.hub.pitch = 0;
  return { x, y, z };
}, wall);
/** Looks at the middle of a block, or of the side that faces the maker of `stage`. */
const lookAt = (p, x, y, z, side = false) => p.ask(([bx, by, bz, near]) => { const g = window.__game, m = g.session.sim.player, dx = bx + 0.5 - m.x, dy = by + 0.5 - (m.y + 1.58), dz = bz + (near ? 0.98 : 0.5) - m.z; g.hub.yaw = Math.atan2(-dx, -dz); g.hub.pitch = Math.atan2(dy, Math.hypot(dx, dz)); }, [x, y, z, side]);
/** Belt and pack as they should be for one check, by loop. Only for a world played alone. */
const fill = (p, slots) => p.ask((o) => { const m = window.__game.session.sim.player; m.slots.fill(null); for (const [i, item, count] of o) m.slots[i] = { item, count }; }, slots);
/** Opens a Creative or a Survival world alone, or a Creative one with a gate of its own. */
async function enter(p, mode) {
  await p.title();
  if (mode === "room") { await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-kind.is-workshop"); await p.press(".oc-newworld > .oc-btn"); }
  else await p.press(mode === "journey" ? WAY.first : WAY.second);
  await p.playing(); await pause(400);
  // A new room shows its code first. Nobody builds behind that page.
  if (await p.ask(() => window.__game.ui.current)) { await p.ask(() => window.__game.ui.close()); await pause(500); }
}
const inHand = (p) => p.ask(() => { const s = window.__game.session.sim.player; return s.slots[s.slot]?.item ?? null; });
/** One thing that has to come true. It may fail without taking the rest of its part along. */
async function story(what, play) {
  try { const said = await play(); check(what, said === true, said === true ? "" : said); } catch (error) {
    check(what, false, String(error.message).split("\n")[0]);
    const pages = browser.contexts().flatMap((c) => c.pages());
    for (const [i, p] of pages.entries()) await p.screenshot({ path: resolve(out, `trouble-${results.length}-${i}.png`) }).catch(() => undefined);
  }
}

// ---- What gets played ----------------------------------------------------------------------------------------------
const parts = {
  async guest() {
    const context = await desk(), p = await Player.open(context, "guest", "?seed=7");       // a camp with soft ground: bare hands do not break its stone paths
    await p.title(); await p.shot("guest-1-title");
    await p.press(".oc-way", "Survival"); await p.playing();
    const from = await p.spot();
    await p.key("KeyW", 900);
    const to = await p.spot();
    check("a guest starts a Survival world and walks", Math.hypot(to.x - from.x, to.z - from.z) > 1.5, `${Math.hypot(to.x - from.x, to.z - from.z).toFixed(1)} blocks`);
    // Bare hands do not break the stone paths of the camp, so look for the nearest soft ground within reach.
    const soft = await p.ask(async () => {
      const { blockDef } = await import("/src/content/blocks.ts"), g = window.__game, m = g.session.sim.player, w = g.session.sim.world, y = Math.floor(m.y) - 1; let best = null;
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        const x = Math.floor(m.x) + dx, z = Math.floor(m.z) + dz, d = blockDef(w.get(x, y, z)), far = Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z);
        if (d.solid && d.shape === "cube" && d.tier === 0 && d.toughness < 1 && w.get(x, y + 1, z) === 0 && far < (best?.far ?? 3)) best = { far, yaw: Math.atan2(-(x + 0.5 - m.x), -(z + 0.5 - m.z)), pitch: -Math.atan2(1.6, far) };
      }
      return best;
    });
    if (soft) await p.turn(soft.yaw, soft.pitch); await p.key(KEY.dig, 5000);
    const holes = () => p.ask(async () => { const { decodeEdits } = await import("/src/world/index.ts"); return decodeEdits(window.__game.land.world.exportEdits()).cells.filter((c) => c.state === 0).length; }), hollow = await holes();
    check("digging changes the land", hollow > 0, `${hollow} blocks`);
    await p.shot("guest-2-survival");
    await p.key("KeyP"); await p.shot("guest-3-pause");
    check("the pause page says where the save is", /device|browser/i.test(await p.ask(() => document.querySelector(".oc-ui").innerText)));
    await p.ask(() => window.__game.ui.resume?.()); await p.key("Escape");
    const spot = await p.spot();
    await pause(3500);
    await p.page.reload(); await p.title(); await p.shot("guest-4-back");
    check("after a reload the world is the first way in", /First World/.test(await p.see(WAY.first).innerText()));
    await p.press(WAY.first, "First World"); await p.playing();
    const back = await p.spot();
    check("the maker stands where it stood", Math.hypot(back.x - spot.x, back.y - spot.y, back.z - spot.z) < 1.5, JSON.stringify(back));
    check("the dug blocks are still gone", (await holes()) >= hollow && hollow > 0, `${hollow} blocks`);
    await p.key("KeyP"); await p.page.keyboard.press("Escape");
    // The very first deed after opening a world is a thing moved in the pack, and the page goes at once.
    await p.ask(() => { window.__game.session.sim.player.slots[0] = { item: "clay", count: 7 }; window.__game.platform.saves.touch(); });
    await p.page.reload(); await p.title(); await p.press(WAY.first, "First World"); await p.playing();
    const last = await p.ask(() => { const g = window.__game, { slots } = g.session.sim.player; g.ui.ctx.host.command({ type: "moveStack", from: 0, to: 20, count: 7 }); return slots[0]?.count === 7 && !slots[20]; });
    await p.until(() => window.__game.session.sim.player.slots[20], null, 4000);
    await p.page.reload(); await p.title(); await p.press(WAY.first, "First World"); await p.playing();
    check("a stack moved first thing after opening a world stays there, although the page goes at once", last && await p.ask(() => window.__game.session.sim.player.slots[20]?.count === 7));
    await context.close();
  },

  async account() {
    const context = await desk({ viewport: { width: 1580, height: 720 } }), p = await Player.open(context, "account", "tools/mock-host.html");
    p.host = true;
    await p.title();
    check("the host hears ready once", await p.page.evaluate(() => window.mockPlaydrop.calls.filter((c) => /ready/i.test(c.name)).length) === 1);
    await p.press(".oc-way", "Creative"); await p.playing();
    const at = await p.spot(), [x, y, z] = [Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)];
    await p.turn(0, -0.75); await p.key("Digit1"); await p.key(KEY.place, 90);
    const built = await p.until(() => window.__game.session.sim.world.exportEdits?.().length || window.__game.land.world.exportEdits().length);
    await p.shot("account-1-guest");
    await pause(2500);
    const before = await p.edits(), none = await p.ask(async () => { const w = await import("/src/world/index.ts"); return w.toBase64(w.encodeEdits(new w.EditStore(), window.__game.land.seed ?? window.__game.land.world.seed, w.GENERATOR_VERSION)); });
    await p.host1("[data-player='1']"); await pause(2500);
    check("the game knows the player", await p.ask(() => window.__game.platform.host.who.userId) === 1);
    check("signing in keeps the world running", await p.ask(() => window.__game.stage) === "play");
    const cloud = await p.page.evaluate(() => JSON.stringify(window.mockPlaydrop.calls.slice(-4).map((c) => c.name)));
    const keptAt = () => p.ask(() => window.__game.platform.saves.status.savedAt);
    await p.until(() => window.__game.platform.saves.status.savedAt !== null, null, 30_000);
    await p.key("KeyP"); await p.shot("account-2-signed-in"); await p.key("KeyP");
    check("the account holds the guest's world", (await p.page.locator("#cloud").innerText()).match(/user1:.*worlds (?!none)/), cloud);
    // A second device knows nothing: its own storage is empty and only the account is the same.
    await p.page.evaluate(() => { document.getElementById("forget").click(); document.getElementById("player").value = "1"; });
    await p.host1("#start"); await pause(700);
    await p.page.evaluate(() => document.getElementById("forget").click());
    await p.title();
    await p.until(() => window.__game.platform.saves.worlds().length > 0, null, 15_000);
    await p.shot("account-3-second-device");
    await p.press(WAY.first); await p.playing();
    check("the second device opens the same land", (await p.edits()).length >= before.length && (await p.edits()) !== none, `${built} bytes of edits, built near ${x},${y},${z}`);
    await p.host1("#pause"); await pause(300);
    const t0 = await p.ask(() => window.__game.session.sim.tick); await pause(700);
    check("a pause of the host stops a solo world", await p.ask(() => window.__game.session.sim.tick) === t0);
    await p.host1("#resume"); await pause(700);
    check("and it goes on afterwards", await p.ask(() => window.__game.session.sim.tick) > t0);
    await p.page.evaluate(() => document.getElementById("offline").click());
    await p.key(KEY.place, 90); await p.ask(() => window.__game.platform.saves.touch()); await p.ask(() => { void window.__game.platform.saves.flush(); });
    await p.until(() => window.__game.platform.saves.status.state === "offline", null, 30_000);
    await p.ask(() => window.__game.ui.go("pause")); await p.shot("account-4-offline");
    check("without a network the page says so", /offline/i.test(await p.see(".oc-badge").innerText()), await p.see(".oc-patch .oc-badge").innerText());
    const last = await keptAt();
    await p.page.evaluate(() => document.getElementById("offline").click());
    await p.until((at) => window.__game.platform.saves.status.savedAt > at, last, 45_000); check("and it is saved once the network is back", true);
    // Another player at the same device: the first one's world goes away with its owner.
    await p.host1("[data-player='2']"); await p.title(); await p.shot("account-5-other-player");
    check("another player starts with their own worlds", !(await p.worlds()).length && await p.ask(() => !window.__game.session));
    await context.close();
  },

  async host() {
    const set = (p, values) => p.page.evaluate((v) => { for (const [id, value] of Object.entries(v)) document.getElementById(id).value = value; document.getElementById("start").click(); }, values);
    const context = await desk({ viewport: { width: 1200, height: 720 }, hasTouch: true }), p = await Player.open(context, "host", "tools/mock-host.html"); p.host = true;
    await p.title();
    // A host that is silent: the title is there at once, and after the cut-off everything goes on without it.
    await set(p, { mode: "never" }); await pause(600); const began = Date.now();
    await p.until(() => window.__game?.ui.current === "title"); const shown = Date.now() - began;
    await p.title(); check("a silent host costs no more than its ten seconds", Date.now() - began < 14_000 && shown < 6000, `title after ${(shown / 1000).toFixed(1)} s, settled after ${((Date.now() - began) / 1000).toFixed(1)} s`);
    await p.press(".oc-way", "Survival"); await p.playing(); check("and a guest plays all the same", true);

    await set(p, { mode: "good", size: "844x390", corners: "64,96,150,56", language: "fr" }); await pause(600);
    await p.title();
    const covered = () => p.ask(() => { const boxes = [[0, 0, 64, 96], [innerWidth - 150, 0, innerWidth, 56]]; return [...document.querySelectorAll(".oc-ui button, .oc-ui .oc-goal, .oc-ui .oc-bar, .oc-ui .oc-vitals, .oc-ui .oc-badge")].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).filter((e) => { const b = e.getBoundingClientRect(); return b.width && boxes.some(([l, t, r, u]) => b.left < r - 1 && b.right > l + 1 && b.top < u - 1 && b.bottom > t + 1); }).map((e) => e.className || e.innerText.slice(0, 20)); });
    check("the host's language is spoken", await p.ask(() => /amis/.test(document.querySelector(".oc-ui").innerText)));
    check("nothing on the title lies under the host's buttons", !(await covered()).length, (await covered()).join(", ")); await p.shot("host-1-title-corners");
    for (const tab of ["worlds", "friends", "settings"]) { await p.ask((t) => window.__game.ui.go(t), tab); await pause(250); const c = await covered(); check(`nor on the page ${tab}`, !c.length, c.join(", ")); }
    await p.shot("host-2-settings-corners"); await p.ask(() => window.__game.ui.go("title")); await pause(200);
    await p.press(WAY.first); await p.playing(); const heard = await p.ask(() => window.__game.audio.context?.state === "running"); await p.host1("#mute"); await pause(400);
    check("sound runs while the host allows it", heard);
    check("nor while playing", !(await covered()).length, (await covered()).join(", ")); await p.shot("host-3-play-corners");
    check("no sound without the host's leave", await p.ask(() => !window.__game.platform.host.audioAllowed && window.__game.audio.context?.state === "suspended"));

    // A shared world needs an account. The game asks, and goes on by itself once somebody has signed in.
    await needRooms(); await set(p, { mode: "good", size: "", corners: "", language: "en", player: "", rooms: room }); await pause(600); await p.title();
    await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-newworld > .oc-btn");
    await p.page.waitForFunction(() => window.mockPlaydrop.count("prompt") === 1, null, { timeout: 15_000 }); await pause(300); await p.shot("host-4-needs-account");
    check("only PlayDrop offers the account, the game has no card of its own", await p.ask(() => !document.querySelector(".oc-ask") && window.__game.stage === "title"));
    await p.host1("[data-player='1']"); await p.playing();
    check("after signing in the shared world opens by itself", await p.ask(() => window.__game.session.shared));
    // The maker lets go and is away meanwhile, as with a hidden page, so the ticks of this page stand still. The day of the room does not.
    const clock = () => p.ask(() => { const { sim } = window.__game.session; return { hands: sim.tick, day: sim.dayTick }; }), from = Date.now(), t0 = await clock();
    await p.host1("#pause"); await pause(2600); const t1 = await clock(); await p.host1("#resume"); await pause(1200); const t2 = await clock(), went = (Date.now() - from) * 0.06;
    check("a pause of the host does not stop a shared world", t2.day - t0.day > went * 0.7, `${t2.day - t0.day} of about ${Math.round(went)} ticks`);
    check("its maker stands still behind the cover, and goes on after it", t1.hands - t0.hands < 90 && t2.hands > t1.hands + 30, `${t1.hands - t0.hands}, then ${t2.hands - t1.hands}`);
    await context.close();
  },

  async early() {
    await needRooms();
    const solo = (p) => p.ask(() => window.__game.stage === "play" && !!window.__game.session && !window.__game.session.shared);
    for (const mode of [1500, 3000, 5000]) await story(`a world pressed at once opens, with a host that answers after ${mode / 1000} s`, async () => {
      const p = await hosted(await desk(), `host after ${mode}`, { mode, player: 1 });
      await p.until(() => window.__game?.ui.current === "title"); await p.press(".oc-way", "Survival"); await p.playing(); await pause(mode + 1500);
      const ok = await solo(p); await p.page.context().close(); return ok;
    });
    await story("a party that starts while the leader's world loads is asked about, and then brought along", async () => {
      const context = await desk(), p = await hosted(context, "leader", { player: 1, rooms: room, party: "on", news: "messy" }); await p.title(); await p.host1("#p-open"); await p.host1("#p-close");
      await p.press(".oc-way", "Creative"); await p.until(() => window.__game.stage !== "title", null, 5000).catch(() => undefined); await p.host1("#p-accept");
      await p.see(".oc-ask").waitFor({ timeout: 30_000 }); await p.shot("early-1-bring"); await p.press(".oc-ask .is-main");
      await p.until(() => window.__game.friends.play && window.__game.stage === "play", null, 30_000); await pause(600);
      const ok = await p.page.evaluate(() => window.mockParties.of(1).launch.status) === "ready" && (await p.worlds()).length === 1; await context.close(); return ok;
    });
    await story("a party that starts inside a shared world brings the friends into it", async () => {
      const context = await desk(), a = await hosted(context, "leader inside", { player: 1, rooms: room, party: "on", news: "messy" }), b = await hosted(context, "friend outside", { player: 2, rooms: room, party: "on", news: "messy" });
      await a.title(); await b.title(); await a.press(WAY.friends); await a.press(".oc-door.is-open > .oc-btn"); await a.press(".oc-newworld > .oc-btn"); await a.playing();
      const code = await a.ask(() => window.__game.friends.play.code);
      await a.host1("#p-open"); await a.host1("#p-close"); await a.host1("#p-accept");
      await b.until((want) => window.__game.friends.play?.code === want && window.__game.stage === "play", code, 30_000); await a.until(() => window.__game.friends.crew?.members.length === 2 && window.__game.stage === "play", null, 20_000);
      await b.shot("early-2-party-inside"); const ok = await a.ask(() => window.__game.friends.play.code) === code; await context.close(); return ok;
    });
    await story("a friend who stands in a shared world of their own is asked, comes along, and keeps the code of that one", async () => {
      const context = await desk(), a = await hosted(context, "leader at home", { player: 1, rooms: room, party: "on", news: "messy" }), b = await hosted(context, "friend at home", { player: 2, rooms: room, party: "on", news: "messy" }), codes = [];
      for (const p of [a, b]) { await p.title(); await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-newworld > .oc-btn"); await p.playing(); codes.push(await p.ask(() => window.__game.friends.play.code)); }
      await a.host1("#p-open"); await a.host1("#p-close"); await a.host1("#p-accept");
      // This room server keeps no worlds, so the friend's own one ends when they leave. They are asked before that.
      await b.see(".oc-ask", "This world is not being kept.").waitFor({ timeout: 30_000 }); await b.shot("early-5-asked-first"); await b.press(".oc-ask .is-main");
      await b.until((want) => window.__game.friends.play?.code === want && window.__game.stage === "play", codes[0], 30_000); await pause(600); await b.shot("early-4-party-from-home");
      const [mine, his, known] = [await a.ask(() => window.__game.friends.play.code), await b.ask(() => window.__game.friends.crew.members.length), await b.ask(() => window.__game.friends.worlds.map((w) => w.code))]; await context.close();
      return mine === codes[0] && his === 2 && codes.every((c) => known.includes(c)) || JSON.stringify({ codes, mine, his, known });
    });
    await story("an invite counts although the host is late and a world is loading already", async () => {
      const context = await desk(), a = await hosted(context, "host of the invite", { player: 1, rooms: room }); await a.title();
      await a.press(WAY.friends); await a.press(".oc-door.is-open > .oc-btn"); await a.press(".oc-newworld > .oc-btn"); await a.playing();
      const code = await a.ask(() => window.__game.friends.play.code), payload = await a.ask(async (r) => (await import("/src/platform/launch.ts")).writeLaunch({ kind: "room", room: r }), code);
      const b = await hosted(await desk(), "invited", { player: 3, rooms: room, payload, mode: 3000 });
      await b.until(() => window.__game?.ui.current === "title"); await b.press(".oc-way", "Survival");
      await b.see(".oc-ask").waitFor({ timeout: 30_000 }); await b.shot("early-3-late-invite"); await b.press(".oc-ask .is-main");
      await b.until((want) => window.__game.friends.play?.code === want && window.__game.stage === "play", code, 30_000);
      await b.page.context().close(); await context.close(); return true;
    });
    await story("another player who comes while a world loads finds nothing of it", async () => {
      const p = await hosted(await desk(), "switching", { player: 1 }); await p.title();
      await p.press(".oc-way", "Creative"); await p.playing(); await pause(2500); await p.ask(() => window.__game.ui.go("pause")); await p.press(".oc-btn", "Back to title"); await p.title();
      await p.press(WAY.first); await p.host1("[data-player='2']"); await pause(4000);
      const state = await p.ask(() => ({ stage: window.__game.stage, session: !!window.__game.session, worlds: window.__game.platform.saves.worlds().length })), other = await p.page.evaluate(() => Object.keys(window.mockCloud.peek("user2")?.worlds ?? {}).length);
      await p.page.context().close(); return state.stage === "title" && !state.session && !state.worlds && !other || JSON.stringify({ ...state, other });
    });
  },

  async gates() {
    await needRooms();
    await story("a refused gate leads back into the running world", async () => {
      const p = await hosted(await desk(), "refused", { player: 1, rooms: room }); await p.title();
      await p.press(".oc-way", "Survival"); await p.playing(); const id = await p.ask(() => window.__game.platform.saves.worlds()[0].id);
      await p.ask(() => window.__game.ui.go("friends")); await p.see(".oc-code").fill("KKKK 2222"); await p.page.keyboard.press("Enter");
      await p.see(".oc-ask").waitFor({ timeout: 20_000 }); await p.shot("gates-1-refused"); await p.press(".oc-ask .oc-btn", "Back"); await pause(1500);
      const t0 = await p.ask(() => window.__game.session?.sim.tick ?? -1); await p.ask(() => window.__game.ui.current && window.__game.ui.play()); await pause(700);
      const now = await p.ask(() => ({ stage: window.__game.stage, tick: window.__game.session?.sim.tick ?? -1, shared: !!window.__game.session?.shared, world: window.__game.platform.saves.worlds()[0].id }));
      await p.page.context().close(); return now.stage === "play" && !now.shared && t0 > 0 && now.tick > t0 && now.world === id || JSON.stringify({ ...now, t0 });
    });
    await story("an invite to a gate that stays shut leads back into the shared world we came from, and so does Back while it opens", async () => {
      const context = await desk(), p = await hosted(context, "refused from a shared world", { player: 3, rooms: room }); await p.title();
      await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-newworld > .oc-btn"); await p.playing(); const code = await p.ask(() => window.__game.friends.play.code);
      const home = () => p.until((want) => window.__game.friends.play?.code === want && window.__game.stage === "play", code, 30_000), saves = () => p.ask(() => window.__game.platform.saves.worlds().length);
      const invited = async (room) => { await p.ask((room) => window.__game.course.link({ kind: "room", room }), room); await p.see(".oc-ask").waitFor(); await pause(300); await p.press(".oc-ask .is-main"); };
      await invited("KKKK2222"); await p.until(() => window.__game.stage === "title" && !!document.querySelector(".oc-ask"), null, 20_000); await pause(300); await p.shot("gates-6-from-shared");
      const between = await p.ask(() => ({ stage: window.__game.stage, page: window.__game.ui.current, inside: !!window.__game.friends.play }));
      await p.press(".oc-ask .oc-btn", "Back"); await home(); await pause(400); await p.shot("gates-7-home-again");
      // Another one, and this time it takes long to answer.
      await p.ask(() => { const { friends } = window.__game, { door } = friends; friends.door = { ...door, join: async (...a) => { await new Promise((done) => setTimeout(done, a[0].key === "KKKK3333" ? 4000 : 0)); return door.join(...a); } }; });
      await invited("KKKK3333"); await pause(900); await p.shot("gates-8-on-the-way"); const way = await p.ask(() => ({ stage: window.__game.stage, place: window.__game.course.place, inside: !!window.__game.friends.play }));
      await p.press(".oc-screen.is-loading .oc-btn"); await home(); await pause(4500);
      const end = await p.ask(() => ({ stage: window.__game.stage, place: window.__game.course.place, asked: !!document.querySelector(".oc-ask"), crew: window.__game.friends.crew.members.length, ticks: window.__game.session.sim.tick })); await pause(500);
      const on = await p.ask(() => window.__game.session.sim.tick), solo = await saves(); await context.close();
      return !between.inside && between.stage === "title" && !way.inside && way.place === "knocking" && end.stage === "play" && end.place === "shared" && !end.asked && end.crew === 1 && on > end.ticks && solo === 0 || JSON.stringify({ between, way, end, on, solo });
    });
    await story("the wanted gate is still wanted when signing in loads the page again", async () => {
      const p = await hosted(await desk(), "reloading", { rooms: room, reload: "on" }); await p.title();
      await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-kind.is-workshop"); await p.see(".oc-newworld .oc-field").fill("Amber Reach"); await p.press(".oc-newworld > .oc-btn");
      await p.page.waitForFunction(() => window.mockPlaydrop.count("prompt") > 0, null, { timeout: 15_000 }); await pause(400); await p.host1("[data-player='1']"); await pause(700);
      await p.until(() => window.__game?.friends.play && window.__game.stage === "play", null, 30_000);
      const name = await p.ask(() => window.__game.friends.crew.name); await p.page.context().close(); return name === "Amber Reach" || name;
    });
    // Player 2, because player 1 has opened as many shared worlds by now as one maker may own.
    await story("a shared world is only forgotten after a second question, which shows its code", async () => {
      const context = await desk(), p = await hosted(context, "forgetting", { player: 2, rooms: room }); await p.title();
      await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-newworld > .oc-btn"); await p.playing(); const code = await p.ask(() => window.__game.friends.play.code);
      await p.ask(() => window.__game.course?.leave() ?? window.__game.leave()); await p.title(); await p.ask(() => window.__game.ui.go("friends")); await pause(300); const known = () => p.ask(() => window.__game.friends.worlds.length);
      await p.press(".oc-page button.more"); await pause(400); const after = await known(), words = after ? await p.see(".oc-ask").innerText() : ""; await p.shot("gates-5-forget");
      if (after) await p.press(".oc-ask .is-danger"); await pause(300); const end = await known(); await context.close();
      return after === 1 && words.replace("-", "").includes(code) && end === 0 || JSON.stringify({ after, words, end });
    });
    await story("the seed of a friend's link waits until there is room for a world", async () => {
      const context = await desk(), p = await Player.open(context, "eight worlds"); await p.title();
      const payload = await p.ask(async () => { const g = window.__game, { GENERATOR_VERSION } = await import("/src/world/index.ts"); for (let i = 0; i < 8; i++) g.platform.saves.create({ name: `World ${i + 1}`, seed: 100 + i, gen: GENERATOR_VERSION, mode: "workshop" }); await g.platform.saves.flush(); return (await import("/src/platform/launch.ts")).writeLaunch({ kind: "world", seed: 4711, mode: "workshop" }); });
      await p.page.goto(`${base}#oce=${payload}`); await p.page.reload(); await p.until(() => window.__game?.marks.ready && window.__game.ui.current === "worlds", null, 20_000); await pause(500); await p.shot("gates-2-full");
      const said = await p.ask(() => /friend.s seed/i.test(document.querySelector(".oc-page").innerText));
      await p.ask(() => { const s = window.__game.platform.saves; return s.remove(s.worlds().at(-1).id); }); await p.until(() => window.__game.platform.saves.worlds().length === 7); await pause(400);
      // Even after a look at the title.
      await p.ask(() => window.__game.ui.go("title")); await pause(300); await p.ask(() => window.__game.ui.go("worlds")); await pause(300); await p.press(".oc-saveline .oc-btn", "Grow it").catch(() => undefined); await pause(300);
      const offered = await p.ask(() => [...document.querySelectorAll(".oc-newworld .oc-field")].some((f) => f.value === "4711")); await p.shot("gates-3-room-again"); await context.close(); return said && offered || JSON.stringify({ said, offered });
    });
    await story("worlds that are not mine are asked about once", async () => {
      const context = await desk(), p = await hosted(context, "stranger", { player: "" }); await p.title();
      await p.press(".oc-way", "Creative"); await p.playing(); await pause(2500);
      // Two days later somebody else signs in here.
      await p.page.goto(`${base}package.json`); await p.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("oce.saves.guest")) { const copy = JSON.parse(localStorage[k]); copy.at -= 48 * 3600_000; localStorage[k] = JSON.stringify(copy); } });
      await p.page.goto(`${base}tools/mock-host.html?player=2`); await p.title();
      await p.see(".oc-ask").waitFor({ timeout: 10_000 }); await p.shot("gates-4-strays"); await p.press(".oc-ask .oc-btn:not(.is-main)"); await pause(2500);
      await p.host1("#start"); await pause(700); await p.title(); await pause(2500);
      const again = await p.ask(() => !!document.querySelector(".oc-ask")), worlds = (await p.worlds()).length; await context.close(); return !again && !worlds || JSON.stringify({ again, worlds });
    });
  },

  async words() {
    const context = await desk(), p = await Player.open(context, "words"); await p.title();
    await story("a button that is drawn again under a finger still answers", async () => {
      const elsewhere = (name) => p.ask(async (n) => { const g = window.__game, { GENERATOR_VERSION } = await import("/src/world/index.ts"); g.platform.saves.create({ name: n, seed: 9, gen: GENERATOR_VERSION, mode: "workshop" }); g.showHome(); }, name);
      await elsewhere("Under the finger"); await p.ask(() => window.__game.ui.go("worlds")); await pause(400);
      const r = await p.see(".oc-world .face", "Under the finger").boundingBox(); await p.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.page.mouse.down(); await pause(60);
      // Another device saves in this very moment, so the list is drawn anew.
      await elsewhere("From elsewhere"); await pause(120); await p.page.mouse.up();
      await p.until(() => window.__game.stage === "play", null, 15_000); await pause(400); const name = await p.ask(() => { const g = window.__game; return g.platform.saves.worlds().find((w) => w.id === g.home().running)?.name; }); return name === "Under the finger" || String(name);
    });
    if (await p.ask(() => window.__game.stage !== "play")) { await p.ask(() => window.__game.ui.go("worlds")); await p.press(".oc-world .face", "Under the finger"); await p.playing(); }
    await story("the way back to the title stands in the settings once, next to the world's name", async () => {
      await p.ask(() => window.__game.ui.go("settings")); await pause(300); const row = await p.see(".oc-wayout").innerText(); await p.ask(() => window.__game.ui.play()); await pause(200);
      return (row.match(/Back to title/g) ?? []).length === 1 && /Under the finger/.test(row) || row.replace(/\s+/g, " ");
    });
    await story("two questions are answered one after the other", async () => {
      const got = p.ask(() => Promise.all(["first", "second"].map((title) => window.__game.ui.ask({ title, text: "", yes: "Yes", no: "No" })))); await pause(400);
      const one = await p.see(".oc-ask").innerText(); await p.press(".oc-ask .is-main"); await pause(300); const two = await p.see(".oc-ask").innerText(); await p.press(".oc-ask .oc-btn:not(.is-main)");
      const said = await Promise.race([got, pause(3000)]); return /first/i.test(one) && /second/i.test(two) && said?.[0] === true && said?.[1] === false || JSON.stringify({ one, two, said });
    });
    await story("the guide, a notice and the ending speak French while playing", async () => {
      const french = await desk({ locale: "fr-FR" }), q = await Player.open(french, "French"); await q.title(); await q.press(WAY.first); await q.playing();
      const read = () => q.ask(() => document.querySelector(".oc-goal").innerText.replace(/\s+/g, " ")), start = await read();
      // Nobody plays two acts here, so the simulation is told that every goal is met and that the ring burns.
      await q.ask(() => { window.__game.session.sim.goal = 999; }); await q.until(() => /Gardien/.test(document.querySelector(".oc-goal").innerText), null, 6000).catch(() => undefined); const end = await read(); await q.shot("words-1-ending");
      await q.ask(() => { const { sim } = window.__game.session; sim.notice = { id: "ring_burns", tick: sim.tick }; });
      // The game speaks in a line of its own, above the belt.
      await q.see(".oc-said.is-on").waitFor({ timeout: 6000 }).catch(() => undefined); const notice = await q.see(".oc-said").innerText(); await q.shot("words-2-notice"); await french.close();
      return /Trouvez du bois/i.test(start) && /Gardien de l.Anneau/i.test(end) && /cinq lampes br.lent/i.test(end) && /anneau est entier/i.test(notice) || JSON.stringify({ start, end, notice });
    });
    await context.close();
  },

  async together() {
    await needRooms();
    const link = (as) => `?room=${encodeURIComponent(room)}&as=${as}`, ca = await desk(), cb = await desk();
    const run = Date.now().toString(36), [a, b] = await Promise.all([Player.open(ca, "Oriane", link(`Oriane@a${run}`)), Player.open(cb, "Teo", link(`Teo@b${run}`))]);
    await Promise.all([a.title(), b.title()]);
    await a.press(".oc-minilooks button", "Pixel"); await b.press(".oc-minilooks button", "Toon");
    await Promise.all([[a, "pixel"], [b, "toon"]].map(([p, id]) => p.until((want) => window.__game.looks.now === want, id)));
    await a.press(WAY.friends); await a.shot("together-1-doors");
    await a.press(".oc-door.is-open > .oc-btn"); await a.press(".oc-kind.is-workshop"); await a.see(".oc-newworld .oc-field").fill("Copper Brook");
    // A fixed land: in one of nine random ones the gaze below meets nothing in reach, and then nobody builds anything.
    await a.game.locator(".oc-ui .oc-newworld .oc-field").nth(1).fill("7"); await a.shot("together-2-new");
    await a.page.keyboard.press("Enter"); await a.playing();
    const code = (await a.see(".oc-bigcode").innerText()).trim();
    check("a shared world opens and shows its code", /^\S{4}.\S{4}$/.test(code), code);
    await b.press(WAY.friends); await b.see(".oc-code").fill(code); await b.shot("together-3-code"); await b.page.keyboard.press("Enter"); await b.playing();
    await a.until(() => window.__game.friends.crew?.members.length === 2);
    await a.shot("together-4-crew");
    check("both are in the crew list", /Teo/.test(await a.see(".oc-crew").innerText()));
    // Side by side, both looking the same way at a free place, each with a block of their own.
    await a.key("Escape"); await a.ask(() => window.__game.ui.play());
    const wall = async (p, dx) => { for (let i = 0; i < 3; i++) { await p.turn(dx * (0.25 + i * 0.3), -0.62); await pause(150); await p.key(KEY.place, 80); await pause(260); } };
    await a.key("Digit1"); await b.key("Digit3");
    await Promise.all([wall(a, 1), wall(b, -1)]); await pause(900);
    const bricks = await laid(a, "stone_bricks"), tiles = await laid(b, "oak_planks");
    check("each of the two builds", bricks > 0 && tiles > 0, `${bricks} and ${tiles} blocks`); check("both see the same land", await sameLand(a, b));
    // They look at each other. Friends are actors like all others, so every look draws them.
    const face = async (p, q) => { const m = await p.spot(), o = await q.spot(); await p.turn(Math.atan2(-(o.x - m.x), -(o.z - m.z)), Math.atan2(o.y - m.y, Math.max(0.1, Math.hypot(o.x - m.x, o.z - m.z))) - 0.1); };
    await a.key("KeyS", 900); await face(a, b); await face(b, a);
    await b.key("KeyJ"); await b.shot("together-5-signals"); await b.key("Digit2"); await a.until(() => document.querySelector(".oc-tagged .says")); await a.shot("together-6-a-pixel");
    await a.key("KeyJ"); await a.press(".points .oc-say"); await b.until(() => document.querySelector(".oc-tagged.is-ping")); await b.shot("together-7-b-toon");
    check("a word and a point reach the other", true);
    await b.key("KeyM"); await b.shot("together-8-map"); check("the point stands on the map", await b.ask(() => window.__game.friends.marks().length >= 2)); await b.key("KeyM");
    await a.ask(() => { const f = window.__game.friends; f.play.resting = { n: 1, of: 2 }; f.needs.changed(); }); check("the banner says for whom the night waits", /1 of 2/.test(await a.see(".oc-banner").innerText())); await a.shot("together-8b-resting"); await a.ask(() => { const f = window.__game.friends; f.play.resting = null; f.needs.changed(); });
    const t0 = await a.ask(() => window.__game.session.sim.tick); await a.key("KeyP"); await pause(900);
    check("a shared world never stands still behind a page", await a.ask(() => window.__game.session.sim.tick) > t0 + 20);
    // The line breaks and comes back by itself; the place was kept.
    await b.page.reload(); await b.playing(); check("a reload leads straight back into the shared world", await b.ask(() => window.__game.session.shared));
    await a.ask(() => window.__game.ui.go("friends")); await a.press(".oc-toggle, .oc-door.is-keeper button"); await b.until(() => window.__game.friends.crew?.locked); check("the keeper closes the gate", true);
    await a.press(".oc-crew .oc-btn"); await a.see(".oc-ask .is-danger").waitFor(); await a.shot("together-9-ask"); await a.press(".oc-ask .is-danger");
    await b.title(); await b.see(".oc-ask").waitFor(); await b.shot("together-10-sent-away"); check("a maker sent away is told so on the title", (await b.see(".oc-ask").innerText()).length > 20);
    await a.press(".oc-btn.is-danger", "Delete"); await a.press(".oc-ask .is-danger"); await a.title(); check("the owner deletes the world after a second question", true);
    await ca.close(); await cb.close();
  },

  async links() {
    await needRooms();
    const run = Date.now().toString(36), link = (as) => `?room=${encodeURIComponent(room)}&as=${as}${run}`, contexts = [await desk(), await desk(), await desk()];
    // A fixed land: from three in a hundred random starts this gaze meets nothing in reach, and then there is no brick to bring along.
    const a = await Player.open(contexts[0], "leader", `${link("Oriane@l")}&seed=7`); await a.title();
    await a.press(".oc-way", "Creative"); await a.playing(); await a.key("Digit1"); await a.turn(0, -0.7); await a.key(KEY.place, 90);
    const placed = () => a.ask(async () => { const { decodeEdits } = await import("/src/world/index.ts"), { blockDef } = await import("/src/content/blocks.ts"); return decodeEdits(window.__game.land.world.exportEdits()).cells.filter((c) => blockDef(c.state).key === "stone_bricks").map((c) => [c.cx, c.cz, c.index].join()).sort().join(" "); });
    const mine = await placed();
    // What PlayDrop tells the leader when a party starts the game. The party window itself needs the real host.
    await a.ask(() => window.__game.onParty({ partyId: "p", leaderUserId: null, launch: { status: "ready", revision: 1 } }));
    await a.see(".oc-ask").waitFor(); await a.shot("links-1-bring"); await a.press(".oc-ask .is-main"); await a.until(() => window.__game.friends.play && window.__game.stage === "play");
    check("the leader brings the running world along", mine !== "" && (await placed()) === mine, `placed at ${mine}`);
    check("the solo world stays as it was", (await a.worlds()).length === 1);
    const code = await a.ask(() => window.__game.friends.play.code), b = await Player.open(contexts[1], "follower", link("Teo@f")); await b.title();
    await b.until(() => window.__game.friends.door);
    await b.ask((key) => { const door = window.__game.friends.door; window.__game.friends.door = { ...door, join: (o) => door.join({ ...o, key }) }; window.__game.onParty({ partyId: "p", leaderUserId: 1, launch: { status: "ready", revision: 1 } }); }, code);
    await b.playing(); check("somebody who follows the party stands in the same world", await b.ask(() => window.__game.friends.play.code) === code && await sameLand(a, b));
    const invite = await a.ask(async (room) => (await import("/src/platform/launch.ts")).writeLaunch({ kind: "room", room }), code), c = await Player.open(contexts[2], "guest by link", `${link("Mina@g")}#oce=${invite}`);
    await c.playing(); check("an invite link leads straight in", await c.ask(() => window.__game.friends.play.code) === code); await c.shot("links-2-invited");
    await c.ask(() => window.__game.friends.play.link.connection.close(4010)); await c.until(() => window.__game.friends.banner?.busy, null, 5000).catch(() => undefined); await c.shot("links-3-line-dropped");
    await c.until(() => window.__game.friends.play?.status === "playing", null, 30_000); check("a dropped line comes back by itself, with the same land", await sameLand(a, c));
    await Promise.all([a, b].map((x) => x.ask(() => { window.__game.friends.play.link.connection.close(4010); }))); await pause(300);
    await Promise.all([a, b].map((x) => x.until(() => window.__game.friends.play?.status === "playing", null, 30_000))); check("also when two lines drop at once", await sameLand(a, b));
    await c.ask(() => window.__game.ui.go("pause")); await c.press(".oc-btn", "Back to title"); await c.title(); await c.shot("links-4-known"); check("the title knows the way back", await c.ask(() => window.__game.friends.worlds.length) === 1);
    const seed = await a.ask(async () => (await import("/src/platform/launch.ts")).writeLaunch({ kind: "world", seed: 4711, mode: "workshop" }));
    await c.page.goto(`${base}#oce=${seed}`); await c.page.reload(); await c.see(".oc-newworld").waitFor({ timeout: 20_000 }); await c.shot("links-5-seed");
    check("a world link offers its seed and does not start by itself", await c.ask(() => [...document.querySelectorAll(".oc-newworld .oc-field")].some((f) => f.value === "4711")));
    for (const x of contexts) await x.close();
  },

  async again() {
    await needRooms();
    const line = await openLine(), run = Date.now().toString(36), context = await desk(), p = await Player.open(context, "again", `?room=${encodeURIComponent(line.url)}&as=Ida@i${run}`);
    /** The middle of a thing on the page, for presses that are quicker than press(). */
    const middle = async (selector, text) => { const r = await p.see(selector, text).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const inside = () => p.until((code) => { const g = window.__game, f = g?.friends?.play; return g?.stage === "play" && f?.status === "playing" && (!code || f.code === code) && f.code; }, code, 60_000);
    let code = "";
    await p.title(); await p.press(WAY.friends); await p.press(".oc-door.is-open > .oc-btn"); await p.press(".oc-kind.is-workshop"); await p.press(".oc-newworld > .oc-btn"); await p.playing();
    code = await inside();
    // The size at which the first way of the title comes to lie under the button that leaves.
    await p.page.setViewportSize({ width: 1000, height: 600 });
    await story("a quick press somewhere else on the title counts, a second Enter does not", async () => {
      await p.ask(() => window.__game.ui.go("pause")); await p.press(".oc-btn", "Back to title"); await p.title(); await pause(700);
      const way = await middle(WAY.friends); await p.press(WAY.friends); const back = await middle(".oc-close");
      await p.page.mouse.click(...back); await pause(60); await p.page.mouse.click(...way); await pause(400);
      if (await p.ask(() => window.__game.ui.current) !== "friends") return "the quick press was lost";
      await p.ask(() => { document.querySelector(".oc-close").focus(); }); await p.page.keyboard.press("Enter"); await pause(60); await p.page.keyboard.press("Enter"); await pause(900);
      const now = await p.ask(() => [window.__game.stage, window.__game.ui.current, window.__game.platform.saves.worlds().length].join()); if (now !== "title,title,0") return `after two Enters: ${now}`;
      await p.press(WAY.friends); await p.press(".oc-known .oc-btn, .oc-known button"); return await inside() === code;
    });
    for (const [how, still] of [["", 0], [", also when the page stands still in between and hears it late", 800]]) {
      await story(`a double press on leaving does not make a new world on the title${how}`, async () => {
        await p.ask(() => window.__game.ui.go("friends")); await pause(500);
        const [x, y] = await middle(".oc-btn", "Leave this world");
        await p.ask((ms) => { const { ui } = window.__game, go = ui.go; ui.go = function (to) { go.call(ui, to); if (to !== "title") return; delete ui.go; for (const end = performance.now() + ms; performance.now() < end;); }; }, still);
        const first = p.page.mouse.click(x, y); await pause(90); await Promise.all([first, p.page.mouse.click(x, y)]); await p.title(); await pause(1500);
        const now = await p.ask(([a, b]) => ({ stage: window.__game.stage, worlds: window.__game.platform.saves.worlds().length, under: !!document.elementFromPoint(a, b)?.closest(".oc-way") }), [x, y]);
        return now.stage === "title" && now.worlds === 0 && now.under || JSON.stringify(now);
      });
      await p.press(WAY.friends); await p.press(".oc-known .oc-btn, .oc-known button"); check("the title still opens what is pressed later", await inside() === code);
    }
    await p.page.setViewportSize({ width: 1280, height: 720 });
    await story("a page loaded again while the line is down finds its way back when it is mended", async () => {
      line.cut(); await p.until(() => window.__game.friends.play?.status === "reconnecting"); await pause(600);
      await p.page.reload(); await p.until(() => window.__game?.course?.place === "knocking"); await p.shot("again-1-knocking");
      await pause(5000); if (await p.ask(() => window.__game.course.place) !== "knocking") return "gave up after five seconds";
      line.mend(); return await inside() === code;
    });
    await story("and so does one that is loaded again twice", async () => {
      line.cut(); await p.until(() => window.__game.friends.play?.status === "reconnecting");
      for (let i = 0; i < 2; i++) { await p.page.reload(); await p.until(() => window.__game?.course?.place === "knocking"); await pause(500); }
      line.mend(); return await inside() === code;
    });
    await story("a line that stays down can be given up by hand", async () => {
      line.cut(); await p.until(() => window.__game.friends.play?.status === "reconnecting"); await p.page.reload(); await p.until(() => window.__game?.course?.place === "knocking");
      await p.press(".oc-btn", "Back"); await p.title(); return true;
    });
    await context.close(); line.close();
  },
  async pad() {
    await needRooms();
    const run = Date.now().toString(36), context = await desk(), p = new Player(await context.newPage(), "pad");
    await p.page.addInitScript(() => {
      const pad = window.__pad = { id: "Test pad (STANDARD GAMEPAD)", index: 0, connected: true, mapping: "standard", timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
      Object.defineProperty(navigator, "getGamepads", { value: () => [pad, null, null, null] });
    });
    await p.page.goto(`${base}?room=${encodeURIComponent(room)}&as=Pia@p${run}`); await p.title();
    const push = async (i) => { for (const on of [true, false]) { await p.ask(([n, v]) => { const b = window.__pad.buttons[n]; b.pressed = b.touched = v; b.value = v ? 1 : 0; window.__pad.timestamp = performance.now(); }, [i, on]); await pause(70); } }, A = 0, B = 1;
    /** Walks the focus to a thing with the cross alone, the way a thumb would. */
    const reach = async (selector, text) => {
      for (let i = 0; i < 40; i++) {
        const way = await p.ask(([q, want]) => {
          const to = [...document.querySelectorAll(`.oc-ui ${q}`)].find((e) => e.checkVisibility() && (!want || e.textContent.includes(want))), at = document.activeElement;
          if (!to) return "none"; if (at === to) return "there"; if (!at || at === document.body) return 13;
          const a = at.getBoundingClientRect(), b = to.getBoundingClientRect(), dx = b.x + b.width / 2 - a.x - a.width / 2, dy = b.y + b.height / 2 - a.y - a.height / 2;
          const over = b.bottom <= a.top + 4, under = b.top >= a.bottom - 4;
          return (over || under) && !(Math.abs(dx) > 260 && Math.abs(dy) < 90) ? (dy > 0 ? 13 : 12) : dx > 0 ? 15 : 14;
        }, [selector, text ?? ""]);
        if (way === "there") return; if (way === "none") throw new Error(`${selector} is not there`);
        await push(way);
      }
      throw new Error(`the controller does not reach ${selector} ${text ?? ""}, it stands on ${await p.ask(() => document.activeElement?.outerHTML.slice(0, 120))}`);
    };
    await push(13); await reach(WAY.first); const on = () => p.ask(() => document.activeElement?.textContent?.trim().slice(0, 40)), first = await on(), trail = [first];
    // The looks stand to the left of the ways. Left leads there and stops at the last of them, it never jumps round to the other side.
    for (let i = 0; i < 7; i++) { await push(14); trail.push(await on()); }
    check("left leads to the looks and stops there", trail.at(-1) === trail.at(-2) && trail.at(-1) !== first && await p.ask(() => !!document.activeElement?.closest(".oc-minilooks")), trail.join(" -> "));
    await reach(WAY.friends); await push(A);
    await p.see(".oc-letters").waitFor(); for (const letter of "KMP") { await reach(".oc-letters button", letter); await push(A); }
    check("a controller writes a code", (await p.see(".oc-code").inputValue()) === "KMP"); await p.shot("pad-1-code");
    const ring = await p.ask(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== "none" || s.boxShadow !== "none"; }); check("the focus is visible", ring);
    await reach(".oc-door.is-open > .oc-btn"); await push(A); await reach(".oc-kind.is-workshop"); await push(A); await reach(".oc-newworld > .oc-btn"); await p.shot("pad-2-new"); await push(A);
    await p.playing(); check("and opens a shared world", await p.ask(() => window.__game.session.shared));
    await reach(".oc-toggle, .oc-door.is-keeper button"); await push(A); await p.until(() => window.__game.friends.crew?.locked); check("the keeper's tools are within reach", true);
    await reach(".oc-door.is-here .oc-btn", "Signals"); await push(A); await p.see(".oc-signals").waitFor(); await p.shot("pad-3-signals"); await push(A); await pause(400);
    check("a signal is sent and the page closes", await p.ask(() => !window.__game.ui.current));
    await push(9); await pause(300); check("Menu opens the pause page outside PlayDrop", await p.ask(() => window.__game.ui.current) === "pause"); await reach(".oc-patch .oc-btn", "Back to title"); await push(A); await p.title(); await push(B);
    check("and leads back to the title", await p.ask(() => window.__game.stage) === "title");
    await context.close();
  },

  async phone() {
    for (const [name, w, h] of [["wide", 844, 390], ["tall", 390, 844]]) {
      const context = await hand(w, h), p = await Player.open(context, `phone ${name}`);
      await p.title(); await p.shot(`phone-${name}-1-title`);
      const ways = await p.ask(() => [...document.querySelectorAll(".oc-ui button")].filter((b) => b.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((b) => { const r = b.getBoundingClientRect(); return { t: b.innerText.trim().slice(0, 20), out: r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1, small: Math.min(r.width, r.height) < 40 }; }));
      check(`${name}: every button of the title is on screen and large enough`, !ways.some((c) => c.out || c.small), ways.filter((c) => c.out || c.small).map((c) => c.t).join(", "));
      check(`${name}: the browser's language is spoken`, await p.ask(() => document.querySelector(".oc-ui").lang) === "fr");
      await p.press(WAY.first); await p.playing();
      check(`${name}: advice is there first`, await firstTask(p)); await p.shot(`phone-${name}-2-hint`);
      await pause(5200); await p.shot(`phone-${name}-3-play`);
      check(`${name}: and stays until something was begun`, await firstTask(p));
      await story(`${name}: a thumb that walks against a step goes up by itself`, async () => {
        // A level place with a step two blocks ahead, wide enough not to be missed.
        const from = await p.ask(async () => {
          const { BLOCK } = await import("/src/content/blocks.ts"), g = window.__game, m = g.session.sim.player, w = g.session.sim.world, x = Math.floor(m.x), z = Math.floor(m.z), y = Math.floor(m.y);
          for (let dx = -3; dx <= 3; dx++) for (let dz = -8; dz <= 2; dz++) { w.setBlock(x + dx, y - 1, z + dz, BLOCK.stone_bricks); for (let up = 0; up < 5; up++) w.setBlock(x + dx, y + up, z + dz, up === 0 && dz <= -3 ? BLOCK.stone_bricks : 0); }
          m.x = x + 0.5; m.z = z + 0.5; g.hub.yaw = 0; g.hub.pitch = 0; return { y: m.y, z: m.z };
        });
        const cdp = await context.newCDPSession(p.page), at = [w * 0.18, h * 0.72], touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
        await touch("touchStart", [at]); for (let i = 1; i <= 8; i++) { await touch("touchMove", [[at[0], at[1] - i * 7]]); await pause(20); }
        // On the step, before the thumb has carried the maker over its far side.
        let to = from; for (const end = Date.now() + 4000; Date.now() < end && !(to.y > from.y + 0.9 && to.z < from.z - 2.6); await pause(30)) to = await p.spot();
        await touch("touchEnd", []); await p.shot(`phone-${name}-4-step`);
        return to.y > from.y + 0.9 && to.z < from.z - 2.6 || `went ${(to.z - from.z).toFixed(1)} and up ${(to.y - from.y).toFixed(1)}`;
      });
      await context.close();
    }
  },

  async looks() {
    const context = await desk(), views = [["worlds", "screen=worlds&guest"], ["new", "screen=newworld"], ["friends", "screen=friends&solorun"], ["crew", "screen=crew"], ["signals", "screen=signals"], ["ask", "screen=ask"], ["online", "screen=online&banner"]];
    const pages = [await context.newPage(), await context.newPage()], jobs = ["pixel", "voxel", "toon", "real"].flatMap((look) => views.map(([name, q]) => [look, name, q]));
    await Promise.all(pages.map(async (page) => {
      for (let job; (job = jobs.shift());) {
        const [look, name, q] = job;
        await page.goto(`${base}tools/ui-sheet.html?solo&still&device=keyboard&look=${look}&${q}`); await page.waitForFunction(() => window.sheet); await pause(700);
        await page.screenshot({ path: resolve(out, `look-${name}-${look}.png`) });
      }
    }));
    check("every new page was drawn in four looks", true);
    await context.close();
  },

  async match() {
    const five = ["dirt", "mud", "clay", "sand", "granite"], thumbTap = async (p) => { const b = await p.see(".oc-bar .oc-slot[aria-current]").boundingBox(); await p.page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
    const devices = [
      ["keys", [1280, 720], (c, n, q) => Player.open(c, n, q), (p) => p.page.keyboard.press("KeyZ")],
      ["pad", [1044, 587], (c, n, q) => padded(c, n, q), (p) => p.push(14, 90)],
      ["thumb wide", [844, 390], (c, n, q) => Player.open(c, n, q), thumbTap], ["thumb tall", [390, 844], (c, n, q) => Player.open(c, n, q), thumbTap],
    ];
    /** Looks at one block after the other and wants each in hand. Returns the slowest, in milliseconds. */
    const walk = async (p, at, items, want) => {
      let slowest = 0;
      for (const [i, item] of items.entries()) {
        await lookAt(p, at.x + i - 2, at.y, at.z - 2, true); await pause(160);
        // The marks lie round the block before a hand asks for it. The page itself says when it was in hand: this script looks too seldom.
        await p.until((t) => { const a = window.__game.session.sim.aim; return a && a.x === t.x && a.y === t.y && a.z === t.z; }, { x: at.x + i - 2, y: at.y, z: at.z - 2 }, 4000);
        await p.ask((k) => { const w = window.__wait = { from: 0, ms: 0, frames: 0, set: performance.now() }, on = (e) => { if (!w.from) w.from = e?.timeStamp || performance.now(); }; for (const t of ["keydown", "pointerdown"]) window.addEventListener(t, on, { capture: true, once: true }); const look = () => { if (!w.from && window.__pad?.buttons[14].pressed) w.from = performance.now(); if (w.from) w.frames++; const m = window.__game.session.sim.player; if (m.slots[m.slot]?.item === k) w.ms = Math.max(1, performance.now() - (w.from || w.set)); else requestAnimationFrame(look); }; requestAnimationFrame(look); }, item);
        await want(p); const { ms, frames } = await p.until(() => window.__wait.ms && window.__wait, null, 20000);
        // A Mac that stands still between two pictures says nothing about the game, so its own pictures count, thirty to a second.
        if (process.env.SLOW || ms >= 1000) console.log(`     ${item} ${ms.toFixed(0)} ms, ${frames} pictures`);
        slowest = Math.max(slowest, Math.round(Math.min(ms, frames * 33))); await pause(140);
      }
      return slowest;
    };
    for (const [name, [w, h], open, want] of devices.filter((d) => !process.env.ONLY || process.env.ONLY.includes(d[0]))) {
      const context = name.startsWith("thumb") ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), p = await open(context, `match ${name}`, "?seed=7");
      await story(`${name}: five materials in a Creative world, each in hand in under a second, the pack closed`, async () => {
        await enter(p, "workshop"); await fill(p, []); const ms = await walk(p, await stage(p, five), five, want); await p.shot(`match-${name.replace(" ", "-")}-1`);
        return ms < 1000 && !(await p.ask(() => window.__game.ui.current)) || `the slowest took ${ms} ms`;
      });
      await context.close();
      const second = name.startsWith("thumb") ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), q = await open(second, `match ${name}`, "?seed=7");
      await story(`${name}: in a Survival world the stack comes from the pack, and what is missing is named for a second`, async () => {
        await enter(q, "journey"); const at = await stage(q, five);
        // On a low screen the lessons of a new world have the place of these words. Here they are over.
        await q.ask(() => { for (const l of ["walk", "look", "dig", "place", "jump"]) window.__game.helper.lessons.finish(l); }); await q.until(() => !document.querySelector(".oc-hands.is-on"));
        await fill(q, [[0, "stone_bricks", 9], ...five.slice(0, 4).map((k, i) => [12 + i, k, 5 + i])]); const ms = await walk(q, at, five.slice(0, 4), want); if (ms > 1000) return `the slowest took ${ms} ms`;
        const all = await q.ask(() => window.__game.session.sim.player.slots.filter(Boolean).map((s) => `${s.item} ${s.count}`).sort().join()); if (all !== ["clay 7", "dirt 5", "mud 6", "sand 8", "stone_bricks 9"].join()) return `the pack holds ${all}`;
        const before = await inHand(q); await lookAt(q, at.x + 2, at.y, at.z - 2, true); await pause(200); await want(q); await q.see(".oc-held.is-on.is-none").waitFor({ timeout: 4000 }); const said = await q.see(".oc-held").innerText(); await q.shot(`match-${name.replace(" ", "-")}-2-none`);
        await pause(1700); const still = await q.ask(() => !!document.querySelector(".oc-held.is-on.is-none"));
        return !!said && !still && await inHand(q) === before || JSON.stringify({ said, still });
      });
      await second.close();
    }
    const context = await desk(), p = await Player.open(context, "match wheel", "?seed=7");
    await story("the pressed wheel does the same once the pointer is caught", async () => {
      await enter(p, "workshop"); await fill(p, []); const at = await stage(p, five); await p.page.mouse.click(640, 400); await pause(500); const caught = await p.ask(() => !!document.pointerLockElement);
      const ms = await walk(p, at, five, (x) => x.page.mouse.click(640, 400, { button: "middle" })); return ms < 1000 || `the slowest took ${ms} ms, caught: ${caught}`;
    });
    await context.close(); await needRooms();
    const shared = await desk(), r = await Player.open(shared, "match room", `?seed=7&room=${encodeURIComponent(room)}&as=Mel@m${Date.now().toString(36)}`);
    await story("in a room too", async () => {
      await enter(r, "room"); if (!await r.ask(() => window.__game.session.shared)) return "not a shared world";
      // Three blocks from the belt go down, then the hand asks for them back from an empty loop.
      const at = await r.spot(), [x, y, z] = [Math.floor(at.x), Math.floor(at.y), Math.floor(at.z)]; let slowest = 0, n = 0;
      for (const [dx, dz] of [[2, 0], [0, 2], [-2, 0], [0, -2]]) {
        const spot = await r.ask(([a, b, c]) => { const w = window.__game.land.world; for (let t = b + 1; t > b - 4; t--) if (w.get(a, t, c) !== 0 && w.get(a, t + 1, c) === 0) return t; return null; }, [x + dx, y, z + dz]); if (spot === null) continue;
        await r.key("Digit9"); await r.ask(([a, b, c]) => { const g = window.__game, m = g.session.sim.player, ex = a + 0.5 - m.x, ez = c + 0.5 - m.z; g.hub.yaw = Math.atan2(-ex, -ez); g.hub.pitch = Math.atan2(b + 0.9 - m.y - 1.58, Math.hypot(ex, ez)); }, [x + dx, spot, z + dz]); await pause(250);
        const item = await r.ask(async () => { const { itemOfBlock } = await import("/src/app/match.ts"), g = window.__game, a = g.session.sim.aim; return a ? itemOfBlock(g.land.world.get(a.x, a.y, a.z)) : null; }); if (!item) continue;
        const from = Date.now(); await r.page.keyboard.press("KeyZ"); await r.until((k) => { const m = window.__game.session.sim.player; return m.slots[m.slot]?.item === k; }, item, 3000); slowest = Math.max(slowest, Date.now() - from); n++;
      }
      await r.shot("match-room"); return n >= 2 && slowest < 1000 || `${n} blocks, the slowest took ${slowest} ms`;
    });
    await shared.close();
  },

  async shelf() {
    const open = { keys: (p) => p.key(KEY.pack), pad: (p) => p.push(3), "thumb wide": (p) => p.press(".oc-thumb.pack"), "thumb tall": (p) => p.press(".oc-thumb.pack") };
    for (const [name, w, h] of [["keys", 1280, 720], ["pad", 1044, 587], ["thumb wide", 844, 390], ["thumb tall", 390, 844]]) {
      const touch = name.startsWith("thumb"), context = touch ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), p = name === "pad" ? await padded(context, `shelf ${name}`, "?seed=7") : await Player.open(context, `shelf ${name}`, "?seed=7"), file = `shelf-${name.replace(" ", "-")}`;
      await story(`${name}: any block to build with is in hand two presses after opening the pack`, async () => {
        await enter(p, "workshop"); await fill(p, []); await open[name](p); await p.until(() => window.__game.ui.current === "pack", null, 3000); await pause(400); await p.shot(`${file}-1`);
        const seen = await p.ask(() => ({ tabs: [...document.querySelectorAll("[data-shelf]")].map((e) => e.getAttribute("aria-selected") === "true"), items: document.querySelectorAll(".is-goods .oc-entry").length }));
        if (seen.tabs.length !== 7 || !seen.tabs[0]) return JSON.stringify(seen);
        // A bumper leads into the list, and A takes. A mouse takes to the bar with Shift; without it the thing hangs on the pointer.
        if (name === "pad") { await p.push(4); await p.push(0); }
        else { const cell = p.game.locator(".oc-ui .is-goods .oc-entry").nth(9), b = await cell.boundingBox(); if (!b) return "no tenth item in sight"; await (touch ? p.page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2) : p.page.keyboard.down("Shift").then(() => p.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)).then(() => p.page.keyboard.up("Shift"))); }
        await p.until(() => { const m = window.__game.session.sim.player; return !!m.slots[m.slot]; }, null, 2000).catch(() => undefined); await pause(200); await p.shot(`${file}-2-taken`);
        const got = await inHand(p); return !!got && await p.ask(async (k) => { const { goodOf } = await import("/src/ui/pack/goods.ts"), { ITEM } = await import("/src/content/items.ts"); return goodOf(ITEM[k]) === "building"; }, got) || `in hand: ${got}`;
      });
      if (name === "keys") await story("what was used last stands on top, and the search looks through every tab", async () => {
        await p.key("Escape"); await p.key(KEY.pack); await pause(300); const recent = await p.ask(() => document.querySelectorAll(".oc-entry.is-recent").length); if (recent < 1) return "no row of recent things";
        await p.press(".oc-search"); await p.page.keyboard.type("lant"); await pause(300); await p.shot("shelf-keys-3-search"); const found = await p.ask(() => [...document.querySelectorAll(".is-goods .oc-entry")].map((b) => b.getAttribute("aria-label") ?? b.title ?? b.textContent)); return found.some((f) => /lantern/i.test(f)) && found.length < 12 || found.join();
      });
      await context.close();
      const second = touch ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), q = await Player.open(second, `almanac ${name}`, "?seed=7");
      await story(`${name}: the almanac lies beside the map`, async () => {
        await enter(q, "journey"); await q.ask(() => window.__game.ui.go("map")); await pause(300); await q.press(".oc-tab", touch ? "Almanach" : "Almanac"); await pause(400); await q.shot(`almanac-${name.replace(" ", "-")}`);
        const seen = await q.ask(async () => ({ rows: document.querySelectorAll(".oc-almanac li").length, want: window.__game.session.sim.almanac().length, now: document.querySelector(".oc-almanac .now")?.innerText ?? "", wide: [".oc-page", ".oc-almanac"].every((k) => { const e = document.querySelector(k); return e.scrollWidth <= e.clientWidth + 1; }) }));
        return seen.rows === seen.want && seen.rows > 10 && seen.now.length > 20 && seen.wide || JSON.stringify(seen);
      });
      await second.close();
    }
  },

  async refuse() {
    const said = (p) => p.ask(() => { const e = document.querySelector(".oc-said.is-on"); return e?.innerText ?? ""; }), shakes = (p) => p.ask(() => { window.__shakes = 0; document.querySelector(".oc-cross").addEventListener("animationstart", (e) => { if (e.animationName === "oc-no-no") window.__shakes++; }); });
    // The words stay for 3.6 seconds, and a crowded machine needs a moment to draw them.
    const answer = (p) => p.until(() => document.querySelector(".oc-said.is-on"), null, 2500).catch(() => undefined);
    for (const [name, w, h, touch] of [["keys", 1280, 720, false], ["thumb-tall", 390, 844, true], ["thumb-wide", 844, 390, true]].filter((d) => !process.env.ONLY || process.env.ONLY.includes(d[0]))) {
      const context = touch ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), p = await Player.open(context, `refuse ${name}`, "?seed=7"); if (touch) await fingers(p);
      await story(`${name}: the marks shake, and only the second refusal says why`, async () => {
        await enter(p, "journey"); const at = await stage(p), press = () => (touch ? p.hold([w * 0.62, h * 0.5], 60) : p.key(KEY.place));
        await p.ask(async ({ x, y, z }) => { const { BLOCK } = await import("/src/content/blocks.ts"); for (let dx = -2; dx <= 2; dx++) for (let dz = -4; dz <= 0; dz++) window.__game.land.world.setBlock(x + dx, y - 1, z + dz, BLOCK.stone_bricks); }, at);
        await fill(p, [[0, "fern", 5]]); await p.ask(() => window.__game.hub.selectSlot(0)); await shakes(p); await lookAt(p, at.x, at.y - 1, at.z - 2); await pause(200);
        await press(); await p.until(() => window.__shakes, null, 1500).catch(() => undefined); await pause(200); if (await p.ask(() => window.__shakes) !== 1) return `shook ${await p.ask(() => window.__shakes)} times ${await p.ask(() => { const e = document.querySelector(".oc-cross"), d = e.querySelector(".dots"), a = window.__game.session.sim.aim; return JSON.stringify({ hidden: getComputedStyle(e).display, vis: getComputedStyle(e).visibility, dots: getComputedStyle(d).display, still: matchMedia("(prefers-reduced-motion: reduce)").matches, aim: a, tags: [...document.querySelectorAll(".oc-tag")].map((t) => t.innerText) }); })}`; if (await said(p)) return `said at once: ${await said(p)}`;
        await press(); await answer(p); const why = await said(p); await p.shot(`refuse-${name}`); if (!/earth|terre/.test(why)) return `said: ${why || "nothing"}`;
        return await p.ask(() => window.__shakes) === 2 && await p.ask(() => window.__game.session.sim.player.slots[0].count) === 5 || "the plant is gone";
      });
      await context.close();
    }
    await needRooms(); const context = await desk(), p = await Player.open(context, "refuse room", `?seed=7&room=${encodeURIComponent(room)}&as=Nia@n${Date.now().toString(36)}`);
    await story("a block that the room takes back shakes too, and the second time it is said", async () => {
      await enter(p, "room"); await shakes(p); await p.key("Digit1");
      // This page forgets a block that the room still knows, so what is set down there comes back. Slopes may stand in the way, so
      // both sides are looked for before the first press, where the aim really points into the hole: the second refusal explains
      // itself only within four seconds of the first.
      const forget = (side) => p.ask(async (k) => {
        const { BLOCKS } = await import("/src/content/blocks.ts"), { stateId } = await import("/src/contract.ts"), full = (s) => s !== 0 && BLOCKS[stateId(s)].solid !== false && BLOCKS[stateId(s)].shape !== "cross";
        const g = window.__game, m = g.session.sim.player, w = g.land.world, [dx, dz] = [[2, 0], [0, 2], [-2, 0], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2], [1, 0], [0, 1], [-1, 0], [0, -1], [3, 0], [0, 3], [-3, 0], [0, -3]][k], x = Math.floor(m.x) + dx, z = Math.floor(m.z) + dz;
        for (let y = Math.floor(m.y) + 1; y > m.y - 4; y--) if (w.get(x, y, z) !== 0) {
          if (!full(w.get(x, y, z))) return null;
          const was = w.get(x, y, z), ex = x + 0.5 - m.x, ez = z + 0.5 - m.z; w.setBlock(x, y, z, 0); g.hub.yaw = Math.atan2(-ex, -ez); g.hub.pitch = Math.atan2(y + 0.4 - m.y - 1.58, Math.hypot(ex, ez)); return { x, y, z, was };
        }
        return null;
      }, side);
      const aimed = (cell) => p.until((c) => { const g = window.__game, m = g.session.sim.player, a = g.session.sim.aim; if (!a) return false; const e = [m.x, m.y + 1.58, m.z], h = [a.px, a.py, a.pz], l = Math.hypot(...h.map((v, n) => v - e[n])), [x, y, z] = h.map((v, n) => Math.floor(v - ((v - e[n]) / l) * 0.02)); return x === c.x && y === c.y && z === c.z; }, cell, 1000).then(() => true, () => false);
      const sides = [];
      for (let i = 0; i < 16 && sides.length < 2; i++) {
        const cell = await forget(i); if (!cell) continue;
        if (await aimed(cell)) sides.push(i);
        await p.ask((c) => window.__game.land.world.setBlock(c.x, c.y, c.z, c.was), cell);
      }
      if (sides.length < 2) return "no free ground";
      const pressed = [];
      for (const side of sides) {
        const early = await said(p); if (/took that back/.test(early)) return `said at once: ${early}`;
        const cell = await forget(side); if (!cell || !await aimed(cell)) return `side ${side} is no longer free`;
        const before = await p.ask(() => window.__game.session.sim.corrections.refused); pressed.push(Date.now()); await p.key(KEY.place); await p.until((n) => window.__game.session.sim.corrections.refused > n, before, 4000); await pause(150);
      }
      await answer(p); await p.shot("refuse-room"); const why = await said(p); return /took that back/.test(why) || `said: ${why || "nothing"}, shook ${await p.ask(() => window.__shakes)} times, ${pressed[1] - pressed[0]} ms apart`;
    });
    await context.close();
  },

  async land() {
    for (const [name, w, h, touch] of [["wide", 1280, 720, false], ["short", 844, 390, true], ["tall", 390, 844, true]]) {
      const context = touch ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), p = await Player.open(context, `land ${name}`, "?seed=7");
      await story(`${name}: a world on another land stays closed and whole, until the player lets it go`, async () => {
        await enter(p, "workshop"); await stage(p, ["bricks", "bricks", "bricks"]); await pause(300); await p.ask(async () => { await window.__game.platform.saves.flush?.(); }); await pause(3200);
        await p.ask(() => window.__game.ui.go("pause")); await p.press(".oc-btn", touch ? "Retour à l’accueil" : "Back to title"); await p.title(); await pause(600);
        const kept = () => p.ask(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => !/pref|look|device/i.test(k)).map(([k, v]) => [k, v.length]))), now = await p.ask(async () => (await import("/src/world/index.ts")).GENERATOR_VERSION);
        // The page saves once more when it goes, so the number is changed after that and before the game wakes up.
        await p.page.addInitScript((n) => { if (sessionStorage.aged) return; let c = 0; for (const k of Object.keys(localStorage)) { const v = localStorage[k], old = v.replaceAll(`"gen":${n}`, `"gen":${n - 1}`); if (old !== v) { localStorage[k] = old; c++; } } sessionStorage.aged = String(c); }, now);
        await p.page.reload(); if (!Number(await p.ask(() => sessionStorage.aged))) return `nothing to age in ${await kept()}`;
        await p.title(); await pause(500); await p.shot(`land-${name}-1-title`);
        if (await p.ask(() => window.__game.platform.saves.worlds().length) !== 1) return "the world is gone";
        const first = await p.see(WAY.first).innerText(); if (!/Survival|Survie/i.test(first)) return `the title offers to go on: ${first}`;
        await p.ask(() => window.__game.ui.go("worlds")); await pause(300); await p.shot(`land-${name}-2-worlds`); await p.press(".oc-world.is-shut .face"); await p.see(".oc-ask").waitFor({ timeout: 3000 }); await p.shot(`land-${name}-3-ask`);
        if (await p.ask(() => window.__game.stage) !== "title") return "it opened"; const before = await p.ask(() => JSON.stringify(window.__game.platform.saves.worlds()));
        await p.press(".oc-ask .oc-btn:not(.is-danger)"); await pause(300); if (await p.ask(() => JSON.stringify(window.__game.platform.saves.worlds())) !== before) return "keeping it changed it";
        await p.press(".oc-world.is-shut .face"); await p.see(".oc-ask").waitFor({ timeout: 3000 }); await p.press(".oc-ask .is-danger"); await pause(500); return await p.ask(() => window.__game.platform.saves.worlds().length) === 0 || "it is still there";
      });
      await context.close();
    }
  },

  async moments() {
    const tell = (p, event) => p.ask((e) => { const s = window.__game.session.sim; if (e === "stormTires") s.cues.push({ type: "stormTires", index: 0 }); else s.events.push(e); }, event), felt = (p) => p.ask(() => { const l = window.__buzz ?? []; window.__buzz = []; return l.map((x) => JSON.stringify(x)); });
    const lamp = { type: "waylampLit", index: 0 }, spark = { type: "crafted", item: "wayspark", count: 1 }, fall = async (p) => { const { y } = await stage(p); await p.ask((h) => { const m = window.__game.session.sim.player; m.y = m.py = h + 3.7; m.ground = false; m.peak = m.y; }, y); await pause(1500); };
    for (const name of ["phone", "pad"]) {
      const context = name === "phone" ? await hand(390, 844) : await desk({ viewport: { width: 1044, height: 587 } });
      await context.addInitScript(() => { Object.defineProperty(navigator, "vibrate", { value: (p) => { (window.__buzz ??= []).push(["phone", p]); return true; } }); });
      const p = name === "phone" ? await Player.open(context, `moments ${name}`, "?seed=7") : await padded(context, `moments ${name}`, "?seed=7");
      await story(`${name}: a lamp, a flame lost, a landing and a wayspark each have a pulse of their own`, async () => {
        await enter(p, "journey"); await fill(p, []); if (name === "pad") await p.push(3, 60).then(() => p.ask(() => window.__game.ui.close?.())); await pause(400); await felt(p);
        const all = []; for (const [what, go] of [["lamp", () => tell(p, lamp)], ["lost", () => tell(p, "stormTires")], ["spark", () => tell(p, spark)], ["land", () => fall(p)]]) { await go(); await pause(500); const f = await felt(p); if (f.length !== 1) return `${what}: ${f.length} pulses ${f.join(" ")}`; all.push(f[0]); }
        return new Set(all).size === 4 || all.join(" ");
      });
      await story(`${name}: none with the switch off, and none with less motion`, async () => {
        await p.ask(() => window.__game.ui.go("settings")); await pause(300); await p.shot(`moments-${name}-switch`); const label = name === "phone" ? "Vibrations" : "Vibration"; await p.press(".oc-toggle", label); await p.ask(() => window.__game.ui.close()); await pause(400); await felt(p);
        await tell(p, lamp); await pause(500); const off = await felt(p); if (off.length) return `with the switch off: ${off.join(" ")}`;
        await p.ask(() => window.__game.ui.go("settings")); await pause(200); await p.press(".oc-toggle", label); await p.ask(() => window.__game.ui.close()); await p.page.emulateMedia({ reducedMotion: "reduce" }); await pause(500); await felt(p);
        await tell(p, lamp); await pause(500); const still = await felt(p); if (still.length) return `with less motion: ${still.join(" ")}`; await p.page.emulateMedia({ reducedMotion: "no-preference" }); await pause(400); await tell(p, lamp); await pause(500); return (await felt(p)).length === 1 || "the switch does not come back on";
      });
      await context.close();
    }
  },

  async first() {
    const tags = (p) => p.ask(() => [...document.querySelectorAll(".oc-handtag:not(.is-done)")].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.dataset.lesson).join(" "));
    const gone = async (p, lesson) => { await p.until((l) => !document.querySelector(`.oc-handtag[data-lesson="${l}"]`), lesson, 4000); return true; };
    /** A person makes the move again while the tag still hangs there. On a slow machine one move can be shorter than two pictures. */
    const until = async (p, lesson, move) => { for (let i = 0; i < 4; i++) { await move(p); if (await p.until((l) => !document.querySelector(`.oc-handtag[data-lesson="${l}"]`), lesson, 1500).catch(() => false)) return; } await gone(p, lesson); };
    const hint = (p) => p.ask(() => { const e = document.querySelector(".oc-goal .hint.is-on"); return !!e && e.checkVisibility({ visibilityProperty: true }); });
    /** Everything a hand does in the first minute, in the words of one device. */
    const hands = {
      keys: { open: (c, n) => Player.open(c, n, "?seed=7"), go: (p) => p.press(".oc-way", "Survival"), walk: (p) => p.key("KeyW", 700), look: (p) => p.key("ArrowRight", 900), dig: (p) => p.key(KEY.dig, 1450), place: (p) => p.key(KEY.place), jump: (p) => p.key("Space", 90), goal: (p) => p.key("KeyO"), size: [1280, 720] },
      pad: { open: (c, n) => padded(c, n, "?seed=7"), go: async (p) => { await p.push(13); await p.press(".oc-way", "Survival"); }, walk: (p) => p.lean(1, -1, 700), look: (p) => p.lean(2, 1, 700), dig: (p) => p.push(7, 1450), place: (p) => p.push(6), jump: (p) => p.push(0), goal: (p) => p.push(15), size: [1044, 587] },
    };
    const thumb = (w, h) => ({ open: async (c, n) => fingers(await Player.open(c, n, "?seed=7")), go: (p) => p.press(WAY.first), walk: (p) => p.slide([w * 0.2, h * 0.6], [0, -50], 160, 700), look: async (p) => { for (let i = 0; i < 2; i++) await p.slide([w * 0.8, h * 0.5], [-w * 0.24, 0], 260); }, dig: (p) => p.hold([w * 0.55, h * 0.5], 1750), place: (p) => p.hold([w * 0.55, h * 0.5], 60), jump: (p) => p.press(".oc-thumb.jump"), goal: (p) => p.press(".oc-rail button:first-child"), size: [w, h] });
    for (const [name, d] of [["keys", hands.keys], ["pad", hands.pad], ["thumb-wide", thumb(844, 390)], ["thumb-tall", thumb(390, 844)]].filter((d) => !process.env.ONLY || process.env.ONLY.includes(d[0]))) {
      const [w, h] = d.size, context = name.startsWith("thumb") ? await hand(w, h) : await desk({ viewport: { width: w, height: h } }), p = await d.open(context, `first ${name}`);
      await story(`${name}: from the title to the last tag`, async () => {
        await p.title(); await d.go(p); await p.playing(); await pause(700);
        const at = await tags(p);
        if (!at.startsWith("walk look")) return `the first tags are: ${at || "none"}`;
        await p.shot(`first-${name}-1`);
        if (!await firstTask(p)) return "no visible first mining task";
        const over = await p.ask(() => { const b = document.querySelector(".oc-hands").getBoundingClientRect(), a = [innerWidth / 2, innerHeight / 2]; return a[0] > b.left && a[0] < b.right && a[1] > b.top - 6 && a[1] < b.bottom ? "the tags lie over the aim" : (b.width * b.height) / (innerWidth * innerHeight) > 0.12 ? "the tags take more than an eighth of the view" : ""; });
        if (over) return over;
        await until(p, "walk", d.walk); await until(p, "look", d.look);
        const now = await tags(p); if (/walk|look/.test(now) || !now.includes("dig")) return `after walking and looking: ${now}`;
        // The guide and the lesson count three broken blocks. Give each input a fresh target.
        for (let hit = 0; hit < 3; hit++) {
          const { x, y, z } = await stage(p, ["dirt", "dirt", "dirt"]);
          await p.turn(0, -0.62); await pause(200);
          if (hit === 0) await p.shot(`first-${name}-2`);
          await d.dig(p);
          await p.until(([x, y, z]) => !window.__game.land.world.get(x, y, z - 2), [x, y, z], 2500);
        }
        await gone(p, "dig");
        // What the hands dug up lies there or is in the pack by now. The first block that can be set down brings the next tag.
        // Where it rolled is chance, and it may lie in the hole, so it is brought to the maker's feet.
        await p.until(() => { const s = window.__game.session.sim, m = s.player, d = [...s.drops.values()].find((x) => x.item === "dirt"); if (m.slots.some((x) => x?.item === "dirt")) return true; if (d) { d.x = d.px = m.x; d.y = d.py = m.y + 0.2; d.z = d.pz = m.z; } return false; }, null, 9000).catch(async (e) => { throw new Error(`${e.message.slice(0, 40)} ${await p.ask(() => { const s = window.__game.session.sim, m = s.player, f = (v) => Math.round(v * 10) / 10; return JSON.stringify({ at: [f(m.x), f(m.y), f(m.z)], pack: m.slots.filter(Boolean), drops: [...s.drops.values()].map((d) => ({ ...d, x: f(d.x), y: f(d.y), z: f(d.z) })).slice(0, 4), tick: s.tick, stage: window.__game.stage }); })}`); });
        await p.ask(() => { const g = window.__game; g.hub.selectSlot(g.session.sim.player.slots.findIndex((s) => s?.item === "dirt")); });
        await p.until(() => !!document.querySelector('.oc-handtag[data-lesson="place"]'), null, 3000); await pause(700); await p.shot(`first-${name}-3`);
        await stage(p, ["stone_bricks"]); await p.turn(0, -0.62); await pause(150); await d.place(p); await gone(p, "place");
        await p.until(() => !!document.querySelector('.oc-handtag[data-lesson="jump"]'), null, 3000); await until(p, "jump", d.jump);
        if (await tags(p)) return `left at the end: ${await tags(p)}`;
        await p.shot(`first-${name}-4`);
        return true;
      });
      await story(`${name}: the survival hint opens over the guide and clears again`, async () => {
        await p.ask(() => { const g = window.__game; g.session.command({ type: "craft", recipe: "none", count: 1 }); g.session.sim.gained("oak_log", 1); g.session.sim.player.slots[8] = { item: "oak_log", count: 1 }; });
        await p.until(() => !document.querySelector(".oc-goal .hint.is-on"), null, 4000); await p.shot(`first-${name}-5-folded`);
        await d.goal(p); await pause(200);
        if (!await hint(p)) return "pressing the goal shows nothing";
        // The keyboard and pad request advice for 20 seconds. Only a tap on the card toggles it.
        if (p.touch) await p.press(".oc-goal .ask");
        await p.until(() => !document.querySelector(".oc-goal .hint.is-on"), null, p.touch ? 2000 : 24_000);
        return !await hint(p) || "it stays open";
      });
      await story(`${name}: no tag comes back after a reload`, async () => {
        await pause(3500); await p.page.reload(); await p.title(); await p.press(WAY.first, /First World|Premier monde/); await p.playing(); await pause(900);
        return await tags(p) === "" || `there are ${await tags(p)}`;
      });
      await context.close();
    }
    const context = await desk(), p = await Player.open(context, "first creative", "?seed=7");
    await story("a Creative world says fly and open the pack", async () => {
      await p.title(); await p.press(".oc-way", "Creative"); await p.playing(); await pause(600);
      const at = await tags(p); if (at !== "walk look place dig") return `the first tags are: ${at}`; await p.shot("first-creative-1");
      await p.key("KeyW", 700); await p.key("ArrowRight", 900); await stage(p, ["dirt"]); await p.turn(0, -0.62); await pause(150); await p.key(KEY.place);
      for (let hit = 0; hit < 3; hit++) {
        await stage(p, ["dirt"]); await p.turn(0, -0.62); await pause(150); await p.key(KEY.dig, 300);
      }
      await p.until(() => [...document.querySelectorAll(".oc-handtag:not(.is-done)")].map((e) => e.dataset.lesson).join(" ") === "fly pack", null, 4000); await p.shot("first-creative-2");
      await p.key("Space", 50); await p.key("Space", 50); await gone(p, "fly"); await p.key(KEY.pack); await pause(300); await p.key(KEY.pack); await pause(900); return await tags(p) === "" || `left: ${await tags(p)}`;
    });
    await context.close();
  },
};

for (const [name, play] of Object.entries(parts)) {
  if (wanted.length && !wanted.includes(name)) continue;
  console.log(`\n${name}`);
  try { await play(); } catch (error) {
    check(`${name} ran to its end`, false, String(error.message).split("\n")[0]);
    for (const c of browser.contexts()) { for (const [i, p] of c.pages().entries()) await p.screenshot({ path: resolve(out, `trouble-${name}-${i}.png`) }).catch(() => undefined); await c.close(); }
  }
}
for (const line of [...new Set(trouble)].slice(0, 20)) console.log(`page  ${line}`);
await browser.close();
if (rooms) { rooms.kill("SIGTERM"); }
if (vite) { await vite.close(); await rm(cacheDir, { recursive: true, force: true }); }
console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed. Pictures: ${out}`);
process.exitCode = results.every(Boolean) ? 0 : 1;

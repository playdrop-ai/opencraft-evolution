#!/usr/bin/env node
/**
 * Checks the rig's own arithmetic in about fifteen seconds, without a browser: curves, easings, the layout of a cut, every
 * transition and its beat, the split, the sheets of a scout, the punch of a blow, the three entrances of the title, the
 * times of a storm, the limiter, locks and private sessions, and that ffmpeg gives back exactly the bytes it was given.
 * The first check compares everything the rig touches in the game with the present source and names what is gone.
 * Faults that a viewer once found in a film have a check of their own: a swallowed first stroke, a bleached subject, a
 * mount that judders, a follower that comes late, chips that vanish at once, a creature that hides the title, a rider who
 * hops as they climb on or off, a runner behind the rim of a letter and a coat that drowns in the land.
 *
 *   node tools/film/selfcheck.mjs
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { boxOf, blocks as hides, silhouette } from "./lib/bodies.mjs";
import { STORE, boxesOf, forStore, pieces, planPieces, room, strung, wrongWith } from "./lib/cut.mjs";
import { Desk, TakeReader } from "./lib/editor.mjs";
import { FrameReader, FrameWriter, TAKE, probe } from "./lib/ff.mjs";
import { FITS, apart, blind, flaws, horizon, shapeLost } from "./lib/alike.mjs";
import { jobsOf } from "./lib/final.mjs";
import { chipsOf, coverOf, hiding } from "./lib/foresee.mjs";
import { IMPACT, LENGTH, Punch, heldFrame, swing } from "./lib/impact.mjs";
import { envelope, loudness, master } from "./lib/limiter.mjs";
import { withLock } from "./lib/lock.mjs";
import { Mixer, TRANSITIONS, depthScale, lensOf, project, solidIn } from "./lib/masks.mjs";
import { Curve, EASE, Follower, cameraMove, routed, track } from "./lib/path.mjs";
import { writePng } from "./lib/png.mjs";
import { goneFrom } from "./lib/present.mjs";
import { REPO, makePrint, openPrint, sourceOf } from "./lib/print.mjs";
import { fullSize, screenOf, Take } from "./lib/record.mjs";
import { readPng } from "./lib/screen.mjs";
import { places, sheet } from "./lib/sheet.mjs";
import { readShot } from "./lib/shot.mjs";
import { DEFAULTS, edgesOf, fade, faded, placeMusic } from "./lib/sound.mjs";
import { Splitter } from "./lib/split.mjs";
import { HOLD } from "./lib/storm.mjs";
import { findTake, misfit, nearest, takeName, takesIn, tongues, wanted } from "./lib/takes.mjs";
import { beats, layOut, needed, part, sourceFrame, standsAt } from "./lib/timeline.mjs";
import { ENTRANCES, blocksOf, bounds, pose } from "./lib/title.mjs";
import { TOUCHED, gone, unlisted } from "./lib/touched.mjs";
import { LANGUAGES, LINES, Words, rowsOf } from "./lib/words.mjs";

const near = (a, b, by = 1e-6, what = "") => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
const same = (a, b) => a.every((v, i) => { near(v, b[i], 1e-3); return true; });
const alike = (a, b, what) => assert.deepEqual(a, b, what);
/** ONLY=climbing runs those checks alone whose names have this in them, while one works on something. The last line says how many were left out. */
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
let done = 0, passed = 0;
async function check(name, run) { if (only && !only.test(name)) { passed++; return; } await run(); done++; console.log(`ok  ${name}`); }

await check("today's game has everything the rig touches in it, and whatever is gone is named", async () => {
  alike(await goneFrom(REPO), [], "the game has changed under the rig: repair what uses these, then the list in lib/touched.mjs");
  // The same comparison names a member that was thrown out, one of a list, a way that is no more and a class that has moved.
  alike(await goneFrom(REPO, { App: { file: "src/app/app.ts", members: { "core.breather": ["playing", "breathe"], "session.sim.creatures[]": ["yaw", "wheels"], "core.boiler": ["steam"] } }, Tractor: { file: "src/app/app.ts", members: {} } }),
    ["App.core.breather.playing", "App.session.sim.creatures[].wheels", "App.core.boiler", "Tractor (it is no class of src/app/app.ts any more)"]);
  // And the stage says it of a running one. What does not exist yet, like the target of a style nobody has built, is no fault.
  const made = (of) => Object.fromEntries(of.filter((n) => !n.endsWith("?")).map((n) => [n, {}])), app = made(TOUCHED.App.members[""]);
  for (const [path, names] of Object.entries(TOUCHED.App.members)) if (path && !path.includes("[]")) Object.assign(path.split(".").reduce((o, k) => (o[k] ??= {}), app), made(names));
  alike(gone("App", app), []); app.friends.play = null; app.audio = new (await import("./page/silent.js")).AudioDirector(); alike(gone("App", app), []);
  delete app.core.breather.breathe; delete app.land; alike(gone("App", app).filter((n) => !n.startsWith("App.land")), ["App.core.breather.breathe"]); assert.ok(gone("App", app).includes("App.land"));
  // And nothing that the scripts of the page write out in full is missing in the list.
  for (const n of ["actors", "scenes", "sound", "stage", "title"]) alike(unlisted(await readFile(new URL(`./page/${n}.js`, import.meta.url), "utf8")), [], `page/${n}.js touches more of the game than lib/touched.mjs says`);
  alike(unlisted("this.sim.player.wheels = 1; app.core.steam?.(); sim.creatures.filter(x); // app.old\nthis.sim.tick"), ["session.sim.player.wheels", "core.steam"]);
  // Whatever the pages of the rig take from the game by name is still handed out.
  const { build } = await import("esbuild");
  await build({ absWorkingDir: REPO, entryPoints: ["stage", "sound"].map((n) => fileURLToPath(new URL(`./page/${n}.js`, import.meta.url))), bundle: true, write: false, format: "esm", splitting: true, outdir: "x", logLevel: "silent", external: ["*.woff2", "*.bin?url", "three", "three/*"] });
});
await check("every easing starts at 0, ends at 1 and never goes back", () => {
  for (const [name, f] of Object.entries(EASE)) { near(f(0), 0, 1e-3, name); near(f(1), 1, 1e-3, name); for (let i = 1; i <= 500; i++) assert.ok(f(i / 500) >= f((i - 1) / 500) - 1e-9, name); }
});
await check("a curve meets its points and is walked at even speed", () => {
  const points = [[0, 0, 0], [10, 2, 0], [12, 3, 9], [40, 0, 9]], c = new Curve(points);
  points.forEach((p, i) => same(c.at(c.shareOf(i)), p));
  const steps = Array.from({ length: 400 }, (_, i) => { const a = c.at(i / 400), b = c.at((i + 1) / 400); return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); });
  assert.ok(Math.max(...steps) / Math.min(...steps) < 1.03, "uneven speed");
});
await check("a camera with times passes each point at its second", () => {
  const move = cameraMove({ path: [[0, 0, 0], [5, 0, 0], [20, 0, 0]], times: [0, 1, 3], look: [[0, 0, -9]] }, 3);
  near(move(0).x, 0, 1e-3); near(move(1).x, 5, 1e-2); near(move(3).x, 20, 1e-3);
  assert.throws(() => cameraMove({ path: [[0, 0, 0]] }, 1), /look or turn/);
});
await check("somebody on a route passes each point at its second and goes evenly over into the next stretch", async () => {
  const points = [[0, 0, 0], [6, 3, 0], [8, 3.5, 0], [9, 0, 0], [30, 0, 0]], times = [0, 1, 2, 3, 4], way = routed(new Curve(points), times);
  points.forEach((p, i) => same(way(times[i]), p)); same(way(-3), points[0]); same(way(9), points[4]);
  // The largest change of speed from one tick to the next, in blocks a second. Even speed on each stretch would change it by 17 at once.
  const jolt = (w) => { let most = 0; for (let t = 0.05; t < 3.95; t += 1 / 60) most = Math.max(most, Math.hypot(...w(t).map((v, k) => (w(t + 1 / 60)[k] - 2 * v + w(t - 1 / 60)[k]) * 60))); return most; };
  const curve = new Curve(points), even = (t) => { const i = Math.min(3, Math.floor(t)); return curve.at(curve.shareOf(i) + (curve.shareOf(i + 1) - curve.shareOf(i)) * (t - i)); };
  assert.ok(jolt(way) < 3, `it jolts by ${jolt(way).toFixed(1)}`); assert.ok(jolt(even) > 10, "this check does not see a jolt");
});
await check("keys hold their values, before the first and after the last too", () => { const k = track([[1, 10], [2, 20, "linear"]]); assert.deepEqual([k(0), k(1), k(1.5), k(2), k(9)], [10, 10, 15, 20, 20]); });

const shot = readShot("s", { frames: 100, depth: true, camera: { path: [[0, 60, 0]], look: [[0, 60, -9]] } });
await check("a cut puts every picture on its frame", () => {
  const line = layOut({ shots: { s: shot }, cut: [{ shot: "s", frames: 60, looks: [{ at: 0, style: "pixel" }, { at: 20, style: "real", by: "ring", over: 10 }] }, { shot: "s", from: 40, frames: 30 }] });
  assert.equal(line.frames, 90);
  assert.equal(standsAt(line, 19).before, null); assert.equal(standsAt(line, 20).before.keys[0], "pixel"); assert.equal(standsAt(line, 29).step, 9); assert.equal(standsAt(line, 30).before, null);
  assert.equal(sourceFrame(standsAt(line, 60).now, 60), 40);
  assert.deepEqual([0, 1, 4].map(beats(0.5, 1)), [60, 90, 180]);
});
await check("mistakes in a shot list are all named at once", () => {
  assert.throws(() => layOut({ shots: { s: shot }, cut: [{ shot: "s", frames: 101 }, { shot: "nobody" }, { shot: "s", looks: [{ at: 0, style: "sepia" }] }] }), (e) => /needs 101/.test(e.message) && /no such shot/.test(e.message) && /sepia/.test(e.message));
  assert.throws(() => readShot("x", { seconds: 0.51, camera: { path: [] }, styles: ["pixel", "oil"], tempo: 2 }), (e) => /whole number/.test(e.message) && /oil/.test(e.message) && /tempo/.test(e.message));
});

await check("a tracking exposure contains only its own three renders, in linear light", async () => {
  const { Shutter } = await import("./page/shutter.js");
  const shot = new Shutter(), sample = (id, v, k) => shot.expose(id, new Uint8Array([v, v, v, 255]), k);
  sample("a", 255, 1); sample("b", 0, 1); sample("a", 0, 2); sample("b", 0, 2);
  assert.deepEqual([...sample("a", 0, 3)], [156, 156, 156, 255]);
  assert.deepEqual([...sample("b", 0, 3)], [0, 0, 0, 255]);
  sample("a", 31, 1); sample("a", 31, 2);
  assert.deepEqual([...sample("a", 31, 3)], [31, 31, 31, 255]);
});

await check("Horizon has a complete cast, continuous fight and no jump cues", async () => {
  for (const file of ["horizon", "horizon-wide", "horizon-phone", "horizon-tall"]) {
    const { default: film } = await import(`./films/${file}.mjs`);
    const { ride, chase } = film.shots;
    assert.deepEqual(chase.profiles, { Josh: "josh", Nat: "nat" });
    assert.equal(readShot("ride", ride).shutter, 3);
    assert.throws(() => readShot("ride", { ...ride, depth: true }), /three samples/);
    assert.throws(() => readShot("chase", { ...chase, profiles: { Josh: "josh" } }), /cover exactly/);
    for (const [name, raw] of Object.entries(film.shots)) {
      const s = readShot(name, raw);
      for (const actor of s.players ?? [s.maker]) assert.ok(!actor?.do?.some(m => m.jump), name);
    }
    const i = film.cut.findIndex(c => c.shot === "clash");
    const first = film.cut[i], next = film.cut[i + 1];
    assert.equal(next.shot, "duel");
    assert.equal(first.from + first.frames, next.from);
    assert.deepEqual(film.shots.clash.maker, film.shots.duel.maker);
    assert.deepEqual(film.shots.clash.creatures, film.shots.duel.creatures);
    assert.ok(next.from < 65 && next.from + next.frames > 65);
  }
});

await check("actors and blocks that would be missing from the picture are named", () => {
  const camera = { path: [[0, 60, 0]], look: [[0, 60, -9]] };
  assert.throws(() => readShot("x", { seconds: 1, camera, blocks: [{ put: [[1, null, 2]], block: "dirt" }], creatures: [{ kind: "sheep" }], maker: { at: [0, null, 0], do: [{ at: 1, digg: true }, { route: [[1, null, 2]] }] } }),
    (e) => /put takes one point/.test(e.message) && /sheep/.test(e.message) && /digg/.test(e.message) && /needs a time/.test(e.message) && /route takes places/.test(e.message));
});

const size = [320, 180], bytes = size[0] * size[1] * 4, plain = (v) => { const b = Buffer.alloc(bytes, v); for (let i = 3; i < bytes; i += 4) b[i] = 255; return b; };
// A scene with a floor: depth of a plane 5 blocks under the eye, sky above the horizon.
const camera = { x: 0.5, y: 60, z: 0.5, yaw: 0.4, pitch: -0.2, fov: 60 }, far = 300;
const floorSeen = (eye) => {
  const depth = Buffer.alloc(bytes), t = Math.tan(Math.PI / 6);
  for (let y = 0, j = 0; y < size[1]; y++) for (let x = 0; x < size[0]; x++, j += 4) { const sy = 1 - (2 * (y + 0.5)) / size[1], dy = Math.sin(eye.pitch) + sy * Math.cos(eye.pitch) * t, d = dy < 0 ? (55 - eye.y) / dy : Infinity, code = d >= far ? 65535 : Math.round((Math.log(d / 0.05) / Math.log(far / 0.05)) * 65534); depth[j] = code >> 8; depth[j + 1] = code & 255; }
  return { depth, camera: eye, far };
};
const world = floorSeen(camera), depth = world.depth, isSky = (i) => depth[i] === 255 && depth[i + 1] === 255;
// The camera flies on while the front runs, as it does in every real shot.
const flight = (frames) => Array.from({ length: frames }, (_, f) => floorSeen({ ...camera, x: 0.5 - f * 0.05, z: 0.5 - f * 0.08, y: 60 - f * 0.01, pitch: -0.2 + f * 0.0008 }));
for (const [kind, extra] of [...Object.keys(TRANSITIONS).map((k) => [k, {}]), ["depth", { back: true }]]) await check(`"${kind}"${extra.back ? " backwards" : ""} begins on its frame, never turns back or leaps, and its sky arrives with it`, () => {
  const before = plain(0), after = plain(200), frames = 48, worlds = flight(frames), mixer = new Mixer(kind, { center: [0.5, 55, -8], glow: 0, ...extra }, size, frames, [worlds[0], worlds.at(-1)]), out = Buffer.alloc(bytes), all = [], sky = [], land = [];
  for (let step = 0; step < frames; step++) {
    mixer.mix(before, after, step, worlds[step], out);
    let n = 0, s = 0, ns = 0; const { depth } = worlds[step];
    for (let i = 0; i < bytes; i += 4) { const on = out[i] > 100, up = depth[i] === 255 && depth[i + 1] === 255; if (on) n++; if (up) { ns++; if (on) s++; } }
    all.push(n / (bytes / 4)); sky.push(s / ns); land.push((n - s) / (bytes / 4 - ns));
  }
  assert.ok(all[0] >= 0.01, `only ${(all[0] * 100).toFixed(2)} % is new in the first frame`); assert.ok(all[0] < 0.06, `${(all[0] * 100).toFixed(1)} % at once in the first frame`);
  assert.ok(all.at(-1) > 0.985, `only ${all.at(-1)} of it in the last`);
  all.forEach((v, i) => { assert.ok(!i || v >= all[i - 1] - 0.004, `it goes back at ${i}`); assert.ok(!i || v - all[i - 1] < 0.12, `it leaps by ${(v - all[i - 1]).toFixed(3)} at ${i}`); });
  const begins = sky.findIndex((v) => v > 0.02), done = sky.findIndex((v) => v > 0.98);
  assert.ok(begins <= frames / 2, `the sky waits until ${begins} of ${frames}`); assert.ok(done - begins >= frames / 5, `the sky changes within ${done - begins} frames`);
});
await check("a transition between two equal pictures changes nothing but its glow, and that is gone in the last frame", () => {
  const p = Buffer.alloc(bytes); for (let i = 0; i < bytes; i++) p[i] = i % 4 === 3 ? 255 : (i * 7919) % 256;
  const most = (kind, glow, step) => { const out = Buffer.alloc(bytes); new Mixer(kind, { center: [0, 55, -8], glow }, size, 30, [world, world]).mix(p, p, step, world, out); let top = 0; for (let i = 0; i < bytes; i++) top = Math.max(top, Math.abs(out[i] - p[i])); return top; };
  for (const kind of Object.keys(TRANSITIONS)) { assert.ok(most(kind, 0, 14) <= 1, kind); assert.ok(most(kind, 1, 14) > 20, `${kind} does not glow`); assert.ok(most(kind, 1, 29) <= 1, `${kind} still glows at its end`); }
});
await check("a transition with an unknown option is refused", () => assert.throws(() => layOut({ shots: { s: shot }, cut: [{ shot: "s", looks: [{ at: 0, style: "pixel" }, { at: 20, style: "real", by: "ring", over: 10, senter: "maker" }] }] }), /does not know "senter"/));

// Somebody of flesh on that floor: a box in the depth, moved to the side by `lean`, as a leg is from one frame to the next.
const FEET = [-2.6, 55, -6.9], person = { kind: "maker", x: FEET[0], y: FEET[1], z: FEET[2], yaw: 0.4 };
const standing = (lean = 0) => {
  const scene = { ...floorSeen(camera) }, { x, y, z, ahead, right, up } = lensOf(camera, ...size), scale = depthScale(far), body = new Uint8Array(size[0] * size[1]), eye = [x, y, z], room = [[FEET[0] - 0.3 + lean, FEET[0] + 0.3 + lean], [55.1, 56.9], [FEET[2] - 0.3, FEET[2] + 0.3]];
  for (let row = 0, i = 0; row < size[1]; row++) for (let col = 0; col < size[0]; col++, i++) {
    const sx = (2 * (col + 0.5)) / size[0] - 1, sy = 1 - (2 * (row + 0.5)) / size[1], ray = [0, 1, 2].map((k) => ahead[k] + right[k] * sx + up[k] * sy);
    let enter = 0, leave = Infinity;
    for (let k = 0; k < 3; k++) { const p = (room[k][0] - eye[k]) / ray[k], q = (room[k][1] - eye[k]) / ray[k]; enter = Math.max(enter, Math.min(p, q)); leave = Math.min(leave, Math.max(p, q)); }
    if (enter >= leave) continue;
    let code = scale.findIndex((d) => d >= enter); if (code < 0) code = 65534;
    scene.depth[i * 4] = code >> 8; scene.depth[i * 4 + 1] = code & 255; body[i] = 1;
  }
  return { ...scene, body };
};
await check("whoever a ring starts from stays whole and in their own colours, also between two places", async () => {
  assert.deepEqual([solidIn("ring", { center: "maker" }), solidIn("ring", { center: [0, 0, 0] }), solidIn("ring", { center: "maker", solid: false }), solidIn("ring", { center: "maker", solid: ["horse"] }), solidIn("fade", { center: "maker" })], [["maker"], [], [], ["maker", "horse"], []]);
  const over = 12, shots = { a: shot, b: shot };
  const paint = (scene, ground, skin) => { const p = plain(ground); scene.body.forEach((on, i) => { if (on) p.fill(skin, i * 4, i * 4 + 3); }); return p; };
  // The old picture has the body elsewhere, as another place or another step of the run has.
  const old = standing(0.35), now = standing(), pages = { a: paint(old, 20, 90), b: paint(now, 200, 140) }, scenes = { a: old, b: now };
  const take = (name) => ({ card: { far }, frame: async (key) => (key === "depth" ? scenes[name].depth : pages[name]), peek: async () => scenes[name].depth, camera: () => camera, whereIs: () => [FEET[0], 56, FEET[2]], blowAt: () => null, bodies: (names) => (names.includes("maker") ? [boxOf(person)] : []) });
  const watch = async (by, impacts) => {
    const line = layOut({ shots, cut: [{ shot: "a", frames: 10, looks: [{ at: 0, style: "pixel" }] }, { shot: "b", frames: 40, by: "ring", over, center: "maker", ...by, looks: [{ at: 0, style: "real" }], impacts }] }), desk = new Desk(line, new Map([["a", take("a")], ["b", take("b")]]), size);
    let off = 0, double = 0;
    for (let f = 10; f < 10 + over; f++) { const p = await desk.frame(f); for (let i = 0; i < now.body.length; i++) { if (now.body[i]) off = Math.max(off, Math.abs(p[i * 4] - 140)); else if (old.body[i] && Math.abs(p[i * 4] - 90) < 12) double++; } }
    return { off, double };
  };
  const whole = await watch({}), split = await watch({ solid: false });
  assert.ok(whole.off <= 1, `the subject is ${whole.off} levels off its own colour`); assert.equal(whole.double, 0, "a second body is left standing");
  assert.ok(split.off > 40 && split.double > 8, `without the rule this check sees nothing: ${JSON.stringify(split)}`);
  const lit = await watch({}, [{ at: 0, place: "maker", kick: 0, zoom: 0 }]); assert.ok(lit.off <= 1, `the light of a blow bleaches them by ${lit.off}`);
  // Somebody else in the way turns too, but as a whole: never half in one look and half in the other.
  const found = silhouette([{ ...now, bodies: [boxOf(person)] }], size), mixer = new Mixer("ring", { center: [6, 55, -20], glow: 1 }, size, over, [now, now]), out = Buffer.alloc(bytes), shares = [];
  now.body.forEach((on, i) => assert.ok(!on || found.core[i], "a pixel of the body is missing"));
  for (let step = 0; step < over; step++) { mixer.mix(plain(0), plain(200), step, now, out, [found]); let n = 0, all = 0; now.body.forEach((on, i) => { if (on) { all++; if (out[i * 4] > 100) n++; } }); shares.push(n / all); }
  assert.ok(shares.every((s) => s === 0 || s === 1) && shares[0] === 0 && shares.at(-1) === 1, shares.join(" "));
});

await check("a blow holds the scene for a moment and loses none of it", () => {
  const hits = [{ at: 20, hold: 2 }], seen = Array.from({ length: 40 }, (_, f) => heldFrame(f, hits));
  assert.deepEqual(seen.slice(19, 27), [19, 20, 20, 20, 22, 24, 25, 26]); assert.equal(heldFrame(39, hits), 39);
  for (const hold of [0, 1, 2, 3, 4]) for (let f = 1; f < 60; f++) { const a = heldFrame(f - 1, [{ at: 20, hold }]), b = heldFrame(f, [{ at: 20, hold }]); assert.ok(b >= a && b - a <= 2 && b <= f); }
});
await check("a punch begins on its frame, never shows the edge of the picture, dies out and can be switched off", () => {
  const scene = Buffer.alloc(bytes); for (let i = 0; i < bytes; i++) scene[i] = i % 4 === 3 ? 255 : 90 + ((i >> 4) % 40);
  const spot = [-3, 55.2, -9], punch = new Punch({ ...IMPACT }, size, spot), at = project(spot, camera, size), bright = (b, x, y) => b[(Math.round(y) * size[0] + Math.round(x)) * 4];
  assert.ok(at[0] > 0 && at[0] < size[0] && at[1] > 0 && at[1] < size[1], "the spot is in the picture");
  const sums = Array.from({ length: LENGTH }, (_, t) => { const p = Buffer.from(punch.draw(scene, t, camera, world)); let d = 0; for (let i = 0; i < bytes; i++) d += Math.abs(p[i] - scene[i]); for (let i = 3; i < bytes; i += 4) assert.equal(p[i], 255); if (t === 0) assert.ok(bright(p, at[0], at[1]) > bright(scene, at[0], at[1]) + 40, "no light at the blow"); return d / bytes; });
  assert.ok(sums[0] > 3 * sums[6], "it is strongest in its first frame"); assert.ok(sums.at(-1) < 0.35, `it ends with a step of ${sums.at(-1)}`);
  assert.equal(punch.draw(scene, LENGTH, camera, world), scene);
  // Whatever the kick does, the enlarged picture reaches over the frame on every side.
  for (const h of [180, 540, 1080, 2160]) for (const kick of [0, 9, 30]) for (let t = 0; t < LENGTH; t++) { const w = (h * 16) / 9, m = swing(t, { ...IMPACT, kick }, h); if (m.scale > 1) { assert.ok((w * (m.scale - 1)) / 2 >= Math.abs(m.x) && (h * (m.scale - 1)) / 2 >= Math.abs(m.y), `edge at ${t}`); } else assert.ok(Math.abs(m.x) + Math.abs(m.y) < 0.02); }
  const cut = (more) => layOut({ shots: { s: shot }, cut: [{ shot: "s", looks: [{ at: 0, style: "pixel" }], impacts: [{ at: 30 }, { at: 60, off: true }], ...more }] });
  assert.equal(cut({}).clips[0].blows.length, 1); assert.equal(cut({ punch: false }).clips[0].blows.length, 0); assert.equal(sourceFrame(cut({ punch: false }).pictures[0], 32), 32);
  assert.throws(() => cut({ impacts: [{ at: 30, kik: 2 }, { at: 35 }] }), (e) => /unknown word "kik"/.test(e.message) && /closer than/.test(e.message));
});

await check("the title comes in on its frame in all three ways and ends in its place", () => {
  const line = (x0, y0, x1, y1) => { const n = Math.round(Math.hypot(x1 - x0, y1 - y0) * 2); return Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]); };
  const blocks = blocksOf([line(10, 5, 10, 64), line(10, 5, 40, 5), line(70, 5, 70, 64), line(100, 20, 130, 64)]);
  assert.deepEqual([...new Set(blocks.map((b) => b.letter))], [0, 1, 2]); assert.deepEqual(new Set(blocks.map((b) => b.part)), new Set(["edge", "cord"]));
  const [, , low] = bounds(blocks);
  for (const [by, over] of Object.entries(ENTRANCES)) {
    const shown = [];
    for (let step = -2; step <= over + 2; step++) { let n = 0; pose(blocks, by, step, over, (i, dx, dy, dz, s) => { if (s > 0) n++; if (by === "rise" && s > 0) assert.ok(blocks[i].y + dy > low - blocks[i].size, "a block stands under the ground"); if (step >= over) assert.deepEqual([dx, dy, dz, s], [0, 0, 0, 1]); }); shown.push(n); }
    // Single blocks in the air are a swarm of specks at 320 pixels. Pieces of three by three are few enough to see past.
    if (by === "gather") { const ways = new Set(); let n = 0; pose(blocks, by, over / 2, over, (i, dx, dy, dz, s) => { if (s > 0 && Math.hypot(dx, dy, dz) > 1e-3) { n++; ways.add([dx, dy, dz].map((v) => v.toFixed(4)).join()); } }); assert.ok(n > blocks.length * 0.2 && ways.size < n / 3, `${n} blocks fly ${ways.size} ways`); }
    assert.deepEqual(shown.slice(0, 2), [0, 0], `${by} is seen too early`); assert.ok(shown[2] >= blocks.length * 0.02, `${by} shows only ${shown[2]} of ${blocks.length} blocks on its frame`); assert.equal(shown.at(-1), blocks.length);
  }
  assert.throws(() => readShot("x", { frames: 60, camera: { path: [[0, 60, 0]], look: [[0, 60, -9]] }, title: { at: [0, 60], on: 70, by: "explode", lamp: 5, colour: 1 } }), (e) => ["takes a point", "frame of the shot", "explode", "lamp", "colour"].every((t) => e.message.includes(t)));
});
await check("a storm keeps to the rules of the game", async () => {
  const storm = (scene) => readShot("x", { frames: 600, camera: { path: [[0, 60, 0]], look: [[0, 60, -9]] }, scene: { name: "storm", ...scene } });
  storm({ burning: [1, 2, 3], out: [[150, 1]], light: [[200, 0], [430, 1, "maker"]] });
  const says = (scene, text) => assert.throws(() => storm(scene), text);
  says({ burning: [1], light: [[100, 0]], out: [[200, 0]] }, /holds for 3 seconds.*Not before 280/s); says({ out: [[100, 2]] }, /dark already/); says({ burning: [0, 1, 2], light: [[50, 3]], out: [[300, 0]] }, /after the Waylamp has caught in frame 50/); says({ gusts: [4] }, /unknown word "gusts"/);
  assert.equal(HOLD, Number(/STORM = \{\s*hold: ([\d.]+)/.exec(await readFile(join(REPO, "src/sim/tuning.ts"), "utf8"))[1]), "the game has another hold than the rig");
});

await check("a split shows each pane its own part of one picture", () => {
  const colors = [40, 90, 140, 190].map(plain), out = new Splitter({ panes: ["a", "b", "c", "d"] }, size).draw(colors, 0, Buffer.alloc(bytes)), at = (x, y) => out[(y * size[0] + x) * 4];
  assert.deepEqual([at(10, 10), at(310, 10), at(10, 170), at(310, 170), at(160, 90)], [40, 90, 140, 190, 16]);
});
await check("four whole pictures open out of one: it fills the picture first, shrinks without a jump and ends in its own quarter", () => {
  const colors = [40, 90, 140, 190].map(plain), split = new Splitter({ panes: ["a", "b", "c", "d"], fit: "whole", open: 30, first: "b", ease: "linear" }, size), share = (step) => { const out = split.draw(colors, step, Buffer.alloc(bytes)); let n = 0; for (let i = 0; i < bytes; i += 4) if (out[i] === 90) n += 4 / bytes; return n; }, all = Array.from({ length: 34 }, (_, f) => share(f));
  assert.ok(all[0] > 0.9 && all[33] > 0.2 && all[33] < 0.26, `it goes from ${all[0]} to ${all[33]}`); for (let f = 1; f < 34; f++) assert.ok(all[f] <= all[f - 1] + 1e-9 && all[f - 1] - all[f] < 0.08, `a jump at ${f}`);
  assert.throws(() => new Splitter({ panes: ["a", "b", "c", "d"], fit: "whole", first: "e" }, size), /no pane/);
});
await check("slanted strips slide in, stand, and slide out again until the first look fills the picture, without a jump", () => {
  const colors = [40, 90, 140, 190].map(plain), strips = new Splitter({ panes: ["a", "b", "c", "d"], layout: "slants", open: 24, shut: { at: 60, over: 26 } }, size), share = (step) => { const out = strips.draw(colors, step, Buffer.alloc(bytes)), own = [40, 90, 140, 190].map(() => 0); for (let i = 0; i < bytes; i += 4) { const k = [40, 90, 140, 190].indexOf(out[i]); if (k >= 0) own[k] += 4 / bytes; } return own; };
  const all = Array.from({ length: 90 }, (_, f) => share(f)), stands = all[50];
  assert.ok(stands.every((v) => Math.abs(v - 0.25) < 0.03), `the strips are not alike: ${stands}`); alike(all[59], stands); assert.ok(all[60][0] > stands[0] || all[60][3] < stands[3] - 0.005, "nothing moves on the stroke itself");
  assert.ok(all[85][0] > 0.99999 && all[89][0] > 0.99999, "a line is left over"); for (let f = 61; f < 90; f++) assert.ok(all[f][0] >= all[f - 1][0] - 1e-9, "a strip comes back");
  assert.throws(() => new Splitter({ panes: ["a", "b", "c", "d"], layout: "quarters", shut: { at: 60, over: 20 } }, size), /shut/); assert.throws(() => new Splitter({ panes: ["a", "b"], layout: "slants", open: 24, shut: { at: 10, over: 20 } }, size), /shut/);
});
await check("columns with fit each show the same part of the picture, and nothing jumps while they come in", () => {
  const [w, h] = size, ramp = Buffer.alloc(bytes, 255), hero = 0.4; for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) ramp[j] = ramp[j + 1] = ramp[j + 2] = Math.round((x / w) * 250);
  const split = new Splitter({ panes: ["a", "b", "c", "d"], layout: "columns", fit: "each", hero, open: 20 }, size), row = (step) => { const out = split.draw([ramp, ramp, ramp, ramp], step, Buffer.alloc(bytes)); return Array.from({ length: w }, (_, x) => out[(h / 2) * w * 4 + x * 4]); };
  const stands = row(60); for (let i = 0; i < 4; i++) near(stands[Math.round((w * (i + 0.5)) / 4)], hero * 250, 2.5, `the middle of column ${i}`);
  for (let f = 1; f < 40; f++) assert.ok(Math.abs(row(f)[4] - row(f - 1)[4]) < 45, `a jump at ${f}`);
  assert.throws(() => new Splitter({ panes: ["a", "b", "c", "d"], fit: "each" }, size), /no fit/);
});
await check("a scout's sheet shows two, three and four styles from left to right, each whole", () => {
  for (const n of [1, 2, 3, 4]) {
    const { size: whole, data } = sheet(Array.from({ length: n }, (_, i) => plain(40 + i * 50)), size), at = (x, y) => data[(Math.floor(y) * whole[0] + Math.floor(x)) * 4];
    assert.equal(data.length, whole[0] * whole[1] * 4);
    if (n > 1) places(n, size).at.forEach(([x, y, w, h], i) => { near(w / h, size[0] / size[1], 0.03, "shape"); for (const [u, v] of [[0.02, 0.02], [0.5, 0.5], [0.97, 0.97]]) assert.equal(at(x + u * w, y + v * h), 40 + i * 50, `picture ${i} of ${n}`); });
    else assert.equal(at(100, 100), 40);
  }
});
await check("a take whose styles paint fewer pixels than the film has is refused", () => {
  fullSize({ width: 1920, height: 1080 }, {}, [1920, 1080]); fullSize({ width: 1920, height: 1080 }, { super: 2 }, [960, 540]);
  assert.throws(() => fullSize({ width: 1344, height: 756 }, {}, [1920, 1080]), /1344x756 instead of 1920x1080/);
});
await check("a phone shows its interface equally large in a draft and in the final film", () => {
  const phone = { device: { size: [640, 360], touch: true } };
  assert.deepEqual(screenOf(phone, [960, 540]), { size: [640, 360], ratio: 1.5, touch: true }); assert.deepEqual(screenOf(phone, [1920, 1080]), { size: [640, 360], ratio: 3, touch: true }); assert.deepEqual(screenOf({ super: 2 }, [960, 540]), { size: [960, 540], ratio: 2 });
  assert.throws(() => screenOf({ device: { size: [390, 844] } }, [1920, 1080]), /another shape/);
});
await check("the final shoot asks for every frame and look that the cut shows, and for no take that does not fit", async () => {
  const { default: trailer } = await import("./films/trailer.mjs"), shots = Object.fromEntries(Object.entries(trailer.shots).map(([k, s]) => [k, readShot(k, s)])), film = { ...trailer, shots }, line = layOut(film), need = wanted(film, line);
  for (let f = 0; f < line.frames; f++) { const { now, before } = standsAt(line, f); for (const p of [now, before]) if (p) { const n = need.get(p.clip.shot), at = sourceFrame(p, f); assert.ok(at < n.to && p.keys.every((k) => n.keys.includes(k)), `frame ${f} needs frame ${at} of ${p.clip.shot} in ${p.keys}`); } }
  for (const [shot, style] of Object.values(trailer.desk?.takes ?? {})) assert.ok(need.get(shot).keys.includes(style) && need.get(shot).to >= trailer.desk.frames, shot);
  for (const [name, n] of need) { assert.ok(n.to <= shots[name].frames && n.looks.length >= 2 && n.looks.every((l) => l.keys.length && l.frame < n.to), name); }
  const [one, n] = [...need][0], card = { print: "p", from: 0, size: [1920, 1080], spec: JSON.parse(JSON.stringify(shots[one])), streams: Object.fromEntries(n.keys.map((k) => [k, { frames: n.to }])) }, ok = (c) => !misfit({ ...card, ...c }, shots[one], { print: "p", size: [1920, 1080], need: n });
  assert.ok(ok({}) && ok({ spec: { ...card.spec, about: "told otherwise" } })); assert.ok(![{ print: "q" }, { size: [960, 540] }, { streams: {} }, { spec: { ...card.spec, seed: 1 } }, { streams: Object.fromEntries(n.keys.map((k) => [k, { frames: n.to - 1 }])) }].some(ok), "a take that does not fit is kept");
  // What a second film borrows is recorded once, with the looks and the frames of both. Another size is another take.
  const part = (home, own, cut) => { const f = { home, name: home, size: [320, 180], shots: { s: readShot("s", { frames: 90, camera: { path: [[0, 60, 0], [0, 60, -9]], look: [[0, 60, -40]] } }) }, cut, ...own }; return { film: f, line: layOut(f) }; };
  const jobs = jobsOf([part("a", {}, [{ shot: "s", frames: 40, looks: [{ at: 0, style: "pixel" }] }]), part("b", { borrow: ["a"] }, [{ shot: "s", frames: 60, looks: [{ at: 0, style: "real" }] }]), part("c", { borrow: ["a"], size: [180, 320] }, [{ shot: "s", frames: 60, looks: [{ at: 0, style: "real" }] }])]);
  alike(jobs.map((j) => [j.id, j.keys, j.to]), [["a/s", ["pixel", "real"], 72], ["c/s", ["real"], 72]]);
  // A block may break some frames beside its place in the cut: the nearest one is meant. Far away it is another one.
  assert.equal(nearest([12, 32, 70], 40), 32); assert.equal(nearest([12, 70], 40), null); assert.equal(nearest([], 0), null);
  const blow = layOut(part("d", {}, [{ shot: "s", from: 5, frames: 60, looks: [{ at: 0, style: "real" }], impacts: [{ at: 20 }] }]).film); alike(wanted({ shots: { s: readShot("s", { frames: 90, camera: { path: [[0, 60, 0], [0, 60, -9]], look: [[0, 60, -40]] } }) } }, blow).get("s").blows, [25]);
});
await check("a shot with the words of the game on it is taken once for every language, all others once", async () => {
  const lens = { camera: { path: [[0, 60, 0], [0, 60, -9]], look: [[0, 60, -40]] }, frames: 140, styles: ["real"] }, land = readShot("land", lens), page = readShot("page", { ...lens, ui: true }), looks = [{ at: 0, style: "real" }];
  alike(tongues(land, ["en", "fr", "none"]), ["en"]); alike(tongues(page, ["en", "fr", "none"]), ["en", "fr"]); alike(tongues(page, ["fr"]), ["fr"]); alike(tongues(page, ["none"]), ["en"]); alike(tongues(land, ["fr"]), ["en"]);
  assert.equal(takeName("page"), "page"); assert.equal(takeName("page", "fr"), "page~fr");
  // A take of old names no language and is English. A shot without the interface does not ask.
  const card = (shot, more) => ({ print: "p", size: [320, 180], from: 0, spec: JSON.parse(JSON.stringify(shot)), streams: { real: { frames: 140 } }, ...more }), fits = (c, shot, lang) => misfit(c, shot, { size: [320, 180], lang });
  assert.equal(fits(card(page), page, "en"), null); assert.equal(fits(card(page), page), null); assert.equal(fits(card(page, { lang: "fr" }), page, "fr"), null); assert.equal(fits(card(land), land, "fr"), null);
  assert.match(fits(card(page), page, "fr"), /"en" instead of "fr"/); assert.match(fits(card(page, { lang: "fr" }), page, "en"), /"fr" instead of "en"/);
  const film = { home: "f", name: "f", size: [320, 180], shots: { land, page }, cut: [{ shot: "land", frames: 100, looks }, { shot: "page", frames: 100, looks }], words: [{ line: "craft", at: 105, until: 155, x: 0.17, fr: { x: 0.15 } }] }, line = layOut(film), ids = (langs, names) => jobsOf([{ film, line }], names, langs).map((j) => `${j.id} ${j.take} ${j.lang}`);
  alike(ids(["en", "fr", "none"]), ["land land en", "page page en", "page~fr page~fr fr"]); alike(ids(undefined), ["land land en", "page page en"]); alike(ids(["en", "fr"], ["page"]), ["page page en", "page~fr page~fr fr"]);
  // The cut: a piece of the land is one file for all, one with the interface is another in French even where no word of the film stands.
  const folder = await mkdtemp(join(tmpdir(), "tongues-")); try {
    for (const [name, c] of [["land", card(land)], ["page", card(page)], ["page~fr", card(page, { lang: "fr" })]]) { await mkdir(join(folder, name)); await writeFile(join(folder, name, "take.json"), JSON.stringify(c)); }
    const plan = await planPieces({ film: { ...film, words: [] }, line, work: folder, langs: ["en", "fr", "none"], folderOf: (shot, take, lang) => join(folder, takeName(shot, tongues(film.shots[shot], [lang])[0])) }), own = (p) => new Set(Object.values(p.files)).size;
    alike(plan.map((p) => [p.from, p.to, own(p)]), [[0, 100, 1], [100, 200, 2]]); assert.equal(plan[1].files.en, plan[1].files.none);
  } finally { await rm(folder, { recursive: true, force: true }); }
  // Only the French word is moved, and the English one does not know of it.
  const [en, fr] = LANGUAGES.map((l) => new Words(film.words, l, film.size).words[0]); assert.equal(en.x, 0.17); assert.equal(fr.x, 0.15); assert.ok(!("fr" in en) && !("fr" in fr));
});
await check("the titles in the portrait film have room above the browser invitation in English and French", async () => {
  const { default: film } = await import("./films/afterlight-tall.mjs");
  for (const lang of LANGUAGES) {
    const { words } = new Words(film.words, lang, film.size);
    const rows = (line) => {
      const w = words.find((word) => word.line === line);
      assert.equal(w.place, "high");
      return rowsOf(LINES[line][lang], 0.03 * w.size * film.size[1] / 38, film.size, w.wide).rows;
    };
    assert.equal(rows("play").length, 1, lang);
    // A second English row would run into the invitation. The French block sits further down.
    assert.equal(rows("browser").length, lang === "en" ? 1 : 2, lang);
  }
});
await check("every line of the tall teaser is whole for a second for every 15 letters, in both languages", async () => {
  const { default: tall } = await import("./films/teaser-tall.mjs");
  tall.words.forEach((w, i) => { const whole = w.until - 12 - (w.at + w.lay - 1) + 1; for (const l of LANGUAGES) assert.ok(whole >= (LINES[w.line][l].replaceAll(" ", "").length / 15) * 60, `"${LINES[w.line][l]}" is whole for ${whole} frames`); assert.ok(!i || w.at >= tall.words[i - 1].until, `"${w.line}" begins before the line in front of it has left`); });
});
await check("a film films the project the rig stands in, unless it was told another game", () => {
  assert.equal(sourceOf({}), REPO); assert.equal(sourceOf({ source: "/a", told: true }, true), "/a"); assert.equal(sourceOf({ source: "/a", told: false }), REPO); assert.equal(sourceOf({ source: "/a" }), "/a"); assert.equal(sourceOf({ source: "/a" }, true), REPO);
});
await check("the pieces of a film cover every frame once, are cut where a shot begins, and the devices are one piece", () => {
  const at = [0, 200, 240, 900], line = { frames: 1500, pictures: at.map((a) => ({ at: a })) }, all = pieces(line, { at: 300, frames: 500 });
  assert.equal(all[0][0], 0); assert.equal(all.at(-1)[1], 1500); all.forEach(([from, to], i) => { assert.ok(to > from && (!i || from === all[i - 1][1])); assert.ok(from === 300 ? to === 800 : to - from <= 240); }); assert.ok(all.some(([f]) => f === 200) && all.some(([f]) => f === 900) && !all.some(([f]) => f === 240));
});
await check("a place that looks as in the draft is told from one with something new in it", () => {
  const [w, h] = size, land = Buffer.alloc(bytes, 255), other = Buffer.alloc(bytes); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { land[i] = 60 + (x * 120) / w; land[i + 1] = 80 + (y * 90) / h; land[i + 2] = (x >> 4) % 2 ? 90 : 120; }
  assert.deepEqual(apart(land, land, size), { all: 0, worst: 0 });
  for (let i = 0; i < bytes; i++) other[i] = Math.min(255, land[i] * 1.03); assert.ok(apart(land, other, size).worst < FITS, "light that has not quite settled is taken for a change");
  land.copy(other); for (let y = h >> 2; y < h >> 1; y++) for (let x = w >> 2; x < (w * 2) / 5; x++) other.fill(210, (y * w + x) * 4, (y * w + x) * 4 + 3); assert.ok(apart(land, other, size).worst > FITS, "a new creature is not seen");
  assert.ok(blind(plain(50), size) && !blind(land, size));
});
await check("the final shoot goes on when a painter has changed the light, and stops for a block, a lost maker and a missing creature", () => {
  const size = [640, 360], [w, h] = size, camera = { x: 0, y: 1.5, z: 6, yaw: 0, pitch: 0, fov: 60 }, crab = { id: 7, kind: "chicken", x: 1.6, y: 0, z: 1, yaw: 0 }, maker = { id: 1, kind: "maker", name: "Mira", x: -1, y: 0, z: 1, yaw: 0 };
  /** A land of stripes with everybody of a list as a chequered body before it. */
  const picture = (who, paint = (v) => v) => {
    const p = Buffer.alloc(w * h * 4, 255), dot = (x, y, v) => { for (let k = 0; k < 3; k++) p[(y * w + x) * 4 + k] = Math.max(0, Math.min(255, paint(v, k, y))); };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) dot(x, y, 90 + 40 * Math.sin(x / 5) * Math.cos(y / 7));
    for (const a of who) { const [u, v, d] = project([a.x, a.y + (a.kind === "maker" ? 1.1 : 0.35), a.z], camera, size), one = h / 2 / Math.tan(Math.PI / 6) / d, tall = a.kind === "maker" ? 1.1 : 0.35; for (let y = Math.floor(v - tall * one); y < v + tall * one; y++) for (let x = Math.floor(u - 0.6 * one); x < u + 0.6 * one; x++) if (x >= 0 && x < w && y >= 0 && y < h) dot(x, y, ((x >> 3) + (y >> 3)) % 2 ? 200 : 60); }
    return p;
  };
  const scene = (who, drawn = who, paint) => ({ pixels: picture(drawn, paint), camera, actors: who }), draft = scene([maker, crab]);
  const dusk = scene([maker, crab], undefined, (v, k, y) => v * [0.8, 0.6, 0.55][k] + (y * 40) / h);
  assert.ok(apart(draft.pixels, dusk.pixels, size).worst > FITS); assert.deepEqual(flaws(draft, dusk, size), [], "another light is taken for a fault");
  assert.match(flaws(draft, scene([maker]), size).join(), /chicken is not in the picture/);
  assert.match(flaws(draft, scene([maker, crab], [maker]), size).join(), /chicken cannot be made out/, "a creature that is there and not drawn is not missed");
  assert.match(flaws(draft, scene([{ ...maker, x: -30 }, crab]), size).join(), /Mira is not in the picture/);
  const wall = scene([maker, crab]); for (let y = 0; y < h; y++) for (let x = 0; x < w * 0.35; x++) wall.pixels.fill(70 + ((x >> 5) % 2) * 9, (y * w + x) * 4, (y * w + x) * 4 + 3);
  assert.ok(shapeLost(draft.pixels, wall.pixels, size) > 0.3); assert.match(flaws(draft, wall, size).join(), /% of the picture show something else/, "a block before the lens is not seen");
  // Other clouds cover as much of the picture as that wall, but the land below the horizon is the same.
  const clouds = scene([maker, crab]); for (let y = 0; y < h * 0.3; y++) for (let x = 0; x < w; x++) clouds.pixels.fill((x >> 4) % 2 ? 190 : 120, (y * w + x) * 4, (y * w + x) * 4 + 3);
  assert.equal(horizon(camera, size), h / 2); assert.ok(shapeLost(draft.pixels, clouds.pixels, size) > 0.2); assert.deepEqual(flaws(draft, clouds, size), [], "a new sky is taken for a fault");
});
await check("the file for a store has room for its picture and its sound", () => { const v = room(128.867); assert.ok(v > 2.4e6 && ((v + STORE.audio) * 128.867) / 8 / 1048576 < STORE.most - 1); assert.equal(room(9), STORE.video); assert.throws(() => room(3000), /do not fit/); });
await check("a PNG comes back as it was", () => { const p = Buffer.alloc(bytes); for (let i = 0; i < bytes; i++) p[i] = i % 4 === 3 ? 255 : (i * 31) % 251; const back = readPng(writePng(p, size)); assert.deepEqual([back.width, back.height], size); assert.ok(back.data.equals(p)); });

await check("a camera that follows somebody is in step with them in frame 0, after any lead", () => {
  const pace = 0.1, at = (f) => [0, 60, f * pace], lag = (follow, first, f) => { const it = new Follower(follow); it.to(-Infinity, at(first)); let gone; for (let n = first; n <= f; n++) { it.to(n, at(n)); gone = it.to(n, at(n)); } return at(f)[2] - at(first)[2] - gone[2]; };
  for (const follow of [{}, { soft: 0.001, rise: 0.001 }, { soft: 0.3 }]) near(lag(follow, -120, 0), lag(follow, -120, 60), 0.02 * pace * 60 * 0.3, `soft ${follow.soft}`);
  // Without a lead there is nothing to make up for: the camera begins where it was put.
  assert.deepEqual(new Follower().to(0, [5, 60, 5]), [0, 0, 0]); assert.equal(new Follower().to(0, null), null);
});
/** The rig's own hands and performers. Of the game they only need a few names. */
async function actors() {
  const { build } = await import("esbuild"), game = { name: "game", setup(b) { b.onResolve({ filter: /src\// }, (a) => ({ path: a.path, namespace: "game" })); b.onLoad({ filter: /.*/, namespace: "game" }, () => ({ contents: "export const BLOCK = { air: 0, stone: 1 }, blockDef = () => ({}), makeState = (id) => id, BODY = { eye: 1.62 }, RIDER = { seat: 1.15 };" })); } };
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("./page/actors.js", import.meta.url))], bundle: true, format: "esm", write: false, plugins: [game], logLevel: "error" });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
}
/** A land for the checks: stone up to a height, and a maker who walks as they are told. */
async function toyLand(height) {
  class World {
    constructor() { this.edits = new Map(); this.spawn = { x: 0, y: 60, z: 0 }; this.waylamps = []; }
    load() {} top(x, z) { return height(Math.floor(x), Math.floor(z)); } regionAt() { return "toyland"; }
    get(x, y, z) { return this.edits.get(`${x},${y},${z}`) ?? (y <= height(x, z) ? 1 : 0); }
    setBlock(x, y, z, state) { const key = `${x},${y},${z}`; if (state === (y <= height(x, z) ? 1 : 0)) this.edits.delete(key); else this.edits.set(key, state); return true; }
    raycast(x, y, z, dx, dy, dz, far) { for (let t = 0; t < far; t += 0.1) { const state = this.get(Math.floor(x + dx * t), Math.floor(y + dy * t), Math.floor(z + dz * t)); if (state) return { state, distance: t }; } return null; }
  }
  class Sim {
    constructor({ world }) { this.world = world; this.tick = 0; this.creatures = []; this.player = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0, slots: [], ground: true }; }
    setBlock(x, y, z, state) { this.world.setBlock(x, y, z, state); }
    step({ moveX, moveZ, yaw }) { const p = this.player; this.tick++; Object.assign(p, { px: p.x, py: p.y, pz: p.z }); p.x += (Math.cos(yaw) * moveX - Math.sin(yaw) * moveZ) / 12; p.z += (-Math.sin(yaw) * moveX - Math.cos(yaw) * moveZ) / 12; }
    view(a) { const { player: p } = this; return { actors: [{ id: 0, kind: "maker", x: p.px + (p.x - p.px) * a, y: p.py + (p.y - p.py) * a, z: p.pz + (p.z - p.pz) * a }], sunDir: { x: 0, y: 0.6, z: -0.8 } }; }
  }
  return { World, Sim, blockDef: (state) => (state ? { name: "Stone", shape: "cube" } : { name: "Air", shape: "cube" }), DAY_TICKS: 72000, sunDirection: (t) => ({ x: t < 0.25 ? -0.8 : 0.8, y: 0.6, z: 0 }), ...(await actors()) };
}
await check("nothing that the page loads needs Node", async () => {
  const seen = new Set(), walk = async (file, from) => {
    if (seen.has(file.pathname)) return;
    seen.add(file.pathname);
    for (const [, what] of (await readFile(file, "utf8")).matchAll(/^\s*(?:import|export)\s[^;]*?from\s+"([^"]+)"/gm)) { assert.ok(!what.startsWith("node:"), `${from} loads ${what} by way of ${file.pathname.split("/").at(-1)}`); if (what.startsWith(".") && /\/film\//.test(new URL(what, file).pathname)) await walk(new URL(what, file), from); }
  };
  for (const name of await readdir(new URL("./page/", import.meta.url))) if (name.endsWith(".js")) { seen.clear(); await walk(new URL(`./page/${name}`, import.meta.url), name); }
});
await check("a rehearsal tells what a place lacks: way, sight, room, light, sky, distance and a calm lens, and leaves the land as it was", async () => {
  const { rehearse } = await import("./lib/rehearse.mjs"), { readShot } = await import("./lib/shot.mjs"), land = await toyLand(() => 20);
  // Somebody walks ahead of the lens towards the name, over a plain.
  const told = (more = {}, blocks = []) => {
    const world = new land.World(), shot = readShot("toy", {
      frames: 120, time: 0.1, lead: 0.5, preroll: 0, camera: { path: [[0, 32.4, 0], [0, 32.4, 10]], look: [[0, 30, 30], [0, 30, 40]] }, maker: { at: [0, 28, 8], look: [180, 0], do: [{ at: -1, move: [0, 1] }] }, blocks,
      title: { at: [0, 30, 40], yaw: 180, width: 20, on: 0, by: "gather", over: 12 }, needs: [{ what: "free", by: 1 }, { what: "see", tall: 0.05 }, { what: "letters" }, { what: "light", least: 0.5 }, { what: "sky", least: 0.3, most: 0.7 }, { what: "far", least: 20 }, { what: "turn", most: 60 }], ...more,
    }), place = rehearse(land, shot, { world });
    assert.equal(world.edits.size, 0, "the land keeps blocks of the shot"); assert.equal(place.rows.size, 120);
    return { missing: place.report().filter((r) => !r.ok).map((r) => r.what), lines: place.report() };
  };
  const stone = (a, b, more) => ({ fill: [a, b], block: "stone", ...more });
  alike(told().missing, []);
  // Whatever stands in the way may hide the sky or the distance as well, so every case asks for its own need only.
  const lacks = (what, ...way) => { const { missing } = told(...way); assert.ok(missing.includes(what), `${what} is not missed, only ${missing}`); };
  lacks("free", {}, [stone([-1, 33, 4], [1, 33, 4])]);
  lacks("see", {}, [stone([-1, 26, 16], [1, 31, 16], { at: 0.5 })]);
  // Right behind the letters: it hides nothing, but takes their room. Then before the letters, not in them.
  lacks("letters", {}, [stone([-9, 26, 41], [-6, 44, 41])]);
  alike(told({}, [stone([-9, 26, 41], [-6, 44, 41]), { fill: [[-9, 26, 41], [-6, 44, 41]], block: "air", at: 0 }]).missing, [], "what is cleared away in time");
  lacks("letters", {}, [stone([4, 26, 34], [6, 44, 34])]);
  lacks("light", { title: { at: [0, 30, 40], yaw: 0, width: 20, on: 0, by: "gather", over: 12 } });
  lacks("sky", {}, [stone([-60, 21, 90], [60, 60, 90])]);
  lacks("far", {}, [stone([-60, 26, 14], [60, 26, 30], { at: 1 })]);
  lacks("turn", { camera: { path: [[0, 32.4, 0], [0, 32.4, 10]], look: [[0, 30, 30], [0, 30, 40], [9, 30, 40], [0, 30, 41]], lookTimes: [0, 0.8, 1, 1.9] } });
  assert.match(told({}, [stone([-1, 33, 4], [1, 33, 4])]).lines[0].text, /Stone is 0\.\d+ blocks from the lens in frame \d+/);
  assert.throws(() => readShot("toy", { frames: 10, camera: { path: [[0, 9, 0]], turn: {} }, needs: [{ what: "room" }, { what: "see", tal: 1 }, { what: "sky", to: 10 }, { what: "letters" }] }), /`what` is one of[\s\S]*unknown word "tal"[\s\S]*not in the shot[\s\S]*has no title/);
});
await check("the letters of a rehearsal are the ones of the game, and hide whoever is behind them, but not in the hole of an O", async () => {
  const { lettering, rehearse } = await import("./lib/rehearse.mjs"), { linesOf, screenOf } = await import("./lib/letters.mjs"), { SHAPE } = await import("./lib/title.mjs"), { readShot } = await import("./lib/shot.mjs"), scratch = await mkdtemp(join(tmpdir(), "oc-letters-"));
  try {
    const letters = await lettering({ root: REPO, scratch }), [[a, b, c, d], [e, f, g, h]] = [true, false].map((small) => bounds(letters(small)));
    near((d - c) / (b - a), SHAPE.tall, 2e-3, "height with the small line"); near((h - g) / (f - e), SHAPE.plain, 2e-3, "height without it");
    // For an upright picture the second word stands large under the first, in its middle; their dark edges may meet, their cords do not.
    const low = letters("under"), [l, r, u, v] = bounds(low), first = low.slice(0, letters(false).length), second = low.slice(first.length), [m, n, , top] = bounds(second);
    near((v - u) / (r - l), SHAPE.under, 2e-3, "height with the second word below"); near(m + n, l + r, 6, "the middle of the second word"); assert.ok((n - m) / (r - l) > 0.65 && top <= bounds(first)[2] + 4, "the second word is small, or its cord runs into the first");
  } finally { await rm(scratch, { recursive: true, force: true }); }
  // An arc and a curve against what they are: a circle round 0 0, and a line of four points in a row.
  for (const way of ["M10 0A10 10 0 0 1 0 10", "M10 0A10 10 0 1 0 0 10", "M10 0a10 10 0 1 1-20 0a10 10 0 0 1 20 0"]) for (const [x, y] of linesOf(way)[0]) near(Math.hypot(x, y), 10, 1e-6, way);
  for (const [x, y] of linesOf("m0 0c1 1 2 2 3 3s2 2 3 3")[0]) near(x, y, 1e-9, "a straight curve");
  assert.throws(() => linesOf("M0 0Q1 1 2 2"), /does not know/);
  const O = blocksOf(linesOf("M28 5C11 5 1 17 1 35s10 30 27 30 27-12 27-30S45 5 28 5Z")), title = { at: [0, 30, 20], yaw: 180, width: 9 }, tall = (9 * (bounds(O)[3] - bounds(O)[2])) / (bounds(O)[1] - bounds(O)[0]), screen = screenOf(title, O), lens = { x: 0, y: 30 + tall / 2, z: 0 }, behind = (x, y, z = 21) => screen(lens, [x, 30 + tall / 2 + y, z]);
  alike([behind(0, 0), behind(3.6, 0), behind(-3.6, 0), behind(0, 3.8), behind(0, -3.8), behind(3.6, 0, 12), behind(9, 0), behind(0, 9)], [false, true, true, true, true, false, false, false]);
  // Somebody stands still behind it, once in the hole and once behind the rim.
  const land = { ...(await toyLand(() => 20)), letters: () => O }, sight = (x) => rehearse(land, readShot("toy", { frames: 40, time: 0.1, lead: 0, preroll: 0, camera: { path: [[0, 34, 0]], look: [[0, 34, 20]] }, maker: { at: [x, 33, 22], look: [180, 0], do: [] }, title: { ...title, on: 0, by: "gather", over: 12 }, needs: [{ what: "see", tall: 0.02 }] })).report()[0];
  assert.ok(sight(0).ok, sight(0).text); assert.ok(!sight(3.9).ok && /lost in frames 12 to 39 \(the letters\)/.test(sight(3.9).text), sight(3.9).text);
  // One stone in a stroke of the lettering is too small for the share of the name, but it makes another letter of it. In the hole of the O it does no harm.
  const swallowed = (x) => rehearse(land, readShot("toy", { frames: 40, time: 0.1, lead: 0, preroll: 0, camera: { path: [[0, 48, -20]], look: [[0, 48, 20]] }, title: { ...title, width: 36, on: 0, by: "gather", over: 12 }, blocks: [{ put: [x, 48, 20], block: "stone" }], needs: [{ what: "letters", most: 1 }] })).report()[0];
  assert.ok(swallowed(0).ok, swallowed(0).text); assert.ok(!swallowed(16).ok && /takes the room/.test(swallowed(16).text), swallowed(16).text);
});
await check("a thing that melts into what is around it is told, look by look", async () => {
  const { Place } = await import("./lib/needs.mjs"), size = [320, 180], needs = [{ what: "apart", pairs: [[[0, 0, -10], [3, 0, -10]], [[0, 1, -10], [3, 1, -10]], [[0, -1, -10], [3, -1, -10]]], least: 0.16 }], camera = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 60 };
  const picture = (thing, land) => { const out = Buffer.alloc(size[0] * size[1] * 4, 255); for (let i = 0; i < size[0] * size[1]; i++) { const c = Math.abs((i % size[0]) - 160) < 20 ? thing : land; for (let k = 0; k < 3; k++) out[i * 4 + k] = c[k]; } return out; };
  const seen = (pictures) => { const place = new Place({ frames: 10, needs }, { world: null, blockDef: null }); place.look(4, camera, []); for (const [style, thing, land] of pictures) place.paint(style, 4, picture(thing, land), size); return place.report(); };
  alike(seen([]), []);
  assert.ok(seen([["toon", [240, 230, 200], [60, 90, 60]], ["real", [200, 195, 185], [50, 70, 50]]])[0].ok);
  const [dark] = seen([["toon", [240, 230, 200], [60, 90, 60]], ["real", [62, 70, 55], [50, 70, 50]]]);
  assert.ok(!dark.ok && /in real in frame 4/.test(dark.text), dark.text);
});
await check("a coat that drowns in the land behind is told, with how sure that is, and no place is called fit before somebody has looked", async () => {
  const { COAT, Place, standsOut } = await import("./lib/needs.mjs"), { inPictures, verdict } = await import("./lib/places.mjs"), size = [320, 180], camera = { x: 0, y: 1.2, z: 0, yaw: 0, pitch: 0, fov: 60 }, maker = { kind: "maker", x: 0, y: 0, z: -9 };
  // Somebody in one colour, 32 pixels high, before a land in another one, a part of which may have a third.
  const picture = (coat, land, some = land, share = 0) => { const out = Buffer.alloc(size[0] * size[1] * 4, 255); for (let v = 0; v < size[1]; v++) for (let u = 0; u < size[0]; u++) { const c = Math.abs(u - 160) < 4 && v > 77 && v < 111 ? coat : (u * 7 + v * 13) % 100 < share * 100 ? some : land; for (let k = 0; k < 3; k++) out[(v * size[0] + u) * 4 + k] = c[k]; } return out; };
  const coat = [231, 156, 38], far = (...land) => standsOut(picture(coat, ...land), size, camera, maker);
  // As bright as the coat, but grey, green or blue: found. A little darker or paler, but orange: lost. So is one before a wood with orange in half of its leaves.
  for (const land of [[165, 168, 170], [120, 175, 110], [90, 130, 190], [60, 62, 70]]) assert.ok(far(land) > COAT.least + COAT.unsure, `${land}: ${far(land)}`);
  for (const land of [[210, 135, 50], [235, 175, 95], [200, 128, 30]]) assert.ok(far(land) < COAT.least - COAT.unsure, `${land}: ${far(land)}`);
  assert.ok(far([60, 100, 60], [215, 125, 40], 0.5) < COAT.least); assert.ok(far([60, 100, 60], [215, 125, 40], 0.08) > COAT.least); assert.equal(standsOut(picture(coat, coat), size, camera, { ...maker, z: -60 }), null);
  const shot = { frames: 40, needs: [{ what: "apart", who: "maker", from: 10, to: 30 }] }, air = { get: () => 0, raycast: () => null, blockDef: () => ({}) }, look = (hidden = () => false) => { const place = new Place(shot, { world: { ...air, raycast: () => (hidden() ? { state: 1 } : null) }, blockDef: () => ({ name: "Rock" }) }); for (let f = 0; f < 40; f++) { place.frame = f; place.look(f, camera, [maker]); } return place; };
  const seen = look(), found = { place: {}, seen, report: seen.report(), miss: 0 }; alike(seen.telling(5), [10, 15, 20, 25, 30]); alike(look(() => true).telling(), []);
  assert.match(verdict(found), /nobody has looked/);
  const taken = [], eyes = (land) => (made, frames, see) => { taken.push(...frames); for (const f of frames) for (const style of ["pixel", "toon"]) see(style, f, picture(coat, style === "toon" && f > 25 ? land : [90, 130, 190])); };
  await inPictures(found, () => shot, size, eyes([210, 135, 50])); assert.equal(verdict(found), "1 missing"); assert.ok(taken.length === 8 && /drowns.*in toon in frame 2[67].*Sure, from 8 pictures/.test(found.report[0].text), found.report[0].text);
  const fine = { place: {}, seen: look() }; await inPictures(fine, () => shot, size, eyes([120, 175, 110])); assert.equal(verdict(fine), "has all it needs"); assert.equal(fine.miss, 0);
  assert.throws(() => readShot("x", { frames: 60, camera: { path: [[0, 60, 0]], look: [[0, 60, -9]] }, needs: [{ what: "apart" }] }), /either `pairs` of points or `who`/);
});
await check("a search finds the only valley with room for a shot, looks out of it and not into the rock, and puts the sun before the letters", async () => {
  const { findPlaces, writePlace, asHere } = await import("./lib/places.mjs"), { readShot } = await import("./lib/shot.mjs");
  // Rock everywhere, higher than anybody films, one narrow valley along x, and open land beyond its western end.
  const land = await toyLand((x, z) => (Math.abs(z - 30) < 14 && x > 0 && x < 120 ? 20 : x <= 0 && x > -220 && Math.abs(z - 30) < 150 ? 12 + ((x * x) % 7) : 112));
  const spot = ({ o: [x, y, z], d: [dx, dz] }, s, r, h) => [x + 0.5 + dx * s - dz * r, y + 1 + h, z + 0.5 + dz * s + dx * r], yaw = ([dx, dz]) => (Math.atan2(-dx, -dz) * 180) / Math.PI;
  const shots = (p) => readShot("toy", { frames: 61, seed: 1, time: p.time, lead: 0, preroll: 0, camera: { path: [spot(p, 0, 0, 4), spot(p, 24, 0, 4)], look: [spot(p, 40, 0, 3), spot(p, 64, 0, 3)] }, maker: { at: spot(p, 8, 0, 0), look: [yaw(p.d), 0], do: [{ at: 0, move: [0, 1] }] }, title: { at: spot(p, 40, 0, 1), yaw: yaw(p.d), width: 14, on: 0, by: "gather", over: 6 }, needs: [{ what: "free", by: 0.6 }, { what: "letters" }, { what: "light", least: -1 }] });
  const [best, ...others] = findPlaces(land, { seed: 1, time: 0.1, o: [500, 50, 500], d: [0, 1] }, shots, { near: [66, 30], reach: 60, step: 4 }), { o, d, time } = best.place;
  alike(d, [-1, 0]); assert.ok(o[0] > 0 && o[0] < 120 && Math.abs(o[2] - 30) < 14, writePlace(best.place)); assert.ok(o[1] >= 14 && o[1] < 30, `it stands at ${o[1]}`); assert.ok(best.report.every((r) => r.ok));
  // One looks west there, so the letters face east, and only the evening of this land has its sun there. The film was told in the morning.
  for (const x of [best, ...others]) assert.ok(land.sunDirection(x.place.time).x * x.place.d[0] <= 0, "the sun is behind the letters");
  assert.equal(time, 0.4);
  assert.equal(asHere(best.place).split(",").length, 7); assert.match(writePlace({ ...best.place, time }), /^\{ seed: 1, time: 0\.\d+, o: \[.*\], d: \[-1, 0\] \}$/);
  alike(findPlaces(await toyLand(() => 120), { seed: 1, time: 0.1, o: [0, 0, 0], d: [0, 1] }, shots, { reach: 20 }), []);
});
/** The rules of today's game on a flat land, with the rig's performer in them. */
async function riding() {
  const { build } = await import("esbuild"), entry = `export { Sim } from "./src/sim/index"; export { RIDER } from "./src/sim/creatures/gentle"; export { FakeWorld } from "./tests/sim-fake-world"; export { Performer, groundAt } from "./tools/film/page/actors.js";`;
  const { outputFiles } = await build({ absWorkingDir: REPO, stdin: { contents: entry, resolveDir: REPO, loader: "ts" }, bundle: true, format: "esm", platform: "node", target: "es2022", write: false, logLevel: "error" });
  const game = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`), DEG = 180 / Math.PI, turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  /**
   * A horse on `route` and a maker who comes along, `at` beside it, and climbs on in tick 90 + `phase`. Then they do `then`,
   * and climb off after `off` ticks. Returns what one sees after every tick.
   */
  return Object.assign(function ride({ route, at, then = {}, phase = 0, off = null, by = game.Performer }) {
    const world = new game.FakeWorld(), sim = new game.Sim({ world, mode: "workshop", spawn: { x: 0, y: 41, z: 0 }, waylamps: [] }), p = sim.player, way = (t) => { const [x, z] = route(t); return [0.5 + x, null, 0.5 + z]; }, ON = 90 + phase, times = Array.from({ length: 41 }, (_, i) => i * 0.2);
    const horse = new by({ kind: "horse", friend: true, times, route: times.map(way) }, sim), c = horse.body, floor = game.groundAt(world, 0, 0), before = way((ON - 2) / 60), goes = way(ON / 60 + 0.01).map((q, i) => (i === 1 ? 0 : (q - way(ON / 60)[i]) / 0.01)), camera = new Follower({ soft: 0.001, rise: 0.001 }), seen = [], ahead = Math.atan2(-goes[0], -goes[2]);
    const put = (n) => { const place = (k) => before.map((q, i) => (i === 1 ? floor : q) + at[i] + (goes[i] * (k - ON)) / 60), [a, b] = [place(n), place(n - 1)]; Object.assign(p, { x: a[0], y: a[1], z: a[2], px: b[0], py: b[1], pz: b[2], vx: goes[0], vy: 0, vz: goes[2], peak: a[1], flying: false, ground: at[1] === 0, gliding: false }); };
    sim.placed = true; put(0); let on = null, left = null;
    for (let n = 1; n <= ON + 150 && sim.creatures.includes(c); n++) {
      const d = [c.x - p.x, c.y + 0.9 - p.y - 1.62, c.z - p.z], rides = p.ride === c.id, aims = !rides && n >= ON - 1 && on === null;
      horse.before(); sim.step({ tick: sim.tick + 1, moveX: 0, moveZ: rides ? then.push ?? 1 : 0, yaw: aims ? Math.atan2(-d[0], -d[2]) : ahead + (rides ? then.look ?? 0 : 0), pitch: aims ? Math.atan2(d[1], Math.hypot(d[0], d[2])) : 0, jump: rides && !!then.jump, sprint: false, crouch: off !== null && on !== null && n === on + off, primary: false, secondary: n === ON, slot: 0, flyToggle: false }, []);
      horse.after(n / 60); sim.creatures = sim.creatures.filter((o) => o === c);
      if (on === null && p.ride === c.id) on = n; else if (on !== null && left === null && p.ride !== c.id) left = n;
      if (on === null) put(n);
      const [me, it] = [sim.view(1).actors[0], sim.view(1).actors.find((a) => a.id === c.id)], eye = camera.to(n, [me.x, me.y, me.z]);
      seen.push({ n, horse: [it.x, it.y, it.z], rider: [me.x, me.y, me.z], camera: [...eye], yaw: [it.yaw * DEG], pitch: [it.pitch * DEG], seat: me.y - it.y });
    }
    /** How much one step of something differs from the step before it, at most: what the eye sees as a jerk. In blocks, or in degrees. */
    const round = (k, x) => (k === "yaw" ? turn(x / DEG) * DEG : x), jerk = (k, from, to) => Math.max(...seen.map((_, i) => (i < 2 || seen[i].n < from || seen[i].n > to ? 0 : Math.hypot(...seen[i][k].map((x, j) => round(k, x - seen[i - 1][k][j]) - round(k, seen[i - 1][k][j] - seen[i - 2][k][j]))))));
    return { seen, on, left, jerk };
  }, { Performer: game.Performer, Sim: game.Sim, FakeWorld: game.FakeWorld, SEAT: game.RIDER.seat });
}
await check("one that flies on its route leans evenly from picture to picture, also when the scene runs slower than the film", async () => {
  const { FakeWorld, Performer, Sim } = await riding(), route = Array.from({ length: 13 }, (_, i) => [0.5 - i * 2, 90 + 3 * Math.sin(i * 0.9), 0.5]), times = route.map((_, i) => i * 0.25);
  const shaky = (shown) => {
    const sim = new Sim({ world: new FakeWorld(), mode: "workshop", spawn: { x: 0, y: 41, z: 0 }, waylamps: [] }), wisp = new Performer({ kind: "emberwisp", route, times }, sim), climbs = [];
    for (let time = 0, made = 0, f = 0; f < 180; f++) {
      const need = Math.ceil((time += 0.8873) - 1e-6);
      for (; made < need; made++) { wisp.before(); sim.step({ tick: sim.tick + 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false }, []); wisp.after((made + 1) / 60); sim.creatures = sim.creatures.filter((c) => c === wisp.body); }
      if (shown) wisp.drawn(1 - (need - time)); climbs.push(sim.view(1 - (need - time)).actors.find((a) => a.id === wisp.body.id).vy);
    }
    return Math.max(...climbs.map((v, i) => (i < 12 ? 0 : Math.abs(v - 2 * climbs[i - 1] + climbs[i - 2]))));
  };
  assert.ok(shaky(true) < 0.12, `its climb jolts by ${shaky(true).toFixed(2)} blocks a second from one frame to the next`); assert.ok(shaky(false) > 0.4, `this check does not see a picture that repeats a tick (${shaky(false).toFixed(2)})`);
});
await check("climbing on a horse and off it is no hop and no snap: place, turn and seat, however fast it goes and from wherever they come", async () => {
  const ride = await riding(), { SEAT } = ride, line = (v) => (t) => [0, -v * t];
  const routes = { "walking": line(1.6), "trotting": line(4), "running": line(7), "turning": (t) => [6 * Math.sin(t * 0.7), -6 * (1 - Math.cos(t * 0.7))], "standing": line(1e-4) };
  const ways = { "from its left": [-1.1, 0, 0.1], "from its right": [1.1, 0, -0.2], "from behind": [0.3, 0, 1.4] }, after = { "ahead": {}, "looking away": { look: 2.4, push: 0 } }, worst = {};
  const tell = (k, v, what) => { if (v > (worst[k]?.v ?? 0)) worst[k] = { v, what }; };
  for (const [r, route] of Object.entries(routes)) for (const [w, at] of Object.entries(ways)) for (const [a, then] of Object.entries(after)) for (const phase of [0, 1, 2]) {
    const { seen, on, jerk } = ride({ route, at, then, phase }), what = `${r}, ${w}, ${a}, tick ${phase}:`;
    assert.equal(on, 90 + phase, `${what} nobody climbs on`);
    for (const who of ["horse", "rider", "camera"]) { const j = jerk(who, on - 6, on + 70); tell(who, j, what); assert.ok(j < 0.045, `${what} the ${who} hops by ${j.toFixed(3)} blocks`); }
    for (const how of ["yaw", "pitch"]) { const j = jerk(how, on - 6, on + 70); tell(how, j, what); assert.ok(j < 0.8, `${what} its ${how} snaps by ${j.toFixed(2)} degrees`); }
    const late = seen.filter((s) => s.n >= on && Math.abs(s.seat - SEAT) > 0.1).at(-1).n - on; tell("on its back after", late, what); assert.ok(late <= 45, `${what} the rider sits after ${(late / 60).toFixed(2)} seconds`);
    near(seen.at(-1).seat, SEAT, 0.02, what);
  }
  for (const off of [20, 60, 100]) for (const phase of [0, 1, 2]) for (const [r, route] of Object.entries(routes)) {
    const { left, jerk } = ride({ route, at: ways["from its left"], phase, off }), what = `${r}, off after ${off}, tick ${phase}:`;
    assert.ok(left !== null, `${what} nobody climbs off`);
    for (const who of ["horse", "rider", "camera"]) { const j = jerk(who, left - 2, left + 60); tell(`${who} off`, j, what); assert.ok(j < 0.06, `${what} the ${who} hops by ${j.toFixed(3)} blocks as they part`); }
    const j = jerk("yaw", left - 2, left + 60); tell("yaw off", j, what); assert.ok(j < 0.8, `${what} it snaps round by ${j.toFixed(2)} degrees as they part`);
  }
  if (process.env.TELL) console.log(worst);
  // The same eyes see the fault that was there before: the game sets a rider into the saddle at once.
  const raw = (o) => { o.show = function () { this.real = { mount: {}, rider: {} }; this.went = { mount: [0, 0, 0, 0, 0], rider: [0, 0, 0], rise: 0 }; this.mount = this.rider = [0, 0, 0, 0, 0]; }; };
  class Raw extends ride.Performer { board() { super.board(); raw(this.ease); } }
  const seated = ride({ route: routes.trotting, at: ways["from its left"], by: Raw }); for (const who of ["rider", "camera"]) assert.ok(seated.jerk(who, 85, 160) > 0.15, `this check does not see a ${who} that jumps into the saddle`);
});
await check("whoever treads a glowspring stays in it at their height, and nobody else does", async () => {
  const { build } = await import("esbuild"), entry = `export { Sim } from "./src/sim/index"; export { FakeWorld } from "./tests/sim-fake-world"; export { Hands, blockState } from "./tools/film/page/actors.js";`;
  const { outputFiles } = await build({ absWorkingDir: REPO, stdin: { contents: entry, resolveDir: REPO, loader: "ts" }, bundle: true, format: "esm", platform: "node", target: "es2022", write: false, logLevel: "error" });
  const { Sim, FakeWorld, Hands, blockState } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`), TOP = 63;
  /** Heights of the feet over the water after a fall into it, tick by tick from the splash on. */
  const falls = (moments) => {
    const world = new FakeWorld(), sim = new Sim({ world, mode: "workshop", spawn: { x: 0, y: 41, z: 0 }, waylamps: [] }), p = sim.player, hands = new Hands({ do: moments }, sim), way = []; let wet = false;
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) for (let y = 58; y < TOP; y++) world.setBlock(x, y, z, blockState("glowspring"));
    Object.assign(p, { x: 0.5, y: 72, z: 0.5, px: 0.5, py: 72, pz: 0.5, vx: 0, vy: 0, vz: 0, peak: 72, flying: false, ground: false });
    for (let n = 1; n < 400 && way.length < 150; n++) { sim.step(hands.input(sim.tick + 1, n / 60), []); if ((wet ||= p.liquid === 2)) way.push(p.y - TOP); }
    return way;
  };
  const treads = falls([{ at: 0, tread: TOP - 1 }]), thrown = falls([]);
  assert.equal(treads.length, 150, "nobody fell into the water"); assert.ok(Math.max(...thrown) > 0.3, "the glowspring throws nobody out any more: `tread` is not needed");
  assert.ok(Math.max(...treads.slice(15)) < -0.9, `they rise to ${Math.max(...treads.slice(15)).toFixed(2)}`); assert.ok(treads.slice(-30).every((y) => Math.abs(y + 1) < 0.08), "they do not come to rest at their height");
});
await check("a sky that is solved in every frame flows with a fast clock, and would go in steps without", async () => {
  const { build } = await import("esbuild"), dir = await mkdtemp(join(tmpdir(), "sky-")), file = join(dir, "sky.mjs");
  try {
    const entry = `export { skyOn } from "./tests/render/real-sky"; export { sunDirection } from "./src/sim/clock"; export { DataTexture } from "three/webgpu";`;
    await build({ absWorkingDir: REPO, stdin: { contents: entry, resolveDir: REPO, loader: "ts" }, bundle: true, format: "esm", platform: "node", target: "es2022", outfile: file, logLevel: "error" });
    globalThis.self ??= globalThis;
    const { skyOn, sunDirection, DataTexture } = await import(pathToFileURL(file).href), phase = track([[-1, 0.955], [0, 0.965], [3.2, 1.06]], "linear");
    /** The largest jolt of the light from above, as a share of it, while the sun comes up within three seconds. */
    const jolt = (fresh) => {
      const sky = skyOn(new DataTexture(new Uint8Array(4), 1, 1)), seen = [];
      for (let f = 0; f < 180; f++) { const p = phase(f / 60) % 1; if (fresh) sky.solving = Infinity; sky.update({ dayPhase: p, sunDir: sunDirection(p), hush: 0, dt: 1 / 60, camera: { x: 0, y: 50, z: 0 } }); seen.push(sky.up.value.y); }
      return Math.max(...seen.map((v, i) => (i < 12 ? 0 : Math.abs(v - 2 * seen[i - 1] + seen[i - 2]) / v)));
    };
    assert.ok(jolt(true) < 0.03, `the light jolts by ${jolt(true).toFixed(3)}`); assert.ok(jolt(false) > 0.1, `this check does not see the steps (${jolt(false).toFixed(3)})`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
await check("chips that would vanish in one frame are named before anything is filmed", () => {
  const wall = (z, more = {}) => readShot("x", { frames: 120, camera: { path: [[0.5, 61, 10], [0.5, 61, -10]], ease: "linear", look: [[0.5, 61, -30]] }, blocks: [{ fill: [[-1, 60, 0], [2, 62, 0]], block: "dirt" }, { fill: [[-1, 60, 0], [2, 62, 0]], block: "air", at: z }], ...more });
  // The camera is at the wall after 57 frames of the 120: it bursts a tenth of a second before that, or a whole second.
  const soon = chipsOf("x", wall(0.85)); assert.equal(soon.length, 1); assert.match(soon[0], /flies past 12 blocks that have just burst, in frame 5\d/);
  assert.deepEqual(chipsOf("x", wall(0.1)), []);
  const shots = { x: wall(0.3), y: shot }, cut = (frames) => layOut({ shots, cut: [{ shot: "x", frames }, { shot: "y", frames: 30 }] });
  assert.match(chipsOf("x", shots.x, cut(30))[0], /the cut to y in frame 30 .* 12 broken blocks/); assert.deepEqual(chipsOf("x", shots.x, cut(50)), []);
});
await check("a creature that comes between the lens and the title is named with its frames, and one behind it is not", () => {
  const name = { at: [0, 60, -20], width: 12, on: 0, by: "rise" }, pass = (z, y = 61) => readShot("x", { frames: 120, camera: { path: [[0, 62, 0]], look: [[0, 62, -20]] }, title: name, creatures: [{ kind: "horse", route: [[-14, y, z], [14, y, z]], times: [0, 2] }] });
  const [found, ...more] = hiding(coverOf(pass(-6))); assert.equal(more.length, 0); assert.equal(found.who, "horse");
  assert.ok(found.from > 30 && found.to < 90 && found.to - found.from >= 8 && found.share > 0.08, JSON.stringify(found));
  assert.deepEqual(hiding(coverOf(pass(-24))), []); assert.deepEqual(hiding(coverOf(pass(-6, 72))), []);
  assert.ok(hides(boxOf({ kind: "maker", x: 0, y: 60, z: -5, yaw: 0 }), [0, 61, 0], [0, 61, -9])); assert.ok(!hides(boxOf({ kind: "maker", x: 0, y: 60, z: -5, yaw: 0 }), [0, 61, 0], [0, 61, -3]));
  // The same from a list that the running scene has counted, plants too. Less than three frames, or a title nobody can read, is no news.
  const rows = Array.from({ length: 20 }, (_, frame) => ({ frame, inside: frame < 12 ? 1 : 0.1, by: { plants: frame >= 4 && frame <= 7 ? 0.2 : frame > 11 ? 0.9 : 0, maker: frame === 9 ? 0.5 : 0 } }));
  assert.deepEqual(hiding(rows), [{ who: "plants", from: 4, to: 7, worst: 4, share: 0.2 }]);
});
await check("the first stroke at frame 0 is not faded, unless a film asks for it, and then it is told", () => {
  const plan = { name: "p" }, tool = { PLANS: [plan], compose: () => ({ notes: [{ at: 0 }, { at: 1 }], chords: [{ at: 0, name: "C" }], sections: [{ at: 0, name: "a" }], ends: 9 }) }, line = { frames: 600 };
  const film = (sound) => ({ sound: { music: [{ plan: "p", at: 0 }], cues: [{ id: "ui.look", at: 0 }], ...sound } }), first = (sound) => placeMusic(film(sound), line, tool)[0];
  // Loudness in the first sample, after both fades that lie on the way: the one of the piece and the one of the film.
  for (const stem of ["music", "cues"]) assert.equal(fade(0, 10, first().fades) * fade(0, 10, edgesOf(stem, { ...DEFAULTS, ...film().sound })), 1, `${stem} are let in slowly`);
  const world = edgesOf("world", { ...DEFAULTS }); assert.ok(world.in > 0 && world.in <= 0.005, "the scene begins in the middle of a wave, so it needs a few milliseconds"); assert.equal(fade(0, 10, world), 0);
  assert.equal(fade(5, 0, first().fades), 0, "it still fades at its end"); assert.deepEqual(faded(film(), [first()]), []);
  const slow = film({ in: 0.05 }), told = faded(slow, placeMusic(slow, line, tool)); assert.equal(told.length, 2); assert.match(told[0], /first stroke of "p" at frame 0 loses 1\d dB/); assert.match(told[1], /ui\.look/);
  assert.equal(edgesOf("music", { ...DEFAULTS, in: 0.05 }).in, 0.05);
});
await check("a bar can be taken out of a piece: at the join nothing is struck twice, nothing is lost, and nothing new begins behind it", () => {
  // Three bars of two seconds. The hand strikes the second chord 0.03 s early and holds it, and strikes the third on time.
  const plan = { name: "p" }, notes = [{ at: 0, hold: 3 }, { at: 1 }, { at: 1.97, hold: 1.9 }, { at: 3 }, { at: 4 }, { at: 5 }], tool = { PLANS: [plan], compose: () => ({ notes, chords: [0, 2, 4].map((at) => ({ at, name: "C" })), sections: [{ at: 0, name: "a" }], ends: 6 }) };
  const [a, b] = placeMusic({ sound: { music: [{ plan: "p", chord: 0, at: 0, until: 120, ring: 1.5 }, { plan: "p", chord: 2, at: 120, from: 120 }] } }, { frames: 600 }, tool);
  assert.deepEqual(a.notes.map((n) => n.at), [0, 1], "the chord of the bar that is gone is still struck"); assert.equal(a.notes[0].hold, 2, "two harmonies stand on each other"); assert.equal(a.ring, 1.5); assert.deepEqual(b.notes.map((n) => n.at), [0, 1]);
  const [late] = placeMusic({ sound: { music: [{ plan: "p", chord: 1, at: 60, from: 60 }] } }, { frames: 600 }, tool); assert.ok(late.notes.some((n) => n.at === 0 && n.hold === 1.9), "a stroke that came early is lost");
});

const folder = await mkdtemp(join(tmpdir(), "oc-film-check-"));
try {
  for (const [name, codec] of [["takes", TAKE]]) await check(`ffmpeg keeps every bit of ${name}, and every frame its time`, async () => {
    const file = join(folder, `${name.replace(/\W/g, "")}.mov`), frames = Array.from({ length: 12 }, (_, f) => { const b = Buffer.alloc(bytes); let s = f + 1; for (let i = 0; i < bytes; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; b[i] = i % 4 === 3 ? 255 : s >>> 24; } return b; });
    const writer = new FrameWriter({ size, fps: 60, outputs: [...codec, file] });
    for (const f of frames) await writer.write(f);
    await writer.end();
    for (const from of [0, 7]) { const reader = new FrameReader({ file, size, fps: 60, from }); for (let f = from; f < 12; f++) assert.ok((await reader.next()).equals(frames[f]), `frame ${f}`); assert.equal(await reader.next(), null); }
    const p = await probe(file);
    assert.equal(p.frames, 12); assert.equal(p.fps, 60); assert.ok(p.worstTimeError < 1e-9);
  });

  await check("a default still stays lossless when compact film recording is enabled", async () => {
    const previous = process.env.OC_FILM_COMPACT;
    try {
      process.env.OC_FILM_COMPACT = "1";
      const take = new Take(folder, size), pixels = plain(68);
      pixels[7 * 4] = 173;
      take.open("still");
      await take.put("still", 0, pixels);
      const { still } = await take.end();
      assert.equal(still.encoding, undefined);
      const reader = new FrameReader({ file: join(folder, still.file), size, fps: 60 });
      try { assert.deepEqual(await reader.next(), pixels); } finally { await reader.close(); }
    } finally {
      if (previous === undefined) delete process.env.OC_FILM_COMPACT;
      else process.env.OC_FILM_COMPACT = previous;
    }
  });

  await check("compact takes keep colour timing, raw frame hashes and exact depth for solo and party cameras", async () => {
    const take = new Take(folder, size, true), keys = ["real", "depth", "Tavi-depth"];
    for (const k of keys) take.open(k);
    const frames = Array.from({ length: 9 }, (_, i) => plain(20 + 17 * i));
    for (const [f, image] of frames.entries()) {
      image[7 * 4] = 173 + f; // a sharp change to a single channel
      for (const k of keys) await take.put(k, f, image);
    }
    const streams = await take.end();
    for (const k of keys) {
      const s = streams[k], file = join(folder, s.file), p = await probe(file);
      assert.equal(s.encoding, k === "real" ? "compact-rgb" : undefined);
      assert.deepEqual(s.sha1, streams.depth.sha1);
      if (k === "real") assert.notDeepEqual(s.decodedSha1, s.sha1);
      else assert.equal(s.decodedSha1, undefined);
      assert.equal(p.frames, frames.length); assert.equal(p.fps, 60); assert.ok(p.worstTimeError < 1e-9);
      const reader = new FrameReader({ file, size, fps: 60, from: 3 });
      for (const image of frames.slice(3)) {
        const frame = await reader.next();
        if (k === "real") assert.ok(Math.abs(frame[0] - image[0]) <= 3);
        else assert.deepEqual(frame, image);
      }
      assert.equal(await reader.next(), null);
    }
    const edit = new TakeReader(folder, { streams, size, fps: 60 });
    try {
      for (const key of keys) for (const f of [3, 4, 1, 8]) {
        const frame = await edit.frame(key, f);
        if (key !== "real") assert.deepEqual(frame, frames[f]);
        else assert.ok(Math.abs(frame[0] - frames[f][0]) <= 3);
      }
      streams.real.decodedSha1[2] = streams.real.decodedSha1[4];
      await assert.rejects(edit.frame("real", 2), /frame 2 is not the one/);
    } finally { await edit.closeAll(); }
  });

  await check("the limiter brings a hard mix to -14 LUFS under its peak, and the background does not pump", () => {
    // A soft chord with a hard blow every second, loud as a stone that breaks.
    const rate = 48000, n = rate * 12, bed = Float32Array.from({ length: n }, (_, i) => 0.1 * (Math.sin(i * 0.0288) + Math.sin(i * 0.0432 + 1))), make = () => [0, 1].map((c) => bed.map((v, i) => { const t = (i % rate) / rate; return v + (t < 0.05 ? 0.62 * Math.exp(-t * 90) * Math.sin(i * (0.21 + c * 0.004)) : 0); }));
    const both = make(), raw = loudness(both, rate), { shape, ...r } = master(both, { lufs: -14, peak: -1.6, rate }), top = 20 * Math.log10(envelope(both).reduce((a, v) => Math.max(a, v), 0));
    near(r.lufs, -14, 0.1, "loudness"); assert.ok(top <= -1.55, `peak ${top}`); assert.ok(r.limiter.most > 1 && r.limiter.most <= 6, `it took ${r.limiter.most} dB off, from ${raw}`);
    // A fifth of a second after each blow the background has to be back to within half a decibel of where it was before.
    for (let s = 1; s < 11; s++) { const before = shape[s * rate - 1200], after = shape[s * rate + rate * 0.25]; assert.ok(Math.abs(20 * Math.log10(after / before)) < 0.5, `it pumps by ${(20 * Math.log10(after / before)).toFixed(2)} dB`); }
    // A film that would need too much of it stays quieter.
    const spikes = [0, 1].map(() => Float32Array.from({ length: n }, (_, i) => (i % rate < 40 ? Math.sin(i * 0.3) * 0.9 : 0.002 * Math.sin(i * 0.05)))), held = master(spikes, { lufs: -14, peak: -1.6, rate });
    assert.ok(held.lufs < -14.5 && held.heldBy && held.limiter.most <= 6.05, JSON.stringify({ ...held, shape: 0 }));
  });
  await check("two programs never hold one lock, and a lock whose program is gone is void", async () => {
    const file = join(folder, "a.lock"), notes = join(folder, "notes"), lock = JSON.stringify(new URL("./lib/lock.mjs", import.meta.url).href), run = (code) => new Promise((done) => { const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] }); let out = ""; p.stdout.on("data", (d) => { out += d; }); p.on("close", (exit) => done({ exit, out })); });
    const hold = `import { withLock } from ${lock}; import { appendFileSync } from "node:fs"; await withLock(${JSON.stringify(file)}, "it", async () => { appendFileSync(${JSON.stringify(notes)}, "+"); await new Promise((d) => setTimeout(d, 60)); appendFileSync(${JSON.stringify(notes)}, "-"); }, { beat: 15, say() {} });`;
    await Promise.all(Array.from({ length: 5 }, () => run(hold)));
    assert.equal(await readFile(notes, "utf8"), "+-".repeat(5));
    // A program that is killed leaves its lock behind; the next one takes it over without help.
    await run(`import { withLock } from ${lock}; await withLock(${JSON.stringify(file)}, "it", async () => { process.kill(process.pid, "SIGKILL"); await new Promise((d) => setTimeout(d, 5000)); });`);
    assert.ok((await readdir(folder)).includes("a.lock"), "nothing was left behind");
    assert.equal(await withLock(file, "it", async () => 7), 7); assert.ok(!(await readdir(folder)).includes("a.lock"));
    await withLock(file, "it", async () => { const { out } = await run(`import { withLock } from ${lock}; await withLock(${JSON.stringify(file)}, "the take", async () => console.log("in"), { wait: false, hint: "Use --as." }).catch((e) => console.log(e.message));`); assert.match(out, /the take is in use: program \d+ holds it.*Use --as\./); });
  });
  await check("every session is a private copy, and a print is never changed", async () => {
    const home = join(folder, "prints"), print = join(home, "abc");
    await mkdir(join(print, "src/audio"), { recursive: true }); await mkdir(join(print, "node_modules")); await writeFile(join(print, "src/audio/a.ts"), "one"); await writeFile(join(print, "index.html"), "x");
    const [a, b] = await Promise.all([openPrint(home, "abc"), openPrint(home, "abc")]);
    assert.notEqual(a.root, b.root); await writeFile(join(a.root, "src/audio/a.ts"), "two");
    assert.equal(await readFile(join(b.root, "src/audio/a.ts"), "utf8"), "one"); assert.equal(await readFile(join(print, "src/audio/a.ts"), "utf8"), "one"); assert.deepEqual((await readdir(print)).sort(), ["index.html", "node_modules", "src"]);
    assert.ok((await readdir(join(a.root, "tools/film"))).includes("page")); await a.close(); await b.close(); assert.deepEqual(await readdir(join(folder, "sessions")), []);
  });
  await check("a print holds the scripts that the build settings of the game load", async () => {
    const game = join(folder, "game"), home = join(folder, "games", "prints");
    await mkdir(join(game, "src"), { recursive: true }); await mkdir(join(game, "tools"));
    await writeFile(join(game, "src/main.ts"), "export {};"); await writeFile(join(game, "tools/a.mjs"), 'import "./b.mjs";'); await writeFile(join(game, "tools/b.mjs"), ""); await writeFile(join(game, "tools/c.mjs"), "");
    await writeFile(join(game, "vite.config.ts"), 'import "vite"; import "./tools/a.mjs"; export default {};');
    const name = await makePrint(home, game), print = await openPrint(home, name, game), found = await readdir(join(print.root, "tools"));
    assert.deepEqual(found.sort(), ["a.mjs", "b.mjs", "film"]); await print.close();
    await writeFile(join(game, "tools/b.mjs"), "1;"); assert.notEqual(await makePrint(home, game), name, "a change in one of them makes no new print");
  });
} finally { await rm(folder, { recursive: true, force: true }); }
await check("a part of a clip shows what the clip shows there, and refuses to begin or end inside a change of look", () => {
  const clip = { shot: "s", from: 20, frames: 300, gain: [[0, 0], [300, -6]], looks: [{ at: 0, style: "pixel" }, { at: 40, style: "voxel", by: "ring", over: 20 }, { at: 200, style: "real", by: "tiles", over: 30 }], impacts: [{ at: 40, kick: 9 }, { at: 100, kick: 5 }] };
  const film = (cut) => ({ size: [320, 180], shots: { s: readShot("s", { frames: 400, depth: true, camera: { path: [[0, 60, 0], [0, 60, -9]], look: [[0, 60, -40]] } }) }, cut }), seen = (c, f) => { const line = layOut(film([c])), p = line.pictures.findLast((x) => x.at <= f); return [p.keys[0], f < p.at + p.over ? p.by : "stands", c.from + f]; };
  const own = part(clip, 70, 180); for (const f of [0, 29, 30, 129, 130, 145, 160, 179]) alike(seen(own, f), seen(clip, f + 70), `frame ${f}`);
  alike(own.impacts, [{ at: 30, kick: 5 }]); assert.ok(!("gain" in own), "a line of gain belongs to the other film"); assert.equal(part({ ...clip, gain: -6 }, 70, 180).gain, -6);
  assert.throws(() => part(clip, 50, 100), /inside the change of look at 40/); assert.throws(() => part(clip, 70, 140), /change of look at 200 is not over/); assert.throws(() => part(clip, 70, 260), /300 frames/);
  assert.throws(() => part({ shot: "s", frames: 90, looks: [{ at: 0, split: { panes: ["pixel", "real"], open: 20 } }] }, 5, 40), /inside the split/);
  const shots = { s: { styles: ["pixel", "voxel", "toon", "real"], frames: 9 }, t: { frames: 9 } }; alike(needed([part(clip, 70, 100), { shot: "s", looks: [{ at: 0, style: "toon" }] }], shots), { s: { styles: ["voxel", "toon"], frames: 9 } }); assert.throws(() => needed([{ shot: "u", looks: [] }], shots), /no shot "u"/);
});
await check("a take stands for a shot when print, size, words and pictures fit, wherever it was recorded", async () => {
  const shot = (more) => readShot("s", { frames: 90, styles: ["voxel"], camera: { path: [[0, 60, 0], [0, 60, -9]], look: [[0, 60, -40]] }, ...more }), want = { print: "p", size: [320, 180] };
  const card = (more = {}, styles = ["voxel", "toon"]) => ({ print: "p", size: [320, 180], from: 0, frames: 120, spec: JSON.parse(JSON.stringify(shot({ styles, about: "told otherwise" }))), streams: { voxel: { frames: 120 }, toon: { frames: 120 } }, ...more });
  assert.equal(misfit(card(), shot(), want), null); assert.match(misfit(card({ print: "q" }), shot(), want), /another print/); assert.match(misfit(card({ size: [640, 360] }), shot(), want), /640x360/); assert.match(misfit(card(), shot({ time: 0.3 }), want), /older text/);
  assert.match(misfit(card({ streams: { voxel: { frames: 60 } } }), shot(), want), /only 60 frames of 90/); assert.match(misfit(card(), shot({ styles: ["voxel", "real"] }), want), /without real/); assert.match(misfit(card({ spec: JSON.parse(JSON.stringify(shot({ depth: true }))) }), shot({ depth: true }), want), /without depth/); assert.equal(misfit(null, shot(), want), "not recorded");
  const folder = await mkdtemp(join(tmpdir(), "takes-")); try {
    for (const [name, c] of [["old", card({ print: "q" })], ["good", card()], ["good@other", card()], ["good.new", card()]]) { await mkdir(join(folder, name)); await writeFile(join(folder, name, "take.json"), JSON.stringify(c)); }
    alike(await takesIn(folder), ["good", "old"].map((n) => join(folder, n))); alike(await takesIn(join(folder, "none")), []);
    alike(await findTake([join(folder, "old"), ...(await takesIn(folder))], shot(), want), { folder: join(folder, "good") }); alike(await findTake([join(folder, "old")], shot(), want), { folder: null, why: "of another print of the game" });
  } finally { await rm(folder, { recursive: true, force: true }); }
});
await check("words stay in one row across a wide picture, and stand in two alike rows in an upright one", () => {
  for (const lines of Object.values(LINES)) for (const lang of LANGUAGES) for (const wanted of [1.3, 3]) {
    const wide = rowsOf(lines[lang], wanted, [1920, 1080]), tall = rowsOf(lines[lang], wanted, [1080, 1920]);
    alike(wide.rows, [lines[lang]]); assert.equal(tall.rows.join(" "), lines[lang]); assert.ok(tall.rows.length <= 2 && tall.scale <= wanted && wide.scale <= wanted);
  }
  alike(rowsOf("One world. Four looks.", 3, [1080, 1920]).rows, ["One world.", "Four looks."]); alike(rowsOf("Dig.", 3, [1080, 1920]).rows, ["Dig."]);
  // An article stays with its noun, and a margin is kept whatever the size.
  alike(rowsOf("Gardez la lumière.", 3, [1080, 1920]).rows, ["Gardez", "la lumière."]); alike(rowsOf("Keep the light.", 3, [1080, 1920]).rows, ["Keep", "the light."]);
  near(rowsOf("Creusez.", 9, [1080, 1920], 0.8).scale / rowsOf("Creusez.", 9, [1080, 1920], 0.4).scale, 2, 1e-9, "the margin");
});
await check("a film is packed to its size, whole, with its index at the front, and what is wrong with a file is named", async () => {
  const folder = await mkdtemp(join(tmpdir(), "pack-")), from = join(folder, "a.mov"), to = join(folder, "a.mp4");
  try {
    const writer = new FrameWriter({ size: [320, 180], fps: 60, inputs: ["-f", "lavfi", "-i", "sine=440:sample_rate=48000"], outputs: ["-map", "0:v", "-map", "1:a", "-c:a", "pcm_s16le", "-shortest", ...TAKE, from] }); for (let f = 0; f < 120; f++) { const p = Buffer.alloc(320 * 180 * 4, 255); for (let i = 0; i < p.length; i += 4) p[i] = (i * 7 + f * 31) % 251; await writer.write(p); } await writer.end();
    await forStore(from, to, { mib: 0.5 });
    const facts = await probe(to), boxes = await boxesOf(to), want = { frames: 120, size: [320, 180], loudness: -14, peak: -1, most: 0.6 }, loud = { lufs: -14.1, peak: -1.2 }; alike(wrongWith(facts, loud, boxes, want), []); assert.ok(facts.megabytes > 0.2 && facts.megabytes < 0.52, `${facts.megabytes} MiB`);
    alike(wrongWith({ ...facts, megabytes: 51, profile: "Main", frames: 119 }, { lufs: -18, peak: 0 }, ["ftyp", "mdat", "moov"], want).length, 6); assert.match(wrongWith({ ...facts, sound: { start: 0, seconds: 4.5 } }, loud, boxes, want)[0], /2\.50 s away/); assert.match(wrongWith({ ...facts, sound: undefined }, loud, boxes, want)[0], /no sound/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
await check("pieces of any length are strung together without a gap in time", async () => {
  const folder = await mkdtemp(join(tmpdir(), "strung-")), of = (n) => join(folder, n);
  try {
    const made = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x64:r=60", "-f", "lavfi", "-i", "sine", "-map", "0", "-frames:v", "59", "-pix_fmt", "yuv420p", "-c:v", "libx264", of("a.mp4"), "-map", "1", "-t", "6", of("s.wav")]); assert.equal(made.status, 0, String(made.stderr));
    await strung(Array(6).fill([of("a.mp4"), 59]), of("s.wav"), of("b.mp4"));
    const { frames, worstTimeError } = await probe(of("b.mp4")); assert.equal(frames, 354); assert.ok(worstTimeError < 5e-5, `${worstTimeError} s`);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
await check("every film in films/ can be read", async () => {
  for (const f of (await readdir(new URL("./films", import.meta.url))).filter((n) => n.endsWith(".mjs"))) {
    const { default: film } = await import(new URL(`./films/${f}`, import.meta.url));
    // Scenes that films share, such as scenes.mjs, are no film.
    if (!film) continue;
    const shots = Object.fromEntries(Object.entries(film.shots).map(([k, s]) => [k, readShot(k, s)])); for (const cut of film.cuts ? Object.values(film.cuts) : film.cut ? [film.cut] : []) layOut({ ...film, shots, cut });
  }
});
console.log(`${done} checks passed${passed ? `, ${passed} LEFT OUT` : ""}`);

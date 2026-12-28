/**
 * Plays a shot without a browser: the real land, the real simulation and the rig's own hands and performers, tick by tick
 * in the same order as page/stage.js, only nothing is drawn. Six seconds of film take about as long. That is quick enough
 * to try one and the same shot in many places (`film place`), and tells of each what lib/needs.mjs asks for.
 *
 * Shared worlds, scenes and shots through the maker's eyes need the page and are not rehearsed.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { linesOf } from "./letters.mjs";
import { Place } from "./needs.mjs";
import { Follower, cameraMove, track } from "./path.mjs";
import { REPO } from "./print.mjs";
import { FPS, SHOT_DEFAULTS, stow } from "./shot.mjs";
import { blocksOf, under } from "./title.mjs";

/** Chunks of land that stand around the way of the camera: as far as the rays of lib/needs.mjs go. */
const AROUND = 10;

/** The blocks of the name as the game of a print writes it: `(small) => blocks`, like the ones of page/title.js. */
export async function lettering(print) {
  const { build } = await import("esbuild"), file = join(print.scratch, "letters.mjs");
  const bare = { name: "bare", setup(b) { b.onResolve({ filter: /\/dom$/ }, () => ({ path: "dom", namespace: "bare" })); b.onLoad({ filter: /.*/, namespace: "bare" }, () => ({ contents: "export const h = (tag, attrs, ...inside) => ({ tag, attrs, inside: inside.flat(), append(...more) { this.inside.push(...more); } }), svg = h;" })); } };
  await build({ absWorkingDir: print.root, stdin: { contents: `export { wordmark } from "./src/ui/screens/wordmark";`, resolveDir: print.root, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: file, plugins: [bare], logLevel: "error", nodePaths: [join(REPO, "node_modules")] });
  globalThis.Node ??= class {};
  const { wordmark } = await import(pathToFileURL(file).href), words = [], look = (e) => { if (e?.tag === "g") words.push(e); else e?.inside?.forEach?.(look); };
  look(wordmark());
  const lines = words.map((g) => linesOf(g.inside[0].attrs.d));
  return (small) => words.slice(0, small ? 2 : 1).flatMap((g, row) => { const [, dx, dy, scale] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(g.attrs.transform).map(Number); return blocksOf(lines[row], row && small === "under" ? under(lines) : { scale, dx, dy }); });
}

/** The land and the rules of a print, for use in Node. */
export async function openLand(print) {
  const { build } = await import("esbuild"), file = join(print.scratch, "land.mjs");
  const entry = `export { World } from "./src/world/index"; export { Sim } from "./src/sim/index"; export { blockDef } from "./src/content/blocks"; export { DAY_TICKS } from "./src/contract"; export { sunDirection } from "./src/sim/clock"; export { Hands, Performer, blockCues, settle } from "./tools/film/page/actors.js";`;
  await build({ absWorkingDir: print.root, stdin: { contents: entry, resolveDir: print.root, loader: "ts" }, bundle: true, format: "esm", platform: "node", target: "es2022", outfile: file, logLevel: "error", nodePaths: [join(REPO, "node_modules")] });
  return { ...(await import(pathToFileURL(file).href)), letters: await lettering(print) };
}
export const rehearsable = (shot) => !shot.players && !shot.scene && shot.camera !== "eyes";

/**
 * Plays the shot and calls `each(frame, view)` for every frame from 0 on. `world` may be one that has land already; it is
 * given back as it was, without the blocks of the shot. Returns the Place that has looked on, or null without `needs`.
 */
export function rehearse(land, raw, { world = new land.World(raw.seed ?? SHOT_DEFAULTS.seed), each = null, needs = true, around = AROUND } = {}) {
  const shot = { ...SHOT_DEFAULTS, ...raw }, { Sim, Hands, Performer, blockCues, settle, blockDef, DAY_TICKS } = land, move = cameraMove({ fov: shot.fov, ...shot.camera }, shot.frames / FPS);
  if (!rehearsable(shot)) throw new Error("A shared world, a scene and the maker's own eyes cannot be rehearsed without a browser");
  const follow = shot.camera.follow, spots = [shot.maker?.at, ...(follow ? [] : [0, 0.25, 0.5, 0.75, 1].map((k) => { const { x, y, z } = move((k * (shot.frames - 1)) / FPS); return [x, y, z]; }))].filter(Boolean);
  for (const [x, , z] of spots) world.load(x, z, around);
  const undo = new Map(), set = world.setBlock.bind(world);
  world.setBlock = (x, y, z, state) => { const key = `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`; if (!undo.has(key)) undo.set(key, world.get(x, y, z)); return set(x, y, z, state); };
  try {
    const sim = new Sim({ world, mode: shot.mode, spawn: world.spawn, waylamps: world.waylamps }), m = shot.maker, [x, y, z] = settle(world, m?.at ?? shot.camera.path[0]);
    Object.assign(sim.player, { x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, peak: y, flying: m ? !!m.fly : true });
    stow(sim.player, m);
    const hands = new Hands({ do: [], ...m }, sim), phase = typeof shot.time === "number" ? null : track(shot.time, "linear"), setPhase = (p) => { sim.dayTick = Math.round((((p % 1) + 1) % 1) * DAY_TICKS); };
    setPhase(phase ? phase(0) : shot.time);
    const cast = (shot.creatures ?? []).map((c) => new Performer(c, sim)), own = new Set(cast.map((c) => c.body.id)), cues = blockCues(shot.blocks, world), speed = track(shot.speed ?? 1), lead = Math.round(shot.lead * FPS), follower = follow ? new Follower(follow) : null;
    while (cues.length && cues[0].at === -Infinity) { const c = cues.shift(); world.setBlock(c.x, c.y, c.z, c.state); }
    const place = needs ? new Place(shot, { world, blockDef, letters: land.letters }) : null, who = (v) => { const w = follow.who ?? "maker", a = w === "maker" ? v.actors[0] : typeof w === "number" ? v.actors.find((a) => a.id === cast[w].body.id) : v.actors.find((a) => a.name === w); return a ? [a.x, a.y, a.z] : null; };
    let time = 0, made = 0, scene = -shot.lead, ticked = 0;
    follower?.to(-Infinity, who(sim.view(1)));
    for (let f = -lead; f < shot.frames; f++) {
      const t = Math.max(0, f) / FPS, now = (time += f > -lead ? (f > 0 ? speed(t) : 1) : 0), need = Math.ceil(now - 1e-6), alpha = Math.min(1, Math.max(0, 1 - (need - now)));
      for (; made < need; made++) {
        const input = hands.input(sim.tick + 1, scene), orders = hands.commands.splice(0);
        scene = ++ticked / 60 - shot.lead;
        if (phase) setPhase(phase(t));
        while (cues.length && cues[0].at <= scene + 1e-9) { const c = cues.shift(); sim.setBlock(c.x, c.y, c.z, c.state, c.by); }
        for (const p of cast) p.before();
        sim.step(input, orders);
        for (const p of cast) p.after(scene);
        if (!shot.wild && sim.tick % 3 === 0) sim.creatures = sim.creatures.filter((c) => own.has(c.id));
      }
      for (const p of cast) p.drawn(alpha);
      const view = sim.view(alpha), camera = move(t, follower ? follower.to(f, who(view)) : null), actors = m ? view.actors : view.actors.slice(1);
      if (f < 0) continue;
      place?.look(f, camera, actors, view.sunDir); each?.(f, { camera, actors, sun: view.sunDir });
    }
    return place;
  } finally { delete world.setBlock; for (const [key, state] of undo) { const [x, y, z] = key.split(",").map(Number); world.setBlock(x, y, z, state); } }
}

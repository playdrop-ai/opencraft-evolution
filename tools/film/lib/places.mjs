/**
 * Looks for places in the land for a shot that is told from one anchor. The film says how: `place` is the anchor it stands
 * at now, { o: [x, y, z], d: [dx, dz], seed, time }, and `at(place)` gives its shots for another one.
 *
 * The shot is played once where it stands. Everybody's way, the camera's too, is then known in blocks from the anchor, and
 * is laid over the land everywhere else, in four directions, in three rounds: first only against the height of the land,
 * then with the rays of lib/needs.mjs, and what is left is played for real. So a few minutes look at a whole region.
 *
 * All of that is done without a picture and knows nothing of colours. Whether the maker's coat can be told from the land
 * behind it depends on the look, the light and the haze, so only pictures tell: `film place` takes some at every place that
 * is left and measures them, see inPictures().
 */
import { spotsOfTitle, TITLE } from "./title.mjs";
import { Place, needsOf } from "./needs.mjs";
import { rehearse } from "./rehearse.mjs";
import { SHOT_DEFAULTS } from "./shot.mjs";

const CHUNK = 16, WAYS = [[0, 1], [0, -1], [1, 0], [-1, 0]], turnOf = ([dx, dz]) => Math.atan2(-dx, -dz);
/** From the land into the words of an anchor, along, right and up, and back. */
const inside = ({ o, d: [dx, dz] }, { x, y, z }) => { const a = x - o[0] - 0.5, b = z - o[2] - 0.5; return [a * dx + b * dz, b * dx - a * dz, y - o[1]]; };
const outside = ({ o, d: [dx, dz] }, [s, r, h]) => ({ x: o[0] + 0.5 + dx * s - dz * r, y: o[1] + h, z: o[2] + 0.5 + dz * s + dx * r });

/** Everybody's way in the words of the anchor, frame by frame. */
export function traceOf(land, shot, place) {
  const rows = [], turn = turnOf(place.d);
  rehearse(land, shot, { needs: false, each: (f, { camera, actors }) => rows.push({ camera: { at: inside(place, camera), yaw: camera.yaw - turn, pitch: camera.pitch, fov: camera.fov }, actors: actors.map((a) => ({ at: inside(place, a), kind: a.kind, name: a.name })) }) });
  return rows;
}
/** One frame of it at another place. */
const laid = (row, place) => ({ camera: { ...outside(place, row.camera.at), yaw: row.camera.yaw + turnOf(place.d), pitch: row.camera.pitch, fov: row.camera.fov }, actors: row.actors.map((a) => ({ ...outside(place, a.at), kind: a.kind, name: a.name })) });

/**
 * Points that have to be free, as [along, right, up]: the ways of the camera and of everybody else, the letters, and what
 * lies between the lens and the two. What the shot clears for itself does not count.
 */
function hollowOf(rows, shot, place) {
  const points = new Map(), cleared = (shot.blocks ?? []).filter((b) => b.fill && b.block === "air" && b.at === undefined).map((b) => b.fill), stands = needsOf(shot).find((n) => n.what === "letters")?.from ?? Infinity;
  const add = (p, room = 0) => { const { x, y, z } = outside(place, p), free = cleared.some(([a, b]) => [x, y, z].every((v, k) => Math.floor(v) >= Math.min(a[k], b[k]) && Math.floor(v) <= Math.max(a[k], b[k]))); if (!free) { const q = [Math.round(p[0]), Math.round(p[1]), p[2] - room], key = `${q[0]},${q[1]}`; if (!points.has(key) || points.get(key)[2] > q[2]) points.set(key, q); } };
  const between = (a, b, n) => { for (let i = 1; i <= n; i++) add(a.map((v, k) => v + ((b[k] - v) * i) / (n + 1))); };
  const spots = shot.title ? spotsOfTitle({ ...TITLE, ...shot.title }, 1 / 12).map(([x, y, z]) => inside(place, { x, y, z })) : [];
  for (const p of spots) add(p, 0.5);
  rows.forEach((row, f) => {
    if (f % 6) return;
    add(row.camera.at, 1);
    for (const a of row.actors) { add(a.at, 0.5); if (a.kind === "maker") between(row.camera.at, [a.at[0], a.at[1], a.at[2] + 1], 4); }
    if (f >= stands && f % 30 === 0) spots.forEach((p, i) => { if (i % 5 === 0) between(row.camera.at, p, 4); });
  });
  return [...points.values()];
}

/** How high the land stands, trees and all, as a map that is quick to ask. */
function heights(world, [cx, cz], reach) {
  const side = reach * 2 + 1, map = new Int16Array(side * side);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) map[j * side + i] = world.top(cx - reach + i, cz - reach + j);
  return (x, z) => { const i = Math.round(x) - cx + reach, j = Math.round(z) - cz + reach; return i >= 0 && j >= 0 && i < side && j < side ? map[j * side + i] : NaN; };
}

/**
 * Lets a found place be seen: `look(shot, frames, see)` takes pictures of these frames and gives see(style, frame, pixels)
 * each of them. Afterwards the report of the place knows its colours too, and `eyed` is true. Without a need for colours
 * there is nothing to look at.
 */
export async function inPictures(found, shots, size, look) {
  const frames = found.seen.telling();
  if (frames.length) await look(shots(found.place), frames, (style, f, pixels) => found.seen.paint(style, f, pixels, size));
  found.report = found.seen.report(); found.miss = found.report.reduce((a, r) => a + r.miss, 0); found.eyed = true; found.frames = frames;
  return found;
}
/** What one may say of a place: it is only called fit when all its needs were measured, colours too. */
export function verdict({ report, eyed, seen }) {
  const missing = report.filter((r) => !r.ok).length, unseen = !eyed && seen.telling().length > 0;
  if (missing) return `${missing} missing${unseen ? ", colours not looked at" : ""}`;
  return unseen ? "has room, but nobody has looked at its colours" : report.some((r) => r.close) ? "has all it needs, one of it only just" : "has all it needs";
}
/**
 * Returns the best places, best first: { place, report, miss }. `shots(place)` gives the shot at a place, `near` is the
 * middle of the search and `reach` how many blocks it goes each way.
 */
export function findPlaces(land, place, shots, { near = [place.o[0], place.o[2]], reach = 160, step = 4, seed = place.seed ?? SHOT_DEFAULTS.seed, most = 5, say = () => {} } = {}) {
  const began = performance.now(), told = (text) => say(`${((performance.now() - began) / 1000).toFixed(0).padStart(4)} s  ${text}`), here = shots(place), rows = traceOf(land, here, place), points = hollowOf(rows, here, place);
  const world = new land.World(seed), around = reach + 170;
  world.load(near[0], near[1], Math.ceil(around / CHUNK) + 1);
  told(`the land ${around} blocks each way of ${near.join(", ")} stands`);
  const top = heights(world, near.map(Math.round), around), found = [], last = rows.at(-1), ahead = -last.camera.yaw, end = last.camera.at;
  for (let z = near[1] - reach; z <= near[1] + reach; z += step) for (let x = near[0] - reach; x <= near[0] + reach; x += step) for (const d of WAYS) {
    const at = { o: [Math.round(x), 0, Math.round(z)], d };
    // The lowest height at which all that has to be free is above the land.
    let y = -Infinity;
    for (const p of points) { const q = outside(at, p); y = Math.max(y, top(q.x, q.z) + 1 - q.y); }
    if (!(y > 0 && y < 100)) continue;
    at.o[1] = Math.ceil(y);
    // What lies ahead in the last frame: land that is lower than the lens, and not too deep below it.
    let open = 0, deep = 0, n = 0, sum = 0, squares = 0;
    for (let a = -0.7; a <= 0.71; a += 0.1) for (let r = 24; r <= 150; r += 9) { const q = outside(at, [end[0] + Math.cos(ahead + a) * r, end[1] + Math.sin(ahead + a) * r, end[2]]), h = q.y - top(q.x, q.z); n++; sum += h; squares += h * h; if (h > 0) open++; if (h > 40) deep += (h - 40) / 40; }
    // Land with hills and hollows is worth more than a plain.
    const relief = Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2));
    // And below the way: a bridge wants air under it, but not so much that one cannot see what it stands on.
    let under = 0, m = 0;
    for (let s = 12; s <= end[0]; s += 3) { const q = outside(at, [s, 0, 0]); under += q.y - top(q.x, q.z); m++; }
    found.push({ at, rough: (1 - open / n) * 6 + (deep / n) * 2 + 2 / (1 + relief / 6) + Math.max(0, 5 - under / m) * 0.4 + Math.max(0, under / m - 22) * 0.12 });
  }
  found.sort((a, b) => a.rough - b.rough);
  // Of places close to one another only the best goes on.
  const apart = (list, n, far) => list.reduce((out, x) => (out.length < n && out.every((o) => Math.hypot(o.at.o[0] - x.at.o[0], o.at.o[2] - x.at.o[2]) >= far) ? [...out, x] : out), []);
  const second = apart(found, 90, 10);
  told(`${found.length} places tried against the height of the land, ${second.length} of them with rays`);
  const phase = place.time ?? SHOT_DEFAULTS.time, suns = typeof phase === "number" ? [phase, +(0.5 - phase).toFixed(4)] : [phase];
  for (const x of second) {
    // In the morning and in the evening the sun stands on opposite sides. The better one is taken.
    x.at = { ...place, ...x.at, seed };
    const tries = suns.map((time) => {
      const there = { ...x.at, time }, eye = new Place(shots(there), { world, blockDef: land.blockDef, each: 12 }), sun = typeof time === "number" ? land.sunDirection(time) : null;
      return { there, eye, sun };
    }), light = ({ eye, sun }) => (sun && eye.spots ? eye.sunOn(sun) : 0), best = tries.reduce((a, b) => (light(b) > light(a) ? b : a));
    rows.forEach((row, f) => { if (f % 12 === 0) { const { camera, actors } = laid(row, best.there); best.eye.look(f, camera, actors, best.sun); } });
    x.at = best.there; x.miss = best.eye.report().reduce((a, r) => a + r.miss, 0) + x.rough * 0.3;
  }
  second.sort((a, b) => a.miss - b.miss);
  const third = apart(second, most, 16);
  told(`${third.length} are played`);
  return third.map(({ at }) => { const seen = rehearse(land, shots(at), { world }), report = seen.report(); return { place: at, seen, report, miss: report.reduce((a, r) => a + r.miss, 0), lands: landsOf(world, at, rows) }; }).sort((a, b) => a.miss - b.miss);
}
/** The regions that one runs over and flies towards, by their names in the game. */
function landsOf(world, place, rows) {
  const { at: [s, r], yaw } = rows.at(-1).camera, here = (q) => world.regionAt(Math.floor(q.x), Math.floor(q.z));
  return [here(outside(place, [0, 0, 0])), ...[40, 100].map((far) => here(outside(place, [s + Math.cos(yaw) * far, r - Math.sin(yaw) * far, 0])))].filter((x, i, all) => all.indexOf(x) === i);
}
/** An anchor as one writes it into a film. */
export const writePlace = ({ seed, time, o, d, ...more }) => `{ ${[["seed", seed], ["time", time], ["o", `[${o.join(", ")}]`], ["d", `[${d.join(", ")}]`], ...Object.entries(more).map(([k, v]) => [k, JSON.stringify(v)])].map(([k, v]) => `${k}: ${v}`).join(", ")} }`;
/** And as one gives it to the command, after --here. */
export const asHere = ({ seed, time, o, d }) => [...o, ...d, ...(typeof time === "number" ? [time, seed] : [])].join(",");

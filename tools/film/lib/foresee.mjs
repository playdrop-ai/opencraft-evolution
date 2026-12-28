/**
 * What can be known to go wrong in a shot before a browser is started, or be told from numbers after it has run:
 *
 *   coverOf(shot)         a creature on a route that comes between the lens and the title
 *   chipsOf(shot, line)   chips of breaking blocks that are gone from one frame to the next
 *   hiding(rows)          the same news about a title from a list of frames, which page/title.js counts in the real scene
 *
 * They are warnings and no mistakes: somebody may want exactly that.
 */
import { blocks, boxOf } from "./bodies.mjs";
import { project } from "./masks.mjs";
import { Curve, cameraMove, routed, track } from "./path.mjs";
import { FPS } from "./shot.mjs";
import { TITLE, spotsOfTitle } from "./title.mjs";

/** Fewer frames, or less of the name, and nobody notices. */
const FRAMES = 3, SHARE = 0.05;
/** With less of the title than this in the picture nobody is reading it, for example while the camera flies through it. */
const READABLE = 0.3;
/** Scene seconds that every chip lives, and by which the picture shows a creature later than its mark. */
const CHIP = 0.5, LATE = 2 / 60;

/** Scene time of every frame of a shot. In slow motion it runs behind the film. */
export function sceneTimes(shot) {
  const speed = track(shot.speed ?? 1), out = [0];
  for (let f = 1; f < shot.frames; f++) out.push(out[f - 1] + speed(f / FPS) / FPS);
  return out;
}
/** Neighbouring frames for which something holds, as [first, last]. */
function runs(frames) {
  const out = [];
  for (const f of frames) if (out.length && out.at(-1)[1] === f - 1) out.at(-1)[1] = f; else out.push([f, f]);
  return out;
}

/**
 * Who hides a title, for how long and how much. `rows` hold one entry for every frame in which it is on: { frame, inside,
 * by: { name: share } }, with the share of the title that is in the picture and the share of that which each one covers.
 */
export function hiding(rows) {
  const out = [];
  for (const who of new Set(rows.flatMap((r) => Object.keys(r.by)))) {
    const over = new Map(rows.filter((r) => r.inside >= READABLE && (r.by[who] ?? 0) >= SHARE).map((r) => [r.frame, r.by[who]]));
    for (const [from, to] of runs([...over.keys()])) if (to - from + 1 >= FRAMES) { let worst = from; for (let f = from; f <= to; f++) if (over.get(f) > over.get(worst)) worst = f; out.push({ who, from, to, worst, share: over.get(worst) }); }
  }
  return out.sort((a, b) => a.from - b.from);
}
/** One line for each of them. `film(f)` turns a frame of the shot into one of the film, or null. */
export const tellHiding = ({ who, from, to, worst, share }, film = () => null) => `${who} ${who === "plants" ? "stand" : "stands"} before the title for ${to - from + 1} frames, ${from} to ${to}${film(from) === null || film(to) === null ? "" : ` (${film(from)} to ${film(to)} of the film)`}, and at worst ${who === "plants" ? "hide" : "hides"} ${Math.round(share * 100)} % of what is in the picture, in frame ${worst}`;

const aspect = 16 / 9, view = [aspect, 1];
const within = (p, camera) => { const q = project(p, camera, view); return !!q && q[0] >= 0 && q[0] <= aspect && q[1] >= 0 && q[1] <= 1; };

/** The frames of a title and who of the creatures on routes covers it. Empty when only the running scene can tell. */
export function coverOf(shot) {
  const { title, camera } = shot;
  if (!title || camera === "eyes" || camera.follow || title.at[1] === null) return [];
  const cast = (shot.creatures ?? []).filter((c) => c.route && c.route.every((p) => p[1] !== null)).map((c) => ({ kind: c.kind, place: routed(new Curve(c.route), c.times) }));
  if (!cast.length) return [];
  const move = cameraMove({ fov: shot.fov, ...camera }, shot.frames / FPS), scene = sceneTimes(shot), spots = spotsOfTitle({ ...TITLE, ...title }), rows = [];
  for (let frame = title.on ?? TITLE.on; frame < shot.frames; frame++) {
    const lens = move(frame / FPS), eye = [lens.x, lens.y, lens.z], seen = spots.filter((p) => within(p, lens)), by = {}, now = scene[frame] - LATE;
    for (const { kind, place } of cast) {
      const [x, y, z] = place(now), [ax, , az] = place(now + 0.05), [bx, , bz] = place(now - 0.05), body = boxOf({ kind, x, y, z, yaw: Math.atan2(bx - ax, bz - az) });
      by[kind] = Math.max(by[kind] ?? 0, seen.filter((p) => blocks(body, eye, p)).length / Math.max(1, seen.length));
    }
    rows.push({ frame, inside: seen.length / spots.length, by });
  }
  return rows;
}

/** Every block that a shot takes away while it runs: its middle and its scene second. */
function broken(shot) {
  const out = [];
  for (const b of shot.blocks ?? []) {
    if (b.block !== "air" || b.at === undefined) continue;
    const [p, q] = b.put ? [b.put, b.put] : b.fill;
    if (p[1] === null || q[1] === null) continue;
    const cells = [];
    for (let y = Math.min(p[1], q[1]); y <= Math.max(p[1], q[1]); y++) for (let z = Math.min(p[2], q[2]); z <= Math.max(p[2], q[2]); z++) for (let x = Math.min(p[0], q[0]); x <= Math.max(p[0], q[0]); x++) cells.push([x + 0.5, y + 0.5, z + 0.5]);
    cells.forEach((at, i) => out.push({ at, t: b.at + (b.over ? (b.over * i) / cells.length : 0) }));
  }
  return out;
}
/**
 * Chips live for at least half a second of the scene and stay near the block they came from. They vanish all at once when
 * the camera flies past them sooner than that, or when the film cuts away to another shot. `line` is the cut, or null.
 */
export function chipsOf(name, shot, line = null) {
  const all = broken(shot), out = [];
  if (!all.length || shot.camera === "eyes" || shot.camera?.follow || shot.players) return out;
  const move = cameraMove({ fov: shot.fov, ...shot.camera }, shot.frames / FPS), scene = sceneTimes(shot), lens = scene.map((_, f) => move(f / FPS));
  // Ahead of the lens or behind it, and how far from its axis.
  const from = ({ x, y, z, yaw, pitch }, p) => { const v = [p[0] - x, p[1] - y, p[2] - z], ahead = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], far = v[0] * ahead[0] + v[1] * ahead[1] + v[2] * ahead[2]; return { far, aside: Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - far * far)) }; };
  const alive = (b, f) => scene[f] >= b.t && scene[f] < b.t + CHIP, passed = [];
  for (const b of all) for (let f = 1; f < shot.frames; f++) if (alive(b, f - 1) && alive(b, f)) { const a = from(lens[f - 1], b.at), c = from(lens[f], b.at); if (a.far > 0 && c.far <= 0 && a.aside < 4) { passed.push(f); break; } }
  passed.sort((a, b) => a - b);
  if (passed.length > 1) out.push(`the camera flies past ${passed.length} blocks that have just burst, in frame ${passed[0]}${passed.at(-1) > passed[0] ? ` to ${passed.at(-1)}` : ""}. Their chips hang there for half a second of the scene, so they are gone from one frame to the next. Let them burst further ahead, or fly slower until they have fallen`);
  for (const [i, clip] of (line?.clips ?? []).entries()) {
    const next = line.clips[i + 1], last = clip.from + clip.frames - 1;
    if (clip.shot !== name || !next || next.shot === name) continue;
    const left = all.filter((b) => alive(b, last) && within(b.at, lens[last])).length;
    if (left) out.push(`the cut to ${next.shot} in frame ${next.start} of the film comes while chips of ${left} broken blocks are still in the air. They are gone with it, unless ${next.shot} breaks the same blocks`);
  }
  return out;
}

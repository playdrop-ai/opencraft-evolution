/**
 * What a place has to give to a shot, measured while the shot is rehearsed: is the way of the camera free, is there room
 * for the letters, can one see the runner, how much of the picture is sky. It asks the land with rays and needs no picture,
 * so it works without a browser (lib/rehearse.mjs). `scout`, `record` and `place` say what it finds.
 *
 * A shot may say what it needs. Frames are frames of the shot; without `from` and `to` a need holds for all of them.
 *
 *   needs: [
 *     { what: "free", by: 0.6 },                          blocks between the lens and the nearest land or plant
 *     { what: "see", who: "maker", tall: 0.07 },          somebody is in the picture, not hidden, and at least so tall in
 *                                                         it (share of its height). `share` 0.6 of the body, `miss` 6 frames in a row
 *     { what: "letters" },                                the title stands free of the land and nothing of it hides more than `most` 0.05
 *     { what: "sky", least: 0.3, most: 0.7 },             share of the picture
 *     { what: "far", least: 60 },                         blocks to the land in the middle of what is seen, sky left out
 *     { what: "turn", most: 60 },                         degrees a second that the lens turns
 *     { what: "light", least: 0.2 },                      how squarely the sun stands before the letters: 1 straight, below 0 behind them
 *     { what: "apart", pairs: [[p, q], ...], least: 0.12 }   a thing keeps apart from what is around it in every look: p is a point
 *                                                         on it, q one beside it. Measured in the pictures of `scout`, as a distance of
 *                                                         colours: 0 the same, 0.05 hard to tell, 1 black and white
 *     { what: "apart", who: "maker", least: 0.15 }        somebody's coat keeps apart from what is behind and beside them, see standsOut
 *   ]
 *
 * Without a list a shot is measured against STANDARD, as far as it has a title and a maker.
 */
import { lensOf, project } from "./masks.mjs";
import { screenOf } from "./letters.mjs";
import { ENTRANCES, TITLE, blockSpots, roomOfTitle, spotsOfTitle } from "./title.mjs";

const FPS = 60;
/** How far rays go. Beyond it lies haze, and in the page no land. */
const REACH = 150;
/** Rays across and up the picture for sky and distance, and every how many frames they are sent. */
const GRID = [24, 14], EVERY = 6;
export const WORDS = { free: ["by"], see: ["who", "tall", "share", "miss"], letters: ["most"], sky: ["least", "most"], far: ["least"], turn: ["most"], light: ["least"], apart: ["pairs", "who", "least"] };
const FILL = { free: { by: 0.5 }, see: { who: "maker", tall: 0.03, share: 0.6, miss: 6 }, letters: { most: 0.05 }, sky: { least: 0, most: 1 }, far: { least: 0 }, turn: { most: 720 }, light: { least: 0 }, apart: { pairs: [], least: 0.12 } };
const STANDARD = (shot) => [{ what: "free", by: 0.3 }, ...(shot.maker ? [{ what: "see" }] : []), ...(shot.title ? [{ what: "letters" }] : []), { what: "sky" }, { what: "far" }, { what: "turn" }];

/** The frame from which on the whole name stands, 0 for a shot without one. */
const standsAt = ({ title }) => (title ? (title.on ?? TITLE.on) + (title.over || ENTRANCES[title.by ?? TITLE.by]) : 0);
/**
 * How far somebody's coat has to be from the quarter of their surroundings that is most like it, and how close to that a
 * place may come before one has to look oneself. Read off from 308 pictures of the maker at five places in four looks. The
 * forty lowest and a sample of the others were judged by eye: up to 0.13 they were hard to find in every one, orange on
 * pale peach or before an orange wood, between 0.14 and 0.17 in some, from 0.18 on in none.
 */
export const COAT = { least: 0.15, unsure: 0.03 };
/** The needs of a shot in full words. A title is only looked at from the frame on in which it stands. */
export function needsOf(shot) {
  const stands = standsAt(shot);
  return (shot.needs ?? STANDARD(shot)).map((n) => ({ from: ["letters", "light"].includes(n.what) ? stands : 0, to: shot.frames - 1, ...FILL[n.what], ...(n.what === "apart" && n.who ? { least: COAT.least } : {}), ...n }));
}
/** What is wrong with a list, for lib/shot.mjs. */
export function checkNeeds(needs, shot, bad) {
  needs.forEach((n, i) => {
    const what = `needs[${i}] (${n.what ?? "?"})`;
    if (!WORDS[n.what]) { bad(`${what}: \`what\` is one of ${Object.keys(WORDS).join(", ")}`); return; }
    for (const k of Object.keys(n)) if (!["what", "from", "to", ...WORDS[n.what]].includes(k)) bad(`${what}: unknown word "${k}"`);
    const { from = 0, to = shot.frames - 1 } = n;
    if (!(from >= 0 && from <= to && to < shot.frames)) bad(`${what}: frames ${from} to ${to} are not in the shot`);
    if (["letters", "light"].includes(n.what) && !shot.title) bad(`${what}: the shot has no title`);
    if (n.what === "apart" && !n.pairs?.length === !n.who) bad(`${what}: it needs either \`pairs\` of points or \`who\``);
  });
}

/** A colour of the screen in OKLab, where equal steps look equal. */
export function oklab([r, g, b]) {
  const [x, y, z] = [r, g, b].map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z), m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z), n = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * n, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * n, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * n];
}
/**
 * How well somebody can be told from what is behind and beside them in a picture: the distance between the colour of their
 * coat and the quarter of the ring around them that is most like it. Hue counts more than light, for an orange coat is found
 * on grey stone of the same brightness, but not before an orange wood that is a little darker. Null when they are too small.
 */
export function standsOut(pixels, [w, h], camera, { x, y, z, kind }) {
  const high = kind === "maker" ? 1.8 : 1.1, feet = project([x, y, z], camera, [w, h]), head = project([x, y + high, z], camera, [w, h]);
  if (!feet || !head || feet[1] - head[1] < 12) return null;
  const tall = feet[1] - head[1], one = h / 2 / Math.tan((camera.fov * Math.PI) / 360) / feet[2], step = Math.max(1, Math.floor(one / 24)), coat = [], around = [];
  for (let v = Math.max(0, Math.floor(head[1] - one)); v < Math.min(h, feet[1] + one); v += step) for (let u = Math.max(0, Math.floor(feet[0] - one * 1.2)); u < Math.min(w, feet[0] + one * 1.2); u += step) {
    const t = (feet[1] - v - 0.5) / tall, side = (u + 0.5 - feet[0] - (head[0] - feet[0]) * t) / one, up = t * high, i = (v * w + u) * 4, far = Math.hypot(side, up - Math.max(0.17 * high, Math.min(0.8 * high, up)));
    if (up > 0.28 * high && up < 0.72 * high && Math.abs(side) < 0.18) coat.push(oklab([pixels[i], pixels[i + 1], pixels[i + 2]]));
    else if (far > 0.5 && far < 1) around.push(oklab([pixels[i], pixels[i + 1], pixels[i + 2]]));
  }
  if (coat.length < 4 || around.length < 12) return null;
  const own = [0, 1, 2].map((k) => middle(coat.map((c) => c[k]))), far = around.map((c) => Math.hypot(c[0] - own[0], 2.5 * (c[1] - own[1]), 2.5 * (c[2] - own[2]))).sort((a, b) => a - b);
  return far[far.length >> 2];
}
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const percent = (v) => `${Math.round(v * 100)} %`, runsOf = (frames, each) => frames.reduce((out, f) => { if (out.length && out.at(-1)[1] === f - each) out.at(-1)[1] = f; else out.push([f, f]); return out; }, []);

export class Place {
  /** `world` answers get(x, y, z) and raycast(...), `blockDef` tells what a block is. Whoever is in a hurry looks at every `each`th frame only. */
  constructor(shot, { world, blockDef, letters = null, aspect = 16 / 9, each = 1 }) {
    Object.assign(this, { shot, world, blockDef, view: [aspect, 1], each });
    this.needs = needsOf(shot); this.rows = new Map(); this.last = null; this.cameras = new Map(); this.people = new Map(); this.colours = []; this.room = null;
    this.spots = shot.title && shot.title.at[1] !== null ? spotsOfTitle({ ...TITLE, ...shot.title }) : null;
    // Once the name stands, its letters hide people like everything else. Until then blocks are in the air.
    // Every single block of the letters: a hill that swallows no more than the leg of the last n makes an r of it.
    this.own = this.spots && letters ? blockSpots({ ...TITLE, ...shot.title }, letters(shot.title.small ?? TITLE.small)) : [];
    this.screen = this.spots && letters ? screenOf({ ...TITLE, ...shot.title }, letters(shot.title.small ?? TITLE.small)) : null; this.stands = standsAt(shot);
  }
  wants(what, frame) { return this.needs.filter((n) => n.what === what && frame >= n.from && frame <= n.to); }

  /** Takes the numbers of one frame. They have to come in order. */
  look(frame, camera, actors, sun = null) {
    const row = {};
    if (sun && this.wants("light", frame).length) row.light = this.sunOn(sun);
    if (this.wants("free", frame).length) row.free = this.nearest(camera);
    if (this.last?.frame === frame - 1) { const a = lensOf(this.last.camera, 1, 1).ahead, b = lensOf(camera, 1, 1).ahead; row.turn = (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 * FPS) / Math.PI; }
    for (const { who } of this.wants("see", frame)) (row.see ??= {})[who] = this.sight(who, camera, actors, frame >= this.stands ? this.screen : null);
    if (frame % EVERY === 0 && (this.wants("sky", frame).length || this.wants("far", frame).length)) Object.assign(row, this.wide(camera));
    if (this.spots && frame % EVERY === 0 && this.wants("letters", frame).length) { const room = this.crowded(); row.letters = this.reading(camera); if (!this.room || room.share > this.room.share) this.room = room; }
    this.rows.set(frame, row); this.last = { frame, camera: { ...camera } }; this.cameras.set(frame, this.last.camera);
    // For the pictures that come later: where they stand, as long as one sees most of them.
    for (const { who } of this.wants("apart", frame)) if (who && (row.see?.[who] ?? this.sight(who, camera, actors, frame >= this.stands ? this.screen : null)).share >= 0.6) this.people.set(`${who} ${frame}`, { ...actors.find((x) => x.kind === who || x.name === who) });
  }
  /** Frames in which a picture tells whether somebody can be found, `most` of them, evenly over the time in which it matters. */
  telling(most = 8) {
    const all = this.needs.filter((n) => n.what === "apart" && n.who).flatMap((n) => { const own = [...this.people.keys()].filter((k) => k.startsWith(`${n.who} `)).map((k) => Number(k.slice(n.who.length + 1))).filter((f) => f >= n.from && f <= n.to); return own.filter((_, i) => own.length <= most || Array.from({ length: most }, (_, k) => Math.round((k * (own.length - 1)) / (most - 1))).includes(i)); });
    return [...new Set(all)].sort((a, b) => a - b);
  }
  /** Takes a picture of a frame that has been looked at, RGBA, and compares what has to keep apart. Half of the pairs may be hidden by somebody. */
  paint(style, frame, pixels, [w, h]) {
    const camera = this.cameras.get(frame), reach = Math.max(1, Math.round(h / 270));
    if (!camera) return;
    const at = (p) => {
      const q = project(p, camera, [w, h]);
      if (!q || q[0] < reach || q[1] < reach || q[0] >= w - reach - 1 || q[1] >= h - reach - 1) return null;
      const sum = [0, 0, 0]; let n = 0;
      for (let y = Math.floor(q[1]) - reach; y <= q[1] + reach; y++) for (let x = Math.floor(q[0]) - reach; x <= q[0] + reach; x++, n++) for (let k = 0; k < 3; k++) sum[k] += pixels[(y * w + x) * 4 + k];
      return oklab(sum.map((v) => v / n));
    };
    for (const need of this.wants("apart", frame)) {
      if (need.who) { const body = this.people.get(`${need.who} ${frame}`), far = body && standsOut(pixels, [w, h], camera, body); if (far) this.colours.push({ need, style, frame, far }); continue; }
      const far = need.pairs.map(([p, q]) => [at(p), at(q)]).filter(([a, b]) => a && b).map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); if (far.length) this.colours.push({ need, style, frame, far: middle(far) });
    }
  }
  /** The nearest thing around the lens, up to three blocks away. In water there is no room at all. */
  nearest({ x, y, z }) {
    const { world, blockDef } = this, own = blockDef(world.get(Math.floor(x), Math.floor(y), Math.floor(z)));
    if (own.shape === "liquid") return { by: 0, what: own.name };
    let by = 3, what = null;
    for (let cy = Math.floor(y - 3); cy <= y + 3; cy++) for (let cz = Math.floor(z - 3); cz <= z + 3; cz++) for (let cx = Math.floor(x - 3); cx <= x + 3; cx++) {
      const state = world.get(cx, cy, cz);
      if (!state || blockDef(state).shape === "liquid") continue;
      const d = Math.hypot(Math.max(cx - x, 0, x - cx - 1), Math.max(cy - y, 0, y - cy - 1), Math.max(cz - z, 0, z - cz - 1));
      if (d < by) { by = d; what = blockDef(state).name; }
    }
    return { by, what };
  }
  /** How squarely the sun shines on the front of the letters. */
  sunOn(sun) { const { front } = frontOf(this.shot.title); return front[0] * sun.x + front[2] * sun.z; }
  ray({ x, y, z }, p, short = 0) { const v = [p[0] - x, p[1] - y, p[2] - z], far = Math.hypot(...v); return this.world.raycast(x, y, z, v[0] / far, v[1] / far, v[2] / far, far - short); }
  within(p, camera) { const q = project(p, camera, this.view); return q && q[0] >= 0 && q[0] <= this.view[0] && q[1] >= 0 && q[1] <= 1 ? q : null; }
  /** How tall somebody is in the picture, and how much of them can be seen: head, chest, hips and both sides. */
  sight(who, camera, actors, screen = null) {
    const a = actors.find((x) => x.kind === who || x.name === who);
    if (!a) return { tall: 0, share: 0, by: "nobody is there" };
    const c = Math.cos(camera.yaw), s = Math.sin(camera.yaw), high = a.kind === "maker" ? 1.8 : 1.1, points = [[0, 0.9], [0, 0.62], [0, 0.35], [-0.25, 0.6], [0.25, 0.6]].map(([side, up]) => [a.x + c * side, a.y + up * high, a.z - s * side]);
    const head = project([a.x, a.y + high, a.z], camera, this.view), feet = project([a.x, a.y, a.z], camera, this.view), inside = points.filter((p) => this.within(p, camera)), by = {};
    const free = inside.filter((p) => { const hit = this.ray(camera, p, 0.35); if (hit) { const { name } = this.blockDef(hit.state); by[name] = (by[name] ?? 0) + 1; } else if (screen?.(camera, p)) { by["the letters"] = (by["the letters"] ?? 0) + 1; return false; } return !hit; });
    return { tall: head && feet ? Math.abs(head[1] - feet[1]) : 0, share: free.length / points.length, by: inside.length < points.length ? "out of the picture" : Object.keys(by).sort((p, q) => by[q] - by[p])[0] ?? null };
  }
  /** Share of sky, and how far away the land is in the middle of all rays that meet some. */
  wide(camera) {
    const { x, y, z, ahead, right, up } = lensOf(camera, ...this.view), [n, m] = GRID, met = [];
    let sky = 0;
    for (let row = 0; row < m; row++) for (let col = 0; col < n; col++) {
      const sx = (2 * (col + 0.5)) / n - 1, sy = 1 - (2 * (row + 0.5)) / m, v = [0, 1, 2].map((k) => ahead[k] + right[k] * sx + up[k] * sy), l = Math.hypot(...v), hit = this.world.raycast(x, y, z, v[0] / l, v[1] / l, v[2] / l, REACH, { liquids: true });
      if (hit) met.push(hit.distance); else if (v[1] > 0) sky++; else met.push(REACH);
    }
    met.sort((a, b) => a - b);
    return { sky: sky / (n * m), far: met[met.length >> 1] ?? REACH };
  }
  /** How much of the title is in the picture, and how much of that the land hides. */
  reading(camera) {
    const seen = this.spots.filter((p) => this.within(p, camera)), by = {};
    let hidden = 0;
    for (const p of seen) { const hit = this.ray(camera, p, 0.8); if (hit) { hidden++; const { name } = this.blockDef(hit.state); by[name] = (by[name] ?? 0) + 1; } }
    return { inside: seen.length / this.spots.length, hidden: hidden / Math.max(1, seen.length), by: Object.keys(by).sort((p, q) => by[q] - by[p])[0] ?? null };
  }
  /** Blocks inside of the letters, or right before and behind them: the share of the name that has no room. It is asked while the shot is played, so what the shot builds or clears away counts. */
  crowded() {
    const { front } = frontOf(this.shot.title), { world, blockDef } = this;
    const bad = this.spots.map((p) => [0, 1, -1].map((k) => world.get(Math.floor(p[0] + front[0] * k), Math.floor(p[1]), Math.floor(p[2] + front[2] * k))).find((s) => s && blockDef(s).shape !== "liquid")).filter(Boolean);
    const lost = this.own.map((p) => world.get(...p.map(Math.floor))).filter((s) => s && blockDef(s).shape !== "liquid");
    return { share: Math.max(bad.length / this.spots.length, lost.length > this.own.length / 1000 ? 0.0101 + lost.length / this.own.length : 0), by: bad.length || lost.length ? blockDef(bad[0] ?? lost[0]).name : null };
  }

  /**
   * One line for every need: { what, ok, text, miss }. `miss` is 0 when it is met and grows with what is missing. What needs
   * a picture is left out as long as there is none.
   */
  report() {
    return this.needs.map((n) => {
      if (n.what === "apart") {
        const own = this.colours.filter((c) => c.need === n);
        if (!own.length) return null;
        const w = own.reduce((a, c) => (c.far < a.far ? c : a)), each = [...new Set(own.map((c) => c.style))].map((s) => `${s} ${Math.min(...own.filter((c) => c.style === s).map((c) => c.far)).toFixed(2)}`).join(", ");
        if (n.who) {
          const ok = w.far >= n.least, close = Math.abs(w.far - n.least) < COAT.unsure, shots = new Set(own.map((c) => c.frame)).size;
          return { what: n.what, ok, close, miss: ok ? 0 : 0.3 + (n.least - w.far) * 8, text: `${n.who}'s coat ${ok ? "keeps apart from" : "drowns in"} what is around it: ${w.far.toFixed(2)} at worst, in ${w.style} in frame ${w.frame}, ${n.least} are needed (${each}). ${close ? "That is too close to call, so look at this picture" : "Sure"}, from ${shots} ${shots === 1 ? "picture" : "pictures"} in each look` };
        }
        return { what: n.what, ok: w.far >= n.least, miss: w.far >= n.least ? 0 : 0.3 + (n.least - w.far) * 5, text: `apart from what is around it: at least ${w.far.toFixed(2)}, in ${w.style} in frame ${w.frame}, ${n.least} are needed (${each})` };
      }
      const rows = [...this.rows].filter(([f]) => f >= n.from && f <= n.to), frames = `frames ${n.from} to ${n.to}`, tell = (ok, text, miss = ok ? 0 : 1) => ({ what: n.what, ok, miss: ok ? 0 : miss, text });
      const worst = (pick, better = Math.min) => rows.filter(([, r]) => pick(r) !== undefined).reduce((a, [f, r]) => (a === null || better(pick(r), a.v) !== a.v ? { f, v: pick(r), r } : a), null);
      if (n.what === "free") {
        const w = worst((r) => r.free?.by);
        return w ? tell(w.v >= n.by, `the way of the camera: ${w.v >= 3 ? "nothing within 3 blocks of the lens" : `${w.r.free.what} is ${w.v.toFixed(2)} blocks from the lens in frame ${w.f}`}, ${n.by} are needed`, 1 + (n.by - w.v) + rows.filter(([, r]) => r.free.by < n.by).length / 20) : tell(false, "the way of the camera was not looked at");
      }
      if (n.what === "turn") { const w = worst((r) => r.turn, Math.max); return tell(!w || w.v <= n.most, `the lens turns by at most ${w ? w.v.toFixed(0) : 0} degrees a second${w ? `, in frame ${w.f}` : ""}, ${n.most} are allowed in ${frames}`, w ? w.v / n.most : 1); }
      if (n.what === "see") {
        const at = rows.map(([f, r]) => [f, r.see[n.who]]), lost = at.filter(([, s]) => s.share < n.share), small = at.filter(([, s]) => s.share >= n.share).reduce((a, x) => (!a || x[1].tall < a[1].tall ? x : a), null), gaps = runsOf(lost.map(([f]) => f), this.each).filter(([a, b]) => b - a + this.each > n.miss);
        const why = ([a, b]) => { const by = {}; for (const [f, s] of lost) if (f >= a && f <= b) by[s.by] = (by[s.by] ?? 0) + 1; const top = Object.keys(by).sort((p, q) => by[q] - by[p])[0]; return `${a} to ${b} (${top})`; };
        return tell(!gaps.length && !!small && small[1].tall >= n.tall, `${n.who}: ${gaps.length ? `lost in frames ${gaps.map(why).join(", ")}` : "never lost"}${small ? `, smallest in frame ${small[0]} with ${(small[1].tall * 100).toFixed(1)} % of the height of the picture` : ""}, ${(n.tall * 100).toFixed(1)} % are needed in ${frames}`, 0.5 + gaps.reduce((a, [f, t]) => a + t - f + 1, 0) / 30 + Math.max(0, n.tall - (small?.[1].tall ?? 0)) * 10);
      }
      if (n.what === "letters") {
        if (!this.spots) return tell(false, "the letters: the title stands on the ground, so only the running scene knows where");
        const room = this.room ?? { share: 0 }, w = rows.filter(([, r]) => r.letters?.inside >= 0.6).reduce((a, [f, r]) => (!a || r.letters.hidden > a.r.letters.hidden ? { f, r } : a), null), hidden = w?.r.letters.hidden ?? 0;
        return tell(room.share <= 0.01 && !!w && hidden <= n.most, `the letters: ${room.share > 0.01 ? `${room.by} takes the room of ${percent(room.share)} of them` : "they have room"}${w ? `, ${hidden ? `${w.r.letters.by} hides ${percent(hidden)} at worst, in frame ${w.f}` : "nothing hides them"}` : ", but less than 60 % of them are ever in the picture"}, ${percent(n.most)} may be hidden`, 0.5 + room.share * 10 + hidden * 4);
      }
      if (n.what === "sky") { const a = worst((r) => r.sky), b = worst((r) => r.sky, Math.max); return tell(!!a && a.v >= n.least && b.v <= n.most, a ? `the sky: ${percent(a.v)} of the picture in frame ${a.f} to ${percent(b.v)} in frame ${b.f}, ${percent(n.least)} to ${percent(n.most)} are wanted in ${frames}` : "the sky was not looked at", a ? 0.3 + (Math.max(0, n.least - a.v) + Math.max(0, b.v - n.most)) * 5 : 1); }
      if (n.what === "light") { const w = worst((r) => r.light); return tell(!!w && w.v >= n.least, w ? `the light: the sun stands ${w.v < 0 ? "behind" : "before"} the letters, ${w.v.toFixed(2)} in frame ${w.f}, ${n.least} are needed` : "the light was not looked at", w ? 0.3 + (n.least - w.v) * 2 : 1); }
      const w = worst((r) => r.far);
      return tell(!!w && w.v >= n.least, w ? `how far one sees: half of the land in the picture is further than ${w.v.toFixed(0)} blocks in frame ${w.f}, ${n.least} are needed in ${frames}` : "how far one sees was not looked at", w ? 0.3 + (n.least - w.v) / 40 : 1);
    }).filter(Boolean);
  }
}
/** The middle of a title and the way it faces. */
export function frontOf(title) { const { sin, cos } = roomOfTitle(title); return { front: [sin, 0, cos], right: [cos, 0, -sin] }; }
export const tellNeed = ({ ok, text }) => `${ok ? "good " : "MISSING"}  ${text}`;

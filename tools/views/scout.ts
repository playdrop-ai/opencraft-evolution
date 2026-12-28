/**
 * Picks repeatable camera positions, so every style and every round is judged in the same places. Reads the world only.
 * A good view has some sky, a clear foreground, depth, and several materials. Caves, water and Waylamps get their own.
 */
import { SEA, stateId } from "../../src/contract";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { REGION_KEYS, World, type RegionKey } from "../../src/world";

export interface View {
  name: string; region: RegionKey; pos: [number, number, number]; look: [number, number]; score: number;
  /** An hour of its own, and whether the Hush lies on it. */
  time?: number; hush?: boolean;
  /** Blocks to set before the picture, as tools/shot.mjs --put takes them. */
  put?: string[];
  /** Picked by hand: a new search leaves it as it is. */
  kept?: boolean;
}

const EYE = 1.62, FAR = 88, RAD = Math.PI / 180;
/** Same direction as the game camera: yaw 0 looks along -z, a positive yaw turns left, a positive pitch looks up. */
const toward = (yaw: number, pitch: number): [number, number, number] => {
  const c = Math.cos(pitch * RAD);
  return [-Math.sin(yaw * RAD) * c, Math.sin(pitch * RAD), -Math.cos(yaw * RAD) * c];
};

interface Frame { sky: number; near: number; depth: number; kinds: number; water: number }
function frame(world: World, x: number, y: number, z: number, yaw: number, pitch: number): Frame {
  let sky = 0, near = 0, water = 0, n = 0;
  const seen = new Map<number, number>(), bands = [0, 0, 0, 0];
  for (let v = -24; v <= 24; v += 8) for (let u = -40; u <= 40; u += 8) {
    const [dx, dy, dz] = toward(yaw - u, pitch + v), hit = world.raycast(x, y, z, dx, dy, dz, FAR, { liquids: true });
    n++;
    if (!hit) { sky++; continue; }
    if (hit.distance < 2.5) near++;
    bands[hit.distance < 6 ? 0 : hit.distance < 18 ? 1 : hit.distance < 42 ? 2 : 3]++;
    const id = stateId(hit.state);
    if (id === BLOCK.water) water++;
    seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  const depth = bands.filter((b) => b / n > 0.06).length;
  return { sky: sky / n, near: near / n, depth, kinds: [...seen.values()].filter((c) => c > 1).length, water: water / n };
}
const rate = (f: Frame, sky: number): number => f.depth * 1.4 + Math.min(f.kinds, 9) * 0.5 - Math.abs(f.sky - sky) * 7 - f.near * 9;

/** Best direction at one spot. */
function best(world: World, name: string, region: RegionKey, x: number, y: number, z: number, sky: number, extra: (f: Frame, yaw: number) => number = () => 0): View {
  let top: View | null = null;
  for (let yaw = -180; yaw < 180; yaw += 20) {
    const pitch = sky > 0 ? -5 : -2, f = frame(world, x, y, z, yaw, pitch), score = rate(f, sky) + extra(f, yaw);
    if (!top || score > top.score) top = { name, region, pos: [x, Math.round(y * 100) / 100, z], look: [yaw, pitch], score: Math.round(score * 100) / 100 };
  }
  return top!;
}

/** Up to `count` spots whose column lies in `region`, nearest to the start first. */
function spots(world: World, region: RegionKey, count: number): [number, number][] {
  const out: [number, number][] = [];
  for (let ring = 0; ring <= 26 && out.length < count; ring++) for (let i = -ring; i <= ring && out.length < count; i++) {
    for (const [a, b] of ring === 0 ? [[0, 0]] : [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
      const x = a * 24 + 0.5, z = b * 24 + 0.5;
      const inside = [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]].every(([dx, dz]) => world.regionAt(x + dx, z + dz) === region);
      if (inside && out.length < count && !out.some(([p, q]) => Math.abs(p - x) + Math.abs(q - z) < 40)) out.push([x, z]);
    }
  }
  return out;
}
/** Nobody looks at a wood from the top of a tree. */
const GROWN = new Set<string>(["leaf", "wood"]);
/** Height to stand at: the first dry gap of two cells above solid ground, or null. */
function stand(world: World, x: number, z: number, from: number, to: number): number | null {
  const step = from < to ? 1 : -1;
  for (let y = from; y !== to; y += step) {
    const ground = world.get(x, y - 1, z);
    if (ground !== 0 && stateId(ground) !== BLOCK.water && !GROWN.has(blockDef(ground).family) && world.boxesAt(x, y - 1, z).length > 0 && world.get(x, y, z) === 0 && world.get(x, y + 1, z) === 0) return y;
  }
  return null;
}

/** A dry place to stand with open water a few steps away, within the loaded land around a spot. */
function shoreline(world: World, x: number, z: number): [number, number, number] | null {
  for (let r = 0; r <= 64; r += 4) for (let i = -r; i <= r; i += 4) for (const [a, b] of [[i, -r], [i, r], [-r, i], [r, i]]) {
    const px = x + a, pz = z + b, y = stand(world, px, pz, SEA + 6, SEA - 1);
    if (y === null) continue;
    const wet = [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([dx, dz]) => [0, 1, 2].every((k) => stateId(world.get(px + dx + Math.sign(dx) * k * 3, SEA - 1, pz + dz + Math.sign(dz) * k * 3)) === BLOCK.water));
    if (wet) return [px, y, pz];
  }
  return null;
}

export function scout(seed: number, perRegion = 5): View[] {
  const world = new World(seed), views: View[] = [];
  let shore: View | null = null, cave: View | null = null;
  for (const region of REGION_KEYS) {
    if (region === "caves") continue;
    let top: View | null = null;
    for (const [x, z] of spots(world, region, perRegion)) {
      world.load(x, z, 6);
      const y = stand(world, x, z, 126, SEA);
      if (y !== null) {
        const v = best(world, region, region, x, y + EYE, z, 0.36);
        if (!top || v.score > top.score) top = v;
        const bank = shoreline(world, x, z);
        const w = bank && best(world, "water", region, bank[0], bank[1] + EYE, bank[2], 0.36, (f) => (f.water > 0.08 ? 6 : -20) + Math.min(f.water, 0.3) * 20);
        if (w && w.score > 0 && (!shore || w.score > shore.score)) shore = w;
      }
      for (let deep = 8; deep < 34; deep += 6) {
        const c = stand(world, x, z, deep, 36);
        if (c === null || world.regionAt(x, z, c) !== "caves") continue;
        const v = best(world, "caves", "caves", x, c + EYE, z, 0);
        if (!cave || v.score > cave.score) cave = v;
      }
      for (const [cx, cz] of around(x, z, 7)) world.unloadChunk(cx, cz);
    }
    if (top) views.push(top);
  }
  if (cave) views.push(cave);
  if (shore) views.push(shore);
  const lamp = world.waylamps[0];
  if (lamp) {
    const x = Math.floor(lamp.arrive.x) + 0.5, z = Math.floor(lamp.arrive.z) + 0.5;
    world.load(x, z, 6);
    const y = stand(world, x, z, 126, SEA);
    // Its tower belongs into the picture, a little beside the middle or in it.
    const toLamp = Math.atan2(x - lamp.x - 0.5, z - lamp.z - 0.5) / RAD, off = (yaw: number): number => Math.abs(((((yaw - toLamp) % 360) + 540) % 360) - 180);
    if (y !== null) views.push(best(world, "waylamp", world.regionAt(x, z), x, y + EYE, z, 0.4, (_, yaw) => (off(yaw) < 25 ? 20 : 0)));
  }
  return [...views, ...lampViews(world, views)];
}

/** A Waylamp that burns on a clear night, and a lit camp seen through the Hush. */
export function lampViews(world: World, views: readonly View[]): View[] {
  const out: View[] = [], shrine = besideWaylamp(world, views);
  if (shrine) out.push(shrine);
  const camp = lookForCamp(world, views.filter((v) => v.name !== "caves" && v.name !== "waylamp"));
  if (camp) out.push(camp);
  return out;
}
/** The Waylamp nearest to a view, so that the lit picture shows the same one as the picture by day. Without a view the first. */
export function nearestLamp<T extends { x: number; z: number }>(lamps: readonly T[], view: Pick<View, "pos"> | undefined): T | undefined {
  if (!view) return lamps[0];
  const far = (l: T): number => Math.hypot(l.x - view.pos[0], l.z - view.pos[2]);
  return [...lamps].sort((a, b) => far(a) - far(b))[0];
}
/** What a search found, except where somebody has picked a view by hand. Kept views that the search no longer knows stay too. */
export function keepPicked(before: readonly View[], found: readonly View[]): View[] {
  const picked = before.filter((v) => v.kept);
  return [...found.map((v) => picked.find((p) => p.name === v.name) ?? v), ...picked.filter((p) => !found.some((v) => v.name === p.name))];
}
/** A spot about 13 m from that Waylamp that sees the lamp, its foot and the ground it lights. */
function besideWaylamp(world: World, views: readonly View[]): View | null {
  const site = nearestLamp(world.waylamps, views.find((v) => v.name === "waylamp"));
  let top: View | null = null;
  if (!site) return null;
  world.load(site.x, site.z, 6);
  for (let turn = 0; turn < 360; turn += 10) for (const far of [12, 14]) {
    const x = Math.floor(site.x + Math.sin(turn * RAD) * far) + 0.5, z = Math.floor(site.z + Math.cos(turn * RAD) * far) + 0.5, y = stand(world, x, z, Math.floor(site.y) + 6, SEA);
    if (y === null || Math.abs(y - site.y) > 5) continue;
    const eye = y + EYE, sees = (h: number): boolean => {
      const to = [site.x + 0.5 - x, site.y + h - eye, site.z + 0.5 - z], long = Math.hypot(to[0], to[1], to[2]);
      return !world.raycast(x, eye, z, to[0] / long, to[1] / long, to[2] / long, long - 0.9, { liquids: true });
    };
    const yaw = Math.round(Math.atan2(x - site.x - 0.5, z - site.z - 0.5) / RAD) + 12, pitch = Math.round(Math.atan2(site.y - eye, far) / RAD) - 3, f = frame(world, x, eye, z, yaw, pitch);
    const score = rate(f, 0.35) + (sees(0.6) ? 4 : -8) + (sees(-1) ? 1 : 0) + (sees(-2) ? 1 : 0);
    if (!top || score > top.score) top = { name: "waylamp_lit", region: world.regionAt(x, z), pos: [x, Math.round(eye * 100) / 100, z], look: [yaw, pitch], score: Math.round(score * 100) / 100, time: 0.75, put: [`waylamp_lit@${site.x},${site.y},${site.z}`] };
  }
  return top;
}
/** The same views as before, with the lit ones looked for again. */
export function relight(seed: number, views: readonly View[]): View[] {
  const byDay = views.filter((v) => v.time === undefined);
  return keepPicked(views, [...byDay, ...lampViews(new World(seed), byDay)]);
}
/** Level ground 45 m from a known viewpoint, with nothing between it and the eye. */
function lookForCamp(world: World, from: readonly View[]): View | null {
  let top: View | null = null;
  for (const v of from) {
    const [x, y, z] = v.pos;
    world.load(x, z, 6);
    for (let yaw = -180; yaw < 180; yaw += 4) for (const far of [44, 46]) {
      const [dx, , dz] = toward(yaw, 0), cx = Math.floor(x + dx * far), cz = Math.floor(z + dz * far), floor = stand(world, cx, cz, 110, SEA);
      if (floor === null) continue;
      let level = 0, seen = 0;
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (world.get(cx + a, floor, cz + b) === 0 && world.boxesAt(cx + a, floor - 1, cz + b).length > 0) level++;
      for (const [a, b] of [[0, 0], [2, 1], [-2, 1], [-1, -2], [2, -2]]) for (const up of [0.4, 1.2]) {
        const to = [cx + a + 0.5 - x, floor + up - y, cz + b + 0.5 - z], long = Math.hypot(to[0], to[1], to[2]);
        if (!world.raycast(x, y, z, to[0] / long, to[1] / long, to[2] / long, long - 1.2, { liquids: true })) seen++;
      }
      // The ground has to show too, or nobody sees what the lamps light.
      let ground = 0;
      for (let a = -3; a <= 3; a += 2) for (let b = -3; b <= 3; b += 2) {
        const to = [cx + a + 0.5 - x, floor + 0.05 - y, cz + b + 0.5 - z], long = Math.hypot(to[0], to[1], to[2]);
        if (!world.raycast(x, y, z, to[0] / long, to[1] / long, to[2] / long, long - 0.6, { liquids: true })) ground++;
      }
      const score = level / 7 + seen + ground, pitch = Math.round(Math.atan2(floor + 2 - y, far) / RAD) - 1;
      if (top && score <= top.score) continue;
      const put = [
        `lantern@${cx + 2},${floor},${cz + 1}`, `lantern@${cx - 2},${floor},${cz + 1}`, `lantern@${cx - 1},${floor},${cz - 2}`, `lantern@${cx + 3},${floor},${cz - 3}`,
        `crafting_table@${cx},${floor},${cz}`, `furnace:32@${cx + 1},${floor},${cz}`, `chest@${cx - 2},${floor},${cz - 1}`, `red_wool@${cx},${floor},${cz + 1}`,
        ...[0, 1, 2].flatMap((h) => [`oak_log@${cx + 2},${floor + h},${cz - 2}`, `oak_planks@${cx + 1},${floor + h},${cz - 3}`, `oak_planks@${cx},${floor + h},${cz - 3}`]),
      ];
      top = { name: "camp_lit", region: v.region, pos: [x, y, z], look: [yaw, pitch], score: Math.round(score * 100) / 100, time: 0.75, hush: true, put };
    }
  }
  return top;
}
const around = (x: number, z: number, r: number): [number, number][] => {
  const cx = Math.floor(x / 16), cz = Math.floor(z / 16), out: [number, number][] = [];
  for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) out.push([cx + a, cz + b]);
  return out;
};

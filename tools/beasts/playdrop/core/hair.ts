/** Hair that stands off the body: manes, ruffs, crests, tufts. Real strands of geometry, so it needs no transparency. */
import { add, cross, dot, len, mixV, mul, norm, random, shade, sub, type RGB, type V3 } from './math';
import type { Hold, Sheet } from './sheet';
import { BUNDLES, LONG, strandGain } from './strands';
import type { Colors, Hair, Level } from './types';

export interface Ground { points: V3[]; normals: V3[]; holds: Hold[]; tris: [number, number, number][]; bone: (hold: Hold) => string }

interface Dye { hair: Hair; coat: Colors }

/** `cards` takes the hair of level 5, which has its own material; the thick locks of levels 3 and 4 go on the body. */
export function growHair(sheet: Sheet, cards: Sheet, hair: Hair, coat: Colors, ground: Ground, level: Level, seed: number, share: number, home: (p: V3, bone: string) => V3): void {
  if (hair.only && !hair.only.includes(level) || hair.when && !hair.when(coat)) return;
  const roll = random(seed * 7919 + 31), { points, normals, holds, tris } = ground, fine = level === 5;
  const per = hair.thick * (fine ? share * 0.36 : level === 4 ? 0.13 : 0.075);
  const wide = fine ? Math.min(hair.width * 5.5, hair.length * 0.7) : hair.width * (level === 4 ? 4 : 5.4), reach = hair.length * (fine ? 1.06 : level === 4 ? 1.05 : 1.1);
  // Roots are spread evenly: throw many, keep those that are far enough from the ones already there. So locks lie like
  // tiles, each over the gap between the two before it, and no bald patch is left.
  const taken = new Map<string, V3[]>(), cell = 1 / Math.sqrt(per), free = (p: V3, gap: number): boolean => {
    const [x, y, z] = [0, 1, 2].map(i => Math.floor(p[i] / cell)), n = Math.ceil(gap / cell);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) for (const q of taken.get(`${x + i},${y + j},${z + k}`) ?? []) if (len(sub(p, q)) < gap) return false;
    const key = `${x},${y},${z}`, list = taken.get(key); if (list) list.push(p); else taken.set(key, [p]);
    return true;
  };
  let owed = 0.5;
  for (const [a, b, c] of tris) {
    const pa = points[a], pb = points[b], pc = points[c];
    const mid = mul(add(add(pa, pb), pc), 1 / 3), bone = ground.bone(holds[a]);
    const w = hair.where(home(mid, bone), normals[a], bone, coat);
    if (w <= 0) continue;
    const area = len(cross(sub(pb, pa), sub(pc, pa))) / 2, gap = 0.82 / Math.sqrt(per * w);
    owed += area * per * w * 7;
    const n = Math.floor(owed);
    owed -= n;
    for (let i = 0; i < n; i++) {
      let u = roll(), v = roll();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const root = add(pa, add(mul(sub(pb, pa), u), mul(sub(pc, pa), v)));
      if (!free(root, gap)) continue;
      const nor = norm(mixV(normals[a], normals[b], 0.5)), r = roll(), size = fine ? 0.72 + 0.5 * roll() : 0.86 + 0.28 * roll();
      const place = home(root, bone), lie = typeof hair.lie === 'function' ? hair.lie(place) : hair.lie;
      const jig: V3 = [roll() - 0.5, roll() - 0.5, roll() - 0.5];
      let way = norm(add(norm(lie), mul(jig, fine ? 0.5 : 0.22)));
      // Lay it along the skin, then lift it a little.
      way = norm(sub(way, mul(nor, dot(way, nor))));
      const lift = hair.lift ?? 0.3, start = norm(add(mul(way, 1 - lift), mul(nor, lift + 0.12))), end = norm(add(way, add(mul(nor, lift * 0.2), [0, -0.25 * (1 - lift), 0])));
      const L = reach * size, W = Math.max(wide, fine ? 0 : gap * 1.15) * (0.85 + 0.3 * roll());
      const p0 = add(root, mul(nor, -Math.min(0.012, reach * 0.12) * (fine ? 1 : 2))), p1 = add(p0, mul(start, L * 0.42)), p2 = add(p1, mul(norm(mixV(start, end, 0.6)), L * 0.34)), p3 = add(p2, mul(end, L * 0.3));
      const side = norm(cross(way, nor)), hold = holds[a];
      if (fine) card(cards, [p0, p1, p2, p3], side, nor, W, { hair, coat }, place, r, hold);
      else lock(sheet, [p0, p1, p2, p3], side, W, { hair, coat }, place, r, hold, level);
    }
  }
}

/** A strip with a bundle of strands on it, bent along the body. Both sides are drawn with the light of the skin below. */
function card(sheet: Sheet, p: V3[], side: V3, nor: V3, w: number, { hair, coat }: Dye, root: V3, r: number, hold: Hold): void {
  // Seen from the left or the right, each bundle makes two.
  const ids: number[] = [], pick = Math.floor(r * 997), from = pick % LONG / BUNDLES, turn = pick % (LONG * 2) < LONG ? 1 : -1;
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    const n = norm(add(nor, mul(side, s * 0.4)));
    // The picture is grey: make up for most of it. The rest is the shade that locks throw on each other.
    ids.push(sheet.point(add(p[i], mul(side, s * w * (0.5 - i * 0.04))), n, mul(hair.color(root, i / 3, r, coat), strandGain('long') * 0.92), hold, from + (s * turn < 0 ? 0.01 : 0.99) / BUNDLES, i / 3));
  }
  for (let i = 0; i < 3; i++) { const a = i * 2; for (const [x, y, z] of [[a, a + 1, a + 3], [a, a + 3, a + 2]]) { sheet.tri(ids[x], ids[y], ids[z]); sheet.tri(ids[x], ids[z], ids[y]); } }
}

export interface Coat { /** Colour of point `i` as triangle `t` shows it, shade included. */ tone: (t: [number, number, number], i: number) => RGB; /** Which way the hair of a bone lies. */ lie: (bone: string) => V3; /** 0 bare .. 1 full length. */ grows: (p: V3, bone: string) => number }

/** Level 5: short hair over the whole coat, one small card each, in the colour of the skin below. It gives a soft outline
 * and lets the edges of markings run into each other the way real fur does. */
export function growCoat(cards: Sheet, { points, normals, holds, tris, bone }: Ground, coat: Coat, length: number | undefined, most: number, bright: number, seed: number): void {
  const roll = random(seed * 6011 + 5), size = (t: [number, number, number]): number => len(cross(sub(points[t[1]], points[t[0]]), sub(points[t[2]], points[t[0]]))) / 2;
  const mid = (t: [number, number, number]): V3 => mul(add(add(points[t[0]], points[t[1]]), points[t[2]]), 1 / 3), leads = holds.map(bone);
  const full = tris.map(t => coat.grows(mid(t), leads[t[0]])), area = tris.reduce((s, t, i) => s + (full[i] > 0 ? size(t) : 0), 0);
  // As many as the budget allows; each covers its share of the skin and a good part of its neighbours.
  const each = area / most, L = length ?? Math.sqrt(each) * 1.25, W = Math.min(Math.sqrt(each) * 1.7, L * 1.5);
  let owed = 0.5;
  tris.forEach((t, k) => {
    if (full[k] <= 0) return;
    owed += size(t) / each;
    for (; owed >= 1; owed--) {
      let u = roll(), v = roll();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const [a, b, c] = t, near = 1 - u - v > u && 1 - u - v > v ? 0 : u > v ? 1 : 2, nor = norm(add(add(mul(normals[a], 1 - u - v), mul(normals[b], u)), mul(normals[c], v)));
      const root = add(points[a], add(mul(sub(points[b], points[a]), u), mul(sub(points[c], points[a]), v))), jig: V3 = [roll() - 0.5, roll() - 0.5, roll() - 0.5];
      const way = add(coat.lie(leads[t[near]]), mul(jig, 0.55)), flat = norm(sub(way, mul(nor, dot(way, nor)))), side = norm(cross(flat, nor)), l = L * full[k] * (0.8 + 0.4 * roll()), w = W * (0.85 + 0.3 * roll()) * (0.4 + 0.6 * full[k]);
      const tint = mul(coat.tone(t, t[near]), bright * (0.96 + 0.08 * roll())), from = (LONG + Math.floor(roll() * (BUNDLES - LONG))) / BUNDLES, turn = roll() < 0.5 ? 1 : -1, tip = add(add(root, mul(flat, l)), mul(nor, l * 0.07)), hold = holds[t[near]];
      const ids = [[root, -1, 0], [root, 1, 0], [tip, 1, 1], [tip, -1, 1]].map(([p, s, h]) => cards.point(add(add(p as V3, mul(side, (s as number) * w * 0.5)), mul(nor, h ? 0 : -l * 0.03)), nor, tint, hold, from + ((s as number) * turn < 0 ? 0.02 : 0.98) / BUNDLES, h as number));
      cards.tri(ids[0], ids[1], ids[2]); cards.tri(ids[0], ids[2], ids[3]);
    }
  });
}

/** A thick leaf-shaped lock with a ridge, for the toon and faceted levels. */
function lock(sheet: Sheet, p: V3[], side: V3, w: number, { hair, coat }: Dye, root: V3, r: number, hold: Hold, level: Level): void {
  const wide = [0.62, 1, 0.7], up = norm(cross(side, sub(p[2], p[0]))), rows = [0, 1, 2].map(i => {
    const s = mul(side, w * wide[i] * 0.5), o = mul(up, w * 0.26 * wide[i]);
    return [sub(p[i], s), add(p[i], o), add(p[i], s), sub(p[i], mul(o, 0.6))] as V3[];
  });
  // Round the lock and then along it is anticlockwise seen from outside, whichever way it lies.
  if (level === 3) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4, corners = i < 2 ? [rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j]] : [rows[2][j], rows[2][k], p[3]];
      const lit = j < 2 ? 1 : 0.8;
      sheet.face(corners, shade(hair.color(root, (i + 0.5) / 3, r, coat), lit), hold);
    }
    return;
  }
  const ids = rows.map((row, i) => row.map(q => sheet.point(q, norm(sub(q, mixV(p[i], p[Math.max(0, i - 1)], 0.2))), hair.color(root, i / 3, r, coat), hold)));
  const tip = sheet.point(p[3], norm(sub(p[3], p[2])), hair.color(root, 1, r, coat), hold);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    if (i < 2) { sheet.tri(ids[i][j], ids[i][k], ids[i + 1][k]); sheet.tri(ids[i][j], ids[i + 1][k], ids[i + 1][j]); } else sheet.tri(ids[2][j], ids[2][k], tip);
  }
}

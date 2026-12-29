/** The folds of one's own sleeve in the Real look: cloth that slid down an arm, and no stack of hoops. */
import { expect, it } from "vitest";
import { armOf, firstOfSleeve } from "../actors/arms-kit";

type Body = "player" | "second";
interface Relief { /** Way along the arm of every ring, metres. */ x: number[]; /** How far the cloth lies out against the mean of its neighbourhood, metres: for every ring a list by the way round the arm. */ out: number[][] }
/** The lower sleeve behind the bulge that hangs over the cuff. That one does go round, as it does on anybody who pushes a sleeve down. */
async function relief(body: Body, side: "L" | "R", small: boolean): Promise<Relief> {
  const p = await armOf(null, { body, side, small }), { array, count } = p.model.mesh.own!.attributes.position, first = firstOfSleeve(p), around = small ? 28 : 84, wide = around + 1, rows = (count - first) / 2 / wide;
  expect(Number.isInteger(rows)).toBe(true);
  // The left sleeve comes first. Its rings run from the shoulder to the cuff.
  const base = first + (side === "R" ? rows * wide : 0), wrist = Math.abs(p.model.bones.find((b) => b.name === `hand${side}`)!.at[0]), rings: { x: number; r: number[] }[] = [];
  for (let k = 0; k < rows; k++) {
    const x = Math.abs(array[(base + k * wide) * 3]), to = wrist - 0.014 - x; if (to < 0.035) break; if (to > 0.22) continue;
    const at = Array.from({ length: around }, (_, j) => [array[(base + k * wide + j) * 3 + 1], array[(base + k * wide + j) * 3 + 2]]), y = at.reduce((s, v) => s + v[0], 0) / around, z = at.reduce((s, v) => s + v[1], 0) / around;
    rings.push({ x, r: at.map((v) => Math.hypot(v[0] - y, v[1] - z)) });
  }
  return { x: rings.map((o) => o.x), out: rings.map(({ x, r }) => { const near = rings.filter((o) => Math.abs(o.x - x) < 0.022); return r.map((v, j) => v - near.reduce((s, o) => s + o.r[j], 0) / near.length); }) };
}
/** How far round the arm one can follow each crest that stands out by a millimetre and more, in degrees. A hoop has 360. */
function crests({ x, out }: Relief, reach: number): number[] {
  const around = out[0].length, name = (k: number, j: number): number => k * around + j, next = new Map<number, number>(), led = new Set<number>();
  // Rings lie up to 13 mm apart on a phone, further than a leaning crest climbs from one column to the next. So its place is that of the parabola through three rings.
  const place = (k: number, j: number): number => { const a = x[k] - x[k - 1], b = x[k + 1] - x[k], p = (out[k][j] - out[k - 1][j]) / a, q = (out[k + 1][j] - out[k][j]) / b, bend = (q - p) / (a + b); return bend < 0 ? Math.min(x[k + 1], Math.max(x[k - 1], (x[k - 1] + x[k]) / 2 - p / (2 * bend))) : x[k]; };
  const tops = Array.from({ length: around }, (_, j) => out.flatMap((r, k) => (k > 0 && k < out.length - 1 && r[j] > 0.001 && r[j] >= out[k - 1][j] && r[j] > out[k + 1][j] ? [k] : [])));
  for (let j = 0; j < around; j++) for (const k of tops[j]) {
    const to = (j + 1) % around, off = (q: number): number => Math.abs(place(q, to) - place(k, j)), best = tops[to].filter((q) => off(q) < reach && !led.has(name(q, to))).sort((a, b) => off(a) - off(b))[0];
    if (best !== undefined) { next.set(name(k, j), name(best, to)); led.add(name(best, to)); }
  }
  const all = tops.flatMap((l, j) => l.map((k) => name(k, j))), gone = new Set<number>(), long: number[] = [];
  // First those that begin somewhere, then what is left: closed ones.
  for (const from of [...all.filter((n) => !led.has(n)), ...all]) { let n: number | undefined = from, steps = 0; while (n !== undefined && !gone.has(n)) { gone.add(n); steps++; n = next.get(n); } if (steps) long.push((steps * 360) / around); }
  return long;
}

it.each([["player", false], ["second", false], ["player", true]] as const)("ends its folds at different places round the arm of %s, small: %s", async (body, small) => {
  for (const side of ["R", "L"] as const) {
    const cloth = await relief(body, side, small), all = crests(cloth, small ? 0.006 : 0.0035), sum = all.reduce((s, v) => s + v, 0), flat = cloth.out.flat();
    // Of a point on a crest: how long that crest is. The eye sees half of an arm, 180 degrees. On the right one of the first body it was 336, and the longest wound round it for 579.
    expect.soft(all.reduce((s, v) => s + v * v, 0) / sum, `${side} mean crest in degrees`).toBeLessThan(150);
    // Two folds may join end to end. None closes to a ring.
    expect.soft(Math.max(...all), `${side} longest crest in degrees`).toBeLessThan(300);
    // They are folds still.
    expect.soft(Math.sqrt(flat.reduce((s, v) => s + v * v, 0) / flat.length) * 1000, `${side} depth in millimetres`).toBeGreaterThan(1.3);
  }
});

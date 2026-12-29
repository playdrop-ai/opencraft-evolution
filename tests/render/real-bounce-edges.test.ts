/** Daylight where it could go wrong at the borders of what is known: the edge of the block window, crowns of leaves, the floor of the world, and the grid that moves along with the eye. */
import { expect, it } from "vitest";
import { Boxes, Rig, luma } from "./light-rig";

const Y = 70, up = [0, 1, 0] as const;

it.each([["the west", [-64, -61], [-64, 63], [1, 0, 0]], ["the north", [-64, 63], [-64, -61], [0, 0, 1]]] as const)("a hill at the far edge in %s takes no light from a wall that looks the other way", (_, hx, hz, n) => {
  // The window ends 64 blocks from here. What lies on its first column must not be mistaken for the one behind its last.
  const lit = (hill: boolean): number => { const w = new Boxes(Y - 1).fill([n[0] ? 20 : 0, Y, n[2] ? 20 : 0], [n[0] ? 21 : 8, Y + 8, n[2] ? 21 : 8], "stone"); if (hill) w.fill([hx[0], Y, hz[0]], [hx[1], Y + 40, hz[1]], "stone"); const r = new Rig(w, [7.9, Y + 1.7, 7.9]).run(24); return luma(r.light({ p: n[0] ? [22, Y + 4.5, 4.5] : [4.5, Y + 4.5, 22], n })[0]); };
  const free = lit(false); expect(free).toBeGreaterThan(3); expect(lit(true) / free).toBeGreaterThan(0.98);
});

it("leaves let through as much of the sky as rays find their way, and little is added for those that do not", () => {
  const r = new Rig(new Boxes(Y - 1).fill([-40, Y + 6, -40], [40, Y + 8, 40], "oak_leaves"), [0.5, Y + 1.7, 0.5]).run(30);
  // By hand: a ray gets through each block of leaves on its way with a chance of 0.52. One that leans meets more of them than there are layers.
  let due = 0, open = 0; const rays = 3000; for (let i = 0; i < rays; i++) {
    const u = (i + 0.5) / rays, a = i * 2.399963, d = [Math.sqrt(u) * Math.cos(a), Math.sqrt(1 - u), Math.sqrt(u) * Math.sin(a)], met = new Set<string>(), x = (i * 0.7549) % 1, z = (i * 0.5698) % 1, glow = (luma(r.glow(d)) * Math.PI) / rays; open += glow; if (d[1] < 0.05) continue;
    for (let y = 6.01; y < 9; y += 0.02 * d[1]) met.add(`${Math.floor(x + (d[0] / d[1]) * y)},${Math.floor(y)},${Math.floor(z + (d[2] / d[1]) * y)}`); due += 0.52 ** met.size * glow;
  }
  // The crown is not black itself: half of the rays end inside it, where a quarter of the day is left, and all it gives back is green.
  const share = luma(r.patch([-3, Y, -3], [4, Y, 4], up)) / open; expect(share).toBeGreaterThan(due / open); expect(share, `${due / open} of it finds its way`).toBeLessThan(due / open + 0.07);
});

it.each([["whole blocks", 0], ["slabs", 0.5]])("a floor of %s is lit evenly from one to the next, and so are the wall over it and the feet on it", (_, top) => {
  // Points a hundredth apart along a hall with a hole in the roof, close to the wall and out in the middle.
  const w = new Boxes(Y - 2).fill([-1, Y - 1, -1], [9, Y + 4, 9], "limestone").fill([0, Y, 0], [8, Y + 3, 8], 0).fill([3, Y + 4, 0], [5, Y + 4, 1], 0); if (top) w.fill([0, Y, 0], [8, Y, 8], "stone_slab");
  const r = new Rig(w, [4.5, Y + 1.7, 5.5]).run(45), feet = r.ask((p, n) => r.volume.gather(r.volume.amid(p.xyz), n.xyz, n.xyz)), xs = Array.from({ length: 900 }, (_, i) => (i + 0.5) / 100);
  const step = (lit: number[][]): number => { const v = lit.map(luma); return Math.max(...v.slice(1).map((l, i) => Math.abs(l - v[i]) / Math.max(l, v[i]))); };
  for (const z of [0.3, 3.3]) expect(step(r.light(...xs.map((x) => ({ p: [x, Y + top, z] as const, n: up })))), `floor at ${z}`).toBeLessThan(0.03);
  expect(step(r.light(...xs.map((x) => ({ p: [x, Y + top + 0.3, 0] as const, n: [0, 0, 1] as const })))), "wall").toBeLessThan(0.03);
  expect(step(feet(...xs.slice(30, -30).map((x) => ({ p: [x, Y + top + 0.02, 0.3] as const, n: [0, 0, 1] as const })))), "feet").toBeLessThan(0.03);
});

it("goes on to the floor of the world, and fades around the eye without steps", () => {
  const low = new Rig(new Boxes(-1).fill([-20, 0, -20], [20, 12, 20], "stone").fill([-3, 1, -3], [3, 5, 3], 0), [0.5, 2.7, 0.5]).run(50), share = (r: Rig, y: number): number => r.light({ p: [0.5, y, 0.5], n: up })[0][3]; expect(share(low, 1)).toBe(1);
  // A jump lifts the eye past the height at which the grid moves along, there and back.
  const pit = new Boxes(Y - 1).fill([-6, Y - 11, -6], [6, Y - 1, 6], 0), r = new Rig(pit, [0.5, Y + 1.6, 0.5]).run(40), first = share(r, Y - 11); let before = first;
  for (let i = 1; i <= 26; i++) { r.eye.y = Y + 1.6 + 1.3 * Math.sin((i / 26) * Math.PI); r.run(1); const now = share(r, Y - 11); expect(Math.abs(now - before), `frame ${i}`).toBeLessThan(0.09); before = now; }
  expect(before).toBeCloseTo(first, 2);
});

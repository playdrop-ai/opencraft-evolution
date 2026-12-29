/** The gas of the flame in the hand by itself, without a model around it: what an eye sees along lines of sight, and what averaging the pictures makes of it. */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it } from "vitest";
import { LAP, LONGEST, TORCH, before, pulse, shareOf, sift, torchGas, torchPixel } from "../../src/actors/draw/torch";
import { burning, flame, sieve, startAt, turn } from "../../src/render/styles/real/flame";
import { Fn, float, instanceIndex, int, max, select, storage, uniform, vec2, vec4, type N } from "../../src/render/styles/real/tsl";
import { NOON, ask, luma, rays, shown, type V3, type View } from "../render/fire-rig";
import { CpuCompute } from "../render/wgsl-run";

/** As on a screen 540 pixels high: 1.6 m off in metres of the item, and about 108 pixels from foot to tip. */
const W = 52, H = 126, GRAIN = 0.0022, FRONT: V3 = [0, 0.3, 1.6], SIDE: V3 = [1.6, 0.3, 0];
/** Exposed light of a blue sky at noon and of rock in a cave, and what `burning` and the exposure are there. */
const SKY = { behind: [0.14, 0.31, 0.74], burns: 19.6, set: NOON } as const, ROCK = { behind: [0.02, 0.016, 0.012], burns: 1.21, set: 0.65 } as const;
type Place = { readonly behind: readonly number[]; readonly burns: number; readonly set: number };
const viewFrom = (eye: V3): View => ({ eye, at: [0, 0.125, 0], fov: 9.9, w: W, h: H });

/** One shader that is asked again and again with other numbers. Building it is what takes long. */
function asker(eye: V3, own: number, body: (dir: N, beat: N, from: N, own: N, spot: N) => N): (time: number, dt?: number) => Float32Array {
  const out = new Float32Array(W * H * 4), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", W * H), dirs = storage(new THREE.StorageBufferAttribute(rays(viewFrom(eye)), 4), "vec4", W * H).toReadOnly(), beat = uniform(new THREE.Vector2()), cpu = new CpuCompute();
  const node = (Fn(() => { const i = int(instanceIndex); to.element(instanceIndex).assign(body(dirs.element(instanceIndex).xyz.toVar(), beat, vec4(...eye, 0).xyz.toVar(), float(own), vec2(float(i.mod(int(W))), float(i.div(int(W)))).add(0.5).toVar())); })() as N).compute(W * H);
  return (time, dt = 0) => { (beat.value as THREE.Vector2).set(time, dt); cpu.compute(node); return out.slice(); };
}
/** Light in xyz and in w how much of what is behind is hidden. */
const gasOf = (eye: V3 = FRONT, own = 0.3, jump = 0.5, grain = GRAIN): ReturnType<typeof asker> => asker(eye, own, (dir, beat, from, me) => { const m = torchGas(from, dir, float(99), beat.x, me, float(jump), float(grain)).toVar(); return vec4(m.element(int(0)), m.element(int(1)).x); });
/** The fire of the land on one root, drawn as the one in the hand once was: thinner gas in fewer pictures and darker for it. */
const plain = (dir: N, beat: N, from: N, me: N, spot: N): N => { const l = flame(from, dir, vec2(TORCH.wide, TORCH.high), float(99), beat.x, me, startAt(spot), float(16)).toVar(), seen = max(l.w.oneMinus(), max(l.x, l.y).mul(0.6)).clamp(0, 1).toVar(), often = max(seen, seen.mul(5).min(0.22)).toVar(); return vec4(l.xyz.div(often.max(0.02)).mul(burning), select(often.greaterThan(sieve(spot)), float(1), float(0))); };
/** In w 0 where nothing is drawn, else 1 and how many metres lower the gas was a picture ago. */
const held = (dir: N, beat: N, from: N, me: N, spot: N): N => { const m = torchPixel({ eye: from, at: from.add(dir), own: me, spot, beat, grain: float(GRAIN) }).toVar(), more = m.element(int(1)); return vec4(m.element(int(0)), more.x.mul(more.y.add(1))); };
const lit = (p: Float32Array, i: number): number => luma(p, i * 4) * p[i * 4 + 3], total = (p: Float32Array): number => { let all = 0; for (let i = 0; i < W * H; i++) all += lit(p, i); return all; };
const apart = (a: Float32Array, b: Float32Array): number => { let d = 0; for (let i = 0; i < W * H; i++) d += Math.abs(lit(a, i) - lit(b, i)); return d / (total(a) + total(b)); };

/**
 * Pictures one after another, averaged by the rules of `post.ts`: pressed by the exposure, cut to what the nine around it say, and looked for where the gas says that it was. The hand
 * stands still. What comes back is exposed light, and the grain: how far each pixel of the gas is from its four neighbours.
 */
function averaged(fps: number, { behind, burns, set }: Place, body = held, count = 24): { rgb: Float32Array; grain: number } {
  burning.value = burns; const light = asker(FRONT, 0.3, body), press = (c: number[]): number[] => { const y = 1 + luma(c); return c.map((v) => v / y); }, bare = press([...behind]);
  let old = new Float32Array(W * H * 3), age = new Float32Array(W * H);
  for (let n = 0; n < count; n++) {
    turn.value = n % 64; const p = light(3 + n / fps, 1 / fps), now = new Float32Array(W * H * 3), next = new Float32Array(W * H * 3), years = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) now.set(p[i * 4 + 3] > 0 ? press([0, 1, 2].map((k) => p[i * 4 + k] * set)) : bare, i * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, low = [9, 9, 9], high = [-9, -9, -9], mean = [0, 0, 0], square = [0, 0, 0]; let sunk = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const j = Math.min(H - 1, Math.max(0, y + v)) * W + Math.min(W - 1, Math.max(0, x + u)); if ((u + v) % 2 === 0 && p[j * 4 + 3] > 0 && (!sunk || (!u && !v))) sunk = (p[j * 4 + 3] - 1) / GRAIN;
        for (let k = 0; k < 3; k++) { const c = now[j * 3 + k]; low[k] = Math.min(low[k], c); high[k] = Math.max(high[k], c); mean[k] += c / 9; square[k] += (c * c) / 9; }
      }
      const at = Math.min(H - 1.001, y + sunk), j = Math.floor(at), f = at - j, keep = Math.min(0.93 - 0.21 * Math.min(1, sunk / 2), age[j * W + x] / (age[j * W + x] + 1));
      for (let k = 0; k < 3; k++) { const dev = Math.sqrt(Math.max(0, square[k] - mean[k] ** 2)) * 1.15, was = old[(j * W + x) * 3 + k] * (1 - f) + old[(Math.min(H - 1, j + 1) * W + x) * 3 + k] * f; next[i * 3 + k] = now[i * 3 + k] * (1 - keep) + Math.min(high[k], mean[k] + dev, Math.max(low[k], mean[k] - dev, was)) * keep; }
      years[i] = 1 / (1 - keep);
    }
    old = next; age = years;
  }
  let d = 0, all = 0; const red = (x: number, y: number): number => old[(y * W + x) * 3];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const r = red(x, y); if (Math.abs(r - bare[0]) < 0.02) continue; d += Math.abs(r - (red(x - 1, y) + red(x + 1, y) + red(x, y - 1) + red(x, y + 1)) / 4); all += r; }
  const rgb = new Float32Array(W * H * 3); for (let i = 0; i < W * H; i++) { const c = [old[i * 3], old[i * 3 + 1], old[i * 3 + 2]], y = Math.max(0.02, 1 - luma(c)); for (let k = 0; k < 3; k++) rgb[i * 3 + k] = c[k] / y; }
  return { rgb, grain: d / all };
}
/** What the screen shows of all pixels that differ from what is behind. */
const onScreen = (rgb: Float32Array, behind: readonly number[]): [number, number, number][] => { const c = shown(rgb, 1), s = shown(Float32Array.from(behind), 1)(0); return Array.from({ length: W * H }, (_, i) => c(i)).filter((q) => q.reduce((a, v, k) => a + Math.abs(v - s[k]), 0) > 0.06); };
/** Share of them in which green stays so far below red and blue that one sees mauve. */
const mauve = (all: readonly (readonly number[])[]): number => all.filter(([r, g, b]) => Math.min(r, b) - g > 0.03).length / all.length;

afterEach(() => { turn.value = -1; burning.value = 1; });

describe("the gas of the flame in the hand", () => {
  it("hangs in strands: along a line across it bright and dark follow close upon each other", () => {
    const at = [104, 86, 68, 50], all: number[] = [], g = gasOf();
    for (const t of [3, 5.3, 7.7, 11.9]) { const p = g(t); expect(p.every(Number.isFinite)).toBe(true); for (const y of at) { let d = 0, sum = 0; for (let x = 0; x < W - 2; x++) { d += Math.abs(lit(p, y * W + x) - lit(p, y * W + x + 2)); sum += lit(p, y * W + x); } if (sum > 1) all.push(d / sum); } }
    all.sort((a, b) => a - b); expect(all[all.length >> 1]).toBeGreaterThan(0.4);
  });
  it("is brightest low down in its middle, and lets one see through it higher up", () => {
    const g = gasOf(); let deep = 0, tip = 0, through: number[] = []; for (const t of [3, 5.3, 7.7, 11.9]) { const p = g(t); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (y > 84 && y < 104 && Math.abs(x - W / 2) < 7) deep += lit(p, i) / (19 * 13); if (y > 30 && y < 50 && Math.abs(x - W / 2) < 7) tip += lit(p, i) / (19 * 13); if (p[i * 4 + 3] > 0.05 && y < 80) through.push(p[i * 4 + 3]); } }
    through = through.sort((a, b) => a - b); expect(deep).toBeGreaterThan(tip * 4); expect(through[through.length >> 1]).toBeLessThan(0.7); expect(through[through.length >> 1]).toBeGreaterThan(0.2);
  });
  it("is as bright and as large in the few steps it gets when it is a few pixels high, from the front and from right above", () => {
    const large = (p: Float32Array): number => { let all = 0; for (let i = 3; i < p.length; i += 4) all += p[i]; return all; };
    for (const eye of [FRONT, [0.03, 1.7, 0.02]] as V3[]) for (const grain of [0.009, 0.03]) { const fine = gasOf(eye), rough = gasOf(eye, 0.3, 0.5, grain); let a = 0, b = 0, c = 0, d = 0; for (const t of [3, 5.3, 7.7]) { const p = fine(t), q = rough(t); expect(q.every(Number.isFinite)).toBe(true); a += total(p); b += total(q); c += large(p); d += large(q); } expect(b / a, `light from ${eye}, ${grain}`).toBeGreaterThan(0.6); expect(b / a, `light from ${eye}, ${grain}`).toBeLessThan(1.5); expect(d / c, `size from ${eye}, ${grain}`).toBeGreaterThan(0.75); expect(d / c).toBeLessThan(1.3); }
  });
  it("moves all the time and never jumps, not at 30 pictures a second and not where its clock starts anew", () => {
    const g = gasOf(), now = g(3), next = apart(now, g(3 + 1 / 60)), slow = apart(now, g(3 + 1 / 30)); expect(next).toBeGreaterThan(0.01); expect(slow).toBeLessThan(0.2); expect(apart(now, g(3.3))).toBeGreaterThan(slow * 1.5);
    expect(apart(g(LAP - 1e-3), g(0))).toBeLessThan(0.02); expect(apart(now, g(3 + LAP))).toBeLessThan(0.002);
    // Where a walk starts is chance, and must not show. From the side it is another fire.
    expect(apart(now, gasOf(FRONT, 0.3, 0.02)(3))).toBeLessThan(0.03); expect(apart(now, gasOf(SIDE)(3))).toBeGreaterThan(0.15); expect(apart(now, gasOf(FRONT, 0.8)(3))).toBeGreaterThan(0.2);
  });
  it("climbs as it says: folds of the last picture are found where `before` has them", () => {
    const dt = 1 / 30, rows = Float32Array.from({ length: H * 4 }, (_, i) => (i % 4 ? 0 : (0.125 + (H / 2 - 0.5 - (i >> 2)) * GRAIN) / TORCH.high)), sunk = ask(H, [rows], (v) => vec4(before(v.x, float(dt)), 0, 0, 0)), g = gasOf(), was = g(3), now = g(3 + dt); let stood = 0, climbed = 0;
    for (let y = 40; y < 100; y++) for (let x = 0; x < W; x++) { const at = y + (sunk[y * 4] * TORCH.high) / GRAIN, j = Math.floor(at), f = at - j, n = lit(now, y * W + x); stood += Math.abs(n - lit(was, y * W + x)); climbed += Math.abs(n - lit(was, j * W + x) * (1 - f) - lit(was, (j + 1) * W + x) * f); }
    expect(climbed).toBeLessThan(stood * 0.75);
  });
  it("is drawn often enough for steadying to find it, or not at all, and has no rim in the dark", () => {
    const n = 400, seen = Float32Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : (i >> 2) / (n - 1)));
    for (const day of [0, 0.5, 1]) { const s = ask(n, [seen], (v) => vec4(shareOf(v.x, float(day)), 0, 0)); let last = 0, most = 0; for (let i = 0; i < n; i++) { const often = s[i * 4], light = often * s[i * 4 + 1]; expect(often === 0 || often > 0.2087, `day ${day}, gas ${i / n}: ${often}`).toBe(true); expect(light).toBeGreaterThanOrEqual(last - 1e-5); most = Math.max(most, light - last); last = light; } expect(last).toBeCloseTo(1, 5); if (!day) expect(most).toBeLessThan(0.04); }
  });
  it("shows no stripes when its gas climbs or the hand moves, and is still found in every picture", () => {
    const n = 24, many = 24, half = n / 2, at = Float32Array.from({ length: n * n * 4 }, (_, i) => [((i >> 2) % n) + 700.5, Math.floor((i >> 2) / n) + 300.5, 0, 0][i & 3]), window = Float32Array.from({ length: n }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / n) ** 2);
    const pictures = Array.from({ length: many }, (_, k) => { turn.value = k; return ask(n * n, [at], (p) => vec4(sift(p.xy), sieve(p.xy), 0, 0)); });
    // Steadying looks for a body in a pixel and its four corners: one of the five is drawn, however thin the gas is.
    const least = Math.min(...[0, 1].map((day) => ask(1, [Float32Array.of(day ? 0.22 : 0.08, 0, 0, 0)], (v) => vec4(shareOf(v.x, float(day)), 0, 0))[0])); expect(least).toBeGreaterThan(0.2);
    for (const p of pictures) for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) expect(Math.min(...[0, -n - 1, 1 - n, n - 1, n + 1].map((d) => p[(y * n + x + d) * 4]))).toBeLessThan(least);
    /**
     * The strongest stripes in even gas that is drawn `often`, as a share of its light and as soft as an eye sees them, for each way that the last picture may lie beside this one, in pixels.
     * Steadying weighs the pictures as `post.ts` does: the faster, the fewer of them count, and each look between two pixels makes what is finest fainter (`stays`).
     */
    const stays = (f: number, way: number): number => { const t = way - Math.floor(way), a = 2 * Math.PI * f; return Math.hypot(...[Math.cos, Math.sin].map((wave) => [-0.5 * t + t * t - 0.5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, 0.5 * t + 2 * t * t - 1.5 * t ** 3, 0.5 * t ** 3 - 0.5 * t * t].reduce((sum, c, i) => sum + c * wave(a * i), 0))); };
    const stripes = (which: 0 | 1, often: number, ways: readonly (readonly [number, number])[]): number[] => {
      const top = ways.map(() => 0); for (let v = 0; v <= half; v++) for (let u = -half; u < half; u++) {
        if (u * u + v * v < 9) continue; const fx = u / n, fy = v / n, eye = Math.exp(-7.1 * (fx * fx + fy * fy)), waves = pictures.map((p) => { let re = 0, im = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (often > p[(y * n + x) * 4 + which]) { const a = 2 * Math.PI * (fx * x + fy * y), w = window[x] * window[y]; re += w * Math.cos(a); im -= w * Math.sin(a); } return [re, im]; });
        ways.forEach(([dx, dy], i) => { const keep = 0.93 - 0.21 * Math.min(1, Math.hypot(dx, dy) / 2), left = keep * stays(fx, dx) * stays(fy, dy); let re = 0, im = 0; for (let m = 0; m < many; m++) { const [a, b] = waves[many - 1 - m], w = (1 - keep) * left ** m, t = 2 * Math.PI * (fx * dx + fy * dy) * m; re += w * (a * Math.cos(t) - b * Math.sin(t)); im += w * (a * Math.sin(t) + b * Math.cos(t)); } top[i] = Math.max(top[i], (eye * 2 * Math.hypot(re, im)) / (n * n / 4)); });
      }
      return top;
    };
    // The tip of a flame that is 190 to 290 pixels high at 60 pictures a second, with a hand that stands, sways and turns.
    const ways = [[0, 0], [0, 0.6], [0, 1.6], [0, 2.6], [0, 3.2], [0, 4], [0.9, 0.2], [-1.3, 0.6], [0, -1.4], [1, -1], [-3.1, 0.4]] as const, worst = (day: number, seen: number): number => { const [often, light] = ask(1, [Float32Array.of(seen, 0, 0, 0)], (v) => vec4(shareOf(v.x, float(day)), 0, 0)); return light * Math.max(...stripes(0, often, ways)); };
    const dark = [0.12, 0.2, 0.27, 0.36, 0.45], told = dark.map((seen) => worst(0, seen)).concat([0.25, 0.5, 0.52, 0.58].map((seen) => worst(1, seen))), once = stripes(1, 0.45, ways), most = Math.max(...once);
    // The lines of `sieve` were as good as gone while all stood still, and that is why nobody saw them before the gas moved.
    expect(once[0]).toBeLessThan(0.03); expect(most).toBeGreaterThan(0.18); told.forEach((s, i) => expect(s, i < dark.length ? `gas ${i} in the dark` : `gas ${i - dark.length} before a sky`).toBeLessThan(most * (i < dark.length ? 0.3 : 0.45)));
  });
  it("tells how long the last picture is past, however often a picture is drawn, and nothing after a pause", () => {
    const time = { value: 5 as unknown }, node = pulse(time) as unknown as { value: THREE.Vector2; update(frame: unknown): void }, ask1 = (t: number, picture: number): [number, number] => { time.value = t; turn.value = picture; node.update({}); return node.value.toArray() as [number, number]; };
    expect(ask1(5, 1)[1]).toBe(0); expect(ask1(5.02, 2)[1]).toBeCloseTo(0.02, 6); expect(ask1(5.02, 2)[1]).toBeCloseTo(0.02, 6); expect(ask1(5.02, 3)[1]).toBe(0); expect(ask1(5.02 + LONGEST * 2, 4)[1]).toBe(0); expect(ask1(1, 5)[1]).toBe(0);
    expect(ask1(LAP * 7 + 2, 6)[0]).toBeCloseTo(2, 6);
  });
});

describe("the flame in the hand, averaged over the pictures", () => {
  it("is gold and orange before a blue sky, where it once was mauve", () => {
    const p = averaged(60, SKY), all = onScreen(p.rgb, SKY.behind); expect(all.length).toBeGreaterThan(900); expect(mauve(all)).toBeLessThan(0.1); expect(p.grain).toBeLessThan(0.065);
  });
  it("would show that mauve here", () => { expect(mauve(onScreen(averaged(60, SKY, plain).rgb, SKY.behind))).toBeGreaterThan(0.25); });
  for (const fps of [30, 120]) it(`has no more grain at ${fps} pictures a second in a cave, orange tips and a golden core`, () => {
    const p = averaged(fps, ROCK), all = onScreen(p.rgb, ROCK.behind).sort((a, b) => a[1] - b[1]), dim = all.slice(all.length >> 3, all.length >> 2), top = all.slice(-60), of = (some: typeof all, k: number): number => some.reduce((a, c) => a + c[k], 0) / some.length;
    expect(p.grain).toBeLessThan(0.065); expect(of(dim, 1)).toBeLessThan(of(dim, 0) * 0.7); expect(of(dim, 2)).toBeLessThan(of(dim, 1)); expect(of(top, 0)).toBeGreaterThan(0.85); expect(of(top, 1)).toBeGreaterThan(0.6); expect(of(top, 2)).toBeLessThan(of(top, 1) * 0.8);
  });
});

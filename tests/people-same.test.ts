/**
 * The same person in every look: skin, hair, upper cloth and trousers of the four files of a body are measured on their
 * pictures and held against the one row that `PEOPLE` has for them. Nobody bleeds in any of them. Chrome only unpacks the
 * pictures; the test is skipped where it is not installed.
 */
import { afterAll, describe, expect, it } from "vitest";
import { BODIES, PEOPLE, type BodyId } from "../src/actors/people/cast";
import { LEVELS, openBody } from "./actors/people-kit";
import { PATIENCE, openChrome } from "./chrome";

const browser = await openChrome();
type Colour = [number, number, number];
type Part = "skin" | "hair" | "top" | "legs";
const PARTS: Part[] = ["skin", "hair", "top", "legs"];
const linear = (x: number): number => (x < 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
/** Lightness and the two axes of colour as the eye spaces them (OKLab), out of linear light. */
const eye = ([r, g, b]: Colour): Colour => {
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
};
const named = (hex: string): Colour => eye([1, 3, 5].map((k) => linear(parseInt(hex.slice(k, k + 2), 16) / 255)) as Colour);

/** Points spread evenly over the skin of a body: where on the picture, how strong its own shade is there, and to which part it belongs. */
async function points(body: BodyId, level: number): Promise<{ picture: Blob; at: { part: Part | null; u: number; v: number; shade: Colour }[] }> {
  const file = await openBody(`${body}${level}.glb`), mesh = file.meshes.find((m) => m.name === "body") ?? file.meshes[0], a = mesh.attributes;
  const read = (name: string, i: number, k: number): number => { const f = a[name], x = f.data[i * f.stride + k]; return !f.normalized ? x : x / ({ Uint8Array: 255, Uint16Array: 65535, Int16Array: 32767, Int8Array: 127 }[f.data.constructor.name] ?? 1); };
  let tall = 0, wide = 0; for (const i of mesh.index) { tall = Math.max(tall, read("POSITION", i, 1)); wide = Math.max(wide, Math.abs(read("POSITION", i, 0))); }
  const at: { part: Part | null; u: number; v: number; shade: Colour }[] = [];
  // Skin is measured on the hands of people, and on the heads of the dead, whose hands are dark with earth.
  const dead = body === "zombie" || body === "skeleton";
  let rest = 0;
  for (let t = 0; t < mesh.index.length; t += 3) {
    const c = [0, 1, 2].map((k) => mesh.index[t + k]), p = c.map((i) => [0, 1, 2].map((k) => read("POSITION", i, k))), e = [0, 1, 2].map((k) => p[1][k] - p[0][k]), g = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], twice = Math.hypot(...n) || 1e-9, bone = file.bones[file.joints[read("JOINTS_0", c[0], 0)]].name;
    // One point for every square centimetre. What is too small for one adds up.
    rest += twice / 2 / 1e-4; const many = Math.floor(rest); rest -= many;
    for (let q = 0; q < many; q++) {
      let s = (q * 0.7548777 + t * 0.137) % 1, r = (q * 0.5698403 + t * 0.317) % 1; if (s + r > 1) { s = 1 - s; r = 1 - r; }
      const w = [1 - s - r, s, r], mix = (f: (i: number) => number): number => c.reduce((sum, i, k) => sum + w[k] * f(i), 0), x = Math.abs(mix((i) => read("POSITION", i, 0))), y = mix((i) => read("POSITION", i, 1));
      const part: Part | null = (dead ? bone === "head" && Math.abs(n[1]) < twice * 0.5 && y < tall * 0.97 : level === 1 ? /^(hand|forearm|arm)/.test(bone) && x > wide * 0.92 && Math.abs(n[0]) < twice * 0.6 : /^hand/.test(bone) && x > wide * 0.88) ? "skin" : bone === "head" && n[1] > twice * 0.6 && y > tall * 0.93 ? "hair" : /^spine/.test(bone) ? "top" : /^upLeg/.test(bone) ? "legs" : null;
      at.push({ part, u: mix((i) => read("TEXCOORD_0", i, 0)), v: mix((i) => read("TEXCOORD_0", i, 1)), shade: [0, 1, 2].map((k) => mix((i) => read("COLOR_0", i, k)) ** 2) as Colour });
    }
  }
  return { picture: file.pictures.paint, at };
}

describe.skipIf(!browser)("people", () => {
  afterAll(() => browser?.close(), PATIENCE);
  it("keep skin, hair and clothes in every look, and nobody bleeds", async () => {
    const page = await browser!.newPage(), wrong: string[] = [], red: string[] = [], said: string[] = [];
    for (const body of BODIES) for (const level of LEVELS) {
      const { picture, at } = await points(body, level), data = Buffer.from(await picture.arrayBuffer()).toString("base64");
      const seen = (JSON.parse(await page.evaluate(async ([data, type, places]) => {
        const map = await createImageBitmap(await (await fetch(`data:${type};base64,${data}`)).blob()), pen = new OffscreenCanvas(map.width, map.height).getContext("2d")!;
        pen.drawImage(map, 0, 0); const px = pen.getImageData(0, 0, map.width, map.height).data, inside = (x: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(x * n)));
        return JSON.stringify((JSON.parse(places) as [number, number][]).map(([u, v]) => { const o = (inside(v, map.height) * map.width + inside(u, map.width)) * 4; return [px[o], px[o + 1], px[o + 2], px[o + 3]]; }));
      }, [data, picture.type || "image/webp", JSON.stringify(at.map((p) => [p.u, p.v]))])) as number[][]).map((c, i) => ({ part: at[i].part, solid: c[3] > 127, light: [0, 1, 2].map((k) => linear(c[k] / 255) * at[i].shade[k]) as Colour })).filter((p) => p.solid);
      // Whom one knows is held closer than the dead: a friend whose red hair is nearly black in one look is somebody else.
      const limit = /zombie|skeleton/.test(body) ? { light: 0.13, colour: 0.05 } : { light: 0.11, colour: 0.033 };
      for (const part of PARTS) {
        const wish = PEOPLE[body][part]; if (!wish) continue;
        const own = seen.filter((p) => p.part === part).map((p) => eye(p.light)), mid = [0, 1, 2].map((k) => own.map((c) => c[k]).sort((a, b) => a - b)[own.length >> 1]), want = named(wish);
        const light = mid[0] - want[0], colour = Math.hypot(mid[1] - want[1], mid[2] - want[2]); said.push(`${body}${level} ${part} ${own.length}: ${light.toFixed(3)} ${colour.toFixed(3)}`);
        if (own.length < 40 || !(Math.abs(light) < limit.light) || !(colour < limit.colour)) wrong.push(said.at(-1)!);
      }
      // Blood: a strong dark red. The dead have none of it anywhere.
      if (/zombie|skeleton/.test(body)) { const share = seen.filter((p) => { const [, a, b] = eye(p.light); return a > 0.07 && a > b * 1.15; }).length / seen.length; if (share > 0.002) red.push(`${body}${level}: ${(share * 100).toFixed(1)} %`); }
    }
    await page.close(); if (process.env.SAY) console.log(said.join("\n"));
    expect(wrong).toEqual([]); expect(red).toEqual([]);
  }, 300_000);
});

/** How a fist in the Real look closes round a haft, as the player sees it: what covers the haft, how far round it the fingers reach, and that no hole opens at the wrist. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { armOf, firstOfSleeve, HELD, mainBone, PALM, shoot, thingOf, THUMB, told, type Ask, type Part, type Posed } from "./arms-kit";
import { someone } from "./people-kit";

const TOOLS = ["iron_sword", "iron_pickaxe", "iron_axe", "torch"] as const, BODIES = ["player", "second"] as const, BOX = [0.6, 0.55, 1, 1] as const;
const posed = new Map<string, Promise<Posed>>(), at = (body: "player" | "second", key: string | null, felt = true): Promise<Posed> => { const k = `${body} ${key} ${felt}`; let p = posed.get(k); if (!p) posed.set(k, (p = armOf(key, { body, felt }))); return p; };
const thing = (p: Posed, key: string | null): Part | null => (key ? thingOf(p.hands.R!, key) : null), wristOf = (p: Posed): number => Math.abs(p.model.bones.find((b) => b.name === "handR")!.at[0]);

/** Of the haft between the upper side of the thumb and the lower side of the little finger, the share that the four fingers cover, and that the thumb does. */
function covered(p: Posed, key: string): { fingers: number; thumb: number } {
  const held = thingOf(p.hands.R!, key), { s, is } = told(p, held, BOX), bare = shoot([held], { box: BOX }); let from = s.tall, to = 0, all = 0, fingers = 0, thumb = 0;
  for (let o = 0; o < s.hit.length; o++) { const n = is(o), y = Math.floor(o / s.wide); if (n > HELD && n <= THUMB) { from = Math.min(from, y); to = Math.max(to, y); } }
  for (let o = from * s.wide; o < to * s.wide; o++) if (bare.hit[o]) { const n = is(o); all++; if (n === THUMB) thumb++; else if (n > HELD && n < THUMB) fingers++; }
  return { fingers: fingers / all, thumb: thumb / all };
}
/** How far round the haft the skin of a last link lies, in degrees: 0 out of the palm, 90 toward the elbow; the palm begins behind that on this side, and past -90 on the other. Its middle, and the end that is furthest round. */
function round(p: Posed): { mid: number; end: number }[] {
  const hand = p.hands.R!, back = hand.spin.clone().invert(), v = new THREE.Vector3(), sleeve = firstOfSleeve(p), all: number[][] = [[], [], [], [], []];
  for (const i of new Set(p.index as unknown as Iterable<number>)) { if (i >= sleeve) continue; const f = p.model.bones[mainBone(p, i)].finger; if (f?.link !== 2) continue; v.fromArray(p.at, i * 3).sub(hand.place).applyQuaternion(back); all[f.thumb ? 4 : f.nth].push((Math.atan2(v.y, v.x) * 180) / Math.PI); }
  return all.map((a) => { a.sort((x, y) => x - y); return { mid: a[a.length >> 1], end: a[Math.floor(a.length * 0.98)] }; });
}
/** The share of the skin next to the cuff that gets no sun though the sun is before it: what `shade` in `surface.ts` lets through, for light that falls on it at fifty degrees. */
function dark(p: Posed, held: Part | null, box: readonly number[] = BOX): number {
  const { s, is } = told(p, held, box), wrist = wristOf(p); let shut = 0, all = 0;
  for (let o = 0; o < s.hit.length; o++) { const n = is(o), out = s.along[o] - wrist; if ((n !== PALM && n !== THUMB) || out < 0.022 || out > 0.07) continue; all++; const open = Math.min(1, s.tone[o * 4 + 3] ** 2 * 1.45); if (0.65 + 2 * open * open - 1 < 0.25) shut++; }
  expect(all).toBeGreaterThan(400); return shut / all;
}

describe("a fist round a haft", () => {
  it.each(BODIES)("of %s closes before what it holds: fingers and thumb both lie across the haft", async (body) => {
    // The haft ran in front of an open palm: not one finger covered any of it, and a thumb that touched nothing hung over it.
    for (const key of TOOLS) { const now = covered(await at(body, key), key), before = covered(await at(body, key, false), key); expect(before.fingers, key).toBeLessThan(0.02); expect(now.fingers, `${key} fingers`).toBeGreaterThan(0.17); expect(now.thumb, `${key} thumb`).toBeGreaterThan(0.06); expect(now.fingers + now.thumb, key).toBeGreaterThan(0.31); }
  });
  it.each(BODIES)("of %s has every finger tip on the front, and none between haft and palm", async (body) => {
    for (const key of TOOLS) {
      const [index, middle, ring, little, thumb] = round(await at(body, key)); expect(index.end, `${key} index`).toBeGreaterThan(20); expect(middle.end, `${key} middle`).toBeGreaterThan(10); expect(ring.end, `${key} ring`).toBeGreaterThan(-15); expect(little.end, `${key} little`).toBeGreaterThan(-40);
      for (const [n, f] of [index, middle, ring, little].entries()) expect(f.mid, `${key} finger ${n}`).toBeGreaterThan(-60); // A tip that has gone under lies at -95 and less.
      expect(Math.abs(thumb.mid), `${key} thumb`).toBeLessThan(50);
    }
  });
});

describe("the skin where the cuff begins", () => {
  it("is no hole, whatever the hand does", async () => {
    // With a tool in the hand, up to an eighth of all the skin in the picture got no sun at all.
    for (const body of BODIES) for (const key of [null, ...TOOLS]) { const p = await at(body, key); expect(dark(p, thing(p, key)), `${body} ${key}`).toBeLessThan(0.02); }
    const drawn = await armOf("bow", { act: someone("idle", { draw: 1 }) }); expect(dark(drawn, null, [0.4, 0.5, 1, 1]), "bow").toBeLessThan(0.02);
    const blow: Ask = { act: someone("strike", { actionTime: 0.03 }) }, wind = await armOf("iron_sword", blow); expect(dark(wind, thing(wind, "iron_sword"), [0.4, 0.3, 1, 1]), "blow").toBeLessThan(0.02);
  });
  it("lets go of the thumb little by little, or its ball would tear where it does", async () => {
    // From one corner to the next 0.96 of the thumb was gone.
    for (const body of BODIES) {
      const p = await at(body, null), { bones, pull } = p.model.mesh.own!.attributes, sleeve = firstOfSleeve(p);
      const thumb = (i: number): number => [0, 1, 2, 3].reduce((s, k) => s + (p.model.bones[bones.array[i * 4 + k]]?.finger?.thumb ? pull.array[i * 4 + k] / 255 : 0), 0);
      // The two wrists can differ by a full hand width in the imported rest pose.
      for (const side of ["handL", "handR"]) {
        const wrist = p.model.bones.find((b) => b.name === side)!.at[0], sign = Math.sign(wrist);
        const dist = (i: number) => (p.rest[i * 3] - wrist) * sign;
        const index = p.model.mesh.own!.index.array;
        let most = 0, rim = 0, near = 0;
        for (let t = 0; t < index.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
          const i = index[t + a], j = index[t + b], x = dist(i);
          if (i < sleeve && x > 0.02 && x < 0.056) most = Math.max(most, Math.abs(thumb(i) - thumb(j)));
        }
        // A closed thumb that pulls on skin right at the cuff leaves a dark slit.
        for (let i = 0; i < sleeve; i++) if (p.rest[i * 3] * sign > 0 && dist(i) < 0.027) {
          near++;
          rim = Math.max(rim, thumb(i));
        }
        const label = body + " " + side;
        expect(near, label).toBeGreaterThan(0);
        expect(most, label).toBeGreaterThan(0);
        expect(most, label).toBeLessThan(0.62);
        expect(rim, label).toBeLessThan(0.2);
      }
    }
  });
});

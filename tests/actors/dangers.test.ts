/** Our own three dangers: one design in four looks, bodies that do what the rules say, and air that repeats without a seam. */
import { describe, expect, it } from "vitest";
import { STYLES, type ActionId } from "../../src/contract";
import { CREATURES } from "../../src/content/creatures";
import { DANGERS, type DangerKey } from "../../src/actors/dangers";
import { cloudTexture, STEPS } from "../../src/actors/dangers/nodes";
import { ACTORS } from "../../src/actors/models";
import { bodyMesh, bodyOf, play, skinned, span, view } from "./herd";

const KEYS = Object.keys(DANGERS) as DangerKey[];
/** Seconds into an action the body is looked at, once it has had time to settle in standing still. */
function shape(kind: DangerKey, action: ActionId, at: number, look: (typeof STYLES)[number] = "real") {
  const body = bodyOf(kind), a = view(kind); play(body, a, 1);
  a.action = action; a.actionTime = 0; play(body, a, at, undefined, undefined, 60, 1);
  const b = span(skinned(bodyMesh(kind, look, 1).solid, body.pose)); return { ...b, tall: b.hi[1] - b.lo[1], wide: b.hi[0] - b.lo[0], deep: b.hi[2] - b.lo[2] };
}

describe("our dangers", () => {
  it.each(KEYS)("%s has the size of the rules in every look", (kind) => {
    // Flames and feelers reach above the box in which it can be hit.
    const over = { emberwisp: 1.75, hushling: 1.25, dimming: 1.35 }[kind], c = CREATURES[kind];
    for (const look of STYLES) { const s = shape(kind, "idle", 1, look); expect(s.hi[1], look).toBeGreaterThan(c.height * (look === "real" ? 0.6 : 0.8)); expect(s.hi[1], look).toBeLessThan(c.height * over); expect(s.lo[1], look).toBeGreaterThan(-0.1); }
  });
  it("the blow of the boss lands when the rules say so, 1.2 seconds after it began, and swings on into what follows", () => {
    const m = ACTORS.dimming, claw = m.bones.findIndex((b) => b.name === "clawR"), body = bodyOf("dimming"), a = view("dimming"), way: [number, number][] = [];
    play(body, a, 1); a.action = "strike"; a.actionTime = 0;
    play(body, a, 2, (t, pose) => way.push([t, pose.global(claw).p[2]]), (t) => { if (t >= 1.2 && a.action === "strike") { a.action = "idle"; a.actionTime = 0; } }, 60, 1);
    const [when] = way.reduce((x, y) => (y[1] > x[1] ? y : x)); expect(when).toBeGreaterThan(1); expect(when).toBeLessThan(1.4);
  });
  it("the Emberwisp flares when its spark leaves, 0.8 seconds into its glow", () => {
    const tall = (t: number) => shape("emberwisp", "special", t, "toon").tall; expect(tall(0.8)).toBeGreaterThan(tall(0.5) * 1.3); expect(tall(0.5)).toBeLessThan(shape("emberwisp", "idle", 1, "toon").tall * 1.05);
  });
  it("the wraith's hand and the claw of the boss come forward in a blow", () => {
    for (const kind of ["hushling", "dimming"] as const) {
      const reach = Math.max(...[0.2, 0.4, 0.6, 0.8, 1, 1.2].map((t) => shape(kind, "strike", t).hi[2])); expect(reach, kind).toBeGreaterThan(shape(kind, "idle", 1).hi[2] + 0.12);
    }
  });
  it("draws the Dimming into the light without leaving a flat hovering mantle", () => {
    for (const style of STYLES) {
      const initial = shape("dimming", "idle", 1, style);
      const middle = shape("dimming", "die", 0.85, style);
      expect(middle.wide / middle.tall, style).toBeLessThan(1.5);
      expect(middle.tall, style).toBeLessThan(initial.tall * 0.7);
      expect(shape("dimming", "die", 1.55, style).wide, style).toBeLessThan(initial.wide * 0.1);
    }
  });
  it.each(["hushling", "dimming"] as const)("%s loses height without sinking through the ground", (kind) => {
    for (const look of STYLES) { const s = shape(kind, "die", 2.6, look); expect(s.tall, look).toBeLessThan(shape(kind, "idle", 1, look).tall * 0.55); expect(s.lo[1], look).toBeGreaterThan(-0.2); }
  });
  it("the flames of the Emberwisp go out and leave the coal", () => { expect(shape("emberwisp", "die", 1.2, "toon").tall).toBeLessThan(shape("emberwisp", "idle", 1, "toon").tall * 0.5); });
  // A flinch may jolt, and is left out: whoever is hit does not move softly.
  it.each(KEYS)("%s never jumps from one frame to the next", (kind) => {
    const body = bodyOf(kind), a = view(kind), doing: ActionId[] = ["idle", "walk", "strike", "idle", "special", "idle"], n = ACTORS[kind].bones.length; let was: number[] | null = null, most = 0;
    play(body, a, 9, (_, pose) => { const now = Array.from({ length: n }, (_, b) => [...pose.global(b).p]).flat(); if (was) for (let i = 0; i < now.length; i++) most = Math.max(most, Math.abs(now[i] - was[i])); was = now; },
      (t) => { const next = doing[Math.floor(t / 1.5) % doing.length]; if (next !== a.action) { a.action = next; a.actionTime = 0; a.vz = next === "walk" ? -CREATURES[kind].walk : 0; } });
    // Metres a frame of the quickest joint, against the size of the body.
    expect(most / CREATURES[kind].height).toBeLessThan(0.11);
  });
});

describe("the air around them", () => {
  it("is a block of noise that goes on past its edge without a seam", () => {
    const { data, width: s } = cloudTexture().image as unknown as { data: Uint8Array; width: number }, at = (x: number, y: number, z: number) => data[(x % s) + s * ((y % s) + s * (z % s))];
    const step = (from: number): number => { let sum = 0; for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) sum += Math.abs(at(from, a, b) - at(from + 1, a, b)) + Math.abs(at(a, from, b) - at(a, from + 1, b)) + Math.abs(at(a, b, from) - at(a, b, from + 1)); return sum / (3 * s * s); };
    const inside = Array.from({ length: s - 1 }, (_, i) => step(i)); expect(step(s - 1)).toBeLessThan(Math.max(...inside) * 1.25);
    expect(Math.min(...data)).toBeLessThan(70); expect(Math.max(...data)).toBeGreaterThan(185);
  });
  it("is marched in half the steps on a phone", () => { expect(STEPS.small).toBeLessThanOrEqual(STEPS.large / 2); });
  it("costs a few squares, in the real look only", () => {
    for (const kind of KEYS) { const veil = bodyMesh(kind, "real", 0).veil!; expect(veil.index.length / 3).toBeLessThanOrEqual(4); for (const look of ["pixel", "voxel", "toon"] as const) expect(bodyMesh(kind, look, 0).veil).toBeNull(); }
  });
});

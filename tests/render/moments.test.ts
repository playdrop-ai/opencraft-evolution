import * as THREE from "three/webgpu";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REGIONS, STYLES, makeState, type FrameView, type SimEvent, type WorldView } from "../../src/contract";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { V_DIMMED } from "../../src/world/variants";
import { Compositor } from "../../src/render/core/compositor";
import { coverAlong, hushCoverAt } from "../../src/render/core/hush";
import { BREAKS, CRACK_STEPS } from "../../src/art/tiles/cracks";
import { crackPicture } from "../../src/render/core/cracks";
import { POOL, Particles } from "../../src/render/core/particles";
import { AirLife, DRIFTS, driftFor, driftShare, piecesOf, seedAt } from "../../src/render/moments/air-life";
import { GroundMap } from "../../src/render/moments/ground";
import { MARKS } from "../../src/render/moments/marks";
import { Moments, lampChange, landingPower } from "../../src/render/moments/moments";
import { blockPaints } from "../../src/render/moments/paints";
import { Scout, chance, springAt } from "../../src/render/moments/scout";
import { shapeGeometry } from "../../src/render/moments/shapes";
import { Veil, hushLeft } from "../../src/render/moments/veil";
import { CUTS } from "../../src/render/moments/view";
import { LAMP_REACH, LAMP_SECONDS, WAVE_REACH, WAVE_SECONDS, clearedAt, waveAt, waveRadius } from "../../src/render/moments/wave";

/** Flat ground of stone up to y 9, air above, and single blocks on top. Counts every write, which must stay at none. */
function flat(extra: Record<string, number> = {}): WorldView {
  const get = (x: number, y: number, z: number): number => extra[`${x},${y},${z}`] ?? (y < 10 ? BLOCK.stone : 0);
  return {
    get, light: () => 0xf000, isLoaded: () => true,
    top: (x: number, z: number) => { for (let y = 40; y > 0; y--) if (get(x, y, z) !== 0) return y; return 0; },
  } as unknown as WorldView;
}
const light = (_x: number, _y: number, _z: number, out = new THREE.Vector4()): THREE.Vector4 => out.set(1, 0, 0, 0);
const frame = (over: Partial<FrameView> = {}): FrameView => ({
  time: 1, dt: 1 / 60, dayPhase: 0.25, daylight: 1, sunDir: { x: 0.4, y: 0.8, z: 0.2 }, hush: 0, region: "plains", underwater: false, target: null, held: null, actors: [], drops: [], cords: [],
  camera: { x: 0, y: 12, z: 0, yaw: 0, pitch: 0, fov: 75 }, ...over,
}) as unknown as FrameView;

describe("the wave of a Waylamp", () => {
  it("runs outward for four seconds, slowly at first, and never turns back", () => {
    expect(WAVE_SECONDS).toBe(4);
    expect(waveRadius(0)).toBe(0); expect(waveRadius(WAVE_SECONDS)).toBeCloseTo(WAVE_REACH, 6);
    for (let t = 0; t < WAVE_SECONDS; t += 0.1) expect(waveRadius(t + 0.1)).toBeGreaterThan(waveRadius(t));
    expect(waveRadius(1)).toBeLessThan(WAVE_REACH / 4);
    expect(waveRadius(LAMP_SECONDS, false)).toBeCloseTo(LAMP_REACH, 6);
  });
  it("leaves nothing behind, no light and no hole in the Hush", () => {
    const end = waveAt(WAVE_SECONDS + 4);
    expect(end).toEqual({ radius: 0, ring: 0, glow: 0, push: 0 });
    for (let t = 0; t < 8; t += 0.05) for (const v of Object.values(waveAt(t))) expect(Number.isFinite(v) && v >= 0).toBe(true);
  });
  it("starts and fades without a jump", () => {
    for (const k of ["ring", "glow", "push"] as const) for (let t = 0; t < 8; t += 1 / 60) expect(Math.abs(waveAt(t + 1 / 60)[k] - waveAt(t)[k])).toBeLessThan(0.2);
  });
  it("has no running front for players who asked for less motion", () => {
    for (let t = 0; t < 8; t += 0.1) expect(waveAt(t, true, true).ring).toBe(0);
    expect(waveAt(2, true, true).glow).toBeGreaterThan(0.2);
    expect(waveAt(2, true, true).push).toBe(waveAt(2).push);
  });
  it("clears only the part of a view that lies inside it", () => {
    const ahead = [0, 0, -1] as const;
    expect(clearedAt(50, [0, 0, 0], ahead, 20), "standing in the middle").toBeCloseTo(20);
    expect(clearedAt(10, [0, 0, 0], ahead, 20), "a surface inside").toBeCloseTo(10);
    expect(clearedAt(50, [0, 0, -30], ahead, 10), "a wave further off").toBeCloseTo(20);
    expect(clearedAt(25, [0, 0, -30], ahead, 10), "a surface in the middle of it").toBeCloseTo(5);
    expect(clearedAt(50, [0, 0, 30], ahead, 10), "behind the eye").toBe(0);
    expect(clearedAt(50, [30, 0, -30], ahead, 10), "beside the ray").toBe(0);
  });
});

describe("the Hush comes and goes", () => {
  it("arrives where the climb is lowest and reaches everything", () => {
    for (let h = 0; h <= 1; h += 0.05) for (let c = 0; c < 1; c += 0.1) expect(coverAlong(hushCoverAt(h), c)).toBeGreaterThanOrEqual(coverAlong(hushCoverAt(h), c + 0.1));
    for (const c of [0, 0.5, 1]) { expect(coverAlong(0, c)).toBe(0); expect(coverAlong(1, c)).toBe(1); }
  });
  it("is carried off by the wave of light, never sooner than half way at once", () => {
    expect(hushLeft(0)).toBe(1); expect(hushLeft(WAVE_SECONDS)).toBe(0);
    for (let t = 0; t < 4; t += 0.05) expect(hushLeft(t + 0.05)).toBeLessThanOrEqual(hushLeft(t));
    const veil = new Veil(); veil.step(1, 0.016, -1, 0, 0, 0); veil.lit();
    expect(veil.step(0, 0.016, 0.1, 0, 0, 0)).toBeGreaterThan(0.95);
    expect(veil.step(0, 0.016, 2, 0, 0, 0)).toBeGreaterThan(0.3);
    expect(veil.step(0, 0.016, 3.99, 0, 0, 0)).toBeLessThan(0.01);
  });
  it("breathes when one walks into lamplight, and shows a new place at once", () => {
    const veil = new Veil(); expect(veil.step(0.8, 0.016, -1, 0, 0, 0)).toBe(0.8);
    const next = veil.step(0.2, 0.016, -1, 0.1, 0, 0);
    expect(next).toBeLessThan(0.8); expect(next).toBeGreaterThan(0.7);
    for (let i = 0; i < 400; i++) veil.step(0.2, 0.016, -1, 0.1, 0, 0);
    expect(veil.value).toBe(0.2);
    expect(veil.step(0.9, 0.016, -1, 200, 0, 0)).toBe(0.9);
  });
  it("shows the Hush at once when the clock is held for a picture", () => {
    const veil = new Veil(); expect(veil.step(0, 0, -1, 0, 0, 0)).toBe(0);
    expect(veil.step(1, 0, -1, 0, 0, 0)).toBe(1);
  });
});

describe("life in the air", () => {
  it("has something of its own for most regions, clear air by the water and below ground, and fireflies for the evening in the swamp", () => {
    for (const r of ["plains", "forest", "birch_forest", "snowy_peaks", "desert", "red_canyon", "swamp"]) expect(driftFor(r, 0.25)).toBe(r);
    for (const r of ["caves", "lake"]) expect(driftFor(r, 0.25)).toBeNull();
    for (const k of Object.keys(DRIFTS)) expect(REGIONS as readonly string[]).toContain(k.replace("_dusk", ""));
    expect(driftFor("swamp", 0.48)).toBe("swamp_dusk");
    expect(driftFor("swamp", 0.99)).toBe("swamp");
  });
  it("stands still and empty under a closed Hush", () => {
    for (const k of Object.keys(DRIFTS)) { expect(driftShare(k, 1, 0)).toBe(1); expect(driftShare(k, 0, 1)).toBe(0); }
    expect(driftShare("swamp_dusk", 0, 0)).toBe(1);
  });
  it("puts every piece at the same place each time, spread evenly", () => {
    const a = new Float32Array(4), b = new Float32Array(4), cells = new Array<number>(8).fill(0);
    for (let i = 0; i < 640; i++) {
      seedAt(i, a, 0); seedAt(i, b, 0); expect(a).toEqual(b);
      for (const v of a) expect(v >= 0 && v < 1).toBe(true);
      cells[(a[0] < 0.5 ? 0 : 1) + (a[1] < 0.5 ? 0 : 2) + (a[2] < 0.5 ? 0 : 4)]++;
    }
    for (const n of cells) expect(Math.abs(n - 80)).toBeLessThan(12);
  });
  it("is thinner with less motion and gone under water", () => {
    const run = (calm: boolean, over: Partial<FrameView> = {}): string | null => { const air = new AirLife(); air.calm = calm; air.step(frame(over), 1 / 60, flat(), 1); return air.showing; };
    expect(run(false)).toBe("plains"); expect(run(true)).toBe("plains");
    expect(run(false, { underwater: true })).toBeNull(); expect(run(false, { hush: 1 })).toBeNull();
  });
  it("knows the ground and the crowns above it", () => {
    const leaf = Object.keys(BLOCK).find((k) => k.endsWith("leaves") || k.includes("crown") || k.includes("canopy"));
    const map = new GroundMap(); map.update(flat(leaf ? { "3,16,3": BLOCK[leaf] } : {}), 0, 0, true);
    expect(map.floorAt(3, 3)).toBe(10); expect(map.floorAt(0, 0)).toBe(10);
    expect(map.floorAt(500, 0), "a column never looked at").toBe(-1);
  });
});

describe("quiet things around the camera", () => {
  it("follow from the place alone", () => {
    for (let i = 0; i < 50; i++) { const c = chance(i, 7, -i); expect(c).toBe(chance(i, 7, -i)); expect(c >= 0 && c < 1).toBe(true); }
    let mean = 0; for (let i = 0; i < 4000; i++) mean += chance(i % 20, Math.floor(i / 400), Math.floor(i / 20) % 20) / 4000;
    expect(mean).toBeGreaterThan(0.46); expect(mean).toBeLessThan(0.54);
  });
  it("finds a lit lamp and leaves a dark one alone", () => {
    expect(springAt(flat({ "0,10,0": BLOCK.lantern }), 0, 10, 0)?.kind).toBe("lamp");
    expect(springAt(flat({ "0,10,0": makeState(BLOCK.lantern, V_DIMMED) }), 0, 10, 0)).toBeNull();
    expect(springAt(flat(), 0, 9, 0)).toBeNull();
  });
  it("looks at a set number of cells and finds the same things again", () => {
    let asked = 0; const world = flat({ "2,10,2": BLOCK.lantern }), counting = { ...world, get: (x: number, y: number, z: number) => { asked++; return world.get(x, y, z); } } as WorldView;
    const scout = new Scout(); scout.look(counting, 0, 12, 0, 0, 170); expect(asked).toBeLessThan(1500);
    const all = (): string[] => { const s = new Scout(); for (let i = 0; i < 90; i++) s.look(world, 0, 12, 0, i / 60); return s.springs.filter((p) => p.live).map((p) => `${p.kind}${p.x},${p.y},${p.z}`).sort(); };
    expect(all()).toEqual(all()); expect(all()).toContain("lamp2,10,2");
  });
});

describe("the hand", () => {
  it("cracks a face in every look along the lines of the Pixel tiles, from the middle to the rim", () => {
    const map = crackPicture(), at = (x: number, y: number, k: number): number => map[(y * 64 + x) * 4 + k];
    let broken = 0, first = 999, last = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const when = at(x * 4 + 2, y * 4 + 2, 0) / 255 * 16, tile = BREAKS[y * 16 + x];
      if (tile > 16) { expect(when).toBe(16); continue; }
      broken++; expect(when).toBeCloseTo(tile, 1); expect(tile).toBeLessThanOrEqual(CRACK_STEPS);
      const off = Math.hypot(x - 7.5, y - 7.5); if (tile < 1) first = Math.min(first, off); if (tile > 6) last = Math.max(last, off);
      // Toon's smooth line runs through the same texel, and breaks there at about the same time.
      const near = [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => at(x * 4 + i, y * 4 + j, 1))); expect(Math.min(...near) / 255 * 0.125).toBeLessThan(0.05);
    }
    expect(broken).toBeGreaterThan(60); expect(first).toBeLessThan(1); expect(last).toBeGreaterThan(8);
  });
  it("raises dust by how hard one lands: a jump a little, a step down nothing", () => {
    expect(landingPower(-3, 0)).toBe(0); expect(landingPower(-8, 0)).toBeGreaterThan(0); expect(landingPower(-8, -8)).toBe(0);
    expect(landingPower(-20, 0)).toBeGreaterThan(landingPower(-8, 0)); expect(landingPower(-90, 0)).toBe(1);
  });
  it("tells a lamp that catches fire from one that goes out", () => {
    const lamp = BLOCK.lantern, out = makeState(lamp, V_DIMMED);
    expect(lampChange(0, lamp)).toBe("lit"); expect(lampChange(out, lamp)).toBe("lit"); expect(lampChange(lamp, out)).toBe("out");
    expect(lampChange(lamp, 0), "taken away is not blown out").toBeNull(); expect(lampChange(lamp, lamp)).toBeNull(); expect(lampChange(0, BLOCK.stone)).toBeNull();
    expect(lampChange(BLOCK.waylamp_dark, BLOCK.waylamp_lit)).toBe("lit");
  });
  it("has colours for every block, finite and in range", () => {
    for (const id of Object.values(BLOCK)) if (id) { const p = blockPaints(blockDef(id)); for (const set of [p.bits, p.dust]) { expect(set.length).toBeGreaterThan(0); for (const c of set) for (const v of c) expect(v >= 0 && v <= 1.001).toBe(true); } }
  });
});

describe("loose pieces", () => {
  const broke = (x = 0): SimEvent => ({ type: "blockChanged", by: 1, edit: { x, y: 9, z: 0, state: 0, before: BLOCK.stone } });
  let loose: Particles, moments: Moments;
  beforeEach(() => { loose = new Particles(); loose.setLimit(POOL); moments = new Moments(loose, light); moments.asks = false; moments.setWorld(flat()); });
  const alive = (): number => loose.alive;

  it.each(["pixel", "voxel", "toon"] as const)("keeps simultaneous %s strikes on different blocks independent", (look) => {
    loose.look = look;
    moments.step(frame(), 0.016, 1);
    const hit = (x: number) => moments.handle({ type: "digProgress", x, y: 9, z: 0, amount: 0.3 });
    const start = alive();
    hit(160);
    expect(alive()).toBe(start);
    hit(4);
    const near = alive();
    expect(near).toBeGreaterThan(start);
    hit(0);
    const mine = alive();
    expect(mine).toBeGreaterThan(near);
    hit(4); hit(0);
    expect(alive()).toBe(mine);
    moments.step(frame(), 0.12, 1);
    const later = alive();
    hit(0);
    expect(alive()).toBeGreaterThan(later);
  });

  it("sheds chips at the contact near a block edge, including from the shoulder view", () => {
    const emit = vi.spyOn(loose, "emit");
    moments.step(frame({ firstPerson: false, target: { x: 0, y: 9, z: 0, face: 2, dig: 0.42, point: { x: 0.95, y: 10, z: 0.26 } } }), 0.12, 1);
    moments.handle({ type: "digProgress", x: 0, y: 9, z: 0, amount: 0.42 });
    const chips = emit.mock.calls.filter(([kind]) => kind === "chip");
    expect(chips.length).toBeGreaterThan(0);
    for (const [, x, y, z] of chips) {
      expect(Math.abs(x - 0.8)).toBeLessThan(0.1);
      expect(y).toBeCloseTo(10.03);
      expect(Math.abs(z - 0.26)).toBeLessThan(0.1);
    }
  });

  it("leaves rings in water and steam over lava, for drips and larger splashes", () => {
    moments.setWorld(flat({ "0,10,0": BLOCK.lava, "1,10,0": BLOCK.water }));
    moments.step(frame(), 1 / 60, 1);
    const start = alive();
    loose.onImpact(0.5, 11, 0.5, 2, true);
    expect(alive() - start).toBe(1);
    moments.handle({ type: "splash", x: 0.5, y: 10.8, z: 0.5, strength: 0.6 });
    expect(alive() - start).toBeGreaterThan(1);
    expect(moments.marks.alive).toBe(0);
    loose.onImpact(1.5, 11, 0.5, 2, true);
    expect(moments.marks.alive).toBe(1);
    moments.handle({ type: "splash", x: 1.5, y: 10.8, z: 0.5, strength: 0.6 });
    expect(moments.marks.alive).toBe(3);
  });

  it("fly when a block breaks, come to rest and are gone", () => {
    moments.handle(broke()); expect(alive(), "nobody knows yet where the eye is").toBe(0);
    moments.step(frame(), 1 / 60, 1); moments.handle(broke());
    expect(alive()).toBeGreaterThan(8);
    for (let i = 0; i < 60 * 8; i++) loose.step(1 / 60);
    expect(alive()).toBe(0);
  });
  it("take the light of the brightest side, for the cell of the block itself is still dark", () => {
    // Daylight stands above the block; the block and the ground beside it hold none.
    moments = new Moments(loose, (_x, y, _z, out = new THREE.Vector4()) => out.set(y > 10 ? 1 : 0, 0, 0, 0)); moments.asks = false; moments.setWorld(flat());
    moments.step(frame(), 1 / 60, 1); moments.handle(broke());
    const { data } = (loose as unknown as { light: { data: Float32Array } }).light;
    for (let i = 0; i < alive(); i++) expect(data[i * 4], `piece ${i}`).toBe(1);
  });
  it("never outgrow the pool, however much happens at once", () => {
    for (let n = 0; n < 40; n++) {
      for (let i = 0; i < 60; i++) { moments.handle(broke(i % 9)); moments.handle({ type: "splash", x: i % 5, y: 10, z: 0, strength: 1 }); moments.handle({ type: "hit", target: 3, amount: 2, x: 1, y: 11, z: 1 }); }
      moments.handle({ type: "waylampLit", index: 0, x: 4, y: 11, z: 4 });
      moments.step(frame({ time: n / 60 }), 1 / 60, 1);
      expect(alive()).toBeLessThanOrEqual(POOL);
    }
    expect(MARKS).toBeLessThanOrEqual(128);
  });
  it("take events far away, unknown ones and a missing world without a word", () => {
    moments.step(frame(), 1 / 60, 1); moments.handle(broke(900)); moments.step(frame(), 1 / 60, 1); expect(alive()).toBe(0);
    moments.handle({ type: "somethingNew" } as unknown as SimEvent);
    moments.setWorld(null); moments.handle(broke()); expect(() => moments.step(frame(), 1 / 60, 1)).not.toThrow();
  });
  it("let a Waylamp clear the Hush over four seconds, also with less motion", () => {
    for (const calm of [false, true]) {
      const m = new Moments(new Particles(), light); m.asks = false; m.calm = calm; m.setWorld(flat());
      expect(m.step(frame({ hush: 1 }), 1 / 60, 1)).toBe(1);
      m.handle({ type: "waylampLit", index: 0, x: 4, y: 11, z: 4 });
      const seen: number[] = []; for (let i = 0; i < 60 * 5; i++) seen.push(m.step(frame({ hush: 0, time: i / 60 }), 1 / 60, 1));
      expect(seen[6]).toBeGreaterThan(0.9); expect(seen[120]).toBeGreaterThan(0.2); expect(seen[120]).toBeLessThan(0.8); expect(seen[270]).toBeLessThan(0.02);
    }
  });
});

describe("the four languages", () => {
  it("cut the same light and shapes for every style", () => {
    for (const id of STYLES) {
      expect(CUTS[id].gain).toBeGreaterThan(0); expect(CUTS[id].tint).toHaveLength(3);
      const g = shapeGeometry(id), parts = g.userData.parts as Record<number, { start: number; count: number }>;
      expect(parts[0].count).toBeGreaterThan(0); expect(g.getAttribute("position").count).toBeLessThan(400);
      for (const p of Object.values(parts)) expect(p.start + p.count).toBeLessThanOrEqual(g.getAttribute("position").count);
    }
  });
  it("keeps both sides of a switch apart: three merges texture nodes that hold the same texture", () => {
    const c = new Compositor(), sides = c as unknown as { from: { value: unknown }; to: { value: unknown } }, t = new THREE.Texture();
    expect(sides.from.value).not.toBe(sides.to.value);
    for (const [to, from] of [[t, null], [null, null], [t, t], [null, t]] as const) { c.set(to, from, 1); expect(sides.from.value).not.toBe(sides.to.value); }
    c.dispose();
  });
});

describe("clear air", () => {
  it("floats by day in Pixel nowhere but as snow on the peaks, and in the evening as fireflies", () => {
    for (const k of Object.keys(DRIFTS)) { expect(piecesOf("pixel", k, 1) > 0, k).toBe(k === "snowy_peaks" || k === "swamp_dusk"); for (const look of ["voxel", "toon", "real"] as const) expect(piecesOf(look, k, 1)).toBeGreaterThan(0); }
    expect(piecesOf("voxel", null, 1)).toBe(0);
  });
  it("lets a drop fall in the light of the dark below, not in that of the bright ceiling", () => {
    let moments = new Moments(new Particles(), (_x, y, _z, out = new THREE.Vector4()) => out.set(0, 0.9, 0.7, 0.3).multiplyScalar(y > 14 ? 1 : 0.1)); moments.asks = false; moments.setWorld(flat());
    expect(moments.fallLight(0.5, 16.5, 0.5, new THREE.Vector4()).y).toBeCloseTo(0.09);
    // Ground is as dark as can be, and says nothing about the air above it.
    moments = new Moments(new Particles(), (_x, y, _z, out = new THREE.Vector4()) => out.set(0, y < 10 ? 0 : 0.5, 0, 0)); moments.asks = false; moments.setWorld(flat());
    expect(moments.fallLight(0.5, 12.5, 0.5, new THREE.Vector4()).y).toBeCloseTo(0.5);
  });
  it("has at most a few dim grains around a lamp, and none within three metres", async () => {
    const { DUST_FROM, DUST_EVERY } = await import("../../src/render/moments/moments"), { DUST } = await import("../../src/render/moments/paints");
    expect(DUST_FROM).toBeGreaterThan(3.2); expect(3.4 / DUST_EVERY).toBeLessThan(5);
    for (const c of DUST) { expect(Math.max(...c)).toBeLessThan(0.3); expect(Math.max(...c) - Math.min(...c), "grey").toBeLessThan(0.05); }
  });
});

describe("near the eye", () => {
  it("nothing loose fills the view, and everything has its size again from three metres on", async () => {
    const { spareAt } = await import("../../src/render/moments/shapes"), { AIR_FROM, AIR_FULL, DRIFTS } = await import("../../src/render/moments/air-life");
    // A copper leaf at arm's length would be a red patch; the largest one may take four hundredths of its distance.
    for (const d of [0.3, 0.8, 1.2]) expect(spareAt(d, 0.3) / d).toBeLessThan(0.041);
    expect(spareAt(2, 0.3) / 2).toBeLessThan(0.13); expect(spareAt(0.05, 0.3)).toBe(0);
    expect(spareAt(3, 0.26)).toBe(0.26);
    // What only floats by keeps away altogether, so the largest leaf never takes a tenth of the height of the picture.
    expect(AIR_FROM).toBeGreaterThan(2); expect(AIR_FULL).toBeLessThan(4);
    const most = Math.max(...Object.values(DRIFTS).map((d) => d.size * 1.35 * 1.3)), half = (AIR_FROM + AIR_FULL) / 2;
    expect((most * 0.5) / (2 * half * Math.tan(0.61))).toBeLessThan(0.07);
  });
});

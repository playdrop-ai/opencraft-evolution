/**
 * What makes a crown of Real more than the same four pictures over and over, asked of its own shaders over pieces of the real land: boughs that are turned and bent each their
 * own way, that hold on to the trunk beside them, that do not jump where the mesh is swapped, and trees of three kinds. And what a pixel of it asks of the graphics card.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { Crowns, GROVE_MEAN } from "../../src/render/styles/real/ground/crowns";
import { THROUGH, UNDERSIDE, ofTree } from "../../src/render/styles/real/ground/habit";
import { groundUniforms } from "../../src/render/styles/real/ground/sheets";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildLooks } from "../../src/render/styles/real/looks";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff } from "../../src/render/styles/real/stuff";
import { uniform, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { BIRCHES, FOREST, PEAKS, alive, noise, sky, stand, type Grown, type Look, type Place } from "./foliage-rig";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Bough { o: Grown; /** Its instance. */ i: number; /** Its number in its block. Odd ones lie along the skin of the crown, even ones reach out. */ number: number; kind: number; away: number; rows: number; columns: number; corner: (row: number, column: number) => number }
/** All whole boughs in sight, past the distance at which the last spray has gone. */
function boughs(place: Place, look: Look): Bough[] {
  return alive(stand(place, look), "crowns").flatMap((o) => {
    const columns = o.each / 4 === 9 ? 3 : 2, rows = o.each / 4 / columns, leaf = o.g.getAttribute("leaf").array, out: Bough[] = [];
    for (let i = 0; i < o.count; i++) for (let c = 0; c < 4; c++) {
      const corner = (row: number, column: number): number => i * o.each + (c * rows + row) * columns + column, number = (leaf[i * 4 + 3] >>> 24) * 4 + c, away = o.v.vCrownWay[corner(0, 0) * 4 + 3];
      if (number < 8 && away > 6) out.push({ o, i, number, kind: (leaf[i * 4] >>> 18) & 3, away, rows, columns, corner });
    }
    return out;
  });
}
const point = ({ o }: Bough, at: number): number[] => [0, 1, 2].map((k) => o.v.vCrownPlace[at * 3 + k]);
/** From the middle of the straight line between the ends of an edge to the middle of that edge. */
const bend = (b: Bough): number[] => { const [foot, middle, tip] = [0, 1, 2].map((row) => point(b, b.corner(row, 0))); return middle.map((x, k) => x - (foot[k] + tip[k]) / 2); };
const median = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];
const around = (place: Place, look: Look): Bough[] => [20, 110, 200, 290].flatMap((yaw) => boughs(place, { ...look, yaw }));

describe("the boughs of a crown", () => {
  it.each([["oak", 1, FOREST], ["birch", 2, BIRCHES], ["spruce", 3, PEAKS]] as const)("of %s that lie on its skin show their picture either way round", (_, kind, place) => {
    // The sign of the last number says on which side of the card the crown lies, and with it which way round the picture is seen from outside.
    const skin = around(place, { to: 20, pitch: 10 }).filter((b) => b.kind === kind && b.number % 2 === 1), turned = skin.filter((b) => b.o.v.vCrownSide[b.corner(0, 0) * 4 + 3] < 0).length;
    expect(skin.length).toBeGreaterThan(200); expect(turned / skin.length).toBeGreaterThan(0.35); expect(turned / skin.length).toBeLessThan(0.65);
  });

  it("bend close by, and are straight before the mesh without corners in its middle takes over", () => {
    const birches = (look: Look): number[] => around(BIRCHES, { pitch: 5, ...look }).filter((b) => b.kind === 2 && b.rows === 3).map((b) => Math.hypot(...bend(b)));
    const near = birches({ from: 6, to: 11 }), far = birches({ from: 20.4, to: 22 }); expect(near.length).toBeGreaterThan(50); expect(far.length).toBeGreaterThan(20);
    // What is left there is the sway of the wind, which is no straight line either. The droop of a birch alone is some eight centimetres.
    expect(median(near)).toBeGreaterThan(0.05); expect(median(far)).toBeLessThan(0.03);
  });

  it("bend to the left as often as to the right", () => {
    // They droop straight down, so what the middle of an edge lies off to the side, measured on the level, is their own bend and a little wind.
    const oaks = (look: Look): number[] => around(FOREST, { pitch: 10, ...look }).filter((b) => b.kind === 1 && b.rows === 3).flatMap((b) => { const k = b.corner(0, 0) * 4, x = b.o.v.vCrownSide[k], z = b.o.v.vCrownSide[k + 2], level = x * x + z * z, off = bend(b); return level > 0.5 ? [(off[0] * x + off[2] * z) / level] : []; });
    const near = oaks({ from: 6, to: 12 }), far = oaks({ from: 20.4, to: 22 }), wide = (list: number[]): number => median(list.map(Math.abs)); expect(near.length).toBeGreaterThan(50); expect(far.length).toBeGreaterThan(20);
    const left = near.filter((x) => x > 0).length / near.length; expect(left).toBeGreaterThan(0.3); expect(left).toBeLessThan(0.7);
    expect(wide(near)).toBeGreaterThan(0.017); expect(wide(near)).toBeGreaterThan(wide(far) * 1.5);
  });

  it("start on the bark where a trunk stands beside their block", () => {
    const from: number[] = [];
    for (const b of around(FOREST, { to: 20, pitch: 10 })) {
      if (b.number % 2) continue;
      const leaf = b.o.g.getAttribute("leaf").array, w = leaf[b.i * 4], cells = leaf[b.i * 4 + 2], tag = leaf[b.i * 4 + 3], base = b.o.mesh.position;
      const solid = [14, 12, 16, 10, 22, 4].map((bit, f) => !((w >>> (20 + f)) & 1) && !((cells >>> bit) & 1)), sides = [0, 1, 4, 5].filter((f) => solid[f]); if (sides.length !== 1 || solid[2] || solid[3]) continue;
      const cell = [base.x + (w & 31) + (((tag >>> 16) & 15) - 8) * 32, (w >>> 10) & 255, base.z + ((w >>> 5) & 31) + (((tag >>> 20) & 15) - 8) * 32], axis = sides[0] >> 1, face = cell[axis] + (sides[0] & 1 ? 0 : 1);
      const foot = (point(b, b.corner(0, 0))[axis] + point(b, b.corner(0, b.columns - 1))[axis]) / 2; from.push(Math.abs(foot - face));
    }
    // Before they knew of the trunk they began about a third of a metre from it.
    expect(from.length).toBeGreaterThan(40); expect(median(from)).toBeLessThan(0.15);
  });
});

describe("the greens of a wood", () => {
  it("differ from grove to grove by a shade, and are as bright as before on the whole", () => {
    const { data } = noise.image as unknown as { data: Uint8Array }; let sum = 0; for (let i = 3; i < data.length; i += 4) sum += data[i] / 255; expect(Math.abs(sum / (data.length / 4) - GROVE_MEAN)).toBeLessThan(0.015);
    // Oaks alone, a mean for each five metres of the wood, where enough of it is in sight.
    const groves = new Map<string, number[]>(); for (const b of around(FOREST, { to: 22, pitch: 10 })) if (b.kind === 1) { const at = b.corner(0, 0), [x, , z] = point(b, at), key = `${Math.floor(x / 5)},${Math.floor(z / 5)}`, g = groves.get(key) ?? [0, 0, 0]; groves.set(key, [g[0] + b.o.v.vCrownTint[at * 4], g[1] + b.o.v.vCrownTint[at * 4 + 1], g[2] + 1]); }
    const all = [...groves.values()].filter((g) => g[2] > 60).map((g) => [g[0] / g[2], g[1] / g[2]]), green = all.map((g) => g[1]).sort((a, b) => a - b), wide = green[green.length - 1] / green[0], what = `${all.length} groves, ${wide.toFixed(3)}`;
    expect(all.length, what).toBeGreaterThan(8); expect(wide, what).toBeGreaterThan(1.05); expect(wide, what).toBeLessThan(1.7);
  });
});

describe("three kinds of trees", () => {
  it("are told apart by the number of their kind, in numbers and in colours", () => {
    const kind = uniform(1), all: [N, (i: number) => readonly number[]][] = [[ofTree(kind, ...THROUGH), (i) => THROUGH[i]], [vec3(ofTree(kind, 0.25, 0.5, 0.75)), (i) => [0, 1, 2].map(() => (i + 1) / 4)]];
    for (const [asked, right] of all) {
      const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(asked, 1); const st = new Stages(m, new THREE.PlaneGeometry());
      for (let i = 0; i < 3; i++) {
        kind.value = i + 1; const given: Record<string, Numbers> = {}; for (const slot of st.pixel.inputs) given[slot.name] = new Float32Array(slot.size);
        const { color } = st.pixel.run(given, 1); right(i).forEach((x, k) => expect(color[k], `kind ${i + 1}`).toBeCloseTo(x, 5));
      }
    }
  });
  it("let light through, and look from below, each in a colour of its own", () => {
    const [oak, birch, spruce] = THROUGH, warm = (c: readonly number[]): number => c[0] / c[2]; expect(warm(birch)).toBeGreaterThan(warm(oak)); expect(warm(oak)).toBeGreaterThan(warm(spruce) * 1.5); expect(warm(UNDERSIDE[0])).toBeGreaterThan(warm(UNDERSIDE[2]) * 1.3);
    expect((stand(FOREST, { to: 4 }).crowns.meshes[0].material as THREE.Material).userData.through).toHaveLength(3);
  });
});

describe("a pixel of a crown", () => {
  it.each(["high", "medium"] as const)("asks no more of the graphics card than every one has, with streamed photo detail and all light of the style, on %s settings", (tier) => {
    vi.stubGlobal("document", { baseURI: "http://localhost/" });
    try {
      const nodes = new FrameUniforms().nodes, view = new View(), quality = profileFor(tier, false), stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true }); expect(stuff.detail).toBeTruthy();
      const shadows = new SunShadows({ renderer: { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true }, caps: { backend: "webgpu", mobile: false }, quality, nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, true);
      const bounce = new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, buildLooks().mean, tier === "high"), light = new RealLight({ sky, openness: new Air(sky, nodes).openness, shadows, bounce, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
      const crowns = new Crowns({ nodes, noise, terrain: { land: () => [], stamp: 0 } as any, ground: groundUniforms(), stuff, sun: sky.lightDir, frame: view.frame }, quality), { geometry, material } = crowns.meshes[0];
      const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; registerLight(renderer);
      const b = renderer.backend.createNodeBuilder(new THREE.Mesh(geometry, material as THREE.Material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.lightsNode = lights([light]); b.build();
      const text = b.fragmentShader as string, count = (r: RegExp): number => [...text.matchAll(r)].length, passed = /struct VaryingsStruct \{([^}]*)\}/.exec(b.vertexShader)![1].match(/@location/g)!.length;
      // The light of the style is in it, or the numbers say nothing, and it asked `userData` for the colours of the three trees.
      expect(count(/var<storage/g)).toBeGreaterThanOrEqual(3); for (const colour of THROUGH) expect(text.replace(/\s+/g, "")).toContain(colour.join(","));
      expect(count(/:\s*texture_/g)).toBeLessThanOrEqual(16); expect(count(/:\s*sampler/g)).toBeLessThanOrEqual(16); expect(count(/var<storage/g)).toBeLessThanOrEqual(8); expect(passed).toBeLessThanOrEqual(16);
      // three numbers them all, those too that no pixel reads, and the side of a card that is seen takes one place more.
      const places = [.../struct VaryingsStruct \{([^}]*)\}/.exec(b.vertexShader)![1].matchAll(/@location\(\s*(\d+)\s*\)/g)].map((m) => Number(m[1])); expect(Math.max(...places)).toBeLessThan(16); expect(passed + 1).toBeLessThanOrEqual(16);
    } finally { vi.unstubAllGlobals(); }
  });
});

/** A block in the hand is the block that will stand there: the same picture in every look, square for square where a look has squares. */
import * as THREE from "three/webgpu";
import { uniform, vec2, vec3, float } from "three/tsl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActorView, DropView, FrameView, StyleId } from "../../src/contract";
import { ActorLayer } from "../../src/actors/draw/layer";
import { wearing } from "../../src/actors/draw/nodes";
import { makeMesh } from "../../src/actors/mesh/make";
import { BLOCK_HALF } from "../../src/actors/mesh/pattern";
import { formOf } from "../../src/art/icons/forms";
import { placeOnTile, shownOn, unturned } from "../../src/art/shown";
import { tileOf } from "../../src/art/tiles";
import { SIDE } from "../../src/art/tiles/tile";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import type { BlockPaint, BlockPlace } from "../../src/render/types";
import { mockRenderer } from "./hands-gl";
import { serve } from "./people-kit";

vi.setConfig({ testTimeout: 90_000 });
/** Colour of every square of a side of the mesh, and how often it is covered. Axis and sign name the side. */
function sideOf(key: string, look: StyleId, axis: number, sign: number): { rgb: number[]; times: number }[] {
  const N = SIDE, m = makeMesh(`item:${key}`, look, 0).solid, [au, av] = [[2, 1], [0, 2], [0, 1]][axis], out: { rgb: number[]; times: number }[] = [];
  const unit = (i: number, a: number) => (a === 1 ? m.position[i * 3 + 1] / (BLOCK_HALF * 2) : m.position[i * 3 + a] / (BLOCK_HALF * 2) + 0.5);
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
    const px = (u + 0.31) / N, py = (v + 0.43) / N; let rgb: number[] = [], times = 0;
    for (let t = 0; t < m.index.length; t += 3) {
      const [a, b, c] = [m.index[t], m.index[t + 1], m.index[t + 2]];
      if (m.normal[a * 4 + axis] !== sign * 32767) continue;
      const e = (p: number, q: number) => (unit(q, au) - unit(p, au)) * (py - unit(p, av)) - (unit(q, av) - unit(p, av)) * (px - unit(p, au)), s = [e(a, b), e(b, c), e(c, a)];
      if (s.every((x) => x > 0) || s.every((x) => x < 0)) { times++; rgb = [...m.paint.slice(a * 4, a * 4 + 3)]; }
    }
    out.push({ rgb, times });
  }
  return out;
}
/** The drawing that a placed block shows on that side. */
function picture(key: string, face: number): number[][] {
  const block = BLOCKS[BLOCK[key]], form = formOf(block), shown = shownOn(block, "boxes" in form ? form.boxes[0].variant : 0, face), t = tileOf(shown.tile), out: number[][] = [];
  for (let v = 0; v < SIDE; v++) for (let u = 0; u < SIDE; u++) { const [x, y] = unturned(shown, ...placeOnTile(face, (u + 0.5) / SIDE, (v + 0.5) / SIDE)), i = (Math.floor(y * SIDE) * SIDE + Math.floor(x * SIDE)) * 3; out.push([t.rgb[i], t.rgb[i + 1], t.rgb[i + 2]]); }
  return out;
}

describe("a held block in the looks made of squares", () => {
  it.each(["grass_block", "stone", "dirt", "oak_log", "diamond_ore", "crafting_table", "furnace"])("shows %s as it will stand", (key) => {
    for (const look of ["pixel", "voxel"] as const) for (const [axis, sign] of [[0, 1], [1, 1], [2, 1], [1, -1]]) {
      const got = sideOf(key, look, axis, sign), want = picture(key, axis * 2 + (sign > 0 ? 0 : 1));
      got.forEach(({ rgb, times }, i) => { if (times !== 1) throw new Error(`${look} ${axis} ${sign} square ${i} is covered ${times} times`); });
      expect(got.map((g) => g.rgb), `${look} ${axis} ${sign}`).toEqual(want);
    }
  });
  it("costs little, and less from afar", () => {
    for (const key of ["grass_block", "stone_bricks", "stone"]) {
      const n = (look: StyleId, d: 0 | 1 | 2) => makeMesh(`item:${key}`, look, d).solid.index.length / 3;
      expect(n("pixel", 0)).toBeLessThanOrEqual(3072); expect(n("voxel", 0)).toBeLessThanOrEqual(3072);
      expect(n("voxel", 1)).toBeLessThanOrEqual(768); expect(n("voxel", 2)).toBeLessThanOrEqual(192);
      expect(n("toon", 0)).toBeLessThan(700); expect(n("real", 0)).toBeLessThan(700);
    }
  });
  it("keeps the shape of a step and of half a block", () => {
    const top = (key: string) => { const p = makeMesh(`item:${key}`, "pixel", 0).solid.position; let y = 0; for (let i = 1; i < p.length; i += 3) y = Math.max(y, p[i]); return y / (BLOCK_HALF * 2); };
    expect(top("stone_bricks")).toBeCloseTo(1); expect(top("oak_slab")).toBeCloseTo(0.5); expect(top("oak_stairs")).toBeCloseTo(1);
  });
});

describe("a carried block in the smooth looks", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const view = (held: string | null, drops: Partial<DropView>[] = []): FrameView => ({
    time: 1, dt: 1 / 60, dayPhase: 0.25, daylight: 1, hush: 0, camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 70 }, drops, held, firstPerson: true,
    actors: [{ id: 1, z: 0 }, { id: 2, z: -3 }].map(({ id, z }): ActorView => ({ id, kind: "maker", x: 0, y: 0, z, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 1, stride: 0, held: id === 1 ? held : "dirt", tint: 0.5, hurt: 0 })),
  } as unknown as FrameView);
  const stage = async (id: StyleId, blockPaint?: (at: BlockPlace) => BlockPaint) => {
    const layer = new ActorLayer({ localId: 1, worker: false }), root = new THREE.Group();
    layer.attach({ id, blockPaint, objectMaterial: (look) => { const m = new THREE.MeshBasicNodeMaterial(); m.name = look.key ?? ""; m.positionNode = look.positionNode as never; m.colorNode = look.colorNode as never; return m; } }, root, {
      nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high", mobile: false, viewDistance: 96, shadowDistance: 36 },
    });
    return { layer, root };
  };

  it("tells the shader which block each carried thing wears, and whether it is one's own", async () => {
    // Hands first: a block is only drawn in the hand of a body that has come.
    serve(); const { layer } = await stage("pixel"), drop = { id: 9, item: "sandstone", count: 1, x: 0.4, y: 0, z: -2, vx: 0, vy: 0, vz: 0 };
    layer.update("pixel", view("stone_bricks", [drop])); await layer.people.ready("pixel"); layer.update("pixel", view("stone_bricks", [drop]));
    for (let i = 0; i < 400 && layer.stats.items < 3; i++) { await new Promise((r) => setTimeout(r, 10)); layer.update("pixel", view("stone_bricks", [drop])); }
    const palette = (layer as unknown as { palette: { texture: THREE.DataTexture; used?: number } }).palette, data = palette.texture.image.data as Float32Array, worn = new Set<number>();
    // Every pose starts with five texels; the fourth holds phase, what is worn, how many bones and the size.
    for (let at = 0; at * 4 < data.length;) { const bones = data[(at + 3) * 4 + 2]; if (!bones) break; worn.add(data[(at + 3) * 4 + 1]); at += 5 + bones * 6; }
    for (const want of [wearing(BLOCK.stone_bricks, true), wearing(BLOCK.dirt, false), wearing(BLOCK.sandstone, false), 0, 1]) expect([...worn]).toContain(want);
    expect(wearing(0, true)).toBeLessThan(0); expect(wearing(0, false)).toBeGreaterThan(1);
  });
  it("is painted by the style itself, face by face", async () => {
    serve();
    const { renderer } = await mockRenderer(), camera = new THREE.PerspectiveCamera(); camera.position.z = 5;
    for (const id of ["toon", "real"] as const) {
      const asked: BlockPlace[] = [], paint = (at: BlockPlace): BlockPaint => { asked.push(at); return { color: vec3(1, 0, 0), rough: float(1), metal: float(0), open: float(1), glow: float(0), tilt: vec2(0, 0) } as BlockPaint; };
      const { root, layer } = await stage(id, paint), scene = new THREE.Scene(); scene.add(root);
      // Every solid item uses this shader. Compile one instance of it instead
      // of every body, animal, flame and piece of clothing in the layer.
      let found = false;
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.visible = !found && [mesh.material].flat().some(m => m.name === `actors-${id}-solid`);
        if (mesh.visible) { mesh.frustumCulled = false; found = true; }
      });
      try {
        expect(found, id).toBe(true);
        renderer.render(scene, camera);
      } finally { layer.dispose(); }
      expect(asked.length, id).toBeGreaterThan(0); for (const at of asked) for (const part of ["block", "face", "uv", "dx", "dy"] as const) expect(at[part], part).toBeDefined();
    }
  });
});

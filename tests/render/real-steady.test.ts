/** Real averages each picture with the one before. For that the two have to be two pictures, and lie on each other. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { beastNodes, CoatPictures } from "../../src/actors/beasts/nodes";
import { dangerNodes } from "../../src/actors/dangers/nodes";
import { toGeometry } from "../../src/actors/draw/crowd";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { profileFor } from "../../src/render/core/quality";
import { Air } from "../../src/render/styles/real/air";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { Post } from "../../src/render/styles/real/post";
import { View } from "../../src/render/styles/real/view";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";

const nodes = new Proxy({} as Record<string, unknown>, { get: (all, k: string) => (all[k] ??= uniform(0)) });
const sky = skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1)), view = new View();
const make = (post: boolean, view: View) => {
  const ctx = { quality: { ...profileFor("high", false), tier: "low", post }, caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => true } };
  return new Post(ctx as never, view, sky, new Air(sky, nodes as never), {} as never, null) as unknown as { q: { still: THREE.QuadMesh; copy: THREE.QuadMesh }; main: THREE.RenderTarget; steady: boolean };
};
const post = make(true, view);

describe("steadying", () => {
  const still = shaderText(post.q.still.material as THREE.Material, false, false);
  it("reads the picture before as well as the new one: three makes one input of two that begin with the same texture", () => {
    // The new picture, the one before, the meter, and the way that bodies have gone.
    expect(still.fragment.match(/: texture_2d<f32>/g)).toHaveLength(4);
  });
  it("looks for a still thing where it stood: the picture shows it moved by the shift, so the shift is taken off again", () => {
    const shift = /\+ object\.(nodeUniform\d+) \) \* vec2<f32>\( 2\.0/.exec(still.fragment)?.[1];
    expect(shift).toBeTruthy(); expect(still.fragment).toContain(`- object.${shift} `);
  });
  it("takes nothing from a place that lay behind the last camera: it would land in the picture upside down", () => {
    expect(still.fragment).toMatch(/\.w > 0\.001/); expect(still.fragment).toContain("-9.0");
  });
  it("neither averages nor keeps a third picture where the tier has no steadying", () => {
    const plain = make(false, new View());
    expect(plain.steady).toBe(false); expect(plain.q.still).toBe(plain.q.copy); expect(plain.main.textures).toHaveLength(2);
    expect(post.main.textures.map((t) => t.name)).toEqual(["output", "soft", "way"]);
  });
  it("shifts the picture only when asked, and forgets the last shift", () => {
    const v = new View(), eye = new THREE.PerspectiveCamera(); eye.updateMatrixWorld();
    v.update(eye, 100, 50, true); v.update(eye, 100, 50, true); expect(v.shift.value.length()).toBeGreaterThan(0);
    v.update(eye, 100, 50, false); expect(v.shift.value.length()).toBe(0); expect(v.camera.projectionMatrix.elements).toEqual(eye.projectionMatrix.elements);
  });
});

it("borrows only the next history for mist, occlusion and mountains and restores its viewport, even after a failed draw or resize", () => {
  const writes: { target: THREE.RenderTarget; viewport: number[]; drawn?: string }[] = [];
  const fire = new THREE.Scene(), far = new THREE.QuadMesh(new THREE.NodeMaterial()); fire.name = "fire"; far.name = "mountains";
  const ridges = { quad: far, size: uniform(new THREE.Vector2()), shown: true, cover: () => uniform(0), blend: () => undefined };
  let interrupt = false, fireAt = -1;
  const renderer = {
    autoClear: true,
    hasFeature: () => true,
    getRenderTarget: () => out.target, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => undefined, clear: () => undefined,
    setRenderTarget(target: THREE.RenderTarget) { writes.push({ target, viewport: target.viewport.toArray() }); },
    render(scene: THREE.Object3D) {
      if (interrupt) throw new Error("draw interrupted");
      if (scene !== fire) writes.at(-1)!.drawn = scene.name;
      if (scene === fire) {
        expect(this.autoClear).toBe(false);
        fireAt = writes.length - 1;
      }
    },
  };
  const ctx = { quality: profileFor("high", false), caps: { backend: "webgpu", hdr: true }, nodes, renderer };
  const pipeline = new Post(ctx as never, new View(), sky, new Air(sky, nodes as never), {} as never, null, ridges as never);
  const out = { target: new THREE.RenderTarget(1920, 1080), clip: null };
  try {
    expect(pipeline.misty).toBe(true);
    let previous = pipeline.behind;
    pipeline.finish(out, 1 / 60);
    for (const [w, h, mw, mh] of [
      [1920, 1080, 640, 360], [1567, 919, 522, 306], [1280, 600, 512, 240],
      [600, 1280, 240, 512], [711, 383, 355, 191], [1, 1, 1, 1],
    ]) {
      pipeline.resize(w, h); ridges.size.value.set(Math.ceil(w * 0.68), Math.ceil(h * 0.68));
      const next = pipeline.behind;
      expect(next).not.toBe(previous);
      writes.length = 0; interrupt = true;
      expect(() => pipeline.beforeFluids(true)).toThrow("draw interrupted");
      expect(next.viewport.toArray()).toEqual([0, 0, w, h]);
      writes.length = 0; interrupt = false;
      pipeline.beforeFluids(true, fire);
      expect(renderer.autoClear).toBe(true);
      expect(writes[fireAt].target).toBe(pipeline.scene);
      expect(fireAt).toBe(writes.length - 2);
      expect(writes[0].target).toBe(next);
      expect(writes[0].viewport).toEqual([0, 0, mw, mh]);
      expect([writes[1].target.width, writes[1].target.height]).toEqual([mw, mh]);
      expect(writes.at(-1)!.target).toBe(next);
      expect(writes.at(-1)!.viewport).toEqual([0, 0, w, h]);
      // Each is read by the pass right after it: the next one to borrow the place wipes it.
      expect(writes.map((q) => q.drawn)).toEqual(["real-mist", "real-mist-soft", "real-ao", "real-ao-soft", "mountains", "real-lit", "real-copy"]);
      expect(writes.map((q) => q.target === next)).toEqual([true, false, true, false, true, false, true]);
      const half = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
      expect(writes[2].viewport).toEqual([0, 0, ...half]);
      expect([writes[3].target.width, writes[3].target.height]).toEqual(half);
      expect(writes[4].viewport).toEqual([0, 0, ...ridges.size.value.toArray()]);
      // On a lower tier, or before a survey is there, nothing is drawn for them.
      pipeline.setExtras(false); ridges.shown = false; writes.length = 0;
      pipeline.beforeFluids(false);
      expect(writes.map((q) => q.drawn)).toEqual(["real-lit"]);
      pipeline.setExtras(true); ridges.shown = true;
      pipeline.finish(out, 1 / 60);
      expect(writes.some((q) => q.target === previous)).toBe(false);
      expect(pipeline.behind).toBe(previous);
      previous = next;
    }
  } finally { pipeline.dispose(); out.target.dispose(); }
});

describe("a body on the move", () => {
  const actor = toGeometry({
    position: new Float32Array(9), normal: new Int16Array(12), bind: new Uint8Array(12),
    paint: new Uint8Array(12), finish: new Uint8Array(12), index: new Uint32Array([0, 1, 2]),
  }, new Float32Array(1));
  const n = actorNodes("real", "solid", new PosePalette(), nodes as never);
  it("tells where it was one frame ago, or it would be averaged with the ground behind it", () => {
    expect(n.was).toBeTruthy();
    const m = actorMaterial({ objectMaterial: (look) => objectMaterial(look, nodes as never) }, n) as THREE.MeshStandardNodeMaterial;
    const outputs = (m.mrtNode as unknown as { outputNodes: Record<string, unknown> }).outputNodes; expect(Object.keys(outputs)).toEqual(["output", "soft", "way"]);
    const probe = new THREE.MeshBasicNodeMaterial(); probe.positionNode = m.positionNode; probe.colorNode = outputs.way as never;
    expect(shaderText(probe, false, actor).reads(view.before)).toBe(true);
  }, 60000);
  it("sends no more to a pixel than before: a graphics card takes sixteen values from a corner, and light and air need four", () => {
    const m = actorMaterial({ objectMaterial: (look) => objectMaterial(look, nodes as never) }, n) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never;
    const all = shaderText(m, false, actor).vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!;
    expect(all.length).toBeLessThanOrEqual(12);
  }, 60000);
});

describe("light through an ear", () => {
  const tint = (n: ReturnType<typeof actorNodes>) => actorMaterial({ objectMaterial: (look) => objectMaterial(look, nodes as never) }, n).userData.through as readonly number[] | undefined;
  it("comes out red, and through cloth as it is: with the green of a leaf a cow has yellow ears", () => {
    const palette = new PosePalette(), coats = new CoatPictures();
    for (const layer of ["body", "fur"] as const) { const [r, g, b] = tint(beastNodes(layer, palette, nodes as never, coats))!; expect(r, layer).toBeGreaterThan(2 * g); expect(g, layer).toBeGreaterThan(b); }
    for (const layer of ["body", "air"] as const) { const all = tint(dangerNodes(layer, palette, nodes as never))!; expect(Math.min(...all), layer).toBeGreaterThan(0.8 * Math.max(...all)); }
    expect(tint(actorNodes("real", "solid", palette, nodes as never))).toBeUndefined();
  });
});

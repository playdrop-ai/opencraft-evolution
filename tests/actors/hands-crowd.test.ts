/** Actors on the WebGL 2 fallback: a model that arrives for one style must not freeze the same actors in another. */
import * as THREE from "three/webgpu";
import { attribute, positionLocal, vec3 } from "three/tsl";
import { beforeAll, describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { Crowd } from "../../src/actors/draw/crowd";
import type { LookMesh } from "../../src/actors/mesh/build";
import { mockRenderer } from "./hands-gl";

const model = (n: number): LookMesh => ({ solid: { position: new Float32Array(n * 3), normal: new Int16Array(n * 4), paint: new Uint8Array(n * 4), bind: new Uint8Array(n * 4), finish: new Uint8Array(n * 4), index: new Uint32Array([0, 1, 2]) }, veil: null });
const material = () => { const m = new THREE.MeshBasicNodeMaterial(); m.positionNode = positionLocal.add(vec3(attribute("aBase", "float") as unknown as number, 0, 0)) as never; return m; };
const camera = new THREE.PerspectiveCamera(); camera.position.z = 5;

describe("a crowd on the WebGL backend", () => {
  let gl: Awaited<ReturnType<typeof mockRenderer>>;
  beforeAll(async () => { gl = await mockRenderer(); });
  /** Two styles over one crowd, and the palette row the first draw of a style reads once a frame was made for `rows`. */
  const stage = (max: number, items = false) => {
    const crowd = new Crowd(max, false, 0, items), roots = { voxel: new THREE.Scene(), toon: new THREE.Scene() };
    for (const style of ["voxel", "toon"] as const) crowd.attach(style, roots[style], { solid: material(), veil: material() });
    const read = (style: "voxel" | "toon", ...rows: number[]) => {
      crowd.begin(); for (const r of rows) crowd.add(r); crowd.show(style);
      gl.draws.length = 0; gl.renderer.render(roots[style], camera);
      const slot = gl.draws[0]?.find((b) => b.data?.length === max);
      return { rows: Array.from(slot?.data ?? []).slice(0, rows.length), dead: slot?.dead };
    };
    return { crowd, roots, read };
  };

  it("draws a shared drop once and one tool per grip when two looks share a frame", () => {
    const crowd = new Crowd(3, true, 0, true);
    const roots = { voxel: new THREE.Scene(), toon: new THREE.Scene() };
    const styles = ["voxel", "toon"] as const;
    for (const style of styles) {
      crowd.attach(style, roots[style], { solid: material(), veil: material() });
      crowd.fill(style, model(30));
    }
    const read = (style: typeof styles[number]) => {
      crowd.show(style);
      const mesh = roots[style].children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>;
      const rows = mesh.geometry.getAttribute("aBase");
      return Array.from({ length: mesh.geometry.instanceCount }, (_, i) => rows.getX(i));
    };
    crowd.begin();
    crowd.add(11, "voxel");
    crowd.add(20); // A pick lying on the ground.
    expect(read("voxel")).toEqual([11, 20]);
    crowd.add(42, "toon");
    expect(read("toon")).toEqual([42, 20]);
    expect(read("voxel")).toEqual([11, 20]);
    crowd.fill("toon", model(33));
    expect(read("toon")).toEqual([42, 20]);
    crowd.begin();
    crowd.add(55, "toon"); crowd.add(56, "toon"); crowd.add(41); crowd.add(40);
    expect(read("toon")).toEqual([55, 56, 41]);
    expect(read("voxel")).toEqual([41, 40]);
    crowd.begin();
    expect(read("voxel")).toEqual([]);
    expect(read("toon")).toEqual([]);
  });
  it("uploads only changed grip rows when two styles share the drops", () => {
    const { crowd, roots } = stage(5, true);
    const styles = ["voxel", "toon"] as const;
    for (const id of styles) crowd.fill(id, model(30));
    const render = (grip: number) => {
      crowd.begin();
      crowd.add(11, "voxel"); crowd.add(22); crowd.add(grip, "toon");
      return styles.map((id) => {
        crowd.show(id);
        gl.draws.length = 0;
        gl.renderer.render(roots[id], camera);
        const slot = gl.draws[0].find((b) => b.data?.length === 5)!;
        expect(slot.dead).toBe(false);
        return Array.from(slot.data!).slice(0, 2);
      });
    };
    expect(render(33)).toEqual([[11, 22], [33, 22]]);
    const before = gl.uploads();
    render(33);
    expect(gl.uploads()).toBe(before);
    expect(render(44)).toEqual([[11, 22], [44, 22]]);
    expect(gl.uploads() - before).toBe(1);
    crowd.fill("toon", model(33));
    expect(render(44)).toEqual([[11, 22], [44, 22]]);
  });
  it("keeps moving in the style on screen while the model of another style takes the place of its stand-in", async () => {
    const { crowd, roots, read } = stage(5);
    crowd.fill("voxel", model(30));
    expect(read("voxel", 11)).toEqual({ rows: [11], dead: false });
    // What warm-up does with the first actor of the next style, then its model arrives.
    const stand = roots.toon.children[0] as THREE.Mesh; stand.visible = true;
    await gl.renderer.compileAsync(stand, camera, roots.toon); stand.visible = false;
    crowd.fill("toon", model(30));
    for (const row of [33, 44, 55]) expect(read("voxel", row)).toEqual({ rows: [row], dead: false });
    expect(read("toon", 66)).toEqual({ rows: [66], dead: false });
  });
  it("can give back the buffers of a sleeping style repeatedly while another keeps moving", () => {
    const { crowd, roots, read } = stage(7);
    crowd.fill("voxel", model(30)); crowd.fill("toon", model(30));
    const mesh = roots.voxel.children[0] as THREE.Mesh;
    for (const row of [11, 22, 33]) {
      expect(read("voxel", row)).toEqual({ rows: [row], dead: false });
      const drawn = mesh.geometry;
      let freed = 0;
      drawn.addEventListener("dispose", () => { freed++; });
      crowd.trim("voxel");
      const waiting = mesh.geometry;
      crowd.trim("voxel");
      expect(freed).toBe(1);
      expect(waiting).not.toBe(drawn);
      expect(mesh.geometry).toBe(waiting);
      expect(waiting.getAttribute("position").array).toBe(drawn.getAttribute("position").array);
      expect(read("toon", row + 3)).toEqual({ rows: [row + 3], dead: false });
      expect(read("voxel", row + 3)).toEqual({ rows: [row + 3], dead: false });
    }
  });
  it("keeps the thing in hand moving after another thing was taken in hand", () => {
    const { crowd, read } = stage(7);
    crowd.fill("voxel", model(30)); crowd.fill("toon", model(30)); read("toon", 100); read("voxel", 100);
    crowd.fill("voxel", model(33)); expect(read("voxel", 200).rows).toEqual([200]);
    crowd.fill("toon", model(33));
    for (const row of [300, 400]) for (const style of ["voxel", "toon"] as const) expect(read(style, row, row + 1)).toEqual({ rows: [row, row + 1], dead: false });
  });
  it("sends the list to the card only when it changed, and never too rarely", () => {
    const { crowd, read } = stage(9), styles: StyleId[] = ["voxel", "toon"];
    for (const s of styles) crowd.fill(s, model(30));
    read("voxel", 1, 2); read("toon", 1, 2);
    const before = gl.uploads();
    for (let i = 0; i < 5; i++) { read("voxel", 1, 2); read("toon", 1, 2); }
    const idle = gl.uploads() - before;
    for (let i = 0; i < 5; i++) { expect(read("voxel", 1, 10 + i).rows).toEqual([1, 10 + i]); expect(read("toon", 1, 10 + i).rows).toEqual([1, 10 + i]); }
    expect(gl.uploads() - before - idle).toBeGreaterThanOrEqual(10);
    // three sends its own uniforms and the camera along; the list itself must not add to that while nobody moves.
    expect(idle).toBe(0);
  });
});

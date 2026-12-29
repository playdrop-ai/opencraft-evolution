/** When the map of the hands is drawn, when it is not, what it costs, and that nobody else pays for it. */
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameView, StyleId } from "../../src/contract";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { vec2 } from "../../src/render/styles/real/tsl";
import { serve } from "../actors/people-kit";
import { HandRig, cornersFor, handShadow } from "./hand-rig";
import { shaderText } from "./shader-text";
import { Stages, type Numbers } from "./stage-run";

const SUN = new THREE.Vector3(0.4, 0.8, 0.35).normalize(), frame = { camera: { x: 0, y: 0, z: 0 } } as FrameView;
function held(light = { x: 1 }) {
  const kit = handShadow(profileFor("high", false), light), root = new THREE.Group(), box = (): THREE.InstancedBufferGeometry => { const g = new THREE.InstancedBufferGeometry().copy(new THREE.BoxGeometry(0.02, 0.02, 0.02) as never); g.instanceCount = 1; return g; }, mesh = new THREE.Mesh<THREE.BufferGeometry>(box(), new THREE.NodeMaterial()); root.add(mesh);
  let ready = true; kit.hands.cast(mesh, (each) => { if (ready) each([-0.01, -0.01, -0.41, 0.01, 0.01, -0.39], 0); return ready; });
  return { ...kit, root, mesh, box, next: (strength = 1) => kit.hands.update(SUN, strength, frame), cut: (done: boolean) => { ready = done; } };
}
const wide = (k: ReturnType<typeof held>): number => k.hands.target.width;
/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) {
    const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0;
    text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`;
  }
  return text;
}

describe("the map of the hands", () => {
  it("takes one draw for each thing, a frame after the picture first showed it", () => {
    const k = held(); expect(k.next()).toBe(0); expect(k.hands.on.value).toBe(0); expect(k.calls).toEqual(["target", "clear"]);
    expect(k.next()).toBe(1); expect(k.hands.on.value).toBe(1); expect(k.drawn.at(-1)!.map((m) => m.geometry)).toEqual([k.mesh.geometry]);
    // Another item in the hand is another shape on the same mesh.
    k.mesh.geometry = k.box(); expect(k.next()).toBe(0); expect(k.next()).toBe(1); expect(k.drawn.at(-1)![0].geometry).toBe(k.mesh.geometry);
  });
  it("lets go of a body that is taken away, at once and of no other", () => {
    const k = held(), other = new THREE.Mesh(k.box(), new THREE.NodeMaterial()), gone: string[] = []; k.root.add(other); k.hands.cast(other, (each) => { each([-0.01, -0.01, -0.41, 0.01, 0.01, -0.39], 0); return true; }); k.next(); expect(k.next()).toBe(2);
    // three keeps the shape of all that a material has drawn until that material goes.
    k.drawn.at(-1)!.forEach((m, i) => { expect((m.material as THREE.NodeMaterial).vertexNode).toBeTruthy(); (m.material as THREE.Material).addEventListener("dispose", () => { gone.push(["first", "other"][i]); }); });
    k.mesh.removeFromParent(); expect(gone).toEqual(["first"]); expect(k.next()).toBe(1); expect(k.drawn.at(-1)!.map((m) => m.geometry)).toEqual([other.geometry]); k.hands.dispose(); expect(gone).toEqual(["first", "other"]);
  });
  it("costs nothing without sun, sky, or hands", () => {
    const light = { x: 1 }, k = held(light); k.next(); k.next(); const calls = k.calls.length, idle = (): void => { expect(k.next(0.5)).toBe(0); expect(k.hands.on.value).toBe(0); expect(k.calls.length).toBe(calls); };
    expect(k.next(0)).toBe(0); expect(k.hands.on.value).toBe(0); expect(k.calls.length).toBe(calls);
    light.x = 0; idle(); light.x = 1; k.root.visible = false; idle(); k.root.visible = true; k.cut(false); idle(); k.cut(true);
    (k.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 0; idle(); (k.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1; k.next(); expect(k.next()).toBe(1);
    k.mesh.removeFromParent(); expect(k.next()).toBe(0); k.root.add(k.mesh); k.next(); expect(k.next()).toBe(0);
  });
  it("sleeps in one point, and wakes as large as the settings say by then", () => {
    const k = held(); k.next(); k.next(); expect(wide(k)).toBe(768);
    k.hands.sleep(); expect(wide(k)).toBe(1); expect(k.hands.on.value).toBe(0); k.hands.retune(profileFor("medium", false)); expect(wide(k)).toBe(1);
    expect(k.next()).toBe(1); expect(wide(k)).toBe(512);
    // Nothing of an old size is read: the first frame after a change draws or clears.
    k.hands.retune(profileFor("low", false)); const calls = k.calls.length; expect(k.next()).toBe(0); expect(wide(k)).toBe(1); expect(k.calls.slice(calls)).toEqual(["target", "clear"]);
    k.hands.retune(profileFor("high", false)); expect(k.next()).toBe(1); expect(wide(k)).toBe(768);
    // Depth16 and R8, with no mipmaps or additional histories.
    expect(k.hands.bytes).toBe(768 * 768 * 3);
  });
  it("builds its pipelines from the very things it will draw, and lets go of all of it", async () => {
    const k = held(), gone = vi.fn(); await k.hands.warm(); k.next(); k.next(); expect(k.compiled).toEqual(k.drawn.at(-1));
    // The left hand wears what the right hand wears. It is not built ahead, so three has to find what was built for the right one.
    const left = new THREE.Mesh(k.box(), k.mesh.material); k.root.add(left); k.hands.cast(left, () => true); await k.hands.warm(); expect(k.compiled.length).toBe(2);
    const [a, b] = k.hands.scene.children.map((o) => ((o as THREE.Mesh).material as THREE.NodeMaterial)); expect(b).not.toBe(a); expect(b.customProgramCacheKey()).toBe(a.customProgramCacheKey());
    k.hands.target.addEventListener("dispose", gone); k.hands.dispose(); expect(gone).toHaveBeenCalled(); expect(k.hands.on.value).toBe(0); expect(k.next()).toBe(0);
  });
});

describe("in the game", () => {
  const sun = [0.4, 0.8, 0.35] as const; let rig: HandRig;
  // Pictures of one point, which the runner of the shaders can read: half bright, flat, dull.
  beforeAll(async () => { serve(); vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, data: new Uint8Array([128, 128, 160, 255]), close() {} })); rig = await new HandRig().open(); }, 60_000);
  afterAll(() => { rig.close(); vi.unstubAllGlobals(); });

  it("the map holds one's own arms and the two things in one's hands, and nobody else", async () => {
    const names = rig.kit.hands.scene.children.map((o) => o.name); expect(names.filter((n) => n === "actors-real").length).toBe(2); expect(names.length).toBeGreaterThan(2); for (const n of names) expect(n).toMatch(/^actors-real$|-(arm|mailArm)$/);
    await rig.show("iron_sword", sun, { offhand: "shield" }); expect(rig.kit.drawn.at(-1)!.map((m) => m.name).sort()).toEqual(["actors-real", "actors-real", "people-real-player-arm"]);
    await rig.show(null, sun); expect(rig.kit.drawn.at(-1)!.length).toBe(1);
    expect(rig.frame(null, sun, {}, {}, { firstPerson: false })).toBe(0); expect(rig.kit.hands.on.value).toBe(0);
  }, 60_000);

  it("the shadow reaches the light of one's own arm and tool, and of no one else's", async () => {
    await rig.show("iron_sword", sun); const { hands, camera } = rig.kit, asked = vi.spyOn(hands, "share").mockReturnValue(vec2(0.25, 0.6)), on = hands.on;
    for (const [name, state, at] of [["people-real-player-arm", "vPersonState", 1], ["actors-real", "vActorFinish", 3]] as const) {
      const mesh = rig.root.children.find((o) => o.name === name && o.visible && ((o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount > 0) as THREE.Mesh, m = mesh.material as THREE.MeshStandardNodeMaterial, g = mesh.geometry; m.lights = false; m.mrtNode = null as never;
      const st = new Stages(m, g, camera, ["realRelief", "realStopped"]); for (const s of [st.vertex, st.pixel]) (s as { text: string }).text = rising(s.text); expect(asked).toHaveBeenCalled(); asked.mockClear();
      // Some hundred corners all over it, each as a pixel.
      const v = st.vertex.run(cornersFor(st, g), g.getAttribute("position").count), n = 300, { start, count } = g.drawRange, index = g.getIndex()!.array, step = Math.floor(Math.min(index.length - start, count) / n);
      const given: Record<string, Numbers> = Object.fromEntries(st.pixel.inputs.map((s) => { const a = new (s.whole ? Uint32Array : Float32Array)(n * s.size); for (let i = 0; i < n; i++) for (let k = 0; k < s.size; k++) a[i * s.size + k] = v[s.name]?.[index[start + i * step] * s.size + k] ?? (s.whole ? 1 : 0); return [s.name, a]; }));
      const lit = (use: number): { relief: number; stopped: number }[] => { on.value = use; const o = st.pixel.run(given, n); return Array.from({ length: n }, (_, i) => ({ relief: o.realRelief[i], stopped: o.realStopped[i] })).filter((_, i) => o.kept[i]); }, arm = name !== "actors-real";
      const alone = lit(0), mapped = lit(1); expect(alone.length, name).toBe(n); expect(mapped.length, name).toBe(n);
      alone.forEach((a, i) => {
        expect(a.stopped, name).toBe(0); expect(mapped[i].stopped, name).toBeCloseTo(0.6, 5);
        // On the arm the guess at creases and the bar of the haft make way for the map: at least seven tenths of the light are left to it, and it takes its part of that.
        if (arm) { expect(mapped[i].relief).toBeGreaterThan(0.25 * 0.699); expect(mapped[i].relief).toBeLessThan(0.2501); } else expect(mapped[i].relief).toBeCloseTo(a.relief * 0.25, 5);
      });
      if (arm) expect(alone.filter((a) => a.relief < 0.5).length).toBeGreaterThan(20);
      // The same corners on somebody else.
      for (let i = 0; i < n; i++) { given[state][i * 4 + at] = 1; if (arm) given.vPersonUv[i * 4 + 3] = 0; }
      const theirs = lit(1); expect(theirs.length, name).toBeGreaterThan(100); expect(theirs, name).toEqual(lit(0)); for (const t of theirs) expect(t.stopped, name).toBe(0);
    }
    on.value = 0; asked.mockRestore();
  }, 60_000);
});

it("leaves every other look, and cards that cannot spare the map, the shaders they had", () => {
  const nodes = new FrameUniforms().nodes, { hands } = handShadow(), corner = new THREE.BufferGeometry();
  for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
  const text = (look: StyleId, given: typeof hands | null): ReturnType<typeof shaderText> => { const m = actorMaterial({ objectMaterial: (o) => objectMaterial(o, nodes as never), hands: given }, skinNodes(look, new PosePalette(), nodes, blankPictures(look), given)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; return shaderText(m, false, corner); };
  for (const look of ["pixel", "voxel", "toon"] as const) expect(text(look, hands).fragment === text(look, null).fragment, look).toBe(true);
  expect(text("real", hands).reads(hands.on)).toBe(true); expect(text("real", null).fragment).not.toContain("realStopped");
});

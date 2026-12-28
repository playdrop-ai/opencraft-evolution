/** People on the stage: a change of look never leaves anybody without a body, old bodies are let go, and the dead fall before they vanish. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorView, StyleId } from "../../src/contract";
import { itemModel } from "../../src/actors/items";
import { placeIn } from "../../src/actors/people/hold";
import { Forge } from "../../src/actors/mesh/forge";
import { LEVEL } from "../../src/actors/people/cast";
import { serve, someone } from "./people-kit";
import { stage, view } from "./stage-kit";

vi.setConfig({ testTimeout: 60_000 });
let files = serve();
beforeEach(() => {
  files = serve();
  vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {}));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const me = someone("idle", { id: 1 }), friend = someone("walk", { id: 2, z: -4, vz: 1.5, avatar: { body: "second" }, worn: ["iron_helmet", "iron_chestplate", null, "gold_boots"] } as Partial<ActorView>), zombie = someone("walk", { id: 7, kind: "zombie", z: -6, x: 1, vz: 1 });

describe("people on the stage", () => {
  it("shows one's own arms, a friend in armor and a zombie, in few draws, and asks only for the files of the look", async () => {
    const s = stage(); s.add("pixel"); await s.layer.people.ready("pixel");
    s.layer.update("pixel", view(1, [me, friend, zombie]));
    expect(s.seen("pixel").map((m) => `${m.part}:${m.copies}`).sort()).toEqual(["player-arm:1", "second-mail:1", "second-near:1", "second-shade:1", "zombie-near:1", "zombie-shade:1"].sort());
    expect(files.asked.filter((f) => f.endsWith(".glb")).sort()).toEqual(["player1.glb", "second1.glb", "skeleton1.glb", "zombie1.glb"]);
  });
  it.each([false, true])("skips the hidden hand in Real, then restores both for the shield (mobile %s)", async (mobile) => {
    const s = stage(mobile);
    try {
      s.add("real"); await s.layer.people.ready("real");
      const draw = (time: number, offhand: string | null) => {
        s.layer.update("real", view(time, [{ ...me, offhand }], { held: "iron_pickaxe" }));
        return (s.roots.get("real")!.getObjectByName("people-real-player-arm") as THREE.Mesh).geometry;
      };
      const arm = draw(1, null), right = arm.drawRange.count, indices = arm.getIndex()!;
      expect(right).toBeGreaterThan(indices.count * 0.4);
      expect(right).toBeLessThan(indices.count * 0.6);
      const position = arm.getAttribute("position");
      for (let i = 0; i < indices.count; i++) {
        if ((position.getX(indices.getX(i)) < 0) !== (i < right)) throw Error("arm crosses the hand range");
      }
      expect(draw(1.1, "shield").drawRange).toEqual({ start: 0, count: indices.count });
      expect(draw(1.2, null).drawRange).toEqual({ start: 0, count: right });
    } finally { s.layer.dispose(); }
  });
  it("wears the body of the look before until its own has come, then takes its own", async () => {
    const s = stage(); s.add("pixel"); await s.layer.people.ready("pixel"); s.layer.update("pixel", view(1, [me, friend]));
    const classic = s.seen("pixel").find((m) => m.part === "second-near")!.corners;
    files.late = [4]; s.add("toon"); s.layer.update("toon", view(1.02, [me, friend]));
    expect(s.seen("toon").find((m) => m.part === "second-near")!.corners).toBe(classic);
    // The classic look goes, and still nobody is naked: its bodies stay for as long as the new look needs them.
    s.layer.detach("pixel"); s.layer.update("toon", view(1.04, [me, friend])); expect(s.seen("toon").find((m) => m.part === "second-near")!.corners).toBe(classic);
  });
  it("puts what somebody holds into the fist of the look on screen, not of one that stands ready beside it", async () => {
    const s = stage(); for (const id of ["pixel", "voxel", "toon"] as const) { s.add(id); await s.layer.people.ready(id); }
    const add = vi.spyOn(s.layer.people, "add"), level = () => add.mock.results.at(-1)!.value.mover.model.level;
    s.layer.update("pixel", view(1, [me, friend])); expect(level()).toBe(LEVEL.pixel);
    s.layer.update("toon", view(1.02, [me, friend])); expect(level()).toBe(LEVEL.toon);
    s.layer.update("voxel", view(1.04, [me, friend])); expect(level()).toBe(LEVEL.voxel);
  });
  it("keeps the pick in each avatar's right hand through a four-way comparison and a reversal", async () => {
    const s = stage(), { layer } = s, { people } = layer;
    const styles = ["pixel", "voxel", "toon", "real"] as const;
    for (const id of styles) { s.add(id); await people.ready(id); }
    const key = "diamond_pickaxe", model = itemModel(key);
    const miner = someone("walk", { id: 2, z: -4, vz: 1.5, held: key });
    // Observe the real skeletons, including those that draw after the world has stepped.
    const grips: ReturnType<typeof placeIn>[] = [];
    const add = people.add.bind(people), also = people.also.bind(people);
    vi.spyOn(people, "add").mockImplementation((...args) => {
      const hands = add(...args);
      if (hands) grips.push(placeIn(hands.R, model, "R"));
      return hands;
    });
    vi.spyOn(people, "also").mockImplementation((id, carry) => also(id, (actor, hands) => {
      grips.push(placeIn(hands.R, model, "R"));
      carry?.(actor, hands);
    }));
    const pose = vi.spyOn(layer.palette, "pose"), histories = new Map<StyleId, object>();
    for (const tick of [0, 1]) {
      const frame = view(1 + tick / 60, [{ ...miner, y: tick * 0.15 }], { firstPerson: false });
      for (const id of tick ? [...styles].reverse() : styles) {
        pose.mockClear();
        layer.update(id, frame);
        expect(pose, id).toHaveBeenCalledOnce();
        const [, , place, spin, last, zoom] = pose.mock.calls[0];
        const grip = grips.at(-1)!;
        expect([place, spin, zoom], id).toEqual([grip.place, grip.spin, grip.zoom]);
        if (!tick) histories.set(id, last);
        else expect(last).toBe(histories.get(id));
        expect(layer.stats.items).toBe(1);
      }
    }
    expect(grips).toHaveLength(8);
    expect(grips[0].place).not.toEqual(grips[3].place);
    expect(new Set(histories.values()).size).toBe(4);
    layer.dispose();
  });
  it("lets the bodies of an old look go once the new one is dressed", async () => {
    const s = stage(true); s.add("voxel"); await s.layer.people.ready("voxel"); s.layer.update("voxel", view(1, [me, friend, zombie]));
    const old = s.layer.people.wardrobe.best("second", LEVEL.voxel)!, gone = vi.spyOn(old, "dispose");
    s.add("real"); expect(gone).not.toHaveBeenCalled(); await s.layer.people.ready("real"); s.layer.detach("voxel"); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0));
    s.layer.update("real", view(1.02, [me, friend, zombie]));
    expect(gone).toHaveBeenCalled(); expect(s.layer.people.wardrobe.best("second", LEVEL.real)!.level).toBe(5); expect(files.asked).toContain("second5.phone.glb"); expect(files.asked).not.toContain("second5.glb");
  });
  it("has room for a crowd with every look at hand, and in a wipe shows the same people in both", async () => {
    const s = stage(); for (const id of ["pixel", "voxel", "toon", "real"] as const) { s.add(id); await s.layer.people.ready(id); }
    const many = (n: number) => Array.from({ length: n }, (_, i) => someone("walk", { id: 100 + i, kind: (["zombie", "skeleton", "maker"] as const)[i % 3], z: -3 - i, vz: 1 })), count = (id: StyleId, part: RegExp) => s.seen(id).filter((m) => part.test(m.part)).reduce((n, m) => n + m.copies, 0);
    for (let k = 0; k < 3; k++) s.layer.update("real", view(1 + k / 60, [...many(24), me]));
    // A wipe: the new look first, then the old one in the same frame, each with its own bodies and with one's own arm.
    const frame = view(1.05, [...many(24), me]), take = vi.spyOn(s.layer.palette, "take"); s.layer.update("toon", frame); s.layer.update("real", frame);
    for (const id of ["toon", "real"] as const) expect([id, count(id, /-arm$/), count(id, /-(near|far)$/)]).toEqual([id, 1, 24]);
    const corners = (id: StyleId) => s.seen(id).find((m) => m.part === "zombie-near")!.corners; expect(corners("toon")).not.toBe(corners("real"));
    s.layer.update("real", view(1.1, [...many(40), me])); expect([count("real", /-arm$/), count("real", /-(near|far)$/)]).toEqual([1, 40]);
    expect(take.mock.results.filter((r) => r.value === -1)).toEqual([]);
    // Too many even for one look: the farthest are missing, never oneself.
    s.layer.update("real", view(1.2, [...many(90), me])); expect(count("real", /-arm$/)).toBe(1);
  });
  it("lets a beaten zombie fall and lie for a moment, and forgets it then", async () => {
    const s = stage(); s.add("pixel"); await s.layer.people.ready("pixel"); const dead = () => s.seen("pixel").some((m) => m.part.startsWith("zombie"));
    s.layer.update("pixel", view(1, [me, zombie])); expect(dead()).toBe(true);
    for (const [t, there] of [[1.02, true], [1.5, true], [2.2, true], [2.8, false]] as const) { s.layer.update("pixel", view(t, [me])); expect(dead(), `at ${t}`).toBe(there); }
  });
  it("lights a fire on those who burn, at most twelve, and none on the others", async () => {
    const s = stage(); s.add("voxel"); await s.layer.people.ready("voxel");
    const mesh = s.roots.get("voxel")!.getObjectByName("fire-voxel") as THREE.Mesh<THREE.InstancedBufferGeometry>;
    const fire = () => mesh.visible ? mesh.geometry.instanceCount : 0;
    const normal = mesh.geometry.getAttribute("normal");
    expect(normal.count).toBe(mesh.geometry.getAttribute("position").count);
    for (let i = 0; i < normal.count; i++) expect(normal.getZ(i)).toBe(1);
    s.layer.update("voxel", view(1, [me, zombie])); expect(fire()).toBe(0);
    s.layer.update("voxel", view(1.02, [me, { ...zombie, burning: true } as ActorView])); expect(fire()).toBe(1);
    s.layer.update("voxel", view(1.04, [me, ...Array.from({ length: 15 }, (_, i) => ({ ...zombie, id: 20 + i, x: i - 7, burning: true }) as ActorView)])); expect(fire()).toBe(12);
  });
});

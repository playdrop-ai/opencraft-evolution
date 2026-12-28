/** Files that do not come at the first try: a simple form of the Pixel look stands in, and they are asked for again. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorView, StyleId } from "../../src/contract";
import { Forge } from "../../src/actors/mesh/forge";
import { longWaits, serve, someone } from "./people-kit";
import { stage, view } from "./stage-kit";

vi.setConfig({ testTimeout: 120_000 });
let files = serve();
beforeEach(() => { files = serve(); vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {})); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
/** Waits for files and for what is made of them. */
const soon = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 50_000, interval: 5 });
const me = someone("idle", { id: 1 }), friend = someone("walk", { id: 2, z: -4, vz: 1.5, avatar: { body: "second" } } as Partial<ActorView>);

describe("a file that did not come", () => {
  // First of all, for the other test leaves requests behind that nobody answers.
  it("shows animals whose file did not come as the simple boxes of the Pixel look, and asks again", async () => {
    const pass = longWaits();
    files.herd = true; const s = stage(), sheep = { ...someone("idle", { id: 9, z: -4 }), kind: "sheep" } as ActorView, corners = (id: StyleId) => s.herd(id);
    s.add("pixel"); await soon(() => { s.layer.update("pixel", view(1, [me, sheep])); expect(corners("pixel")).toBeGreaterThan(0); }); const boxes = corners("pixel");
    for (const look of ["voxel", "toon", "real"] as const) {
      const file = `herd-${look}.bin`, asked = () => files.asked.filter((a) => a === file).length; files.broken = [file];
      s.add(look); s.layer.update(look, view(2, [me, sheep])); await soon(() => { s.layer.update(look, view(2, [me, sheep])); expect([look, corners(look)]).toEqual([look, boxes]); }); await new Promise((r) => setTimeout(r, 50)); expect(asked()).toBe(1);
      files.broken = [file]; pass(2); await soon(() => expect(asked()).toBe(2)); await new Promise((r) => setTimeout(r, 50));
      pass(5); await soon(() => { s.layer.update(look, view(3, [me, sheep])); expect([0, boxes]).not.toContain(corners(look)); }); expect(asked()).toBe(3);
    }
    s.layer.dispose();
  });
  it("asks again for a body or for the movements when they did not come, after two, five and fifteen seconds and when the look is chosen", async () => {
    const pass = longWaits();
    const s = stage(), asked = (f: string) => files.asked.filter((a) => a === f).length, corners = (id: StyleId) => s.seen(id).find((m) => m.part === "second-near")?.corners;
    s.add("pixel"); await s.layer.people.ready("pixel"); s.layer.update("pixel", view(1, [me, friend])); const simple = corners("pixel")!;
    s.add("voxel"); await s.layer.people.ready("voxel");
    files.broken = Array(5).fill("second4.glb"); s.add("toon"); s.layer.update("toon", view(1.02, [me, friend])); await s.layer.people.ready("toon"); s.layer.update("toon", view(1.02, [me, friend]));
    // The simple form of the Pixel look stands in, not the cubes of Voxel, which are there as well.
    expect([asked("second4.glb"), corners("toon")]).toEqual([1, simple]);
    let n = 1; for (const wait of [2, 5, 15]) { pass(wait - 0.02); expect([wait, asked("second4.glb")]).toEqual([wait, n]); pass(0.02); n++; await soon(() => expect([wait, asked("second4.glb")]).toEqual([wait, n])); await new Promise((r) => setTimeout(r, 20)); }
    pass(600); expect(asked("second4.glb")).toBe(4);
    // Another look, and back: it is asked for at once, fails a last time and comes two seconds later.
    s.layer.update("voxel", view(1.04, [me, friend])); s.layer.update("toon", view(1.06, [me, friend])); await soon(() => expect(asked("second4.glb")).toBe(5));
    await new Promise((r) => setTimeout(r, 20)); pass(2); await soon(() => { s.layer.update("toon", view(1.08, [me, friend])); expect(corners("toon")).toBeGreaterThan(simple * 3); }); expect(asked("second4.glb")).toBe(6);
    s.layer.dispose();
    // Without the movements nobody can be drawn at all, so they matter most.
    const t = stage(); vi.resetModules(); const { theKit } = await import("../../src/actors/people/kit"); files.broken = ["motions.bin"]; await expect(theKit()).rejects.toThrow("503"); await expect(theKit()).resolves.toBeTruthy(); t.layer.dispose();
  });
});

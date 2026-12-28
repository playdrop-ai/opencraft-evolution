/** The look that is on: who picked it, one that failed, and the pictures asked for ahead of time. */
import { expect, it, vi } from "vitest";
import { Looks } from "../src/app/looks";
import type { StyleId } from "../src/contract";

function made(state: Record<string, boolean> = {}) {
  const chosen: StyleId[] = [], ui = { setLook: vi.fn(), setLookStatus: vi.fn(), useIcons: vi.fn() }, looks = new Looks("voxel", (id) => chosen.push(id));
  const core = { styles: { active: "voxel" }, asked: [] as StyleId[], warmOthers: vi.fn(async () => undefined), switchStyle(id: StyleId) { this.asked.push(id); if (!state[id]) return false; this.styles.active = id; return true; } };
  const warm = vi.spyOn(looks.studio, "warm").mockReturnValue(undefined as never);
  looks.bindUi(ui as never); looks.bindCore(core as never);
  return { looks, ui, core, chosen, warm, state };
}

it("a restored look before opening the device cancels an earlier menu request", () => {
  const { core, ui } = made();
  const looks = new Looks("pixel", vi.fn());
  looks.bindUi(ui as never);
  looks.pick("real");
  looks.restore("voxel");
  expect(looks.initialStyle()).toBe("voxel");
  looks.bindCore(core as never);
  expect(core.asked).toEqual([]);
  expect(ui.setLook).toHaveBeenLastCalledWith("voxel");
});

it("keeps a cloud choice that arrives while the first style is being built", () => {
  const { core } = made({ toon: true });
  const looks = new Looks("voxel", vi.fn());
  expect(looks.initialStyle()).toBe("voxel");
  looks.restore("toon");
  looks.shown("voxel");
  looks.bindCore(core as never);
  expect(core.asked).toEqual(["toon"]);
  expect(looks.now).toBe("toon");
});

it("a later press overrides a late save, and a fallback is never recorded as a choice", () => {
  const { core } = made({ voxel: true });
  const chosen = vi.fn(), looks = new Looks("real", chosen);
  looks.initialStyle();
  looks.restore("toon");
  looks.pick("voxel");
  looks.shown("pixel");
  expect(chosen).not.toHaveBeenCalled();
  looks.bindCore(core as never);
  expect(core.asked).toEqual(["voxel"]);
  expect(chosen).toHaveBeenCalledWith("voxel");
});

it("keeps the visible style if chosen instead of a pending cloud preference", () => {
  const { core, looks, chosen } = made();
  looks.restore("toon"); // still warming up
  looks.pick("voxel");
  expect(core.asked).toEqual(["toon", "voxel"]);
  expect(chosen).toEqual(["voxel"]);
  looks.onSwitched("toon", 200);
  expect(looks.now).toBe("voxel");
});

it("remembers a choice of the initial look that overtakes a restored one during boot", () => {
  const { core } = made();
  const chosen = vi.fn(), looks = new Looks("voxel", chosen);
  looks.initialStyle();
  looks.restore("toon");
  looks.pick("voxel");
  looks.shown("voxel");
  looks.bindCore(core as never);
  expect(core.asked).toEqual(["voxel"]);
  expect(chosen).toHaveBeenCalledWith("voxel");
});

it("gives the interface pictures that never make the page wait", () => {
  const { looks, ui } = made(); expect(ui.useIcons).toHaveBeenCalledWith(looks.showIcon);
  const show = vi.spyOn(looks.studio, "show").mockImplementation(() => undefined), img = {} as HTMLImageElement;
  looks.showIcon(img, "stone"); expect(show.mock.calls[0].slice(0, 3)).toEqual([img, "stone", "voxel"]);
  // The look of the moment, not the one from the start.
  looks.shown("pixel"); looks.showIcon(img, "stone", true); expect(show.mock.calls[1][2]).toBe("pixel"); expect(show.mock.calls[1][3]).toBeGreaterThan(show.mock.calls[0][3] as number); expect(looks.studio).not.toHaveProperty("now");
});

it("remembers a look only when the player picked it", () => {
  const { looks, ui, chosen, state } = made({ toon: true });
  expect(looks.shown("real")).toBe(true); expect(looks.now).toBe("real"); expect(ui.setLook).toHaveBeenLastCalledWith("real"); expect(chosen).toEqual([]);
  expect(looks.shown("real")).toBe(false); expect(ui.setLook).toHaveBeenCalledTimes(1);
  looks.pick("toon"); expect(looks.now).toBe("toon"); expect(chosen).toEqual(["toon"]); void state;
});

it("remembers a look that was picked while the picture was gone, once it is on", () => {
  const { looks, core, chosen } = made(); looks.lost(); looks.pick("pixel"); looks.pick("toon");
  expect(core.asked).toEqual(["pixel", "toon"]); expect(chosen).toEqual([]); expect(looks.now).toBe("voxel");
  expect(looks.shown("toon")).toBe(true); expect(chosen).toEqual(["toon"]);
  // Another look that had to stand in is not a choice, and neither is one from an earlier loss.
  looks.lost(); expect(looks.shown("real")).toBe(true); looks.lost(); looks.pick("pixel"); looks.shown("voxel"); expect(chosen).toEqual(["toon"]);
  looks.lost(); looks.shown("pixel"); expect(chosen).toEqual(["toon"]);
});

it("remembers the requested look across a graphics loss while it was warming up", () => {
  const { looks, chosen } = made();
  looks.pick("real"); looks.lost(); looks.lost();
  looks.shown("real"); looks.lost(); looks.shown("real");
  expect(chosen).toEqual(["real"]);
  looks.pick("pixel"); looks.pick("real"); looks.lost(); looks.shown("pixel");
  expect(chosen).toEqual(["real"]);
});

it("asks the renderer again for a look that did not load", () => {
  const { looks, core, chosen, state } = made(); looks.pick("pixel"); looks.onStatus({ id: "pixel", state: "failed", progress: 0 } as never); expect(looks.now).toBe("voxel");
  state.pixel = true; looks.pick("pixel"); expect(core.asked).toEqual(["pixel", "pixel"]); expect(chosen).toEqual(["pixel"]);
});

it("passes a cancellation to the renderer even if the chosen look is already on screen", () => {
  const { looks, core, chosen } = made();
  looks.pick("real"); looks.pick("voxel");
  expect(core.asked).toEqual(["real", "voxel"]);
  expect(chosen).toEqual([]);
  looks.onSwitched("real", 200);   // late completion cannot change either the saved preference or the UI
  expect(looks.now).toBe("voxel");
  expect(chosen).toEqual([]);
});

it("primes late layers once and leaves unselected styles unloaded", () => {
  const { looks, core } = made();
  looks.prime(); looks.prime();
  expect(core.warmOthers.mock.calls).toEqual([[false]]);
});

it("can prepare the first reward in spare time without changing the world, choice or current look", async () => {
  const chosen = vi.fn(), looks = new Looks("pixel", chosen);
  const styles = { active: "pixel", waiting: true, status: () => ({ state: "unloaded" }),
    prepare: vi.fn(async () => { throw new Error("offline"); }) };
  const core = { canWarmAhead: false, styles };
  looks.bindCore(core as never);
  looks.prepareFirstLook({});
  core.canWarmAhead = true;
  looks.prepareFirstLook({});
  expect(styles.prepare).not.toHaveBeenCalled();
  styles.waiting = false;
  looks.prepareFirstLook({});
  await Promise.resolve();
  looks.prepareFirstLook({});
  expect(styles.prepare.mock.calls).toEqual([["voxel"]]);
  expect(looks.now).toBe("pixel");
  expect(chosen).not.toHaveBeenCalled();
});

it("leaves the first look on demand on an unknown phone and drops ready state after device loss", () => {
  const { core, ui, looks } = made();
  looks.shown("pixel");
  const prepare = vi.fn();
  Object.assign(core, { canWarmAhead: true, caps: { mobile: true }, styles: { active: "pixel", status: () => ({ state: "unloaded" }), prepare } });
  looks.prepareFirstLook({});
  expect(prepare).not.toHaveBeenCalled();
  looks.onStatus({ id: "voxel", state: "ready", progress: 1 });
  looks.lost();
  expect(ui.setLookStatus).toHaveBeenCalledWith("voxel", { state: "waiting", progress: 0 });
});

it.each([{ deviceMemory: 2 }, { connection: { saveData: true } }, { connection: { effectiveType: "3g" } }])(
  "leaves preloading off for constrained devices and connections", (device) => {
    const looks = new Looks("pixel", vi.fn()), prepare = vi.fn();
    looks.bindCore({ canWarmAhead: true, styles: { active: "pixel", prepare, status: () => ({ state: "unloaded" }) } } as never);
    looks.prepareFirstLook(device);
    expect(prepare).not.toHaveBeenCalled();
  });

it("asks for pictures ahead of time once, and again when the pack or the look is another", () => {
  const { looks, warm } = made(); looks.warmIcons(["stone", "stick"]); const once = warm.mock.calls.length; expect(once).toBeGreaterThan(4);
  // What is carried comes first, in the look that is on.
  expect(warm.mock.calls[0].slice(0, 2)).toEqual([["stone", "stick"], "voxel"]);
  looks.warmIcons(["stick", "stone", "stick"]); expect(warm.mock.calls.length).toBe(once);
  looks.warmIcons(["stick"]); expect(warm.mock.calls.length).toBe(once * 2); looks.shown("real"); looks.warmIcons(["stick"]); expect(warm.mock.calls.length).toBe(once * 3); expect(warm.mock.calls[once * 2][1]).toBe("real");
});

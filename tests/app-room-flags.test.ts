/** Two entries through the real shared-world entry routine. Stub transport, graphics and surrounding UI for this component test.
 * The world still contains the flag on return. A visit should restore its mark whether by saved memory or a scan.
 */
import { it, expect } from "vitest";
import { App } from "../src/app/app";
import type { Quilt } from "../src/app/quilt";
import { BLOCK } from "../src/content/blocks";
import { EditStore, REGION_KEYS } from "../src/world";
import { quietSim, FakeWorld, FLOOR } from "./sim-fake-world";

it("shows a standing signal flag again after re-entering a shared world and walking up to it", async () => {
  const edits = new EditStore();
  const world = Object.assign(new FakeWorld(), { regionAt: () => REGION_KEYS[0], forPlaced: edits.forPlaced.bind(edits) });
  const sim = Object.assign(quietSim(world), { ledger: {} });
  const play = { code: "TEST", info: { mode: "journey" }, sim };
  const prefs = new Map<string, unknown>();
  const noop = () => undefined;
  const app = Object.assign(Object.create(App.prototype), {
    friends: { play, enter: async () => play },
    course: { way: () => ({}) },
    land: { world },
    platform: {
      saves: { pref: (k: string) => prefs.get(k), setPref: (k: string, v: unknown) => prefs.set(k, v) },
    },
    audio: { event: noop },
    ui: { event: noop },
    hub: { selectSlot: noop },
    sew: noop,
    help: noop,
    arrive: async () => true,
    walk: noop,
    showFriends: noop,
  }) as { openGate(g: object, still: () => boolean): Promise<void>; quilt: Quilt; tell(e: object): void };
  const visit = () => app.openGate({ code: play.code }, () => true);
  const here = () => {
    app.quilt.visit(world, 1, 1);
    return app.quilt.view(sim, 0).marks.some((m) => m.kind === "flag");
  };
  await visit();
  world.put(1, FLOOR + 1, 1, "signal_flag");
  edits.record(32768 * 65536 + 32768, ((FLOOR + 1) << 8) | 17, 0, BLOCK.signal_flag);
  app.tell({ type: "blockChanged", edit: { x: 1, y: FLOOR + 1, z: 1, state: BLOCK.signal_flag } });
  expect(here()).toBe(true);
  await visit();
  expect(world.key(1, FLOOR + 1, 1)).toBe("signal_flag");
  expect(here()).toBe(true);
});

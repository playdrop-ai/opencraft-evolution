/**
 * A style is only a way of looking. The same seed and the same inputs must give the same world whichever style is on
 * screen, how often it draws, and however often the player switches. tools/parity.mjs repeats this with real renderers.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { renderIcon } from "../src/art/icons";
import { Session } from "../src/app/session";
import { STYLES, type StyleId } from "../src/contract";
import { hudFromSim } from "../src/ui/from-sim";
import { World } from "../src/world";
import { PARITY_SEED, PARITY_TICKS, pack, play } from "./parity-script";

/** Seconds per frame. Every style runs at its own uneven pace, as it does on a real device. */
const PACE: Record<StyleId, (frame: number) => number> = {
  pixel: () => 1 / 144, voxel: () => 1 / 60, toon: (n) => (n % 7 === 0 ? 1 / 22 : 1 / 58), real: (n) => (n % 90 === 0 ? 0.4 : 1 / 31),
};

/** `events` counts what happened, `land` covers the blocks and the light around the maker. */
interface Result { world: string; land: string; sim: string; events: Record<string, number>; frames: number }

function run(first: StyleId, options: { switching?: boolean; seed?: number; nudge?: boolean } = {}): Result {
  const world = new World(options.seed ?? PARITY_SEED), events: Record<string, number> = {};
  world.load(world.spawn.x, world.spawn.z, 3);
  const session = new Session({ world, mode: "journey" }), { sim } = session;
  pack(session);
  let frames = 0, style = first, end: Omit<Result, "events" | "frames"> | null = null;
  while (!end) {
    frames++;
    if (options.switching && frames % 97 === 0) style = STYLES[(STYLES.indexOf(style) + 1) % STYLES.length];
    // A screen opens now and then: the world waits, whatever the style.
    session.paused = frames % 400 < 5;
    for (const e of session.advance(PACE[style](frames), (tick) => {
      if (tick % 60 === 1) world.load(sim.player.x, sim.player.z, 3);
      if (tick > PARITY_TICKS) end ??= { world: world.hash(), sim: sim.hash(), land: world.contentHash(sim.player.x, sim.player.z, 1) };
      const input = play(session, tick);
      return options.nudge && tick === 900 ? { ...input, jump: !input.jump, moveX: 1 } : input;
    })) if (!end) events[e.type] = (events[e.type] ?? 0) + 1;
    // Everything the page reads for a frame, in the style that is on.
    const view = session.view();
    hudFromSim({ hud: sim.hud(), view, camera: { ...view.eye, fov: 70 }, aspect: 16 / 9, known: sim.cards, world, brazier: (x, y, z) => sim.brazierAbove(x, y, z) });
    if (frames % 200 === 0 && view.held) renderIcon(view.held, style, 16);
  }
  return { ...(end as Omit<Result, "events" | "frames">), events, frames };
}

describe("style parity", () => {
  const base = run("pixel");
  it("plays something worth comparing", () => {
    if (process.env.PARITY_LOG) console.log(base);
    expect(base.events.blockChanged).toBeGreaterThan(8);
    for (const type of ["crafted", "eat", "step", "digProgress"]) expect(base.events[type], type).toBeGreaterThan(0);
  });
  for (const style of STYLES.slice(1)) it(`${style} ends in the same world and state as pixel`, () => {
    const other = run(style);
    expect(other.frames).not.toBe(base.frames);
    expect([other.world, other.land, other.sim]).toEqual([base.world, base.land, base.sim]);
  });
  it("switching all the time changes nothing", () => {
    const other = run("toon", { switching: true });
    expect([other.world, other.land, other.sim]).toEqual([base.world, base.land, base.sim]);
  });
  it("notices one different input and another seed", () => {
    expect(run("pixel", { nudge: true }).sim).not.toBe(base.sim);
    expect(run("pixel", { seed: 8 }).world).not.toBe(base.world);
  });
  it("keeps the simulation blind to rendering", () => {
    const root = join(__dirname, "../src"), files = ["sim", "world", "content"].flatMap((d) => readdirSync(join(root, d), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).map((f) => join(root, d, f)));
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const text = readFileSync(file, "utf8"), from = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
      expect(from.filter((f) => /^three|\/(render|art|ui|actors|audio|app|input)(\/|$)/.test(f)), relative(root, file)).toEqual([]);
      expect(/\bStyleId\b|\bMath\.random\b/.test(text), relative(root, file)).toBe(false);
    }
  });
});

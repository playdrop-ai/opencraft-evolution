import { expect, it, vi } from "vitest";
import { Discovery } from "../src/app/discovery";
import type { SimEvent } from "../src/contract";
import type { Mode } from "../src/sim";
import { Milestones, milestoneSink, type Milestone } from "../src/platform/milestones";
import { quietSim } from "./sim-fake-world";

function session(mode: Mode = "journey", party = false) {
  const goals = new Map<string, number>();
  const progress = {
    goal(k: string) { return goals.get(k) ?? 0; },
    raiseGoal(k: string, n: number) {
      if (n <= this.goal(k)) return false;
      goals.set(k, n);
      return true;
    }
  };
  const sent: Milestone[] = [], marks = new Milestones(name => sent.push(name));
  const sim = quietSim(undefined, mode);
  const open = (returning = false) => new Discovery(sim, progress, marks, party ? "party_join" : returning ? "continue_world" : "new_world", returning);
  const dig = (by = sim.player.id): SimEvent => ({ type: "blockChanged", by, edit: { x: 0, y: 1, z: 0, before: 1, state: 0 } });
  return { sim, sent, open, dig };
}

it("reports playable once and rewards personal breaks, placements and crafting in any order", () => {
  const { sim, sent, open, dig } = session();
  const d = open();
  expect(sent).toEqual([]);
  d.playing("pixel", false);
  d.playing("pixel", false);
  d.after([dig(987), { type: "pickup", item: "coal", count: 1 }]);
  expect(d.view(1)).toMatchObject({ target: "voxel", done: 0, need: 3 });
  expect(sent).toEqual(["playable", "new_world"]);
  d.after([dig()]);
  d.after([{ type: "pickup", item: "oak_log", count: 1 }]);
  sim.stats.made.oak_planks = 4;
  d.after([{ type: "crafted", recipe: "planks", item: "oak_planks", count: 4 }]);
  d.after([dig(), dig()]);
  expect(d.view(.1)).toMatchObject({ target: "voxel", ready: true });
  d.playing("voxel", false);
  expect(d.view(.1)).toMatchObject({ target: "toon", need: 2 });
  sim.stats.placed = 2;
  d.after([]);
  expect(d.view(.1)).toMatchObject({ target: "toon", ready: true });
  d.playing("toon", false);
  expect(d.view(.1)).toMatchObject({ target: "real", ready: true });
  d.playing("real", false);
  expect(d.view(.1)).toBeUndefined();
  d.playing("voxel", false);
  expect(sent).toEqual(["playable", "new_world", "first_break", "first_collect", "first_craft", "style_1", "first_place", "style_2", "style_3"]);
});

it("uses the delayed room profile for a personal defeat, never a friend's event", () => {
  const { sim, sent, open, dig } = session("journey", true);
  sim.stats.beaten.zombie = 7;
  const d = open();
  d.playing("pixel", false);
  expect(sent).toEqual(["playable", "party_join"]);
  d.playing("pixel", true);
  d.playing("pixel", true);
  sim.stats.placed = 2;
  d.after([dig(), dig(), dig()]);
  d.playing("toon", true);
  d.after([{ type: "defeated", kind: "zombie", target: 77, x: 0, y: 0, z: 0 }]);
  expect(d.view(.2)).toMatchObject({ target: "real", ready: false });
  sim.stats.beaten.zombie = 8;
  d.after([]);
  expect(d.view(.2)).toMatchObject({ target: "real", ready: true });
  expect(sent.filter(n => n === "party_together")).toHaveLength(1);
});

it("offers a creative building route, pauses the offer and never sends the player backwards", () => {
  const { sim, open, dig } = session("workshop");
  const d = open();
  d.playing("pixel", false);
  sim.stats.placed = 6;
  d.after([dig(), dig(), dig()]);
  expect(d.view(11)?.target).toBe("voxel");
  expect(d.view(0)?.target).toBe("voxel");
  d.playing("toon", false);
  expect(d.view(.1)).toMatchObject({ target: "real", hint: "build", done: 6, need: 12 });
  sim.stats.placed = 12;
  d.after([]);
  expect(d.view(.1)).toMatchObject({ target: "real", ready: true });
  expect(d.view(13)).toBeUndefined();
});

it("counts only visible time for each reward when another message covers the guide", () => {
  const { sim, open, dig } = session();
  const d = open();
  d.playing("pixel", false);
  sim.stats.placed = 2;
  d.after([dig(), dig(), dig()]);
  const first = { target: "voxel", ready: true };
  expect(d.view(20, false)).toMatchObject(first);
  expect(d.view(10, true)).toMatchObject(first);
  expect(d.view(40, false)).toMatchObject(first);
  expect(d.view(1, true)).toMatchObject(first);
  expect(d.view(1, true)).toMatchObject({ target: "toon", ready: true });
  expect(d.view(11, true)).toMatchObject({ target: "toon", ready: true });
  expect(d.view(1, true)).toMatchObject({ target: "real", ready: false });
});

it("remembers progress across visits and respects choosing Real on the title", () => {
  const { open, dig } = session();
  const fresh = open();
  fresh.playing("pixel", false);
  fresh.after([dig(), dig()]);
  const resume = open(true);
  resume.playing("pixel", false);
  expect(resume.view(.1)).toMatchObject({ done: 2, need: 3 });
  const chosen = open(true);
  chosen.playing("real", false);
  chosen.playing("pixel", false);
  expect(chosen.view(.1)).toBeUndefined();
});

it("keeps a look chosen while hints were off", () => {
  const d = session().open();
  d.playing("pixel", false);
  expect(d.view(.1)?.target).toBe("voxel");
  d.playing("real", false);
  d.playing("pixel", false);
  expect(d.view(.1)).toBeUndefined();
});

it("keeps earlier players and people who opted out free to choose any look", () => {
  for (const returning of [false, true]) {
    const { open } = session(), first = open(returning);
    first.playing("pixel", false);
    if (!returning) first.skip();
    expect(first.view(0)).toBeUndefined();
    const next = open();
    next.playing("pixel", false);
    expect(next.view(0)).toBeUndefined();
  }
});

it("uses only supported PlayDrop host messages, with just the name as the payload", () => {
  let init!: (e: unknown) => void;
  const parent = { postMessage: vi.fn() }, origin = "https://www.playdrop.ai";
  const sink = milestoneSink({ parent, addEventListener: (_: string, f: typeof init) => { init = f; } } as unknown as Window);
  const data = { type: "host:init", payload: { capabilities: { gameplayMilestoneContext: true } } };
  init({ source: parent, origin, data: { type: "host:init" } });
  sink("playable");
  init({ source: {}, origin, data });
  sink("first_break");
  init({ source: parent, origin: "https://example.com", data });
  sink("first_place");
  expect(parent.postMessage).not.toHaveBeenCalled();
  init({ source: parent, origin, data });
  sink("first_collect");
  expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "client:gameplay-milestone", payload: "first_collect" }, origin);
});

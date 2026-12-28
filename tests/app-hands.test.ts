/** What the game does for the hands of a player: the first lessons, the advice, the block that comes to hand, and why something will not go down. */
import { describe, expect, it } from "vitest";
import { ABOUT, GoalWatch, partsOf } from "../src/app/advice";
import { Helper, type HelperOptions } from "../src/app/helper";
import { Lessons, keepShared, readShared, type HandsSeen } from "../src/app/lessons";
import { Reach, Recent, itemOfBlock, matchOf } from "../src/app/match";
import { Session } from "../src/app/session";
import { Refusals, refusalIn, whyOf, type Why } from "../src/app/why";
import { laysRows } from "../src/app/lay";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { ITEMS } from "../src/content/items";
import { GOAL_TEXT } from "../src/content/story";
import type { Command, CreatureKind, SimEvent } from "../src/contract";
import { NO_INPUT, Sim, type GuideView, type SimCue } from "../src/sim";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { World } from "../src/world";

const hands = (o: Partial<HandsSeen> = {}): HandsSeen => ({ walk: 0, yaw: 0, pitch: 0, jump: false, flying: false, placed: 0, canPlace: false, ...o });

describe("the first lessons", () => {
  it("each leaves with its deed, one after the other, and jump comes last", () => {
    const l = new Lessons("journey");
    expect(l.open(4)).toEqual(["walk", "look", "dig"]);                       // nothing to place yet, so nobody is told to
    expect(l.open(2)).toEqual(["walk", "look"]);
    l.watch(hands({ walk: 1 }), 0.2); expect(l.open(4)).toContain("walk");     // a nudge is not a walk
    l.watch(hands({ walk: 1 }), 0.3); expect(l.open(4)).toEqual(["look", "dig"]);
    l.watch(hands({ yaw: 0.3 }), 0.1); expect(l.open(4)).toContain("look"); l.watch(hands({ yaw: 0.6 }), 0.1); expect(l.open(4)).toEqual(["dig"]);
    l.dug(); l.dug(); expect(l.open(4)).toEqual(["dig"]); l.dug(); expect(l.open(4)).toEqual(["jump"]);   // three blocks, and still nothing in hand: the next one may come
    l.watch(hands({ yaw: 0.6, canPlace: true }), 0.1); expect(l.open(4)).toEqual(["place"]);
    l.watch(hands({ yaw: 0.6 }), 0.1); expect(l.open(4)).toEqual(["place"]);   // a slot that runs empty does not make the word blink
    l.watch(hands({ yaw: 0.6 }), 2); expect(l.open(4)).toEqual(["jump"]);      // but nobody is told to place a pickaxe
    expect(l.waiting(l.open(4))).toEqual(["place"]);                           // it waits, and leaves without the check of a deed
    l.watch(hands({ yaw: 0.6, canPlace: true }), 0.1); expect(l.open(4)).toEqual(["place"]);
    l.watch(hands({ yaw: 0.6, placed: 1 }), 0.1); expect(l.open(4)).toEqual(["jump"]);
    l.watch(hands({ yaw: 0.6, placed: 1, jump: true }), 0.1); expect(l.open(4)).toEqual([]); expect(l.done).toBe(true);
  });
  it("does not say that a held finger digs while it lays rows", () => {
    const l = new Lessons("journey"); expect(l.open(4, true)).toEqual(["walk", "look"]); expect(l.open(4, false)).toContain("dig");
    expect(new Lessons("workshop").open(4, true)).not.toContain("dig"); expect(l.needs("dig")).toBe(true); l.finish("dig"); expect(l.needs("dig")).toBe(false);
  });
  it("never comes back in that world, and a world from before the lessons has none", () => {
    const l = new Lessons("journey"); l.finish("walk"); l.finish("dig"); expect(l.fresh).toBe(true);
    const saved = JSON.parse(JSON.stringify(l.save())); expect(l.fresh).toBe(false);
    expect(new Lessons("journey", saved).open(4)).toEqual(["look"]);
    expect(new Lessons("journey", "all").done).toBe(true); expect(new Lessons("journey", ["nonsense"]).open(1)).toEqual(["walk"]);
  });
  it("does not take the turn to a block under a finger for a look round", () => {
    const l = new Lessons("journey"); for (let i = 0; i <= 12; i++) l.watch(hands({ yaw: i * 0.08, led: true }), 0.016); expect(l.open(4)).toContain("look");
    for (let i = 12; i <= 20; i++) l.watch(hands({ yaw: i * 0.08 }), 0.016); expect(l.open(4)).not.toContain("look");
  });
  it("does not take a jump of the view for a look round", () => {
    const l = new Lessons("journey"); l.watch(hands(), 0.1); l.watch(hands({ yaw: 3 }), 0.1); expect(l.open(4)).toContain("look");
    l.watch(hands({ yaw: Math.PI - 0.01 }), 0.1); l.watch(hands({ yaw: -Math.PI + 0.01 }), 0.1); expect(l.open(4)).toContain("look");   // the seam at half a turn is a hair wide
  });
  it("says fly and open the pack in Creative, after the four", () => {
    const l = new Lessons("workshop"); l.watch(hands({ canPlace: true }), 0.1);
    expect(l.open(4)).toEqual(["walk", "look", "place", "dig"]);
    for (const k of ["walk", "look", "place", "dig"] as const) l.finish(k);
    expect(l.open(4)).toEqual(["fly", "pack"]); l.watch(hands({ flying: true, canPlace: true }), 0.1); expect(l.open(4)).toEqual(["pack"]);
  });
  it("are kept for shared worlds by their code, the newest twelve", () => {
    let all = readShared({ OLD: ["walk"], BAD: 4, ODD: ["dig", 3] }); expect(all).toEqual({ OLD: ["walk"], ODD: ["dig"] });
    for (let i = 0; i < 12; i++) all = keepShared(all, `R${i}`, ["walk"]);
    expect(Object.keys(all)).toHaveLength(12); expect(all.OLD).toBeUndefined(); expect(readShared("x")).toEqual({}); expect(readShared([1])).toEqual({});
  });
});

describe("the advice of a goal", () => {
  const guide = (o: Partial<GuideView>): GuideView => ({ id: "wood", title: "", hint: "", have: 0, need: 10, marker: null, ...o }) as GuideView;
  const sim = (made: Record<string, number> = {}, found: Record<string, number> = {}, x = 0) => ({ stats: { made, found }, player: { x, y: 0, z: 0 } });
  it("stays until the first step and does not come back by itself", () => {
    const w = new GoalWatch(); w.take(guide({}), null, sim()); expect(w.begun).toBe(false);
    for (let i = 0; i < 600; i++) w.slow(sim(), 0.2);
    expect(w.begun, "two minutes of standing still are no first step").toBe(false);
    w.take(guide({ have: 1 }), null, sim()); expect(w.begun).toBe(true);
    w.take(guide({ id: "table", need: 1 }), null, sim()); expect(w.begun).toBe(false);
    w.take(guide({ have: 1 }), null, sim()); expect(w.begun, "a goal that comes back is still begun").toBe(true);
  });
  it("counts anything that goes into the thing it is about", () => {
    expect([...partsOf(["wayspark"])].length).toBeGreaterThan(4);
    const w = new GoalWatch(), part = [...partsOf(["crafting_table"])].find((k) => k !== "crafting_table")!;
    w.take(guide({ id: "table", need: 1 }), null, sim()); w.slow(sim(), 0.2); expect(w.begun).toBe(false);
    w.slow(sim({}, { [part]: 1 }), 0.2); expect(w.begun, part).toBe(true);
  });
  it("counts the way to a marker, and a night that has nothing to count by the clock", () => {
    const w = new GoalWatch(), marker = { x: 100, y: 0, z: 0 } as GuideView["marker"];
    w.take(guide({ id: "first_lamp", need: 1, marker }), null, sim()); w.take(guide({ id: "first_lamp", need: 1, marker }), null, sim({}, {}, 6)); expect(w.begun).toBe(false);
    w.take(guide({ id: "first_lamp", need: 1, marker }), null, sim({}, {}, 11)); expect(w.begun).toBe(true);
    w.take(guide({ id: "night", need: 1 }), null, sim()); for (let i = 0; i < 200; i++) w.slow(sim(), 0.2); expect(w.begun).toBe(false);
    for (let i = 0; i < 40; i++) w.slow(sim(), 0.2); expect(w.begun).toBe(true);
  });
  it("keeps the goal and its marker while the game says something, wherever the simulation puts those words", () => {
    const w = new GoalWatch(), lamp = guide({ id: "first_lamp", marker: { x: 9, y: 0, z: 0 } as GuideView["marker"] }), notice = { id: "sail", text: "A clear drop." } as const;
    w.take(lamp, null, sim()); w.take(lamp, notice, sim());
    expect(w.goal).toBe(lamp); expect(w.said).toEqual({ id: "say.sail", text: "A clear drop." });
    w.take(guide({ id: "say.sail", title: "A clear drop." }), notice, sim()); expect(w.goal).toBe(lamp);
    w.take(lamp, null, sim()); expect(w.said).toBeNull();
  });
  it("speaks only of goals and things that there are", () => {
    for (const [id, items] of Object.entries(ABOUT)) { expect(Object.keys(GOAL_TEXT)).toContain(id); for (const k of items) expect(ITEMS.map((i) => i.key), id).toContain(k); }
  });
});

describe("the block that comes to hand", () => {
  const stack = (item: string, count = 5) => ({ item, count }), bar = (o: Record<number, string>) => Array.from({ length: 36 }, (_, i) => (o[i] ? stack(o[i]) : null));
  it("selects what lies in the bar, in both modes", () => {
    for (const mode of ["journey", "workshop"] as const) expect(matchOf(BLOCK.dirt, bar({ 0: "stone_bricks", 6: "dirt", 20: "dirt" }), 0, mode)).toEqual({ do: "select", slot: 6 });
    expect(matchOf(BLOCK.dirt, bar({ 2: "dirt", 6: "dirt" }), 6, "journey"), "the one in hand stays in hand").toEqual({ do: "select", slot: 6 });
  });
  it("in a Journey it moves the stack: to an empty hand, else a free slot, else it changes places", () => {
    const from = (slots: ReturnType<typeof bar>, slot: number) => { const m = matchOf(BLOCK.dirt, slots, slot, "journey"); return m.do === "fetch" ? m.command : m; };
    expect(from(bar({ 0: "stone_bricks", 14: "dirt" }), 3)).toEqual({ type: "moveStack", from: 14, to: 3, count: 5 });
    expect(from(bar({ 0: "stone_bricks", 14: "dirt" }), 0)).toEqual({ type: "moveStack", from: 14, to: 1, count: 5 });
    expect(from(bar({ ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i, "stone_bricks"])), 14: "dirt" }), 4)).toEqual({ type: "moveStack", from: 14, to: 4, count: 5 });
    expect(matchOf(BLOCK.dirt, bar({}), 0, "journey")).toEqual({ do: "none", name: "dirt" });
  });
  it("in Creative it is taken like from the list, and what nobody can carry is only named", () => {
    expect(matchOf(BLOCK.dirt, bar({}), 0, "workshop")).toMatchObject({ do: "fetch", command: { type: "take", item: "dirt", count: 64 } });
    const fixed = BLOCKS.find((b) => b.key !== "air" && !itemOfBlock(BLOCK[b.key]))!;
    expect(matchOf(BLOCK[fixed.key], bar({}), 0, "workshop")).toEqual({ do: "none", name: fixed.key });
  });
  it("the hand follows for a moment and then forgets", () => {
    const r = new Reach(); r.want("dirt", 0); expect(r.arrived(bar({}), 100)).toBe(-1); expect(r.arrived(bar({ 4: "dirt" }), 200)).toBe(4); expect(r.arrived(bar({ 4: "dirt" }), 300)).toBe(-1);
    r.want("dirt", 1000); r.arrived(bar({}), 4000); expect(r.arrived(bar({ 4: "dirt" }), 4100), "too late: the player went on").toBe(-1);
  });
  it("the last nine things, newest first and each once", () => {
    const r = new Recent(["dirt", "dirt", "nonsense", 4]); expect(r.list).toEqual(["dirt"]);
    for (const k of ["stone_bricks", "mud", "dirt"]) r.use(k);
    expect(r.list).toEqual(["dirt", "mud", "stone_bricks"]); expect(r.use("dirt")).toBe(false); expect(r.use("nonsense")).toBe(false);
    for (const k of ["clay", "sand", "red_sand", "thatch", "bricks", "limestone", "stone", "granite"]) r.use(k);
    expect(r.list).toHaveLength(9); expect(new Recent(JSON.parse(JSON.stringify(r.list))).list).toEqual(r.list);
  });
});

/** A flat floor of dirt in a real world, one real maker on it, and a hub that is only its answers. */
function kit(mode: "journey" | "workshop", o: Partial<HelperOptions> = {}) {
  const world = new World(7), session = new Session({ world, mode }), { sim } = session, p = sim.player;
  const x = Math.floor(p.x), z = Math.floor(p.z), y = 90;
  world.load(p.x, p.z, 2);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { world.setBlock(x + dx, y - 1, z + dz, BLOCK.dirt); for (let up = 0; up < 5; up++) world.setBlock(x + dx, y + up, z + dz, 0); }
  p.x = p.px = x + 0.5; p.z = p.pz = z + 0.5; p.y = p.py = y; p.vx = p.vy = p.vz = 0; p.slots.fill(null);
  const said: unknown[][] = [], asked = new Set<string>(), hub = { yaw: 0, pitch: -0.75, slot: 0, asks: (a: string) => asked.has(a), selectSlot: (i: number) => { hub.slot = i; } };
  const ui = { refuse: (why: unknown, item: unknown) => { said.push(["no", why, item]); }, agree: () => { said.push(["yes"]); }, name: (k: unknown, none?: boolean) => { said.push(["name", k, !!none]); } };
  const helper = new Helper({ sim, world, hub: hub as unknown as HelperOptions["hub"], ui, command: (c: Command) => session.command(c), learned: [], ...o });
  let now = 0;
  const frame = (o: Partial<typeof NO_INPUT> = {}, page: string | null = "") => {
    now += 50; helper.look(0.05, page);
    const { events, cues } = session.frame(0.05, (tick) => helper.saw({ ...NO_INPUT, tick, yaw: hub.yaw, pitch: hub.pitch, slot: hub.slot, secondary: asked.has("place"), primary: asked.has("dig"), ...o }), () => undefined, () => undefined);
    return helper.after(events, cues, now);
  };
  /** Presses and lets go, the way a hand does. */
  const press = () => { asked.add("place"); frame(); asked.clear(); for (let i = 0; i < 8; i++) frame(); };
  for (let i = 0; i < 4; i++) frame();
  return { world, session, sim, p, hub, helper, said, asked, frame, press, x, y, z, wait: (ms: number) => { now += ms; } };
}

describe("the helper in a real world", () => {
  it("shakes once for a block that will not go down, and says why only the second time in a row", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "poppy", count: 9 };
    // A plant wants earth: here it stands on brick.
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) k.world.setBlock(k.x + dx, k.y - 1, k.z + dz, BLOCK.stone_bricks);
    k.frame(); k.said.length = 0; k.press(); expect(k.said).toEqual([["no", null, "poppy"]]);
    k.press(); expect(k.said.slice(1)).toEqual([["no", "earth", "poppy"]]);
    k.wait(5000); k.press(); expect(k.said.slice(2), "a new try after a while is a first one again").toEqual([["no", null, "poppy"]]);
  });
  it("says nothing when it worked, remembers what was used, and a success ends the row", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.frame(); k.said.length = 0;
    k.press(); expect(k.said).toEqual([["yes"]]); expect(k.helper.recent.list).toEqual(["stone_bricks"]); expect(k.helper.lessons.open(4)).not.toContain("place");
    expect(k.helper.slow(0.2)).toBe(true); expect(k.helper.save()).toEqual({ learned: ["place"], recent: ["stone_bricks"] }); expect(k.helper.slow(0.2)).toBe(false);
  });
  it("is quiet when the hand holds nothing that could be set down", () => {
    const k = kit("journey"); k.press(); k.p.slots[0] = { item: "wood_pickaxe", count: 1 }; k.press(); k.press(); expect(k.said.filter((s) => s[0] === "no")).toEqual([]);
  });
  it("knows your own feet", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.hub.pitch = -1.55; k.frame(); k.said.length = 0;
    k.press(); k.press(); expect(k.said).toEqual([["no", null, "stone_bricks"], ["no", "self", "stone_bricks"]]);
  });
  describe("a dig that meets nothing", () => {
    /** Holds for so many seconds and lets go. */
    const dig = (k: ReturnType<typeof kit>, seconds: number) => { k.asked.add("dig"); for (let i = 0; i < seconds * 20; i++) k.frame(); k.asked.clear(); k.frame(); };
    const nowhere = () => { const k = kit("journey"); k.hub.pitch = 0.6; k.frame(); k.said.length = 0; expect(k.sim.aim).toBeNull(); return k; };
    it("shakes the first time and says where one digs the second time", () => {
      const k = nowhere(); dig(k, 1); expect(k.said).toEqual([["no", null, null]]);
      k.wait(1500); dig(k, 1); expect(k.said.slice(1)).toEqual([["no", "air", null]]);
      k.wait(20_000); dig(k, 1); expect(k.said.slice(2), "a new try after a while is a first one again").toEqual([["no", null, null]]);
    });
    it("is answered in words at once when somebody simply holds on", () => {
      const k = nowhere(); dig(k, 6); expect(k.said).toEqual([["no", null, null], ["no", "air", null]]);
      expect(k.helper.lessons.open(4)).toContain("dig");
    });
    it("is no trouble for a swing, for a hand that digs its way through, or in a fight", () => {
      const k = nowhere(); for (let i = 0; i < 6; i++) dig(k, 0.2); expect(k.said, "swings").toEqual([]);
      // The block breaks, and behind it there is nothing within reach. The hand stays where it is.
      k.world.setBlock(k.x, k.y + 1, k.z - 2, BLOCK.dirt); k.hub.pitch = 0; k.frame(); expect(k.sim.aim).not.toBeNull();
      k.asked.add("dig"); for (let i = 0; i < 200; i++) { k.frame(); if (!k.world.get(k.x, k.y + 1, k.z - 2)) k.hub.pitch = 0.6; } k.asked.clear(); k.frame();
      expect(k.world.get(k.x, k.y + 1, k.z - 2)).toBe(0); expect(k.said, "digging on").toEqual([]);
      const foe = (Object.keys(CREATURES) as CreatureKind[]).find((c) => CREATURES[c].hostile)!;
      k.hub.pitch = 0.6; k.sim.addCreature(foe, k.x + 5, k.y, k.z + 5); dig(k, 3); expect(k.said, "a fight").toEqual([]);
    });
  });
  it("a block the room takes back shakes like any other refusal, a door only once", () => {
    const k = kit("journey"); k.helper.refused(10_000); k.helper.refused(10_020); expect(k.said).toEqual([["no", null, null]]);
    k.helper.refused(11_000); expect(k.said.at(-1)).toEqual(["no", "room", null]);
  });
  it("says why the room took it back although each of these blocks went down here first", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.frame(); k.said.length = 0;
    k.press(); k.helper.refused(1000); k.hub.yaw = 1.6; k.press(); k.helper.refused(2500);
    expect(k.said).toEqual([["yes"], ["no", null, null], ["yes"], ["no", "room", null]]);
  });
  it("match brings a stack from the pack to the hand, and names what the player does not have", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.p.slots[14] = { item: "dirt", count: 7 }; k.frame();
    k.helper.match(0); for (let i = 0; i < 3; i++) k.frame();
    expect(k.p.slots[1]).toMatchObject({ item: "dirt", count: 7 }); expect(k.hub.slot).toBe(1); expect(k.p.slots[0]).toMatchObject({ item: "stone_bricks", count: 9 });
    k.p.slots[1] = null; k.said.length = 0; k.helper.match(0); expect(k.said).toEqual([["name", "dirt", true]]);
    k.hub.pitch = 1.4; k.frame(); k.said.length = 0; k.helper.match(0); expect(k.said, "into the sky it names what is in hand").toEqual([["name", null, false]]);
  });
  it("match in Creative takes the block, and what comes out of the list counts as used", () => {
    const k = kit("workshop"); k.helper.match(0); for (let i = 0; i < 3; i++) k.frame();
    expect(k.p.slots[k.hub.slot]?.item).toBe("dirt"); k.helper.slow(0.2); k.helper.save();
    k.helper.took("bricks"); k.helper.took("dirt"); expect(k.helper.recent.list.slice(0, 2)).toEqual(["dirt", "bricks"]); expect(k.helper.slow(0.2)).toBe(true);
  });
  it("does not say twice that a tool is too soft", () => {
    const k = kit("journey"), soft = { id: "too_soft", text: "" }, other = { id: "hungry", text: "" };
    expect([k.helper.heard(soft, 0), k.helper.heard(null, 0)]).toEqual([soft, null]);
    for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) k.world.setBlock(k.x + dx, k.y - 1, k.z + dz, BLOCK.stone);
    k.p.slots.fill(null); k.frame(); k.asked.add("dig"); for (let i = 0; i < 20; i++) k.frame();
    expect(k.said.at(-1)).toEqual(["no", "pickaxe", null]); expect([k.helper.heard(soft, 1500), k.helper.heard(other, 1500), k.helper.heard(soft, 90_000)]).toEqual([null, other, soft]);
  });
  it("feels the great moments, each once", () => {
    const k = kit("journey"), feel = (events: object[], cues: object[] = []) => { k.helper.look(0.05, null); return k.helper.after(events as SimEvent[], cues as SimCue[], 0); };
    expect(feel([{ type: "waylampLit" }])).toEqual(["wake"]); expect(feel([{ type: "crafted", item: "wayspark", count: 1 }])).toEqual(["spark"]); expect(feel([], [{ type: "stormTires" }])).toEqual(["lost"]);
    expect(feel([{ type: "crafted", item: "dirt", count: 1 }])).toEqual([]);
    // A long fall that ends in something soft enough to walk away from.
    k.p.y = k.p.py = k.y + 3.6; k.p.ground = false; k.p.peak = k.p.y; const felt: string[] = []; for (let i = 0; i < 40; i++) felt.push(...k.frame());
    expect(k.p.ground).toBe(true); expect(felt).toEqual(["land"]);
    k.p.y = k.p.py = k.y + 1.2; k.p.ground = false; k.p.peak = k.p.y; felt.length = 0; for (let i = 0; i < 40; i++) felt.push(...k.frame());
    expect(felt, "a hop is no landing").toEqual([]);
  });
});

describe("why it will not go down", () => {
  const sign = (why: "room" | "ground" | "self" | "height", block = "stone_bricks") => whyOf({ why, block });
  it("is what the simulation says, in the words that fit the block", () => {
    expect([sign("room"), sign("self"), sign("height"), sign("ground")]).toEqual(["taken", "self", "edge", "ground"]);
    expect([sign("room", "oak_door"), sign("ground", "poppy"), sign("ground", "ladder"), sign("ground", "lantern"), sign("ground", "signal_flag"), sign("ground", "oak_door")]).toEqual(["door", "earth", "wall", "hang", "ground", "ground"]);
    expect(["wheat", "cactus", "sugar_cane", "lily_pad", "torch", "campfire"].map((b) => sign("ground", b))).toEqual(["field", "sand", "water", "pond", "torch", "ground"]); expect(sign("room", "bed")).toBe("bed");
  });
  it("comes from every way the real hands can refuse, twice in a row", () => {
    const ways: [string, string, (k: ReturnType<typeof kit>) => void][] = [
      ["stone_bricks", "self", (k) => { k.hub.pitch = -1.5; }],
      ["oak_door", "door", (k) => { for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) k.world.setBlock(k.x + dx, k.y + 1, k.z + dz, BLOCK.glass); k.p.crouching = false; k.hub.pitch = -0.9; }],
      ["poppy", "earth", (k) => { for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) k.world.setBlock(k.x + dx, k.y - 1, k.z + dz, BLOCK.stone_bricks); }],
      ["ladder", "wall", () => undefined],
    ];
    for (const [item, why, set] of ways) {
      const k = kit("journey"); k.p.slots[0] = { item, count: 9 }; if (why === "door") { for (let up = 1; up < 3; up++) k.world.setBlock(k.x, k.y + up, k.z, 0); } set(k); if (why === "door") for (let up = 1; up < 3; up++) k.world.setBlock(k.x, k.y + up, k.z, 0);
      k.frame(); k.said.length = 0; k.press(); k.press(); expect(k.said, item).toEqual([["no", null, item], ["no", why, item]]);
    }
  });
  it("never says that somebody stands there, and a creature in the way is only something in the way", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.frame();
    const { aim } = k.sim; expect(aim).toBeTruthy();
    k.sim.occupied = () => true; k.said.length = 0; k.press(); k.press();
    expect(k.said.map((s) => s[1])).toEqual([null, "taken"]);
    for (const table of [en, fr]) expect(Object.keys(table)).not.toContain("no.body");
  });
  it("says that it is out of reach only where nothing is, and leaves the refusals of friends to them", () => {
    const k = kit("journey"); k.p.slots[0] = { item: "stone_bricks", count: 9 }; k.hub.pitch = 1.2; k.frame(); k.said.length = 0;
    k.press(); k.press(); expect(k.said).toEqual([["no", null, "stone_bricks"], ["no", "far", "stone_bricks"]]);
    const cue = { type: "cantPlace", why: "room", block: "dirt", x: 0, y: 0, z: 0 } as const;
    expect(refusalIn([{ ...cue, by: 9 } as SimCue], 1)).toBeNull(); expect(refusalIn([{ ...cue, by: 1 } as SimCue], 1)).toMatchObject({ why: "room" }); expect(refusalIn([cue], 1)).toEqual(cue);
  });
  it("has a sentence for every reason in both languages", () => {
    const all: Record<Why, 1> = { far: 1, air: 1, finger: 1, taken: 1, self: 1, ground: 1, earth: 1, field: 1, sand: 1, water: 1, pond: 1, wall: 1, torch: 1, bed: 1, hang: 1, door: 1, edge: 1, room: 1, pickaxe: 1, harder: 1, side: 1 };
    // Two more belong to sprinting, which has its own hint.
    for (const table of [en, fr] as Record<string, string>[]) expect(Object.keys(table).filter((k) => k.startsWith("no.")).sort()).toEqual([...Object.keys(all).map((k) => `no.${k}`), "no.run", "no.run.full"].sort());
  });
  it("answers a finger that was held on something out of reach: a shake first, the way to do it the second time, and nothing in a fight", () => {
    const k = kit("journey"); k.said.length = 0;
    k.helper.beyond(1000); k.helper.beyond(4000); expect(k.said).toEqual([["no", null, null], ["no", "finger", null]]);
    k.helper.beyond(20_000); expect(k.said.at(-1), "much later it is a first time again").toEqual(["no", null, null]);
    k.sim.creatures.push({ kind: Object.entries(CREATURES).find(([, c]) => c.hostile)![0], x: k.p.x + 4, y: k.p.y, z: k.p.z } as never); k.helper.beyond(21_000); expect(k.said).toHaveLength(3);
  });
  it("says early that bare hands get nothing out of rock, once and not at every stone, and nothing where all is well", () => {
    const rock = (item: string | null, block = "stone") => {
      const k = kit("journey"); for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) k.world.setBlock(k.x + dx, k.y - 1, k.z + dz, BLOCK[block]);
      if (item) k.p.slots[0] = { item, count: 1 }; k.frame(); k.said.length = 0; k.asked.add("dig"); return k;
    };
    const k = rock(null); for (let i = 0; i < 9; i++) k.frame(); expect(k.said).toEqual([]);
    for (let i = 0; i < 9; i++) k.frame(); expect(k.said).toEqual([["no", "pickaxe", null]]);              // half a second into eight
    for (let i = 0; i < 100; i++) k.frame(); k.hub.yaw = 2; for (let i = 0; i < 60; i++) k.frame(); expect(k.said).toHaveLength(1);
    const soft = rock("wood_pickaxe", "iron_ore"); for (let i = 0; i < 20; i++) soft.frame(); expect(soft.said).toEqual([["no", "harder", null]]);
    for (const [item, block] of [["wood_pickaxe", "stone"], [null, "dirt"], [null, "oak_planks"]] as const) { const fine = rock(item, block); for (let i = 0; i < 20; i++) fine.frame(); expect(fine.said.filter((s) => s[1]), `${item} on ${block}`).toEqual([]); }
  });
  it("tells a thumb that waits on the walking side where to dig, only while that is still to be learned", () => {
    const k = kit("journey"); k.said.length = 0; k.helper.walkSide(1000); k.helper.walkSide(3000); expect(k.said).toEqual([["no", "side", null]]);
    k.helper.lessons.finish("dig"); k.helper.walkSide(60_000); expect(k.said).toHaveLength(1);
  });
  it("speaks only when it happens again at once", () => {
    const r = new Refusals(); expect([r.again(0), r.again(1000), r.again(9000)]).toEqual([false, true, false]); r.again(9100); r.clear(); expect(r.again(9200)).toBe(false);
  });
});

describe("the row switch", () => {
  it("is there for exactly the blocks that the simulation draws in rows", () => {
    const wrong: string[] = [], k = kit("journey"), clear = (ladder: boolean, floor = "dirt") => { for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) for (let up = -1; up < 5; up++) k.world.setBlock(k.x + dx, k.y + up, k.z + dz, up < 0 ? BLOCK[floor] : ladder && dz === -2 && up < 3 ? BLOCK.dirt : 0); };
    // What a plant wants below it. Cane is left out: it stands by the water only, where a row has no room.
    const wants: Record<string, string> = { dead_bush: "sand", seeds: "farmland", carrot: "farmland" };
    for (const { key } of ITEMS) {
      if (key === "sugar_cane") continue;
      const ladder = key === "ladder" || key === "vines"; clear(ladder, wants[key]); k.hub.pitch = ladder ? 0 : -0.75;
      Object.assign(k.p, { x: k.x + 0.5, px: k.x + 0.5, y: k.y, py: k.y, z: k.z + 0.5, pz: k.z + 0.5, vx: 0, vy: 0, vz: 0, meal: null, grapple: null, ride: 0, rest: 0, vigor: 10 });
      k.p.slots[0] = { item: key, count: 9 }; for (let i = 0; i < 4; i++) k.frame();
      k.asked.add("place"); let row = false; for (let i = 0; i < 6; i++) { k.frame(); row ||= !!k.p.row; } k.asked.clear(); k.frame(); k.sim.open = null;
      if (row !== laysRows(key)) wrong.push(`${key}: ${row ? "draws a row" : "draws none"}`);
    }
    expect(wrong.join()).toEqual(""); expect([laysRows(null), laysRows("wood_pickaxe"), laysRows("dirt")]).toEqual([false, false, true]);
  }, 300_000);
});

describe("one frame", () => {
  it("gives the small signs once and before the events, alone and as a guest", () => {
    const world = new World(7), order: string[] = [], cue = { type: "stormTires" } as unknown as SimCue, event = { type: "fainted" } as unknown as SimEvent;
    const sim = new Sim({ world, mode: "journey", spawn: world.spawn, waylamps: world.waylamps }); let cues = [cue], events = [event];
    sim.drain = () => { const e = events; events = []; return e; }; sim.drainCues = () => { const c = cues; cues = []; return c; };
    for (const session of [new Session({ world, mode: "journey", sim })]) {
      const once = session.frame(0.02, (tick) => ({ ...NO_INPUT, tick }), (c) => order.push(c.type), (e) => order.push(e.type));
      expect(order).toEqual(["stormTires", "fainted"]); expect(once).toEqual({ events: [event], cues: [cue] });
      session.frame(0.02, (tick) => ({ ...NO_INPUT, tick }), (c) => order.push(c.type), (e) => order.push(e.type)); expect(order).toHaveLength(2);
    }
  });
});

/** Side by side in a shared world, as the line really brings it: strokes without a name, friends who are hit in the same moment, rows in bunches. Yours stay whole and on top. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type ActionId, type CreatureKind, type SimEvent } from "../src/contract";
import { Crowd, LEVEL, UNDER } from "../src/audio/friends";
import { dice, loudness } from "../src/audio/synth";
import { BLOCK } from "../src/content/blocks";
import type { SharedCue } from "../src/net";
import { FakeBuffer, QuickWorker } from "../tools/listen/fake";
import { GROUND, familyAt } from "../tools/listen/scene";
import { Stand, bare, maker, type Said } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });
type Actor = ReturnType<typeof maker>;
interface Cell { x: number; y: number; z: number }
const ready = async (seed = 7, actors: Actor[] = [maker()]) => { const s = new Stand(familyAt, dice(seed)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, actors); await s.idle(); s.said.length = 0; return s; };
const db = (gain: number) => 20 * Math.log10(gain);
const loud = (s: Stand, which: (x: Said) => boolean) => loudness(s.mix(which), 24000, true);
/** Somebody who looks at the middle of a block, as the pictures of the room say it, or without a word about where they look. */
const facing = (o: Partial<Actor>, c: Cell, tells: boolean): Actor => { const a = maker(o), dx = c.x + 0.5 - a.x, dy = c.y + 0.5 - a.y - 1.58, dz = c.z + 0.5 - a.z; return tells ? { ...a, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) } : a; };

describe("strokes of friends that come without a name", () => {
  /** You and a friend dig for `seconds`, each at a block of your own, and the line says of neither stroke whose it is. */
  const dig = async (me: Partial<Actor>, mine: Cell, friend: Partial<Actor>, theirs: Cell, tells: boolean, seed: number, late = 0) => {
    const at = (c: Cell, amount: number): SharedCue => ({ type: "digStroke", block: "stone", amount, x: c.x + 0.5, y: c.y + 0.5, z: c.z + 0.5 }), crack = (c: Cell, amount: number) => ({ type: "digProgress", ...c, amount }) as SimEvent;
    const a = facing({ ...me, action: "dig" as ActionId, held: "stone_pickaxe" }, mine, tells), b = facing({ id: 12, ...friend, action: "dig" as ActionId, held: "stone_axe" }, theirs, tells), s = await ready(seed, [a, b]), r = dice(seed * 31); let own = 0, their = r() * 0.2, n = 0, m = 0;
    for (let k = 0; k < 60 * 30; k++) {
      const t = k / 60, target = { ...mine };
      if (k % 12 === 0) { s.tag = "me"; n++; own = (own + 0.07) % 1; s.director.sign(at(mine, own)); } if (k % 3 === 0) { s.tag = "me"; s.director.event(crack(mine, own)); }
      if (t >= their) { their += 0.2 + (r() - 0.5) * 0.06; m++; s.tag = "friend"; s.director.event(crack(theirs, r())); s.director.sign(at(theirs, r())); if (m % 9 === 0) s.director.event(crack(theirs, 0)); }
      s.tag = ""; s.frame(1 / 60, [a, t < late ? { ...b, action: "idle" as ActionId } : b], tells ? { target } as never : {});
    }
    const strokes = s.said.filter((x) => /^m\.rock\.dig/.test(x.id)), swings = s.said.filter((x) => /^t\./.test(x.id)), out = { n, m, mine: strokes.filter((x) => x.tag === "me"), theirs: strokes.filter((x) => x.tag === "friend"), swings, level: loud(s, (x) => x.tag === "me") - loud(s, (x) => x.tag === "friend") }; s.end(); return out;
  };
  it("never take one of yours, from one block away to nine, whether pictures say where somebody looks or not", async () => {
    const G = GROUND;
    for (const tells of [true, false]) for (const [name, me, mine, friend, theirs] of [
      // Shoulder to shoulder at one wall, across a shaft, and a friend who digs behind you.
      ...[1, 2, 3, 4, 6, 9].map((d) => [`beside you, ${d}`, { x: 0.5, z: 0.5 }, { x: 0, y: G + 1, z: -2 }, { x: 0.5 + d, z: 0.5 }, { x: d, y: G + 1, z: -2 }] as const),
      ...[3, 4, 6].map((d) => [`across, ${d}`, { x: 0.5, z: 0.5 }, { x: 0, y: G - 1, z: -1 }, { x: 0.5, z: 0.5 - d }, { x: 0, y: G - 1, z: 1 - d }] as const),
      ...[2, 4, 6].map((d) => [`behind you, ${d}`, { x: 0.5, z: 0.5 }, { x: 0, y: G, z: -2 }, { x: 0.5, z: 0.5 + d }, { x: 0, y: G, z: 2 + d }] as const),
    ]) {
      const { n, m, mine: own, theirs: other, swings, level } = await dig(me, mine, friend, theirs, tells, 5), what = `${name} ${tells}`;
      expect(own.length, what).toBe(n); expect(own.every((x) => x.ok), what).toBe(true); expect(other.length, what).toBeGreaterThan(m * 0.9);
      // Your tool swings in your hand only, and what a friend does lies under it.
      expect(swings.length, what).toBe(n); expect(swings.every((x) => x.tag === "me"), what).toBe(true); expect(level, what).toBeGreaterThan(UNDER);
    }
  });
  it("are known by the arm that is nearest when somebody looks past the block, and by a name whatever the pictures say", async () => {
    // The picture of a friend is behind: for a quarter of a second they stand idle beside a block that already cracks.
    const { n, mine } = await dig({ x: 0.5, z: 0.5 }, { x: 0, y: GROUND + 1, z: -2 }, { x: 4.5, z: 0.5 }, { x: 4, y: GROUND + 1, z: -2 }, true, 9, 0.25); expect(mine.length).toBe(n);
    // With a name on it even a stroke at your own block is theirs, and one of yours is yours although a friend stands nearer.
    const near = facing({ id: 12, x: 1.5, action: "dig" as ActionId }, { x: 1, y: GROUND, z: -1 }, true), me = facing({ action: "dig" as ActionId, held: "stone_pickaxe" }, { x: 1, y: GROUND, z: -1 }, true), s = await ready(3, [me, near]);
    s.director.sign({ type: "digStroke", block: "stone", amount: 0.5, x: 1.5, y: GROUND + 0.5, z: -0.5, by: 12 }); expect(s.names()).toEqual(["m.rock.dig"]); s.said.length = 0; s.director.sign({ type: "digStroke", block: "stone", amount: 0.5, x: 1.5, y: GROUND + 0.5, z: -0.5, by: 1 }); expect(s.names()).toEqual(["m.rock.dig", "t.pickaxe"]); s.end();
  });
});

describe("what happens to a friend", () => {
  const hit = (target: number, x: number) => ({ type: "hit", target, amount: 1, x, y: GROUND + 1, z: 0.5 }) as SimEvent;
  it("takes nothing from what happens to you in the same moment, before it or after it", async () => {
    for (const gap of [0, 1, 6, 11]) for (const first of ["friend", "you"]) {
      const as = [maker(), maker({ id: 12, x: 2.5 }), maker({ id: 13, x: -1.5 })], s = await ready(3, as), blow = (id: number) => { s.tag = id === 1 ? "me" : "friend"; s.director.event(hit(id, id === 1 ? 0.5 : id === 12 ? 2.5 : -1.5)); };
      if (first === "friend") { blow(12); blow(13); } else blow(1);
      for (let i = 0; i < gap; i++) s.frame(1 / 60, as);
      if (first === "friend") blow(1); else { blow(12); blow(13); }
      const mine = s.said.filter((x) => x.tag === "me"), theirs = s.said.filter((x) => x.tag === "friend"), what = `${first} first, ${gap} frames`;
      expect(mine.map((x) => x.id), what).toEqual(["hit", "hurt"]); expect(theirs.map((x) => x.id), what).toEqual(["hit", "hurt", "hit", "hurt"]); expect(s.said.every((x) => x.ok)).toBe(true);
      // Theirs come from where they stand, and lie under yours.
      for (const x of theirs) { expect(x.at).not.toBeNull(); expect(x.gain).toBeLessThan(mine.find((y) => y.id === x.id)!.gain * 0.6); } s.end();
    }
  });
  it("is not yours when their picture is not here yet", async () => {
    const s = await ready(); s.director.event(hit(14, 30)); expect(s.said.filter((x) => x.id === "hurt" && !x.at)).toEqual([]); s.said.length = 0; s.director.event(hit(1, 0.5)); expect(s.names()).toEqual(["hit", "hurt"]); s.end();
  });
  it("lies under your own blow when they strike a creature beside you, and never takes yours", async () => {
    const ox = maker({ id: 200, kind: "zombie" as CreatureKind, x: 2.5 }), other = maker({ id: 201, kind: "zombie" as CreatureKind, x: -1.5 }), strikes = (o: Partial<Actor>) => maker({ ...o, action: "strike" as ActionId }), get = async (as: Actor[], targets: number[]) => { const s = await ready(3, as); for (const t of targets) s.director.event(hit(t, t === 200 ? 2.5 : -1.5)); const out = s.said.filter((x) => x.id === "hit"); s.end(); return out; };
    const [own] = await get([strikes({}), ox, other], [200]), [friend] = await get([maker(), strikes({ id: 12, x: 1.5 }), ox, other], [200]); expect(db(friend.gain)).toBeLessThan(db(own.gain) - UNDER + 0.5);
    // Two creatures are hit at once: both are heard.
    expect((await get([strikes({}), strikes({ id: 12, x: -0.5 }), ox, other], [201, 200])).length).toBe(2);
  });
  it("has a key of its own: a strike and a plunge of theirs leave yours whole", async () => {
    const idle = [maker(), maker({ id: 12, x: 2.5 })];
    for (const both of [true, false]) {
      const s = await ready(3, idle), strike = (a: Actor) => ({ ...a, action: "strike" as ActionId, actionTime: 0 });
      // A bare hand sounds the same, whoever swings it.
      s.frame(1 / 60, [both ? strike(idle[0]) : idle[0], strike(idle[1])]); if (!both) s.frame(1 / 60, idle.map(strike)); const all = s.said.filter((x) => x.id === "swing.hand"), mine = all.filter((x) => !x.at), theirs = all.filter((x) => x.at);
      expect(mine.length).toBe(1); expect(theirs.length).toBe(1); expect(theirs[0].gain).toBeLessThan(mine[0].gain * 0.6); s.end();
    }
    for (const first of [12, 1]) {
      const at = (id: number, more: Partial<Actor> = {}) => maker({ id, x: id === 1 ? 0.5 : 2.5, y: GROUND + 0.2, z: 42.5, vy: -11, action: "fall" as ActionId, ...more }), as = [at(1), at(12)], cam = { camera: { x: 0.5, y: GROUND + 1.7, z: 42.5, yaw: 0 } }, s = new Stand(familyAt, dice(4)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, as.map((a) => ({ ...a, y: a.y + 9 })), cam); await s.idle(); s.frame(1 / 60, as, cam); s.said.length = 0;
      for (const id of [first, 13 - first]) { s.tag = id === 1 ? "me" : "friend"; s.director.event({ type: "splash", x: id === 1 ? 0.5 : 2.5, y: GROUND + 0.8, z: 42.5, strength: 0.8 } as SimEvent); }
      const mine = s.said.filter((x) => x.tag === "me"), theirs = s.said.filter((x) => x.tag === "friend"); expect(mine.map((x) => x.id)).toEqual(["splash"]); expect(theirs.map((x) => x.id)).toEqual(["splash"]); expect(theirs[0].gain).toBeLessThan(mine[0].gain * 0.6); s.end();
    }
  });
  it("is theirs by name when a friend falls into the water right where you do, and their picture is still on its way", async () => {
    const falls = (id: number, x: number) => maker({ id, x, y: GROUND + 0.2, z: 42.5, vy: -11, action: "fall" as ActionId }), as = [falls(1, 0.5), falls(12, 4.5)], cam = { camera: { x: 0.5, y: GROUND + 1.7, z: 42.5, yaw: 0 } };
    const s = new Stand(familyAt, dice(4)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(1 / 60, as, cam); s.said.length = 0;
    const splash = (more: object) => s.director.event({ type: "splash", x: 1, y: GROUND + 0.8, z: 42.5, strength: 0.8, ...more } as SimEvent);
    s.tag = "friend"; splash({ by: 12 }); s.tag = "me"; splash({ x: 0.5 });
    const of = (tag: string) => s.said.filter((x) => x.tag === tag && x.id === "splash"); expect([of("me").length, of("friend").length]).toEqual([1, 1]); expect(of("friend")[0].gain).toBeLessThan(of("me")[0].gain * 0.6); s.end();
  });
  it("is heard when the block they break beside water has become water before the room tells it", async () => {
    const friend = maker({ id: 12, x: 3.5, action: "dig" as ActionId }), s = await ready(3, [maker(), friend]), edit = (before: number, state: number, x: number): SimEvent => ({ type: "blockChanged", edit: { x, y: GROUND, z: 0, before, state }, by: 0 }), rock = makeState(BLOCK.stone), water = makeState(BLOCK.water);
    s.director.event(edit(rock, water, 4)); s.frame(1 / 60, [maker(), friend]); expect(s.said.map((x) => x.id.replace(/\.\d+$/, ""))).toEqual(["m.rock.break"]); expect(db(s.said[0].gain)).toBeLessThan(-UNDER + 0.1); expect(s.said[0].weight).toBe(0);
    // Water that comes, moves or goes by itself says nothing, and neither does a plant that it takes along.
    s.said.length = 0; for (const [before, state] of [[0, water], [water, makeState(BLOCK.water, 1)], [water, 0], [makeState(BLOCK.sugar_cane), water]]) { s.director.event(edit(before, state, 4)); s.frame(0.3, [maker(), friend]); } expect(s.names()).toEqual([]); s.end();
  });
  it("never begins your own stroke anew: a friend who stops digging says nothing about you", async () => {
    const s = await ready(3, [maker(), maker({ id: 12, x: 4.5, action: "dig" as ActionId })]), crack = (x: number, amount: number) => ({ type: "digProgress", x, y: GROUND, z: 0, amount }) as SimEvent;
    // Without signs, as in a film: your own cracks come twenty times a second and sound four times.
    for (let i = 0; i < 120; i++) { s.tag = "me"; if (i % 3 === 0) s.director.event(crack(1, 0.4)); s.tag = "friend"; if (i % 9 === 4) s.director.event(crack(5, 0)); s.frame(1 / 60, [maker({ action: "dig" as ActionId }), maker({ id: 12, x: 4.5, action: "dig" as ActionId })]); }
    expect(s.said.filter((x) => /\.dig/.test(x.id)).length).toBeLessThanOrEqual(8); s.end();
  });
});

type Kind = "walk" | "dig" | "build" | "break" | "row";
const PACE: Record<Kind, number> = { walk: 0.37, dig: 0.2, build: 0.4, break: 0.4, row: 1 / 12 };
/** You do `mine` for fifteen seconds and `n` friends around you do `theirs`. What friends do comes up to `late` seconds late, and with `hold` in bunches that far apart. */
async function company(mine: Kind[], theirs: Kind[], n: number, radius: number, seed: number, late = 0, hold = 0) {
  const r = dice(seed * 77 + 1), as = [maker({ action: (mine.includes("dig") ? "dig" : "idle") as ActionId, held: "stone_pickaxe" }), ...Array.from({ length: n }, (_, i) => maker({ id: 11 + i, x: 0.5 + Math.cos((i * 6.283) / n) * radius, z: 0.5 + Math.sin((i * 6.283) / n) * radius }))], s = await ready(seed, as), stone = makeState(BLOCK.stone_bricks); let all = 0, gate = 0; s.t = 0;
  const act = (kind: Kind, x: number, z: number, by: number) => {
    const sign = (type: string, more: object) => { s.director.sign({ type, block: "stone", x, y: GROUND, z, ...more, ...(by === 1 ? {} : { by }) } as SharedCue); };
    if (kind === "walk") sign("footfall", {}); else if (kind === "dig") sign("digStroke", { amount: r() }); else s.director.event({ type: "blockChanged", edit: { x: Math.floor(x), y: GROUND, z: Math.floor(z), state: kind === "break" ? 0 : stone, before: kind === "break" ? stone : 0 }, by } as SimEvent);
  };
  const jobs = [...mine.map((k) => ({ k, by: 1, next: r() * 0.2, x: 1.2, z: 0.5, on: [] as number[] })), ...as.slice(1).map((a, i) => ({ k: theirs[i % theirs.length], by: a.id, next: r() * 0.4, x: a.x, z: a.z, on: [] as number[] }))];
  for (let k = 0; k < 900; k++) {
    const t = k / 60, open = !hold || t >= gate; if (hold && open) gate = t + hold * (0.8 + r() * 0.4);
    for (const j of jobs) { while (t >= j.next) { j.next += PACE[j.k] * (j.k === "row" ? 1 : 0.85 + r() * 0.3); if (j.by === 1) all++; j.on.push(j.by === 1 ? t : t + late * r()); } s.tag = j.by === 1 ? "me" : "friend"; if (j.by === 1 || open) j.on = j.on.filter((due) => t < due || act(j.k, j.x, j.z, j.by)); }
    s.tag = ""; s.frame(1 / 60, as);
  }
  const me = (x: Said) => x.tag === "me", friend = (x: Said) => x.tag === "friend", moment = (which: (x: Said) => boolean) => loudness(s.mix(which), 24000), said = [...s.said];
  const out = { average: loud(s, me) - loud(s, friend), moment: moment(me) - moment(friend), all, own: said.filter((x) => me(x) && x.ok && !/^t\./.test(x.id)).length, friends: said.filter(friend) }; s.end(); return out;
}

describe("walkers, diggers and builders together", () => {
  it("are one company: beside you they stay under what you do, and every sound of yours is heard", async () => {
    for (const radius of [1.5, 2]) for (const [mine, theirs, n] of [
      [["walk", "dig", "build"], ["walk", "dig", "build", "break"], 8], [["walk", "dig", "build"], ["walk", "dig", "build"], 3], [["dig"], ["walk", "dig", "build", "break"], 8],
      [["walk"], ["walk"], 8], [["dig"], ["dig"], 8], [["build"], ["build"], 8], [["build"], ["build"], 1], [["walk"], ["walk"], 1],
    ] as [Kind[], Kind[], number][]) for (const seed of [1, 2]) {
      const { average, moment, all, own, friends } = await company(mine, theirs, n, radius, seed), what = `${mine} beside ${n} who ${theirs}, ${radius}`;
      expect(own, what).toBe(all); expect(average, what).toBeGreaterThan(5); expect(moment, what).toBeGreaterThan(4); expect(friends.length / 15, what).toBeGreaterThan(n > 1 ? 4 : 2); expect(friends.length / 15, what).toBeLessThan(11);
    }
  });
  it("count together: a pick beside a hammer makes both softer, and one alone is not softened at all", () => {
    const c = new Crowd(), one = new Crowd(); let both = 0, single = 0;
    for (let t = 0; t < 6; t += 0.2) { c.hears(12, 1, t, LEVEL.dig); both = c.hears(13, 1, t + 0.1, LEVEL.dig) ?? both; single = one.hears(13, 1, t + 0.1, LEVEL.dig)!; }
    expect(single).toBeCloseTo(-UNDER, 6); expect(both).toBeLessThan(-UNDER - 2.5); expect(both).toBeGreaterThan(-UNDER - 4);
  });
});

describe("a row that a friend draws", () => {
  it("lies clearly under your own, however the line shakes and bunches it, and does not begin again with every bunch", async () => {
    for (const [n, late, hold] of [[1, 0, 0], [1, 0.06, 0], [1, 0.12, 0], [1, 0, 0.15], [1, 0, 0.2], [1, 0.06, 0.25], [1, 0, 0.35], [3, 0.06, 0], [3, 0, 0.2]]) for (const seed of [1, 2]) {
      const { average, moment, all, own, friends } = await company(["row"], ["row"], n, 2, seed, late, hold), what = `${n} rows, ${late} late, bunches of ${hold}`;
      expect(own, what).toBe(all); expect(average, what).toBeGreaterThan(6); expect(moment, what).toBeGreaterThan(3.5);
      // Where the first blocks are held back for long, nobody can know yet that it is a row: that takes three of them. After that it goes on, whatever happens.
      expect(friends.filter((x) => /\.place/.test(x.id)).length, what).toBeLessThanOrEqual(late > 0.06 || hold ? n * 3 : n);
      // One friend: about six light sounds a second, evenly, whatever came when.
      if (n > 1) continue; const row = friends.filter((x) => /\.row/.test(x.id)); expect(row.length, what).toBeGreaterThan(75); for (let i = 1; i < row.length; i++) expect(row[i].when - row[i - 1].when, what).toBeGreaterThan(0.149);
    }
  });
  it("is not made up from blocks that a friend sets down one by one, even if two of them come together", async () => {
    const { friends } = await company(["walk"], ["build"], 1, 2, 5, 0.06), light = friends.filter((x) => /\.row/.test(x.id)).length; expect(light).toBe(0); expect(friends.length).toBeGreaterThan(30);
  });
});

describe("a block that no hand has drawn", () => {
  const put = (s: Stand, x: number, about?: { row?: boolean }) => { s.director.event({ type: "blockChanged", edit: { x, y: GROUND, z: 2, state: makeState(BLOCK.stone_bricks), before: 0 }, by: 1 } as SimEvent, about); };
  it("belongs to no row when it says so: crumbs of a film fall with their whole sound and leave the row of the hand alone", async () => {
    const s = await ready(); for (let i = 0; i < 5; i++) { put(s, i, { row: false }); for (let k = 0; k < 6; k++) s.frame(1 / 60); } expect(s.names()).toEqual(Array.from({ length: 5 }, () => "m.rock.place"));
    // Without a word they are a row, as before.
    for (let k = 0; k < 40; k++) s.frame(1 / 60); s.said.length = 0; for (let i = 0; i < 5; i++) { put(s, i); for (let k = 0; k < 5; k++) s.frame(1 / 60); } expect(s.names().slice(1).every((x) => x === "m.rock.row")).toBe(true);
    // A crumb in the middle of a row changes nothing about it, and one just before it does not make its first block light.
    for (let k = 0; k < 40; k++) s.frame(1 / 60); s.said.length = 0; put(s, 9, { row: false }); for (let k = 0; k < 4; k++) s.frame(1 / 60); for (let i = 0; i < 6; i++) { put(s, i); s.frame(1 / 60); if (i === 3) { s.tag = "crumb"; put(s, 12, { row: false }); s.tag = ""; } for (let k = 0; k < 4; k++) s.frame(1 / 60); }
    expect(s.said.filter((x) => !x.tag).map((x) => bare(x.id))).toEqual(["m.rock.place", "m.rock.place", ...Array.from({ length: 5 }, () => "m.rock.row")]); expect(s.said.filter((x) => x.tag).map((x) => bare(x.id))).toEqual(["m.rock.place"]); s.end();
  });
});

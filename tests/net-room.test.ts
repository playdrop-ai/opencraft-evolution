/** Real clients over real sockets against the bundled room, running in its own process under the host's limits. */
import { SLOT } from "../src/contract";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../src/content/blocks";
import { TogetherError } from "../src/net";
import { CLIENT_RATE } from "../src/net/limits";
import { Bot, Line, sleep, stopwatch, startServer, until, type LocalServer } from "../server/testing/bots";

let server: LocalServer;
const bots: Bot[] = [], lines: Line[] = [];
type JoinArgs = Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never;
const joinBy = async (url: string, ...a: JoinArgs): Promise<Bot> => { const b = await Bot.join(url, ...a); bots.push(b); return b; };
const join = (...a: JoinArgs): Promise<Bot> => joinBy(server.url, ...a);
const line = async (delay = 0): Promise<Line> => { const l = await Line.open(server.url, delay); lines.push(l); return l; };
const seed = 42;
const journey = { create: { seed, mode: "journey" as const, name: "Test" } }, workshop = { create: { seed, mode: "workshop" as const, name: "Test" } };

beforeAll(async () => { server = await startServer(0); }, 300_000);
afterEach(async () => { await Promise.all(bots.splice(0).map((b) => b.leave())); for (const l of lines.splice(0)) l.close(); });
afterAll(async () => {
  await server.stop();
  // Anything the room could not handle is written here, so a quiet log is part of the result.
  expect(server.log.filter((l) => /\[world\] (warn|error)|exception|rejection/i.test(l))).toEqual([]);
});

const hashes = (list: Bot[]) => new Set(list.map((b) => b.world.hash()));
const settled = (list: Bot[], ms = 8000) => until("all worlds to agree", () => hashes(list).size === 1 && list.every((b) => b.sim.ledger.guessing === 0), ms);
const count = (b: Bot, item: string) => b.sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
const quiet = (list: Bot[]) => { for (const b of list) { b.plan = null; b.hold({ moveX: 0, moveZ: 0, primary: false, secondary: false, jump: false, sprint: false, crouch: false }); } };

/** Looks at a box within reach and touches it. */
async function open(b: Bot, at: { x: number; y: number; z: number }): Promise<void> {
  const p = b.sim.player, dx = at.x + 0.5 - p.x, dz = at.z + 0.5 - p.z;
  b.hold({ yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(at.y + 0.45 - p.y - 1.62, Math.hypot(dx, dz)), secondary: true });
  await until(`${b.name} to look inside`, () => b.sim.open?.x === at.x && b.sim.open.z === at.z);
  b.hold({ secondary: false }); await sleep(400);
}

describe("two makers", () => {
  // That none of them is ever put right is told in net-pace.test.ts: when a page stands still for almost a second here, the room goes on
  // without that player and puts them right once, as it should.
  it("dig at the same time, gather what they dug and end up with the same land", async () => {
    const code = Bot.code(), ann = await join("Ann", code, journey), bo = await join("Bo", code);
    await until("both to see each other", () => ann.sim.others().length === 1 && bo.sim.others().length === 1);
    expect(ann.play.crew.map((c) => c.name)).toEqual(["Ann", "Bo"]);
    expect(ann.sim.others()[0].name).toBe("Bo");
    for (const b of [ann, bo]) b.hold({ pitch: -1.5, primary: true });
    // One of them may stand on a stone of the old path, which gives nothing to a bare hand: they dig on until each has found something below it.
    await until("some digging, and finds for both", () => [ann, bo].every((b) => b.world.edits.size >= 6 && b.sim.player.slots.some(Boolean)), 60000);
    quiet([ann, bo]);
    await settled([ann, bo]);
    // What each end holds is what the room says it holds: a newcomer in the same seat would be told the same.
    expect(Object.keys(ann.sim.stats.found).length).toBeGreaterThan(0);
  }, 300_000);

  it("share a chest without making or losing anything", async () => {
    const code = Bot.code(), ann = await join("Ann", code, workshop), bo = await join("Bo", code);
    ann.commands.push({ type: "take", item: "chest", count: 1 });
    await sleep(200);
    ann.hold({ pitch: -0.8, secondary: true });
    await until("the chest to stand", () => ann.sim.stats.placedOf.chest === 1);
    quiet([ann]);
    await settled([ann, bo]);
    const e = ann.world.edits.list().find((c) => c.state % 1024 === BLOCK.chest)!, at = { x: e.cx * 16 + (e.index & 15), y: e.index >> 8, z: e.cz * 16 + ((e.index >> 4) & 15) }, id = `${at.x},${at.y},${at.z}`;
    ann.commands.push({ type: "take", item: "sandstone", count: 40 });
    await until("tiles", () => count(ann, "sandstone") === 40);
    // Each opens it with a touch of their own, and what one puts in the other sees.
    for (const b of [ann, bo]) await open(b, at);
    const from = ann.sim.player.slots.findIndex((s) => s?.item === "sandstone");
    ann.commands.push({ type: "moveStack", from, to: SLOT.box, count: 40 });
    await sleep(500);
    expect(count(ann, "sandstone")).toBe(0);
    await until("Bo to see it too", () => bo.sim.openBox()?.[0]?.count === 40);
    // Both reach for the whole stack in the same moment.
    ann.commands.push({ type: "moveStack", from: SLOT.box, to: 20, count: 40 });
    bo.commands.push({ type: "moveStack", from: SLOT.box, to: 20, count: 40 });
    await sleep(800);
    expect(count(ann, "sandstone") + count(bo, "sandstone")).toBe(40);
    await until("both to see it empty", () => [ann, bo].every((b) => b.sim.openBox()?.every((s) => !s)));
  }, 300_000);
});

describe("the browser's own world", () => {
  it("plays along with a headless one, digging, building and catching up after a break", async () => {
    const code = Bot.code(), cable = await line(30), ann = await join("Ann", code, workshop), bo = await joinBy(cable.url, "Bo", code, { makeWorld: Bot.browserWorld });
    await until("the ground to stream in", () => bo.world.isLoaded(bo.sim.player.x, bo.sim.player.z) && ann.sim.others().length === 1);
    // They work by the ticks they have really played: how many fit into a second of the clock is for the machine to say.
    const played = new Map<Bot, number>(), work = (ticks: number) => { const from = [ann, bo].map((b) => played.get(b) ?? 0); return until(`${ticks} ticks of work`, () => [ann, bo].every((b, i) => (played.get(b) ?? 0) - from[i] >= ticks), 60_000); };
    for (const b of [ann, bo]) { b.commands.push({ type: "take", item: "stone_bricks", count: 50 }); let n = 0; b.plan = () => { n++; played.set(b, n); b.hold({ yaw: n * 0.02, pitch: -1, moveZ: n % 100 < 50 ? 1 : 0, primary: n % 120 < 50, secondary: n % 120 > 60 }); }; }
    await work(180);
    cable.cut(800);
    await until("the break to be noticed", () => bo.statuses.includes("reconnecting"));
    await until("Bo to be back", () => bo.play.status === "playing", 20_000);
    await work(200);
    await until("a good deal of land to have changed", () => ann.world.edits.size > 15, 30_000);
    quiet([ann, bo]);
    await settled([ann, bo]);
    const p = bo.sim.player;
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) for (let y = 40; y < 70; y++) {
      const c = [Math.floor(p.x) + x, y, Math.floor(p.z) + z] as const;
      if (bo.world.isLoaded(c[0], c[2]) && ann.world.isLoaded(c[0], c[2]) && bo.world.get(...c) !== ann.world.get(...c)) throw new Error(`the two differ at ${c}`);
    }
  }, 300_000);
});

describe("eight makers", () => {
  it("build and dig all over each other and still agree on every block", async () => {
    const code = Bot.code(), all = [await join("M0", code, workshop)];
    all.push(...await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => join(`M${i}`, code))));
    await until("everyone to be here", () => all.every((b) => b.sim.others().length === 7), 15000);
    await expect(Bot.join(server.url, "Ninth", code)).rejects.toMatchObject({ why: "room_full" });

    const items = ["sandstone", "stone_bricks", "dirt", "chest"];
    all.forEach((b, i) => {
      b.commands.push({ type: "take", item: items[i % 4], count: 50 });
      let n = i * 97;
      // Everyone circles the same few blocks of ground, half of them building while the other half digs.
      b.plan = () => {
        n++;
        const phase = Math.floor(n / 45) % 2 === i % 2;
        b.hold({ yaw: n * 0.021 + i, pitch: -0.9 - 0.4 * Math.sin(n * 0.03), moveZ: n % 160 < 90 ? 1 : 0, jump: n % 70 < 6, primary: phase, secondary: !phase });
      };
    });
    await sleep(9000);
    await until("a good deal of land to have changed", () => all[0].world.edits.size > 60, 60_000);
    quiet(all);
    await settled(all);

    const worst = Math.max(...all.map((b) => b.busiest)), largest = Math.max(...all.map((b) => b.traffic.largest)), off = Math.max(...all.map((b) => b.sim.corrections.largest));
    console.log(`eight makers: ${all[0].world.edits.size} edits, at most ${worst} messages in a second, largest frame ${largest} bytes, corrections ${all.map((b) => b.sim.corrections.count).join("/")} up to ${off.toFixed(2)} blocks, refused guesses ${all.map((b) => b.sim.corrections.refused).join("/")}`);
    expect(worst).toBeLessThanOrEqual(CLIENT_RATE);
    expect(largest).toBeLessThan(4096);

    // One leaves, and somebody who was never here gets the room's own copy: it is the same land.
    const left = all.pop()!; bots.splice(bots.indexOf(left), 1); await left.leave();
    const late = await join("Late", code);
    await settled([...all, late]);
    expect(late.world.hash()).toBe(all[0].world.hash());
  }, 300_000);
});

describe("a broken line", () => {
  it("keeps the place, the pack and the land", async () => {
    const code = Bot.code(), cable = await line(), ann = await join("Ann", code, workshop), bo = await joinBy(cable.url, "Bo", code);
    await until("both", () => ann.sim.others().length === 1);
    bo.commands.push({ type: "take", item: "poppy", count: 7 }, { type: "take", item: "sandstone", count: 9 });
    ann.commands.push({ type: "take", item: "stone_bricks", count: 50 });
    await until("a full hand", () => count(bo, "poppy") === 7 && count(bo, "sandstone") === 9);
    await sleep(1500);
    const you = bo.play.you, pack = JSON.stringify(bo.sim.player.slots);
    cable.cut(1500);
    await until("the break to be noticed", () => bo.statuses.includes("reconnecting"));
    await until("the others to be told", () => ann.play.crew.some((c) => c.id === you && c.away));
    ann.hold({ pitch: -1.1, secondary: true, yaw: 1 });
    await until("work while Bo is away", () => ann.world.edits.size > 0);
    await until("Bo to be back", () => bo.play.status === "playing", 15000);
    await sleep(600);
    quiet([ann]);
    await settled([ann, bo]);
    expect(bo.play.you).toBe(you);
    expect(JSON.stringify(bo.sim.player.slots)).toBe(pack);
    expect(ann.play.crew.every((c) => !c.away)).toBe(true);
    // And its hands work again.
    const n = bo.world.edits.size;
    bo.hold({ pitch: -1.2, primary: true, yaw: 2 });
    await until("Bo to dig again", () => ann.world.edits.size > n || bo.world.edits.size > n);
    quiet([bo]);
    await settled([ann, bo]);
  }, 300_000);
});

describe("coming and going on a bad day", () => {
  it("gives a reloaded page its place back", async () => {
    const code = Bot.code(), cable = await line(), ann = await join("Ann", code, workshop);
    let kept: string | null = null;
    const tokens = { read: () => kept, write: (v: string) => { kept = v; }, clear: () => { kept = null; } };
    const tab = await joinBy(cable.url, "Bo", code, { tokens });
    await until("both", () => ann.sim.others().length === 1);
    const you = tab.play.you, ticket = kept!;
    cable.close();                                                           // the old page is gone and cannot come back
    await until("the place to be held", () => ann.play.crew.some((c) => c.id === you && c.away));
    kept = ticket;
    const again = await join("Bo", code, { tokens: { ...tokens, read: () => ticket } });
    expect(again.play.you).toBe(you);
    expect(ann.play.crew.length).toBe(2);
    await until("Ann to be told", () => ann.play.crew.every((c) => !c.away));
  }, 300_000);

  it("can leave while the line is down", async () => {
    const code = Bot.code(), cable = await line(), ann = await join("Ann", code, workshop), bo = await joinBy(cable.url, "Bo", code);
    await sleep(1200);
    cable.cut(60000);
    await until("the break to be noticed", () => bo.statuses.includes("reconnecting"));
    const watch = stopwatch();
    await bo.play.leave();
    expect(watch.stop()).toBeLessThan(2000);
    expect(bo.play.status).toBe("closed");
    expect(ann.play.status).toBe("playing");
  }, 300_000);

  it("fetches the land again when a message arrives damaged", async () => {
    const code = Bot.code(), ann = await join("Ann", code, workshop), bo = await join("Bo", code), error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sleep(1200);
    vi.spyOn(bo.sim, "takeEdits").mockImplementationOnce(() => { throw new Error("cut short"); });
    ann.commands.push({ type: "take", item: "dirt", count: 5 });
    let yaw = 0;
    ann.plan = () => ann.hold({ yaw: (yaw += 0.02), pitch: -1, secondary: ann.world.edits.size === 0 });
    await until("a new start", () => bo.statuses.includes("reconnecting"));
    await until("Bo to be back", () => bo.play.status === "playing");
    quiet([ann]);
    await settled([ann, bo]);
    expect(ann.world.edits.size).toBeGreaterThan(0);
    expect(error).toHaveBeenCalled();
    vi.restoreAllMocks();
  }, 300_000);
});

describe("a client that does not play fair", () => {
  it("cannot place what it does not have, and its own picture is put right", async () => {
    const code = Bot.code(), ann = await join("Ann", code, journey), eve = await join("Eve", code);
    await until("both", () => ann.sim.others().length === 1);
    // A held button lays one block and then follows the view, so she presses again and again. She turns as she does: where the land
    // rises right before her, the only free side of a block is the one she stands at, and there her own game already says no.
    let n = 0;
    eve.plan = () => { n++; eve.sim.player.slots[0] = { item: "sandstone", count: 50 }; eve.hold({ yaw: Math.floor(n / 16) * 1.3, pitch: -1.0, secondary: n % 16 < 8 }); };
    await until("the room to refuse", () => eve.sim.corrections.refused > 2);
    quiet([eve]);
    await settled([ann, eve]);
    expect(ann.world.edits.list().some((e) => e.state % 1024 === BLOCK.sandstone)).toBe(false);
    await until("the pack to be put right", () => count(eve, "sandstone") === 0);
  }, 300_000);

  it("is cut off for sending nonsense, and nobody else notices", async () => {
    const code = Bot.code(), ann = await join("Ann", code, journey), eve = await join("Eve", code);
    await until("both", () => ann.sim.others().length === 1);
    for (let i = 0; i < 8; i++) { eve.link!.sendBytes("in", new Uint8Array([255, 255, 255, 255, 255, 9, i])); eve.link!.send("ping", { kind: "here", x: 1e9, y: 3, z: 0 }); }
    await until("the room to hang up", () => eve.play.status === "closed");
    expect(eve.play.why).toBe("bad_request");
    await sleep(300);
    expect(ann.play.status).toBe("playing");
    expect(ann.play.crew.length).toBe(1);
  }, 300_000);

  it("finds no world behind a wrong code", async () => {
    await expect(Bot.join(server.url, "Lost", Bot.code())).rejects.toBeInstanceOf(TogetherError);
    await expect(Bot.join(server.url, "Lost", Bot.code())).rejects.toMatchObject({ why: "world_not_found" });
  });
});

describe("a slow line", () => {
  // That the guesses are right every single time is told in net-pace.test.ts, where no page ever stands still.
  it("lets one dig, build and walk without waiting for the room", async () => {
    const code = Bot.code(), slow = await line(70), ann = await join("Ann", code, workshop), bo = await joinBy(slow.url, "Bo", code);
    await until("both", () => ann.sim.others().length === 1);
    bo.commands.push({ type: "take", item: "dirt", count: 50 });
    await sleep(700);
    let n = 0;
    bo.plan = () => { n++; bo.hold({ yaw: n * 0.02, pitch: -1.1, moveZ: 1, sprint: n % 200 < 60, jump: n % 90 < 5, primary: n % 120 < 50, secondary: n % 120 > 60 }); };
    const size = bo.world.edits.size;
    await until("a block to change here before the room can have answered", () => bo.world.edits.size > size && bo.sim.ledger.guessing > 0);
    const from = n;
    await until("five seconds of work", () => n - from >= 300 && bo.world.edits.size > size + 8, 60_000);
    quiet([bo]);
    await settled([ann, bo]);
    console.log(`140 ms round trip: ${bo.world.edits.size} edits, ${bo.sim.corrections.count} corrections up to ${bo.sim.corrections.largest.toFixed(3)} blocks, ${bo.sim.corrections.refused} refused`);
  }, 300_000);
});

describe("company", () => {
  it("goes on when the founder leaves, and the door key passes on and comes back", async () => {
    const code = Bot.code(), ann = await join("Ann", code, workshop), bo = await join("Bo", code), cy = await join("Cy", code);
    await until("everyone", () => ann.play.crew.length === 3);
    expect(ann.play.keeper).toBe(true);
    ann.commands.push({ type: "take", item: "poppy", count: 3 });
    ann.hold({ pitch: -1.5, primary: true });
    await until("a hole", () => bo.world.edits.size >= 2, 15000);
    await ann.leave(); bots.splice(bots.indexOf(ann), 1);
    await until("Bo to hold the key", () => bo.play.keeper && bo.play.crew.length === 2);
    expect(bo.play.lock(true)).toBe(true);
    await until("the lock", () => cy.play.info.locked);
    await expect(Bot.join(server.url, "Dan", code)).rejects.toMatchObject({ why: "world_locked" });
    const again = await join("Ann", code);
    await until("the key to come back", () => again.play.keeper && !bo.play.keeper);
    await settled([again, bo, cy]);
    expect(count(again, "poppy")).toBe(3);
  }, 300_000);

  it("may have five worlds each, is told which, and can delete one", async () => {
    const codes: string[] = [];
    for (let i = 0; i < 5; i++) { const code = Bot.code(), b = await join("Ann", code, { ...journey, id: "collector" }); codes.push(code); await b.leave(); bots.splice(bots.indexOf(b), 1); }
    await expect(Bot.join(server.url, "Ann", Bot.code(), { ...journey, id: "collector" })).rejects.toMatchObject({ why: "too_many_worlds", worlds: codes });
    const ann = await join("Ann", codes[0], { id: "collector" }), bo = await join("Bo", codes[0]);
    expect(bo.play.removeWorld()).toBe(false);
    expect(ann.play.removeWorld()).toBe(true);
    await until("everyone to be told", () => [ann, bo].every((b) => b.play.status === "closed"));
    expect(bo.play.why).toBe("world_removed");
    await join("Ann", Bot.code(), { ...journey, id: "collector" });
    await expect(Bot.join(server.url, "Bo", codes[0])).rejects.toMatchObject({ why: "world_removed" });
  }, 300_000);

  it("waves, points and lets the newest device of one person win", async () => {
    const code = Bot.code(), ann = await join("Ann", code, journey), bo = await join("Bo", code), heard: string[] = [];
    await until("both", () => ann.sim.others().length === 1);
    bo.play.on("emote", (n) => heard.push(`emote ${n.id} ${n.from === ann.play.you}`));
    bo.play.on("ping", (n) => heard.push(`ping ${n.kind}`));
    const p = ann.sim.player;
    expect(ann.play.emote("hail")).toBe(true);
    expect(ann.play.ping("look", p.x + 5, p.y, p.z)).toBe(true);
    expect(ann.play.ping("look", p.x + 500, p.y, p.z)).toBe(false);
    await until("the news", () => heard.length === 2);
    expect(heard).toEqual(["emote hail true", "ping look"]);
    const second = await join("Bo", code);
    await until("the old device to stop", () => bo.play.status === "closed");
    expect(bo.play.why).toBe("replaced");
    expect(second.play.you).toBe(bo.play.you);
    expect(ann.play.crew.length).toBe(2);
  }, 300_000);
});

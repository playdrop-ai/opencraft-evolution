/** What a friend's line has to carry: messages and bytes a second for each player, on a quiet day and in the deep storm. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { MOST, makeState } from "../src/contract";
import { deepLamp } from "../src/sim/ring";
import { WAYLAMP_LIT } from "../src/sim/variants";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { Bot, Line, sleep, until } from "../server/testing/bots";
import { fighter, goBelow, memberOf } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

let host: Host;
const bots: Bot[] = [], lines: Line[] = [];
beforeAll(async () => { const store = new MemoryStore(100); host = await openHost(0, async () => store); });
afterEach(async () => { await Promise.all(bots.splice(0).map((b) => b.leave())); for (const l of lines.splice(0)) l.close(); });
afterAll(async () => { await host.stop(); });

/** Three makers in a new world, each on a line of their own that counts what it carries. */
async function three() {
  const code = Bot.code();
  for (const name of ["Ann", "Bo", "Cleo"]) {
    const line = await Line.open(host.url, 25); lines.push(line);
    bots.push(await Bot.join(line.url, name, code, bots.length ? {} : { create: { seed: 42, mode: "journey", name: "Traffic" } }));
  }
  const room = WorldRoom.open.get(code)!;
  return { room, sim: room.sim };
}
/** Messages and bytes per second and player over some seconds, and what kinds of message there were. */
async function measure(room: WorldRoom, seconds: number) {
  const kinds: Record<string, number> = {}, undo: (() => void)[] = [];
  for (const s of room.seats) {
    const c = s.client, send = c.send, bytes = c.sendBytes;
    const count = (type: unknown) => { kinds[String(type)] = (kinds[String(type)] ?? 0) + 1; };
    c.send = function (this: typeof c, type: never, ...a: never[]) { count(type); return (send as (...x: unknown[]) => void).call(this, type, ...a); } as typeof c.send;
    c.sendBytes = function (this: typeof c, type: never, ...a: never[]) { count(type); return (bytes as (...x: unknown[]) => void).call(this, type, ...a); } as typeof c.sendBytes;
    undo.push(() => { c.send = send; c.sendBytes = bytes; });
  }
  const from = lines.map((l) => ({ ...l.carried })), up = bots.map((b) => b.traffic.times.length), t = performance.now();
  await sleep(seconds * 1000);
  const secs = (performance.now() - t) / 1000, per = (n: number) => Math.round(n / secs / bots.length * 10) / 10;
  for (const f of undo) f();
  const total = (side: "up" | "down") => per(lines.reduce((n, l, i) => n + l.carried[side] - from[i][side], 0));
  return {
    down: { messages: per(Object.values(kinds).reduce((a, b) => a + b, 0)), bytes: total("down") }, up: { messages: per(bots.reduce((n, b, i) => n + b.traffic.times.length - up[i], 0)), bytes: total("up") },
    kinds: Object.fromEntries(Object.entries(kinds).map(([k, n]) => [k, per(n)])),
  };
}

describe("the line of each of three friends", () => {
  it("shows friends an arrow flying along its track and leaves ordinary stacks alone", async () => {
    const { room, sim } = await three(), ann = memberOf(room, "Ann"), p = ann.maker;
    sim.toss("arrow", 1, p.x + 4, p.y + 1, p.z, false);
    sim.addShot({ from: ann.id, item: "arrow", x: p.x, y: p.y + 10, z: p.z,
      vx: 5, vy: 6, vz: -6, weight: 1, damage: 1, light: false });
    const id = sim.shots[sim.shots.length - 1].id;
    await until("the flight and the pickup to appear separately", () => bots.slice(1).every((b) => {
      const drops = b.sim.view(.5).drops;
      const flight = drops.find((d) => d.id === id)?.flight;
      return flight && flight[0] > 0 && flight[2] < 0 &&
        drops.some((d) => d.id !== id && d.item === "arrow" && !d.flight && d.count === 1);
    }));
    expect(bots[0].sim.view(.5).drops.some((d) => d.id === id)).toBe(false);
  });

  it("carries little on a quiet day at the camp", async () => {
    const { room, sim } = await three();
    sim.dayTick = 3000;
    await sleep(2500);
    bots.forEach((b, i) => { let t = 0; b.plan = () => { t++; b.hold({ moveZ: t % 200 < 100 ? 1 : 0, yaw: i * 2 + Math.floor(t / 200) * 1.6 }); }; });
    const m = await measure(room, 15);
    console.log("quiet", JSON.stringify(m));
    expect(m.up.messages).toBeLessThan(20); expect(m.down.messages).toBeLessThan(15); expect(m.down.bytes, "two dozen animals within ninety blocks, 27 bytes each").toBeLessThan(8000);
  }, 300_000);

  it("carries little more in the deep storm", async () => {
    const { room, sim } = await three();
    sim.lively = false; sim.dayTick = 3000;
    for (const w of sim.waylamps) w.state = "lit";
    await until("the fifth lamp", () => !!deepLamp(sim), 15000);
    await goBelow(room, bots);
    for (const b of bots) { const p = memberOf(room, b.name).maker; p.slots[0] = { item: "bow", count: 1 }; for (let i = 1; i < 6; i++) p.slots[i] = { item: "glow_arrow", count: 40 }; }
    // Two flames are gold, so two storms are about. Nobody strikes them, and so they stay.
    const w = deepLamp(sim)!;
    for (const [x, y, z] of w.braziers.slice(0, 2)) sim.setBlock(x, y, z, makeState(WAYLAMP_LIT), 0);
    w.sparked = true; w.state = "awake";
    const nurse = setInterval(() => { for (const m of sim.members) m.maker.health = MOST.health; }, 100);
    for (const b of bots) b.plan = fighter({ light: true, waste: b.name === "Cleo", circle: true });
    await until("both storms", () => sim.creatures.filter((c) => c.kind === "dimming").length === 2);
    await sleep(6000);
    const m = await measure(room, 25);
    clearInterval(nurse);
    console.log("storm", JSON.stringify(m), "flames put out:", w.tired);
    expect(w.state).toBe("awake"); expect(w.tired).toBeGreaterThan(1);
    expect(m.up.messages).toBeLessThan(20); expect(m.down.messages).toBeLessThan(25); expect(m.down.bytes).toBeLessThan(9000);
  }, 300_000);
});

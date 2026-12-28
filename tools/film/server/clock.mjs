/**
 * Loaded into the room server of a shared shot before anything else: node --import .../clock.mjs server/dev.mjs 0
 * It changes no rule of the game. It counts the messages of every player, holds the room's own beat, and lets the recorder
 * say when the room takes its next step, so that server and players walk in step however long a frame takes to draw.
 *
 * The recorder talks to it over the process channel. Every order { id, do, ... } is answered with { id, value } or
 * { id, error }.
 */
import { join } from "node:path";
import { Room } from "@colyseus/core";
import { build } from "esbuild";
import { WebSocketServer } from "ws";
import { stow } from "../lib/shot.mjs";

/** Players in the order in which they came. `got` and `sent` count whole messages since the line was opened. */
const lines = [];
let room = null, beat = null, held = false, waiting = [], cast = [], cues = [], actors = null;

// ---- counting -------------------------------------------------------------------------------------------------------

const arrive = WebSocketServer.prototype.emit;
WebSocketServer.prototype.emit = function (type, socket, ...rest) {
  if (type === "connection") count(socket);
  return arrive.call(this, type, socket, ...rest);
};
function count(socket) {
  const line = { got: 0, sent: 0 }, { emit, send } = socket;
  lines.push(line);
  // The room reads a message while it is handed out, so once emit() is back it has been heard.
  socket.emit = function (type, ...rest) { const out = emit.call(this, type, ...rest); if (type === "message") { line.got++; waiting = waiting.filter((look) => !look()); } return out; };
  socket.send = function (...rest) { line.sent++; return send.apply(this, rest); };
}
/** Resolves as soon as the room has heard `wanted[i]` messages from every player i. */
const heard = (wanted) => new Promise((done, failed) => {
  const all = () => wanted.every((n, i) => (lines[i]?.got ?? 0) >= n);
  if (all()) { done(); return; }
  const late = setTimeout(() => { failed(new Error(`The room waits for messages: heard ${lines.map((l) => l.got)}, expected ${wanted}`)); }, 20_000);
  waiting.push(() => { if (!all()) return false; clearTimeout(late); done(); return true; });
});

// ---- the beat of the room -------------------------------------------------------------------------------------------

const plan = Room.prototype.setSimulationInterval;
Room.prototype.setSimulationInterval = function (run, ms) {
  room = this; beat = () => run(ms);
  // Nothing wild turns up by itself: who is in the picture is decided by the shot.
  this.sim.lively = false;
  return plan.call(this, (passed) => { if (!held) run(passed); }, ms);
};

/** The same hands, creatures and cues as in a world of one's own, read from the page's file. */
async function stagecraft() {
  if (actors) return actors;
  const root = process.cwd(), made = await build({ absWorkingDir: root, entryPoints: [join(root, "tools/film/page/actors.js")], bundle: true, format: "esm", platform: "neutral", write: false, logLevel: "silent" });
  return (actors = await import(`data:text/javascript;base64,${Buffer.from(made.outputFiles[0].text).toString("base64")}`));
}
const RAD = Math.PI / 180;

const JOBS = {
  /** Who is here, in the order of their lines. */
  who: () => ({ lines: lines.length, names: [...(room?.sim.members ?? [])].map((m) => m.name) }),

  /** Puts blocks that stand from the start and everybody on their marks, while the room still runs by itself. */
  async place({ players, blocks }) {
    const { blockCues } = await stagecraft(), { sim } = room;
    for (const p of players) sim.land.load(Math.floor(p.at[0]), Math.floor(p.at[2]), 3);
    for (const b of blocks) for (const [x, , z] of b.fill ?? [b.put]) sim.land.load(x, z, 1);
    cues = blockCues(blocks, sim.world);
    while (cues.length && cues[0].at === -Infinity) { const c = cues.shift(); sim.setBlock(c.x, c.y, c.z, c.state, 0); }
    await seat(players);
  },
  /** From now on the room moves only when it is told to. */
  hold() { held = true; room.owed = 0; },
  /**
   * The first moment of the shot. How long loading took must leave no trace, so everything that counts time starts from a
   * number that no room has reached by itself.
   */
  async begin({ tick, dayTick, chance, players, creatures }) {
    const { Performer } = await stagecraft(), { sim } = room;
    Object.assign(sim, { tick, dayTick, creatures: [], drops: [], shots: [], past: [], turn: 0, told: [] });
    sim.rng.state = chance >>> 0; room.steps = tick / 3;
    for (const s of room.seats) { s.queue.length = 0; s.silent = 0; }
    await seat(players, tick);
    cast = creatures.map((c) => new Performer(c, sim));
  },
  /**
   * One frame of the film as the room sees it: everything the players said has arrived, then the room steps if it is its
   * turn. Tells how many messages each player should have by now.
   */
  async frame({ expect, step, scene }) {
    await heard(expect);
    if (step) {
      const { sim } = room;
      while (cues.length && cues[0].at <= scene + 1e-9) { const c = cues.shift(); sim.setBlock(c.x, c.y, c.z, c.state, 0); }
      beat();
      // Others see creatures nine ticks late. Their marks are that much earlier, so they are met at the time in the shot.
      for (const p of cast) p.mark(scene + 0.15);
    }
    return lines.map((l) => l.sent);
  },
  facts: () => ({ tick: room.sim.tick, dayTick: room.sim.dayTick, edits: room.sim.land.edits.size, creatures: room.sim.creatures.length, land: room.sim.land.hash?.() ?? null }),
};

async function seat(players, tick) {
  const { settle } = await stagecraft(), { sim } = room;
  for (const spec of players) {
    const member = [...sim.members].find((m) => m.name === spec.name);
    if (!member) throw new Error(`${spec.name} is not in the room, only ${[...sim.members].map((m) => m.name).join(", ")}`);
    sim.land.ground(spec.at[0], spec.at[2]);
    const p = member.maker, [x, y, z] = settle(sim.world, spec.at), yaw = (spec.look?.[0] ?? 0) * RAD, pitch = (spec.look?.[1] ?? 0) * RAD;
    Object.assign(p, { x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, peak: y, yaw, pyaw: yaw, pitch, ppitch: pitch, flying: !!spec.fly, stride: 0, shield: 0, dig: null, gesture: null, gestureEnd: 0 });
    if (tick !== undefined) Object.assign(p, { action: "idle", actionTick: tick, cooldown: 0, useCooldown: 0 });
    p.slots.fill(null);
    stow(p, spec);
    // The same mark the room makes when it moves somebody itself: the player's page then does not try to smooth the jump.
    member.moved++;
  }
}

process.on("message", async ({ id, do: job, ...order }) => {
  try { process.send({ id, value: (await JOBS[job](order)) ?? null }); } catch (error) { process.send({ id, error: error.stack ?? String(error) }); }
});

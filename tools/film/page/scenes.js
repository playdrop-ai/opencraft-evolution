/**
 * Scenes that need more than actors and blocks. Name one with `scene: "untiring"` in a shot, or with its own words:
 * `scene: { name: "storm", ... }`. `prepare` runs once before the pre-roll, `frame` before every film frame, `before` and
 * `after` around every tick. Each gets the stage: its sim, world, scene time and shot.
 */
import { setDimmed, isDimmed, isLamp, isSturdy } from "../../../src/sim/variants.ts";
import * as lamps from "../../../src/sim/waylamps.ts";
import { discover } from "../../../src/sim/crafting.ts";
import { TRAVEL } from "../lib/storm.mjs";
import { MOST, makeState } from "../../../src/contract.ts";
import { BLOCK, blockDef } from "../../../src/content/blocks.ts";
import { lampIn, verge } from "../../../src/sim/waycamp.ts";

const { braziersLit, freshen, stormPace, updateWaylamps, useWaylamp } = lamps;
const rested = ({ player }) => { player.health = MOST.health; player.food = MOST.food; player.air = 1; };

/**
 * A storm around a Waylamp, frame by frame, by the rules of the game: a flame that has just caught holds for three
 * seconds, the storm has to be over a flame to put it out, every flame it puts out tires it, and with four flames burning
 * the Waylamp catches and the storm is gone. Only its timing is ours. What it does between two marks is its own mind.
 *
 *   lamp: 0          which Waylamp, 0 to 3                 burning: [0, 1]   braziers that burn when the shot begins
 *   wake: 40         the storm comes up in this frame; without it, it is there from the start
 *   light: [[60, 2]] in frame 60 brazier 2 catches; [60, 2, "maker"] lets the maker's hand do it, who has to stand near
 *   out: [[300, 2]]  in frame 300 the storm puts it out    gust: [150]       it throws itself at the maker
 *   hand: true       with `wake`: the maker's hand lies on the lamp in that frame, who has to stand near
 *   angle: 90        where on its circle around the lamp the storm is when the shot begins, in degrees: 0 is towards +z, 90
 *                    towards +x. With `wake` it is the side to which it swings out of the lamp. In the game this is chance
 *   over: [[80, 1]]  from frame 80 on it gathers over brazier 1, which has to burn, as it does before it puts a flame out
 */
class Storm {
  constructor(words, stage) {
    const { sim } = stage;
    Object.assign(this, { burning: [], light: [], out: [], gust: [], over: [], wake: null, lamp: 0, ...words }, { stage, sim });
    this.site = sim.waylamps[this.lamp];
    if (!this.site) throw new Error(`This world has no Waylamp ${this.lamp}`);
    const p = sim.player, home = [p.x, p.z];
    // A site is made ready when a maker comes near it. The maker is lent for a moment and put back.
    if (!this.site.raised) { Object.assign(p, { x: this.site.x, z: this.site.z }); updateWaylamps(sim, 0); [p.x, p.z] = home; }
    if (!this.site.raised) throw new Error(`Waylamp ${this.lamp} at ${this.site.x}, ${this.site.z} is outside the land of this shot`);
    this.todo = [...this.light.map(([f, i, by]) => ({ f, i, by, do: "light" })), ...this.out.map(([f, i]) => ({ f, i, do: "out" })), ...this.gust.map((f) => ({ f, do: "gust" }))].sort((a, b) => a.f - b.f);
    this.over = [...this.over].sort((a, b) => a[0] - b[0]);
    if (this.wake === null) this.rise();
    // The gesture itself comes from the game, which lets the hand go out as the lamp wakes.
    if (this.hand && this.wake !== null) { const { x, y, z } = this.site, at = this.wake / 60; stage.hands.moments.push({ at: Math.max(0, at - 0.9), aim: [x + 0.5, y + 0.5, z + 0.5] }); }
    for (const i of this.burning) this.set(i, true);
    // Hands begin early enough to look right, and the flame catches in its frame however long a touch still had to last.
    for (const e of this.todo) if (e.by === "maker") { const [x, y, z] = this.site.braziers[e.i], at = e.f / 60 - 1.85; stage.hands.moments.push({ at: Math.max(0, at - 0.35), aim: [x + 0.5, y + 0.45, z + 0.5] }, { at: Math.max(0, at), place: true, for: 1.95 }); }
    stage.hands.moments.sort((a, b) => a.at - b.at);
  }
  rise() {
    const { sim, site, stage } = this;
    // Its place on the circle comes from its number and the tick, so numbers are used up until the next one fits.
    if (this.angle !== undefined) {
      const a = sim.tick * 0.006 - (this.angle * Math.PI) / 180, first = sim.newId() + 1, off = (n) => Math.abs(Math.atan2(Math.sin(first + n + a), Math.cos(first + n + a)));
      let best = 0; for (let n = 1; n < 44; n++) if (off(n) < off(best)) best = n;
      for (let n = 0; n < best; n++) sim.newId();
    }
    if (!useWaylamp(sim, sim.player, site.x, site.y, site.z) || site.state !== "awake") throw new Error("The storm did not wake");
    this.body = sim.creatures.find((c) => c.kind === "dimming" && c.herd === site.index);
    stage.own.add(this.body.id);
    if (this.wake === null) { const a = sim.tick * 0.006 + this.body.id; Object.assign(this.body, { x: site.x + 0.5 + Math.sin(a) * 7, z: site.z + 0.5 + Math.cos(a) * 7, y: site.y + 4.5 }); Object.assign(this.body, { px: this.body.x, py: this.body.y, pz: this.body.z }); }
  }
  set(i, on, by = this.sim.player.id) {
    const [x, y, z] = this.site.braziers[i], s = this.sim.world.get(x, y, z);
    if (!isLamp(s) || isDimmed(s) !== on) return;
    this.sim.setBlock(x, y, z, setDimmed(s, !on), by);
    if (on) freshen(this.sim, x, y, z);
  }
  frame(_, frame) {
    const { sim, site } = this;
    if (this.wake !== null && !this.body && frame >= this.wake) this.rise();
    while (this.todo.length && this.todo[0].f <= frame) {
      const e = this.todo.shift(), c = this.body;
      if (e.do === "light") { this.set(e.i, true); if (braziersLit(sim, site) === 4) updateWaylamps(sim, 0); }
      if (e.do === "out") {
        const [x, , z] = site.braziers[e.i], off = Math.hypot(c.x - x - 0.5, c.z - z - 0.5);
        if (off > 2.2) throw new Error(`In frame ${e.f} the storm is still ${off.toFixed(1)} blocks away from brazier ${e.i}, which it should put out. Give it more time`);
        this.set(e.i, false, c.id);
        // Older copies of the game count without a word; newer ones also let it be heard.
        if (lamps.tire) lamps.tire(sim, site, c.id, site.braziers[e.i]); else site.tired = (site.tired ?? 0) + 1;
        this.feel("circle");
      }
      if (e.do === "gust") { const p = sim.player; Object.assign(c, { tx: c.x + (p.x - c.x) * 0.4, ty: Math.max(site.y + 1.5, p.y + 2), tz: c.z + (p.z - c.z) * 0.4 }); this.feel("gust", 1.2); if (lamps.tire) sim.cue({ type: "stormBreath", lamp: site.index, id: c.id, secs: 1.2, x: c.tx, y: c.ty, z: c.tz }); }
    }
    // Under way in time to be over the next flame when it goes out.
    const next = this.todo.find((e) => e.do === "out");
    if (this.body && next && next.f - frame <= TRAVEL && this.body.mood !== "gather" && this.body.mood !== "gust") { this.body.stuck = next.i; this.feel("gather"); }
    while (this.over.length && this.over[0][0] <= frame && this.body) { this.body.stuck = this.over.shift()[1]; this.feel("gather"); }
  }
  /** Its own timers never run out here, so it does nothing that is not on the list. */
  feel(mood, clock = 9) { if (this.body) Object.assign(this.body, { mood, clock }); }
  before() {
    const { sim, site, body } = this;
    rested(sim); site.away = 0;
    if (body && body.mood !== "gust") body.clock = 9;
  }
  /** For the log: the state of the site, so that a take can prove its own frames. */
  facts() { const { site, sim, body } = this; return { lamp: site.state, lit: site.braziers.map(([x, y, z]) => { const s = sim.world.get(x, y, z); return isLamp(s) && !isDimmed(s) ? 1 : 0; }), pace: Math.round(stormPace(site) * 1000) / 1000, mood: body && sim.creatures.includes(body) ? body.mood : null }; }
}

export const SCENES = {
  /** Health and food stay full, so a long run or a fall never ends a take. */
  untiring: () => ({ after: ({ sim }) => rested(sim) }),
  storm: (words, stage) => new Storm(words, stage),
  /**
   * A maker with a past. What is in the pack was picked up by hand, and the stations in `seen` were built before: the game
   * shows the cards that this turns up, as it does while one plays. `counts: { haft: 2 }` says how many there are of a
   * thing; without it the shot's own `count` stays.
   */
  belongings: ({ counts = {}, seen = [] }) => ({ prepare: ({ sim }) => {
    for (const item of seen) discover(sim, item);
    for (const slot of sim.player.slots) if (slot) { slot.count = counts[slot.item] ?? slot.count; discover(sim, slot.item); }
  } }),
};

/**
 * What animals do while they stand, by the clock of the shot: `scene: { name: "manners", do: [[0.8, 0, "idle"], ...] }` lets creature 0
 * of the shot do that from this second of the scene on. Only what the game's own minds let them do as well: graze ("eat"), look up at
 * whoever is near ("idle"), fold into a boulder ("rest"). For creatures with a route; the others live by their own mind.
 * Health and food stay full, as in "untiring".
 */
SCENES.manners = ({ do: list = [] }, stage) => {
  const todo = [...list].sort((a, b) => a[0] - b[0]);
  return {
    before() { while (todo.length && todo[0][0] <= stage.scene + 1e-9) { const [, who, action] = todo.shift(); stage.cast[who].spec = { ...stage.cast[who].spec, action }; } },
    after: ({ sim }) => rested(sim),
  };
};

/**
 * The lamps along the old trails, as they come alight once the ring is whole (`kindleRoad` in src/sim/deep.ts): the same
 * spots, found by the same rule, one after the other. Ours are only the order and the pace: they run ahead of the lens, so
 * a flight along the trail sees every one of them catch. The deep lamp under the camp stays out of it.
 *
 *   ways: [[3, 1], [2, -1]]   trails by the number of their Waylamp, and the way along each: 1 from the lamp home, -1 out
 *   ahead: 36                 blocks from the lens, along the ground, at which a lamp catches
 *   every: 24                 and at least this often from the frame `rest` on, when the lens has come to rest
 *   posts: true               where the trail crosses water on boards the game finds no ground for a lamp and leaves the spot
 *                             out. With this a dark lamp stands there on the rail from the start, as makers set them, and
 *                             the rule wakes it like the lamp of an old camp
 */
class Road {
  constructor(words, stage) {
    const { sim } = stage, set = (x, y, z, key) => sim.setBlock(x, y, z, makeState(BLOCK[key]), 0);
    Object.assign(this, { ways: [[0, 1]], ahead: 36, every: 24, rest: Infinity, ...words }, { stage, sim, lit: [], last: -Infinity });
    for (const [n] of this.ways) {
      const site = sim.waylamps[n], { player: p } = sim, home = [p.x, p.z];
      if (!site?.raised && sim.world.isLoaded(site.x, site.z)) { Object.assign(p, { x: site.x, z: site.z }); updateWaylamps(sim, 0); [p.x, p.z] = home; }
      if (site.raised) set(site.x, site.y, site.z, "waylamp_lit");
      // Braziers of a lamp that was won go on burning.
      if (site.raised) for (const [x, y, z] of site.braziers) sim.setBlock(x, y, z, setDimmed(sim.world.get(x, y, z), false), 0);
    }
    this.todo = this.ways.flatMap(([n, way]) => { const road = [...(sim.world.roads?.[n] ?? [])]; return (way < 0 ? road.reverse() : road).map((p) => ({ ...p })); });
    if (!this.todo.length) throw new Error("This land has no trails with lamps");
    this.bare = this.posts ? [...this.todo] : [];
  }
  /** Dark lamps on the rail beside the spots that have no ground, as soon as their land is there. */
  stand() {
    const { sim } = this, { world } = sim;
    this.bare = this.bare.filter((spot) => {
      const { x, y, z } = spot;
      if (![-5, 5].every((d) => world.isLoaded(x + d, z))) return true;
      if (lampIn(sim, x, y, z) > 0 || verge(sim, x, y, z) > 0) return false;
      for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
        const top = world.top(x + d, z), below = world.get(x + d, top, z);
        if (Math.abs(top - y) > 3 || !isSturdy(below) || ["leaf", "wood"].includes(blockDef(below).family) && top > y + 2) continue;
        sim.setBlock(x + d, top + 1, z, setDimmed(makeState(BLOCK.lantern), true), 0);
        spot.x = x + d; spot.y = top + 1;
        return false;
      }
      return false;
    });
  }
  frame(_, frame) {
    const { sim, stage, todo } = this;
    if (this.bare.length) this.stand();
    if (frame < 0) return;
    const eye = stage.eye();
    while (todo.length) {
      const { x, y, z } = todo[0], near = Math.hypot(x + 0.5 - eye.x, z + 0.5 - eye.z) < this.ahead;
      if (!near && !(frame >= this.rest && frame - this.last >= this.every)) return;
      todo.shift();
      if (!sim.world.isLoaded(x, z)) continue;
      const old = lampIn(sim, x, y, z), g = old > 0 ? old - 1 : verge(sim, x, y, z);
      if (g <= 0) continue;
      if (old > 0) sim.setBlock(x, old, z, setDimmed(sim.world.get(x, old, z), false), 0); else sim.setBlock(x, g + 1, z, makeState(BLOCK.lantern), 0);
      this.lit.push([frame, x, g + 1, z]); this.last = frame;
      if (near) return;
    }
  }
  /** For the log: which lamp caught in which frame, so that a film can lay a sound on each. */
  facts() { return { lamps: this.lit.length, last: this.lit.at(-1) ?? null }; }
}
SCENES.road = (words, stage) => new Road(words, stage);

/**
 * A storm that has been struck: the words of "storm", and `reel: 0` is the frame from which it hangs torn, low and slow about its lamp, as it does for
 * four seconds and more after Glow Arrow has torn it off a flame (`struck` in src/sim/creatures/dimming.ts). A shot that begins after that blow
 * begins with it. The times of the flames keep the rules of a storm, so `film plan` is asked about them with the name "storm" first.
 */
SCENES.reeling = ({ reel = 0, ...words }, stage) => {
  const storm = new Storm(words, stage), frame = storm.frame.bind(storm);
  let done = false;
  storm.frame = (s, f) => { frame(s, f); if (!done && f >= reel && storm.body) { done = true; storm.feel("reel"); } };
  // By the time the shot begins it has long come down to where it reels.
  if (reel <= 0 && storm.body) { const { x, y, z } = storm.site, a = storm.sim.tick * 0.006 + storm.body.id; Object.assign(storm.body, { x: x + 0.5 + Math.sin(a) * 3, y: y + 0.6, z: z + 0.5 + Math.cos(a) * 3 }); Object.assign(storm.body, { px: storm.body.x, py: storm.body.y, pz: storm.body.z }); storm.feel("reel"); }
  // Until the blow it had circled the lamp with its mask turned to the maker, as it always does, and reeling it does not turn any more.
  if (reel <= 0 && storm.body) { const { x, z } = storm.body, p = storm.sim.player; storm.body.yaw = storm.body.pyaw = Math.atan2(x - p.x, z - p.z); }
  return storm;
};

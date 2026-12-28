/**
 * What the game does for the hands of one player in one world: it sees what they have learned, brings the block they look at,
 * says why something did not work, and knows which goal has been begun. It reads the simulation and gives it only the orders
 * the pack gives as well. No page and no clock of its own, so tests drive exactly what the game runs.
 */
import { stateId, type BlockState, type Command, type PlayerInput, type SimEvent } from "../contract";
import type { InputHub, Moment } from "../input";
import type { Sim, SimCue } from "../sim";
import type { GameMode, Lesson } from "../ui";
import { CREATURES } from "../content/creatures";
import { placedBlock } from "../content/items";
import { GoalWatch } from "./advice";
import { WoodHint } from "./first-view";
import { Lessons } from "./lessons";
import { Reach, Recent, itemOfBlock, matchOf } from "./match";
import { Refusals, refusalIn, sets, wasted, whyOf, type Why } from "./why";

export interface HelperUi {
  /** It did not work. `why` comes only when it happened twice in a row. */
  refuse(why: Why | null, item: string | null): void;
  /** Something went down, so nothing is left to explain. */
  agree(): void;
  /** The name of an item or block for a second. Null names what is in hand. */
  name(key: string | null, none?: boolean): void;
}
export interface HelperOptions {
  sim: Sim;
  world: { get(x: number, y: number, z: number): BlockState; isLoaded(x: number, z: number): boolean };
  hub: Pick<InputHub, "asks" | "yaw" | "pitch" | "slot" | "selectSlot"> & { readonly turning?: boolean };
  ui: HelperUi;
  command(c: Command): void;
  /** What an earlier visit kept. "all": this world is older than the lessons, so nobody is taught in it. */
  learned: readonly string[] | "all";
  recent?: unknown;
}
/** A fall from here on is felt in the hand. Falls that hurt have a pulse of their own. */
const HARD = 3;
/** Seconds of digging at nothing before the marks shake, and before the game says where one digs without being asked a second time. A swing at a creature is shorter. */
const VAIN = 0.45, PLAINLY = 2;
/** Seconds of digging at a stone that will leave nothing before the game says so, and milliseconds before it says so again. */
const HOPELESS = 0.5, HOPELESS_AGAIN = 45_000, SIDE_AGAIN = 12_000;
/** So long after one the next useless dig still counts as the same trouble. */
const DIG_AGAIN = 9000;
/** Nobody is taught to dig while something hostile is this near. */
const FIGHT = 14;

export class Helper {
  readonly lessons: Lessons;
  readonly goals = new GoalWatch();
  readonly wood = new WoodHint();
  readonly recent: Recent;
  /** What was used last changed since `save()`. */
  private stirred = false;
  private readonly reach = new Reach();
  private readonly refusals = new Refusals();
  /** The room answers late: here the block went down first. So what it takes back is counted apart, or that success would end the row. */
  private readonly takenBack = new Refusals();
  private readonly vain = new Refusals(DIG_AGAIN);
  /** Seconds the hand has been digging without ever having something in reach, or -1 when it has met something or rests. */
  private idle = -1; private digging = false; private told: "" | "shaken" | "said" = "";
  /** Seconds at the stone in front that will leave nothing, which stone that is, and when the game last said so. */
  private vainly = 0; private stone = ""; private warned = -Infinity; private sided = -Infinity;
  private walk = 0; private pressed = false; private tried = false; private taken = -Infinity;
  private before: { tick: number; placed: number; high: number | null } = { tick: 0, placed: 0, high: null };

  constructor(private readonly o: HelperOptions) {
    this.lessons = new Lessons(o.sim.mode as GameMode, o.learned);
    this.recent = new Recent(o.recent);
  }

  /** Every input the simulation gets passes by here. */
  readonly saw = (i: PlayerInput): PlayerInput => { this.walk = Math.hypot(i.moveX, i.moveZ); return i; };

  /** Once a frame, after the devices were read and before the ticks. `page` is empty while none is open. */
  look(dt: number, page: string | null): void {
    const { sim, hub } = this.o, p = sim.player, held = p.slots[hub.slot]?.item;
    this.lessons.watch({ walk: this.walk, yaw: hub.yaw, pitch: hub.pitch, jump: hub.asks("jump"), flying: p.flying, placed: sim.stats.placed, canPlace: !!held && placedBlock(held) > 0, led: hub.turning }, dt);
    if (page === "pack") this.lessons.finish("pack");
    this.vainly += dt;
    const press = hub.asks("place");
    if (press && !this.pressed) this.tried = true;
    this.pressed = press;
    const dig = hub.asks("dig") && !page;
    if (dig && !this.digging) { this.idle = 0; this.told = ""; } else if (!dig) this.idle = -1; else if (this.idle >= 0) this.idle += dt;
    this.digging = dig;
    this.before = { tick: sim.tick, placed: sim.stats.placed, high: p.ground || p.liquid || p.flying || p.ride ? null : p.peak };
  }

  /** Once a frame, after the ticks, with what happened in them. Returns what the hand should feel. */
  after(events: readonly SimEvent[], cues: readonly SimCue[], now: number, aimed: "creature" | "other" = "other"): Moment[] {
    const { sim, hub } = this.o, p = sim.player, own = events.filter((e) => e.type === "blockChanged" && e.by === p.id) as Extract<SimEvent, { type: "blockChanged" }>[];
    if (own.some((e) => e.edit.state === 0 && e.edit.before)) { this.lessons.dug(); this.vain.clear(); }
    if (sim.stats.placed > this.before.placed) {
      const set = own.filter((e) => e.edit.state !== 0).pop(), item = set && itemOfBlock(set.edit.state);
      if (item && this.recent.use(item)) this.stirred = true;
      this.refusals.clear(); this.o.ui.agree(); this.tried = false;
    }
    const no = refusalIn(cues, p.id), item = p.slots[p.slot]?.item ?? null;
    if (no) { this.tried = false; this.refuse(whyOf(no), item, now); }
    // The press has reached the simulation, and it had nothing to say: there was nothing within reach to set a block against.
    else if (this.tried && sim.tick !== this.before.tick) {
      this.tried = false;
      if (!sim.aim && sets(item) && !own.length && aimed !== "creature" && !p.kindle && !p.ride && p.rest <= 0) this.refuse("far", item, now);
    }
    if (sim.aim || aimed === "creature" || own.length || p.kindle || p.ride || p.rest > 0) this.idle = -1;
    if (this.idle >= VAIN) this.missed(now);
    this.hopeless(now);
    const at = this.reach.arrived(p.slots, now);
    if (at >= 0) hub.selectSlot(at);
    return this.felt(events, cues);
  }

  /** What the simulation says, without what was already said here before the block even broke. */
  heard<N extends { id: string }>(notice: N | null, now: number): N | null { return notice?.id === "too_soft" && now - this.warned < HOPELESS_AGAIN ? null : notice; }

  private refuse(why: Why, item: string | null, now: number): void { this.o.ui.refuse(this.refusals.again(now) ? why : null, item); }
  private get fight(): boolean { const { sim } = this.o, p = sim.player; return sim.creatures.some((c) => CREATURES[c.kind].hostile && Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) < FIGHT); }
  /** A finger was held on the glass, and what lies under it is too far away. */
  beyond(now: number): void { if (!this.fight) this.o.ui.refuse(this.vain.again(now) ? "finger" : null, null); }
  /** A finger waits on a block, but on the side of the glass that walks. Whoever has dug before only rests a thumb there. */
  walkSide(now: number): void {
    if (!this.lessons.needs("dig") || now - this.sided < SIDE_AGAIN || this.fight) return;
    this.sided = now; this.o.ui.refuse("side", null);
  }
  /** Someone holds the button and digs at the air. */
  private missed(now: number): void {
    const { ui } = this.o, plainly = this.told === "shaken" && this.idle >= PLAINLY;
    if (this.told !== "" && !plainly) return;
    if (this.fight) { this.idle = -1; return; }
    const again = this.vain.again(now);
    this.told = plainly || again ? "said" : "shaken";
    ui.refuse(this.told === "said" ? "air" : null, null);
  }
  /** Bare hands break rock in the end, and nothing is left of it. Better to hear that at the start of eight seconds than to wonder after them. */
  private hopeless(now: number): void {
    const { sim, world, ui } = this.o, p = sim.player, d = sim.mode === "journey" ? p.dig : null, stone = d ? `${d.x},${d.y},${d.z}` : "";
    if (stone !== this.stone) { this.stone = stone; this.vainly = 0; }
    if (!d || this.vainly < HOPELESS || now - this.warned < HOPELESS_AGAIN || this.fight) return;
    const why = wasted(world.get(d.x, d.y, d.z), p.slots[p.slot]?.item ?? null);
    if (why) { this.warned = now; ui.refuse(why, null); }
  }
  /** The room took a block back. A door is two of them and one refusal. */
  refused(now: number): void {
    if (now - this.taken < 200) return;
    this.taken = now;
    this.o.ui.refuse(this.takenBack.again(now) ? "room" : null, null);
  }

  private felt(events: readonly SimEvent[], cues: readonly SimCue[]): Moment[] {
    const p = this.o.sim.player, out: Moment[] = [], { high } = this.before;
    if (high !== null && p.ground && high - p.y >= HARD && !events.some((e) => e.type === "fainted" || (e.type === "hit" && e.target === p.id))) out.push("land");
    if (events.some((e) => e.type === "crafted" && e.item === "wayspark")) out.push("spark");
    if (cues.some((c) => c.type === "stormTires")) out.push("lost");
    if (events.some((e) => e.type === "waylampLit")) out.push("wake");
    return out;
  }

  /** A few times a second. True when something is worth a save. */
  slow(dt: number): boolean {
    this.goals.slow(this.o.sim, dt);
    return this.stirred || this.lessons.fresh;
  }

  /** The block in front comes to hand. */
  match(now: number): void {
    const { sim, world, hub, ui } = this.o, hit = sim.aim, state = hit ? world.get(hit.x, hit.y, hit.z) : 0;
    if (!hit || !stateId(state)) { ui.name(null); return; }
    const m = matchOf(state, sim.player.slots, hub.slot, sim.mode as GameMode);
    if (m.do === "none") { ui.name(m.name, true); return; }
    this.reach.drop();
    if (m.do === "select") { if (m.slot === hub.slot) ui.name(null); else hub.selectSlot(m.slot); return; }
    this.o.command(m.command); this.reach.want(m.item, now);
  }

  /** The page of the pack has taken this out of the Creative list. */
  took(item: string): void { if (this.recent.use(item)) this.stirred = true; }

  save(): { learned: Lesson[]; recent: readonly string[] } { this.stirred = false; return { learned: this.lessons.save(), recent: this.recent.list }; }
}

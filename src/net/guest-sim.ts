/**
 * The simulation of someone playing in a shared world. It has the same face as the solo one, so the game loop, the HUD
 * and all four styles need not know the difference. Your own maker answers at once; the room confirms or corrects it.
 * Everybody and everything else is shown from the room's pictures.
 */
import { CHEST, DAY_TICKS, SLOT, SLOW_TICK, STRIKE_AT, STRIKE_SECONDS, STRIKE_TICKS, TICK_HZ, stateId, type ActorView, type Command, type CreatureKind, type PlayerInput, type SimEvent, type Vec3 } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { NOTICE_TEXT, type NoticeId } from "../content/story";
import { NO_INPUT, Sim, landAround, type SimCue, type SimView, type Slots } from "../sim";
import { MOST_CUES } from "../sim/cues";
import { closeUp } from "../sim/bag";
import { createCreature, mostHealth, ridden, type Creature } from "../sim/creatures/index";
import { RIDER } from "../sim/creatures/gentle";
import { updateShots, type Drop } from "../sim/drops";
import { advanceGuide } from "../sim/guide";
import { createFurnace, type Furnace } from "../sim/furnace";
import { useHands } from "../sim/hands";
import { emptySlots } from "../sim/inventory";
import { dropRow } from "../sim/laying";
import { avatarOf, cancelStroke, type Maker } from "../sim/maker";
import { getUp, moveMaker } from "../sim/movement";
import { clamp, len2, lerp } from "../sim/num";
import { BODY, DROP, NOTICE, SDT, STORM, seconds } from "../sim/tuning";
import { updateVitals } from "../sim/vitals";
import type { EditBatch } from "./edits";
import { quantize, type InputTick } from "./inputs";
import type { Ledger } from "./ledger";
import type { BoxState, Crack, CrewMember, FarEvent, LampSite, PackState, Profile, Saying, Welcome } from "./messages";
import { itemNumber, itemOf, motionBits, setMotionBits, type Picture, type SelfState, type ThingState } from "./picture";
import { Blow, Playout, Track, blank, type Shown } from "./playout";
import { HandMarks } from "./hand-marks";
import type { SharedCue, SignBatch } from "./signs";

/** Where the maker stood after one input tick, and what its hands did to its motion in that tick. */
interface Past {
  seq: number; input: PlayerInput; busy: boolean;
  x: number; y: number; z: number; vx: number; vy: number; vz: number; bits: number; air: number; ride: number; rest: number;
  /** Set when hands or a command began a ride, a rest or a grapple, because those are not played again. */
  began: { x: number; y: number; z: number; ride: number; rest: number; grapple: Vec3 | null } | null;
}
const MOST_PAST = 240;
/** Commands one tick may carry, and how many may wait for the first tick. */
const ORDERS = 4, MOST_EARLY = 16;
/** Changed cells of one message that are told as events. The Well opens with 111 at once; what goes beyond this is a land that was rebuilt. */
const MOST_CHANGES = 140;
/** Events that may wait for a page that does not draw. In play they are taken away every frame. */
const MOST_EVENTS = 190;
/** Blocks from which the steps of a friend can be heard. */
const STEPS = 20;
/** Signs that belong to a body come when that body is drawn doing it. The others belong to a block, and blocks change at once. */
const BODILY: ReadonlySet<SimCue["type"]> = new Set(["stormBreath", "woken", "befriended", "warmAir"] as const);
/** Room ticks after which a number the room did not send again is known to stand: it looks every three seconds. And the same for lamps, five times a second. */
const COUNTED = 220, LOOKED = 18;
const FLEETING: ReadonlySet<SimEvent["type"]> = new Set(["blockChanged", "digProgress", "step", "hit", "splash", "defeated"] as const);

/** Ids for things this end makes up, far above any the room hands out. */
const LOCAL_IDS = 0x40000000;

/** The blade reaches the target on the ordinary contact tick. Let it meet
 * resistance briefly while waiting for the room, then finish the arc in
 * time for the next swing. Advance even on a lost reply. This clock is for
 * the local picture only. Damage, sound and hit marks all need a real hit. */
export function bladeTime(age: number, reply: number): number {
  if (age <= STRIKE_AT || age >= STRIKE_SECONDS) return age;
  const release = clamp(reply, STRIKE_AT, STRIKE_AT + 0.15);
  const contact = STRIKE_AT + (Math.min(age, release) - STRIKE_AT) / 6;
  if (age <= release) return contact;
  return lerp(contact, STRIKE_SECONDS, (age - release) / (STRIKE_SECONDS - release));
}

/** Slots from the room, three numbers each: see packSlots() in server/member.ts. */
export const slotsOf = (flat: readonly number[]): Slots => Array.from({ length: Math.floor(flat.length / 3) }, (_, i) => {
  const item = itemOf(flat[i * 3]), count = flat[i * 3 + 1], wear = flat[i * 3 + 2];
  return item && count > 0 ? { item, count, ...(wear ? { wear } : {}) } : null;
});
const flat = (slots: Slots): number[] => slots.flatMap((s) => (s ? [itemNumber(s.item), s.count, s.wear ?? 0] : [0, 0, 0]));

export class GuestSim extends Sim {
  readonly ledger: Ledger;
  readonly playout = new Playout();
  /** Number of the newest input tick. It goes on from what the room last heard, see enter(). */
  seq = 0;
  /** Newest input tick the room has answered. */
  answered = 0;
  /** True while the connection is down: the maker stands still, because nothing it does would count. */
  frozen = false;
  /** Input ticks waiting to be sent. */
  outgoing: (InputTick & { strikeSeen?: number })[] = [];
  /** Called after every tick, so whoever owns the connection can send. */
  onTick: (() => void) | null = null;
  crew: readonly CrewMember[] = [];
  /** Corrections so far, with the largest distance in blocks. For tests and the connection readout. */
  readonly corrections = { count: 0, largest: 0, refused: 0 };

  private you = 0;
  private past: Past[] = [];
  private base = 0; private moved = 0;
  private mute = false;
  /** Has played a tick since the room last said where the maker stands, and commands that came before that. */
  private begun = false; private early: Command[] = [];
  private readonly tracks = new Map<number, Track>();
  private readonly ghosts = new Map<number, Creature>();
  private readonly piles = new Map<number, Drop>();
  private readonly shown = new Map<number, Shown>();
  /** The newest blow of every zombie that has struck in sight. */
  private readonly blows = new Map<number, Blow>();
  private readonly everyone: ActorView[] = [];
  private readonly friends: ActorView[] = [];
  private pack: number[] | null = null; private box: (BoxState & { at: number }) | null = null; private bagSeq = 0;
  /** Newest input tick in which a meal was finished here. Until the room has played it, its word on hunger is old. */
  private mealSeq = 0;
  private castSeq = 0;
  private lampsKnown: LampSite[] = []; private lampSeq = 0; private lampsSure = 0;
  /** The room's last word on what was counted, and whether it has told of more since. */
  private known: Profile | null = null; private more = false;
  /** Newest input tick at which this end counted something by itself, or 0, and the room tick from which the room's word stands against it. */
  private countSeq = 0; private countSure = 0; private counted = 0; private crafts = 0;
  /** Lines this end said by itself, and flames it lit by itself, with the tick: the room tells the same a moment later, and once is enough. */
  private readonly spoken = new Map<NoticeId, number>();
  private readonly caught = new Map<string, number>();
  /** Signs on their way to the moment in which their body is drawn. */
  private coming: { at: number; cue: SharedCue }[] = [];
  /** Where on its way each friend sets down the next foot, and when a crack a friend makes was last a stroke. */
  private readonly treads = new Map<number, number>();
  private readonly strokes = new Map<string, number>();
  private readonly handMarks = new HandMarks();
  private readonly impacts: {
    at: number;
    hit: Extract<SimEvent, { type: "hit" }>;
    end?: Extract<SimEvent, { type: "defeated" }>;
  }[] = [];
  private blade: { start: number; seq: number; item: string; target: number; reply: number; point?: Vec3 } | null = null;
  /** Whether drainCues() gives the steps of friends, and the warm air that catches them. They carry `by` and the place. */
  friendSteps = true;
  /** What is left of a correction, so the picture glides to the right place instead of jumping. */
  private shove = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };

  constructor(ledger: Ledger, w: Welcome, private readonly clock: () => number) {
    super({ world: ledger, mode: w.mode, spawn: w.self, waylamps: w.lamps.map(({ x, y, z }) => ({ x, y, z })), name: w.crew.find((c) => c.id === w.you)?.name });
    this.ledger = ledger; this.rules = "hands";
    this["nextId"] = LOCAL_IDS;                                              // private in the solo game, and there is no other way to say it
    ledger.onRefused = () => { this.corrections.refused++; };
    this.enter(w);
  }

  /** Takes the room's word for everything about this maker, at the start and after every reconnection. */
  enter(w: Welcome): void {
    const p = this.player, s = w.self;
    cancelStroke(p);
    this.you = w.you; this.crew = w.crew; this.dayTick = w.dayTick; this.days = w.days;
    p.x = p.px = s.x; p.y = p.py = p.peak = s.y; p.z = p.pz = s.z; p.yaw = p.pyaw = s.yaw; p.pitch = p.ppitch = s.pitch; p.slot = s.slot; p.health = s.health; p.food = s.food; p.air = 1; p.fire = p.draw = p.guard = 0; p.boosts = [];
    p.vx = p.vy = p.vz = 0; p.ride = p.rest = 0; p.fishing = p.grapple = p.meal = p.dig = p.kindle = null;
    p.row = null; p.pressDone = p.useWas = false;                             // the room does the same: a button that is still down is pressed anew
    p.slots = slotsOf(w.pack.slots);
    this.pack = w.pack.slots; this.box = null; this.bagSeq = this.lampSeq = this.mealSeq = this.castSeq = 0; this.containers.clear(); this.furnaces.clear(); this.open = null;
    this.lampsKnown = []; this.allLamps = []; this.takeLamps(w.lamps);
    this.blade = null;
    this.impacts.length = 0;
    this.coming = []; this.treads.clear(); this.strokes.clear(); this.spoken.clear(); this.caught.clear();
    this.known = w.profile; this.adopt(w.profile);                            // after the lamps, which the guide looks at
    this.tracks.clear(); this.ghosts.clear(); this.piles.clear(); this.shown.clear(); this.blows.clear(); this.creatures = []; this.drops = []; this.shots = [];
    this.playout.reset();
    // The room says which tick it heard last from this maker, and the next one follows it. A page that kept its own count
    // would be far ahead of a fresh room, or behind an older page of the same person, and neither would be listened to.
    this.outgoing = []; this.past = []; this.seq = this.base = this.answered = w.pack.ack; this.moved = -1;
    this.shove = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };
    this.frozen = this.begun = false; this.early = [];
  }

  // ---- one tick ------------------------------------------------------------------------------------------------------

  // The solo simulation keeps these steps to itself, because it always takes them in one go. Each is reached here only.
  /** Carries out one command of your own maker, as a guess until the room answers. */
  order(c: Command): void { this["run"](c); }
  /** Settles which pose a body is seen in. */
  strikePose(p: Maker): void { this["pose"](p); }

  override step(input: PlayerInput = NO_INPUT, commands: readonly Command[] = []): void {
    const p = this.player;
    this.tick++;
    this.playout.advance(1, this.clock());
    if (this.impacts.length) this.giveImpacts();
    p.px = p.x; p.py = p.y; p.pz = p.z; p.pyaw = p.yaw; p.ppitch = p.pitch; p.pease = p.ease; this.pace(p);
    const mount = p.ride ? this.ghosts.get(p.ride) : undefined;
    if (mount) this.pace(mount);
    if (!this.frozen && this.ready(commands)) this.act(input, this.early.length ? this.early.splice(0, ORDERS) : commands);
    this.dayTick = (this.dayTick + 1) % DAY_TICKS;
    if (this.tick % SLOW_TICK === 0) this.slow();
    if (this.blows.size) this.showBlows();
    // Something was counted here just now, by the hands or by the guide. It stands until the room has played this tick.
    const count = this.count();
    if (count !== this.counted) { this.counted = count; this.countSeq = this.seq; this.countSure = 0; }
    this.strikePose(p);
    const s = this.shove;
    s.px = s.x; s.py = s.y; s.pz = s.z; s.x *= 0.86; s.y *= 0.86; s.z *= 0.86;
    this.onTick?.();
  }

  /**
   * The first tick waits for the land around the maker, and the room holds the body until that tick comes. The room has this land already: whoever
   * began without it would hang still here while the same ticks let them fall there. What was ordered meanwhile is done as soon as it begins.
   */
  private ready(commands: readonly Command[]): boolean {
    if (this.begun && !this.early.length) return true;
    this.begun ||= landAround(this, this.player.x, this.player.z);
    if (this.early.length < MOST_EARLY) this.early.push(...commands);
    return this.begun;
  }
  private act(raw: PlayerInput, commands: readonly Command[]): void {
    const p = this.player, seq = ++this.seq, input = quantize(raw, seq), orders = commands.slice(0, ORDERS), bag = this.bagMark(), awake = this.awake();
    this.ledger.seq = seq;
    const pending: (typeof this.outgoing)[number] = { input, commands: orders };
    this.outgoing.push(pending);
    p.yaw = input.yaw; p.pitch = input.pitch;
    if (input.slot !== p.slot) { p.slot = clamp(input.slot, 0, SLOT.pack - 1); p.meal = null; p.draw = 0; }
    const line = p.fishing;
    let ride = p.ride, rest = p.rest > 0, grapple: Vec3 | null;
    for (const c of orders) this.order(c);
    const busy = p.meal !== null || p.draw > 0 || p.guard > 0, meals = this.stats.meals;
    let hooked = false;
    if (p.rest > 0) { this.lie(p, input); grapple = p.grapple; } else {
      this.move(p, input);
      if (!p.ride) ride = 0;                                                  // climbing off is part of moving
      grapple = p.grapple;
      // Hands follow the room's rules on the picture this end sees; whatever they change is a guess until it answers.
      const landing = p.stroke?.left === 1 ? p.stroke.target : undefined;
      useHands(this, p, input);
      // Take the aim at the start of the swing. The creature can move on
      // this client before the room resolves the attack against its history.
      const swing = p.stroke;
      // The target may have moved ahead of the delayed world. Record
      // the tick we aimed at now, before another input enters the batch.
      const aimed = landing ?? (swing?.left === STRIKE_TICKS ? swing.target : undefined);
      if (aimed !== undefined) {
        const { at, latest } = this.playout, shown = this.blows.get(aimed)?.approach(at, latest);
        if (shown !== undefined && shown > at) pending.strikeSeen = shown;
      }
      if (swing?.left === STRIKE_TICKS && swing.item && this.meleeAim?.armed) {
        this.blade = { start: this.tick, seq, item: swing.item, target: swing.target, reply: Infinity };
      }
      hooked = p.grapple !== grapple;
    }
    updateVitals(this, p);
    if (p.fishing !== line) this.castSeq = seq;
    if (this.stats.meals !== meals) this.mealSeq = seq;
    if (this.bagMark() !== bag) this.bagSeq = seq;
    if (this.awake() !== awake) this.lampSeq = seq;
    const began = hooked || p.ride !== ride || (p.rest > 0) !== rest ? { x: p.x, y: p.y, z: p.z, ride: p.ride, rest: p.rest, grapple: p.grapple } : null;
    this.past.push(this.remember(p, seq, input, busy, began));
    if (this.past.length > MOST_PAST) this.past.shift();
  }
  private remember(p: Maker, seq: number, input: PlayerInput, busy: boolean, began: Past["began"]): Past {
    return { seq, input, busy, began, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, bits: motionBits(p), air: p.air, ride: p.ride, rest: p.rest > 0 ? 1 : 0 };
  }
  private move(p: Maker, input: PlayerInput): void {
    const mount = p.ride ? this.creatures.find((c) => c.id === p.ride) : undefined;
    if (p.ride && !mount) p.ride = 0;
    if (!mount) { moveMaker(this, p, input); return; }
    ridden(this, p, mount, input);
    if (input.crouch) this.leaveMount();
    p.jumpWas = input.jump;
  }
  /** Rest lasts until the room says it is over, because everyone has to lie down before the night passes. */
  private lie(p: Maker, input: PlayerInput): void {
    if (p.rest > 2) { this["resting"](input); return; }
    p.rest = 2;
    if (input.jump || Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.5) { p.rest = 0; getUp(this, p); }
  }
  private bagMark(): number {
    let h = 7;
    const add = (slots: Slots) => { for (const s of slots) { h = Math.imul(h ^ (s ? itemNumber(s.item) * 1024 + s.count : 0), 0x01000193) ^ (h >>> 13); if (s?.wear) h = Math.imul(h ^ s.wear, 0x01000193); } };
    add(this.player.slots);
    const o = this.open, key = o && `${o.x},${o.y},${o.z}`, box = !key ? undefined : o!.station === "chest" ? this.containers.get(key) : this.furnaces.get(key)?.slots;
    if (box) add(box);
    return h;
  }
  /** Changes with everything this end counts by itself. */
  private count(): number {
    const s = this.stats, h = this.player.home;
    let n = this.goal;
    const add = (v: number) => { n = Math.imul(n ^ v, 0x01000193) ^ (n >>> 13); };
    for (const v of [this.crafts, this.seen.size, this.cards.size, h.x * 8, h.y * 8, h.z * 8]) add(v);
    // What grows with every step on a horse or under the glider would never come to rest.
    for (const [k, v] of Object.entries(s) as [keyof typeof s, number | Record<string, number>][]) {
      if (k === "ridden" || k === "glided" || k === "sailNext") continue;
      if (typeof v === "number") add(v); else for (const i in v) add(v[i]);
    }
    return n;
  }
  private awake(): number { return this.waylamps.reduce((n, w) => n + (w.state === "awake" ? 1 << w.index : 0), 0); }

  private slow(): void {
    const bag = this.bagMark();
    this.lookAround();
    if (this.bagMark() !== bag) this.bagSeq = this.seq;                      // walked away from a table with things on it
    this.showOthers();
    updateShots(this);                                                       // your own shot flies at once; only the room lets it hurt
    // What the land does by itself, the room does.
    for (const list of [this.wet, this.loose, this.dying, this.grows, this.kegs]) list.clear();
    for (const list of [this.waylamps, this.lampsKnown]) for (const w of list) if (w.fresh) w.fresh = w.fresh.map((s) => Math.max(0, s - SDT));
    if ((this.tick / SLOW_TICK) % 5 === 0) advanceGuide(this);
    const later = this["later"];                                              // a line that waits for the one before it, private in the solo game as well
    if (later && this.tick >= later.tick) super.say(later.id);
    this.giveSigns();
  }

  // ---- what the room says --------------------------------------------------------------------------------------------

  /** Closes a chest, a furnace or a table that no longer stands where this maker looks into it. */
  private closeGone(): void {
    const o = this.open, w = this.world;
    if (o && w.isLoaded(o.x, o.z) && blockDef(w.get(o.x, o.y, o.z)).key !== o.station) closeUp(this, this.player);
  }
  takeEdits(b: EditBatch): void {
    const p = this.player, w = this.world, tell = b.cells.length <= MOST_CHANGES;
    const before = tell ? b.cells.map((c) => (w.isLoaded(c.x, c.z) ? w.get(c.x, c.y, c.z) : -1)) : [];
    this.ledger.apply(b.cells);
    // A friend took down what this maker is looking into.
    this.closeGone();
    // What a chest held that is gone says nothing about the next one in its place.
    if (this.containers.size + this.furnaces.size) for (const c of b.cells) { const id = stateId(c.state), key = `${c.x},${c.y},${c.z}`; if (id !== BLOCK.chest) this.containers.delete(key); if (id !== BLOCK.furnace) this.furnaces.delete(key); }
    if (tell) b.cells.forEach((c, i) => {
      const state = before[i] < 0 ? -1 : w.get(c.x, c.y, c.z);
      // What the world does by itself is told however far it is, as in a solo game: lamps that come alight along a trail are
      // seen from the next hill. What a friend builds beyond the next hill is not.
      if (state !== before[i] && (!c.by || len2(c.x - p.x, c.z - p.z) < 48)) this.emit({ type: "blockChanged", edit: { x: c.x, y: c.y, z: c.z, state, before: before[i] }, by: c.by === this.you ? this.player.id : c.by ?? 0 });
    });
  }

  takePicture(pic: Picture): void {
    const ms = this.clock();
    this.playout.heard(pic.tick, ms);
    for (const t of pic.things) {
      if (t.id === this.you) continue;
      const have = this.tracks.get(t.id);
      if (have) have.add(pic.tick, t); else this.tracks.set(t.id, new Track(pic.tick, t));
      if (t.kind !== "zombie" || t.action !== "strike") continue;
      let blow = this.blows.get(t.id);
      if (!blow) this.blows.set(t.id, (blow = new Blow()));
      // The room has already selected a target, even if someone else is
      // closer by the time this snapshot arrives.
      blow.begins(t.since, t.strikeTarget === this.you, this.playout.at, pic.tick);
    }
    for (const id of pic.gone) { const t = this.tracks.get(id); if (t) t.goneAt = pic.tick; }
    // The room keeps the time of day. Small differences are eased away, large ones (a night slept through) are not.
    let off = pic.dayTick - this.dayTick;
    if (off > DAY_TICKS / 2) off -= DAY_TICKS; else if (off < -DAY_TICKS / 2) off += DAY_TICKS;
    this.dayTick = Math.abs(off) > 90 ? pic.dayTick : (this.dayTick + off * 0.1 + DAY_TICKS) % DAY_TICKS;
    this.days = pic.days;
    this.reconcile(pic.self);
    this.settleLamps(pic.tick); this.settleCounts(pic.tick);
  }

  takePack(m: PackState): void { this.pack = m.slots; }
  takeBox(m: BoxState): void { this.box = { ...m, at: this.tick }; }
  /** Whole sites, each in the place of the one it follows. While one that was touched here waits for its answer, they wait too. */
  takeLamps(sites: readonly LampSite[]): void {
    const rest = this.lampsKnown.filter((o) => !sites.some((s) => s.index === o.index));
    this.lampsKnown = [...rest, ...structuredClone(sites) as LampSite[]].sort((a, b) => a.index - b.index);
    if (!this.lampSeq) this.showLamps();
  }
  private showLamps(): void {
    const had = new Map(this.waylamps.map((w) => [w.index, w.fresh]));
    this.waylamps = structuredClone(this.lampsKnown).map((s) => {
      const own = had.get(s.index);                                           // a flame that caught here a moment ago holds, although the room has not said so yet
      return { ...s, away: 0, ...(own ? { fresh: own.map((f, i) => Math.max(f, s.fresh?.[i] ?? 0)) } : {}) };
    });
  }
  /** Once the room has played the touch that woke a lamp here, and has had its look at the lamps, its word is the last one. */
  private settleLamps(tick: number): void {
    if (!this.lampSeq || this.answered < this.lampSeq) return;
    if (!this.lampsSure) this.lampsSure = tick + LOOKED;
    if (tick >= this.lampsSure || this.lampsKnown.some((s) => s.state === "awake" && this.waylamps.some((w) => w.index === s.index && w.state === "awake"))) { this.lampSeq = this.lampsSure = 0; this.showLamps(); }
  }

  /** The room's numbers, as they are if it has played everything that was counted here, or else as far as they are larger. */
  takeProfile(m: Profile): void {
    this.known = m; this.more = false; this.countSure = 0;
    if (m.ack >= this.countSeq) { this.adopt(m); return; }
    for (const k of m.seen) this.seen.add(k);
    for (const k of m.cards) this.cards.add(k);
    // Whatever is counted, by name or not: no counter ever goes back. Only the clock of the lesson stays as it is, see adopt().
    const most = (a: Record<string, unknown>, b: Record<string, unknown>) => {
      for (const [k, n] of Object.entries(b)) if (typeof n === "number") a[k] = Math.max(Number(a[k] ?? 0), n); else if (n && typeof n === "object") most((a[k] ??= {}) as Record<string, unknown>, n as Record<string, unknown>);
    };
    most(this.stats as unknown as Record<string, unknown>, { ...m.stats, sailNext: null });
    this.goal = Math.max(this.goal, m.goal);
    this.counted = this.count();
  }
  private adopt(m: Profile): void {
    const only = (have: Set<string>, all: readonly string[]) => { have.clear(); for (const k of all) have.add(k); };
    only(this.seen, m.seen); only(this.cards, m.cards);
    // The lesson about the glider is given by the room, which counts the time to the next one on its own clock.
    this.stats = { ...structuredClone(m.stats), sailNext: Infinity };
    this.goal = m.goal;
    const p = this.player;
    p.home = { ...m.home }; p.camp = { ...m.camp }; p.fallen = m.fallen && { ...m.fallen };
    advanceGuide(this);                                                      // the room may be a few ticks behind with it
    this.countSeq = this.countSure = 0; this.counted = this.count();
  }
  /** What was counted here and never there did not happen. The room has nothing new to say then, so its last word is taken once more. */
  private settleCounts(tick: number): void {
    if (!this.countSeq || this.answered < this.countSeq) return;
    if (!this.countSure) this.countSure = tick + COUNTED;
    else if (tick >= this.countSure && !this.more && this.known) this.adopt(this.known);
  }

  /** What the game says to this maker. A line that is known already, because the own hands brought it up, is not said twice. */
  takeLines(list: readonly Saying[]): void {
    for (const { id, next } of list) {
      if (!Object.hasOwn(NOTICE_TEXT, id) || this.tick - (this.spoken.get(id) ?? -Infinity) < seconds(NOTICE)) continue;
      if (next) super.sayNext(id); else super.say(id);
    }
  }
  override say(id: NoticeId): void { if (this.mute) return; this.spoken.set(id, this.tick); super.say(id); }

  takeSigns(b: SignBatch): void {
    for (const { by, ...rest } of b.signs) {
      const c: SharedCue = by && by !== this.you ? { ...rest, by } : rest;
      if (c.type === "flameHolds" && this.tick - (this.caught.get(`${c.x},${c.y},${c.z}`) ?? -Infinity) < seconds(STORM.hold)) continue;
      if (!BODILY.has(c.type)) super.cue(c);
      else if (this.coming.length < MOST_CUES && (c.type !== "warmAir" || this.friendSteps)) this.coming.push({ at: b.tick, cue: c });
    }
  }
  private giveSigns(): void {
    const { at } = this.playout;
    if (this.coming.some((s) => s.at <= at)) {
      for (const s of this.coming) if (s.at <= at) super.cue(s.cue);
      this.coming = this.coming.filter((s) => s.at > at);
    }
    if (!this.friendSteps) return;
    const p = this.player;
    for (const [id, track] of this.tracks) {
      if (track.last.kind !== "maker" || track.from > at || track.goneAt <= at) { this.treads.delete(id); continue; }
      const v = track.sample(at, this.walker, this.playout.latest), next = this.treads.get(id), far = v.stride + (len2(v.vx, v.vz) > 5.4 ? 2.3 : 1.7);
      if (next === undefined || Math.abs(next - v.stride) > 3) { this.treads.set(id, far); continue; }
      if (v.stride < next) continue;
      this.treads.set(id, far);
      if (Math.hypot(v.x - p.x, v.y - p.y, v.z - p.z) > STEPS) continue;
      const rung = blockDef(this.world.get(Math.floor(v.x), Math.floor(v.y + 0.4), Math.floor(v.z))), on = rung.shape === "ladder" ? rung : this.underfoot(v.x, v.y, v.z);
      if (on) super.cue({ type: "footfall", block: on.key, x: v.x, y: v.y, z: v.z, by: id } as SharedCue);
    }
  }
  private readonly walker: Shown = blank({ id: 0, kind: "maker", x: 0, y: 0, z: 0, yaw: 0, pitch: 0, action: "idle", since: 0, stride: 0, hurt: 0, tint: 0.5, item: null, count: 0, friend: false, away: false, burning: false, shorn: false, offhand: null, worn: [null, null, null, null], draw: 0, rider: 0, owner: 0, hurting: false, young: false, fond: false, rests: false });
  /** Each crack marks a stroke. Coalesce late bursts and older clients that send continuous progress. */
  private strokeOf(e: Crack): void {
    const key = `${e.by},${e.x},${e.y},${e.z}`, block = blockDef(this.world.get(e.x, e.y, e.z)).key;
    if (e.amount <= 0 || block === "air" || this.tick - (this.strokes.get(key) ?? -Infinity) < 10) return;
    if (this.strokes.size > 32) this.strokes.clear();
    this.strokes.set(key, this.tick);
    super.cue({ type: "digStroke", block, amount: e.amount, x: e.x + 0.5, y: e.y + 0.5, z: e.z + 0.5, by: e.by } as SharedCue);
  }

  private hitNow(e: Extract<SimEvent, { type: "hit" }>): void {
    const c = this.ghosts.get(e.target);
    if (c && e.amount > 0) c.hurt = 1;
    this.emit(e);
  }

  /** Other players are shown in the recent past. A hit, its flash and a
   * possible death all belong to the same frame as the edge of the blade. */
  private giveImpacts(): void {
    let keep = 0;
    for (const row of this.impacts) {
      if (row.at > this.playout.at) { this.impacts[keep++] = row; continue; }
      this.hitNow(row.hit);
      if (row.end) this.emit(row.end);
    }
    this.impacts.length = keep;
  }

  takeEvents(list: readonly FarEvent[]): void {
    for (const e of list) {
      if (e.type === "digProgress") {
        const track = this.tracks.get((e as Crack).by);
        this.strokeOf(e as Crack);
        if (track && e.amount > 0) this.handMarks.dug(track, this.playout.latest, e, this.world);
      }
      if (e.type === "pickup" || e.type === "fainted" || e.type === "dawn") this.more = true;
      if (e.type === "pickup") { this.gained(e.item, e.count); continue; }     // counts it, finds its cards and tells the HUD
      if (e.type === "fainted") { this.stats.faints++; this.player.meal = null; if (e.lost) this.player.fallen = { x: e.x, y: e.y, z: e.z, minutes: DROP.fell / 60 }; }
      if (e.type === "hurt" && e.target === this.you) this.struck();
      if (e.type === "dawn") this.stats.dawns++;
      if (e.type === "hit") {
        const { contactTick, ...hit } = e;
        if (hit.striker === undefined) {
          this.hitNow(hit.target === this.you ? { ...hit, target: this.player.id } : hit);
        } else if (hit.striker === this.you) {
          const b = this.blade;
          if (b && hit.target === b.target && this.tick - b.start >= STRIKE_TICKS && b.reply === Infinity) {
            b.reply = (this.tick + 1 - b.start) / TICK_HZ;
            b.point = hit;
          }
          this.hitNow({ ...hit, striker: this.player.id });
        } else {
          const track = this.tracks.get(hit.striker), at = contactTick ?? this.playout.latest;
          if (track?.last.kind === "maker") this.handMarks.hit(track, at, hit);
          const far = { ...hit, striker: 0 };
          if (track && at > this.playout.at && this.impacts.length < MOST_EVENTS) this.impacts.push({ at, hit: far });
          else this.hitNow(far);
        }
        continue;
      }
      if (e.type === "defeated") {
        const strike = this.impacts.findLast(row => row.hit.target === e.target);
        if (strike) { strike.end = e; continue; }
      }
      this.emit(e.type === "hurt" && e.target === this.you ? { ...e, target: this.player.id } : e);
    }
    if (this.more) this.counted = this.count();                              // the room's own news is nothing it still has to answer
  }

  /** Mirror the room's interrupted use and preserve simultaneous strikes. */
  private struck(): void {
    const p = this.player;
    p.hurt = 1; p.meal = null; p.draw = 0; p.fishing = p.grapple = null;
    this.gesture(p, "hurt", 0.3);
  }

  /** Compares the room's maker with ours at the same tick, and if they differ plays our newer inputs again from there. */
  private reconcile(s: SelfState): void {
    if (s.ack < this.base) return;                                            // about the time before this connection
    this.answered = s.ack;
    // The room tells of a hit before it answers the tick of the contact. An answer without one is a miss, and nothing holds the blade any longer.
    const b = this.blade;
    if (b && b.reply === Infinity && s.ack >= b.seq + STRIKE_TICKS) b.reply = (this.tick + 1 - b.start) / TICK_HZ;
    const p = this.player;
    while (this.past.length && this.past[0].seq < s.ack) this.past.shift();
    const then = this.past[0]?.seq === s.ack ? this.past.shift()! : null, waiting = this.past.length;
    this.ledger.settle(s.ack);
    // The room may have refused the very chest that is open here.
    this.closeGone();
    this.settleBags(s.ack);

    const jumped = this.moved >= 0 && s.moved !== this.moved, first = this.moved < 0;
    this.moved = s.moved;
    if (jumped) dropRow(p);                                                    // the room carried the maker off: a row begun before ends here too
    // Health and hunger are the room's word, except for a bite it has not heard of yet. Breath is counted here too, and put right for the ticks under way.
    p.health = s.health; p.fire = s.fire;
    // Never bring back a line the guest just reeled in. The room owns the time of the next dip.
    if (s.ack >= this.castSeq) p.fishing = s.fishing ? { ...s.fishing, age: s.fishing.age + waiting } : null;
    if (s.ack >= this.mealSeq) { p.food = s.food; p.lasting = s.lasting; p.effort = s.effort; p.boosts = s.boosts.map((b) => ({ kind: b.kind, left: b.left - waiting })).filter((b) => b.left > 0); }
    if (then) { const air = s.air - then.air; if (Math.abs(air) > 0.01) for (const q of [p, ...this.past]) q.air = clamp(q.air + air, 0, 1); } else if (!waiting) p.air = s.air;
    p.shield = Math.max(0, s.shield - waiting); p.calm = s.calm + waiting; p.hurt = Math.max(p.hurt, s.hurt);
    if (!then && !first && !jumped && s.ack !== this.base) return;

    const same = then && Math.abs(then.x - s.x) + Math.abs(then.y - s.y) + Math.abs(then.z - s.z) < 0.01 && Math.abs(then.vx - s.vx) + Math.abs(then.vy - s.vy) + Math.abs(then.vz - s.vz) < 0.05
      && then.bits === s.bits && then.ride === s.ride && (then.rest > 0) === (s.rest > 0);
    if (same || (s.ack === this.base && !jumped && !first && this.past.length)) return;
    const old = { x: p.x, y: p.y, z: p.z };
    this.replay(s);
    const dx = p.x - old.x, dy = p.y - old.y, dz = p.z - old.z, far = Math.hypot(dx, dy, dz);
    p.px += dx; p.py += dy; p.pz += dz;
    if (first) return;
    if (far > 0.001) { this.corrections.count++; if (!jumped) this.corrections.largest = Math.max(this.corrections.largest, far); }
    if (jumped || far > 4) { this.shove = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 }; p.px = p.x; p.py = p.y; p.pz = p.z; return; }
    const v = this.shove; v.x -= dx; v.y -= dy; v.z -= dz; v.px -= dx; v.py -= dy; v.pz -= dz;
  }

  /** Puts the maker where the room had it, then lets the feet, and only the feet, do again what they did since. */
  private replay(s: SelfState): void {
    const p = this.player, keep = {
      meal: p.meal, draw: p.draw, guard: p.guard, boosts: p.boosts, shield: p.shield, calm: p.calm, hurt: p.hurt, health: p.health, food: p.food, lasting: p.lasting, effort: p.effort, air: p.air, fire: p.fire,
      mend: p.mend, bite: p.bite, yaw: p.yaw, pitch: p.pitch, slot: p.slot, ease: p.ease, stride: p.stride, nextStep: p.nextStep, gesture: p.gesture, gestureEnd: p.gestureEnd,
    }, { sails, glided, ridden: rode } = this.stats;
    p.x = s.x; p.y = s.y; p.z = s.z; p.vx = s.vx; p.vy = s.vy; p.vz = s.vz; p.peak = s.peak; setMotionBits(p, s.bits);
    p.footed = s.footed; p.aloft = s.aloft; p.coyote = s.coyote; p.jumpBuffer = s.jumpBuffer; p.grapple = s.grapple; p.rest = s.rest; p.ride = s.ride;
    if (s.ride && s.mount) {
      const c = this.ghost(s.ride, "horse");
      Object.assign(c, { x: s.x, y: s.y - RIDER.seat, z: s.z, ...s.mount });
      if (!this.creatures.includes(c)) this.creatures.push(c);
    }
    this.mute = true; this.rules = "feet"; p.draw = p.guard = 0;
    try {
      for (const h of this.past) {
        p.yaw = h.input.yaw; p.pitch = h.input.pitch;
        p.meal = h.busy ? { slot: -1, item: "", left: 9999 } : null;
        if (p.rest > 0) this.lie(p, h.input); else this.move(p, h.input);
        if (h.began) { p.ride = h.began.ride; p.grapple = h.began.grapple; if (h.began.rest) { p.rest = h.began.rest; p.x = h.began.x; p.y = h.began.y; p.z = h.began.z; p.vx = p.vy = p.vz = 0; } }
        updateVitals(this, p);
        Object.assign(h, this.remember(p, h.seq, h.input, h.busy, h.began), { air: h.air });
      }
    } finally { this.mute = false; this.rules = "hands"; Object.assign(p, keep); Object.assign(this.stats, { sails, glided, ridden: rode }); }
  }

  private settleBags(ack: number): void {
    if (ack < this.bagSeq) return;                                            // the room has not played our newest change yet
    const { pack, box } = this, p = this.player;
    if (pack) { const mine = flat(p.slots); if (pack.length !== mine.length || pack.some((n, i) => n !== mine[i])) p.slots = slotsOf(pack); }
    if (!box) return;
    this.box = null;
    if (!box.fire) { this.containers.set(box.id, slotsOf(box.slots)); return; }
    // It goes on burning here by the same rule, so the room need not send every flicker.
    const [burn, full, cook] = box.fire;
    this.furnaces.set(box.id, { slots: slotsOf(box.slots), burn, full, cook, at: box.at });
  }

  // ---- everybody else ------------------------------------------------------------------------------------------------

  private ghost(id: number, kind: CreatureKind): Creature {
    let c = this.ghosts.get(id);
    if (!c) {
      c = { ...createCreature(this, kind, 0, 0, 0), id, bare: 0, tint: 0.5 };
      this.ghosts.set(id, c);
    }
    return c;
  }
  /** Sets creatures and drops to where they will be at the next slow tick, so the frame can blend toward it. */
  private showOthers(): void {
    const at = this.playout.at + SLOW_TICK, creatures: Creature[] = [], drops: Drop[] = [], ride = this.player.ride;
    for (const [id, track] of this.tracks) {
      const pending = this.impacts.length > 0 && this.impacts.some(row => row.hit.target === id);
      if (track.goneAt <= at && !pending) { this.tracks.delete(id); this.ghosts.delete(id); this.piles.delete(id); this.shown.delete(id); this.blows.delete(id); continue; }
      const kind = track.last.kind;
      if (kind === "maker" || track.from > at + 1) continue;
      let v = this.shown.get(id);
      const fresh = !v;
      if (!v) this.shown.set(id, (v = blank(track.last)));
      const blow = kind === "zombie" ? this.blows.get(id) : undefined;
      track.sample(blow?.approach(at, this.playout.latest) ?? at, v, this.playout.latest);
      const s = v.state;
      if (kind === "thing") {
        let d = this.piles.get(id);
        if (!d) this.piles.set(id, (d = { id, item: s.item ?? "", count: s.count, x: v.x, y: v.y, z: v.z, px: v.x, py: v.y, pz: v.z, vx: 0, vy: 0, vz: 0, age: 0, hold: 0, ground: true }));
        else { d.px = d.x; d.py = d.y; d.pz = d.z; d.x = v.x; d.y = v.y; d.z = v.z; }
        d.count = s.count; d.age = Math.max(0, (at - s.since) / 60);
        if (s.inFlight) {
          // Follow the tangent of the same track used to place the arrow. Keep it
          // through a late packet and wait for two samples to know its direction.
          if (v.vx || v.vy || v.vz) { d.vx = v.vx; d.vy = v.vy; d.vz = v.vz; }
          if (!d.vx && !d.vy && !d.vz) continue;
          d.inFlight = true;
        }
        if (s.carrier) d.fetch = { wolf: s.carrier, carrying: true };
        else if (d.fetch) delete d.fetch;
        drops.push(d);
        continue;
      }
      const c = this.ghost(id, kind);
      creatures.push(c);
      c.friend = s.friend; c.owner = s.owner === this.you ? this.whose() : ""; c.tint = s.tint; c.fire = s.burning ? 1 : 0; c.bare = s.shorn ? 1 : 0;
      c.young = s.young ? 1 : 0; c.fond = s.fond ? 1 : 0; c.rest = s.rests ? 1 : 0;
      c.health = s.hurting ? 1 : mostHealth(c);
      if (id === ride) continue;                                             // you steer this one yourself
      if (!fresh) this.pace(c);
      c.px = fresh ? v.x : c.x; c.py = fresh ? v.y : c.y; c.pz = fresh ? v.z : c.z; c.pyaw = fresh ? v.yaw : c.yaw; c.ppitch = fresh ? v.pitch : c.pitch;
      c.x = v.x; c.y = v.y; c.z = v.z; c.yaw = v.yaw; c.pitch = v.pitch; c.vx = v.vx; c.vy = v.vy; c.vz = v.vz; c.stride = v.stride;
      c.action = s.action; c.actionTick = this.tick + SLOW_TICK - (at - s.since); c.hurt = Math.max(pending ? 0 : v.hurt, c.hurt - SDT * 3);
    }
    const own = ride ? this.ghosts.get(ride) : undefined;
    if (own && !creatures.includes(own)) creatures.push(own);
    this.creatures = creatures; this.drops = drops;
  }

  /** Match a strike on this player to the room's damage clock. Observers
   * see both bodies on the usual delayed track. */
  private showBlows(): void {
    const { latest } = this.playout, now = this.playout.now(this.clock());
    for (const [id, blow] of this.blows) {
      const c = this.ghosts.get(id), track = this.tracks.get(id), past = this.shown.get(id)?.state;
      if (!c || !track || !past) continue;
      const { last } = track, strikes = last.action === "strike";
      if (strikes && blow.mine && last.since === blow.since) {
        c.action = "strike";
        c.actionTick = this.tick - (blow.hands(now, latest, track.goneAt) - blow.since);
      } else if (past.action === "strike" && past.since <= blow.ahead) {
        // Don't replay a completed or interrupted strike as the track catches up.
        c.action = strikes ? "idle" : last.action;
        c.actionTick = this.tick - Math.max(0, strikes ? 0 : now - last.since);
      }
    }
  }

  /** The other makers as they are drawn now: id, name, place and pose. */
  others(): readonly ActorView[] { return this.friends; }

  override view(alpha: number): SimView {
    const v = super.view(alpha), a = clamp(alpha, 0, 1), s = this.shove, list = this.everyone, at = this.playout.at + a;
    const dx = lerp(s.px, s.x, a), dy = lerp(s.py, s.y, a), dz = lerp(s.pz, s.z, a), me = v.actors[0];
    const b = this.blade;
    // A blade that met nothing here has no reply to wait for. Should the room count a hit after all, it is still
    // heard and seen where it was, but the swing is through by then and does not go back.
    if (b && !me.missed && me.action === "strike" && me.held === b.item && this.player.actionTick === b.start) {
      me.actionTime = bladeTime(me.actionTime, b.reply);
      if (b.point) me.contact = b.point;
    }
    // Everybody sees the body that their friends see.
    me.avatar = avatarOf(this.you, this.crew.find((c) => c.id === this.you)?.skin);
    me.x += dx; me.y += dy; me.z += dz; v.eye.x += dx; v.eye.y += dy; v.eye.z += dz;
    list.length = 0;
    for (const o of v.actors) list.push(o);
    let n = 0;
    for (const [id, track] of this.tracks) {
      if (track.last.kind !== "maker" || track.from > at || track.goneAt <= at) continue;
      let w = this.shown.get(id);
      if (!w) this.shown.set(id, (w = blank(track.last)));
      track.sample(at, w, this.playout.latest);
      this.friends[n] = paint(this.friends[n], w, (at - w.state.since) / 60, this.crew.find((c) => c.id === id));
      this.friends[n].contact = this.handMarks.at(track, this.friends[n], w.state.since, this.world);
      this.friends[n].missed = w.state.action === "strike" && !this.friends[n].contact && this.friends[n].actionTime >= STRIKE_AT;
      list.push(this.friends[n++]);
    }
    this.friends.length = n;
    v.actors = list;
    return v;
  }

  // ---- rules that only the room may carry out ------------------------------------------------------------------------

  /** A hidden page plays nothing while the room goes on telling. What makes a noise for a moment then goes, what happened to the maker stays. */
  override emit(e: SimEvent): void {
    if (this.mute) return;
    if (e.type === "crafted") this.crafts++;
    if (this.untold >= MOST_EVENTS) {
      const kept = super.drain().filter((o) => !FLEETING.has(o.type)).slice(-MOST_EVENTS / 2);
      for (const o of kept) super.emit(o);
      this.untold = kept.length;
    }
    super.emit(e); this.untold++;
  }
  override drain(): SimEvent[] { this.untold = 0; return super.drain(); }
  /** What the own hands wake is the room's: here only a stand-in without a number stands in its place. */
  override cue(c: SimCue): void {
    if (this.mute || c.type === "woken") return;
    if (c.type === "flameHolds") this.caught.set(`${c.x},${c.y},${c.z}`, this.tick);
    super.cue(c);
  }
  private untold = 0;
  /** Predict the swing only. Damage feedback waits for the room. */
  override strike(_c: Creature): void {}
  override wound(): void { /* the room */ }
  override fallOut(): void { /* the room */ }
  override befriended(): void { /* the room counts how often a creature was fed */ }
  override addCreature(kind: CreatureKind): Creature { const c = this.ghost(LOCAL_IDS - 1, kind); this.ghosts.delete(c.id); return c; }
  /** Nothing falls here: what falls is the room's to say. */
  override toss(item: string, count: number, x: number, y: number, z: number): Drop { return { id: 0, item, count, x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, age: 0, hold: 0, ground: false }; }
  /** What lies in a chest or a furnace is known once the room has sent it; until then it looks empty. */
  override containerAt(x: number, y: number, z: number): Slots {
    const key = `${x},${y},${z}`;
    let have = this.containers.get(key);
    if (!have) this.containers.set(key, (have = emptySlots(CHEST)));
    return have;
  }
  override furnaceAt(x: number, y: number, z: number): Furnace {
    const key = `${x},${y},${z}`;
    let have = this.furnaces.get(key);
    if (!have) this.furnaces.set(key, (have = createFurnace(this.tick)));
    return have;
  }
  override riderOf(c: Creature): number | undefined {
    if (c.id === this.player.ride) return this.player.id;
    const on = this.tracks.get(c.id)?.last.rider;
    return on && on !== this.you ? on : undefined;
  }
  override occupied(x: number, y: number, z: number, tall: number): boolean {
    return super.occupied(x, y, z, tall) || this.friends.some((p) => p.x + BODY.half > x + 0.001 && p.x - BODY.half < x + 0.999 && p.z + BODY.half > z + 0.001 && p.z - BODY.half < z + 0.999
      && p.y + BODY.height > y + 0.001 && p.y < y + tall - 0.001);
  }
}

function paint(to: ActorView | undefined, v: Shown, time: number, member: CrewMember | undefined): ActorView {
  const s: ThingState = v.state, a = to ?? ({} as ActorView);
  a.id = s.id; a.kind = "maker"; a.x = v.x; a.y = v.y; a.z = v.z; a.yaw = v.yaw; a.pitch = v.pitch; a.vx = v.vx; a.vy = v.vy; a.vz = v.vz;
  a.action = s.action; a.actionTime = Math.max(0, time); a.stride = v.stride; a.held = s.item; a.hurt = v.hurt; a.tint = 0.5; a.name = member?.name;
  a.offhand = s.offhand; a.worn = s.worn; a.draw = s.draw; a.fishing = s.fishing; a.burning = s.burning; a.avatar = avatarOf(s.id, member?.skin);
  return a;
}

/**
 * The solo simulation, shared. The rules in src/sim are written for one maker, so this class puts each member in that
 * place while it acts, and gives every creature, drop and Waylamp the maker nearest to it. No rule is written twice.
 */
import { CREATURES } from "../src/content/creatures";
import { BLOCK, blockDef } from "../src/content/blocks";
import type { ToolDef } from "../src/content/items";
import type { NoticeId } from "../src/content/story";
import { DAY_TICKS, MOST, SLOT, SLOW_TICK, stateId, type BlockState, type Command, type CreatureKind, type HurtBy, type PlayerInput, type SimEvent, type Vec3 } from "../src/contract";
import { FIRST_OTHER } from "../src/net/limits";
import type { FarEvent, LampSite } from "../src/net/messages";
import { isSent, type SentCue } from "../src/net/signs";
import { Sim, landAround, rescue, type Mode, type SimCue } from "../src/sim";
import { duskEdge } from "../src/sim/clock";
import { kept, live, ridden, roomToRide, spawnCreatures, stays, type Creature } from "../src/sim/creatures/index";
import { MOST_CUES } from "../src/sim/cues";
import { isBelow } from "../src/sim/deep";
import { layDown, tendCast, tendLost, trimDrops, updateDrops, updateShots, type Drop, type Shot } from "../src/sim/drops";
import { closeUp } from "../src/sim/bag";
import { advanceGuide } from "../src/sim/guide";
import { useHands } from "../src/sim/hands";
import { tendHome } from "../src/sim/home";
import { copySlots, countOf, hasRoom, setSlots } from "../src/sim/inventory";
import { MAKER_ID, createMaker, type Maker } from "../src/sim/maker";
import { freeSpot, getUp, moveMaker } from "../src/sim/movement";
import { growLand } from "../src/sim/nature";
import { clamp, len2, len3 } from "../src/sim/num";
import { deepLamp } from "../src/sim/ring";
import { BODY, DROP, NOTICE, SDT, SLEEPY, SPAWN, seconds } from "../src/sim/tuning";
import { LAVA } from "../src/sim/variants";
import { keepPeace } from "../src/sim/peace";
import { updateVitals } from "../src/sim/vitals";
import { updateWaylamps, type WaylampSite } from "../src/sim/waylamps";
import type { Land } from "./land";
import type { Member } from "./member";

/** `to` hears it alone; without `to` everybody does, except `not`. */
export interface Told { event: FarEvent; to?: Member; not?: Member }
/** A line for one maker. `next`: after the one they are reading. */
export interface Said { id: NoticeId; next: boolean; to: Member }
/** A small sign for whoever is near, except `not`, whose own end has given it already. */
export interface Signed { cue: SentCue; not?: Member }

// The attack view trails the room by the round trip plus playout and input
// batching. Retain three quarters of a second for melee. Other interactions
// keep their shorter window. Terrain and the attacking maker stay current.
const LOOK_BACK = 24, MELEE_BACK = 45, PAST = 1 + Math.ceil(MELEE_BACK / SLOW_TICK);
/** Told to everybody, the maker who did it included: only the room knows them. */
const ALWAYS: ReadonlySet<SimEvent["type"]> = new Set(["hit", "defeated", "dusk", "dawn", "waylampLit", "tamed", "born", "exploded"] as const);
/** Told to everybody but the maker whose hands did it, because their own end has said it already. */
const OTHERS: ReadonlySet<SimEvent["type"]> = new Set(["shot", "sheared", "fuse", "splash"] as const);
/** Told to one maker alone. */
const OWN: ReadonlySet<SimEvent["type"]> = new Set(["pickup", "fainted", "toolBroke"] as const);
/** Steps around a maker, and around a bed or a chest, in which nobody else may pour out lava. */
const LAVA_NEAR = 6, LAVA_HOME = 5;

export class SharedSim extends Sim {
  readonly members = new Set<Member>();
  readonly land: Land;
  /** Everything that happened since the room last looked. */
  told: Told[] = [];
  said: Said[] = [];
  signs: Signed[] = [];
  /** Set when something was refused because the world holds as much as it may, or as the store has room for. */
  refusedFull = false;
  /** Chests and furnaces that may stand here. Past it nobody can set down another. */
  mostBoxes = Infinity;
  /** Tame creatures that may live here. All of them are stored, so past it nobody makes another friend. */
  mostTame = Infinity;
  /** Whether wild creatures turn up by themselves. Tests that watch one creature switch it off. */
  lively = true;
  /**
   * Hears of a rule that broke. The creature, shot or maker it happened to sits that moment out, and the world goes on for
   * everybody else. The room writes it to its log; without a room, in a test, it is thrown.
   */
  trouble: (what: string, e: unknown) => void = (_, e) => { throw e; };
  private who: Member | null = null;
  private readonly nobody: Maker;
  private past: { tick: number; at: Map<number, Vec3> }[] = [];
  private turn = 0;
  /** Set while the hands and feet of a maker are at work: what they do is said by their own end as well. */
  private acting = false;
  /** The Waylamp whose rules run right now. */
  private tended: WaylampSite | null = null;

  constructor(land: Land, mode: Mode) {
    super({ world: land, mode, spawn: land.spawn, waylamps: land.waylamps });
    this.land = land;
    this.nobody = this.player;
    this.nextFree = FIRST_OTHER;
  }

  // ---- steps of the solo game that a room takes one by one ------------------------------------------------------------
  // The solo simulation keeps these to itself, because it always takes them in one go. Each is reached in one place only.

  /** Id the next creature, drop or shot gets. */
  get nextFree(): number { return this["nextId"]; }
  set nextFree(id: number) { this["nextId"] = id; }
  /** Carries out one command of the maker whose turn it is. */
  order(c: Command): void {
    const m = this.who, box = this.open && m ? this.openBox() : null;
    if (!m || !box) { this["run"](c); return; }
    // Two may have their hands in one chest. Whoever guessed wrong about what it held is shown it anew.
    m.boxAgain = true;
    if (!this.land.tight) { this["run"](c); return; }
    // The store has no room: nothing may leave a chest larger than it was, counted as it is stored. Taking something out never does.
    const size = JSON.stringify(box).length, had = copySlots(box), own = copySlots(this.player.slots), drops = this.drops.length;
    this["run"](c);
    if (JSON.stringify(box).length <= size) return;
    setSlots(box, had); setSlots(this.player.slots, own); this.drops.length = drops;
    this.refusedFull = true;
  }
  /** One tick of lying down. */
  lie(input: PlayerInput): void { this["resting"](input); }
  /** Settles which pose a body is seen in. */
  strikePose(p: Maker): void { this["pose"](p); }

  present(): Member[] { return [...this.members].filter((m) => m.present); }

  /**
   * Runs rules with one member in the maker's place. `id` 1 makes the solo rules count its work as the maker's own. A blast or an arrow
   * reaches others in the middle of somebody's turn, so one turn may go inside another.
   */
  as<T>(m: Member, id: number, run: () => T): T {
    const outer = this.who;
    if (outer === m) return run();
    const was = this.player.id, { acting } = this;
    if (outer) this.leave(outer);
    this.enter(m, id); this.acting = false;
    try { return run(); } finally {
      this.leave(m); this.acting = acting;
      if (outer) this.enter(outer, was); else { this.player = this.nobody; this.who = null; }
    }
  }
  private enter(m: Member, id: number): void {
    this.who = m; this.player = m.maker; m.maker.id = id;
    this.seen = m.seen; this.cards = m.cards; this.stats = m.stats; this.goal = m.goal; this.open = m.open; this.aim = m.aim; this.hush = m.hush; this.bright = m.bright;
  }
  private leave(m: Member): void {
    m.maker = this.player; m.maker.id = m.id;
    m.goal = this.goal; m.open = this.open; m.aim = this.aim; m.hush = this.hush; m.bright = this.bright;
  }
  /** The member a body belongs to, whoever's turn it is. */
  private memberOf(p: Maker): Member | undefined { for (const m of this.members) if (m.maker === p) return m; return undefined; }

  private attempt(what: string, run: () => void): boolean { try { run(); return true; } catch (e) { this.trouble(what, e); return false; } }

  // ---- one maker, one 60 Hz tick ------------------------------------------------------------------------------------

  /**
   * Plays one input exactly as the solo game would. `offset` is the tick inside this step; `seen` is the server tick the
   * client was looking at. Without `hands` only the body goes on, see idle().
   */
  play(m: Member, input: PlayerInput, commands: readonly Command[], offset: number, seen: number, hands = true): void {
    const now = this.tick;
    if (m.unsure) this.find(m);
    this.tick = now + offset;
    try { this.as(m, MAKER_ID, () => {
      const p = this.player;
      p.yaw = input.yaw; p.pitch = input.pitch;
      const slot = clamp(input.slot, 0, SLOT.pack - 1);
      if (slot !== p.slot) { p.slot = slot; p.meal = null; p.draw = 0; }
      this.acting = true;
      for (const c of commands) this.order(c);
      if (p.rest > 0) this.rest(m, input);
      else {
        const mount = p.ride ? this.creatures.find((c) => c.id === p.ride) : undefined;
        if (p.ride && !mount) p.ride = 0;
        if (mount) {
          ridden(this, p, mount, input);
          if (input.crouch) this.leaveMount();
          p.jumpWas = input.jump;
        } else moveMaker(this, p, input);
        if (hands) this.hands(m, p, input, seen);
      }
      this.acting = false;
      updateVitals(this, p);
      if (p.y < -12) this.fallOut(p);
      this.strikePose(p);
      const shot = this.shots[this.shots.length - 1];
      if (shot?.from === MAKER_ID) shot.from = m.id;
    }); } finally { this.tick = now; this.acting = false; }
  }

  /** Aims at creatures where this client saw them, within reason, so a strike that looked true is true. */
  private hands(m: Member, p: Maker, input: PlayerInput, seen: number): void {
    const melee = !input.secondary && (input.primary || p.stroke?.left === 1);
    const age = this.tick - seen;
    const frame = (melee || input.secondary) && age >= 0 && age <= (melee ? MELEE_BACK : LOOK_BACK)
      ? this.past.reduce<(typeof this.past)[number] | null>((a, b) => !a || Math.abs(b.tick - seen) < Math.abs(a.tick - seen) ? b : a, null)
      : null;
    if (!frame) { useHands(this, p, input); this.oneRider(m); return; }
    const back: [Creature, number, number, number][] = [];
    for (const c of this.creatures) {
      const was = frame.at.get(c.id);
      if (!was || c.id === p.ride || len2(c.x - p.x, c.z - p.z) > 10) continue;
      back.push([c, c.x, c.y, c.z]);
      c.x = was.x; c.y = was.y; c.z = was.z;
    }
    try { useHands(this, p, input); } finally { for (const [c, x, y, z] of back) { c.x = x; c.y = y; c.z = z; } }
    // It is back where it is by now, and there has to be room for the rider there as well.
    const on = back.find(([c]) => c.id === p.ride);
    if (on && !roomToRide(this, on[0])) p.ride = 0;
    this.oneRider(m);
  }
  /** A horse carries one maker. */
  private oneRider(m: Member): void {
    if (m.maker.ride) for (const o of this.members) if (o !== m && o.maker.ride === m.maker.ride) { m.maker.ride = 0; return; }
  }
  /** Night passes only when everyone who is here rests, so nobody is thrown out of what they are doing. */
  /** How many of those who are here rest while the night waits for the others. Nothing holds it up before the third step of dusk. */
  sleepers(): { n: number; of: number } {
    const here = this.present(), n = here.filter((m) => m.maker.rest > 0).length;
    return this.duskStep >= SLEEPY && n > 0 && n < here.length ? { n, of: here.length } : { n: 0, of: 0 };
  }
  private rest(m: Member, input: PlayerInput): void {
    const p = this.player, here = this.present();
    if (this.duskStep >= SLEEPY && p.rest <= 3 && here.some((o) => o !== m && (o.maker.rest === 0 || o.maker.rest > 3))) {
      // Said once, when there is nothing left to wait for but the others.
      if (p.rest === 3 && here.some((o) => o.maker.rest === 0)) this.say("rest_wait");
      p.rest = 2;
      if (input.jump || Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.5) { p.rest = 0; getUp(this, p); }
      return;
    }
    const before = this.dayTick;
    this.lie(input);
    if (this.dayTick === before) return;
    for (const o of here) if (o !== m && o.maker.rest > 0) { o.maker.rest = 0; getUp(this, o.maker); }
  }

  /**
   * Keeps a body falling and floating while its client is silent. That is no news from the hands: what they were at stands still, a drawn bow and a
   * raised shield, a bite, a block half dug and a row half laid, and goes on with the next tick that comes, for the ticks of the silence are still
   * under way. Whoever is away altogether is no longer seen digging, and does not run out of breath either.
   */
  idle(m: Member, offset: number): void {
    const p = m.maker, { health, food, lasting, effort, air, fire } = p;
    if (p.meal) p.meal.left++;
    this.play(m, { tick: 0, moveX: 0, moveZ: 0, yaw: p.yaw, pitch: p.pitch, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: p.slot, flyToggle: false }, [], offset, 0, false);
    if (m.present || !this.members.has(m)) return;
    if (p.dig) { m.digging = { x: p.dig.x, y: p.dig.y, z: p.dig.z, amount: 0 }; p.dig = null; }
    p.health = Math.max(p.health, health); p.food = Math.max(p.food, food); p.lasting = Math.max(p.lasting, lasting); p.effort = Math.min(p.effort, effort); p.air = Math.max(p.air, air); p.fire = Math.min(p.fire, fire);
  }

  // ---- the world, 20 times a second -----------------------------------------------------------------------------------

  advance(): void {
    const here = this.present(), n = Math.floor(this.tick / SLOW_TICK) + 1;
    for (let i = 0; i < SLOW_TICK; i++) this.clock();
    this.tick += SLOW_TICK;
    for (const m of this.members) this.attempt("maker", () => this.as(m, m.id, () => {
      this.lookAround();
      if (n % 20 === m.seat % 20) { tendHome(this); tendLost(this); keepPeace(this); }
      if (n % 5 === 0 && m.present) advanceGuide(this);
    }));
    if (here.length) {
      this.moveCreatures(here);
      this.moveShots(here);
      this.moveDrops(here);
      for (const w of this.waylamps) this.attempt("waylamp", () => this.tendLamp(here, w));
      // Each maker gets a chance to meet something about once a second, however many are here.
      if (this.lively && n % Math.max(3, Math.round(20 / here.length)) === 0) this.attempt("settling", () => this.settle(here[this.turn++ % here.length], here));
      if (n % 4 === 2 && !this.land.full) this.attempt("growing", () => this.as(here[this.turn++ % here.length], MAKER_ID, () => growLand(this)));
    }
    this.attempt("the land", () => this.tendLand(n, !this.land.full));
    this.past.push({ tick: this.tick, at: new Map(this.creatures.map((c) => [c.id, { x: c.x, y: c.y, z: c.z }])) });
    if (this.past.length > PAST) this.past.shift();
  }

  /**
   * Somebody who is about to be let in starts where the story of this world stands, whatever they missed. The lesson about the
   * glider waits until they are here to hear it.
   */
  catchUp(m: Member): void {
    const { sailNext } = m.stats;
    m.stats.sailNext = Infinity;
    try { this.as(m, m.id, () => advanceGuide(this)); } finally { m.stats.sailNext = sailNext; }
  }
  /** The land may have changed under a maker who was away. As soon as it is there to look at, whoever is stuck in it is set down where there is room. */
  find(m: Member): void {
    const p = m.maker;
    if (!m.unsure || p.rest > 0 || p.ride || !landAround(this, p.x, p.z)) return;
    const done = rescue(this, p);
    m.unsure = done === "waits";
    if (done !== "stays") m.moved++;
  }

  private clock(): void {
    this.dayTick++;
    const step = duskEdge(this.dayTick);
    if (step) this.emit({ type: "dusk", step });
    if (this.dayTick % DAY_TICKS !== 0) return;
    this.dayTick = 0; this.days++;
    for (const m of this.members) m.stats.dawns++;
    this.emit({ type: "dawn" });
  }

  /** The maker a creature or a storm has to do with. Someone who just fainted or is away only counts if nobody else does. */
  private nearest(here: readonly Member[], x: number, z: number, y?: number): Member {
    let best = here[0], at = Infinity;
    for (const m of here) {
      const p = m.maker, d = len2(p.x - x, p.z - z) + (y === undefined ? 0 : Math.abs(p.y - y)) + (p.shield >= 60 ? 1000 : 0);
      if (d < at) { at = d; best = m; }
    }
    return best;
  }
  /** Member id each blow with the whole body is meant for. Only while it lasts, half a second at most, and it goes with the creature. */
  private readonly aimed = new WeakMap<Creature, number>();
  /**
   * Whom a wild creature has to do with. A blow that began goes on at the one it began at: somebody who steps in behind it at the last moment is
   * nearer, and would turn it into a miss for both. Whoever left, fainted or cannot be hurt any more lets go of it.
   */
  private foe(here: readonly Member[], c: Creature): Member {
    const id = this.aimed.get(c), m = id === undefined ? undefined : here.find((o) => o.id === id);
    return m && m.maker.health > 0 && m.maker.shield < 60 ? m : this.nearest(here, c.x, c.z, c.y);
  }

  private moveCreatures(here: readonly Member[]): void {
    const gone = new Set<number>(), carried = new Set([...this.members].map((m) => m.maker.ride));
    for (const c of [...this.creatures]) {
      if (carried.has(c.id)) { c.age += SDT; continue; }
      if (!this.creatures.includes(c)) continue;
      // A tame one has to do with its owner alone. While they are away it waits where it is.
      const owner = c.friend ? here.find((o) => o.userId === c.owner) : undefined, m = owner ?? this.foe(here, c), d = len2(c.x - m.maker.x, c.z - m.maker.z);
      // A wild one that breaks the rules goes. A tame one is somebody's, so it only stands still.
      const fine = this.attempt(c.kind, () => this.as(m, m.id, () => {
        if (!stays(this, c, d)) { gone.add(c.id); return; }
        if (!this.world.isLoaded(Math.floor(c.x), Math.floor(c.z))) return;
        const { sit } = c;
        if (c.friend && !owner) c.sit = true;
        live(this, c, d);
        if (c.friend && !owner) c.sit = sit;
      }));
      if (!fine && !kept(c)) gone.add(c.id);
      if (c.mood === "maul" || c.mood === "spent") this.aimed.set(c, m.id); else this.aimed.delete(c);
    }
    if (gone.size) this.dismiss((c) => gone.has(c.id));
  }

  /** A maker's shot can strike creatures, a creature's shot the maker nearest to it. Friends never hit each other. */
  private moveShots(here: readonly Member[]): void {
    if (!this.shots.length) return;
    const groups = new Map<Member, Shot[]>();
    for (const s of this.shots) {
      const m = [...this.members].find((o) => o.id === s.from) ?? (s.from < FIRST_OTHER ? null : this.nearest(here, s.x, s.z));
      if (m) { const g = groups.get(m); if (g) g.push(s); else groups.set(m, [s]); } else layDown(this, s);
    }
    const left: Shot[] = [];
    for (const [m, shots] of groups) { this.shots = shots; if (this.attempt("shots", () => this.as(m, m.id, () => updateShots(this)))) left.push(...this.shots); }
    this.shots = left;
  }

  /** A drop belongs to whoever is closest and has room for it. What somebody threw away belongs to anybody else first. */
  private moveDrops(here: readonly Member[]): void {
    if (!this.drops.length) return;
    this.drops = trimDrops(this.drops);
    const groups = new Map<Member, Drop[]>();
    for (const d of this.drops) {
      if (d.cast) tendCast(d, here.find((m) => m.id === d.cast!.by)?.maker);
      // While the wolf carries it, only the thrower can receive it. On disconnect the same drop resumes falling.
      const owner = d.fetch && here.find((m) => m.id === d.by);
      if (d.fetch && !owner) delete d.fetch;
      const able = here.filter((m) => m.id !== d.cast?.by && len2(m.maker.x - d.x, m.maker.z - d.z) < 4 && hasRoom(m.maker.slots, d.item, 1));
      const m = d.fetch?.carrying && owner ? owner : this.nearest(able.length ? able : here, d.x, d.z, d.y);
      const g = groups.get(m); if (g) g.push(d); else groups.set(m, [d]);
    }
    const left: Drop[] = [];
    // Things on the ground are never lost to an error. What somebody already picked up counts as none.
    for (const [m, drops] of groups) { this.drops = drops; this.attempt("drops", () => this.as(m, m.id, () => updateDrops(this))); left.push(...this.drops.filter((d) => d.count > 0)); }
    this.drops = left;
  }

  private tendLamp(here: readonly Member[], w: WaylampSite): void {
    // With height: one lamp lies far below the camp, and whoever fights down there is nearer to it than a friend up above.
    const all = this.waylamps, m = this.nearest(here, w.x, w.z, w.y), before = w.state;
    this.waylamps = [w]; this.tended = w;
    // A site is five cells of lamps. Its state is always stored, so they may change in a full world too, or the two would disagree.
    try { this.land.beyond(() => this.as(m, m.id, () => updateWaylamps(this, SDT))); } finally { this.waylamps = all; this.tended = null; }
    // Everyone who stood in the storm shares the relief, not only the one closest to the lamp.
    if (before === "awake" && w.state === "lit") for (const o of here) if (o !== m && len2(o.maker.x - w.x, o.maker.z - w.z) < 40) o.maker.health = Math.min(MOST.health, o.maker.health + 10);
  }

  /** Population limits hold around each maker, so friends far apart all find life; nothing appears in anyone's face. */
  private settle(m: Member, here: readonly Member[]): void {
    const near: Creature[] = [], rest: Creature[] = [];
    for (const c of this.creatures) (len2(c.x - m.maker.x, c.z - m.maker.z) < SPAWN.gone ? near : rest).push(c);
    const known = new Set(near);
    this.creatures = near;
    const close = (c: Creature) => here.some((o) => len2(c.x - o.maker.x, c.z - o.maker.z) < SPAWN.near - 4);
    try { this.as(m, m.id, () => spawnCreatures(this)); } finally { this.creatures = [...rest, ...this.creatures.filter((c) => known.has(c) || !close(c))]; }
  }

  // ---- rules that must see everybody ----------------------------------------------------------------------------------

  override emit(e: SimEvent): void {
    const m = this.who ?? undefined, own = this.acting ? m : undefined;
    // Hands run as the solo maker. Only the client that struck gets a confirmation.
    if (e.type === "hit" && e.striker !== undefined) {
      // This is the tick of this input, before the room batches the events.
      this.told.push({ event: { ...e, striker: this.known(e.striker), contactTick: this.tick } });
      return;
    }
    if (ALWAYS.has(e.type)) { this.told.push({ event: e }); return; }
    if (e.type === "hurt") { this.told.push({ event: m ? { ...e, target: m.id } : e }); return; }
    if (OWN.has(e.type)) { if (m && !(e.type === "toolBroke" && own)) this.told.push({ event: e, to: m }); return; }
    if (e.type === "splash" && m) { this.told.push({ event: { ...e, by: m.id }, not: m }); return; }
    if (OTHERS.has(e.type)) { this.told.push({ event: e, not: own }); return; }
    if (e.type === "digProgress" && m) m.digging = { x: e.x, y: e.y, z: e.z, amount: e.amount };
    // Block changes travel as edits, and a client makes its own footsteps, cards and stations.
  }
  // An event is not kept here but passed on, and its sign goes the same way. Warm air comes with a splash for ends that know no signs. Friends
  // get the sign, with a name and a place, and would hear both.
  override tell(e: SimEvent, c: SimCue | null): void { if (c?.type !== "warmAir") this.emit(e); if (c) this.cue(c); }
  /** Steps and strokes are left out: the pictures and the cracks of a friend tell of them as well. */
  override cue(c: SimCue): void {
    if (!isSent(c)) return;
    const m = this.who, body = m && (c.type === "warmAir" || c.type === "befriended");
    this.signs.push({ cue: body ? { ...c, by: m.id } : c, not: m && c.type === "warmAir" ? m : undefined });
    if (this.signs.length > MOST_CUES) this.signs.shift();
  }

  /** The solo game has one line for its one maker. Here each maker has their own, and a line goes to everybody it is about. */
  override say(id: NoticeId): void { if (id !== "sparks_fall") this.speak(id, false); }
  override sayNext(id: NoticeId): void { this.speak(id, true); }
  private speak(id: NoticeId, next: boolean): void {
    // What comes up through somebody's own hands is said by their end at once, and here in every tick the hands go on.
    const hands = this.who && this.player.id === MAKER_ID ? this.who : null;
    for (const m of this.concerned(id)) {
      if (this.tick - (m.lines.get(id) ?? -Infinity) < seconds(m === hands ? NOTICE : 1)) continue;
      m.lines.set(id, this.tick);
      this.said.push({ id, next, to: m });
    }
  }
  private concerned(id: NoticeId): Member[] {
    const all = [...this.members], w = this.tended, deep = deepLamp(this), below = all.filter((m) => deep && isBelow(m.maker, deep));
    const near = (at: { x: number; z: number } | null | undefined) => all.filter((m) => at && len2(m.maker.x - at.x, m.maker.z - at.z) < 40);
    switch (id) {
      // The story of the world.
      case "ring_whole": case "ring_burns": return all;
      // What happens in one place, to everybody who is there.
      case "proud_win": case "proud_last": return near(w);
      case "waycamp_lit": return near(w?.camp);
      case "deep_wakes": case "deep_again": case "deep_rests": case "flame_gold": case "storm_sheds": case "storm_splits": case "proud_deep": return below;
      case "sparks_fall": return below.filter((m) => countOf(m.maker.slots, "glow_arrow") < 4);
      // A refusal, a lesson, a shot that went wide: to the one who did it.
      default: return this.who ? [this.who] : [];
    }
  }
  /** Whose things fall right now. */
  override dropper(): number { return this.who?.id ?? 0; }
  /**
   * Glow Arrows that a flame throws behind its pillar are good news for anybody down there who runs short. The rule asks the one
   * maker whose turn it is, so what it says is not used, and everybody is asked here.
   */
  override toss(item: string, count: number, x: number, y: number, z: number, scatter = true, wear?: number): Drop {
    const d = super.toss(item, count, x, y, z, scatter, wear);
    if (item === "glow_arrow" && this.player.id !== MAKER_ID && deepLamp(this)?.braziers.some(([a, b, c]) => y === b - 1 && Math.abs(x - a - 0.5) === 2 && Math.abs(z - c - 0.5) === 2)) this.speak("sparks_fall", false);
    return d;
  }

  /** Every change is noted with whoever made it, so that the others see and hear a friend at work and not the world by itself. */
  override setBlock(x: number, y: number, z: number, state: BlockState, by: number): boolean {
    const { land } = this, was = land.by;
    land.by = this.known(by);
    try { return super.setBlock(x, y, z, state, by); } finally { land.by = was; this.closeAt(x, y, z); }
  }
  /** Nobody goes on looking into a chest, or working at a table, that somebody else has taken down. What lay on the table goes back to them. */
  private closeAt(x: number, y: number, z: number): void {
    const gone = ({ open: o }: { open: Sim["open"] }) => !!o && o.x === x && o.y === y && o.z === z && blockDef(this.land.get(x, y, z)).key !== o.station;
    if (gone(this)) closeUp(this, this.player);
    for (const m of this.members) if (m !== this.who && gone(m)) this.as(m, m.id, () => closeUp(this, m.maker));
  }
  private known(by: number): number { return by === MAKER_ID ? this.who?.id ?? 0 : by; }

  override occupied(x: number, y: number, z: number, tall: number): boolean {
    if (super.occupied(x, y, z, tall)) return true;
    for (const m of this.members) {
      const p = m.maker;
      if (m !== this.who && p.x + BODY.half > x + 0.001 && p.x - BODY.half < x + 0.999 && p.z + BODY.half > z + 0.001 && p.z - BODY.half < z + 0.999
        && p.y + BODY.height > y + 0.001 && p.y < y + tall - 0.001) return true;
    }
    return false;
  }
  override hasRoom(cells: number): boolean { return !this.land.full && this.land.edits.size + cells <= this.land.limit; }
  /** Test the actual placement, including rows and the second half of a bed.
   * A full world still lets people eat, feed animals and open containers. */
  override canLay(state: BlockState, cells: number): boolean {
    const id = stateId(state), box = id === BLOCK.chest || id === BLOCK.furnace;
    if (this.hasRoom(cells) && (!box || this.containers.size + this.furnaces.size < this.mostBoxes)) return true;
    this.refusedFull = true;
    return false;
  }
  override breakBlock(x: number, y: number, z: number, by: number, tool: ToolDef | null): boolean {
    if (this.land.full && !this.land.edited(x, y, z)) { if (by) this.refusedFull = true; return false; }
    const { land } = this, was = land.by;
    land.by = this.known(by);                                                 // the other half of a door goes without setBlock()
    try { return super.breakBlock(x, y, z, by, tool); } finally { land.by = was; }
  }

  // ---- what one maker may do to another -------------------------------------------------------------------------------

  /** Makers never hurt each other, and nobody hurts an animal that is somebody's friend. */
  override strike(c: Creature, amount: number, fromX: number, fromZ: number, light: boolean, by = 0, contact?: Vec3): void {
    if (c.friend && (by === MAKER_ID || (by > 0 && by < FIRST_OTHER))) return;
    super.strike(c, amount, fromX, fromZ, light, by, contact);
  }
  override hurt(p: Maker, amount: number, by: HurtBy, fromX: number, fromZ: number, push: number, who?: CreatureKind): boolean {
    const m = this.memberOf(p);
    return !!m && this.as(m, m.id, () => super.hurt(p, amount, by, fromX, fromZ, push, who));
  }
  override eachMaker(run: (p: Maker) => void): void { for (const m of [...this.members]) this.as(m, m.id, () => run(this.player)); }
  /** A keg hurts whoever lit it, and one that nobody lit hurts everybody. */
  override mayHarm(_p: Maker, by: number): boolean { return by === 0 || by === this.who?.id; }
  /** `by` of a keg is written down when it is lit, and it goes off long after that turn. */
  override lightKeg(x: number, y: number, z: number, by: number): boolean { return super.lightKeg(x, y, z, this.known(by)); }
  /** A blast tears open the land as it was made, and nothing that somebody has built, nor what that rests on. */
  override mayBlast(x: number, y: number, z: number, by: number): boolean {
    if (this.land.full || (this.land.edited(x, y, z) && !this.turned(x, y, z)) || !super.mayBlast(x, y, z, by)) return false;
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) if (this.built(x + a, y + b, z + c)) return false;
    return true;
  }
  /** Grass that lost its light under something, or came back. That happens by itself and is nobody's work, unlike a wall of dirt. */
  private turned(x: number, y: number, z: number): boolean {
    const soil = (s: BlockState | undefined) => s !== undefined && (stateId(s) === BLOCK.dirt || stateId(s) === BLOCK.grass_block);
    return soil(this.land.change(x, y, z)) && soil(this.land.origin(x, y, z));
  }
  /** Whether something stands here that is not part of the land and did not grow, flow or fall there by itself. */
  private built(x: number, y: number, z: number): boolean {
    const s = this.land.change(x, y, z);
    if (!s) return false;
    const d = blockDef(s);
    return d.shape !== "liquid" && d.family !== "leaf" && stateId(s) !== BLOCK.powder_keg && stateId(s) !== BLOCK.dirt && stateId(s) !== BLOCK.grass_block;
  }
  /** Lava is not poured over a friend, nor over somebody's bed or chests. */
  override mayPour(x: number, y: number, z: number, id: number): boolean {
    if (id !== LAVA) return true;
    for (const m of this.members) {
      if (m === this.who) continue;
      if (m.present && len3(m.maker.x - x - 0.5, m.maker.y - y, m.maker.z - z - 0.5) < LAVA_NEAR) return false;
      if (len3(m.maker.home.x - x - 0.5, m.maker.home.y - y, m.maker.home.z - z - 0.5) < LAVA_NEAR) return false;
    }
    const { spawn } = this.land;
    if (len2(spawn.x - x, spawn.z - z) < LAVA_NEAR * 2) return false;
    for (let b = -1; b <= LAVA_HOME; b++) for (let c = -LAVA_HOME; c <= LAVA_HOME; c++) for (let a = -LAVA_HOME; a <= LAVA_HOME; a++) { const s = stateId(this.land.get(x + a, y - b, z + c)); if (s === BLOCK.chest || s === BLOCK.bed) return false; }
    return true;
  }
  /** Whose friends are whose is written down by account, so it holds in the next room as well. */
  override whose(): string { return this.who?.userId ?? ""; }
  /** Only the ephemeral maker id travels to the other screens. */
  strikeTarget(c: Creature): number | undefined {
    return c.action === "strike" && c.kind === "zombie" ? this.aimed.get(c) : undefined;
  }
  /** The maker here whose friend it is, or 0. */
  ownerOf(c: Creature): number { if (c.friend) for (const m of this.members) if (m.userId === c.owner) return m.id; return 0; }
  override riderOf(c: Creature): number | undefined { for (const m of this.members) if (m.maker.ride === c.id) return m.id; return undefined; }
  override defend(p: Maker, from: Creature): void { const m = this.memberOf(p); if (m) this.as(m, m.id, () => this.sic(from)); }

  override befriended(c: Creature): void {
    if (this.creatures.reduce((n, o) => n + (o.friend ? 1 : 0), 0) < this.mostTame) { super.befriended(c); return; }
    // It liked the food, and once there is room again one more bite is enough.
    c.trust--; this.refusedFull = true;
  }
  override defeat(c: Creature): void {
    super.defeat(c);
    for (const m of this.members) if (m.maker.ride === c.id) m.maker.ride = 0;
  }
  override sendHome(p: Maker): void {
    this.land.ground(p.home.x, p.home.z);
    // One maker fainting must not call off a storm that others are still fighting.
    const all = this.waylamps;
    this.waylamps = all.filter((w) => w.state === "awake" && ![...this.members].some((m) => m !== this.who && m.present && m.maker.health > 0 && len2(m.maker.x - w.x, m.maker.z - w.z) < 34));
    try { super.sendHome(p); } finally { this.waylamps = all; }
    if (this.who) { this.who.moved++; this.who.unsure = true; }          // friends may have built where the home was
  }
  override beginRest(p: Maker, at: Vec3): boolean {
    const done = super.beginRest(p, at);
    if (done && this.who) this.who.moved++;
    return done;
  }

  /** The Waylamps as the clients know them. */
  sites(): LampSite[] {
    return this.waylamps.map(({ away: _away, vain: _vain, fresh, ...site }) => (fresh?.some((s) => s > 0) ? { ...site, fresh: fresh.map((s) => Math.round(s * 10) / 10) } : site));
  }
  newMaker(at: Vec3): Maker { this.land.ground(at.x, at.z); const m = createMaker(at); m.y = m.peak = freeSpot(this, at.x, at.y, at.z); m.home = { x: m.x, y: m.y, z: m.z }; m.camp = { ...m.home }; return m; }
}

/**
 * The whole game state and its clockwork. One call to step() is one 60 Hz tick; every third tick also runs the slow
 * systems. Nothing here knows about styles, the DOM or three.js. Same world, inputs and commands give the same hash.
 */
import {
  DAY_TICKS, SLOT, SLOW_TICK, TICK_HZ, CHEST, makeState, stateId, stateVariant, type ActionId, type ActorView, type BlockState, type Command, type CreatureKind, type DropView,
  type FrameView, type FurnaceView, type HurtBy, type PlayerInput, type SimEvent, type Stack, type Vec3, type Vitals,
} from "../contract";
import { BLOCK, blockDef, isRipe, lootOf, type BlockDef } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { FIST, armorPoints, itemDef, type ToolDef } from "../content/items";
import type { NoticeId, TitleId } from "../content/story";
import { MOST_CUES, type SimCue } from "./cues";
import { landAround, rescue } from "./rescue";
import { isCampBox } from "./waycamp";
import { almanac, titleOf, type AlmanacEntry } from "./almanac";
import { bagCommand, closeUp } from "./bag";
import { lightKeg, tendKegs, type Keg } from "./blast";
import { catchGlow, isLid } from "./deep";
import { DEEP, deepLamp, ringLit } from "./ring";
import { MAKER_ID, NO_INPUT, OWN, avatarOf, cancelStroke, createMaker, eyeHeight, heldItem, offItem, wornBy, type Boost, type Fallen, type Maker } from "./maker";
import { daylightAt, duskEdge, duskStep, phaseOf, sunDirection } from "./clock";
import { discover, gridMakes, recipeBook, type CardView } from "./crafting";
import { BEHAVIOUR, boxOf, complete, createCreature, ridden, spawnCreatures, updateCreatures, type Creature } from "./creatures/index";
import { inviteFetch } from "./creatures/fetch";
import { tendLost, updateDrops, updateShots, type Drop, type Shot } from "./drops";
import { createFurnace, furnaceView, tendFurnace, type Furnace } from "./furnace";
import { growPlants, planted } from "./growth";
import { GUIDE_VERSION, advanceGuide, guideView, noticeNow, type GuideView } from "./guide";
import { drawn, handContact, handTime, holds, lookVector, preview, useHands, type Preview } from "./hands";
import { tendHome } from "./home";
import { dropRow, partner } from "./laying";
import { brightness, hushAt, isSafe } from "./hush";
import { addItem, copySlots, emptySlots, type Slots } from "./inventory";
import { blocked } from "./body";
import { bedAt, getUp, homeOf, moveMaker, wakeSpot } from "./movement";
import { fallLoose, flowLiquids, growLand, wakeLeaves, wakeLiquid, wakeLoose, witherLeaves } from "./nature";
import { Digest, Rng, clamp, len2, lerp, wrap } from "./num";
import { SNAPSHOT_VERSION, checkSnapshot, clone, newStats, type Due, type Mode, type SimSnapshot, type Stats } from "./snapshot";
import { keepPeace } from "./peace";
import { BODY, BROOD, FIRST, JUMP_SPEED, LIFE, NOTICE, REACH, SDT, SLEEPY, START_PHASE, TRAMPLES, WATCHED, phaseTicks, seconds } from "./tuning";
import { faint, harm, ail, startMeal, updateVitals } from "./vitals";
import { AIR, V_DIMMED, hasSide, isDimmed, isLamp, isLeaves, isLog } from "./variants";
import { calm, planWaylamps, updateWaylamps, type WaylampSite } from "./waylamps";
import type { RayHit, SiteHint, WorldPort } from "./world-port";

export interface SimOptions {
  world: WorldPort;
  mode?: Mode;
  /** Soles of a new maker. Defaults to the top of the column at the origin. */
  spawn?: Vec3;
  /** `layout.waylamps` from the generator. Without it the simulation plans and builds its own sites. */
  waylamps?: readonly SiteHint[];
  name?: string;
}
/** Everything the HUD needs, read once per frame. Health and food count in points, two to a heart. */
export interface HudView extends Vitals {
  mode: Mode;
  /** Clothes on fire. */
  burning: boolean;
  boosts: readonly Boost[];
  /** Bar, pack, armor and other hand, by the numbers of SLOT; what lies in the grid follows behind and once more by itself. */
  slots: Slots; grid: Slots; result: Stack | null;
  slot: number;
  open: { station: string; x: number; y: number; z: number } | null;
  /** The 27 slots of the chest that is open, or the furnace. */
  container: Slots | null; furnace: FurnaceView | null;
  guide: GuideView | null;
  /** One line the game says right now, by its id in src/content/story.ts, or null. */
  notice: { id: NoticeId; text: string } | null;
  duskStep: number; day: number;
  /** 0..1 while a brazier is being coaxed alight, a bow drawn, a meal eaten. */
  kindle: number; draw: number; meal: number;
  /** Standing in lamplight. */
  safe: boolean;
  /** Waylamps above ground that burn, 0..4, and whether the deep one does. */
  waylampsLit: number; deepLit: boolean;
  /** What the lamps have made of this maker, by its id in src/content/story.ts, or null before the first one. */
  title: { id: TitleId; text: string } | null;
  resting: boolean; riding: boolean; flying: boolean;
  /** Where the things of the last faint lie, and for how long yet. */
  fallen: Fallen | null;
}
/** The part of a FrameView the simulation can fill. The camera, time, dt and firstPerson belong to the renderer. */
export type SimView = Omit<FrameView, "time" | "dt" | "camera" | "firstPerson"> & { eye: Vec3 & { yaw: number; pitch: number }; grapple: Vec3 | null };

const cellKey = (x: number, y: number, z: number) => `${x},${y},${z}`;
const REST_TICKS = seconds(3);

/**
 * What an end of a shared world decides about its own maker. "all": a solo game, or the room. "hands": the page of a guest, which does
 * at once what the hands do and leaves health, food and every kind of harm to the room. "feet": steps that are played again after a
 * correction, where nothing counts but the way.
 */
export type Say = "all" | "hands" | "feet";
export class Sim {
  rules: Say = "all";
  readonly world: WorldPort;
  mode: Mode;
  tick = 0; dayTick = phaseTicks(START_PHASE); days = 0;
  rng: Rng;
  player: Maker;
  creatures: Creature[] = [];
  drops: Drop[] = [];
  shots: Shot[] = [];
  private lampList: WaylampSite[] = [];
  /** Every Waylamp, also while the room tends one of them by itself. */
  allLamps: WaylampSite[] = [];
  get waylamps(): WaylampSite[] { return this.lampList; }
  set waylamps(v: WaylampSite[]) { this.lampList = v; if (v.length >= this.allLamps.length) this.allLamps = v; }
  /** What lies in the chests, and the furnaces with how far they have come. */
  containers = new Map<string, Slots>();
  furnaces = new Map<string, Furnace>();
  lamps = new Map<string, [number, number, number]>();
  seen = new Set<string>();
  cards = new Set<string>();
  stats: Stats = newStats();
  goal = 0;
  /** Cells waiting for a liquid check. */
  wet = new Map<string, [number, number, number]>();
  /** Sand that may fall, leaves that may wither, plants that grow and kegs that burn, each by its cell. */
  loose = new Map<string, [number, number, number]>();
  dying = new Map<string, Due>();
  grows = new Map<string, Due>();
  kegs = new Map<string, Keg>();
  /** Rolling digest of every accepted edit, so two runs that built different things never hash alike. */
  editHash = 0x2f;
  /** Hush and brightness at the maker, refreshed on slow ticks. */
  hush = 0; bright = 15;
  open: { station: string; x: number; y: number; z: number } | null = null;
  /** The last thing the game said, and when. */
  notice: { id: NoticeId; tick: number } | null = null;
  /** What it says next, once the line that stands there has been read. */
  private later: { id: NoticeId; tick: number } | null = null;
  aim: RayHit | null = null;
  /** The same unobstructed contact used for attacks, touch and the crosshair. */
  meleeAim: { id: number; hostile: boolean; armed: boolean; inReach: boolean; distance: number } | null = null;
  readonly name: string;
  private events: SimEvent[] = [];
  private cues: SimCue[] = [];
  /** Fresh from a save, or just sent home: the land around the maker has not been looked at yet. */
  private unsure = false;
  private nextId = MAKER_ID + 1;
  private placed: boolean;
  /** Whether the world has said where the first place is. */
  private readonly given: boolean;
  /** How each body moved at the last look, so a frame can blend its pace as it blends its place. Never saved, never part of the hash. */
  private paces = new WeakMap<Body, Pace>();
  /** Presentation only. Never part of world snapshots or the rules. */
  profileSkin?: import("../content/avatars").Skin;
  private actorPool: ActorView[] = [];
  private dropPool: DropView[] = [];

  constructor(options: SimOptions) {
    this.world = options.world; this.mode = options.mode ?? "journey"; this.name = options.name ?? "Maker";
    this.rng = new Rng((this.world.seed ^ 0x51a7e) >>> 0);
    this.given = !!options.spawn; this.placed = false;
    this.player = createMaker(options.spawn ?? { x: 0.5, y: 80, z: 0.5 });
    this.waylamps = planWaylamps(this.world.seed, this.player, options.waylamps);
  }

  // --- time -------------------------------------------------------------------------------------------------------
  get phase(): number { return phaseOf(this.dayTick); }
  get daylight(): number { return daylightAt(this.phase); }
  get duskStep(): number { return duskStep(this.phase); }
  /** The first day belongs to the maker: nothing hostile settles before the first dusk, and never in Creative. */
  calmDays(): boolean { return this.mode === "workshop" || (this.days === 0 && this.phase < FIRST.from); }

  // --- one tick ---------------------------------------------------------------------------------------------------
  step(input: PlayerInput = NO_INPUT, commands: readonly Command[] = []): void {
    const p = this.player;
    this.tick++;
    if (!this.placed && this.world.isLoaded(Math.floor(p.x), Math.floor(p.z))) this.settleSpawn();
    // A maker who slept or rode when the save was made is looked at when they stand up.
    if (this.unsure && p.rest <= 0 && !p.ride && landAround(this, p.x, p.z)) this.unsure = rescue(this, p) === "waits";
    p.px = p.x; p.py = p.y; p.pz = p.z; p.pyaw = p.yaw; p.ppitch = p.pitch; p.pease = p.ease;
    this.pace(p);
    p.yaw = Number.isFinite(input.yaw) ? wrap(input.yaw) : p.yaw;
    p.pitch = Number.isFinite(input.pitch) ? clamp(input.pitch, -1.56, 1.56) : p.pitch;
    if (Number.isInteger(input.slot)) { const s = clamp(input.slot, 0, SLOT.pack - 1); if (s !== p.slot) { p.slot = s; p.meal = null; p.draw = 0; } }
    for (const c of commands) this.run(c);

    if (p.rest > 0) this.resting(input);
    else {
      const mount = p.ride ? this.creatures.find((c) => c.id === p.ride) : undefined;
      if (p.ride && !mount) p.ride = 0;
      if (mount) {
        this.pace(mount);
        ridden(this, p, mount, input);
        if (input.crouch) this.leaveMount();
        p.jumpWas = input.jump;
      } else moveMaker(this, p, input);
      useHands(this, p, input);
    }
    updateVitals(this, p);
    if (p.y < -12) this.fallOut(p);
    this.dayTick++;
    this.clockEdges();
    if (this.tick % SLOW_TICK === 0) this.slowTick();
    this.pose(p);
  }

  private slowTick(): void {
    const p = this.player, n = this.tick / SLOW_TICK;
    this.lookAround();
    for (const c of this.creatures) if (c.id !== p.ride) this.pace(c);
    updateCreatures(this);
    updateShots(this);
    updateDrops(this);
    updateWaylamps(this, SDT);
    if (n % 20 === 0) { spawnCreatures(this); tendHome(this); tendLost(this); keepPeace(this); }
    if (n % 4 === 2) growLand(this);
    if (n % 5 === 0) advanceGuide(this);
    this.tendLand(n);
    if (this.later && this.tick >= this.later.tick) this.say(this.later.id);
  }
  /** What a maker notices about the place they are at, and what they walk away from. */
  lookAround(): void {
    const p = this.player, o = this.open;
    this.hush = hushAt(this, p.x, p.y + 1, p.z);
    this.bright = brightness(this, p.x, p.y + 1, p.z);
    if (o && Math.max(Math.abs(o.x + 0.5 - p.x), Math.abs(o.y + 0.5 - p.y - 1), Math.abs(o.z + 0.5 - p.z)) > REACH.open) closeUp(this, p);
  }
  /** Land that is on the move: water and lava, sand, leaves, plants, kegs and furnaces. `n` counts slow ticks. */
  tendLand(n: number, canExpand = true): void {
    if (n % 4 === 0) flowLiquids(this, n / 4);
    if (n % 2 === 0) fallLoose(this);
    if (n % 4 === 1) witherLeaves(this);
    if (n % 20 === 10) growPlants(this, canExpand);
    if (n % 20 === 5) for (const k of this.furnaces.keys()) this.tendFire(k);
    tendKegs(this);
  }
  /** Works one furnace on, and shows from outside whether it burns. */
  private tendFire(key: string): void {
    const f = this.furnaces.get(key)!, [x, y, z] = key.split(",").map(Number);
    tendFurnace(f, this.tick);
    if (!this.world.isLoaded(x, z)) return;
    const s = this.world.get(x, y, z);
    if (stateId(s) !== BLOCK.furnace || isDimmed(s) !== f.burn > 0) return;
    this.setBlock(x, y, z, makeState(BLOCK.furnace, f.burn > 0 ? stateVariant(s) & ~V_DIMMED : stateVariant(s) | V_DIMMED), 0);
  }
  /** Whoever falls out of the world is brought back. */
  fallOut(p: Maker): void { if (this.mode === "workshop") this.sendHome(p); else faint(this, p, "fall"); }

  private clockEdges(): void {
    const step = duskEdge(this.dayTick);
    if (step) this.emit({ type: "dusk", step });
    if (this.dayTick % DAY_TICKS === 0) this.dawn();
  }
  private dawn(): void {
    this.dayTick = 0; this.days++; this.stats.dawns++;
    this.emit({ type: "dawn" });
  }

  // --- commands ---------------------------------------------------------------------------------------------------
  private run(c: Command): void {
    const p = this.player;
    switch (c.type) {
      case "eat": startMeal(this, p, c.slot); break;
      case "rest": { if (p.rest > 0) { p.rest = 0; getUp(this, p); break; } const at = this.bedNear(); if (at) this.beginRest(p, at); else this.say("rest_no_bed"); break; }
      // Closing after choosing Eat returns the grid. eatUp checks that the food is still in its slot.
      default: if (bagCommand(this, p, c) && c.type !== "closeContainer") p.meal = null;
    }
  }
  /** Throws something ahead, the way its owner looks. */
  throwOut(s: Stack): void {
    const p = this.player, [x, y, z] = lookVector(p.yaw, p.pitch), d = this.toss(s.item, s.count, p.x, p.y + eyeHeight(p) - 0.3, p.z, false, s.wear);
    d.vx = x * 5 + p.vx * 0.5; d.vz = z * 5 + p.vz * 0.5; d.vy = 2 + y * 3; d.hold = 1.4; d.cast = { by: this.dropper(), out: false };
    inviteFetch(this, d);
  }
  /** Slots of the chest or furnace that is open, or null. A furnace is worked on up to this very tick, so nobody takes out what is not done. */
  openBox(): Slots | null {
    const o = this.open;
    if (!o || blockDef(this.world.get(o.x, o.y, o.z)).key !== o.station) return null;
    if (o.station === "chest") return this.containerAt(o.x, o.y, o.z);
    if (o.station !== "furnace") return null;
    const f = this.furnaceAt(o.x, o.y, o.z);
    tendFurnace(f, this.tick);
    return f.slots;
  }

  // --- rest -------------------------------------------------------------------------------------------------------
  private bedNear(): Vec3 | null {
    const p = this.player, x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z);
    for (let r = 0; r <= 3; r++) for (let dy = -1; dy <= 2; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === r && blockDef(this.world.get(x + dx, y + dy, z + dz)).key === "bed") return { x: x + dx, y: y + dy, z: z + dz };
    }
    return null;
  }
  /** A touch on a bed always makes it home. When it is dark it also carries you to the morning, unless something is close that would not let you sleep. */
  beginRest(p: Maker, at: Vec3): boolean {
    const bed = bedAt(this.world, at.x, at.y, at.z);
    if (!bed) return false;
    p.home = { x: bed.x, y: bed.y, z: bed.z };
    if (this.duskStep < SLEEPY) { this.say("rest_day"); return false; }
    const watched = this.creatures.some((c) => CREATURES[c.kind].hostile && len2(c.x - bed.x, c.z - bed.z) < WATCHED && Math.abs(c.y - bed.y) < 5) || this.waylamps.some((w) => w.state === "awake" && len2(w.x - bed.x, w.z - bed.z) < 48);
    if (watched) { this.say("rest_watched"); return false; }
    this.leaveMount(); closeUp(this, p);
    cancelStroke(p);
    p.fishing = null; p.rest = REST_TICKS; p.lie = bed.lie; p.vx = p.vy = p.vz = 0; p.dig = null; p.flying = false; p.draw = p.guard = 0;
    p.x = bed.x; p.y = bed.y; p.z = bed.z; p.peak = p.y;
    dropRow(p);
    return true;
  }
  private resting(input: PlayerInput): void {
    const p = this.player;
    // The press that began the rest is still held for a moment, so only a later one ends it early.
    if (p.rest < REST_TICKS - 40 && (input.jump || input.crouch || Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.5)) { p.rest = 0; getUp(this, p); return; }
    if (--p.rest > 0) return;
    getUp(this, p);
    if (this.duskStep < SLEEPY) return;
    this.dayTick = DAY_TICKS - 1;                                         // the tick that follows is dawn
    this.dismiss((c) => CREATURES[c.kind].hostile && c.kind !== "dimming");
  }

  // --- what the systems call --------------------------------------------------------------------------------------
  /** Tells the maker something in one line, by its id in src/content/story.ts. Not saved and not part of the hash. */
  say(id: NoticeId): void { this.notice = { id, tick: this.tick }; this.later = null; }
  /** Says it after the line that is up now, so neither pushes the other away. */
  sayNext(id: NoticeId): void { if (noticeNow(this)) this.later = { id, tick: this.notice!.tick + seconds(NOTICE) }; else this.say(id); }
  emit(e: SimEvent): void { this.events.push(e); }
  /** A small sign for the picture and the sound. Never saved, never part of the hash; see cues.ts. */
  cue(c: SimCue): void { this.cues.push(c); if (this.cues.length > MOST_CUES) this.cues.shift(); }
  /** An event with its cue. A room or a replay that keeps the event to itself keeps the cue as well. */
  tell(e: SimEvent, c: SimCue | null): void { const n = this.events.length; this.emit(e); if (c && this.events.length > n) this.cue(c); }
  newId(): number { return this.nextId++; }
  gesture(p: Maker, a: ActionId, secs: number): void {
    // Trading blows still deals both hits. Keep the committed stroke on
    // screen through contact. Hurt, knockback and health update separately.
    if (a === "hurt" && p.gesture === "strike" && this.tick <= p.gestureEnd) return;
    // A repeated strike or placement starts its motion again; digging carries on in one swing.
    if (p.action === a && a !== "dig" && !p.kindle) p.actionTick = this.tick;
    p.gesture = a; p.gestureEnd = this.tick + seconds(secs);
  }
  /** The block a body at a place stands on, or null in the air. */
  underfoot(x: number, y: number, z: number): BlockDef | null {
    const bx = Math.floor(x), bz = Math.floor(z);
    for (const d of [0.1, 0.7]) { const b = blockDef(this.world.get(bx, Math.floor(y - d), bz)); if (b.solid || b.shape === "flat") return b; }
    return null;
  }
  familyUnder(x: number, y: number, z: number): string { return this.underfoot(x, y, z)?.family ?? "earth"; }
  /** Fall harm: a point for every metre past the third, and none on hay or wool. */
  landed(p: Maker, height: number): void {
    this.trample(p.x, p.y, p.z, height, p.id);
    const deep = Math.ceil(height - LIFE.safeFall - 0.01);
    if (deep > 0 && !this.underfoot(p.x, p.y, p.z)?.soft) ail(this, p, deep, "fall");
  }
  /** Feet that come down from a jump make plain earth of a field, and what grew there falls. Walking and a step down do no harm. */
  trample(x: number, y: number, z: number, height: number, by = 0): void {
    if (height < TRAMPLES || this.rules !== "all" || this.mode !== "journey") return;
    const bx = Math.floor(x), under = Math.floor(y - 0.2), bz = Math.floor(z);
    if (stateId(this.world.get(bx, under, bz)) !== BLOCK.farmland || !this.setBlock(bx, under, bz, BLOCK.dirt, by)) return;
    if (this.world.get(bx, under + 1, bz) !== AIR && !holds(this, bx, under + 1, bz)) this.breakBlock(bx, under + 1, bz, 0, FIST);
  }
  /** Hurts any maker, whoever's turn it is. */
  hurt(p: Maker, amount: number, by: HurtBy, fromX: number, fromZ: number, push: number, who?: CreatureKind): boolean { return harm(this, p, amount, by, fromX, fromZ, push, who); }
  eachMaker(run: (p: Maker) => void): void { run(this.player); }
  gained(item: string, count: number): void {
    this.stats.found[item] = (this.stats.found[item] ?? 0) + count;
    this.emit({ type: "pickup", item, count });
    discover(this, item);
  }
  /** Whose things fall right now, in a world with several makers. 0 where there is only one. */
  dropper(): number { return 0; }
  /** Drops an item with a small seeded scatter. */
  toss(item: string, count: number, x: number, y: number, z: number, scatter = true, wear?: number): Drop {
    const r = this.rng, by = this.dropper();
    const d: Drop = {
      id: this.newId(), item, count, x, y, z, px: x, py: y, pz: z,
      vx: scatter ? r.range(-1.4, 1.4) : 0, vy: scatter ? r.range(1.5, 2.8) : 0, vz: scatter ? r.range(-1.4, 1.4) : 0,
      age: 0, hold: 0.45, ground: false, ...(wear ? { wear } : {}), ...(by ? { by } : {}),
    };
    this.drops.push(d);
    return d;
  }
  addShot(s: Omit<Shot, "id" | "px" | "py" | "pz" | "age">): void { this.shots.push({ ...s, id: this.newId(), px: s.x, py: s.y, pz: s.z, age: 0 }); }
  /** A Glow Arrow bursting: every veil close by recoils. */
  burst(x: number, y: number, z: number): void {
    for (const c of [...this.creatures]) if (c.kind === "hushling" && len2(c.x - x, c.z - z) < 4 && Math.abs(c.y - y) < 4) this.strike(c, 1.5, x, z, true, this.player.id);
    catchGlow(this, x, y, z);
    this.emit({ type: "splash", x, y, z, strength: 0.1 });
  }
  addCreature(kind: CreatureKind, x: number, y: number, z: number): Creature { const c = createCreature(this, kind, x, y, z); this.creatures.push(c); return c; }
  /** A blow at a creature. `by` is who dealt it, 0 for nobody. */
  strike(c: Creature, amount: number, fromX: number, fromZ: number, light: boolean, by = 0, contact?: Vec3): void {
    if (c.health <= 0) return;
    // Nobody hurts what is theirs by a slip of the hand.
    if (c.friend && by === this.player.id && c.owner === this.whose()) return;
    const dealt = BEHAVIOUR[c.kind].struck?.(this, c, amount, fromX, fromZ, light) ?? amount;
    const point = contact ?? { x: c.x, y: c.y + boxOf(c).height * 0.6, z: c.z };
    this.emit({ type: "hit", target: c.id, amount: dealt, ...point, ...(contact ? { striker: by } : {}) });
    if (dealt <= 0) return;
    const l = len2(c.x - fromX, c.z - fromZ) || 1, push = 7 / (1 + CREATURES[c.kind].health * 0.03);
    const nx = (c.x - fromX) / l, nz = (c.z - fromZ) / l;
    // A charging creature used to absorb the entire impulse. Cancel just
    // its inward velocity on contact, preserving lateral motion and gravity.
    const impulse = contact ? push - Math.min(0, c.vx * nx + c.vz * nz) : push;
    c.vx += nx * impulse; c.vz += nz * impulse;
    if (!CREATURES[c.kind].flies && c.ground) { c.vy = 3.5; c.ground = false; }
    if (by === this.player.id) this.sic(c);
    this.wound(c, dealt, by);
  }
  /** Takes health from a creature without a blow: fire, thorns, a fall. */
  wound(c: Creature, amount: number, by = 0): void {
    if (c.health <= 0) return;
    c.health -= amount; c.hurt = 1;
    if (c.health > 0) return;
    c.health = 0;
    if (by && by === this.player.id) this.stats.beaten[c.kind] = (this.stats.beaten[c.kind] ?? 0) + 1;
    this.defeat(c);
  }
  defeat(c: Creature): void {
    if (!this.creatures.includes(c)) return;
    this.creatures = this.creatures.filter((o) => o !== c);
    if (this.player.ride === c.id) this.player.ride = 0;
    this.emit({ type: "defeated", target: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z });
    // Too small to leave anything.
    if (c.young > 0) return;
    for (const [item, lo, hi, chance = 1] of CREATURES[c.kind].leaves) {
      if (chance < 1 && !this.rng.chance(chance)) continue;
      const n = this.rng.int(lo, hi);
      // What burned leaves its meat done.
      if (n > 0) this.toss(c.fire > 0 && item.startsWith("raw_") && itemDef(`cooked_${item.slice(4)}`) ? `cooked_${item.slice(4)}` : item, n, c.x, c.y + 0.5, c.z);
    }
  }
  /** Creatures that leave without a blow. */
  dismiss(goes: (c: Creature) => boolean): void { this.creatures = this.creatures.filter((c) => !goes(c)); }
  /** Animals that belong to somebody and may live in this world. Past it feeding brings no more young ones. */
  readonly mostKept: number = BROOD.world;
  /** Whose friends are whose, in a world with several makers. */
  whose(): string { return "me"; }
  befriended(c: Creature): void {
    const { kind, x, y, z } = c, def = CREATURES[kind];
    c.friend = true; c.owner = this.whose(); c.sit = false; c.angry = 0; c.health = def.tameHealth ?? def.health; c.action = "special"; c.actionTick = this.tick;
    if (kind === "wolf") this.stats.wolves++; else if (kind === "horse") this.stats.horses++;
    this.say(kind === "wolf" ? "tamed_wolf" : "tamed_horse");
    this.tell({ type: "tamed", target: c.id, kind, x, y, z }, { type: "befriended", id: c.id, kind, x, y, z });
  }
  /** A young one has come to somebody's animals. */
  born(c: Creature): void {
    this.stats.raised = this.stats.raised + 1;
    this.tell({ type: "born", target: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z }, null);
  }
  /** Sends the wolves of a maker after what that maker strikes, or after what struck them. */
  sic(prey: Creature): void {
    if (prey.friend || prey.kind === "dimming") return;
    const p = this.player, mine = this.whose();
    for (const c of this.creatures) if (c.kind === "wolf" && c.friend && !c.sit && c.owner === mine && len2(c.x - p.x, c.z - p.z) < 20) { if (c.prey !== prey.id) { c.prey = prey.id; c.ask = 0; } }
  }
  defend(p: Maker, from: Creature): void { if (p === this.player) this.sic(from); }
  leaveMount(): void {
    const p = this.player, c = this.creatures.find((o) => o.id === p.ride);
    p.ride = 0;
    if (!c) return;
    // Under a low ceiling there is no room above its back, but where the mount fits, so does its rider.
    c.way = []; c.peak = c.y;
    const over = c.y + 0.5, low = blocked(this.world, c.x, over, c.z, BODY.half, BODY.height);
    [p.x, p.y, p.z] = wakeSpot(this, c.x, low ? c.y : over, c.z); p.peak = p.y;
  }
  sendHome(p: Maker): void {
    const loaded = this.world.isLoaded(Math.floor(p.home.x), Math.floor(p.home.z)), h = loaded ? homeOf(this, p) : p.home;
    closeUp(this, p); p.rest = 0;
    [p.x, p.y, p.z] = loaded ? wakeSpot(this, h.x, h.y, h.z) : [h.x, h.y, h.z];
    p.px = p.x; p.py = p.y; p.pz = p.z; p.peak = p.y; p.vx = p.vy = p.vz = 0;
    dropRow(p);
    // Home may not be there yet, or built over: once the land around it is there, somebody who stands in blocks is set down beside them.
    this.unsure = true;
    this.dismiss((c) => CREATURES[c.kind].hostile && c.kind !== "dimming" && len2(c.x - p.x, c.z - p.z) <= 24);
    for (const w of this.waylamps) if (w.state === "awake") calm(this, w);
  }
  private settleSpawn(): void {
    // On the page of a guest the room says where everybody stands.
    if (this.given && this.rules !== "all") { this.placed = true; return; }
    const p = this.player, w = this.world, x = Math.floor(p.x), z = Math.floor(p.z);
    let y = p.y;
    if (!this.given) { y = w.top(x, z); while (y > 1 && !blockDef(w.get(x, y, z)).solid) y--; y++; }
    // The first place may be beside or on what is left of a wall: up in half steps, until the whole body is free.
    for (let k = 0; k < 8 && blocked(w, p.x, y, p.z, BODY.half, BODY.height); k++) y += 0.5;
    p.y = p.peak = y; p.home = { x: p.x, y: p.y, z: p.z }; p.camp = { ...p.home }; this.placed = true;
  }

  // --- blocks -----------------------------------------------------------------------------------------------------
  /** The only way the simulation changes the world. Records the edit and wakes whatever depended on the old block. */
  setBlock(x: number, y: number, z: number, state: BlockState, by: number): boolean {
    if (y < 0 || y > 127 || !this.world.isLoaded(x, z)) return false;
    const before = this.world.get(x, y, z), id = stateId(state), was = stateId(before), changed = id !== was;
    if (before === state || this.world.setBlock(x, y, z, state) === false) return false;
    const key = cellKey(x, y, z);
    // Whatever takes the place of a chest or a furnace, a hand, a blast or a rising Waylamp: what it held stays behind.
    if (changed && was === BLOCK.chest) { const held = this.containers.get(key) ?? this.firstFind(x, y, z); this.containers.delete(key); this.spill(held, x, y, z); }
    if (changed && was === BLOCK.furnace) { const f = this.furnaces.get(key); if (f) { tendFurnace(f, this.tick); this.furnaces.delete(key); this.spill(f.slots, x, y, z); } }
    let h = this.editHash;
    for (const v of [x, y, z, state]) { h = Math.imul(h ^ v, 0x01000193); h ^= h >>> 15; }
    this.editHash = h >>> 0;
    this.emit({ type: "blockChanged", edit: { x, y, z, state, before }, by });
    if (isLamp(state)) this.lamps.set(key, [x, y, z]); else this.lamps.delete(key);
    if (by === MAKER_ID && changed && state !== AIR) {
      const k = blockDef(state).key; this.stats.placedOf[k] = (this.stats.placedOf[k] ?? 0) + 1;
      if (k === "chest") this.containers.set(key, emptySlots(CHEST));
      else if (k === "furnace") this.furnaces.set(key, createFurnace(this.tick));
    }
    wakeLiquid(this, x, y, z); wakeLoose(this, x, y, z);
    if (isLog(before) && !isLog(state)) wakeLeaves(this, x, y, z); else if (isLeaves(before) && state === AIR) wakeLeaves(this, x, y, z, 1);
    // A cane or a cactus that was cut grows again.
    if (state === AIR && (was === BLOCK.sugar_cane || was === BLOCK.cactus)) planted(this, x, y - 1, z);
    if (!hasSide(state)) this.dropLoose(x, y, z); else if (changed) this.crowd(x, y, z);
    return true;
  }
  /** Lets what lay in a box fall where it stood. */
  private spill(slots: Slots, x: number, y: number, z: number): void { for (const s of slots) if (s) this.toss(s.item, s.count, x + 0.5, y + 0.4, z + 0.5, true, s.wear); }
  /**
   * Breaks a block and lets fall what a tool gets out of it. Without a tool nothing falls. What a chest held stays behind, see setBlock().
   * False when the block stands as before, in a shared world that can hold no more changes.
   */
  breakBlock(x: number, y: number, z: number, by: number, tool: ToolDef | null): boolean {
    const s = this.world.get(x, y, z), key = cellKey(x, y, z), other = partner(s, x, y, z);
    if (s === AIR) return false;
    if (this.open && cellKey(this.open.x, this.open.y, this.open.z) === key) closeUp(this, this.player);
    if (other && stateId(this.world.get(other.x, other.y, other.z)) === stateId(s)) {
      // Clear the partner first, or losing its support would drop a second door.
      const before = this.world.get(other.x, other.y, other.z);
      this.world.setBlock(other.x, other.y, other.z, AIR);
      this.emit({ type: "blockChanged", edit: { x: other.x, y: other.y, z: other.z, state: AIR, before }, by });
    }
    if (by === MAKER_ID && blockDef(s).shape === "crop" && isRipe(s)) this.stats.reaped++;
    this.setBlock(x, y, z, AIR, by);
    // Ice that is dug becomes the water it was, as long as something is there to hold it.
    if (tool && this.mode === "journey" && stateId(s) === BLOCK.ice && this.world.get(x, y - 1, z) !== AIR && this.mayPour(x, y, z, BLOCK.water)) this.setBlock(x, y, z, makeState(BLOCK.water, 0), 0);
    if (tool && this.mode === "journey") for (const l of lootOf(s, tool.kind, tool.tier, () => this.rng.next())) this.toss(l.item, l.count, x + 0.5, y + 0.35, z + 0.5);
    return true;
  }
  /** Plants, torches, doors, beds and ladders beside a removed block fall if nothing holds them any more. Site braziers never do. */
  /** The first half of a door or a bed that is just going down. Its other half comes in the same breath, so nothing may break it now. */
  half: readonly [number, number, number] | null = null;
  private dropLoose(x: number, y: number, z: number): void {
    const h = this.half;
    for (const [a, b, c] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + a, ny = y + b, nz = z + c;
      if (h && h[0] === nx && h[1] === ny && h[2] === nz) continue;
      if (ny > 0 && ny < 127 && this.world.isLoaded(nx, nz) && this.world.get(nx, ny, nz) !== AIR && !holds(this, nx, ny, nz) && !this.isSiteBrazier(nx, ny, nz)) this.breakBlock(nx, ny, nz, 0, FIST);
    }
  }
  /** A cactus stands free, and breaks as soon as something solid stands beside it. */
  private crowd(x: number, y: number, z: number): void {
    for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (stateId(this.world.get(x + a, y, z + c)) === BLOCK.cactus && !holds(this, x + a, y, z + c)) this.breakBlock(x + a, y, z + c, 0, FIST);
  }
  /** Puts a plant that somebody has set down in line to grow. */
  planted(x: number, y: number, z: number): void { planted(this, x, y, z); }
  lightKeg(x: number, y: number, z: number, by: number): boolean { return lightKeg(this, x, y, z, by); }
  /** Whether a blast may take a block. The old places stay whole, whoever sets off what. */
  mayBlast(x: number, y: number, z: number, _by: number): boolean { return blockDef(this.world.get(x, y, z)).toughness !== Infinity && !isLid(this, x, y, z) && !isCampBox(this, x, y, z); }
  /** Whether the land can take so many more cells that differ from how it was made. */
  hasRoom(_cells: number): boolean { return true; }
  /** Check a whole placement before spending the held item. */
  canLay(_state: BlockState, cells: number): boolean { return this.hasRoom(cells); }
  /** Whether somebody may pour a bucket out here. */
  mayPour(_x: number, _y: number, _z: number, _id: number): boolean { return true; }
  /** Whether a keg may hurt a maker, by who lit it. */
  mayHarm(_p: Maker, _by: number): boolean { return true; }
  /** Who sits on a creature, as the picture shows it. */
  riderOf(c: Creature): number | undefined { return c.id === this.player.ride ? this.player.id : undefined; }
  /** The slots of a chest. One that nobody placed is a find. Where no chest stands there is nothing, and nothing is kept. */
  containerAt(x: number, y: number, z: number): Slots {
    const key = cellKey(x, y, z), have = this.containers.get(key);
    if (have) return have;
    if (stateId(this.world.get(x, y, z)) !== BLOCK.chest) return emptySlots(CHEST);
    const slots = this.firstFind(x, y, z);
    this.containers.set(key, slots);
    return slots;
  }
  furnaceAt(x: number, y: number, z: number): Furnace {
    const key = cellKey(x, y, z), have = this.furnaces.get(key), f = have ?? createFurnace(this.tick);
    if (!have && stateId(this.world.get(x, y, z)) === BLOCK.furnace) this.furnaces.set(key, f);
    return f;
  }
  /** What a chest that nobody placed holds: the old camps left a little behind. The same in every run, and in a room. */
  private firstFind(x: number, y: number, z: number): Slots {
    const slots = emptySlots(CHEST), r = new Rng((this.world.seed ^ Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0);
    const put = (item: string, n: number) => { if (n < 1) return; let i = r.int(0, CHEST - 1); while (slots[i]) i = (i + 1) % CHEST; addItem(slots, item, n, undefined, i, i + 1); };
    const b = this.world.deep?.basket, deep = !!b && b.x === x && b.y === y && b.z === z;
    put("bread", r.int(1, 3)); put("torch", r.int(3, 8)); put("coal", r.int(1, 4)); put("string", r.int(0, 3));
    if (r.chance(0.5)) put("arrow", r.int(6, 14));
    if (r.chance(0.5)) put("iron_ingot", r.int(1, 3));
    if (r.chance(0.3)) put("apple", r.int(1, 4));
    // The old camp in the Well is ready for a fight, and those beside the trails keep part of the next Wayspark.
    if (deep) { put("glow_arrow", 12); put("cooked_beef", 3); }
    if (isCampBox(this, x, y, z)) { put("glow_crystal", 2); put("gold_ingot", 1); }
    if (!deep) put("carrot", r.int(1, 3));
    return slots;
  }
  /** Whether a solid block here would sit inside somebody. */
  occupied(x: number, y: number, z: number, tall: number): boolean {
    const over = (b: { x: number; y: number; z: number }, half: number, height: number) =>
      b.x + half > x + 0.001 && b.x - half < x + 0.999 && b.z + half > z + 0.001 && b.z - half < z + 0.999 && b.y + height > y + 0.001 && b.y < y + tall - 0.001;
    return over(this.player, BODY.half, BODY.height) || this.creatures.some((c) => over(c, Math.min(0.6, boxOf(c).half), boxOf(c).height));
  }
  /** Braziers belong to their Waylamp and cannot be dug up. */
  isSiteBrazier(x: number, y: number, z: number): boolean { return this.waylamps.some((w) => w.braziers.some((b) => b[0] === x && b[1] === y && b[2] === z)); }

  /** The brazier at a cell or up to four cells above it, so its plinth answers to touch too. */
  brazierAbove(x: number, y: number, z: number): readonly [number, number, number] | null {
    // The deep ones stand on tall pillars, and only a touch on the brazier itself counts.
    for (const w of this.waylamps) for (const b of w.braziers) if (b[0] === x && b[2] === z && b[1] >= y && b[1] - y <= (w.index === DEEP ? 0 : 4)) return b;
    return null;
  }

  // --- reading ----------------------------------------------------------------------------------------------------
  /** Hands over and clears everything that happened since the last call. */
  drain(): SimEvent[] { const e = this.events; this.events = []; return e; }
  /** The same for the small signs of cues.ts. */
  drainCues(): SimCue[] { const c = this.cues; this.cues = []; return c; }

  /** Chooses the pose all four styles show. Short gestures win over the way the body moves. */
  private pose(p: Maker): void {
    let a: ActionId;
    const speed = len2(p.vx, p.vz);
    if (p.rest > 0) a = "rest";
    else if (p.gesture && this.tick <= p.gestureEnd) a = p.gesture;
    else {
      p.gesture = null;
      a = p.draw > 0 ? "shoot" : p.guard > 0 ? "block" : p.ride ? "ride" : p.gliding ? "glide" : p.climbing ? "climb" : p.liquid ? "swim" : p.flying ? "idle"
        : !p.ground ? (p.vy > 0.5 ? "jump" : p.coyote > 0 ? "walk" : "fall") : p.crouching ? "sneak" : speed > 5 ? "run" : speed > 0.4 ? "walk" : "idle";
    }
    if (a !== p.action) { p.action = a; p.actionTick = this.tick; }
  }

  /** Notes how a body moves before it moves on. Call it where its old place is noted. */
  pace(b: Body): void {
    const s = this.paces.get(b);
    if (s) { s.vx = b.vx; s.vy = b.vy; s.vz = b.vz; s.stride = b.stride; } else this.paces.set(b, { vx: b.vx, vy: b.vy, vz: b.vz, stride: b.stride });
  }
  /** Everything a frame needs, blended `alpha` (0..1) of the way from the last tick to this one. Objects are reused. */
  view(alpha: number): SimView {
    const p = this.player, a = clamp(alpha, 0, 1), phase = phaseOf(Math.max(0, this.dayTick - 1 + a));
    // Slow things move every third tick, so their blend is spread over three.
    const slow = ((this.tick % SLOW_TICK) + a) / SLOW_TICK;
    const actors = this.actorPool, drops = this.dropPool, now = this.tick + a;
    actors.length = this.creatures.length + 1;
    const x = lerp(p.px, p.x, a), y = lerp(p.py, p.y, a), z = lerp(p.pz, p.z, a), yaw = p.pyaw + wrap(p.yaw - p.pyaw) * a, pitch = lerp(p.ppitch, p.pitch, a);
    const lift = lerp(p.pease, p.ease, a);
    // Somebody asleep lies as their bed stands, whichever way they looked.
    fill(actors, 0, p.id, "maker", x, y - lift, z, p.rest > 0 ? p.lie : yaw, pitch, p, this.paces.get(p), a, p.action, handTime(p, now), heldItem(p), p.hurt, 0.5, this.name);
    actors[0].fishing = p.fishing;
    actors[0].contact = handContact(p);
    actors[0].missed = p.action === "strike" && !actors[0].contact;
    dress(actors[0], offItem(p), wornBy(p), drawn(p), p.fire > 0); actors[0].avatar = avatarOf(p.id, this.profileSkin);
    this.creatures.forEach((c, i) => {
      const t = c.id === p.ride ? a : slow;
      fill(actors, i + 1, c.id, c.kind, lerp(c.px, c.x, t), lerp(c.py, c.y, t), lerp(c.pz, c.z, t), c.pyaw + wrap(c.yaw - c.pyaw) * t, lerp(c.ppitch, c.pitch, t),
        c, this.paces.get(c), t, c.action, (now - c.actionTick) / TICK_HZ, c.kind === "skeleton" ? "bow" : null, c.hurt, c.tint, undefined);
      mark(actors[i + 1], c, this.riderOf(c));
    });
    let shown = 0;
    for (const list of [this.drops, this.shots]) for (const d of list) {
      if ("fetch" in d && d.fetch?.carrying) {
        const wolf = actors.find((a) => a.kind === "wolf" && a.id === d.fetch!.wolf);
        if (wolf) { wolf.held = d.item; continue; }
      }
      const v = (drops[shown++] ??= { id: 0, item: "", x: 0, y: 0, z: 0, age: 0 });
      v.id = d.id; v.item = d.item; v.x = lerp(d.px, d.x, slow); v.y = lerp(d.py, d.y, slow); v.z = lerp(d.pz, d.z, slow); v.age = d.age; v.count = "count" in d ? d.count : 1;
      if ("weight" in d || d.inFlight) {
        const f = (v.flight ??= [0, 0, 0]);
        f[0] = d.vx; f[1] = d.vy; f[2] = d.vz;
      } else v.flight = undefined;
    }
    drops.length = shown;
    return {
      dayPhase: phase, sunDir: sunDirection(phase), daylight: daylightAt(phase), hush: this.hush, underwater: p.under,
      region: this.world.regionAt?.(Math.floor(p.x), Math.floor(p.z), Math.floor(p.y)) ?? "", actors, drops,
      target: this.aim && !this.meleeAim ? { x: this.aim.x, y: this.aim.y, z: this.aim.z, face: this.aim.face, dig: p.dig?.amount ?? 0, point: p.dig?.point } : null,
      held: heldItem(p), offhand: offItem(p), eye: { x, y: y + eyeHeight(p) - lift, z, yaw, pitch }, grapple: p.grapple,
    };
  }

  /** Where the held block would go if place were pressed now, and how it would stand. Reads only; ask once after each step. */
  preview(): Preview | null { return preview(this, this.player); }

  hud(): HudView {
    const p = this.player, o = this.open, box = o?.station === "chest" ? this.containers.get(cellKey(o.x, o.y, o.z)) ?? null : null, f = o?.station === "furnace" ? this.furnaces.get(cellKey(o.x, o.y, o.z)) : undefined;
    if (f) tendFurnace(f, this.tick);
    return {
      mode: this.mode, health: p.health, food: p.food, air: p.air, armor: armorPoints(wornBy(p)), burning: p.fire > 0, boosts: p.boosts,
      slots: p.slots, grid: p.slots.slice(SLOT.grid, OWN), result: gridMakes(this, p)?.gives ?? null, slot: p.slot, open: o, container: box, furnace: f ? furnaceView(f) : null,
      guide: guideView(this), notice: noticeNow(this), duskStep: this.duskStep, day: this.days + 1, safe: isSafe(this, p.x, p.y + 0.5, p.z),
      waylampsLit: ringLit(this), deepLit: deepLamp(this)?.state === "lit", title: titleOf(this), resting: p.rest > 0, riding: p.ride !== 0, flying: p.flying,
      kindle: p.kindle?.amount ?? 0, draw: drawn(p), meal: p.meal ? 1 - p.meal.left / seconds(LIFE.meal) : 0, fallen: p.fallen,
    };
  }
  /** The recipe book as this maker sees it now. */
  book(): CardView[] { return recipeBook(this, this.player); }
  /** Optional goals for makers who like lists. Counted on demand, never saved. */
  almanac(): AlmanacEntry[] { return almanac(this); }

  // --- saving -----------------------------------------------------------------------------------------------------
  snapshot(): SimSnapshot {
    return clone({
      v: SNAPSHOT_VERSION, seed: this.world.seed, mode: this.mode, tick: this.tick, dayTick: this.dayTick, days: this.days, rng: this.rng.state,
      nextId: this.nextId, editHash: this.editHash, goal: this.goal, guide: GUIDE_VERSION, hush: this.hush, bright: this.bright,
      player: { ...this.player, fishing: null }, seen: [...this.seen], cards: [...this.cards], stats: this.stats,
      containers: [...this.containers].map(([k, s]) => [k, copySlots(s)] as [string, Slots]), furnaces: [...this.furnaces], lamps: [...this.lamps.values()],
      waylamps: this.waylamps, creatures: this.creatures, drops: this.drops, shots: this.shots, wet: [...this.wet.values()],
      loose: [...this.loose.values()], dying: [...this.dying.values()], grows: [...this.grows.values()], kegs: [...this.kegs.values()],
    });
  }
  /** Replaces the whole state. The world must already hold the matching edits. Throws on a save it cannot read. */
  restore(saved: unknown): void {
    const s = clone(checkSnapshot(saved));
    if (s.seed !== this.world.seed) throw new Error("This save belongs to another world.");
    this.mode = s.mode; this.tick = s.tick; this.dayTick = s.dayTick; this.days = s.days; this.rng = new Rng(s.rng); this.nextId = s.nextId;
    this.editHash = s.editHash; this.hush = s.hush; this.bright = s.bright; this.player = s.player; this.player.fishing = null;
    // A slot naming an item this build does not have is emptied instead of breaking the pack.
    const known = (slots: Slots): Slots => slots.map((k) => (k && itemDef(k.item) ? k : null));
    this.player.slots = known(s.player.slots);
    this.seen = new Set(s.seen); this.cards = new Set(s.cards); this.stats = { ...newStats(), ...s.stats };
    const by = <T extends readonly number[]>(list: T[]) => new Map(list.map((l) => [cellKey(l[0], l[1], l[2]), l]));
    this.containers = new Map(s.containers.map(([k, v]) => [k, known(v)])); this.lamps = by(s.lamps);
    // A furnace out of another history has that one's clock. Where it is ahead of ours, the fire would stand still until we have caught up.
    this.furnaces = new Map(s.furnaces.map(([k, f]) => [k, { ...f, slots: known(f.slots), at: Math.min(f.at, s.tick) }]));
    this.allLamps = []; this.waylamps = s.waylamps; this.creatures = s.creatures.map(complete); this.drops = s.drops; this.shots = s.shots;
    this.wet = by(s.wet); this.loose = by(s.loose); this.dying = by(s.dying); this.grows = by(s.grows); this.kegs = by(s.kegs);
    // The list of goals has changed since some saves were made. Those start at the top and skip whatever is already met.
    this.goal = s.guide === GUIDE_VERSION ? s.goal : 0;
    this.open = null; this.aim = null; this.meleeAim = null; this.notice = null; this.later = null; this.events = []; this.cues = []; this.placed = true; this.unsure = true;
  }
  /** Digest of the full state, including every edit made so far. Two runs that agree here agree everywhere. */
  hash(): string { const d = new Digest(); d.any(this.snapshot()); return d.hex(); }
}

/** What only makers show, and what only creatures do. Actors are pooled, so everything is set each time. */
function dress(a: ActorView, offhand: string | null, worn: ActorView["worn"], draw: number, burning: boolean): void {
  a.offhand = offhand; a.worn = worn; a.draw = draw; a.burning = burning; a.shorn = a.tame = a.young = a.fond = undefined; a.rider = undefined;
}
function mark(a: ActorView, c: Creature, rider: number | undefined): void {
  a.offhand = undefined; a.worn = undefined; a.shorn = c.kind === "sheep" && c.bare > 0; a.tame = c.friend; a.burning = c.fire > 0; a.rider = rider; a.young = c.young > 0; a.fond = c.fond > 0;
  a.draw = c.action === "shoot" ? Math.min(1, Math.max(0, a.actionTime)) : undefined;
}
interface Pace { vx: number; vy: number; vz: number; stride: number }
type Body = Maker | Creature;
/** No push, wing or fall changes the speed of a body that much from one step to the next: only legs that spring do, off the ground or up a ledge. */
const SPRING = JUMP_SPEED / 2;
/** Rising and sinking are blended too, but a fall that ends does so at once, and so does a jump that begins: picture and sound know both by that. */
const rise = (from: number, to: number, t: number) => ((from < -2 && to > -1.5) || to - from > SPRING ? to : lerp(from, to, t));

/** Writes one pooled ActorView. `was` is how the body moved before, `t` how far the blend from there to `v` has come. */
function fill(pool: ActorView[], i: number, id: number, kind: ActorView["kind"], x: number, y: number, z: number, yaw: number, pitch: number,
  v: Pace, was: Pace = v, t: number, action: ActionId, actionTime: number, held: string | null, hurt: number, tint: number, name: string | undefined): void {
  const a = (pool[i] ??= {} as ActorView);
  a.id = id; a.kind = kind; a.x = x; a.y = y; a.z = z; a.yaw = yaw; a.pitch = pitch;
  a.vx = lerp(was.vx, v.vx, t); a.vy = rise(was.vy, v.vy, t); a.vz = lerp(was.vz, v.vz, t);
  a.action = action; a.actionTime = Math.max(0, actionTime); a.stride = lerp(was.stride, v.stride, t); a.held = held; a.hurt = hurt; a.tint = tint; a.name = name;
}

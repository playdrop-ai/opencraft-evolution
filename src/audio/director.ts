import type { ActionId, CreatureKind, FrameView, SimEvent, Vec3 } from "../contract";
import { stateId, stateVariant } from "../contract";
import { BLOCK, BLOCKS, swings, type BlockDef } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { ITEM } from "../content/items";
import type { SharedCue } from "../net";
import type { UiCue } from "../ui/model";
import { V_DIMMED, isOpen } from "../world/variants";
import { WELL } from "../world/gen/well";
import { BODY, JUMP_SPEED, MOVE } from "../sim/tuning";
import { LIFE_TAKES, lifeAt, lifeEvery, lifeKey, regionOf, type BedId } from "./ambience";
import { Bank, type Rank } from "./bank";
import { MOMENT_IDS, cryKey, cueSound, saysOf, type Cry } from "./effects";
import { Crowd, FAINT, LEVEL, UNDER } from "./friends";
import { noteFor } from "./instruments";
import { FAMILIES, STUFF, SWINGS, SWING_TAKES, TAKES, TOUCHES, feltAs, materialKey, swingKey, type Stuff, type Swing, type Touch } from "./materials";
import { LoopDeck, VoicePool, glide, type PlayOptions } from "./pool";
import { Programme, pickMood, type Mood, type Note } from "./score";
import { HALF, HALVES, Surroundings, hear, wallsBetween, type Ear, type FamilyAt, type Heard, type Spot } from "./space";
import { gain as decibels } from "./synth";

/** How much faster, and so higher, the voice of a young one is. */
const SMALL = 1.42;
/** One actor as far as sound cares. Everything after the position is optional: without it there are simply fewer sounds. */
interface HeardActor { id: number; kind: CreatureKind | "maker"; x: number; y: number; z: number; young?: boolean; action?: ActionId; actionTime?: number; held?: string | null; vx?: number; vy?: number; vz?: number; yaw?: number; pitch?: number }
/** The parts of a frame that sound reads. `mode` forces a mood, for the interface sheet. */
export type SoundView = Pick<FrameView, "time" | "dt" | "dayPhase" | "region" | "hush" | "underwater"> & { camera: { x: number; y: number; z: number; yaw: number }; actors: readonly HeardActor[]; drops?: readonly (Spot & { id: number })[]; /** The block you look at, and where your line is hooked. */ target?: Spot | null; grapple?: Spot | null; mode?: string };
/** What an event alone does not say. `row: false`: a block that lands here by itself, such as a falling crumb in a film. No hand draws it, so it belongs to no row and changes none. */
export interface About { row?: boolean }
export interface Levels { master: number; music: number; effects: number; ambience: number }
/** For the measuring tools: a context of their own and a seeded generator, so a scene renders the same way twice. */
export interface AudioOptions { context?: BaseAudioContext; random?: () => number; threads?: boolean; /** Is the block here half as high again as its cell, as fences and walls are? */ tall?: (x: number, y: number, z: number) => boolean }

/**
 * THE MIX. At these slider positions every bus is at 1, so the loudness written next to each clip is the loudness that
 * leaves the game, give or take TRIM. Effects lead, the air of the place lies under them, music under that. tools/listen renders five minutes of play and checks the sum: about -19 LUFS (a fight around a lamp -18), never above -1 dBTP.
 */
const NORMAL: Levels = { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7 };
/** Trim of each bus against the clips, dB. Clips are made quieter than they are played, which leaves room in them. */
const TRIM: Record<"music" | "effects" | "ambience", number> = { music: 0, effects: 9, ambience: 2.5 };
/** Single sounds of the land come from ten or twenty blocks away, so they are played this much louder than their clips, dB. */
const LIFE_LIFT = 8;
/** Voices that may sound at once. Loops add at most ten sources more. */
const VOICES = { effects: 16, life: 4, band: 20 };
/** Sound kept in memory, bytes, open and packed together. bank.ts says how it keeps to it. */
const MEMORY = 19e6;

/** Heard often and early, so made first, even before the first touch. And a storm in a few strokes, for a slow phone whose world opens under one. */
const FIRST = ["ui.move", "ui.slot", "ui.open", "ui.close", "ui.pick", "ui.drop", "ui.deny", "storm.first", "ui.start", "ui.look"];
const SOON = ["pickup", "ui.make", "card", "splash", "hit", "hurt", "lamp.on", "swing.hand", "thump"];
/** Notes of the pickup run, semitones: A B C# E F#. */
const RUN = [0, 2, 4, 7, 9];
/**
 * Blocks that follow each other faster than ROW seconds are drawn, not set down: one every 83 ms (BEAT). A row that has begun goes on until a pause of
 * REST, which is still shorter than the 0.22 s of a hand that simply stays down. Its blocks walk up and down the first notes of the run.
 */
const ROW = 0.125, REST = 0.2, BEAT = 1 / 12, ROW_NOTES = RUN.slice(0, 4);
/**
 * Blocks of a friend come over a line that holds them back and lets them go in bunches. So a row of theirs shows in how many came lately, FLOW seconds for
 * three, and not in the pause before the last; only the second block shows by its pause, which may be NEXT seconds long. Every other block is heard, on an even beat of its own, at most AHEAD_OF seconds behind.
 */
const FLOW = 0.55, NEXT = 0.16, AHEAD_OF = 0.35;
/** Seconds between two taps at a place where a block does not fit, from the first on. After CALM seconds without one the next counts as the first. */
const TAPS = [0, 0.4, 0.7, 1.1], CALM = 1.5;
/** Seconds a storm that opens the world waits for its true sound. The swell is still so soft then that nobody misses its beginning; the blow falls after 2.2. */
const PATIENCE = 0.8;
/** The four lamps stand on D, E, F# and A, so together they are a cadence. */
const LAMP_KEYS = [-7, -5, -3, 0];
/** Each dusk warning adds one lower stroke: B A F# E C#. */
const DUSK = [0, -2, -5, -7, -10];
/**
 * While a storm is near the music steps forward, dB, and its wind keeps to the level of any other. Everywhere else music lies under the world; here it
 * says how the fight goes, and used to drown in the air. Measured in the scene `storm`: all three lie within 3 dB of each other.
 */
const STORM_LIFT = 1.5, STORM_AIR = 0;
/**
 * What a storm needs in its first seconds. Nobody knows when a maker will touch a lamp, so it is made with the everyday sounds, long
 * before, and it stays (see `stays` in bank.ts). Then what it needs later: in the hall of the deep lamp, and when it is about to end.
 */
const STORMY = ["gust.draw", "storm", "gust.blow", "flame.hold", "storm.tire", "storm.reel", ...saysOf("dimming")], STORMY_BELOW = ["gold", "storm.split"], WON = ["waylamp"], WON_BELOW = ["waylamp.deep", "well"];
/** Blocks to a creature whose voice is worth having ready, and seconds between two looks at what comes next. */
const NEAR = 64, LOOK = 3;
/** Blocks from the middle of a maker to the block at work, with some to spare: a picture of a friend is a little behind. */
const ARM = 7.5;
/** So many blocks farther from what happens counts whoever is not seen to do it, and past ASIDE from where you look it was not you, if there is anybody else. */
const IDLE = 2.5, ASIDE = 2.5;
/** Seconds of the title before anything is made: the first picture goes first. */
const HUSHED = 1.2;
/**
 * A body that comes down faster than SOFT metres a second is heard to land; from THUD on it lands with a thump. A jump on level ground ends at 8.
 * SOFT and HARD are those of the dust in src/render/moments, so what one sees and what one hears weigh the same, whatever the style.
 */
const SOFT = 5, THUD = 9, HARD = 17;
/** Blocks within which the nearest thing of the night is heard to come, again and again. */
const COMES = 15;
/** Blocks within which the feet of others are heard to land or to plunge. */
const EARSHOT = 24;
/** Rare and long: made when they are near, not at the start. */
const RARE = /^(waylamp|storm|gust|flame|ring|well|gold)/;

type Extra = Omit<PlayOptions, "gain" | "heard"> & {
  /** dB on top of the clip. */
  db?: number;
  /** Seconds from now. */
  after?: number;
  /** Worth waiting for if the clip is not made yet. `swell`: it begins with nothing and all points at its end, so one that comes late begins in the middle. */
  late?: boolean; swell?: boolean;
  /** Plays instead of a late one that takes too long. */
  stand?: string;
  /** Seconds before the same thing may sound again, and the name it is counted under. */
  gap?: number; as?: string;
  spare?: string;
};

/**
 * All sound in one place. Create it at any time; it stays silent and holds no AudioContext until `unlock()` is called
 * from inside a real key, click or touch. Hosts drive it with `setAllowed`: there is no mute button of our own there.
 */
export class AudioDirector {
  private context: AudioContext | null = null;
  private bank: Bank | null = null; private master!: GainNode; private buses!: Record<"music" | "effects" | "ambience", GainNode>;
  private sends!: Record<"music" | "effects" | "ambience", GainNode>; private ducks!: Record<"music" | "ambience", GainNode[]>;
  private effects!: VoicePool; private life!: VoicePool; private band!: VoicePool;
  private bed!: LoopDeck; private threat!: LoopDeck; private rush!: LoopDeck;
  private bedTone!: BiquadFilterNode; private bedGain!: GainNode; private threatGain!: GainNode; private rushGain!: GainNode; private muffle!: BiquadFilterNode; private depth!: BiquadFilterNode;
  private levels: Levels = { ...NORMAL };
  private allowed = true; private failed = false;
  private readonly programme: Programme; private readonly around: Surroundings; private readonly random: () => number;
  private lampAt = -1e9; private lampDeep = false; private stormSeen = -1e9; private clock = 0; private digAt = -1e9; private strokeAt = -1e9; private struck = ""; private nextCry = 6; private nextNear = 0; private nextLife = 5; private swimAt = 0; private duckEnd = 0; private duckDeep = 1;
  private ear: Ear = { x: 0, y: 0, z: 0, yaw: 0 };
  private view: SoundView | null = null; private self: HeardActor | null = null;
  /** Flames lit since this storm began, by place; true is gold. */
  private readonly flames = new Map<string, boolean>(); private tired = 0; private storms = 0; private readonly breaths = new Map<number, number>();
  /** Clips of the piece that plays and of the storm that rages: the store holds on to them. */
  private tuned: readonly string[] = []; private fight: readonly string[] = [];
  private road = 0; private roadAt = -1e9;
  /** The simulation speaks up itself (`sign`), so what it says need not be guessed. */
  private signed = false; private footAt = -1e9; private airAt = -1e9;
  /** Friends on foot and friends at work, all in one. */
  private readonly crowd = new Crowd();
  /** Rows of friends: when the last blocks came, how many are drawn and not yet heard, and when the next is due. */
  private readonly theirs = new Map<number, { came: number[]; n: number; owed: number; note: number; up: number; due: number }>();
  /** Rows of blocks being drawn, by whoever draws them: the last block, how many before it, the note and its direction, and when the next is due. */
  private readonly rows = new Map<number, { at: number; n: number; note: number; up: number; due: number }>();
  /** Taps in a row at a place where nothing fits. */
  private taps = 0; private tapAt = -1e9; private tapped = -1e9;
  /** Sounds that wait for their clip, and what speaks if it takes too long. */
  private readonly waits = new Set<{ until: number; speak: () => boolean }>();
  /** The graph is put together in pieces, one per frame. */
  private pieces: Generator<void> | null = null; private whole = false;
  /** The sound of the browser is being woken, somebody has pressed in the meantime, and what the interface wanted to say to that. */
  private woken = false; private waking = false; private pressed = false; private asked: { cue: UiCue; at: number } | null = null;
  /** How every body moved in the frame before, which things lie in water, and whether the world tells air from water at all (see `wet`). */
  private readonly bodies = new Map<number, Body>(); private readonly afloat = new Map<number, boolean>(); private airy = false; private deep = false; private frames = 0;
  private foot = 1; private run = 0; private runAt = -1e9; private gaveAt = -1e9; private tookAt = -1e9; private wetAt = -1e9; private piece: unknown = null;
  private readonly recent = new Map<string, number>(); private readonly takes = new Map<string, number>(); private readonly begun = new Map<string, number>();
  private readonly deeds = new Map<number, { action: string; time: number; began: number }>();
  private readonly onHide = () => { void this.settle(); };
  /** Times the sound was put to sleep: what was asked for before belongs to a moment that is over. */
  private naps = 0; private tried = 0; private lookAt = 0; private silent = 0;
  private born: number | null = null; private stocked = false;

  /** `familyAt` names the material of a block, because digProgress events carry only its place. */
  constructor(private readonly familyAt: FamilyAt = () => "earth", private readonly options: AudioOptions = {}) {
    this.random = options.random ?? Math.random; this.around = new Surroundings(familyAt); this.programme = new Programme(Math.floor(this.random() * 1e6));
  }

  /** Call from an input event. Safe to call on every one. */
  unlock(): void {
    if (this.failed) return;
    if (!this.context) {
      this.pressed = true;
      // It takes a moment more, and nobody waits for it: see `wake`.
      if (this.waking) return;
      this.pieces = this.build(); this.assemble(!!this.options.context); const { asked } = this; this.asked = null;
      if (asked && performance.now() - asked.at < 1000) this.cue(asked.cue);
    }
    void this.settle();
  }
  /** The host's say over sound (`sdk.host.audioAllowed`). */
  setAllowed(allowed: boolean): void { this.allowed = allowed; void this.settle(); }
  setLevels(l: Levels): void { this.levels = { master: l.master, music: l.music, effects: l.effects, ambience: l.ambience }; this.applyLevels(); }

  /** One sound per thing that happened. Everything is limited so a storm of events stays a texture, not a wall. */
  event(e: SimEvent, about: About = {}): void {
    if (!this.live) return;
    switch (e.type) {
      case "step": {
        this.tread(this.ground(e.family, e.x, e.y - 0.5, e.z), 1); break;
      }
      case "digProgress": {
        const at = middle(e), friend = this.friendAt({ ...at, by: (e as { by?: number }).by }, "dig");
        // A friend who stops digging does not begin your own stroke anew, and neither does the block you have left: the first stroke on the next one is told before it.
        if (e.amount <= 0) { if (friend === null && this.struck === cellOf(at)) this.digAt = -1e9; break; }
        // The signs name the strokes. This one only opens the first of your own.
        const stuff = () => this.ground(this.familyAt(e.x, e.y, e.z), e.x, e.y, e.z);
        if (friend === null) { if (this.clock - this.digAt >= 0.25 && this.clock - this.strokeAt > SWING) this.stroke(stuff(), at, e.amount, 1); }
        else if (!this.signed && this.clock - (this.recent.get(`picks of ${friend}`) ?? -1e9) >= 0.19) { this.recent.set(`picks of ${friend}`, this.clock); this.chips(at, stuff(), e.amount, 1, friend); }
        break;
      }
      case "blockChanged": this.changed(e.edit.x, e.edit.y, e.edit.z, e.edit.before, e.edit.state, e.by, about.row !== false); break;
      case "hit": {
        const who = this.view?.actors.find((a) => a.id === e.target), at = { x: e.x, y: e.y, z: e.z };
        // It is you when it says so. Somebody whose picture is not here yet is somebody else.
        if (!this.self || e.target === this.self.id) { this.play("hit", { at, weight: 5, gap: 0.05, as: "your hit" }); this.play("hurt", { weight: 6, gap: 0.2 }); this.duck(-4, 0.25, 0.8); break; }
        // Friends have keys of their own, each one of them: one blow of a storm may meet all of you at once, and nobody's pain is lost in that of another.
        if (who?.kind === "maker" || !who) { this.play("hit", { at, db: -UNDER, weight: 0, gap: 0.05, as: `hit of friend ${e.target}` }); this.play("hurt", { at, db: -UNDER, weight: 0, gap: 0.2, as: `hurt of friend ${e.target}` }); break; }
        const friend = e.striker === undefined ? this.striker(at) : e.striker === this.self.id ? null : e.striker;
        const met = friend === null && this.clock - this.tookAt < 0.06; if (friend === null) this.gaveAt = this.clock;
        if (!met) this.play("hit", { at, db: friend === null ? 0 : -UNDER, weight: friend === null ? 4 : 0, gap: 0.05, as: `hit ${e.target}` }); this.cry(who.kind, "hurt", { ...at, young: who.young });
        break;
      }
      case "defeated": this.cry(e.kind, "end", e); break;
      case "pickup": {
        // Things picked up one after another climb a few notes.
        this.run = this.clock - this.runAt < 1.4 ? Math.min(RUN.length - 1, this.run + 1) : 0;
        if (this.play("pickup", { speed: semitones(RUN[this.run]), db: -this.run * 0.6, weight: 2, gap: 0.08 })) this.runAt = this.clock;
        break;
      }
      case "crafted": {
        this.play("ui.make", { weight: 5, gap: 0.12, late: true });
        // What came off the bench answers with its own voice.
        const item = ITEM[e.item], tool = item?.tool, block = item?.places ? BLOCKS[BLOCK[item.places]] : null;
        if (block) this.touch(stuffOf(block), "place", { at: null, db: -5, after: 0.52, speed: weightOf(block), weight: 3 });
        else if (tool) this.play((SWINGS as readonly string[]).includes(tool.kind) ? swingKey(tool.kind as Swing, 0) : tool.kind === "sword" ? "swing.sword" : tool.kind === "bow" ? "swing.bow" : "swing.line", { db: -1, after: 0.52, speed: 0.92 + tool.tier * 0.045, weight: 3 });
        break;
      }
      case "cardFound": this.play("card", { weight: 3, gap: 0.8 }); break;
      case "splash": if (this.self && Math.hypot(e.x - this.self.x, e.z - this.self.z) < 0.8) this.wetAt = this.clock; this.splash(e, e.strength); break;
      case "dusk": {
        this.duck(-5, 0.6 + e.step * 0.7, 2.5);
        for (let i = 0; i < Math.min(5, e.step); i++) this.play("dusk", { speed: semitones(DUSK[i]), db: -1.5 * (e.step - 1 - i) * 0.4, after: i * 0.72, weight: 6, late: true });
        break;
      }
      case "dawn": this.duck(-6, 3, 3); this.play("dawn", { weight: 7, gap: 2, late: true }); break;
      case "waylampLit": {
        this.lampAt = this.clock; this.lampDeep = e.index > 3; if (!this.lampDeep) this.arm(["ring.whole"]);
        this.duck(-15, this.lampDeep ? 7.5 : 4.2, 4);
        if (this.lampDeep) this.play("waylamp.deep", { weight: 9, gap: 3, late: true }); else this.play("waylamp", { speed: semitones(LAMP_KEYS[e.index] ?? 0), weight: 9, gap: 3, late: true });
        break;
      }
      // Your own harm. A blow says "hit" as well; hunger, fire and a fall say only this.
      case "hurt": {
        const me = !this.self || e.target === this.self.id;
        // Who gives and takes a blow at the same moment hears one of them: two of the same are one hollow sound.
        const met = me && this.clock - this.gaveAt < 0.06; if (me) this.tookAt = this.clock;
        if ((e.by === "hit" || e.by === "shot") && !met) this.play("hit", me ? { weight: 5, gap: 0.05, as: "your hit" } : { at: { x: e.x, y: e.y, z: e.z }, db: -UNDER, weight: 0, gap: 0.05, as: `hit of friend ${e.target}` });
        this.play("hurt", me ? { weight: 6, gap: 0.2 } : { at: { x: e.x, y: e.y, z: e.z }, db: -UNDER, weight: 0, gap: 0.2, as: `hurt of friend ${e.target}` }); if (me) this.duck(-4, 0.25, 0.8);
        break;
      }
      case "eat": this.play("eat", { weight: 3, gap: 0.5 }); break;
      case "toolBroke": this.play("tool.broke", { weight: 5, gap: 0.2, late: true }); break;
      case "shot": this.play("swing.bow", { at: { x: e.x, y: e.y, z: e.z }, weight: 4, gap: 0.05 }); break;
      case "tamed": if (!this.signed) this.play("friend", { weight: 4, gap: 3, late: true }); break;
      case "born": this.play("friend", { at: { x: e.x, y: e.y, z: e.z }, weight: 4, gap: 2, late: true }); this.cry(e.kind, "idle", { x: e.x, y: e.y, z: e.z, young: true }); break;
      case "sheared": this.play("shear", { at: { x: e.x, y: e.y, z: e.z }, weight: 4, gap: 0.2, late: true }); break;
      case "smelted": this.play("pickup", { weight: 3, gap: 0.08 }); break;
      case "fuse": this.play("fuse", { at: middle(e), speed: Math.max(0.5, Math.min(2, 3 / Math.max(0.5, e.seconds))), weight: 6, late: true }); break;
      case "exploded": this.duck(-8, 0.6, 2); this.play("blast", { at: middle(e), db: 3, weight: 9, late: true }); break;
      case "fainted": this.duck(-10, 3, 4); this.play("faint", { weight: 9, gap: 2, late: true }); break;
      case "openStation": {
        const own = ({ crafting_table: "m.wood.place.0", furnace: "m.rock.place.0", chest: "door.open" } as Record<string, string>)[e.station];
        if (own) this.play(own, { at: middle(e), db: -5, weight: 2, gap: 0.3 });
        break;
      }
    }
  }
  /**
   * Small signs of the simulation (`sim.drainCues()`). Give them before the events of the same frame. Without them the director
   * reads what it can from blocks and from what the storm does, as it must in a film or as a guest; with them it knows. Nothing
   * sounds twice. In a shared world `by` is the friend whose body a sign comes from. Then it sounds where the friend is, and softer than your own.
   */
  sign(c: SharedCue): void {
    this.signed = true;
    if (!this.live || (c.by !== undefined && c.by !== this.self?.id && this.friendly(c, c.by))) return;
    switch (c.type) {
      case "footfall": { const b = BLOCKS[BLOCK[c.block]]; if (b) this.tread(stuffOf(b), weightOf(b)); break; }
      case "digStroke": { const b = BLOCKS[BLOCK[c.block]]; if (!b) break; const who = this.friendAt(c, "dig"); if (who !== null) this.chips(c, stuffOf(b), c.amount, weightOf(b), who); else if (this.clock - this.strokeAt > SWING) this.stroke(stuffOf(b), c, c.amount, weightOf(b)); break; }
      case "flameHolds": this.holds(c, c.secs); break;
      case "flameGold": this.golden(c, c.gold); break;
      case "stormTires": this.tire(this.view?.actors.find((a) => a.id === c.id) ?? c, c.tired); break;
      case "stormBreath": this.breaths.set(c.id, c.secs); this.breath(this.view?.actors.find((a) => a.id === c.id) ?? c, c.secs); break;
      // A storm has a sound of its own for waking.
      case "woken": if (c.kind !== "dimming") this.cry(c.kind, "special", c); break;
      case "befriended": this.play("friend", { weight: 4, gap: 3, late: true }); break;
      case "warmAir": this.airAt = this.clock; this.play("updraft", { db: Math.min(4, (c.speed - 12) * 0.3), weight: 5, gap: 1, late: true }); break;
      case "waycampLit": this.duck(-4, 1.2, 2); this.play("waycamp", { at: c, db: 3, weight: 6, gap: 2, late: true }); break;
      case "cantPlace": this.refuse(c); break;
    }
  }
  /** A sign of a friend. False when it is no more theirs than yours, such as a lamp. */
  private friendly(c: SharedCue, by: number): boolean {
    switch (c.type) {
      case "footfall": { const b = BLOCKS[BLOCK[c.block]], db = b ? this.crowd.hears(by, this.heard(c).gain, this.clock, LEVEL.step) : null; if (db !== null) this.touch(stuffOf(b), "step", { at: c, speed: weightOf(b), db, weight: 0 }); return true; }
      case "digStroke": { const b = BLOCKS[BLOCK[c.block]]; if (b) this.chips(c, stuffOf(b), c.amount, weightOf(b), by); return true; }
      // Counted apart from your own, so a friend who falls through warm air never takes the sound from you.
      case "warmAir": this.play("updraft", { at: c, db: Math.min(0, (c.speed - 12) * 0.3) - UNDER, weight: 0, gap: 0.8, as: `updraft of ${by}`, late: true }); return true;
      case "befriended": this.play("friend", { at: c, db: -UNDER, weight: 0, gap: 2, as: `friend of ${by}`, late: true }); return true;
      // Where their blocks do not fit is their own affair.
      case "cantPlace": return true;
      default: return false;
    }
  }
  /** A stroke of a friend: only what the block says. Their tool would be one more sound five times a second. */
  private chips(at: Spot, stuff: Stuff, amount: number, weight: number, who: number): void {
    const db = this.crowd.hears(who, this.heard(at).gain, this.clock, LEVEL.dig);
    if (db !== null) this.touch(stuff, "dig", { at: { x: at.x, y: at.y, z: at.z }, db, speed: weight * (0.93 + amount * 0.15), weight: 0 });
  }
  /**
   * The friend who does `what` at a place, or null when it is you. A name says it at once. Without one it is whoever looks at the place, or, where a picture
   * does not tell where they look, whoever is nearest to it; who is seen to do it goes before who is not. What nobody here can reach was done by somebody
   * whose picture is not here yet: -1.
   */
  private friendAt(at: Spot & { by?: number }, what: ActionId): number | null {
    const me = this.self; if (!me) return null;
    if (at.by !== undefined) return at.by === me.id ? null : at.by;
    const reach = (a: HeardActor) => Math.hypot(a.x - at.x, a.y + 1 - at.y, a.z - at.z), mine = reach(me) < ARM, others = this.view!.actors.filter((a) => a !== me && a.kind === "maker" && reach(a) < ARM);
    if (!others.length) return mine ? null : -1;
    const look = me.yaw !== undefined && others.every((a) => a.yaw !== undefined), miss = (a: HeardActor) => (look ? beside(a, at) : reach(a)) + (a.action === what ? 0 : IDLE);
    const t = this.view!.target, aims = !!t && Math.floor(at.x) === t.x && Math.floor(at.y) === t.y && Math.floor(at.z) === t.z;
    const own = !mine ? Infinity : aims ? (me.action === what ? 0 : IDLE) : look && beside(me, at) > ASIDE ? Infinity : miss(me);
    let who: number | null = own < Infinity ? null : -1, best = own; for (const a of others) { const m = miss(a); if (m < best) { best = m; who = a.id; } }
    return who;
  }
  /** The friend whose blow has met a creature here. Null when it may be yours: you strike as well, or nobody is seen to. */
  private striker(at: Spot): number | null {
    const reach = (a: HeardActor) => (a.kind === "maker" && a.action === "strike" ? Math.hypot(a.x - at.x, a.y + 1 - at.y, a.z - at.z) : Infinity); let who: number | null = null, best = 6;
    if (!this.self || reach(this.self) < best) return null;
    for (const a of this.view!.actors) if (reach(a) < best) { best = reach(a); who = a.id; }
    return who;
  }
  private far(at: Spot): number { return Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z); }
  /** Feet are under you: left and right in turn, only a little apart. */
  private tread(stuff: Stuff, speed: number): void {
    if (this.clock - this.footAt < 0.09) return;
    this.footAt = this.clock; this.foot = -this.foot; this.touch(stuff, "step", { at: null, pan: this.foot * 0.13, speed, weight: 1 });
  }
  /** The block sounds a little higher with every stroke until it gives way. */
  private stroke(stuff: Stuff, at: Spot, amount: number, weight: number): void {
    this.digAt = this.strokeAt = this.clock; this.struck = cellOf(at); this.touch(stuff, "dig", { at, speed: weight * (0.93 + amount * 0.15), weight: 2 });
    const tool = ITEM[this.self?.held ?? ""]?.tool, swing = (SWINGS as readonly string[]).includes(tool?.kind ?? "") ? (tool!.kind as Swing) : "hand";
    // Mostly the other take, and now and then the same: neither one long repeat nor left and right like a clock.
    const last = this.takes.get("swing") ?? 0, take = this.random() < 0.7 ? (last + 1) % SWING_TAKES : last; this.takes.set("swing", take);
    this.play(swingKey(swing, take), { spare: swingKey(swing, 0), at, speed: 0.92 + (tool?.tier ?? 1) * 0.045 + this.random() * 0.06, weight: 2 });
  }
  cue(cue: UiCue): void {
    // Things that are made answer through the event, once the simulation agrees.
    if (cue === "make") return;
    if (this.waking && this.pressed) this.asked = { cue, at: performance.now() };
    if (!this.ready) return;
    // The press that wakes the sound comes before it is awake. Only the newest is kept, or all of them would sound at once.
    if (!this.live) this.effects.silence();
    this.play(cueSound(cue), { weight: 4, gap: 0.035, late: cue === "start" || cue === "look" });
    if (cue === "start") this.duck(-6, 1.2, 2);
  }
  /** A creature speaking for a reason the events do not carry. */
  cry(kind: CreatureKind, cry: Cry, at: Spot & { young?: boolean }): void {
    if (!this.live) return;
    // Nobody knows when a creature meant to call. If its voice has been put away meanwhile, the call comes a blink later and not never.
    const second = cry === "idle" && this.random() < 0.5;
    this.play(cryKey(kind, second ? "idle2" : cry), { at, speed: (0.94 + this.random() * 0.12) * (at.young ? SMALL : 1), weight: cry === "idle" ? 1 : 4, gap: 0.15, as: `${kind}.${cry}`, spare: second ? cryKey(kind, "idle") : undefined, late: cry === "idle" });
  }

  /** Once per frame. */
  update(v: SoundView): void {
    this.view = v; this.clock += v.dt; this.self = v.actors.find((a) => a.kind === "maker") ?? null;
    const c = this.context;
    if (!c) { this.prepare(v); return; }
    if (this.pieces) this.assemble();
    // A phone may take the sound away and forget to give it back.
    if (this.ready && !this.live && this.clock - this.tried > 1) void this.settle();
    if (!this.live) return;
    const now = c.currentTime, p = v.camera;
    this.ear.x = p.x; this.ear.y = p.y; this.ear.z = p.z; this.ear.yaw = p.yaw;
    this.around.feel(p, v.dt);
    // Where the listener breathes there is air. A world that calls it nothing can be asked for water.
    if (!v.underwater) { const f = this.familyAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)); if (f === "") this.airy = true; else if (f === "liquid") this.airy = false; }
    const follow = (at: Spot) => this.heard(at);
    this.effects.follow(follow); this.life.follow(follow);
    for (const w of this.waits) if (now >= w.until && w.speak()) this.waits.delete(w);
    this.air(v, now); this.move(v); this.watch(v); this.score(v, now); this.wild(v); if (this.clock > this.lookAt) this.foresee(v);
    this.bank!.tidy();
  }
  /** Numbers for soak tests and the debug line. */
  stats() {
    const on = this.whole, b = this.bank;
    return {
      state: this.context?.state ?? "none", allowed: this.allowed, bytes: b?.bytes ?? 0, made: b?.made ?? 0, dropped: b?.dropped ?? 0, again: b?.again ?? 0, lost: b?.lost ?? 0, opened: b?.opened ?? 0, packed: b?.packed ?? 0, silent: this.silent, waiting: b?.waiting ?? 0,
      busy: on ? this.effects.busy + this.life.busy + this.band.busy : 0, voices: on ? this.effects.size + this.life.size + this.band.size : 0, started: on ? this.effects.started + this.life.started + this.band.started : 0, refused: on ? this.effects.refused + this.band.refused : 0,
      mood: this.programme.mood, section: this.programme.section, room: this.around.room, bed: on ? this.bed.id : "", threat: on ? this.threat.id : "",
    };
  }
  destroy(): void {
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onHide);
    const c = this.context;
    // The host can still deliver a gesture on the reload screen.
    this.failed = true;
    this.pieces = null; this.waking = this.pressed = false; this.waits.clear();
    if (c) { for (const part of [this.bed, this.threat, this.rush, this.effects, this.life, this.band] as ({ destroy(): void } | undefined)[]) part?.destroy(); this.context = null; this.whole = false; if (c.state !== "closed" && "close" in c) void c.close().catch(() => {}); }
    this.bank?.destroy(); this.bank = null;
  }

  // --- inside -------------------------------------------------------------------------------------------------------
  /** Sound may be heard here and now. */
  private get ready(): boolean { return !!this.context && this.allowed && !hidden(); }
  /** And it runs, and the graph is whole. The clock of a context that sleeps stands still: whatever is started in the meantime sounds at once when it wakes. */
  private get live(): boolean { return this.ready && this.whole && (!!this.options.context || this.context!.state === "running"); }

  /**
   * Before the first touch. A browser gives no sound yet, but clips are only numbers: everything a hand, a foot or a storm needs at once is
   * made while the title stands and the land grows, packed, in the same store with the same limit. Where no worker may run, only what the first press
   * needs is made, because the page itself would have to do it.
   */
  private prepare(v: SoundView): void {
    if (this.failed) return;
    // Slow frames count as a tenth of a second at most, so a slow phone would wait longest of all. The clock on the wall does not.
    this.born ??= performance.now();
    if (this.allowed) this.wake();
    if (!this.allowed || this.stocked || (this.clock < HUSHED && performance.now() - this.born < HUSHED * 1000)) return;
    if (this.warm().threaded) { this.stock(); this.fetch([`bed.${regionOf(v.region)}`], 3); } else { this.stocked = true; this.fetch(SOON, 2); }
  }
  /**
   * The first AudioContext of a page waits until the browser has started its sound, and the page stands still with it: 270 to 380 ms in Chrome on a fast
   * computer. A muted element that plays eight milliseconds of nothing starts the same thing beside the page, and needs no press. Only browsers built on
   * Chromium know `userAgentData`, and only there this was measured: everywhere else the press opens the context as it always did.
   */
  private wake(): void {
    if (this.woken) return;
    this.woken = true; bent();
    if (this.options.context || typeof Audio === "undefined" || typeof navigator === "undefined" || !("userAgentData" in navigator)) return;
    // Whether it played, was refused or gave no answer: a press that came in the meantime opens the context now.
    const done = () => { if (!this.waking) return; this.waking = false; if (this.pressed && !this.context) this.unlock(); };
    this.waking = true; setTimeout(done, WAKE * 1000);
    try { const e = new Audio(NOTHING); e.muted = true; void e.play().then(done, done); } catch { done(); }
  }
  /** Interface sounds come first, so the first press can already be heard. */
  private warm(): Bank {
    if (!this.bank) { this.bank = new Bank(MEMORY, this.options.threads ?? true); this.fetch(FIRST, 1); }
    return this.bank;
  }
  /** Asks for everything that must never come late: what comes first in play comes first here. Asked again, it only adds what is missing. */
  private stock(): void {
    this.stocked = true;
    const common: Stuff[] = ["turf", "earth", "rock", "wood", "leaf", "sand", "plant"], rare: Stuff[] = [...FAMILIES.filter((f) => !common.includes(f)), "frost"];
    const single = TOUCHES.filter((t) => t !== "row"), first = (g: readonly Stuff[]) => g.flatMap((s) => single.map((t) => materialKey(s, t, 0))), others = (g: readonly Stuff[]) => g.flatMap((s) => single.flatMap((t) => Array.from({ length: TAKES[t] - 1 }, (_, i) => materialKey(s, t, i + 1))));
    // Feet on turf and a hand at work: that is the first second of nearly every world.
    this.fetch([...SOON, ...SWINGS.map((s) => swingKey(s, 0)), ...first(common)], 2);
    this.fetch(["ui.cant.0", "ui.cant.1", ...first(rare), ...STORMY, ...SWINGS.flatMap((s) => Array.from({ length: SWING_TAKES - 1 }, (_, i) => swingKey(s, i + 1))), ...others(common), ...others(rare), ...STUFF.flatMap((s) => Array.from({ length: TAKES.row }, (_, i) => materialKey(s, "row", i))), ...MOMENT_IDS.filter((id) => !RARE.test(id))], 3);
  }
  private arm(ids: readonly string[]): void { this.fight = ids; this.keep(); this.fetch(ids, 1); }
  private keep(): void { this.bank?.keep([...this.tuned, ...this.fight]); }
  private fetch(ids: readonly string[], rank: Rank): void { for (const id of ids) this.bank?.make(id, rank); }
  /** Has made what is likely to be asked for soon: the voices of who is around, the end of the day, the hall of the deep lamp. */
  private foresee(v: SoundView): void {
    this.lookAt = this.clock + LOOK; const p = v.camera, kinds = new Set<CreatureKind>();
    for (const a of v.actors) if (a.kind !== "maker" && Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) < NEAR) kinds.add(a.kind);
    for (const k of kinds) this.fetch(saysOf(k), 2);
    if (v.dayPhase > 0.32 && v.dayPhase < 0.5) this.fetch(["dusk"], 3); else if (v.dayPhase > 0.85) this.fetch(["dawn"], 3);
    if (p.y < WELL.lidLow && Math.hypot(p.x, p.z) < WELL.radius) this.fetch(STORMY_BELOW, 2);
  }

  /** Puts the next piece of the graph in its place, or all of them. */
  private assemble(all = false): void {
    try { do if (this.pieces!.next().done) { this.pieces = null; this.whole = true; this.applyLevels(); } while (all && this.pieces); }
    catch { this.failed = true; this.pieces = null; const c = this.context; this.context = null; if (c && !this.options.context) void c.close().catch(() => {}); }
  }
  /**
   * The graph. After its first piece a press can be heard, and the others follow one per frame, because on a slow phone each takes a few milliseconds
   * and all of them together a frame or two. The world is heard once all of it stands.
   */
  private *build(): Generator<void> {
    const c = (this.options.context ?? new AudioContext({ latencyHint: "interactive" })) as AudioContext, bank = this.warm();
    // Before the hall and the wind, which are long and come in slowly anyway: a first step without echo is better than an echo without a step.
    this.stock();
    const gain = (to: AudioNode, value = 1) => { const g = c.createGain(); g.gain.value = value; g.connect(to); return g; };
    const lowpass = (to: AudioNode, f: number) => { const n = c.createBiquadFilter(); n.type = "lowpass"; n.frequency.value = f; n.Q.value = -3; n.connect(to); return n; };
    // The end of the line. A gentle compressor holds thirty blocks breaking at once; the curve behind it bends what is
    // left, so no sample can pass -1.9 dB. Everyday play stays below both and passes untouched.
    const curve = c.createWaveShaper(), ceiling = gain(curve, 1 / CURVE); curve.curve = bent(); curve.connect(c.destination);
    const glue = c.createDynamicsCompressor(), threshold = -7, ratio = 6;
    glue.threshold.value = threshold; glue.knee.value = 0; glue.ratio.value = ratio; glue.attack.value = 0.002; glue.release.value = 0.15;
    // Browsers lift the output of this node by 0.6 of what it takes from a full-scale tone. That is given back here.
    glue.connect(gain(ceiling, decibels(0.6 * (threshold - threshold / ratio))));
    this.master = gain(glue, 0);
    this.muffle = lowpass(this.master, 19000); this.depth = lowpass(this.master, 19000);
    const ahead = { music: gain(this.depth), ambience: gain(this.master) };
    this.buses = { music: gain(ahead.music), effects: gain(this.muffle), ambience: gain(ahead.ambience) };
    // One hall for everything that needs a room. It fits music and effects into the same place and costs one convolution. It comes in halves, see space.ts.
    const hall = c.createGain(), later = c.createDelay(HALF + 0.1); later.delayTime.value = HALF; hall.connect(later);
    void (async () => {
      for (let i = 0; i < HALVES; i++) {
        const half = await bank.hold(`hall.${c.sampleRate}.${i}`, 2); if (!half || this.context !== c) return;
        const room = c.createConvolver(); room.normalize = false; room.buffer = half; (i ? later : hall).connect(room); room.connect(this.depth);
      }
    })();
    // Each group reaches the hall through its own slider and duck, so a muted group leaves no ghost behind.
    const steps = { music: gain(hall), ambience: gain(hall) };
    this.sends = { music: gain(steps.music), effects: gain(hall), ambience: gain(steps.ambience) };
    this.ducks = { music: [ahead.music, steps.music], ambience: [ahead.ambience, steps.ambience] };
    this.effects = new VoicePool(c, VOICES.effects, this.buses.effects, this.sends.effects); this.context = c; this.applyLevels();
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", this.onHide);
    // A call or an alarm on a phone stops the context without hiding the page. A context from outside is the business of whoever made it.
    let ran = false; if (!this.options.context) c.onstatechange = () => { const runs = c.state === "running"; if (ran && !runs && this.context === c && this.ready) this.rest(); ran = runs; };
    yield;
    this.life = new VoicePool(c, VOICES.life, this.buses.ambience, this.sends.ambience); this.band = new VoicePool(c, VOICES.band, this.buses.music, this.sends.music); yield;
    this.bedGain = gain(this.buses.ambience); this.bedTone = lowpass(this.bedGain, 19000); this.threatGain = gain(this.buses.ambience, 0); this.rushGain = gain(this.buses.ambience, 0);
    const deck = (to: AudioNode, fade: number) => new LoopDeck(c, to, (id) => bank.hold(id, 2), (id) => bank.free(id), fade, this.random);
    bank.sounding = () => { const s = new Set<AudioBuffer>(); for (const p of [this.effects, this.life, this.band]) p.sounding(s); return s; };
    this.bed = deck(this.bedTone, 5); this.threat = deck(this.threatGain, 4); this.rush = deck(this.rushGain, 1);
  }
  private applyLevels(): void {
    const c = this.context;
    if (!c) return;
    const t = c.currentTime, on = this.allowed && !hidden();
    // Squared, because loudness is heard that way: half on the slider sounds like half.
    const at = (k: keyof Levels) => (this.levels[k] / NORMAL[k]) ** 2;
    this.master.gain.setTargetAtTime(on ? at("master") : 0, t, 0.05);
    for (const k of ["music", "effects", "ambience"] as const) { const g = at(k) * decibels(TRIM[k]); this.buses[k].gain.setTargetAtTime(g, t, 0.06); this.sends[k].gain.setTargetAtTime(g, t, 0.06); }
  }
  /** Matches the context to what is allowed now. A refusal to start is normal before the first gesture. */
  private async settle(): Promise<void> {
    const c = this.context;
    if (!c || c.state === "closed" || this.options.context) return;
    this.applyLevels(); this.tried = this.clock;
    try { if (this.ready) await c.resume(); else { this.rest(); await c.suspend(); } } catch { /* try again on the next input */ }
  }
  /** Lets go of what sounds in the world. Minutes later its second half would be news of nothing. The music may go on where it was. */
  private rest(): void { this.naps++; this.waits.clear(); this.effects.fade(0.05); if (this.whole) this.life.fade(0.05); }
  /** Makes room for something important: music and air step back at once and return slowly. */
  private duck(db: number, hold: number, back: number): void {
    const now = this.context!.currentTime, deep = decibels(db);
    if (now < this.duckEnd && deep > this.duckDeep) return;
    this.duckDeep = deep; this.duckEnd = now + hold;
    for (const [k, g] of [["music", deep], ["ambience", Math.sqrt(deep)]] as const) for (const node of this.ducks[k]) { const p = node.gain; p.cancelScheduledValues(now); p.setTargetAtTime(g, now, 0.07); p.setTargetAtTime(1, now + hold, back / 3); }
  }

  /** Wind, room, water, the Hush and the storm. */
  private air(v: SoundView, now: number): void {
    const room = this.around.room, below = this.below(v), region = regionOf(v.region), storm = this.storm(v);
    const bed: BedId = v.underwater ? "water" : below ? "hollow" : region;
    this.bed.want(`bed.${bed}`); this.threat.want(storm > 0 ? "bed.storm" : v.hush > 0.05 ? "bed.hush" : "");
    // Under a roof the weather is outside. Under the Hush the land goes quiet, which is the warning.
    const outside = bed === region && region !== "hollow";
    glide(this.bedGain.gain, (outside ? 1 - 0.6 * room : 1) * (1 - 0.6 * Math.min(1, v.hush)) * (outside ? 1 + Math.max(0, Math.min(0.35, (v.camera.y - 60) / 120)) : 1), now, 0.7);
    glide(this.bedTone.frequency, outside ? 900 + 18100 * (1 - Math.min(1, room * 1.2)) ** 2 : 19000, now, 0.4);
    glide(this.threatGain.gain, storm > 0 ? (0.35 + 0.65 * storm) * decibels(STORM_AIR) : Math.min(1, v.hush) ** 0.7, now, 0.8);
    glide(this.muffle.frequency, v.underwater ? 640 : 19000, now, 0.1); glide(this.depth.frequency, v.underwater ? 1300 : 19000, now, 0.25);
    const me = this.self, speed = me ? Math.hypot(me.vx ?? 0, me.vy ?? 0, me.vz ?? 0) : 0, flying = me?.action === "glide" || (me?.action === "fall" && speed > 9);
    this.rush.want(flying ? "bed.rush" : speed > 4 && this.rush.id ? "bed.rush" : ""); glide(this.rushGain.gain, flying ? Math.min(1, speed / 14) : 0, now, 0.25);
    this.bed.tick(); this.threat.tick(); this.rush.tick();
  }
  /** Under the ground. With some room at the border: one step below a ledge, or one hop, does not change all the air and the music. */
  private below(v: SoundView): boolean {
    const slack = this.deep ? 1 : 0; this.deep = this.around.room > 0.7 - 0.2 * slack && v.camera.y < 46 + 2 * slack; return this.deep || regionOf(v.region) === "hollow";
  }
  /** How close the Dimming is, 0 to 1. */
  private storm(v: SoundView): number {
    let d = 1e9, n = 0, last: HeardActor | null = null; for (const a of v.actors) if (a.kind === "dimming") { d = Math.min(d, Math.hypot(a.x - v.camera.x, a.y - v.camera.y, a.z - v.camera.z)); n++; last = a; }
    if (d > 52) return 0;
    if (this.clock - this.stormSeen > 20) {
      // Its first breath warns of a gust. That comes before every splendour, should neither be there yet.
      this.duck(-9, 2.6, 2); this.fetch(["storm.first", "gust.draw"], 0); this.play("storm", { weight: 8, late: true, swell: true, stand: "storm.first" }); this.flames.clear(); this.tired = 0; this.storms = n; this.breaths.clear();
      // The kit is there long since, unless the world opens in the middle of a storm.
      this.fetch(STORMY, 1); this.arm(v.camera.y < WELL.lidLow ? STORMY_BELOW : []);
    }
    if (n > this.storms && this.storms) { this.duck(-6, 1.8, 2); this.play("storm.split", { at: last!, db: 3, weight: 8, gap: 30, late: true }); }
    this.storms = n;
    this.stormSeen = this.clock;
    return Math.max(0.05, 1 - d / 52);
  }
  /** Landings and plunges show in how a body moves, not in any event but your own splash. The picture finds them the same way. */
  private move(v: SoundView): void {
    this.frames++;
    for (const a of v.actors) {
      const own = a === this.self, maker = a.kind === "maker", vy = a.vy; if (vy === undefined || (!own && this.far(a) > EARSHOT)) continue;
      const old = this.bodies.get(a.id), wet = maker ? a.action === "swim" : this.wet(a) === true, now: Body = { x: a.x, y: a.y, z: a.z, vy, wet, seen: this.frames, before: vy, turned: this.clock, due: null };
      this.bodies.set(a.id, now);
      if (!old || this.frames - old.seen > 1) continue;
      // Pictures of a friend say how fast they fell between two of them. The last of those holds the ground already, so the one before it counts too.
      const same = Math.abs(vy - old.vy) < 1e-3; now.before = same ? old.before : old.vy; now.turned = same ? old.turned : this.clock;
      const down = -old.vy;
      if (!maker) {
        if (!wet && !old.wet && down > SOFT && vy > -1.5) this.landed(a, down, this.footing(a, 0.1 + down / 60));
        // Makers tell of their own plunge, friends too.
        else if (wet && !old.wet && (down > 1.5 || Math.hypot(a.vx ?? 0, a.vz ?? 0) > 2.5)) this.splash({ x: a.x, y: a.y, z: a.z }, Math.min(1, 0.15 + down / 16) * (LARGE.has(a.kind) ? 1 : 0.7), "a creature");
        continue;
      }
      if (wet || old.wet) continue;
      // Whoever is somewhere else all of a sudden fell too hard and wakes at home. The blow belongs to the place where it happened.
      if (down > SOFT && Math.hypot(a.x - old.x, a.y - old.y, a.z - old.z) > 4 + 60 * v.dt) { const there = { ...a, x: old.x, y: old.y, z: old.z }; this.landed(there, down, this.footing(there, 0.1 + down * (v.dt + 1 / 60))); continue; }
      now.due = old.due;
      const falls = Math.max(this.impact(old, a, v.dt), !own && a.action !== "glide" && this.clock - old.turned < 0.12 + 2 * v.dt ? -old.before : 0);
      // On a slow phone they may have run on over the next edge already, and fall again.
      if (vy > -Math.max(1.5, own ? MOVE.gravity * (v.dt + 0.02) : 0) && vy > old.vy / 2 && down > 1.5 && falls > SOFT) now.due = { speed: falls, until: this.clock + (own ? v.dt + 0.02 : 0.13) };
      if (!now.due) continue;
      const under = this.standing(a, own, v);
      if (under) { this.landed(a, now.due.speed, under); now.due = null; } else if (this.clock > now.due.until || vy < -SOFT) now.due = null;
    }
    if (this.frames % 600 === 0) for (const [id, b] of this.bodies) if (this.frames - b.seen > 1) this.bodies.delete(id);
    if (!v.drops || !this.airy) return;
    // Something small that falls into water.
    for (const d of v.drops) { const was = this.afloat.get(d.id), wet = this.wet(d) === true; if (wet && was === false) this.splash({ x: d.x, y: d.y, z: d.z }, 0.1); if (was !== wet) this.afloat.set(d.id, wet); }
    if (this.afloat.size > 200) this.afloat.clear();
  }
  /** How fast you were when you came down: what was gained between two pictures counts too, by falling or by beginning to sink on wings, so it is the same on a slow phone. */
  private impact(old: Body, a: HeardActor, dt: number): number {
    const was = this.deeds.get(a.id)?.action, wings = was === "idle" && old.vy < old.before - 0.1, gain = wings ? SINK : was === "fall" || was === "jump" ? MOVE.gravity : 0;
    const drop = Math.min(old.y - a.y, -old.vy * dt + gain * dt * dt); if (a !== this.self || !gain || drop <= 0 || old.vy > -0.1) return -old.vy;
    return Math.min(wings ? Math.max(-old.vy, MOVE.fly * 0.8) : MOVE.fallMax, Math.sqrt(old.vy ** 2 + 2 * gain * drop));
  }
  /**
   * What a maker stands on whose fall has just ended, or "" for one who hangs in the air: on wings, on a line, on a ladder, or because flying began. Feet that
   * run are on the ground. Feet that spring up again were. Whoever does neither stands exactly on top of something, at a height at which blocks end, and that is
   * how a landing differs from flying a hand above the grass. A picture may lie up to one step of the simulation behind, so this is asked for two of them.
   */
  private standing(a: HeardActor, own: boolean, v: SoundView): string {
    const vy = a.vy ?? 0, cell = (y: number) => this.familyAt(Math.floor(a.x), Math.floor(y), Math.floor(a.z)), rope = cell(a.y + 0.1) === "cloth" || cell(a.y + 1) === "cloth";
    if (own && v.grapple) return "";
    if (!rope && (a.action === "run" || a.action === "walk")) {
      // Cloth may be the upper end of a rope ladder that has just caught them. Only feet exactly on top of it, below, stand on it.
      const under = this.footing(a, 0.6); if (under !== "cloth" && (under || !own)) return under;
    }
    // Where feet were a moment ago that have run or sprung on since, `up` blocks higher or lower.
    const then = (ago: number, up: number) => ({ ...a, x: a.x - (a.vx ?? 0) * ago, y: a.y + up, z: a.z - (a.vz ?? 0) * ago });
    if (!rope && a.action === "jump") {
      // The spring of a jump grows weaker by gravity, so its speed says how long ago the feet left the ground, and how high they are.
      const ago = (JUMP_SPEED - vy) / MOVE.gravity; if (!own) return this.footing(a, MOVE.jumpHeight);
      return ago > -0.005 && ago < v.dt + 0.035 ? this.footing(a, 0.05 + JUMP_SPEED * ago) || this.footing(then(ago, 0), 0.05 + JUMP_SPEED * ago) : "";
    }
    if (!rope && own && (a.action === "walk" || a.action === "fall")) {
      // So does the speed of whoever has run over an edge since: their feet were on it that long ago, a little higher.
      const ago = -vy / MOVE.gravity; if (vy < -0.01) return ago < v.dt + 0.02 ? this.footing(then(ago, (MOVE.gravity * ago * ago) / 2), 0.1 - vy / 60) : "";
      // Whoever stood for a picture and hangs in the air in the next has sprung up against a ceiling.
      if (a.action === "fall" && this.deeds.get(a.id)?.action === "idle") return this.footing(a, 0.6);
    }
    const over = a.y + 0.012 - Math.floor(a.y + 0.012), at = Math.floor(a.y - 0.02), flat = over < 0.024;
    // Your own feet are still when they stand. How fast a friend sinks is measured between two pictures, and says less.
    if (vy < 0.01 && (!own || vy > -0.01) && TOPS.some((t) => Math.abs(over - 0.012 - t) < 0.012)) for (const w of flat ? [BODY.half, BODY.half + 0.08] : [BODY.half - 0.005]) for (const [x, z] of FEET) {
      const u = Math.floor(a.x + x * w), n = Math.floor(a.z + z * w), f = this.familyAt(u, at, n);
      // A rope ladder is cloth too, but it goes on beside whoever hangs on it.
      if (firm(f) && !(f === "cloth" && this.familyAt(u, at + 1, n) === "cloth") && (!x || !this.wall(u, a.y, n))) return f;
      if (f === "" && Math.abs(over - 0.512) < 0.012 && this.options.tall?.(u, at - 1, n)) return this.familyAt(u, at - 1, n);
    }
    return this.back(a, 0.6);
  }
  /** Feet on the ground, on `under`, after a fall of `speed` metres a second. A fall that ends in the air ends in silence. */
  private landed(a: HeardActor, speed: number, under: string): void {
    const own = a.id === this.self?.id, power = Math.min(1, 0.2 + ((speed - SOFT) / (HARD - SOFT)) * 0.8);
    // Small hops of small things pass unheard.
    if (!under || (!own && a.kind !== "maker" && power < 0.35)) return;
    // In shallow water the splash is all there is to hear of it.
    if (own && this.clock - this.wetAt < 0.2) return;
    const friend = !own && a.kind === "maker", at = own ? null : { x: a.x, y: a.y, z: a.z }, soft = -12 * (1 - power), ground = this.ground(under, a.x, a.y - 0.1, a.z);
    const db = own ? 0 : friend ? this.crowd.hears(a.id, this.heard(a).gain, this.clock, LEVEL.place + soft, true) : -UNDER, as = own ? "land" : friend ? `${a.id} lands` : "a creature lands";
    if (db === null) return;
    // A foot that comes down with you is part of it.
    if (own) this.footAt = this.clock;
    this.touch(ground, "place", { at, db: db + soft, weight: own ? 3 : friend ? 0 : 1, gap: 0.12, as });
    if (speed > THUD && (a.kind === "maker" || LARGE.has(a.kind))) this.play("thump", { at: at ?? undefined, db: db + Math.min(3, (speed / 26 - 1) * 6, (speed - 14.3) * 1.2 - 2.7), weight: own ? 4 : friend ? 0 : 1, gap: 0.4, as: `${as} hard` });
  }
  /**
   * What carries the feet of a body, up to `reach` blocks below them: a material, or "" where there is nothing. It stands on any part of its feet, so all of them
   * are felt. A picture lies up to one step of the simulation behind, so the ground may still be a little below or beside. A wall along the way is no
   * ground: it goes on as high as the head. A fence on the edge does not. Water has a sound of its own, its splash.
   */
  private footing(a: HeardActor, reach: number): string {
    const half = a.kind === "maker" ? BODY.half : CREATURES[a.kind].half * 0.8, wide = half + 0.08 + Math.hypot(a.vx ?? 0, a.vz ?? 0) / 60;
    for (let deep = Math.min(0.1, reach); ; deep = Math.min(reach, deep + 0.4)) {
      for (const w of [half, wide]) for (const [x, z] of FEET) { const u = Math.floor(a.x + x * w), v = Math.floor(a.z + z * w), f = this.familyAt(u, Math.floor(a.y - deep), v); if (firm(f) && (!x || !this.wall(u, a.y, v))) return f; }
      if (deep >= reach) break;
    }
    return a.kind === "maker" ? this.back(a, 0.5 + reach) : "";
  }
  private wall(x: number, y: number, z: number): boolean { return [0.6, 1.6].every((up) => firm(this.familyAt(x, Math.floor(y + up), z))); }
  /** Onto the back of an animal: soft, whatever it is made of. */
  private back(a: HeardActor, reach: number): string {
    for (const o of this.view!.actors) {
      if (o.kind === "maker") continue;
      const { half: wing, height } = CREATURES[o.kind], over = a.y - o.y - height; if (Math.abs(a.x - o.x) < wing + 0.5 && Math.abs(a.z - o.z) < wing + 0.5 && over > -height - 0.5 && over < reach) return "cloth";
    }
    return "";
  }
  /**
   * Something falls into water. The same event tells of a Glow Arrow that bursts and of warm air that catches a friend: one is light, and the
   * other has a sign of its own.
   */
  private splash(spot: Spot & { by?: number }, strength: number, whose = ""): void {
    if (this.clock - this.airAt <= 0.1) return;
    const at = { x: spot.x, y: spot.y, z: spot.z };
    const wet = this.wet(at, true);
    if (strength < PLUNGE) { if (wet) this.play("splash", { at, db: -14, speed: 1.4, weight: 1, gap: 0.12, as: "drop" }); else this.play("lamp.on", { at, db: -3, speed: semitones(12), weight: 3, gap: 0.1, as: `glow ${spotKey(at)}` }); return; }
    // Whoever plunges at this speed makes a splash of this strength (src/sim/movement). A friend who falls much faster is in the air, caught by warmth, and that is always told as a weak splash.
    if (wet === false || (wet === null && strength < WARM && this.view!.actors.some((a) => a.kind === "maker" && a !== this.self && -(a.vy ?? 0) > strength * 28 && Math.hypot(a.x - at.x, a.y - at.y, a.z - at.z) < 8))) return;
    // Everybody has a key of their own, so a friend who jumps in with you does not take your splash.
    const friend = whose ? null : this.plunger({ ...at, by: spot.by }), own = !whose && friend === null, db = -11 + strength * 12, share = friend === null ? 0 : this.crowd.hears(friend, this.heard(at).gain, this.clock, LEVEL.break, true);
    if (share !== null) this.play("splash", { at, db: db + share, speed: (1.25 - strength * 0.35) * (0.95 + this.random() * 0.1), weight: own ? 3 : friend === null ? 2 : 0, gap: 0.12, as: own ? "splash" : `splash of ${whose || friend}` });
  }
  /** The friend who falls into water here, or null when it is you. Your own is told at once and where you are; the picture of a friend is a little behind their splash. */
  private plunger(at: Spot & { by?: number }): number | null {
    const me = this.self; if (!me) return null;
    if (at.by !== undefined) return at.by === me.id ? null : at.by;
    const off = (a: HeardActor) => Math.hypot(a.x - at.x, a.z - at.z), others = this.view!.actors.filter((a) => a !== me && a.kind === "maker");
    // Within what one frame of a fall may take you.
    const mine = me.action !== "swim" && off(me) < 1 + Math.hypot(me.vx ?? 0, me.vz ?? 0) * 0.1 && Math.abs(me.y + 0.9 - at.y) < 1.5 + Math.abs(me.vy ?? 0) * 0.1; if (!others.length || (mine && others.every((a) => off(a) >= off(me)))) return null;
    let who = -1, best = 8; for (const a of others) if (off(a) < best) { best = off(a); who = a.id; }
    return who;
  }
  /** Whether there is water at a place, or with `over` also right below it. Null where nobody can say, because the world calls air and water by one name. */
  private wet(p: Spot, over = false): boolean | null {
    const x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y + 0.15), f = this.familyAt(x, y, z);
    if (f === "liquid") return this.airy || null;
    return f === "" ? over && this.familyAt(x, y - 1, z) === "liquid" : null;
  }
  /** Things that have no event of their own show in what an actor does. */
  private watch(v: SoundView): void {
    for (const a of v.actors) {
      if (!a.action) continue;
      // Somebody new: its voice is made before it has a reason to speak.
      if (a.kind !== "maker" && !this.deeds.has(a.id)) this.fetch(saysOf(a.kind), 2);
      const time = a.actionTime ?? 0, was = this.deeds.get(a.id);
      if (!was) { this.deeds.set(a.id, { action: a.action, time, began: this.clock - time }); continue; }
      const again = a.action !== was.action || time < was.time - 0.02, before = was.action, lasted = this.clock - was.began;
      was.time = time;
      if (!again) { if (a === this.self) this.moving(a); continue; }
      was.action = a.action; was.began = this.clock;
      if (a === this.self) this.did(a, before, lasted); else if (a.kind === "dimming") this.storming(a, before, lasted); else if (a.kind === "maker") { if (a.action === "strike") this.play("swing.hand", { at: { x: a.x, y: a.y + 1, z: a.z }, db: -UNDER, weight: 0, gap: 0.2, as: `strike of ${a.id}` }); }
      else if (a.action === "special") {
        this.cry(a.kind, "special", a);
        if (!this.signed && CREATURES[a.kind].trust > 0 && Math.hypot(a.x - this.ear.x, a.z - this.ear.z) < 6) this.play("friend", { weight: 4, gap: 3, late: true });
      }
    }
    if (this.deeds.size > 160) this.deeds.clear();
  }
  /** What a storm is about to do. The breath lasts as long as this storm breathes: it learns that from the last one, because a tired storm is slower. */
  private storming(a: HeardActor, before: string, lasted: number): void {
    if (before === "strike") { this.breaths.set(a.id, lasted); this.play("gust.blow", { at: a, db: 4, weight: 7, gap: 0.4, late: true }); }
    if (a.action === "strike") this.breath(a, this.breaths.get(a.id) ?? 1.4);
    else if (a.action === "special") this.cry("dimming", "special", a);
    else if (a.action === "hurt") this.play("storm.reel", { at: a, db: 4, weight: 6, gap: 1, late: true });
  }
  /** Everything holds its breath with the storm, so the warning is not lost. */
  private breath(at: Spot, secs: number): void { if (this.play("gust.draw", { at, db: 5, speed: Math.max(0.6, Math.min(1.6, 1.35 / secs)), weight: 7, gap: 0.6, late: true, swell: true })) this.duck(-5, 1, 1.2); }
  /** `tired` counts the flames this storm has eaten. */
  private tire(at: Spot, tired: number): void { this.tired = tired; this.play("storm.tire", { at, db: 4, speed: 0.94 ** Math.min(6, tired - 1), after: 0.5, weight: 6, gap: 0.7, late: true }); }
  private holds(at: Spot, secs = 3): void { this.play("flame.hold", { at, db: 3, speed: 3 / secs, after: 0.1, weight: 6, gap: 0.3, as: `hold ${spotKey(at)}`, late: true }); }
  private golden(at: Spot, count: number): void { this.play("gold", { at, db: 3, speed: semitones(RUN[Math.min(RUN.length, Math.max(1, count)) - 1]), weight: 7, gap: 0.3, as: `gold ${spotKey(at)}`, late: true }); }
  /** A flame of a Waylamp changed while a storm is about. Four burning, or four of gold, end it. */
  private flame(at: Spot, what: "lit" | "out" | "gold"): void {
    const key = spotKey(at);
    if (what === "out") {
      // The one that hangs over the flame has taken it. A gust that blows out a small lamp costs the storm nothing.
      const who = this.view?.actors.find((a) => a.kind === "dimming" && a.action === "special" && Math.hypot(a.x - at.x, a.z - at.z) < 4);
      this.flames.delete(key); if (who && !this.signed) this.tire(who, this.tired + 1);
      return;
    }
    this.flames.set(key, what === "gold"); const gold = [...this.flames.values()].filter(Boolean).length;
    if (this.nearly) this.arm(gold ? [...WON_BELOW, "gold"] : WON);
    // Each flame is a note higher than the one before it, so you hear how many burn.
    if (what === "gold") this.golden(at, gold);
    else { this.play("lamp.on", { at, db: 2, speed: semitones(RUN[Math.min(RUN.length, this.flames.size) - 1]), weight: 6, late: true }); this.holds(at); }
  }
  /** One flame is missing. */
  private get nearly(): boolean { const gold = [...this.flames.values()].filter(Boolean).length; return gold ? gold > 2 : this.flames.size > 2; }
  private did(a: HeardActor, before: string, lasted: number): void {
    const held = ITEM[a.held ?? ""]?.tool?.kind;
    switch (a.action) {
      case "strike": this.play(held === "sword" ? "swing.sword" : "swing.hand", { speed: 0.95 + this.random() * 0.1, pan: 0.1, weight: 3, gap: 0.2 }); break;
      case "special": this.play("swing.line", { weight: 3, gap: 0.3 }); break;
      case "eat": this.play("eat", { weight: 3, gap: 0.5 }); break;
      case "glide": this.play("flap", { weight: 3, gap: 0.4 }); break;
      case "rest": this.play("m.cloth.place.0", { weight: 3, gap: 0.5 }); break;
      default:
        if (before === "glide") this.play("flap", { db: -4, speed: 1.15, weight: 2, gap: 0.4 });
        // Where nobody says how fast a body falls, the time it took has to do.
        if (a.vy === undefined && before === "fall" && lasted > 0.55 && a.action !== "swim") this.landed(a, lasted * 26, this.footing(a, 0.1 + lasted * 0.43));
    }
  }
  private moving(a: HeardActor): void {
    if (a.action !== "swim" || Math.hypot(a.vx ?? 0, a.vy ?? 0, a.vz ?? 0) < 1.2 || this.clock < this.swimAt) return;
    this.swimAt = this.clock + 0.95 + this.random() * 0.25; this.play("swim", { speed: 0.9 + this.random() * 0.2, pan: this.random() * 0.5 - 0.25, db: this.view!.underwater ? -3 : 0, weight: 2 });
  }

  private score(v: SoundView, now: number): void {
    const want = (v.mode as Mood | undefined) ?? pickMood({ dayPhase: v.dayPhase, region: v.region, hush: v.hush, title: !v.actors.length, storm: this.clock - this.stormSeen < 2, below: this.below(v) }, this.clock - this.lampAt, this.lampDeep);
    const { notes, fade } = this.programme.next(now, now + 0.35, want, v.region, { place: v.camera, climb: want === "storm" && this.nearly });
    if (fade) this.band.fade(fade);
    const piece = this.programme.piece;
    // The piece is written a few seconds before it starts, so its notes can be made in time.
    if (piece && piece !== this.piece) { this.piece = piece; this.tuned = [...new Set(piece.notes.map((n) => noteFor(n.inst, n.note).id))]; if (this.clock - this.stormSeen > 5) this.fight = []; this.keep(); this.fetch(piece.notes.filter((n) => n.at < now + 4).map((n) => noteFor(n.inst, n.note).id), 1); this.fetch(this.tuned, 2); }
    for (const n of notes) {
      const buffer = this.bank!.get(noteFor(n.inst, n.note).id);
      // The Hush swallows the threads first and leaves the low voices standing.
      const dim = want === "storm" ? decibels(STORM_LIFT) : 1 - Math.min(1, v.hush) * (n.inst === "pad" ? 0.2 : 0.5);
      if (buffer) playNote(this.band, buffer, n, dim);
    }
  }
  /** Creatures near you and the small sounds of the land, at uneven times. */
  private wild(v: SoundView): void {
    const p = v.camera;
    // Something of the night is heard before it is there: the nearest one speaks by itself, and the closer it is the oftener.
    if (this.clock > this.nextNear) {
      let foe: HeardActor | null = null, d = COMES;
      for (const a of v.actors) if (a.kind !== "maker" && CREATURES[a.kind].hostile && a.kind !== "dimming" && a.action !== "die") { const off = Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z); if (off < d) { d = off; foe = a; } }
      if (foe) { this.cry(foe.kind as CreatureKind, "idle", foe); this.nextNear = this.clock + 1.6 + d * 0.14 + this.random() * 1.2; this.nextCry = Math.max(this.nextCry, this.clock + 2); }
    }
    if (this.clock > this.nextCry) {
      this.nextCry = this.clock + 4.5 + this.random() * 8;
      const near = v.actors.filter((a) => a.kind !== "maker" && Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z) < 26), who = near[Math.floor(this.random() * near.length)];
      if (who && who.kind !== "maker") this.cry(who.kind, "idle", who);
    }
    if (this.clock < this.nextLife) return;
    const place = this.below(v) ? "hollow" : regionOf(v.region), night = v.dayPhase > 0.52 && v.dayPhase < 0.97, names = lifeAt(place, night);
    this.nextLife = this.clock + lifeEvery(place) * (0.4 + this.random() * 1.3);
    if (v.underwater || v.hush > 0.45 || this.clock - this.stormSeen < 5 || (this.around.room > 0.5 && place !== "hollow")) return;
    const turn = this.random() * 6.283, d = 8 + this.random() * 15, name = names[Math.floor(this.random() * names.length)];
    this.play(lifeKey(name, Math.floor(this.random() * LIFE_TAKES)), { at: { x: p.x + Math.cos(turn) * d, y: p.y + this.random() * 5, z: p.z + Math.sin(turn) * d }, db: LIFE_LIFT, speed: 0.92 + this.random() * 0.16, weight: 1, late: true }, this.life);
  }

  /** What a changed block says: broken, set down, opened, lit, put out, or nothing at all. */
  private changed(x: number, y: number, z: number, before: number, state: number, by: number, row: boolean): void {
    const id = stateId(state), was = stateId(before), at = middle({ x, y, z }), now = BLOCKS[id], old = BLOCKS[was];
    // The ring is whole: the camp floor begins to glow. It counts wherever you stand, and its sound comes from there.
    if (id === BLOCK.glow_crystal && old?.family === "earth" && by === 0) {
      const dx = at.x - this.ear.x, dy = at.y - this.ear.y, dz = at.z - this.ear.z, near = Math.min(1, 9 / (Math.hypot(dx, dy, dz) || 1));
      if (this.play("ring.whole", { at: { x: this.ear.x + dx * near, y: this.ear.y + dy * near, z: this.ear.z + dz * near }, db: 9, after: Math.max(0, this.lampAt + 6.5 - this.clock), weight: 8, gap: 20, late: true })) this.duck(-8, 3, 3);
      return;
    }
    if (!now || !old || Math.hypot(x - this.ear.x, y - this.ear.y, z - this.ear.z) > 40) return;
    // A shared world tells what a place is at the end of a step. A block that somebody digs beside water has become water by then, and nobody is named. Water moves no block by itself.
    const drowned = id !== 0 && now.family === "liquid" && old.solid; if (drowned && by === 0) by = this.friendAt(at, "dig") ?? 0;
    // What a friend does is counted apart from what you do, and lies under it. What happens by itself is counted apart too.
    const friend = this.friend(by), under = friend ? -UNDER : 0, of = friend ? ` of ${by}` : by === 0 ? " by itself" : "";
    if (id === was) {
      // A gate and a trapdoor are lighter leaves than a door, and sound a little higher.
      if (swings(now) && isOpen(state) !== isOpen(before)) this.play(isOpen(state) ? "door.open" : "door.close", { at, db: under, speed: now.shape === "door" ? 1 : now.shape === "gate" ? 1.14 : 1.07, weight: friend ? 0 : 3, gap: 0.1, as: `door${of}` });
      else if (burns(now) && isDimmed(state) !== isDimmed(before)) {
        const lit = !isDimmed(state), storm = this.clock - this.stormSeen < 2;
        if (!lit || !storm) this.play(lit ? "lamp.on" : "lamp.off", { at, db: under, speed: lit && by === 0 ? this.homeward() : 1, weight: friend ? 0 : 5, gap: 0.06, as: `${lit ? "lamp.on" : "lamp.off"}${of}`, late: true });
        if (storm) this.flame(at, lit ? "lit" : "out");
      }
      return;
    }
    if (id === BLOCK.waylamp_lit) { if (was === BLOCK.brazier) this.flame(at, "gold"); return; }
    if (id === BLOCK.waylamp_dark) return;
    if (id && now.family !== "liquid") {
      const lamp = burns(now) && !isDimmed(state);
      if (lamp) this.play("lamp.on", { at, db: under - 2, speed: by === 0 ? this.homeward() : 1, weight: friend ? 0 : 4, gap: 0.08, as: `lamp.on${of}`, late: true });
      // What grows by itself grows in silence.
      // A stalk pressed into the ground weighs less than a block, and a lamp speaks for itself.
      if (by !== 0) { const db = lamp || now.shape === "plant" ? -4 : 0; if (friend) this.laid(now, at, by, db, row); else this.setDown(now, at, by, db, row); }
    } else if ((!id || drowned) && old.family !== "liquid") {
      if (was === BLOCK.umbrite_ore && Math.abs(x) + Math.abs(z) <= 1 && y >= WELL.lidLow && y <= WELL.lidHigh) {
        // The lid of the hall. It falls by itself once the deep lamp burns; before that somebody has to dig through it.
        if (this.lampDeep && this.clock - this.lampAt < 3) { this.play("well", { after: 2.4, weight: 8, gap: 20, late: true }); return; }
        if (y > WELL.lidLow) this.fetch(["well.door"], 1);
        else if (by !== 0) { this.duck(-8, 2.5, 3); this.play("well.door", { weight: 8, gap: 60, late: true }); }
      }
      const share = friend ? this.crowd.hears(by, this.heard(at).gain, this.clock, LEVEL.break) : by === 0 ? -5 : 0;
      if (share !== null) this.touch(stuffOf(old), "break", { at, speed: weightOf(old), db: share, weight: friend ? 0 : by === 0 ? 1 : 3, ...(friend ? {} : { gap: 0.05, as: `${stuffOf(old)}.break${of}` }) });
    }
  }
  /** Whether a block was changed by the hand of somebody else: not by yours, not by the world itself, and not by a creature. */
  private friend(by: number): boolean { return by !== 0 && !!this.self && by !== this.self.id && !this.view!.actors.some((a) => a.id === by && a.kind !== "maker"); }
  /** A block set down. The first of a drawn row sounds like any other, those that follow are light, and evenly apart however unevenly the frames come. */
  private setDown(b: BlockDef, at: Spot, by: number, db: number, part: boolean): void {
    const whole = () => { this.touch(stuffOf(b), "place", { at, speed: weightOf(b), db, weight: 3, gap: 0.05 }); }; if (!part) { whole(); return; }
    const now = this.context!.currentTime; let row = this.rows.get(by);
    if (!row) { if (this.rows.size > 40) this.rows.clear(); this.rows.set(by, (row = { at: -1e9, n: 0, note: 0, up: 1, due: 0 })); }
    // The upper half of a door comes with the lower one.
    const since = this.clock - row.at, drawn = since < (row.n ? REST : ROW) && (since > 0 || row.n > 0);
    if (since > 0) { row.n = drawn ? row.n + 1 : 0; row.at = this.clock; }
    const due = drawn && Math.abs(row.due - now) < 0.06 ? Math.max(now, row.due) : now;
    if (!drawn) { row.note = 0; row.up = 1; row.due = now + BEAT; whole(); return; }
    if (since === 0) return;
    row.due = due + BEAT; this.light(b, at, row, { db, after: due - now, weight: 3, gap: 0.02 });
  }
  /** A block that a friend sets down. In a row every other one is heard, evenly, and a bunch that comes late goes on where the row was. */
  private laid(b: BlockDef, at: Spot, by: number, db: number, part: boolean): void {
    const near = this.heard(at).gain, whole = () => { const share = this.crowd.hears(by, near, this.clock, LEVEL.place + db); if (share !== null) this.touch(stuffOf(b), "place", { at, speed: weightOf(b), db: db + share, weight: 0 }); }; if (!part) { whole(); return; }
    const now = this.context!.currentTime; let row = this.theirs.get(by);
    if (!row) { if (this.theirs.size > 40) this.theirs.clear(); this.theirs.set(by, (row = { came: [], n: 0, owed: 0, note: 0, up: 1, due: 0 })); }
    const { came } = row, since = this.clock - (came.at(-1) ?? -1e9);
    // The upper half of a door comes with the lower one.
    if (since === 0 && b.shape === "door") return;
    const drawn = since < NEXT || (came.length > 2 && this.clock - came[came.length - 3] < FLOW);
    came.push(this.clock); if (came.length > 3) came.shift();
    if (!drawn) { row.n = row.owed = row.note = 0; row.up = 1; row.due = now + BEAT * 2; whole(); return; }
    row.n++;
    if (++row.owed < 2) return;
    const when = Math.max(now, row.due), after = when - now; row.owed = 0; if (after > AHEAD_OF) return;
    row.due = when + BEAT * 2; const share = this.crowd.hears(by, near, this.clock + after, LEVEL.row + db);
    if (share !== null) this.light(b, at, row, { db: db + share, after, weight: 0 });
  }
  /** One block of a row. Up and down in steps, never the same note twice, and turning now and then where nobody expects it. A long row grows softer until it lies under everything else. */
  private light(b: BlockDef, at: Spot, row: { n: number; note: number; up: number }, o: { db: number; after: number; weight: number; gap?: number }): void {
    if (row.note + row.up < 0 || row.note + row.up >= ROW_NOTES.length || this.random() < 0.2) row.up = -row.up;
    row.note = Math.abs(row.note + row.up) % ROW_NOTES.length;
    // On a slow phone the light ones are made last. Until then the same block does, as softly.
    const stuff = stuffOf(b), light = this.bank!.has(materialKey(stuff, "row", 0));
    this.touch(stuff, light ? "row" : "place", { ...o, at, speed: weightOf(b) * semitones(ROW_NOTES[row.note]), db: o.db - Math.min(4, row.n * 0.4) - (light ? 0 : 9), even: true });
  }
  /** A block that does not fit. Whoever keeps pressing knows it by now: every further tap is softer and comes later. In a row that is being drawn it says nothing. */
  private refuse(at: Spot): void {
    const calm = this.clock - this.tapAt > CALM; this.tapAt = this.clock; if (calm) this.taps = 0;
    if (this.clock - this.tapped < TAPS[Math.min(this.taps, TAPS.length - 1)] || this.clock - (this.rows.get(this.self?.id ?? 0)?.at ?? -1e9) < REST) return;
    if (this.play(`ui.cant.${this.taps % 2}`, { at: { x: at.x, y: at.y, z: at.z }, speed: 0.97 + this.random() * 0.06, db: -2 * Math.min(3, this.taps), weight: 1 })) { this.taps++; this.tapped = this.clock; }
  }
  /** Lamps that wake by themselves along the trails run up a few notes, one after another, all the way home. */
  private homeward(): number { this.road = this.clock - this.roadAt < 2.5 ? (this.road + 1) % RUN.length : 0; this.roadAt = this.clock; return semitones(RUN[this.road]); }
  /** Bare ground under the open sky is grass, or snow in the high mountains: the event only says "earth". */
  private ground(family: string, x: number, y: number, z: number): Stuff {
    if (family !== "earth") return (FAMILIES as readonly string[]).includes(family) ? (family as Stuff) : "earth";
    const region = regionOf(this.view?.region ?? ""), above = this.familyAt(Math.floor(x), Math.floor(y) + 1, Math.floor(z));
    if (this.around.room > 0.4 || (above !== "liquid" && above !== "plant" && above !== "") || region === "desert" || region === "hollow") return "earth";
    return region === "heights" ? "frost" : "turf";
  }
  private heard(at: Spot): Heard { return hear(this.ear, at, wallsBetween(this.familyAt, this.ear, at), this.around.room); }

  /** A material under a touch: another take each time, never the same one twice in a row. `at: null` is at your own body. */
  private touch(stuff: Stuff, touch: Touch, o: Omit<Extra, "at"> & { at: Spot | null; /** Exactly at this speed: it is part of a tune. */ even?: boolean }): void {
    // You and your friends each have an order of your own, or a friend in between would bring your last take back.
    const key = `${stuff}.${touch}`, mine = o.weight === 0 ? `${key} of friends` : key, n = TAKES[touch], last = this.takes.get(mine) ?? 0, now = this.context?.currentTime ?? 0; let take = (last + 1 + Math.floor(this.random() * (n - 1))) % n;
    // Nor the one that somebody else has begun in this very moment.
    for (let i = 1; i < n && (take === last || Math.abs(now - (this.begun.get(materialKey(stuff, touch, take)) ?? -1)) < 0.02); i++) take = (take + 1) % n;
    const { at, speed = 1, db = 0, even = false, ...rest } = o;
    if (this.play(materialKey(stuff, touch, take), { as: key, ...rest, at: at ?? undefined, speed: even ? speed : speed * (0.95 + this.random() * 0.1), db: db - this.random() * 2, spare: materialKey(stuff, touch, 0) })) this.takes.set(mine, take);
  }
  private play(id: string, o: Extra = {}, pool = this.effects): boolean {
    if (!this.ready) return false;
    const { db = 0, after = 0, late = false, swell = false, gap = 0, as = id, spare, stand, at, ...rest } = o, now = this.context!.currentTime;
    if (gap && this.clock - (this.recent.get(as) ?? -1e9) < gap) return false;
    const heard = at ? this.heard(at) : undefined;
    if (heard && heard.gain < FAINT) return false;
    const go = (buffer: AudioBuffer) => {
      let when = Math.max(this.context!.currentTime, now + after);
      // The line brings friends in steps, so what two of them do would begin in one instant. One recording on top of itself is a single hollow sound: the second waits a moment.
      if (rest.weight === 0) { const last = this.begun.get(id) ?? -1; if (last > when - 0.02 && last < when + 0.25) when = last + 0.02 + this.random() * 0.03; }
      const skip = swell ? when - now - after : 0; return skip * (rest.speed ?? 1) < buffer.duration * 0.9 && pool.play(buffer, { ...rest, at, heard, wet: heard ? undefined : 0.02 + 0.3 * this.around.room, gain: decibels(db), when, skip }) && !!this.begun.set(id, when);
    };
    const buffer = this.bank!.get(id) ?? (spare ? this.bank!.get(spare) : null);
    if (gap) this.recent.set(as, this.clock);
    if (buffer) return go(buffer);
    // Great moments and answers to a press may come a little late. A footstep may not.
    if (!late) { this.silent++; return false; }
    const { naps } = this, begun = now + after; let said = false;
    void this.bank!.load(id, 0).then((b) => { if (b && !said && this.ready && naps === this.naps && this.context!.currentTime - now < 1.5) said = go(b); });
    // Asked again every frame until it is there, or until its moment is over.
    if (stand) this.waits.add({ until: begun + PATIENCE, speak: () => { if (said) return true; const b = this.bank!.get(stand); if (b) said = go(b); return said || this.context!.currentTime > begun + 2; } });
    return false;
  }
}

/** One note of the score on a voice. Softness is a darker tone, not only a quieter one. */
export const playNote = (band: VoicePool, buffer: AudioBuffer, n: Note, dim: number): boolean => band.play(buffer, {
  when: n.at, speed: noteFor(n.inst, n.note).speed, gain: n.loud * dim, pan: n.pan, cutoff: 800 + 11000 * (1 - n.soft) ** 1.6, wet: n.inst === "drum" ? 0.12 : n.hold ? 0.3 : 0.42,
  // A low stroke is what a storm walks on and what a film is cut on: it gives way to nothing.
  hold: n.hold, attack: n.attack, release: n.release, weight: n.inst === "drum" && !n.note ? 3 : n.hold && n.inst !== "pipe" ? 2 : 1,
});
const isDimmed = (state: number): boolean => (stateVariant(state) & V_DIMMED) !== 0;
/** Torches, lanterns, campfires, braziers and furnaces: what somebody can light and put out. */
const burns = (b: BlockDef): boolean => b.glow[0] > 0 && b.family !== "seam" && b.family !== "liquid" && b.family !== "plant";
const hidden = (): boolean => typeof document !== "undefined" && document.hidden;
const semitones = (n: number): number => 2 ** (n / 12);
const spotKey = (p: Vec3): string => `${Math.floor(p.x)} ${Math.floor(p.y)} ${Math.floor(p.z)}`;
const middle = (p: Vec3): Spot => ({ x: p.x + 0.5, y: p.y + 0.5, z: p.z + 0.5 });
const stuffOf = (b: BlockDef): Stuff => (/^snow/.test(b.key) ? "frost" : b.key === "grass_block" || b.key === "forest_floor" ? "turf" : feltAs(b));
/** Blocks of one material still differ: what is hard to dig is heavier and sounds lower. */
const USUAL: Partial<Record<BlockDef["family"], number>> = { rock: 2.25, wood: 3, seam: 4.5, earth: 0.75, cloth: 1.2, metal: 3 };
const weightOf = (b: BlockDef): number => { const usual = USUAL[b.family]; return usual && Number.isFinite(b.toughness) ? Math.max(0.84, Math.min(1.2, (usual / b.toughness) ** 0.35)) : 1; };
/** Creatures that are heavy enough to be heard when they come down. */
const LARGE: ReadonlySet<string> = new Set(["cow", "horse", "dimming"]);
/** What a body did in the frame before. `before` and `turned`: how fast it fell until its speed last changed, and when. `due`: a fall that has ended, and until when to look for the ground. */
interface Body { x: number; y: number; z: number; vy: number; wet: boolean; seen: number; before: number; turned: number; due: { speed: number; until: number } | null }
/** How fast wings gather speed on the way down, blocks a second each second. */
const SINK = 90;
/** Heights at which the tops of blocks lie within their cell: whole blocks, snow, slabs and steps, a bed, a lamp, a lily pad, a chest (src/world/shapes). */
const TOPS = [0, 1 / 8, 3 / 16, 1 / 2, 9 / 16, 3 / 4, 4 / 5, 7 / 8, 15 / 16];
const firm = (family: string): boolean => family !== "" && family !== "liquid" && family !== "plant";
/** Blocks between a place and the line somebody looks along, as far as their arms reach. */
function beside(a: HeardActor, at: Spot): number {
  const c = Math.cos(a.pitch ?? 0), dx = -Math.sin(a.yaw ?? 0) * c, dy = Math.sin(a.pitch ?? 0), dz = -Math.cos(a.yaw ?? 0) * c, x = at.x - a.x, y = at.y - a.y - BODY.eye, z = at.z - a.z, t = Math.max(0, Math.min(ARM, x * dx + y * dy + z * dz));
  return Math.hypot(x - dx * t, y - dy * t, z - dz * t);
}
/** Where under a body to feel for ground: the middle first, then the corners. */
const FEET = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** Eight milliseconds of silence as a file, and seconds until nobody waits any longer for the sound of the browser to wake. */
const NOTHING = `data:audio/wav;base64,UklGRmQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YUAAAACA${"gICA".repeat(21)}`, WAKE = 1.5;
const cellOf = (at: Spot): string => `${Math.floor(at.x)},${Math.floor(at.y)},${Math.floor(at.z)}`;
/** No arm strikes twice within this many seconds, however fast it goes from one block to the next. */
const SWING = 0.12;
/** Warm air that catches somebody is told as a splash of 0.2, wherever that is. Anything stronger is water. */
const WARM = 0.25;
/** The least strength of a body that plunges. Anything under it is small, or it is light. */
const PLUNGE = 0.15;
/** The curve covers inputs up to four times full scale. */
const CURVE = 4;
/** Straight up to a half, then a smooth bend that ends at -1.9 dB. It is worked out once, while the title stands. */
let table: Float32Array<ArrayBuffer> | null = null;
const bent = (): Float32Array<ArrayBuffer> => (table ??= ceilingCurve());
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const n = 8193, out = new Float32Array(n), top = 0.8, knee = 0.5;
  for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * CURVE, a = Math.abs(x); out[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee))); }
  return out;
}

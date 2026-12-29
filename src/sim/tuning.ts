/** Feel and balance in one place. Metres, seconds and points: two points are one heart, or one piece of food. */
import { DAY_TICKS, KINDLE_SECONDS, SLOW_TICK, TICK_HZ, type CreatureKind, type FishingLine } from "../contract";

export const DT = 1 / TICK_HZ;
export const SDT = SLOW_TICK / TICK_HZ;
export const seconds = (s: number) => Math.round(s * TICK_HZ);

/** Flight and bite timing are shared by the room, controls, float and prompt. */
export const CAST_TIME = seconds(0.34);
export const BITE = seconds(2.25);
export const biting = ({ age, wait }: FishingLine): boolean => age % (wait + BITE) >= wait;

/** Eyes at 1.62, and the body fits a hole of two blocks. */
export const BODY = { half: 0.3, height: 1.8, crouchHeight: 1.5, eye: 1.62, crouchEye: 1.27, lyingEye: 0.25 };
export const MOVE = {
  walk: 4.3, sprint: 5.6, crouch: 1.3,
  /** A jump out of a run pushes ahead: so much faster, up to this speed, which the air wears down by so much a second. */ push: 2.4, leap: 7.7, drag: 1.7,
  accel: 50, stop: 44, airAccel: 14,
  gravity: 28, jumpHeight: 1.25, fallMax: 60,
  stepUp: 0.6, coyote: 5, jumpBuffer: 7,
  swim: 2.4, swimSprint: 5.6, swimUp: 3.2, sink: 1.6, /** Lava is thick. */ wade: 1.1,
  climb: 2.4, ladderSlide: 3,
  glide: 8.6, glideFall: 2.1, glideAccel: 11, updraft: 3.2,
  fly: 10.5, flySprint: 21,
  springLift: 6.2, grapple: 15,
  /** Warm air over the ring of glowspring: the fastest anybody falls through it, and how hard it brakes. */
  warmFall: 7, warmBrake: 90,
};
/** Take-off speed that peaks exactly at the jump height. */
export const JUMP_SPEED = Math.sqrt(2 * MOVE.gravity * MOVE.jumpHeight);

/**
 * Staying alive. `lasting` is what keeps hunger away before the food itself goes down, and effort wears on it: four points of
 * effort take one of it. Well fed, health comes back a point every `mend` seconds, and quickly while something lasting is in the
 * belly. With nothing to eat it falls, but never below `last`, which is the last heart.
 */
export const LIFE = {
  start: { food: 20, lasting: 5 }, effort: 4, well: 18, mend: 4, quick: 1, starve: 4, last: 2, mendCost: 6,
  /** Below this much food nobody runs. */ run: 7, /** Food at which the game says a word about it. */ hungry: 8,
  /** Seconds of breath, how fast it comes back, and points for every second without. */ air: 15, airBack: 3, drown: 2,
  /** Metres that never hurt. Every metre more costs a point. */ safeFall: 3,
  /** Seconds between two bites of fire, cactus, lava or a wall around the head. */ bite: 0.5,
  /** Seconds that clothes burn after a step into fire, and after lava. */ alight: 4, molten: 10,
  /** Ticks in which a blow keeps off the next one, and seconds nobody is touched after waking from a faint. */ blow: 0.5, grace: 5,
  /** Seconds to eat something. */ meal: 1.6,
};
/** Effort, in points: a metre of running or swimming, a jump, a running jump, a block dug, a blow struck or taken. */
export const EFFORT = { run: 0.1, swim: 0.01, jump: 0.05, leap: 0.2, dig: 0.005, strike: 0.1, hurt: 0.1 };
/** Seconds between two blocks that were not dug at once, and what is left of the pace for whoever hangs in the air or has the head under water. */
export const DIG = { pause: 0.25, loose: 0.2 };
export const REACH = { dig: 4.5, workshop: 7, use: 3.6, /** From where a box or a table still answers. */ open: 7 };
/** A bow: seconds to draw it all the way, the least that shoots at all, speed of an arrow and how fast it sinks. */
export const BOW = { full: 1, least: 0.15, speed: 46, weight: 16 };
/** A shield is up after so many seconds, and stops what comes from this far to each side of the front (a cosine). */
export const SHIELD = { up: 0.2, wide: 0.2 };
/**
 * Rows drawn while place stays held: seconds from one block to the next, and once `from` blocks are down. Somebody who
 * walks or flies along gets quicker beats still. Speed costs no wrong blocks, because a row stops where the view rests.
 * `margin` is how far past the edge of the next cell the view must be. Chosen with a scripted hand that built a small
 * house of 156 blocks, see tests/sim-rows.test.ts. `rise` is how long place has to be held before a view that went up or
 * down starts a column, so that a press let go late stays one block. Somebody who looks down more steeply than the sine `down`
 * and hangs over the next cell by `hang` metres gets it laid under their feet.
 */
export const ROW = { beat: 0.2, quick: 1 / 12, from: 3, margin: 0.3, rise: 0.45, down: 0.7, hang: 0.06 };

/** The five dusk warnings run up to the moment the Hush lands at phase 0.5. */
export const DUSK_STEPS = [0.42, 0.44, 0.46, 0.48, 0.5] as const;
export const phaseTicks = (phase: number) => Math.round(phase * DAY_TICKS);
export const START_PHASE = 0.05;

/** Block light in which nobody of the night settles or cares to go. A torch reaches eight steps with it, a lantern nine. */
export const SAFE_LIGHT = 6;
/** The brightest place, lamps and sky together, in which something of the night still settles. */
export const DARK = 5;
/** Everything this close to a lit Waylamp is free of the Hush. */
export const WAYLAMP_RADIUS = 40;
/**
 * Gentle and hostile life have separate limits, so a full meadow never keeps the night empty. The gentle limit is the sum
 * of all gentle caps: whatever the other kinds do, there is always room for each.
 */
export const SPAWN = {
  near: 24, far: 46, gone: 96, gentle: 23, /** Steps from which something hostile that was left behind is soon gone. */ lost: 40,
  /** Steps around somebody in which wild animals leave room: one may come near, a second one turns away. */
  room: 9,
  /** Most of the night's own under the open sky around one maker: in the second night, and from the third on. The first has its own numbers. */
  open: [7, 9],
  /** Most of them under a roof of rock. They leave the meadow its own room, and the meadow leaves them theirs. */
  below: 7,
  /** Spots looked at in one second, for gentle and for hostile life, and the share of looks at night that go under the ground. */
  looks: 2, dark: 2, deep: 0.3,
  /** Chance that a good spot is taken. The place of one that was beaten stays empty for a while. */
  fills: 0.25, fish: 6,
};
/**
 * The first night of a new world lets people learn. It begins later, with less of the night about under the open sky, and whoever died in it
 * has two minutes in which nothing comes within 24 steps of the place where they got up again. From the second night on all of that is over.
 */
export const FIRST = {
  /** Phase of the day from which something settles, and most of each kind around one maker. */
  from: 0.58, most: { zombie: 2, skeleton: 1, spider: 1 } as Partial<Record<CreatureKind, number>>, all: 2,
  /** Seconds and steps of the peace after getting up. */
  peace: 120, room: 24,
};
/** Height of a fall that ruins a field. A jump is higher, a step down from a block is not. */
export const TRAMPLES = 1.05;
/**
 * Raising animals, in seconds: how long one stays in the mood after a meal, how long two stand together, how long the pair rests
 * and how long a young one takes to grow, which is one day. Every mouthful takes a share of `hurry` off what is left.
 */
export const BROOD = {
  fond: 30, court: 1.5, rest: 300, grows: 1200, hurry: 0.1, /** Size of a young one next to a grown one. */ size: 0.5,
  /** Steps in which two find each other, the most of a kind that are raised this close to each other, and the most kept animals in one world. */
  near: 8, around: 16, most: 20, world: 200,
};
/**
 * A storm, in seconds: how long a freshly lit brazier cannot be put out, and how much slower the storm gets with every
 * flame it has put out (0.07 is a fourteenth each time), down to `least` of its speed. It stays tired when you come back.
 */
export const STORM = {
  hold: 3, tire: 0.07, least: 0.45, /** Seconds of absence after which it settles. */ leave: 8,
  /** Flames a storm may put out in a proud win, at the first, second, third and last lamp of the ring. */
  spare: [1, 2, 4, 6],
  /** How much quicker each proud win makes the storms after it, and how much harder their gusts. Who loses many flames never meets this. */
  proud: 0.1, bite: 0.25,
};
/**
 * The storm around the deep lamp: seconds it bends over a flame, hits needed there to turn the first, second, third and
 * fourth flame to gold, seconds it reels after that, harm of a gust, gold flames at which it splits, and how near to a
 * brazier a Glow Arrow has to burst. One Glow Arrow from a bow drawn all the way does 16.
 *
 * Practised hands lose four flames at most and never meet the rest: after `worn` flames the storm wears thin, more with
 * each of the next `wear`. At the thinnest it bends `slack` times as long, a dying flame throws `spills` more Glow Arrows, and
 * a flame turns to gold for `yields` of the hits. So whoever aims slowly or misses often gets there as well.
 */
export const DEEP_STORM = { bend: 2.8, need: [14, 28, 44, 60], reel: 3.5, gust: 3, /** How far a gust reaches from the storm. */ reach: 7, splitAt: 2, catches: 3.2, /** Glow Arrows thrown by a flame that turns to gold, and by one that dies. */ sheds: 4, spits: 2, /** Glow Arrows that shakes loose, once, when the storm splits. */ bundle: 8, /** Shots in a row that do nothing before a line says when they count. */ vain: 3, /** Flames it may put out in a proud win. */ proud: 1,
  worn: 5, wear: 7, slack: 2, spills: 4, yields: 0.6,
  /** Seconds without a Glow Arrow and without a flame to bend over after which it lies down to rest. The slowest scripted hands never paused for longer than 24. */ patience: 45 };
/**
 * What the deep storm forgives somebody who has lost to it before, by the visits lost: nothing, a little, much, everything.
 * `stray` is the share of a hit that counts while a flame burns but the storm is not bent over it, and `need` the share of
 * the hits that turn a flame to gold. So whoever never finds the right moment still gets there, at the fourth visit at the
 * latest. The first visit and every fight that can still become a proud win know nothing of it.
 */
export const MERCY = [{ stray: 0, need: 1 }, { stray: 0.2, need: 0.95 }, { stray: 0.45, need: 0.8 }, { stray: 1, need: 0.5 }] as const;
/** Seconds a Hushling needs for a lone lamp, and for one that stands in the light of another. */
export const DRAIN = { alone: 4, guarded: 16 };
/** From this dusk step on a bed carries you to the morning. */
export const SLEEPY = 3;
/** How near something of the night keeps a maker from falling asleep. */
export const WATCHED = 8;
/** Seconds a notice stays up. */
export const NOTICE = 6;
/**
 * The lesson about the glider: how deep a step in the ground may be for it, seconds between two tries, and tries in all.
 */
export const LESSON = { least: 4, most: 8, every: 45, tries: 5 };
/** Seconds a dead brazier takes to catch while use is held. */
export const KINDLE = KINDLE_SECONDS;
/** Things on the ground: seconds until they wear away, until they can be picked up, reach, and how many piles may lie about. See trimDrops(). */
export const DROP = { life: 300, hold: 0.45, reach: 1.4, /** It drifts over the last bit only. */ pull: 0.5, cap: 160, /** What somebody lost in a faint lies there longer. */ fell: 1800 };
/** Water runs seven steps from its source, lava three, and lava takes its time: one look in so many. */
export const FLOW = { water: 7, lava: 3, glowspring: 3, slow: 6, /** Cells looked at in one pass. */ most: 96 };
/** Leaves without a log: how many steps through leaves still hold, and the seconds until they go. */
export const LEAF = { hold: 6, least: 1, most: 14, /** Looked at in one pass. */ pass: 24 };
/** A powder keg: seconds of fuse, a shorter one for a keg that another one sets off, its strength in metres, harm at its heart, and the share of blocks that leave something. */
export const KEG = { fuse: 4, chain: 0.6, radius: 4.2, harm: 42, leaves: 0.35, /** Kegs that burn at once, and that go off in one step. */ most: 24, pass: 2 };
/** Seconds to the next step of what somebody planted, at least and at most. */
export const GROW = {
  sapling: [150, 330], wheat: [45, 85], carrots: [65, 95], berry_bush: [120, 260], sugar_cane: [150, 300], cactus: [240, 420],
  /** Without water nearby the soil gives half as much. */ dry: 2, /** Tries again after this when it was too dark or too tight. */ wait: 20,
  /** Light that a plant needs, and how far water reaches through a field. */ light: 9, wet: 4,
  /** Plants that are kept in mind. The others wait until they are looked at by chance. */ most: 5000,
} as const;

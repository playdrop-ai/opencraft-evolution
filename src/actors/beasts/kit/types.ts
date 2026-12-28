/** What one animal file describes. The five look levels are all built from this one description. */
import type { Ink, RGB, V3 } from './math';

/** 1 classic pixel blocks, 2 fine voxels, 3 clean facets, 4 toon with ink line, 5 lifelike. */
export type Level = 1 | 2 | 3 | 4 | 5;
export type Colors = Record<string, string>;

/**
 * One mass of flesh. Masses melt into each other with radius `k`. `ball` is an ellipsoid, `limb` a tapered bar.
 * `mirror` adds the same mass on the other side: write the left one (+x) and bone names ending in L.
 */
export interface Mass {
  bone: string;
  ball?: V3; r?: V3; turn?: V3;
  limb?: [V3, V3]; ra?: number; rb?: number;
  /** Side-to-side squash of a limb, 1 = round. */
  wide?: number;
  k?: number;
  mirror?: boolean;
  /** Carves instead of adding. */
  cut?: boolean;
  /** Levels that have this mass. Left out = all of 2 to 5. */
  only?: Level[];
}

/** A crisp part that does not melt into the body: horn, tusk, claw, tooth, ear, hoof, fin, plate, nose. */
export interface Hard {
  bone: string;
  /** Centre line from root to tip. */
  path: V3[];
  /** Half width along the path, spread evenly. */
  r: number[];
  /** Thickness as a share of the width: 1 round, 0.2 a blade. */
  flat?: number;
  /** The direction the flat side faces. Needed when flat is under 1. */
  face?: V3;
  /** Hollows the facing side, 0..1, for ears. */
  scoop?: number;
  /** Direction out of the body. The part slides along it until its first point rests in the skin, at every level. */
  sit?: V3;
  /** A colour, several from root to tip, or `$name` for a colour of the coat. */
  color: Ink | Ink[];
  /** Colour of the facing side, for ears and feathers. */
  inside?: Ink;
  mirror?: boolean;
  /** Shiny, like horn or a wet nose. Default 0.35; 0.9 is dull. */
  rough?: number;
  sides?: number;
  only?: Level[];
  /** Only with some coats: gets the colours of the coat. */
  when?: (c: Colors) => boolean;
}

export interface Eye {
  bone: string;
  /** Roughly where it sits. It is moved along `look` until it rests in the skin. */
  at: V3; r: number;
  /** How far it stands out, 0.3 deep set to 0.8 bulging. Default 0.5. */
  out?: number;
  /** Where the eye looks at rest. */
  look: V3;
  /** Colours, or `$name` for a colour of the coat. */
  iris: Ink; pupil?: 'round' | 'slit' | 'bar';
  white?: Ink; lid?: Ink;
  /** How wide it stands open, 1 = calm. Under 1 looks fierce or sleepy. */
  wide?: number;
  /** Size of the iris, 1 = fills most of the eye, as in most animals. */
  big?: number;
  /** Size of the eye in fine voxels (level 2), 1 by default. */
  cube?: number;
  mirror?: boolean;
  /** What is different at the lifelike level, where eyes are smaller, deeper set and calmer than in a drawing: `{ r: 0.021, wide: 0.8, iris: '#7a5a20' }`. */
  real?: Partial<Pick<Eye, 'at' | 'r' | 'out' | 'look' | 'iris' | 'white' | 'lid' | 'wide' | 'big' | 'pupil'>>;
}

/** Hair that stands off the body: a mane, a ruff, a crest, a tail tuft. */
export interface Hair {
  /** 0..1, how thick the hair grows at a point of the body. */
  where: (p: V3, n: V3, bone: string, c: Colors) => number;
  /** Metres. */
  length: number; width: number;
  /** Way the hair lies. Added to the surface direction. */
  lie: V3 | ((p: V3) => V3);
  /** 0 flat to the skin, 1 standing straight out. */
  lift?: number;
  /** `t` 0 at the root, 1 at the tip; `r` a random number per lock; `c` the colours of the coat. */
  color: (p: V3, t: number, r: number, c: Colors) => RGB;
  /** Locks per square metre at level 5. Levels 4 and 3 take about an eighth and a fourteenth, much wider. */
  thick: number;
  only?: Level[];
  /** Only with some coats: gets the colours of the coat. */
  when?: (c: Colors) => boolean;
}

export interface Skin {
  p: V3; n: V3; bone: string; ao: number; level: Level; c: Colors; seed: number;
  /** Like `step`, but with a crisp border at the faceted and toon levels and a soft one in real fur. Use it for markings. */
  edge: (a: number, b: number, v: number) => number;
  /** Uneven tone of real fur: a factor near 1. `size` is patches per metre, `much` 0.1 is subtle. Flat colour at the toon level. */
  mottle: (size: number, much: number) => number;
}

/** One box of the level 1 model, in pixels. `at` is the low corner. The left side is +x. */
export interface Block {
  bone: string; at: V3; size: V3;
  mirror?: boolean;
  /** Pixels drawn over the coat, one string per row from the top. Letters look up `ink`; '.' keeps the coat. */
  front?: string[]; back?: string[]; left?: string[]; right?: string[]; top?: string[]; bottom?: string[];
  /** One colour for the whole box instead of the coat, or `$name`. */
  fill?: Ink;
  /** Letters that are eye: their pixels are covered by a lid when the animal sleeps or falls. */
  eyes?: string;
}

export interface Leg {
  id: string;
  /** Joints from the body down: hip, knee, ankle, foot. The foot bone sits on the ground at the ball of the foot. */
  bones: [string, string, string, string];
  /** Which way the knee points. */
  pole: V3;
  /** Share of the step cycle at which the foot lands: [walk, run]. */
  beat: [number, number];
}

export interface Gait {
  /** Metres per second at which this gait looks natural. */
  speed: number;
  /** Share of the cycle a foot stays on the ground. */
  duty: number;
  /** Metres a foot travels while it is on the ground. */
  stroke: number;
  /** Metres a foot lifts. */
  lift: number;
  /** Metres the body rises, degrees it rocks, degrees the back bends, and metres it sits lower. */
  bob?: number; rock?: number; flex?: number; dip?: number;
  /** Degrees the head and neck counter the step, and degrees they are held lower. */
  nod?: number; reach?: number;
  /** Degrees the hips and shoulders sway from side to side. */
  sway?: number;
  /** Degrees the whole tail is raised at this gait; negative lets it trail lower. Default 0 in the walk, -12 in the run. */
  tail?: number;
  /** Degrees the foot tips as it pushes off, and as it swings through the air. */
  push?: number; curl?: number;
}

/** Feet in a pose: metres from the resting place [x, y, z], then degrees the foot is tipped (toe down is positive). */
export type FootKey = [number, number, number, number?];
/** One moment of an action. Angles are degrees [x, y, z] added to the resting pose. Left out = resting. */
export interface Key {
  t: number;
  /** Body: metres moved. */
  move?: V3;
  /** Degrees each bone turns. Names without L or R that exist only as a pair turn both. */
  bones?: Record<string, V3>;
  feet?: Record<string, FootKey>;
  /** 0 the feet hold the ground, 1 the legs move with the body (in the air, or lying down). */
  loose?: number;
  /** 1 lets the body sink until it lies on the ground. */
  lie?: number;
  /** 0 open, 1 closed. */
  eyes?: number;
  /** 'snap' for a fast blow, 'ease' by default. */
  way?: 'ease' | 'snap' | 'fall';
}
export interface Clip {
  seconds: number;
  keys: Key[];
  /** Share of the clip at which a blow lands: where the game applies damage. */
  strike?: number;
  /** Holds the last key (lying down, dead) or repeats from this share of the clip. */
  hold?: boolean; loop?: number;
  /** Birds: made for flight. Other actions move only head and neck while the bird flies. */
  air?: boolean;
}

export type Role = 'hero' | 'companion' | 'prey' | 'mount' | 'enemy';

export interface Point { bone: string; at: V3 }

export interface AnimalSpec {
  id: string; label: string;
  group: 'Big cats' | 'Wild animals' | 'Farm animals' | 'Birds' | 'Reptiles' | 'Sea animals' | 'Dinosaurs';
  tags: string[];
  /** Where it lives: the places of the nature pack. */
  places: string[];
  roles: Role[];
  /** Sentence for a creator. */
  about: string;

  /** Joints: parent and place in metres at rest. +Z is forward, +X its left, feet at Y 0. The first bone is the body. */
  bones: Record<string, [parent: string | null, at: V3]>;
  flesh: Mass[];
  hard?: Hard[];
  eyes?: Eye[];
  hair?: Hair[];
  /** The mouth line, from hinge to lips. Bones of the head above it, `jaw` below. */
  mouth?: { head: string; jaw: string; hinge: V3; tip: V3; half: number; gap: number; inside: Ink };
  coats: Record<string, Colors>;
  /** Colour of the skin at a point. The first entry of `coats` is the default. */
  coat: (s: Skin) => Ink;
  /** Metres between points of the lifelike skin, and places that need finer points. */
  net: number;
  /** Extra rounds that sharpen the edges of spots and stripes, 1 by default. */
  crisp?: number;
  fine?: { at: V3; r: number; times?: 1 | 2 }[];
  /** Level 5: length of the short hair over the whole coat, metres on an animal of size one. Without it the tufts are as long as it takes to cover the skin; 0.012 is sleek, 0 leaves them out. */
  coatLength?: number;
  /** What the skin is made of, and how many times its detail repeats per metre. */
  /** Places without fur at level 5, such as a face or the palm of a hand: the skin stays smooth there. */
  bare?: (p: V3, bone: string) => boolean;
  surface: 'fur' | 'long-fur' | 'hide' | 'scales' | 'skin' | 'feathers'; grain?: number; rough?: number;
  /** Rings of the faceted model. */
  facets: Facet[];
  /** Edge of one voxel at level 2, metres. */
  voxel: number;
  /** Bones that form one stiff piece at level 2, first name moves it. */
  stiff?: string[][];
  /** Level 1: metres per pixel, boxes and colours of their pixels. */
  pixel: number; blocks: Block[]; ink?: Record<string, Ink>;
  /** Bigger head, paws and eyes for the toon level. Bone names to scale. */
  toon?: Record<string, number>;
  /** The same for the lifelike level, where a head often needs 1.05 to 1.2 to look right beside the coat. Eyes, mouth, nose and hair move with it. */
  real?: Record<string, number>;

  motion: MotionPlan;
  points: { saddle?: Point; feed?: Point; mouth: Point; back: Point } & Record<string, Point | undefined>;
  /** Metres: radius of the trunk for collision, height to the top of the head, length from nose to tail tip. */
  body: { radius: number; height: number; length: number };
}

/** A tube of rings pulled tight around some of the flesh. */
export interface Facet {
  /** Only flesh on these bones shapes this tube. */
  bones: string[];
  path: V3[]; rings: number; sides: number;
  /** Degrees the corners are turned round the path. */
  twist?: number;
  mirror?: boolean;
  /** Which way is "up" for the ring corners. */
  up?: V3;
  only?: Level[];
}

export interface MotionPlan {
  /** Builds the pose of every bone. See walker.ts, flyer.ts, swimmer.ts and slither.ts. */
  kind: 'walker' | 'flyer' | 'swimmer' | 'slither';
  legs: Leg[];
  walk: Gait; run: Gait;
  /** Tail bones root to tip, and how far they swing in degrees. */
  tail?: string[]; tailSwing?: number;
  /** Other chains, root to tip, that hang loose and come to lie on the ground with the animal: a trunk. */
  limp?: string[][];
  /** Bones along the back and neck that share the work, with body first. */
  chest?: string; hips?: string; neck?: string[]; head?: string; jaw?: string; ears?: string[];
  /** Spine from head to tail for a snake or a fish. */
  spine?: string[];
  wings?: { inner: string; outer: string; tip?: string }[];
  /** Metres above ground at which it swims or flies, if it does. */
  height?: number;
  clips: Record<string, Clip>;
  /** Heartbeat of the idle: seconds for one breath. */
  breath?: number;
}

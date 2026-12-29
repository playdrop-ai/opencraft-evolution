/**
 * How one's own hand takes what has no haft, in the Real look: how large the thing is there, which side of it lies in the hand, and from
 * where fingers and thumb come round it. The hand is then fitted to exactly that (grip.ts), and the thing is drawn exactly there (hold.ts).
 * Everybody else, and every other look, goes on carrying things on a flat palm and knows nothing of this.
 *
 * Directions in a hand: along the fingers, out of the palm, toward the thumb. All lengths are metres of the body.
 */
import * as THREE from "three/webgpu";
import { BLOCK, BLOCKS } from "../../content/blocks";
import { itemModel, type ItemModel } from "../items";
import { BLOCK_HALF, boxesOf } from "../mesh/pattern";
import { slab, type Prim, type V3 } from "../sculpt/prims";
import { handleOf } from "./motion";

type Side = "R" | "L";
/**
 * `cup`: a handful in the hollow of the hand. `block`: the fingers stand up behind it. `bar`: across the hand, thumb before it. `bowl`: from
 * below, the thumb over its rim. `level`: upright on its foot. `plate`: flat, its face to the eye, fingers behind it and the thumb on it.
 * `stems`: a fist round them, as round a haft.
 */
export type Way = "cup" | "block" | "bar" | "bowl" | "level" | "plate" | "stems";
export interface Carry {
  way: Way;
  /** How large it is in the hand, for one metre of its sculpt. */
  size: number;
  turn: Readonly<Record<Side, THREE.Quaternion>>;
  /** The point of the sculpt that lies in the hand: on the skin of the palm, or in the middle of the fist. */
  foot: V3;
  /** How far past the knuckle of the middle finger that point lies. Below 0 it is on the palm. */
  past: number;
  /** From there to the middle of what the hand holds, out of the palm. */
  rise: number;
  /** Half the thickness of its walls: skin that gives way further than this would come out on the other side. */
  thin: number;
  /** One stalk, half as thick as this, is all that a fist feels of a plant: its leaves give way between the fingers. */
  stalk?: number;
  /** Things of the same shape share one fit. */
  fit?: string;
}

/** `bends`: about how the fingers close, in degrees. The thumb presses where a line that comes in `from` there meets the thing, `beside` its middle: along the fingers, toward the thumb. */
export interface Lay { bends: readonly [number, number, number]; thumb: { beside: readonly [number, number]; from: V3 } }
export const LAYS: Readonly<Record<Exclude<Way, "stems">, Lay>> = {
  cup: { bends: [44, 38, 24], thumb: { beside: [0, 0], from: [-0.15, 0.5, 0.85] } },
  // A thumb cannot stand up before a cube that lies on its root. It lies along the side of it, as high as it reaches.
  block: { bends: [70, 14, 9], thumb: { beside: [0, 0], from: [0, 0.62, 0.78] } },
  bar: { bends: [38, 54, 34], thumb: { beside: [0, 0], from: [-0.78, 0.6, 0.15] } },
  // Down onto the rim: on the way to the middle it would end in the soup.
  bowl: { bends: [34, 26, 16], thumb: { beside: [0, 0.0585], from: [0, 1, 0] } },
  level: { bends: [34, 26, 16], thumb: { beside: [0, 0], from: [-0.12, 0, 0.99] } },
  plate: { bends: [4, 42, 40], thumb: { beside: [0, 0.054], from: [0, 1, 0] } },
};

/** Which axis of a sculpt runs along the fingers, out of the palm and toward the thumb. One of the three has to turn round for the other hand: `free`. */
interface Lie { axes: readonly [number, number, number]; free: 0 | 2; /** Where along the thumb's way the hand takes it, as a share of its length. */ share: number; /** The first axis runs to the wrist instead. */ back?: true }
const LIES = {
  /** On its foot, its front away from the body. */
  stands: { axes: [2, 1, 0], free: 2, share: 0.5 },
  /** On its foot, its front to whoever holds it, as on its picture: a stair climbs away, and a furnace shows its mouth. */
  shows: { axes: [2, 1, 0], free: 2, share: 0.5, back: true },
  /** On its back: the eye sees it as it is drawn. */
  faces: { axes: [0, 2, 1], free: 0, share: 0.5 },
  book: { axes: [0, 1, 2], free: 0, share: 0.36 },
} as const satisfies Record<string, Lie>;
function turnOf({ axes, free, back }: Lie, side: Side): THREE.Quaternion {
  const to = [new THREE.Vector3(0, back ? 1 : -1, 0), new THREE.Vector3(side === "R" ? 1 : -1, 0, 0), new THREE.Vector3(0, 0, 1)], own = [to[0], to[1], to[2]];
  axes.forEach((axis, n) => { own[axis] = to[n]; });
  if (own[0].clone().cross(own[1]).dot(own[2]) < 0) to[free].negate();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(own[0], own[1], own[2]));
}

/** An edge of a block in the hand. Fingers reach some 6 cm above the palm, and a larger block would hide them all. */
const EDGE = 0.06;
/** How wide things are in the line of the fingers, and how they lie. What is not named here is measured. */
const KNOWN: Readonly<Record<string, readonly [way: Way, across: number, lie?: keyof typeof LIES]>> = {
  apple: ["cup", 0.088], golden_apple: ["cup", 0.088], coal: ["cup", 0.078], charcoal: ["cup", 0.078], raw_iron: ["cup", 0.08], raw_copper: ["cup", 0.08], raw_gold: ["cup", 0.08],
  diamond: ["cup", 0.07], clay_ball: ["cup", 0.07], ember_spark: ["cup", 0.066], egg: ["cup", 0.052, "faces"], umbrite: ["cup", 0.074, "faces"],
  bread: ["bar", 0.076], iron_ingot: ["bar", 0.066], copper_ingot: ["bar", 0.066], gold_ingot: ["bar", 0.066], brick: ["bar", 0.066], raw_trout: ["bar", 0.056], cooked_trout: ["bar", 0.056],
  bowl: ["bowl", 0.125], mushroom_stew: ["bowl", 0.125], wayspark: ["level", 0.082], book: ["plate", 0.092, "book"],
};
/** Two loose pieces side by side: as deep as a lump, but it is held like a card. */
const CARDS: ReadonlySet<string> = new Set(["flint_and_steel"]);
/** The wall of a bowl, in the hand. */
const WALL = 0.003;
/** A sheaf is taken above its twine, where the straw is still close together. `straw`: how thick one stalk of it is. Metres of its sculpt. */
const SHEAF = { at: 0.075, size: 0.66, straw: 0.0085 };
/** The most that something flat may measure, across and upward: a leaf of a door, and what is cut from a drawing. */
const LEAF = [0.092, 0.19] as const, DRAWN = [0.1, 0.13] as const, PLANT = [0.17, 0.2] as const;
/** A stalk that is no wider than this goes into a fist, whose middle is this far above its lower end. Mushrooms are stouter and too short for that. */
const STALK = 0.03, FIST = 0.044;
/** A thing whose depth is less than this share of its size is flat. */
const FLAT = 0.35;
/** However tall a thing is, fingers and thumb close about this far above the palm at the most. */
const REACH = 0.04;

/** What Real shows of a thing, as solids. The groups of a block only say what it is made of: it is drawn from its boxes, with this rounding (mesh/pattern.ts). */
export function solidsOf(item: ItemModel): Prim[] {
  const boxes = item.sculpt.block === undefined ? null : boxesOf(item.sculpt.block), unit = (2 * BLOCK_HALF) / 16;
  if (!boxes) return item.sculpt.groups.filter((g) => !g.looks || g.looks.includes("real")).flatMap((g) => g.add).filter((p) => p.bone === 0);
  return boxes.map(({ at: [a, b, c, d, e, f] }) => slab(0, [((a + d) / 2 - 8) * unit, ((b + e) / 2) * unit, ((c + f) / 2 - 8) * unit], [((d - a) / 2) * unit, ((e - b) / 2) * unit, ((f - c) / 2) * unit], Math.min(0.72, Math.min(d - a, e - b, f - c) * 0.2) * unit));
}
interface Row { y: number; from: number; to: number }
/** Where something flat is solid, line by line from below. The bounds of a drawing only say how large its sheet is. */
function rowsOf(parts: readonly Prim[], lo: readonly number[], hi: readonly number[]): Row[] {
  const LINES = 32, rows: Row[] = [], at = (k: number, share: number): number => lo[k] + (hi[k] - lo[k]) * share;
  for (let j = 0; j < LINES; j++) {
    const y = at(1, (j + 0.5) / LINES); let from = Infinity, to = -Infinity;
    for (let i = 0; i < LINES; i++) for (const deep of [0.25, 0.5, 0.75]) {
      const x = at(0, (i + 0.5) / LINES), z = at(2, deep), d = parts.reduce((least, p) => Math.min(least, p.d(x, y, z)), Infinity);
      if (d < 0) { from = Math.min(from, x + d); to = Math.max(to, x - d); }
    }
    if (from < to) rows.push({ y, from, to });
  }
  return rows;
}

/** Where the middle of the held part goes, so that its far edge, or a flat thing's near one, comes to lie at the same place in every hand. */
function pastOf(way: Way, half: number): number {
  switch (way) {
    case "cup": return Math.min(0.016 - half, -0.006);
    // Just before the knuckles: from there fingers stand up behind it, and do not have to bow out over their own roots.
    case "block": return -0.006 - half;
    case "bar": return 0.022 - half;
    case "bowl": case "level": return 0.031 - half;
    // The near edge lies before the root of the thumb. What is narrow lies at the roots of the fingers.
    case "plate": return Math.max(half - 0.052, -0.012);
    case "stems": return 0;
  }
}

function measured(item: ItemModel): Carry {
  const parts = solidsOf(item), lo = [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.max[k]))), long = hi.map((v, k) => v - lo[k]), mid = lo.map((v, k) => v + long[k] / 2);
  const fit = item.sculpt.block === undefined ? undefined : boxesOf(item.sculpt.block)!.map((b) => b.at.join()).join(" ");
  const made = (way: Way, lie: Lie, size: number, foot: readonly number[], half: number, more: Partial<Carry> = {}): Carry => {
    const thin = (long[lie.axes[1]] * size) / 2;
    return { way, size, turn: { R: turnOf(lie, "R"), L: turnOf(lie, "L") }, foot: [foot[0], foot[1], foot[2]], past: pastOf(way, half * size), rise: way === "stems" ? 0 : Math.min(REACH, thin), thin, fit, ...more };
  };
  const whole = (way: Way, lie: Lie, size: number, more?: Partial<Carry>): Carry => {
    const [along, out, up] = lie.axes, foot = [...mid]; foot[out] = lo[out]; foot[up] = lo[up] + long[up] * lie.share;
    return made(way, lie, size, foot, long[along] / 2, more);
  };
  if (item.key === "wheat") return made("stems", LIES.faces, SHEAF.size, [0, SHEAF.at, 0], 0, { thin: SHEAF.straw * SHEAF.size });
  const known = KNOWN[item.key]; if (known) { const [way, across, lies = "stands"] = known, lie = LIES[lies]; return whole(way, lie, across / long[lie.axes[0]], way === "bowl" ? { thin: WALL } : undefined); }
  // Seen from the front a fence is as flat as a door. What only lies flat, a trapdoor or snow, is carried like any block.
  const block = item.sculpt.block !== undefined, deep = long[2] > FLAT * Math.max(long[0], long[1]); if (block && deep) return whole("block", LIES.shows, EDGE / (2 * BLOCK_HALF));
  const shape = item.key in BLOCK ? BLOCKS[BLOCK[item.key]].shape : null, lump = (): Carry => whole("cup", LIES.stands, 0.082 / Math.max(long[0], long[2]));
  if (deep && !shape && !CARDS.has(item.key)) return lump();
  const rows = rowsOf(parts, lo, hi); if (!rows.length) return lump();
  const wide = Math.max(...rows.map((r) => r.to)) - Math.min(...rows.map((r) => r.from)), low = rows[0].y, tall = Math.max(rows[rows.length - 1].y - low, 0.01), within = ([across, up]: readonly [number, number]): number => Math.min(item.held.zoom, across / wide, up / tall);
  if (shape === "plant") {
    const size = within(PLANT), stalk = rows.filter((r) => r.y >= low + tall * 0.2 && r.y <= low + tall * 0.5).reduce<Row | null>((a, b) => (a && a.to - a.from <= b.to - b.from ? a : b), null);
    if (stalk && (stalk.to - stalk.from) * size <= STALK) return made("stems", LIES.faces, size, [(stalk.from + stalk.to) / 2, Math.min(stalk.y, low + FIST / size), mid[2]], 0, { stalk: (Math.min(stalk.to - stalk.from, long[2]) * size) / 2 });
  }
  // In its lower third, as one holds a book or a pane that one looks at.
  const aim = low + tall * 0.34, row = rows.reduce((a, b) => (Math.abs(b.y - aim) < Math.abs(a.y - aim) ? b : a));
  return made("plate", LIES.faces, within(shape && shape !== "plant" && shape !== "flat" ? LEAF : DRAWN), [(row.from + row.to) / 2, row.y, lo[2]], (row.to - row.from) / 2);
}

const all = new WeakMap<ItemModel, Carry>();
/** Null for what has a haft, a bail or a strap: those have grips of their own. */
export function carryOf(item: ItemModel): Carry | null {
  if (item.grip !== "palm") return null;
  let one = all.get(item); if (!one) all.set(item, (one = measured(item))); return one;
}
export const wayOf = (key: string | null | undefined): Way | null => (key && handleOf(key) === "thing" ? carryOf(itemModel(key))?.way ?? null : null);
/** As `handleOf`, for one's own hand in Real: there a sheaf and a flower are held by their stalks. */
export const takenBy = (key: string | null | undefined): ReturnType<typeof handleOf> => (wayOf(key) === "stems" ? "handle" : handleOf(key));

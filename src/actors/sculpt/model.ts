/** What a sculpt is: bones, and groups of primitives that share one material. */
import type { StyleId } from "../../contract";
import type { Tile } from "../../art/tiles/tile";
import type { FlatBox, Prim, V3 } from "./prims";

/** Order is the id used in vertex data: append only. `rough` and `metal` are the physical defaults. */
export const SUBSTANCES = [
  { id: "hide", rough: 0.72, metal: 0, sheen: 0.15 },
  { id: "cloth", rough: 0.92, metal: 0, sheen: 0.35 },
  { id: "fur", rough: 0.95, metal: 0, sheen: 0.6 },
  { id: "leather", rough: 0.66, metal: 0, sheen: 0.1 },
  { id: "wood", rough: 0.76, metal: 0, sheen: 0 },
  { id: "stone", rough: 0.95, metal: 0, sheen: 0 },
  { id: "metal", rough: 0.38, metal: 0.85, sheen: 0 },
  { id: "paper", rough: 0.86, metal: 0, sheen: 0.05 },
  { id: "ember", rough: 0.9, metal: 0, sheen: 0 },
  { id: "eye", rough: 0.12, metal: 0, sheen: 0 },
  { id: "leaf", rough: 0.68, metal: 0, sheen: 0.2 },
  { id: "veil", rough: 0.9, metal: 0, sheen: 0.5 },
  { id: "crystal", rough: 0.16, metal: 0, sheen: 0 },
  { id: "sand", rough: 0.98, metal: 0, sheen: 0 },
  { id: "straw", rough: 0.88, metal: 0, sheen: 0.1 },
] as const;
export type Substance = (typeof SUBSTANCES)[number]["id"];
export const substanceId = (s: Substance): number => SUBSTANCES.findIndex((x) => x.id === s);

export type Paint = string | ((x: number, y: number, z: number) => string);

/** A thin cloth surface. u runs across, v from the hanging edge to the hem. */
export interface Sheet {
  at(u: number, v: number): V3;
  nu: number; nv: number;
  /** [bone, second bone, share of the second]. */
  bones(u: number, v: number): readonly [number, number, number];
  thick: number;
  /** Closes on itself across u, so that only its hem is an edge. */
  round?: boolean;
  /** 1 solid, 0 gone. Smooth looks fade, blocky looks lose voxels. */
  opacity?(u: number, v: number): number;
  flutter?(u: number, v: number): number;
}

export interface Fur { length: number; width: number; count: number; /** 0 stands up, 1 lies along gravity. */ droop: number; tip: string }

export interface Group {
  name: string;
  color: Paint;
  sub: Substance;
  add: Prim[];
  /** Radius of the smooth join between primitives. 0 keeps hard joins. */
  blend?: number;
  cut?: Prim[];
  cutBlend?: number;
  /** Makes this group a raised skin on another group, kept only inside `add`. */
  on?: string;
  lift?: number;
  /** Use each primitive's own crisp mesh instead of one blended skin. */
  exact?: boolean;
  /** Share of the colour given off as light. */
  glow?: number;
  /** How strongly the actor's own dye tints this group, 0..1. */
  dye?: number;
  /** Colours of this group that the dye leaves as they are. A dye is a ratio, so it would turn cream into orange or grey. */
  undyed?: readonly string[];
  /** The shape of `add` as one solid, for a body that is cut into pieces only so that several bones can move it. */
  whole?(x: number, y: number, z: number): number;
  /** Smooth looks: how much of `dye` a place takes, 0..1. Lets a dyed skin run softly into one that takes none. */
  dyed?(x: number, y: number, z: number): number;
  /** Extra wind movement at a point, 0..1. */
  flutter?(x: number, y: number, z: number): number;
  /** Surface relief for the real look, in metres. */
  relief?(x: number, y: number, z: number): number;
  fur?: Fur;
  sheets?: Sheet[];
  /** Colour of the back of a sheet. */
  lining?: string;
  /** Draw in the translucent pass. */
  veil?: boolean;
  /** False leaves out the brass where this group meets another in the toon look. */
  wire?: boolean;
  looks?: readonly StyleId[];
  /** Small trimmings that the lightest mesh leaves out: from that far they are less than a pixel. "close" ones show in the fullest mesh alone. */
  near?: boolean | "close";
  /** Pixel look: false skips the group, a list replaces the automatic boxes. */
  px?: false | readonly FlatBox[];
  /** Only from a few steps away on, in place of a group that is `near: "close"`. */
  far?: boolean;
  /** Mesh cell multiplier for smooth looks; above 1 is coarser. */
  coarse?: number;
  /** Half the thickness of the thinnest place of a solid that is thick elsewhere. Far meshes use no cells much wider than that. */
  thin?: number;
  /** Width of the bend zone between bones. */
  soft?: number;
}

export interface BoneDef { name: string; parent: number; at: V3 }
export interface Rig<K extends string = string> { bones: BoneDef[]; b: Record<K, number> }

/** Bones by name, parents first. Positions are absolute in rest pose; rest rotations are always zero. */
export function defineRig<K extends string>(spec: Record<K, readonly [NoInfer<K> | null, V3]>): Rig<K> {
  const names = Object.keys(spec) as K[];
  const b = {} as Record<K, number>;
  const bones = names.map((name, i): BoneDef => {
    b[name] = i;
    const [parent, at] = spec[name];
    const p = parent === null ? -1 : b[parent];
    if (p === undefined) throw new Error(`bone ${name} is listed before its parent`);
    return { name, parent: p, at };
  });
  return { bones, b };
}

/** A drawing of 16 x 16 as a solid thing. */
export interface IconCut {
  tile(): Tile;
  /** Size of a texel in metres. */
  texel: number;
  /** The place of the drawing that lies at the origin, in texels from its left lower corner. */
  at: readonly [number, number];
  /** "haft": the diagonal of the drawing becomes +Y and its upper left side +Z. "shaft": the diagonal becomes +Z. "side": right becomes +Z. "front": as it is drawn, looking along +Z. */
  turn: "haft" | "shaft" | "side" | "front";
  /** Texels it is thick. */
  thick: number;
  /** Toon: the painting of its own that it is cut out of there (src/art/styles/toon-things.ts), the size of a texel for the smaller hands of that look, how much of its painted depth it has, where it is held, and how far it is turned about its upright axis. */
  painted?: { name: string; texel: number; deep: number; at: readonly [number, number]; yaw: number };
  /** Share of the second bone, for a string that is drawn. Counted from the lower left corner of the drawing. */
  pull?(x: number, y: number): number;
}

export interface Sculpt {
  key: string;
  bones: BoneDef[];
  groups: Group[];
  /** Voxel size of the voxel look, in metres. */
  voxel: number;
  /** Voxel look: blades and shafts on the middle line are one cube thick. The thing then stands half a cube off its place, which nobody sees. */
  slim?: boolean;
  /** Mesh cell of the real look; the toon look uses a larger one. */
  cell: number;
  /** Size of one flat texel in the pixel look. */
  texel?: number;
  /** Rough radius, for occlusion reach and seam width. */
  scale: number;
  /** Block whose own pictures this shows (see mesh/pattern.ts). The groups then only give its size and substance. */
  block?: string;
  /** Pixel look: a drawing cut out one texel thick, in place of the groups (see mesh/icon.ts). Groups for that look alone come on top. */
  icon?: IconCut;
}

/** Small repeatable noise for sculpting. Visual only, never used by the simulation. */
export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x - ix), fy = s(y - iy), fz = s(z - iz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (dy: number, dz: number) => l(hash3(ix, iy + dy, iz + dz), hash3(ix + 1, iy + dy, iz + dz), fx);
  return l(l(row(0, 0), row(1, 0), fy), l(row(0, 1), row(1, 1), fy), fz);
}

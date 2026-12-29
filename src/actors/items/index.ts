/** Item key to model. Models are made on first use and kept. */
import { toneOf } from "../../art/icons/skins";
import { formOf, nameOfThing } from "../../art/icons/forms";
import { tileOf } from "../../art/tiles";
import { bow as bowTile, itemTile } from "../../art/tiles/items";
import { blank, type Tile } from "../../art/tiles/tile";
import { thingOf } from "../../art/styles/toon-things";
import { BLOCK, BLOCKS, type BlockDef } from "../../content/blocks";
import { itemDef, type TierKey, type ToolKind } from "../../content/items";
import type { Group, IconCut, Sculpt, Substance } from "../sculpt/model";
import { ball, ring, slab, type V3 } from "../sculpt/prims";
import { puff } from "../sculpt/puff";
import { BLOCK_HALF, boxesOf, SQUARES } from "../mesh/pattern";
import { GOODS } from "./goods";
import * as T from "./tools";

/** A fist around a haft, the open palm under a handful, a fist around a handle that the thing hangs from, or a forearm behind a shield. */
export type ItemGrip = "tool" | "palm" | "hang" | "arm";
export interface ItemModel {
  key: string; sculpt: Sculpt; grip: ItemGrip;
  /** Size on the ground, the middle of the thing, about which it turns there, and how it is set up. */
  drop: { zoom: number; mid: V3; turn: V3 };
  /** Shift, turn and size in a hand, and the point of the thing that touches the hand. */
  held: { at: V3; turn: V3; zoom: number; foot: V3 };
}
const ONE = [{ name: "item", parent: -1, at: [0, 0, 0] as const }];
/** A texel of a drawing in the hand is as large as one on the arm that holds it; small things are half as large. */
const TEXEL = 0.054, SMALL = 0.0265;
const SUB: Record<BlockDef["family"], Substance> = { earth: "sand", sand: "sand", rock: "stone", wood: "wood", leaf: "leaf", plant: "leaf", seam: "stone", glass: "crystal", cloth: "cloth", metal: "metal", liquid: "crystal" };
/** What a thing without a shape of its own is made of, and its belly in metres. */
const CUT: readonly (readonly [RegExp, Substance, number])[] = [[/ingot|helmet|chestplate|leggings|boots/, "metal", 0.05], [/^leather/, "leather", 0.05], [/beef|pork|mutton|chicken/, "hide", 0.055], [/feather|paper/, "paper", 0.012], [/string|wheat|seeds/, "straw", 0.03], [/sugar|gunpowder/, "sand", 0.06], [/flint/, "stone", 0.045], [/berries|pie/, "hide", 0.05], [/veil/, "cloth", 0.03]];

/** A thing cut out of its drawing with a round rim. Voxel builds it from cubes, as wide as the drawing has texels. */
function cutout(tile: Tile, sub: Substance, wide: number, thick: number, glow = 0): Group[] {
  const p = puff(tile, wide, thick);
  return [{ name: "thing", color: (x, y) => p.color(x, y), sub, add: [p.prim], glow }];
}
/** Shown for a key this build does not know: a tied bundle. */
const bundle = (): Group[] => [{ name: "bundle", color: "#8a7a62", sub: "cloth", blend: 0.02, add: [ball(0, [0, 0.07, 0], [0.085, 0.07, 0.085]), ball(0, [0, 0.145, 0], [0.03, 0.03, 0.03])] }];
const hexOf = (t: Tile, by = 1): string => `#${toneOf(t).map((c) => Math.round(c * by).toString(16).padStart(2, "0")).join("")}`;
/** Things of wood and iron that are no blocks when they are carried, and see-through panes. */
function flatBlock(def: BlockDef, tile: Tile): Group[] {
  const H = BLOCK_HALF, box = (x: number, y: number, hx: number, hy: number, hz: number, z = 0) => slab(0, [x, y + H, z], [hx, hy, hz], 0.004);
  const bars = (name: string, color: string, sub: Substance, add: Group["add"]): Group => ({ name, color, sub, exact: true, add });
  if (def.shape === "door") { const tone = hexOf(tile); return [bars("leaf", tone, "wood", [slab(0, [0, 0.2, 0], [0.1, 0.2, 0.016], 0.004)]), bars("panels", hexOf(tile, 0.72), "wood", [0.07, 0.17].flatMap((y) => [-0.045, 0.045].map((x) => slab(0, [x, y, 0], [0.032, 0.036, 0.0185], 0.003)))),
    // The light is high up, or one would take the door for one that stands on its head.
    def.key.startsWith("spruce") ? bars("straps", "#4a4d54", "metal", [0.29, 0.335].map((y) => slab(0, [-0.02, y, 0], [0.08, 0.009, 0.0215], 0.002))) : { ...bars("light", "#bfdde6", "crystal", [-0.036, 0.036].map((x) => slab(0, [x, 0.3, 0], [0.028, 0.045, 0.0185], 0.003))), glow: 0.06 }, bars("rails", hexOf(tile), "wood", [0.12, 0.225, 0.375].map((y) => slab(0, [0, y, 0], [0.1, 0.011, 0.021], 0.003))), bars("knob", "#6d6f74", "metal", [ball(0, [0.075, 0.2, 0.024], 0.011)])]; }
  if (def.key === "ladder") return [bars("rails", "#8a6a3a", "wood", [-0.085, 0.085].map((x) => box(x, 0, 0.014, H, 0.012))), bars("rungs", "#a27f49", "wood", [-0.085, -0.028, 0.028, 0.085].map((y) => box(0, y, 0.105, 0.0105, 0.009, 0.012)))];
  if (def.key === "iron_bars") return [bars("bars", "#8b8f97", "metal", [-0.09, -0.03, 0.03, 0.09].map((x) => box(x, 0, 0.009, H, 0.009))), bars("cross", "#73777f", "metal", [0.009 - H, H - 0.009].map((y) => box(0, y, H, 0.009, 0.007)))];
  if (def.shape === "pane") return [{ name: "glass", color: "#cfe6ee", sub: "crystal", exact: true, glow: 0.06, add: [box(0, 0, H * 0.92, H * 0.92, 0.008)] }, bars("frame", "#9fbecb", "crystal", [box(-H * 0.94, 0, 0.01, H, 0.012), box(H * 0.94, 0, 0.01, H, 0.012), box(0, H * 0.94, H, 0.01, 0.012), box(0, -H * 0.94, H, 0.01, 0.012)])];
  return cutout(tile, SUB[def.family], 0.34, def.key === "lily_pad" ? 0.016 : 0.022, def.key === "glow_crystal" ? 0.5 : 0);
}

const toolGroups = (kind: ToolKind, made: TierKey | null): Group[] => {
  if (kind in T.TIERED) return T.tiered(kind as keyof typeof T.TIERED, made ?? "wood");
  switch (kind) { case "bow": return T.bow(); case "shield": return T.shield(); case "shears": return T.shears(); case "flint_and_steel": return T.flintAndSteel(); case "grapple": return T.grapple(); case "rod": return T.rod(); default: return T.glider(); }
};
const cut = (tile: () => Tile, turn: IconCut["turn"], at: readonly [number, number], texel = TEXEL, thick = 1): IconCut => ({ tile, turn, at, texel, thick });
/** Where each drawing is taken hold of. */
const GRASP: Partial<Record<ToolKind, readonly [number, number]>> = { rod: [3.5, 3.5], sword: [3.4, 3.4], shovel: [5.2, 5.2], hoe: [4.6, 4.6], pickaxe: [4.4, 4.4], axe: [4.4, 4.4], grapple: [7, 6], glider: [8, 5], shears: [4, 4], flint_and_steel: [7, 6] };
/** Goods by a handle: they lie in the fist like a tool, and their drawings run up a diagonal. */
const SHAFTS: Readonly<Record<string, readonly [number, number]>> = { stick: [6, 6], bone: [5, 5], arrow: [7.5, 8.5], glow_arrow: [7.5, 8.5] };
/**
 * Toon: a texel of a painted thing in the hand, and how much of its painted depth it has. Its people have slim arms and small
 * fists, where Pixel holds a texel as large as one of its sleeves. What lies on a palm is about 25 cm across.
 */
const TOON: Readonly<Record<string, readonly [texel: number, deep: number, at?: readonly [number, number], yaw?: number]>> = {
  rod: [0.047, 0.8], pickaxe: [0.031, 0.85], axe: [0.031, 0.85], shovel: [0.031, 0.85], hoe: [0.031, 0.85], sword: [0.033, 0.8], bow: [0.0575, 0.7], shield: [0.048, 0.6], glider: [0.045, 1], grapple: [0.029, 1], shears: [0.027, 1], flint_and_steel: [0.024, 1],
  carrot: [0.0138, 1, [2.6, 2.1], 0.14], roast_carrot: [0.0138, 1, [2.6, 2.1], 0.14],
  torch: [0.028, 1], stick: [0.03, 0.9], bone: [0.027, 1], arrow: [0.032, 0.9, [8, 8]],
  // These hang from the fist by the ring and by the bail. A fist turns what hangs from it sideways, so they are painted on the side that then looks at the eye.
  lantern: [0.022, 1, [8, 3.4], 1.85], bucket: [0.024, 0.9, [8, 3], 1.85],
};
const toonSize = (kind: string, block: boolean, cut: IconCut): Omit<NonNullable<IconCut["painted"]>, "name"> => { const [texel, deep, at = cut.at, yaw = 0] = TOON[kind] ?? [cut.texel * (block ? 0.88 : 0.8), 1]; return { texel, deep, at, yaw }; };
const cache = new Map<string, ItemModel>();
const wing = (): ItemModel => ({ key: "wing", grip: "tool", sculpt: { key: "item:wing", bones: ONE, groups: T.wing(), voxel: 1 / 24, cell: 0.02, texel: 1 / 16, scale: 0.6 }, drop: { zoom: 1, mid: [0, 0, 0], turn: [0, 0, 0] }, held: { at: [0, 0, 0], turn: [0, 0, 0], zoom: 1, foot: [0, 0, 0] } });

function make(key: string): ItemModel {
  if (key === "wing") return wing();
  const def = itemDef(key), tool = def?.tool, block = !tool && key in BLOCK && !GOODS[key] ? BLOCKS[BLOCK[key]] : undefined, tile = itemTile(key);
  const drawing = nameOfThing(key, block);
  const model = (grip: ItemGrip, groups: Group[], held: Partial<ItemModel["held"]>, drop: ItemModel["drop"], more: Partial<Sculpt> = {}): ItemModel =>
    ({ key, grip, sculpt: { key: `item:${key}`, bones: ONE, groups, voxel: 1 / 64, cell: 0.0095, texel: 1 / 16, scale: 0.25, ...more, icon: more.icon && { ...more.icon, painted: { name: drawing, ...toonSize(tool?.kind ?? (key.endsWith("arrow") ? "arrow" : key.endsWith("bucket") ? "bucket" : key), !!block, more.icon) } } }, held: { at: [0, 0, 0], turn: [0, 0, 0], zoom: 1, foot: [0, 0, 0], ...held }, drop });
  /** Tools are flat from side to side. On the ground they turn that side to whoever comes, and lean as in their drawing. */
  const BROAD = Math.PI / 2, leans: V3 = [Math.PI / 4, BROAD, 0];
  if (tool?.kind === "bow") return model("tool", T.bow(), {}, { zoom: 0.6, mid: [0, 0, -0.05], turn: [0, BROAD, 0] }, { bones: T.BOW_BONES, voxel: 1 / 56, slim: true, scale: 0.4, icon: { ...cut(() => bowTile(0), "side", [12, 8.5], 0.0575), pull: (x, y) => (x > 7.01 || x < 6 ? 0 : Math.max(0, 1 - Math.abs(y - 8) / 5)) } });
  if (tool?.kind === "shield") return model("arm", T.shield(), { at: [0, 0, 0.055] }, { zoom: 0.62, mid: [0, 0, 0], turn: [0, 0, 0] }, { voxel: 1 / 40, scale: 0.4, cell: 0.012, icon: cut(() => tile!, "front", [8, 8.5], 0.054) });
  if (tool) {
    const { kind, made } = tool, small = kind === "shears" || kind === "flint_and_steel" || kind === "grapple";
    return model(kind === "flint_and_steel" ? "palm" : "tool", toolGroups(kind, made), kind === "flint_and_steel" ? { zoom: 0.8 } : {}, { zoom: small ? 0.95 : 0.62, mid: [0, small ? 0.1 : kind === "sword" ? 0.36 : 0.22, 0.02], turn: small ? [0, BROAD, 0] : leans },
      { voxel: kind in T.TIERED || kind === "rod" ? 1 / 72 : 1 / 48, slim: true, scale: 0.4, icon: tile ? cut(() => tile, kind === "flint_and_steel" || kind === "glider" ? "front" : "haft", GRASP[kind] ?? [4, 4], kind === "shears" || kind === "flint_and_steel" ? SMALL * 1.3 : kind === "grapple" ? 0.034 : kind === "rod" ? 0.05 : TEXEL) : undefined });
  }
  if ((key === "carrot" || key === "roast_carrot") && tile) return model("tool", GOODS[key](),
    { zoom: 1.01, foot: [0, 0.069, 0], turn: [0.046, 0, 0.08] },
    { zoom: 1.18, mid: [0, key === "carrot" ? 0.155 : 0.11, 0], turn: [0, 0, -0.57] },
    { voxel: 1 / 96, cell: 0.007, icon: cut(() => tile, "haft", [2.3, 2.3], 0.020) });
  if (key === "wheat" && tile) return model("palm", GOODS.wheat(), { zoom: 0.96, at: [0.028, 0, 0], foot: [0, 0.009, 0], turn: [0, -0.2, -0.018] },
    { zoom: 1.08, mid: [0, 0.11, 0], turn: [0, 0, 0] }, { voxel: 1 / 88, cell: 0.007, icon: cut(() => tile, "front", [8, 4.5], SMALL) });
  if (key === "torch") return model("tool", T.torch(), {}, { zoom: 0.8, mid: [0, 0.1, 0], turn: [0, 0, 0] }, { voxel: 1 / 48, icon: cut(() => tileOf("torch"), "front", [8, 3.2], 0.048, 2) });
  if (key in SHAFTS && GOODS[key]) {
    const arrow = key.endsWith("arrow");
    return model("tool", GOODS[key](), arrow ? { turn: [-Math.PI / 2, 0, 0], zoom: 0.9 } : {}, { zoom: 0.8, mid: arrow ? [0, 0, 0] : [0, 0.1, 0], turn: arrow ? [-Math.PI / 4, BROAD, 0] : leans }, { voxel: 1 / 56, slim: true, icon: { ...cut(() => tile!, arrow ? "shaft" : "haft", SHAFTS[key], arrow ? 0.044 : 0.036) } });
  }
  const boxes = block ? boxesOf(key) : null;
  if (block && boxes && block.key !== "lantern") {
    const [w, h] = [Math.max(...boxes.map((b) => b.at[3])) / 16, Math.max(...boxes.map((b) => b.at[4])) / 16];
    const groups: Group[] = [{ name: "block", color: "#808080", sub: SUB[block.family], add: [slab(0, [0, BLOCK_HALF * h, 0], [BLOCK_HALF * w, BLOCK_HALF * h, BLOCK_HALF], 0.01)] }];
    return model("palm", groups, { zoom: 1.3, at: [0, 0, 0.05] }, { zoom: 1.1, mid: [0, BLOCK_HALF * h, 0], turn: [0, 0, 0] }, { block: key, voxel: (BLOCK_HALF * 2) / SQUARES[0], ...(tile && thingOf(key) ? { icon: cut(() => tile, "front", [8, 1.2], SMALL * 1.1) } : {}) });
  }
  if (block) {
    const card = formOf(block), drawn = "card" in card ? tileOf(card.card[card.card.length - 1].tile) : null, hangs = block.key === "lantern";
    const picture = hangs ? tileOf("lantern") : block.shape === "door" && "card" in card ? wholeDoor(tileOf(card.card[0].tile), tileOf(card.card[1].tile)) : drawn ?? tileOf("dirt"), wide = SMALL * 16 * (block.shape === "door" ? 1.1 : 1);
    return model(hangs ? "hang" : "palm", hangs ? lantern() : flatBlock(block, picture), hangs ? { foot: [0, 0.255, 0] } : {}, { zoom: 1.15, mid: [0, 0.12, 0], turn: [0, 0, 0] }, { icon: cut(() => picture, "front", [8, hangs ? 0 : 0.2], hangs ? 0.028 : wide / 16, hangs ? 6 : 1) });
  }
  const own = GOODS[key]?.(), [, sub, thick] = CUT.find(([r]) => r.test(key)) ?? [null, "hide" as Substance, 0.045];
  const hangs = key.endsWith("bucket"), groups = own ?? (tile ? cutout(tile, key.startsWith("leather") ? "leather" : sub, SMALL * 16, thick, 0) : bundle());
  return model(hangs ? "hang" : "palm", groups, hangs ? { foot: [0, 0.268, 0] } : { zoom: own ? 0.95 : 0.85 }, { zoom: own ? 1.45 : 1.1, mid: [0, own ? 0.06 : 0.19, 0], turn: [0, 0, 0] }, tile ? { icon: cut(() => tile, "front", hangs ? [8, 12.5] : [8, 2.5], SMALL) } : {});
}
/** Both leaves of a door on one drawing: every second texel of them, with all four edges. */
function wholeDoor(top: Tile, foot: Tile): Tile {
  const out = blank(), pick = (n: number): number => (n < 4 ? n * 2 : n * 2 + 1);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const t = y < 8 ? top : foot, from = pick(y % 8) * 16 + pick(x), to = y * 16 + x + 4;
    for (let c = 0; c < 3; c++) out.rgb[to * 3 + c] = t.rgb[from * 3 + c];
    out.alpha[to] = t.alpha[from]; out.glow[to] = t.glow[from]; out.high[to] = t.high[from];
  }
  return out;
}
/** An iron cage around a flame, on a ring. */
function lantern(): Group[] {
  const p = (name: string, color: string, sub: Substance, add: Group["add"], glow = 0): Group => ({ name, color, sub, add, exact: true, glow });
  return [p("light", "#ffd46a", "ember", [slab(0, [0, 0.09, 0], [0.036, 0.05, 0.036], 0.02)], 1), p("caps", "#4a4d54", "metal", [slab(0, [0, 0.013, 0], [0.058, 0.013, 0.058], 0.004), slab(0, [0, 0.16, 0], [0.058, 0.012, 0.058], 0.004), slab(0, [0, 0.182, 0], [0.036, 0.012, 0.036], 0.004)]),
    p("posts", "#565a63", "metal", [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => slab(0, [x * 0.049, 0.087, z * 0.049], [0.0065, 0.065, 0.0065], 0.002))), p("ring", "#7b7f88", "metal", [ringAt(0.224)])];
}
const ringAt = (y: number) => ring(0, [0, y, 0], 0.028, 0.0055, [90, 0, 0]);
export function itemModel(key: string): ItemModel {
  let m = cache.get(key);
  if (!m) cache.set(key, (m = make(key)));
  return m;
}

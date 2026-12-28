/**
 * Enamel colours. Every drawing of src/art/tiles is either one pour of coloured glass with drawn marks in it, or a picture
 * of its own (pictures.ts). A pour has the three flat steps the light ramp can choose from (deep, mid, light) plus one
 * accent used for inlays such as crystals.
 *
 * The steps are hand picked instead of derived, because a pour that only gets darker turns to mud. Greens fall toward
 * blue, earths toward plum, sands toward terracotta and stone toward ink. The hues are those of the drawings: green
 * grass on brown ground, grey stone, tan sand. A player who switches looks knows every block again.
 */
import { CRYSTAL_GLOW } from "../../../art/bible";
import type { MarkName } from "./marks";

/** How a drawing is painted: a pour with marks, the leaves of a crown, or a picture. */
export const CUT = { solid: 0, foliage: 1, drawn: 2 } as const;

export interface Pour {
  light: string; mid: string; deep: string;
  accent?: string;
  mark?: MarkName;
  /** 0 matte fired clay, 1 wet-looking glaze. */
  gloss?: number;
  /** 0..1, how strongly the accent and the light step shine by themselves. */
  glow?: number;
  cut?: number;
  /**
   * Two pigments for the wide pools of tone that cross many blocks, given as they look in full light. The first lies on
   * top. Without them a pool is only a little deeper, or takes the accent.
   */
  wash?: [string, string];
}
/** `flat`: what differs on tops and undersides. */
export interface TilePour extends Pour { flat?: Partial<Pour> }

export const BRASS = { light: "#EFCB84", mid: "#BD8A3E", deep: "#6B4524" };

const stone: Pour = { light: "#A9ACAE", mid: "#7B7E83", deep: "#484B54", accent: "#8D9092", mark: "cells", gloss: 0.4 };
/**
 * Bare ground is brown with darker and lighter courses let into it, beds of pale pebbles and, under turf, root threads.
 * The bare block, the side of every turf and the step below it share these, so a hillside reads as one cut through the land.
 */
export const LOAM: Pour = { light: "#A97F56", mid: "#7F5938", deep: "#4A3226", accent: "#93693F", mark: "loam", gloss: 0.25 };
export const SLATE: Pour = { light: "#8A6C50", mid: "#654A34", deep: "#3D2A24" };
export const RUST: Pour = { light: "#C0905A", mid: "#94663A", deep: "#573824" };
export const PALE: Pour = { light: "#D6C4A4", mid: "#AC987A", deep: "#6C5C4C" };

const ore = (accent: string, mark: MarkName, glow = 0): TilePour => ({ ...stone, mark, accent, glow });
const glowing = (key: keyof typeof CRYSTAL_GLOW, mark: MarkName): TilePour => ore(CRYSTAL_GLOW[key].color.toUpperCase(), mark, CRYSTAL_GLOW[key].strength * 0.7);
/** The side of a block with a cover on it: a plaited lip over bare ground, see `ground` in terrain.ts. */
const lip = (light: string, mid: string, deep: string, gloss: number): TilePour => ({ light, mid, deep, gloss, mark: "sod" });

/** The drawings that are painted as pours. Everything else keeps its own picture. */
export const POURS: Readonly<Record<string, TilePour>> = {
  // Ground
  dirt: { ...LOAM, flat: { mark: "grain" } },
  coarse_dirt: { light: "#A58562", mid: "#795B40", deep: "#483428", accent: "#B7AA94", mark: "grain", gloss: 0.15 },
  grass_top: { light: "#87BC50", mid: "#508E45", deep: "#235445", accent: "#F8E685", mark: "cushion", gloss: 0.26, wash: ["#AED65F", "#56AA64"] },
  grass_side: lip("#76B14F", "#438543", "#215443", 0.3),
  litter_top: { light: "#A2784A", mid: "#765233", deep: "#443022", accent: "#C68F4A", mark: "leaf", gloss: 0.2, wash: ["#B4824A", "#8E7442"] },
  litter_side: lip("#9A7044", "#6E4B2D", "#402C1F", 0.2),
  snow: { light: "#F6FAFD", mid: "#CDDDEA", deep: "#7C98BA", accent: "#FFFFFF", mark: "plain", gloss: 0.6, wash: ["#E6F0F8", "#EEF4F8"], flat: { mark: "frost" } },
  snowy_side: lip("#F2F7FB", "#C9DAE8", "#7893B4", 0.6),
  sand: { light: "#EEDCAE", mid: "#D5BC86", deep: "#997C55", accent: "#F0E0B4", mark: "ripple", gloss: 0.2 },
  red_sand: { light: "#D98849", mid: "#B76331", deep: "#713A24", accent: "#E29C5E", mark: "ripple", gloss: 0.2 },
  clay: { light: "#B9C1CC", mid: "#9099A7", deep: "#596374", mark: "plain", gloss: 0.6 },
  mud: { light: "#7C6351", mid: "#58453B", deep: "#352B2A", mark: "plain", gloss: 0.8 },
  // Rock
  stone,
  granite: { light: "#C4917A", mid: "#9A6A56", deep: "#5D3D38", accent: "#A97763", mark: "cells", gloss: 0.4 },
  diorite: { light: "#ECEDEF", mid: "#C0C2C7", deep: "#777A86", accent: "#D6D8DC", mark: "speckle", gloss: 0.45 },
  andesite: { light: "#A3A9A3", mid: "#787E7A", deep: "#464C4F", accent: "#8A908A", mark: "strata", gloss: 0.4, flat: { mark: "cells" } },
  limestone: { light: "#EDE4CC", mid: "#C9BD9F", deep: "#82786A", accent: "#DDD0B2", mark: "strata", gloss: 0.3, flat: { mark: "speckle" } },
  dark_stone: { light: "#6C6F7A", mid: "#494C57", deep: "#292B36", accent: "#565966", mark: "cells", gloss: 0.45 },
  obsidian: { light: "#56427E", mid: "#2D2248", deep: "#150F26", accent: "#6E54A0", mark: "cells", gloss: 1 },
  bedrock: { light: "#77777A", mid: "#434347", deep: "#1E1E23", accent: "#5A5A5E", mark: "cells", gloss: 0.2 },
  sandstone: { light: "#EAD6A2", mid: "#CBB07A", deep: "#8C744E", mark: "strata", gloss: 0.3 },
  sandstone_top: { light: "#EBD8A6", mid: "#CEB480", deep: "#8F7751", mark: "plain", gloss: 0.3 },
  sandstone_foot: { light: "#E2CC96", mid: "#C2A671", deep: "#846B48", mark: "plain", gloss: 0.3 },
  red_sandstone: { light: "#D1844C", mid: "#AA6034", deep: "#673824", mark: "strata", gloss: 0.3 },
  red_sandstone_top: { light: "#D3884F", mid: "#AE6538", deep: "#6A3B26", mark: "plain", gloss: 0.3 },
  red_sandstone_foot: { light: "#C97C46", mid: "#A15930", deep: "#613421", mark: "plain", gloss: 0.3 },
  // Seams: each mineral is set into the stone in a shape of its own.
  coal_ore: ore("#23262D", "beds"),
  iron_ore: ore("#E0B08C", "crystal"),
  copper_ore: ore("#DD8150", "branches"),
  gold_ore: ore("#FFD248", "crystal"),
  diamond_ore: glowing("diamond_ore", "blades"),
  umbrite_ore: glowing("umbrite_ore", "folds"),
  // Woods. Birch keeps its picture: white bark with dark flecks is what everybody knows it by.
  oak_bark: { light: "#8F6E49", mid: "#664A30", deep: "#3B2A21", mark: "fibre", gloss: 0.25 },
  oak_rings: { light: "#D3AF78", mid: "#AA8554", deep: "#674C33", mark: "rings", gloss: 0.35 },
  oak_leaves: { light: "#7DBB42", mid: "#4D8B32", deep: "#244F2B", mark: "leaf", gloss: 0.5, cut: CUT.foliage },
  oak_planks: { light: "#DBB57A", mid: "#B28A55", deep: "#6F5133", mark: "boards", gloss: 0.4 },
  birch_rings: { light: "#E8DAAE", mid: "#CCB984", deep: "#8A7A55", mark: "rings", gloss: 0.35 },
  birch_leaves: { light: "#A8CB56", mid: "#749E40", deep: "#3C6034", mark: "leaf", gloss: 0.5, cut: CUT.foliage },
  birch_planks: { light: "#EDDDB0", mid: "#D0BA84", deep: "#8C7A55", mark: "boards", gloss: 0.4 },
  spruce_bark: { light: "#6C4F38", mid: "#4A3425", deep: "#291D1A", mark: "fibre", gloss: 0.25 },
  spruce_rings: { light: "#B78E60", mid: "#896542", deep: "#523B2A", mark: "rings", gloss: 0.35 },
  spruce_leaves: { light: "#5C9168", mid: "#38694C", deep: "#1B3E36", mark: "needle", gloss: 0.5, cut: CUT.foliage },
  spruce_planks: { light: "#A67C51", mid: "#7A5738", deep: "#463122", mark: "boards", gloss: 0.4 },
  thatch: { light: "#CDBE8E", mid: "#A8986A", deep: "#6B5E40", accent: "#6E5633", wash: ["#CDBE8E", "#BBAB7C"], mark: "courses", gloss: 0.15 },
  // Panes
  glass: { light: "#E2F3F6", mid: "#B6DEE8", deep: "#6FA3B4", mark: "plain", gloss: 1 },
  glass_edge: { light: "#E2F3F6", mid: "#B6DEE8", deep: "#6FA3B4", mark: "plain", gloss: 1 },
  amber_glass: { light: "#FFD27A", mid: "#EBA040", deep: "#A9612B", mark: "plain", gloss: 1 },
  ice: { light: "#D6ECFC", mid: "#9FCDEF", deep: "#5E92C2", mark: "plain", gloss: 1 },
  // Liquids: only used where a liquid shows up outside the water material (particles, held buckets).
  water: { light: "#74BCE8", mid: "#2F7FC6", deep: "#184F8C", mark: "plain", gloss: 1 },
  water_flow: { light: "#74BCE8", mid: "#2F7FC6", deep: "#184F8C", mark: "plain", gloss: 1 },
  lava: { light: "#FFD667", mid: "#F5832A", deep: "#B93A16", mark: "plain", glow: 1 },
  lava_flow: { light: "#FFD667", mid: "#F5832A", deep: "#B93A16", mark: "plain", glow: 1 },
  glowspring: { light: "#C9FFE3", mid: "#5FE0BE", deep: "#1C9C93", mark: "plain", glow: 0.9, gloss: 1 },
};

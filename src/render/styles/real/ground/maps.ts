/**
 * Which photo material lies on which matter, and how. The pictures and their numbers come from `stuff.ts`.
 *
 * A matter names the layers it would like, best first. The first one that exists is taken, and when it is a stand-in it is
 * tinted so that the mean colour comes out as measured on the real thing (`mean`, linear albedo). So a new layer in
 * `stuff-table.ts` is used at once, without a change here.
 */
import * as THREE from "three/webgpu";
import { MATTERS, WALL, type MatterName } from "../../../../world/matter";
import { TILES, type Stuff, type TileFacts, type TileName } from "../stuff";

type Colour = readonly [number, number, number];
interface Lay {
  /** Layers by wish. */
  tiles: readonly string[];
  /** The first wish shows what only a level place has, as ripples of blown sand. On walls lies the second one, in the colour of the first. */
  flat?: boolean;
  /** Mean albedo. For a stand-in always, for the first wish only with `paint`. */
  mean: Colour; paint?: boolean;
  /** Metres of the picture, when it lies at another size than it was taken. */
  span?: number;
  /** How deep the relief reads. */
  relief?: number;
  /** Least roughness of the ground as a whole. A single blade or leaf is smoother, but nobody lies on one. */
  dull: number;
  /** How readily it creeps over its neighbours, -1 to 1. */
  creep?: number; moss?: number;
  /** Light and dark beds that run through it, 0 to 1. */
  beds?: number;
  /** Each cube shows its own piece of the picture while the ground is cut into blocks. */
  own?: number;
  /** How much its colour changes over tens of metres, which hides the repeat: factors between the two ends. */
  vary?: readonly [Colour, Colour];
  /** What light and dust make of its relief. Left out where the picture alone says enough. */
  cut?: Cut;
}
/**
 * `broad`: how far its large shapes, a hand wide, lean to the light beyond what the grain of the picture shows. `hollow`: how dark and dusty its depths are.
 * `polish`: how much smoother its ridges are than the rest. `grain`: how much finer grain shows at arm's length.
 */
interface Cut { broad: number; hollow: number; polish: number; grain: number }
const ROCK = { dull: 0.72, creep: -0.4, own: 1, cut: { broad: 0.9, hollow: 0.85, polish: 0.12, grain: 0.5 } } as const;
/** Rock of grown crystals: less broken, with a gleam on what stands out. */
const CRYSTALLINE: Cut = { broad: 0.6, hollow: 0.6, polish: 0.17, grain: 0.6 };
/** Beds of sand: dull all over. */
const BEDDED: Cut = { broad: 0.85, hollow: 0.7, polish: 0.04, grain: 0.55 };
const EARTH: Cut = { broad: 0.5, hollow: 0.7, polish: 0, grain: 0 };
const BARK: Cut = { broad: 0.5, hollow: 1.1, polish: 0.04, grain: 0.35 };
const WARM_ROCK: Lay["vary"] = [[0.76, 0.75, 0.74], [1.24, 1.17, 1.06]];
/** Old snow: brighter and less blue than its photo, but fresh snow would leave no room for its own light and shade. `shade.ts` melts bowls into it. */
const OLD_SNOW: Colour = [0.76, 0.785, 0.82];
const LAY: Record<MatterName, Lay> = {
  none: { tiles: ["stone"], mean: [0.2, 0.2, 0.19], dull: 0.8 },
  grass: { tiles: ["grass_top"], mean: [0.08, 0.095, 0.034], dull: 0.93, creep: 0.5 }, dry_grass: { tiles: ["grass_top"], paint: true, mean: [0.17, 0.14, 0.068], dull: 0.93, creep: 0.4 }, snowy_grass: { tiles: ["snow", "sand"], paint: true, mean: OLD_SNOW, relief: 0.6, dull: 0.7, creep: 0.6 },
  dirt: { tiles: ["dirt"], mean: [0.118, 0.083, 0.054], dull: 0.86, moss: 0.25, vary: [[0.8, 0.78, 0.76], [1.2, 1.14, 1.06]], cut: EARTH }, coarse_dirt: { tiles: ["coarse_dirt", "dirt"], mean: [0.18, 0.137, 0.094], dull: 0.86, moss: 0.1, creep: -0.4, cut: EARTH }, forest_floor: { tiles: ["forest_floor", "dirt"], mean: [0.095, 0.064, 0.04], dull: 0.88, creep: 0.2, moss: 0.3, cut: EARTH },
  mud: { tiles: ["mud", "dirt"], mean: [0.052, 0.04, 0.029], dull: 0.05, relief: 0.7, creep: 0.1, vary: [[0.7, 0.72, 0.74], [1.5, 1.38, 1.2]] }, clay: { tiles: ["clay", "sand"], mean: [0.235, 0.21, 0.18], dull: 0.6, relief: 0.6, creep: -0.1, vary: [[0.82, 0.88, 0.95], [1.3, 1.14, 0.94]] },
  sand: { tiles: ["sand"], mean: [0.39, 0.318, 0.218], dull: 0.9, creep: 0.45 }, red_sand: { tiles: ["red_sand", "sand"], flat: true, mean: [0.35, 0.17, 0.09], dull: 0.9, creep: 0.45 }, gravel: { tiles: ["gravel"], mean: [0.212, 0.2, 0.182], dull: 0.72, creep: 0.2, cut: { broad: 0.3, hollow: 0.9, polish: 0.08, grain: 0 } }, snow: { tiles: ["snow", "sand"], paint: true, mean: OLD_SNOW, relief: 0.6, dull: 0.7, creep: 0.7 },
  stone: { ...ROCK, tiles: ["stone"], mean: [0.208, 0.2, 0.188], moss: 0.8, beds: 0.35, vary: WARM_ROCK }, dark_stone: { ...ROCK, tiles: ["dark_stone", "stone"], mean: [0.095, 0.094, 0.096], moss: 0.3, beds: 0.25 }, granite: { ...ROCK, tiles: ["granite", "stone"], mean: [0.29, 0.225, 0.19], moss: 0.5, cut: CRYSTALLINE }, diorite: { ...ROCK, tiles: ["diorite", "stone"], mean: [0.42, 0.41, 0.395], moss: 0.4, cut: CRYSTALLINE },
  andesite: { ...ROCK, tiles: ["andesite", "stone"], mean: [0.25, 0.245, 0.235], moss: 0.6 }, limestone: { ...ROCK, tiles: ["limestone", "stone"], mean: [0.42, 0.395, 0.34], moss: 0.5, beds: 0.5, vary: WARM_ROCK }, sandstone: { ...ROCK, tiles: ["sandstone", "stone"], mean: [0.41, 0.305, 0.195], moss: 0.15, beds: 0.7, cut: BEDDED }, red_sandstone: { ...ROCK, tiles: ["red_sandstone", "sandstone", "stone"], mean: [0.3, 0.15, 0.09], beds: 1, cut: BEDDED },
  basalt: { ...ROCK, tiles: ["dark_stone", "stone"], paint: true, mean: [0.07, 0.069, 0.072], moss: 0.4 }, obsidian: { ...ROCK, tiles: ["obsidian", "stone"], mean: [0.017, 0.016, 0.02], relief: 0.5, dull: 0.05, cut: { broad: 0.6, hollow: 0.2, polish: 0, grain: 0 } }, bedrock: { ...ROCK, tiles: ["dark_stone", "stone"], paint: true, mean: [0.06, 0.06, 0.062] },
  // Moss, as it lies over all the others: short turf seen from close by, darker and yellower.
  mossy_stone: { tiles: ["grass_top"], paint: true, mean: [0.07, 0.076, 0.029], span: 0.7, dull: 0.94, creep: 0.1 },
  oak_bark: { tiles: ["oak_bark"], mean: [0.13, 0.11, 0.086], dull: 0.85, creep: -1, moss: 0.35, cut: BARK }, birch_bark: { tiles: ["birch_bark", "oak_bark"], mean: [0.46, 0.44, 0.4], relief: 0.7, dull: 0.7, creep: -1, moss: 0.2, cut: { ...BARK, hollow: 0.6 } }, spruce_bark: { tiles: ["spruce_bark", "oak_bark"], paint: true, mean: [0.08, 0.056, 0.04], dull: 0.85, creep: -1, moss: 0.3, cut: BARK },
  ice: { tiles: ["ice", "snow", "sand"], mean: [0.054, 0.0725, 0.0835], dull: 0.05, vary: [[0.7, 0.85, 1], [2.6, 2.3, 2.1]] },
};
/** Sawn ends of trunks. */
const END: Partial<Record<MatterName, { tiles: readonly string[]; mean: Colour }>> = { oak_bark: { tiles: ["oak_end", "oak_planks"], mean: [0.3, 0.205, 0.12] }, birch_bark: { tiles: ["birch_end", "oak_end", "oak_planks"], mean: [0.45, 0.345, 0.225] }, spruce_bark: { tiles: ["spruce_end", "oak_end", "oak_planks"], mean: [0.21, 0.135, 0.075] } };

/** What the matters ask for, for the test of names. */
export const wished = (): { matter: string; tiles: readonly string[] }[] => [...Object.entries(LAY), ...Object.entries(END)].map(([matter, l]) => ({ matter, tiles: l!.tiles }));
const pick = (tiles: readonly string[]): { name: TileName; first: boolean } => { const name = tiles.find((t) => t in TILES) ?? "stone"; return { name: name as TileName, first: name === tiles[0] }; };
const tintFor = (l: { tiles: readonly string[]; mean: Colour; paint?: boolean }): { facts: TileFacts; name: TileName; tint: Colour } => {
  const { name, first } = pick(l.tiles), facts: TileFacts = TILES[name];
  return { name, facts, tint: first && !l.paint ? [1, 1, 1] : [0, 1, 2].map((i) => l.mean[i] / facts.mean[i]) as unknown as Colour };
};
/** Which way copies of a picture may be moved: bark and straw only along themselves, beds of rock and ripples of sand only sideways. */
export const slides = (tile: string): readonly [number, number] => (tile.endsWith("_bark") || tile === "thatch" ? [0, 1] : /sandstone|dark_stone|red_sand/.test(tile) ? [1, 0] : [1, 1]);
/** The other photo of a matter that shows two: flat cuts across bedded rock, and the walls of rippled sand (`flat`). Shared by the shader table and streaming. */
export const levelOf = (tile: TileName): TileName | null => /sandstone|dark_stone/.test(tile) ? "andesite" : tile === "red_sand" ? "sand" : null;
export const takesMoss = (name: MatterName): boolean => (LAY[name].moss ?? 0) > 0.05;
/** Mean colour of a matter as it lies outside, for things that only need one tone: light that bounces, land far away, crumbs. */
export function meanOf(name: MatterName): Colour { const { facts, tint } = tintFor(LAY[name]); return [facts.mean[0] * tint[0], facts.mean[1] * tint[1], facts.mean[2] * tint[2]]; }
/** Layer, tint, size and least roughness of a matter, for things that carry it away from the land. */
export function pictureOf(name: MatterName): { name: TileName; tint: Colour; span: number; dull: number } { const l = LAY[name], t = tintFor(l); return { name: t.name, tint: t.tint, span: l.span ?? t.facts.metres, dull: l.dull }; }
/** The same for the sawn end of a trunk. */
export function endOf(name: MatterName): { name: TileName; tint: Colour; span: number; dull: number } | null { const e = END[name]; if (!e) return null; const t = tintFor(e); return { name: t.name, tint: t.tint, span: 1, dull: 0.7 }; }
/** Every layer the ground needs, the most seen first. */
export const groundTiles = (): TileName[] => [...new Set([...(["grass", "dirt", "stone", "sand", "oak_bark"] as MatterName[]), ...MATTERS].flatMap((m) => [pick(LAY[m].tiles).name, ...(END[m] ? [pick(END[m]!.tiles).name] : [])]))];

const WIDE = 32;
/** Rows of the table. */
export const ROW = { place: 0, tint: 1, ways: 2, more: 3, mean: 4, end: 5, lies: 6, from: 7, to: 8, level: 9 } as const;
const ROWS = 10;
/**
 * One column a matter.
 *  place: layer, repeats a metre, depth, creep       tint: factor for the colour, relief
 *  ways:  least roughness, moss, beds, own piece     more: matter of the walls, bark, 1 when the picture is there, `grain`
 *  mean:  colour and roughness while it is not       end:  layer of the sawn end, factor for its colour
 *  lies:  height half of the picture lies above, how far copies may slide along and up the picture, `hollow`
 *  from, to: factors for its colour at the two ends of a slow change across the land, `broad` and `polish`
 *  level: layer for places that lie flat, where beds of rock are not cut through and sand has its ripples (-1: the same), factor for its colour
 */
export class MatterTable {
  readonly texture: THREE.DataTexture;
  private readonly data = new Float32Array(WIDE * ROWS * 4);

  constructor(stuff: Stuff) {
    const set = (i: number, row: number, v: readonly number[]): void => this.data.set(v, (row * WIDE + i) * 4);
    this.texture = new THREE.DataTexture(this.data, WIDE, ROWS, THREE.RGBAFormat, THREE.FloatType); this.texture.name = "real-matters"; this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    MATTERS.forEach((name, i) => {
      const l = LAY[name], first = tintFor(l), e = END[name], mean = meanOf(name), { broad, hollow, polish, grain } = l.cut ?? { broad: 0, hollow: 0, polish: 0, grain: 0 };
      // Copies slide as the first photo allows, also where only the level places show it.
      const { facts, tint, name: tile } = l.flat ? tintFor({ tiles: l.tiles.slice(1), mean, paint: true }) : first;
      set(i, ROW.place, [facts.layer, 1 / (l.span ?? facts.metres), facts.depth, l.creep ?? 0]); set(i, ROW.tint, [...tint, l.relief ?? 1]); set(i, ROW.ways, [l.dull, l.moss ?? 0, l.beds ?? 0, l.own ?? 0]);
      set(i, ROW.more, [WALL[i], e ? 1 : 0, 0, grain]); set(i, ROW.mean, [...mean, Math.max(l.dull, facts.rough)]);
      set(i, ROW.lies, [facts.zero, ...slides(first.name), hollow]); set(i, ROW.from, [...(l.vary?.[0] ?? [1, 1, 1]), broad]); set(i, ROW.to, [...(l.vary?.[1] ?? [1, 1, 1]), polish]);
      const floor = l.flat ? first.name : levelOf(tile), required = [tile];
      if (floor) {
        required.push(floor);
        const { layer, mean: base } = TILES[floor];
        set(i, ROW.level, [layer, mean[0] / base[0], mean[1] / base[1], mean[2] / base[2]]);
      } else set(i, ROW.level, [-1, 1, 1, 1]);
      if (e) { const end = tintFor(e); required.push(end.name); set(i, ROW.end, [end.facts.layer, ...end.tint]); }
      // Every face shares the same ready flag. Until all of them arrive, keep the mean colour.
      void stuff.when(...required).then((there) => { if (!there) return; this.data[(ROW.more * WIDE + i) * 4 + 2] = 1; this.texture.needsUpdate = true; });
    });
    this.texture.needsUpdate = true;
  }
  dispose(): void { this.texture.dispose(); }
}

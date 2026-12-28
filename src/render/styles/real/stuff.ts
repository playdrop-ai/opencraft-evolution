/**
 * The photo materials of Real: four picture arrays on the graphics card, one layer for each material, and the numbers that
 * belong to them. They lie there in blocks (BC7 or ASTC, see stuff-blocks.ts), a byte a texel, where the card can read them. The layers come one after the other while the game runs. A layer that is not there yet shows its mean
 * colour and lies flat, so nothing has to wait for it.
 *
 *   const stuff = new Stuff(renderer);                     // after renderer.init(); makes the arrays, loads nothing
 *   void stuff.load({ first: ["grass_top", "dirt"] });     // brings the pictures
 *   const s = stuff.tile(stuff.layer("stone"), at);        // in a shader: { albedo, height, normal, rough, ao }
 *
 * A place in a map: u to the right, v DOWN the picture, both in repeats (metres / TILES[name].metres). On a wall take
 * v = -y / metres. The normal is given with x along u and y UP the picture, against v.
 */
import * as THREE from "three/webgpu";
import { CARDS, TILES, type CardFacts, type CardName, type TileFacts, type TileName } from "./stuff-table";
import { CARD_CUT } from "./stuff-work";
import { CARD_NAMES, TILE_NAMES, PhotoLayers, type LoadOptions, type StuffOptions } from "./photo-layers";
import { clamp, float, int, mix, sqrt, texture, uniform, uniformArray, vec3, type N } from "./tsl";

export { texturePlan, type LoadOptions, type StuffOptions } from "./photo-layers";
export { CARDS, CARD_CUT, TILES };
export type { CardFacts, CardName, TileFacts, TileName };

/** What a shader gets from one place of a tile. `height` is 0..1; metres above the face of the block: (height - zero) * depth. */
export interface TileSample { albedo: N; height: N; normal: N; rough: N; ao: N }
/** `normal` points to the viewer of the sheet. `thin`: how much light comes through, 0..1. */
export interface CardSample { albedo: N; alpha: N; normal: N; thin: N; ao: N }

const MAPS = ["colour", "surface", "cardColour", "cardSurface"] as const;

export class Stuff {
  // Texture nodes are shared by every material. Swapping their values keeps compiled shaders intact.
  readonly colour: N; readonly surface: N; readonly cardColour: N; readonly cardSurface: N;
  readonly texels: N;
  private layers: PhotoLayers;
  private replacement: PhotoLayers | null = null;
  private wanted: number;
  private since = 0;
  private loaded = false;
  private resting = false;
  private closed = false;
  /** For each tile (1 / metres, depth, zero, there), then (mean colour, roughness); the cards follow with (cover, 0, 0, there) and the same. */
  private readonly numbers: THREE.Vector4[] = [];
  private readonly numberNode: N;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly options: StuffOptions = {}) {
    this.layers = new PhotoLayers(renderer, options, (layer) => { this.numbers[layer * 2].w = 1; });
    this.wanted = this.layers.size;
    this.texels = uniform(this.wanted * this.wanted);
    for (const map of MAPS) this[map] = texture(this.layers[map]);
    for (const n of TILE_NAMES) { const f: TileFacts = TILES[n]; this.numbers.push(new THREE.Vector4(1 / f.metres, f.depth, f.zero, 0), new THREE.Vector4(...f.mean, f.rough)); }
    for (const n of CARD_NAMES) { const f: CardFacts = CARDS[n]; this.numbers.push(new THREE.Vector4(f.cover, 0, 0, 0), new THREE.Vector4(...f.mean, f.rough)); }
    this.numberNode = uniformArray(this.numbers, "vec4");
  }

  async load(options: LoadOptions = {}): Promise<string[]> {
    const missing = await this.layers.load(options);
    this.loaded = true;
    if (this.resting && !this.closed) this.trim();
    return missing;
  }
  get size(): number { return this.layers.size; }
  get blocks(): PhotoLayers["blocks"] { return this.layers.blocks; }
  get bytes(): number { return this.layers.bytes + (this.replacement?.bytes ?? 0); }
  when(...names: (TileName | CardName)[]): Promise<boolean> { return this.layers.when(...names); }
  has(name: TileName | CardName): boolean { return this.layers.has(name); }

  /** Wait for the window to settle. Keep drawing from the old maps until every replacement layer is ready. */
  fit(large: boolean, now: number): void {
    this.resting = false;
    if (this.closed || !this.loaded || this.blocks === "none") return;
    this.layers.wake();
    const size = large ? 1024 : 512;
    if (size !== this.wanted) {
      this.cancel();
      this.wanted = size;
      this.since = now;
    }
    if (size === this.size || now - this.since < 1800) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    this.since = Infinity; // One attempt per change, including on a failed download.
    void this.replace(size);
  }

  private async replace(size: 512 | 1024): Promise<void> {
    let next: PhotoLayers | null = null;
    try {
      next = this.replacement = new PhotoLayers(this.renderer, { ...this.options, blocks: this.blocks, size });
      const missing = await next.load();
      if (missing.length || this.replacement !== next) return;
      this.replacement = null;
      this.use(next);
      for (let i = 0; i < this.numbers.length; i += 2) this.numbers[i].w = 1;
    } catch (error) {
      if (!this.closed) console.warn("Keeping the current photo detail", error);
    } finally {
      if (this.replacement === next) this.cancel();
    }
  }

  private use(next: PhotoLayers): void {
    const old = this.layers;
    this.layers = next;
    for (const map of MAPS) this[map].value = next[map];
    this.texels.value = next.size * next.size;
    old.dispose();
  }

  /** A returning player gets the complete smaller set immediately. Full size follows after the window settles. */
  trim(): void {
    this.resting = true;
    this.cancel();
    if (!this.loaded || this.closed) return;
    const next = this.layers.standby();
    if (next) this.use(next);
    this.wanted = this.size;
  }

  private cancel(): void { this.replacement?.dispose(); this.replacement = null; }
  dispose(): void { this.closed = true; this.cancel(); this.layers.dispose(); }

  /** The number of a layer, for vertex data and shaders. */
  layer(name: TileName): number { return TILES[name].layer; }
  card(name: CardName): number { return CARDS[name].layer; }
  /** In a shader: (1 / metres, depth in metres, height of the face of the block, 1 as soon as the pictures are there). */
  facts(layer: N): N { return this.numberNode.element(int(layer).mul(2)); }
  /** In a shader: mean colour and roughness, for far things and for light that is handed on. */
  mean(layer: N): N { return this.numberNode.element(int(layer).mul(2).add(1)); }

  /** Height alone, 0..1, for displacement and parallax. */
  height(layer: N, at: N, level?: N): N {
    const t = texture(this.colour, at).depth(int(layer)), f = this.facts(layer);
    return mix(f.z, (level === undefined ? t : t.level(level)).a, f.w);
  }

  /** One place of a tile. `grad`: the change of `at` from pixel to pixel, where a cut-out jumps between neighbours. */
  tile(layer: N, at: N, grad?: readonly [N, N]): TileSample {
    const read = (map: N): N => { const t = texture(map, at).depth(int(layer)); return (grad ? t.grad(grad[0], grad[1]) : t).toVar(); };
    const c = read(this.colour), s = read(this.surface), f = this.facts(layer).toVar(), m = this.mean(layer).toVar(), n = s.xy.mul(2).sub(1).mul(f.w).toVar();
    return {
      albedo: mix(m.xyz, c.rgb, f.w), height: mix(f.z, c.a, f.w), normal: vec3(n, sqrt(clamp(float(1).sub(n.dot(n)), 0.02, 1))),
      rough: mix(m.w, s.z, f.w), ao: mix(1, s.w, f.w),
    };
  }

  /** One place of a sheet of cut-outs. `at` is a place in the sheet, inside a cell of CARDS[name].cells. Before the sheet is there it covers nothing. */
  cutout(card: N, at: N, grad?: readonly [N, N]): CardSample {
    const read = (map: N): N => { const t = texture(map, at).depth(int(card)); return (grad ? t.grad(grad[0], grad[1]) : t).toVar(); };
    const c = read(this.cardColour), s = read(this.cardSurface), n = s.xy.mul(2).sub(1).toVar();
    return { albedo: c.rgb, alpha: c.a.mul(this.facts(int(card).add(TILE_NAMES.length)).w), normal: vec3(n, sqrt(clamp(float(1).sub(n.dot(n)), 0.02, 1))), thin: s.z, ao: s.w };
  }
}

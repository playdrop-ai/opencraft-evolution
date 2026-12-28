/**
 * Real keeps a complete base set of four texture arrays. Desktop builds can add a rotating set of
 * nearby tiles and plant cards. Both use BC7 or ASTC when supported (see texture-blocks.ts).
 * The layers arrive during play. A missing layer shows its mean colour and lies flat.
 *
 *   const stuff = new Stuff(renderer, { size: 512, streamDetail: !mobile }); // after renderer.init()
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
import { NearPhotos, type MapKey } from "./near-photos";
import { Fn, If, clamp, dFdx, dFdy, float, int, mix, sqrt, texture, uniform, uniformArray, vec3, vec4, type N } from "./tsl";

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
  readonly detail?: NearPhotos;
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
    this.layers = new PhotoLayers(renderer, options.streamDetail ? { ...options, size: 512 } : options, (layer) => { this.numbers[layer * 2].w = 1; });
    if (options.streamDetail && this.layers.blocks !== "none") this.detail = new NearPhotos(renderer, { ...options, blocks: this.layers.blocks });
    this.wanted = this.layers.size;
    this.texels = uniform(this.detail ? 1024 * 1024 : this.wanted * this.wanted);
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
  get size(): number { return this.detail?.full ? 1024 : this.layers.size; }
  get blocks(): PhotoLayers["blocks"] { return this.layers.blocks; }
  get bytes(): number { return this.layers.bytes + (this.detail?.bytes ?? 0) + (this.replacement?.bytes ?? 0); }
  when(...names: (TileName | CardName)[]): Promise<boolean> { return this.layers.when(...names); }
  has(name: TileName | CardName): boolean { return this.layers.has(name); }

  /** Desktop streams close-ups over the base. Tools without streaming can replace the entire set. */
  fit(large: boolean, now: number): void {
    this.resting = false;
    if (this.closed || !this.loaded || this.blocks === "none") return;
    this.layers.wake();
    if (this.detail) { this.detail.fit(large, now); return; }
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
    if (!this.detail) this.texels.value = next.size * next.size;
    old.dispose();
  }

  /** A returning player gets the complete smaller set immediately. Full size follows after the window settles. */
  trim(): void {
    this.resting = true;
    this.cancel(); this.detail?.trim();
    if (!this.loaded || this.closed) return;
    const next = this.layers.standby();
    if (next) this.use(next);
    this.wanted = this.size;
  }

  private cancel(): void { this.replacement?.dispose(); this.replacement = null; }
  dispose(): void { this.closed = true; this.cancel(); this.layers.dispose(); this.detail?.dispose(); }

  /** The number of a layer, for vertex data and shaders. */
  layer(name: TileName): number { return TILES[name].layer; }
  card(name: CardName): number { return CARDS[name].layer; }
  /** In a shader: (1 / metres, depth in metres, height of the face of the block, 1 as soon as the pictures are there). */
  facts(layer: N): N { return this.numberNode.element(int(layer).mul(2)); }
  /** In a shader: mean colour and roughness, for far things and for light that is handed on. */
  mean(layer: N): N { return this.numberNode.element(int(layer).mul(2).add(1)); }

  /** Select one resolution before sampling. Derivatives must be evaluated outside the material-dependent branch. */
  read(key: MapKey, layer: N, at: N, grad?: readonly [N, N], level?: N, crisp = 0): N {
    const detail = this.detail;
    if (!detail) {
      const t = texture(this[key], at).depth(int(layer));
      return grad ? t.grad(grad[0], grad[1]) : level !== undefined ? t.level(level) : crisp ? t.bias(float(-crisp)) : t;
    }
    return Fn(() => {
      const idx = int(layer), index = key.startsWith("card") ? idx.add(TILE_NAMES.length) : idx;
      const slot = detail.lookup.element(index).toVar(), result = vec4(0).toVar();
      const steps = grad ?? (level === undefined ? [dFdx(at).mul(2 ** -crisp).toVar(), dFdy(at).mul(2 ** -crisp).toVar()] : undefined);
      const sample = (map: N, which: N, higher: boolean) => {
        const t = texture(map, at).depth(int(which));
        return steps ? t.grad(steps[0], steps[1]) : t.level(higher ? level : float(level).sub(1));
      };
      If(slot.greaterThanEqual(0), () => { result.assign(sample(detail.maps[key], slot, true)); })
        .Else(() => { result.assign(sample(this[key], idx, false)); });
      return result;
    })();
  }

  /** Height alone, 0..1, for displacement and parallax. */
  height(layer: N, at: N, level?: N): N {
    const f = this.facts(layer);
    return mix(f.z, this.read("colour", layer, at, undefined, level).a, f.w);
  }

  /** One place of a tile. `grad`: the change of `at` from pixel to pixel, where a cut-out jumps between neighbours. */
  tile(layer: N, at: N, grad?: readonly [N, N]): TileSample {
    const c = this.read("colour", layer, at, grad).toVar(), s = this.read("surface", layer, at, grad).toVar(), f = this.facts(layer).toVar(), m = this.mean(layer).toVar(), n = s.xy.mul(2).sub(1).mul(f.w).toVar();
    return {
      albedo: mix(m.xyz, c.rgb, f.w), height: mix(f.z, c.a, f.w), normal: vec3(n, sqrt(clamp(float(1).sub(n.dot(n)), 0.02, 1))),
      rough: mix(m.w, s.z, f.w), ao: mix(1, s.w, f.w),
    };
  }

  /** One place of a sheet of cut-outs. `at` is a place in the sheet, inside a cell of CARDS[name].cells. Before the sheet is there it covers nothing. */
  cutout(card: N, at: N, grad?: readonly [N, N]): CardSample {
    const c = this.read("cardColour", card, at, grad).toVar(), s = this.read("cardSurface", card, at, grad).toVar(), n = s.xy.mul(2).sub(1).toVar();
    return { albedo: c.rgb, alpha: c.a.mul(this.facts(int(card).add(TILE_NAMES.length)).w), normal: vec3(n, sqrt(clamp(float(1).sub(n.dot(n)), 0.02, 1))), thin: s.z, ao: s.w };
  }
}

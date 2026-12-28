/** The sheets of cut-outs (`stuff.ts`) as a table shaders can ask: which piece of which sheet, how large it is, and where its stem holds on. */
import * as THREE from "three/webgpu";
import { CARDS, CARD_CUT, type CardFacts, type Stuff } from "../stuff";
import { float, int, ivec2, mix, texture, textureLoad, vec2, type N } from "../tsl";

type Colour = readonly [number, number, number];
/** A look of cut-outs: sheets by wish, best first, and the mean colour it must have where a stand-in is taken. */
export interface CardLook { cards: readonly string[]; mean: Colour; paint?: boolean }
/** Pieces a look can choose from; sheets with fewer repeat theirs. */
const WIDE = 16;

export class CardTable {
  private readonly texture: THREE.DataTexture;
  private readonly at: Map<string, number>;

  constructor(private readonly stuff: Stuff, looks: Record<string, CardLook>) {
    const names = Object.keys(looks), data = new Float32Array(WIDE * names.length * 3 * 4);
    this.at = new Map(names.map((n, i) => [n, i]));
    this.texture = new THREE.DataTexture(data, WIDE, names.length * 3, THREE.RGBAFormat, THREE.FloatType); this.texture.name = "real-cards"; this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    names.forEach((n, i) => {
      const l = looks[n], name = (l.cards.find((c) => c in CARDS) ?? "oak_leaves") as keyof typeof CARDS, f: CardFacts = CARDS[name], own = name === l.cards[0] && !l.paint, put = (row: number, col: number, v: readonly number[]): void => data.set(v, ((i * 3 + row) * WIDE + col) * 4);
      for (let k = 0; k < WIDE; k++) { const c = f.cells[k % f.cells.length]; put(0, k, c.uv); put(1, k, [...c.size, ...c.anchor]); }
      put(2, 0, [f.layer, f.rough, 0, f.cells.length]); put(2, 1, own ? [1, 1, 1, 0] : [0, 1, 2].map((j) => l.mean[j] / f.mean[j]).concat(0));
      void stuff.when(name).then((there) => { if (there) { data[((i * 3 + 2) * WIDE) * 4 + 2] = 1; this.texture.needsUpdate = true; } });
    });
    this.texture.needsUpdate = true;
  }
  row(name: string): number { return this.at.get(name) ?? 0; }

  private read(row: N, line: number, col: N): N { return textureLoad(this.texture, ivec2(int(col), int(row).mul(3).add(line))); }
  /** One piece by a random number 0..1. `uv`: its corners, `size`: metres, `anchor`: where the stem is. */
  piece(row: N, chance: N): { uv: N; size: N; anchor: N } { const k = int(float(chance).mul(WIDE - 0.001)), m = this.read(row, 1, k).toVar(); return { uv: this.read(row, 0, k).toVar(), size: m.xy, anchor: m.zw }; }
  /** Layer, roughness, 1 when the picture is there. */
  sheet(row: N): N { return this.read(row, 2, int(0)); }
  tint(row: N): N { return this.read(row, 2, int(1)).xyz; }
  /** Place in the sheet for a place on the card, 0..1 to the right and up. */
  static on(uv: N, at: N): N { return vec2(mix(uv.x, uv.z, at.x), mix(uv.w, uv.y, at.y)); }

  /** Colour and coverage, for pixels. `crisp`: so many steps finer than one picture alone could bear. */
  colour(layer: N, at: N, crisp = 0): N { const t = texture(this.stuff.cardColour, at).depth(int(layer)); return crisp ? t.bias(float(-crisp)) : t; }
  /** Normal, light let through, occlusion. */
  surface(layer: N, at: N, crisp = 0): N { const t = texture(this.stuff.cardSurface, at).depth(int(layer)); return crisp ? t.bias(float(-crisp)) : t; }
  dispose(): void { this.texture.dispose(); }
}
export { CARD_CUT };

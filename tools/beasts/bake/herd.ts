/** Which animals are baked, how fine, and which part of the shared picture each one gets. Texels, on a picture of 2048. */
import type { AnimalSpec } from '../playdrop/core/types';
import { spec as cow } from '../playdrop/cow';
import { spec as horse } from '../playdrop/horse';
import { spec as wolf } from '../playdrop/wolf';
import { spec as chicken } from '../species/chicken';
import { spec as fish } from '../species/fish';
import { spec as pig } from '../species/pig';
import { shorn, spec as sheep } from '../species/sheep';
import { spec as spider } from '../species/spider';

/** What grows on the coat. The runtime has one tile of close detail for each. */
export const PELT = { fur: 0, wool: 1, skin: 2, feather: 3, bristle: 4, plain: 5 } as const;
export type Pelt = keyof typeof PELT;
export interface Entry {
  spec: AnimalSpec; coat: string; pelt: Pelt;
  /** Triangles of the coat in the three levels of the real look, before eyes, ears and hooves. */
  real: [number, number, number];
  /** Share of the locks of long hair the near level keeps. */
  mane?: number;
  /** Triangles in the three levels of the toon look. */
  toon: [number, number, number];
  /** Place in the picture: x, y, width, height. */
  tile: [number, number, number, number];
  /** Metres a hair stands off the skin at a place, 0 for bare skin. */
  hair: (p: readonly [number, number, number], bone: string) => number;
  /** Middle, direction and half width of a collar, metres. */
  collar?: { at: [number, number, number]; way: [number, number, number]; half: number };
  /** Bones where long hair hangs as cut-out locks. Everywhere else the shells do it better. */
  locks?: RegExp;
}
const st = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const legs = /^(fore|knee|hoof|shin|hock|wrist|paw|shank|toes)/;

export const HERD: Record<string, Entry> = {
  cow: { spec: cow, coat: 'holstein', locks: /^tail/, pelt: 'fur', real: [5600, 2000, 600], toon: [8000, 3400, 1100], tile: [0, 0, 1024, 1024],
    hair: ([, y], b) => /^udder/.test(b) ? 0.001 : /^(head|jaw)/.test(b) ? 0.006 : legs.test(b) ? 0.005 : 0.0095 + 0.006 * st(0.95, 0.7, y) },
  horse: { spec: horse, locks: /./, coat: Object.keys(horse.coats)[0], pelt: 'fur', mane: 0.34, real: [5600, 2000, 600], toon: [8000, 3400, 1100], tile: [1024, 0, 1024, 1024],
    hair: (_p, b) => /^(head|jaw)/.test(b) ? 0.003 : legs.test(b) ? 0.0035 : 0.005 },
  wolf: { spec: wolf, collar: { at: [0, 0.74, 0.42], way: [0, 0.62, 0.78], half: 0.02 }, coat: Object.keys(wolf.coats)[0], pelt: 'fur', real: [6000, 2000, 600], toon: [7500, 3000, 1000], tile: [0, 1024, 1024, 512], locks: /^tail/,
    hair: ([, y, z], b) => /^(head|jaw)/.test(b) ? 0.007 + 0.022 * st(0.62, 0.5, z) : /^(wrist|paw|hock)/.test(b) ? 0.006 : /^(fore|shin)/.test(b) ? 0.012 : /^tail/.test(b) ? 0.034 : /^ear/.test(b) ? 0.005 : 0.03 + 0.014 * st(0.1, 0.3, z) + 0.008 * st(0.45, 0.35, y) },
  pig: { spec: pig, coat: 'pink', locks: /^tail/, pelt: 'skin', real: [5000, 1700, 500], toon: [6500, 2600, 900], tile: [1024, 1024, 1024, 512],
    hair: ([, y], b) => /^(head|jaw)/.test(b) ? 0.006 : legs.test(b) ? 0.007 : 0.011 + 0.008 * st(0.65, 0.8, y) },
  sheep: { spec: sheep, coat: 'suffolk', pelt: 'wool', real: [4600, 1500, 500], toon: [6000, 2600, 900], tile: [0, 1536, 512, 512],
    hair: (_p, b) => /^(body|hips|chest|neck|thigh|arm|crown|tail)/.test(b) ? 0.038 : 0.004 },
  shorn: { spec: shorn, coat: 'suffolk', pelt: 'wool', real: [4600, 1500, 500], toon: [6000, 2600, 900], tile: [1536, 1536, 512, 256],
    hair: (_p, b) => /^(body|hips|chest|neck|thigh|arm|tail)/.test(b) ? 0.007 : 0.004 },
  chicken: { spec: chicken, coat: 'russet', pelt: 'feather', real: [4000, 1100, 350], toon: [5000, 2000, 700], tile: [512, 1536, 512, 512],
    hair: (_p, b) => /^(shank|toes|head|jaw)/.test(b) ? 0 : /^(neck|nape)/.test(b) ? 0.008 : /^(thigh|shin)/.test(b) ? 0.012 : 0.007 },
  spider: { spec: spider, coat: 'wolf', pelt: 'bristle', real: [7000, 2200, 700], toon: [7500, 3000, 1100], tile: [1024, 1536, 512, 512],
    hair: (_p, b) => b === 'rear' ? 0.042 : /^(chest|head|body)/.test(b) ? 0.022 : /^hip/.test(b) ? 0.022 : /^shin/.test(b) ? 0.024 : /^(heel|palp|fang)/.test(b) ? 0.016 : 0.01 },
  fish: { spec: fish, coat: 'roach', pelt: 'plain', real: [1100, 400, 160], toon: [1200, 600, 250], tile: [1536, 1792, 256, 256], hair: () => 0 },
};
/** Bundles of strands for manes and tails. */
export const STRANDS: [number, number, number, number] = [1792, 1792, 256, 256];
export const PICTURE = 2048;

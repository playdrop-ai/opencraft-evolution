/**
 * What tells an oak, a birch and a spruce apart for somebody who stands under them, although all of their boughs hang on the same cards:
 * how a leaf looks from below, what light becomes on its way through it, and how much of the sun it mirrors.
 */
import { CARDS } from "../stuff-table";
import { float, mix, step, vec3, type N } from "../tsl";

type Colour = readonly [number, number, number];
type Trees<T> = readonly [oak: T, birch: T, spruce: T];

/** Light behind a leaf, as `LEAF` in `light.ts` has it for all that names none: an oak glows green, a birch almost yellow, and needles let through little, and that cold. */
export const THROUGH: Trees<Colour> = [[1.2, 1.5, 0.46], [1.5, 1.62, 0.42], [0.8, 1.06, 0.62]];
/** The lower side of a leaf beside a grey of the same brightness: dull on an oak, pale on a birch, with a blue bloom on needles. */
export const UNDERSIDE: Trees<Colour> = [[1.12, 1.28, 0.9], [1.3, 1.42, 0.92], [0.9, 1.16, 1.14]];
/** Roughness of the upper side close by. The skin of an oak leaf is waxed. */
export const WAX: Trees<number> = [0.54, 0.56, 0.62];
/** Brightness that the contrast of a leaf turns about. It is not quite the mean of the pictures, and that sets how bright the three stand beside each other: a spruce gains a little by it and a birch loses a little. */
export const LEVEL: Trees<number> = [0.082, 0.115, 0.046];
const bright = ([r, g, b]: Colour): number => r * 0.2126 + g * 0.7152 + b * 0.0722;
/** Mean brightness of the pictures themselves, into which they run together far off. */
export const MEAN: Trees<number> = [bright(CARDS.oak_boughs.mean), bright(CARDS.birch_boughs.mean), bright(CARDS.spruce_boughs.mean)];

const node = (v: number | Colour | N): N => (typeof v === "number" ? float(v) : Array.isArray(v) ? vec3(...v) : v);
/** One of three by the kind of tree: 1 an oak, 2 a birch, 3 a spruce, as `LEAVES` counts them. A sum and no `select`, so that nothing it is given is worked out inside of a branch. */
export const ofTree = (tree: N, oak: number | Colour | N, birch: number | Colour | N, spruce: number | Colour | N): N => mix(mix(node(oak), node(birch), step(1.5, tree)), node(spruce), step(2.5, tree));

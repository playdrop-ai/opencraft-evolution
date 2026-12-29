/** Materials, meals and keepsakes that deserve a shape of their own in the hand. All others are cut from their drawing (see `cutout`). They stand on y = 0. */
import { STUFF } from "../../art/tiles/items";
import type { Group, Substance } from "../sculpt/model";
import { noise3 } from "../sculpt/model";
import { ball, facet, lathe, leafShape, pill, plate, ring, slab, strand, type Prim, type V3 } from "../sculpt/prims";
import { baked, crust, ears, foliage, fronds, hairs, leaf, peel, ripe, ripened, root, rooted, stem, straws, stubs, twine, type Corn } from "./grown";
import { arrowGroups } from "./tools";
import { realTrout } from "./trout";
import { realBook, realBowl, realStew } from "./wares";

const g = (name: string, color: Group["color"], sub: Substance, add: Prim[], more: Partial<Group> = {}): Group => ({ name, color, sub, add, exact: true, ...more });
/** Food has a skin of its own in the Real look (`grown.ts`) on the same solids, and the others keep theirs. Pixel draws it as a card and has neither. */
const drawn = (group: Group): Group => ({ ...group, looks: ["voxel", "toon"] }), real = (name: string, color: Group["color"], sub: Substance, add: Prim[], more: Partial<Group> = {}): Group => g(name, color, sub, add, { ...more, looks: ["real"] });
const crackle = (k: number, f: number) => (x: number, y: number, z: number) => (noise3(x * f, y * f, z * f) - 0.5) * k;
/** Two tones that run into each other like grain, roast or rust. */
const mottled = (a: string, b: string, f: number, share = 0.5) => (x: number, y: number, z: number) => (noise3(x * f, y * f, z * f) > share ? a : b);

const ingot = (s: readonly string[], sub: Substance = "metal"): Group[] => [g("bar", s[2], sub, [facet(0, [[-0.11, 0.004, -0.05], [0.11, 0.004, -0.05], [0.11, 0.004, 0.05], [-0.11, 0.004, 0.05]], 0.008), slab(0, [0, 0.028, 0], [0.105, 0.028, 0.045], 0.012)]), g("top", s[3], sub, [slab(0, [0, 0.053, 0], [0.088, 0.0045, 0.031], 0.004)])];
const lump = (rock: string, vein: string, sub: Substance, metal: boolean): Group[] => [
  g("rock", rock, "stone", [ball(0, [0, 0.06, 0], [0.078, 0.06, 0.066]), ball(0, [0.042, 0.042, 0.026], [0.05, 0.042, 0.05]), ball(0, [-0.04, 0.045, -0.028], [0.046, 0.042, 0.042])], { exact: false, blend: 0.018, relief: crackle(0.02, 34) }),
  g("vein", vein, sub, [[0.03, 0.105, 0.022, 0.022], [-0.05, 0.075, 0.034, 0.02], [0.065, 0.05, 0.05, 0.018], [-0.01, 0.06, 0.062, 0.021], [-0.03, 0.095, -0.035, 0.02], [0.05, 0.075, -0.04, 0.02], [-0.075, 0.045, -0.01, 0.016]].map(([x, y, z, r]) => ball(0, [x, y, z], [r, r * 0.8, r])), { exact: false, blend: 0.008, relief: crackle(metal ? 0.006 : 0.012, 70) }),
];
const coal = (a: string, b: string): Group[] => [g("lump", mottled(a, b, 60, 0.45), "ember", [lathe(0, [-0.012, 0, 0], [[0.05, 0], [0.078, 0.03], [0.066, 0.082], [0.026, 0.108]], [8, 20, 10], 6), lathe(0, [0.066, 0, 0.03], [[0.028, 0], [0.044, 0.018], [0.02, 0.054]], [0, 40, -14], 5)])];
/** The same solids once more with the skin that the Real look has for them (`trout.ts`, `wares.ts`). */
const made = (groups: Group[], more: (solids: Prim[][]) => Group[]): Group[] => [...groups.map(drawn), ...more(groups.map((group) => group.add))];
const bowl = (soup: Group[]): Group[] => [...made([g("bowl", "#7d5633", "wood", [lathe(0, [0, 0, 0], [[0.044, 0], [0.05, 0.01], [0.088, 0.042], [0.104, 0.082], [0.095, 0.085], [0.084, 0.06], [0.03, 0.022], [0.001, 0.02]])])], ([[wood]]) => [realBowl(wood, soup.length > 0)]), ...soup];
const bucket = (fill: Group[]): Group[] => [
  g("pail", "#adb1b8", "metal", [lathe(0, [0, 0, 0], [[0.001, 0.004], [0.068, 0], [0.074, 0.006], [0.1, 0.17], [0.094, 0.17], [0.068, 0.012], [0.001, 0.012]])]), g("bands", "#7f838b", "metal", [ring(0, [0, 0.17, 0], 0.098, 0.006), ring(0, [0, 0.045, 0], 0.0815, 0.0045)]),
  g("handle", "#7f838b", "metal", strand(0, Array.from({ length: 9 }, (_, i): V3 => { const a = (i / 8) * Math.PI; return [Math.cos(a) * 0.1, 0.165 + Math.sin(a) * 0.105, 0]; }), 0.005)), ...fill];
/** `peeled`: what the Real look has for its skin, which is wax and no mirror. Gold stays metal in every look. */
function apple(skin: Group["color"], sub: Substance, glow = 0, peeled = false): Group[] {
  const fruit = lathe(0, [0, 0, 0], [[0.02, 0.006], [0.045, 0], [0.074, 0.03], [0.08, 0.07], [0.062, 0.104], [0.03, 0.112], [0.001, 0.096]]), stalk = pill(0, [0, 0.09, 0], [0.012, 0.142, 0.004], 0.005, 0.0065), blade = plate(0, [0.01, 0.125, 0.003], leafShape(0.055, 0.028), 0.004, { rot: [0, 20, -62] });
  return [drawn(g("fruit", skin, sub, [fruit], { glow })), drawn(g("stem", "#4b331c", "wood", [stalk])), drawn(g("leaf", "#5b7f35", "leaf", [blade])),
    peeled ? real("fruit", ripened, "hide", peel(fruit), { glow }) : real("fruit", skin, sub, peel(fruit), { glow }), real("stem", "#5e4427", "wood", stem(stalk)),
    real("leaf", foliage([54, 82, 34], [86, 116, 48]), "leaf", leaf(blade, false)), real("rib", "#8a9a5c", "leaf", leaf(blade, true))];
}
const shaft = (point: string, glow = 0): Group[] => arrowGroups(0, -0.33, point, "#e9e6de", glow);

/** A knobbly taper with growth rings. The fan is removed before roasting. */
function carrot(roast: boolean): Group[] {
  const skin = roast ? "#cc5317" : "#f77617", light = roast ? "#ed8124" : "#ff982b";
  const taper = g("root", mottled(skin, light, 62, 0.67), "hide", [
    lathe(0, [0, 0, 0], [[0.002, 0], [0.013, 0.03], [0.021, 0.065], [0.027, 0.092], [0.029, 0.108],
      [0.038, 0.147], [0.04, 0.186], [0.033, 0.2], [0.017, 0.205], [0.001, 0.205]]),
  ]);
  const grooves = g("ridges", roast ? "#692715" : "#c9531c", "hide",
    [[0.064, 0.019], [0.105, 0.027], [0.159, 0.037]].map(([y, r]) => ring(0, [0, y, 0], r, roast ? 0.004 : 0.002)));
  const tuft = g("crown", roast ? "#674020" : "#60882e", "leaf", [pill(0, [0, 0.201, 0], [0, 0.223, 0], 0.015, 0.007)]);
  const grown = [real("root", rooted(roast), "hide", root([...taper.add, ...grooves.add])), real("crown", roast ? "#3f2a1a" : foliage([84, 78, 42], [98, 112, 52]), "leaf", stubs(tuft.add[0]))];
  if (roast) return [drawn(taper), drawn(grooves), drawn(tuft), ...grown];
  const greens: Prim[] = [], stalks: { at: (t: number) => V3; turn: number }[] = [];
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4, h = i === 0 ? 0.127 : 0.067 + (i % 2) * 0.027;
    const distance = i === 0 ? 0.012 : 0.067;
    const at = (t: number, side = 0): V3 => [
      Math.sin(a) * t * distance + Math.cos(a) * side, 0.207 + h * (1 - (1 - t) ** 1.5),
      Math.cos(a) * t * distance - Math.sin(a) * side,
    ];
    stalks.push({ at: (t) => at(t), turn: a });
    greens.push(...strand(0, [at(0), at(0.46), at(0.75), at(1)], [0.005, 0.006, 0.009, 0.004]));
    for (const t of [0.41, 0.62]) for (const side of [-1, 1]) {
      greens.push(pill(0, at(t), at(t + 0.19, side * 0.02), 0.009, 0.005));
    }
  }
  return [drawn(taper), drawn(grooves), drawn(tuft), drawn(g("tops", mottled("#54862b", "#94b933", 36), "leaf", greens)), ...grown, real("hairs", "#a8713f", "straw", hairs(taper.add)), real("tops", foliage([58, 88, 34], [104, 134, 56]), "leaf", fronds(greens, stalks))];
}

function trout(cooked: boolean): Group[] {
  const flank = cooked ? "#da8434" : "#77b1ac", spine = cooked ? "#9b4127" : "#2d6a71";
  return made([
    g("scales", mottled(spine, flank, 60), "hide", [ball(0, [0.027, 0.051, 0], [0.127, 0.048, 0.035])]),
    g("belly", cooked ? "#ffd893" : "#e3f5df", "hide", [ball(0, [0.029, 0.031, 0], [0.115, 0.03, 0.034])]),
    g("stripe", cooked ? "#b45f28" : "#df8a78", "hide", [ball(0, [0.02, 0.054, 0], [0.108, 0.012, 0.037])]),
    g("fins", spine, "hide", [
      pill(0, [-0.07, 0.05, 0], [-0.136, 0.087, 0], 0.016),
      pill(0, [-0.07, 0.05, 0], [-0.136, 0.014, 0], 0.016),
      pill(0, [0.01, 0.09, 0], [-0.035, 0.105, 0], 0.012),
    ]),
    g("eyes", "#192125", "crystal", [-0.021, 0.021].map((z) => ball(0, [0.117, 0.067, z], [0.008, 0.008, 0.008]))),
  ], (solids) => realTrout(cooked, solids));
}

/** Five stalks fanning out above a red twine binding. A harvested item has its own
 * grip and drawing, independent of the crop cards used in the field. */
function sheaf(): Group[] {
  const straw: Prim[] = [], heads: Prim[] = [], tips: Prim[] = [], corn: Corn[] = [];
  const stems = [[-0.091, 0.248, 0.032], [-0.064, 0.299, -0.062], [0.032, 0.222, -0.066], [0.084, 0.243, 0.01], [-0.014, 0.224, 0.043]];
  for (const [x, h, z] of stems) {
    const at = (t: number): V3 => [x * (t / h), t, z * (t / h)];
    const tied: V3 = [x * 0.13, 0.016, z * 0.13];
    corn.push({ foot: [-x * 0.34, -0.071, -z * 0.37], tied, at, ear: h });
    straw.push(pill(0, [-x * 0.34, -0.071, -z * 0.37], tied, 0.009));
    straw.push(pill(0, tied, at(h - 0.014), 0.009, 0.006));
    for (let j = 0; j < 8; j++) {
      const y = h - 0.094 + j * 0.013, sign = j % 2 === 0 ? 1 : -1;
      const [a, b, c] = at(y + 0.028);
      (j > 5 ? tips : heads).push(pill(0, at(y), [a + sign * 0.015, b, c - sign * 0.01], 0.011, 0.005));
    }
    tips.push(pill(0, at(h + 0.002), at(h + 0.051), 0.009, 0.002));
    for (const side of [-1, 1]) {
      const [a, b, c] = at(h + 0.038);
      tips.push(pill(0, at(h - 0.017), [a + 0.02 * side, b, c - 0.013 * side], 0.0055, 0.002));
    }
  }
  const bound = [ring(0, [0, 0.023, 0], 0.026, 0.01), ring(0, [0, 0.009, 0], 0.025, 0.011),
    ball(0, [0.017, 0.018, 0.024], 0.015), pill(0, [0.02, 0.02, 0.022], [0.048, -0.027, 0.025], 0.009, 0.006)];
  return [
    drawn(g("straw", mottled("#ba8435", "#a46c2c", 48), "straw", straw)),
    drawn(g("grain", mottled("#ebaf3c", "#df9731", 82), "straw", heads)),
    drawn(g("husk", mottled("#ffe497", "#f5c762", 90), "straw", tips)),
    drawn(g("twine", "#ae3921", "cloth", bound)),
    real("straw", ripe([146, 106, 54], [196, 156, 88], 0.3), "straw", straws(straw, corn)),
    real("grain", ripe([158, 108, 50], [208, 160, 86]), "straw", ears(heads, corn, false)),
    real("husk", ripe([190, 150, 84], [222, 190, 126]), "straw", ears(tips, corn, true)),
    real("twine", foliage([112, 44, 32], [150, 66, 46]), "cloth", twine(bound, corn)),
  ];
}

export const GOODS: Readonly<Record<string, () => Group[]>> = {
  carrot: () => carrot(false), roast_carrot: () => carrot(true),
  raw_trout: () => trout(false),
  cooked_trout: () => trout(true),
  coal: () => coal("#1c1c1f", "#2b2b30"), charcoal: () => coal("#241c17", "#372c24"),
  raw_iron: () => lump("#7d6f66", "#c79c80", "stone", true), raw_copper: () => lump("#74706a", "#c87450", "stone", true), raw_gold: () => lump("#77716a", "#e8b832", "metal", true),
  iron_ingot: () => ingot(STUFF.iron), copper_ingot: () => ingot(STUFF.copper), gold_ingot: () => ingot(STUFF.gold), brick: () => [g("brick", mottled("#a9533d", "#9a4936", 45), "stone", [slab(0, [0, 0.035, 0], [0.1, 0.034, 0.05], 0.007)])],
  diamond: () => [g("gem", "#6fdedb", "crystal", [lathe(0, [0, 0, 0], [[0.001, 0], [0.085, 0.09], [0.062, 0.125], [0.001, 0.127]], undefined, 8)], { glow: 0.1 }), g("table", "#c8fbf7", "crystal", [lathe(0, [0, 0.1255, 0], [[0.045, 0], [0.042, 0.005], [0.001, 0.0055]], undefined, 8)], { glow: 0.15 })],
  umbrite: () => [g("stone", "#5a34a0", "crystal", [lathe(0, [-0.02, 0, 0], [[0.026, 0], [0.034, 0.085], [0.001, 0.17]], [0, 10, 8], 6), lathe(0, [0.036, 0, 0.012], [[0.02, 0], [0.026, 0.05], [0.001, 0.11]], [0, 0, -14], 6), lathe(0, [-0.062, 0, 0.012], [[0.015, 0], [0.02, 0.035], [0.001, 0.08]], [0, 0, 22], 6)], { glow: 0.22 })],
  clay_ball: () => [g("ball", "#9aa0ab", "sand", [ball(0, [0, 0.062, 0], [0.068, 0.062, 0.066])])], egg: () => [g("egg", "#e9d9bb", "hide", [lathe(0, [0, 0, 0], [[0.001, 0], [0.032, 0.008], [0.05, 0.036], [0.049, 0.062], [0.034, 0.1], [0.016, 0.118], [0.001, 0.122]])])],
  book: () => made([g("cover", "#8a3228", "leather", [slab(0, [0, 0.006, 0], [0.085, 0.006, 0.11], 0.003), slab(0, [0, 0.05, 0], [0.085, 0.006, 0.11], 0.003), slab(0, [-0.08, 0.028, 0], [0.007, 0.028, 0.11], 0.005)]), g("pages", "#e8dfc6", "paper", [slab(0, [0.003, 0.028, 0], [0.077, 0.019, 0.103], 0.003)]), g("clasp", "#c79a4b", "metal", [slab(0, [0.086, 0.028, 0], [0.004, 0.024, 0.014], 0.002)])], realBook),
  bowl: () => bowl([]),
  mushroom_stew: () => bowl(made([g("soup", "#a9713f", "crystal", [ball(0, [0, 0.066, 0], [0.09, 0.009, 0.09])]), g("caps", "#b0382c", "hide", [ball(0, [0.03, 0.073, 0.02], [0.022, 0.012, 0.02]), ball(0, [-0.042, 0.073, 0.028], [0.017, 0.01, 0.017])]), g("bits", "#8d6847", "hide", [ball(0, [-0.02, 0.073, -0.035], [0.022, 0.011, 0.018]), ball(0, [0.045, 0.072, -0.03], [0.015, 0.009, 0.015])])], realStew)),
  bucket: () => bucket([]), water_bucket: () => bucket([g("water", "#3f76c4", "crystal", [ball(0, [0, 0.146, 0], [0.09, 0.007, 0.09])])]),
  lava_bucket: () => bucket([g("lava", mottled("#ff8a1e", "#d9480f", 40), "ember", [ball(0, [0, 0.146, 0], [0.09, 0.009, 0.09])], { glow: 1 })]),
  apple: () => apple((x, y, z) => (noise3(x * 18 + 4, y * 5, z * 18) > 0.62 ? "#c2452b" : "#ab2a22"), "eye", 0, true), golden_apple: () => apple("#f0c332", "metal", 0.08),
  wheat: sheaf,
  bread: () => {
    const dough = [ball(0, [0, 0.045, 0], [0.13, 0.05, 0.062]), slab(0, [0, 0.022, 0], [0.115, 0.022, 0.052], 0.02)] as const, cuts = [-0.06, 0, 0.06].map((x) => ball(0, [x, 0.088, 0], [0.012, 0.011, 0.042], [0, 32, 0]));
    return [drawn(g("loaf", mottled("#b27a3b", "#a56c31", 24), "hide", [...dough], { exact: false, blend: 0.02 })), drawn(g("cuts", "#e0bb80", "hide", cuts)), real("loaf", baked, "hide", crust(dough, cuts))];
  },
  arrow: () => shaft("#8b8e95"), glow_arrow: () => shaft("#ffd46a", 1),
  bone: () => [g("bone", "#ddd5bd", "hide", [pill(0, [0, -0.05, 0], [0, 0.31, 0], 0.0165, 0.015), ...[-0.06, 0.32].flatMap((y) => [-0.018, 0.018].map((z) => ball(0, [0, y, z], [0.02, 0.024, 0.024])))], { exact: false, blend: 0.02 })],
  stick: () => [g("stick", "#8a6735", "wood", strand(0, [[0, -0.16, 0.004], [0, 0, -0.005], [0, 0.18, 0.006], [0, 0.36, -0.002]], [0.014, 0.0155, 0.014, 0.0125]))],
  ember_spark: () => [g("spark", "#ffb45a", "ember", [ball(0, [0, 0.05, 0], [0.05, 0.05, 0.065])], { glow: 1 }), g("crust", "#4d2223", "ember", [lathe(0, [0, 0.05, -0.03], [[0.03, -0.045], [0.052, -0.01], [0.03, 0.02]], [90, 0, 0], 5)])],
  wayspark: () => [g("flame", "#fff0b4", "crystal", [ball(0, [0, 0.1, 0], [0.034, 0.05, 0.034]), pill(0, [0, 0.13, 0], [0.012, 0.19, 0], 0.024, 0.004)], { exact: false, blend: 0.02, glow: 1 }), g("cradle", "#c79a4b", "metal", [lathe(0, [0, 0, 0], [[0.05, 0], [0.054, 0.01], [0.022, 0.024], [0.03, 0.046], [0.052, 0.06]]), ...[0, 120, 240].map((d) => { const a = (d * Math.PI) / 180; return pill(0, [Math.sin(a) * 0.05, 0.055, Math.cos(a) * 0.05], [Math.sin(a) * 0.05, 0.125, Math.cos(a) * 0.05], 0.007, 0.003); })])],
};

/**
 * The scenes of the AFTERLIGHT films, for both ways of holding a screen. This file is no film: it has no default export.
 * Nothing here asks for depth: every look comes in with a cut, a diagonal or tiles.
 */
import { firelight, greeting } from "./closeups.mjs";
import original from "./evolution.mjs";
import { hold } from "./launch-scenes.mjs";
import { VALLEY, ahead, flat, from, stands, yard } from "./scenes.mjs";

const q = from(yard()), IN = ahead(yard()), IRON = [null, "iron_chestplate", "iron_leggings", "iron_boots"];
export const ALL = ["pixel", "voxel", "toon", "real"];

/** A shared shot in which one player is filmed in these looks, with whatever else is new about them. */
export const filmed = (shot, who, styles, more = {}) => ({ ...shot, players: shot.players.map(({ style, ...p }) => (p.name === who ? { ...p, ...more, styles, depth: false } : style ? { ...p, style } : p)) });

const field = greeting();
/** The pig looks into the lens until frame 142, then it turns its back. */
export const PIG = {
  ...field, about: "A pig before its barn. The lens steps closer until the nose fills the picture. It has a good look, and then it has seen enough.", frames: 184,
  camera: { ...field.camera, ease: "glide", path: [[0.18, 46.30, 10.72], [0.45, 45.8, 9.88], [0.72, 45.59, 8.65]], fov: [[0, 61], [3, 52]] },
};
/** Frames in which the diamonds break. */
export const BREAKS = [28, 76, 124];
export const DIG = { ...original.shots.dig, about: "Through the maker's eyes: three diamonds out of a wall, fire on both sides of the pick.", blocks: firelight({ backlight: true }).blocks };

export const CLOUDLINE = {
  about: "Above the fir tree on the snow line. Rise towards the canyon and the water in the first light.",
  seed: 7, time: 0.062, frames: 228, lead: 0.8, depth: false,
  camera: { path: [[-143.5, 87.62, -143.5], [-144.5, 92.2, -146], [-147.5, 99.6, -153], [-150.5, 103.4, -159]], ease: "glide", fov: 64, turn: { yaw: [[0, 32], [1, 29], [3.8, 14]], pitch: [[0, -3], [1, -4], [3.8, -11]] } },
};
export const BREEZE = {
  about: "Over the water as the sun goes down, low enough for its light to streak right past the lens.",
  seed: 7, time: 0.449, frames: 228, lead: 0.8, depth: false,
  camera: { path: [[62, 42.5, 15.5], [58.2, 41.88, 15.2], [52.5, 41.74, 16.5], [48.2, 43.2, 17.9]], ease: "glide", fov: 61, turn: { yaw: [[0, 64], [1.6, 82], [3.8, 103]], pitch: [[0, -12], [1.3, -4], [3.8, 4]] } },
};

/** One night in two takes with the same people and blows, so a cut between them goes on in the same moment. Tavi's blade lands on BLOWS. */
export const BLOWS = [96, 123, 258];
export const nightOf = ({ eyes, mira, camera }) => ({
  hold: filmed(hold({ camera: "eyes", fov: mira }), "Tavi", ["voxel", "real"], { fov: eyes }),
  guard: filmed(hold({ camera, fov: mira }), "Tavi", ["real"]),
});

/** Frames in which all three are highest: one jump a second, so that every jump can bring a look. */
export const LEAPS = [60, 120, 180, 240];
const jumps = (first) => [0, 1, 2, 3].map((s) => ({ at: first + s, jump: true, for: 0.1 }));
/** One sees the others about nine ticks late, so they jump that much earlier. */
export const leap = (camera) => ({
  about: "The first sun after that night. Three friends and their wolf, close together before the house, jump and jump again.",
  seed: VALLEY.seed, time: 0.08, frames: 312, preroll: 200, blocks: stands(),
  players: [
    { name: "Tavi", styles: ALL, at: q(0, null, -1.4), look: [IN + 180, 0], camera, do: [{ at: -0.2, route: [flat(q(0.05, 0, -3.7))] }, { at: 0.4, look: [IN + 180, 0] }, ...jumps(0.8), { at: 4.5, say: "laugh" }] },
    { name: "Mira", style: "toon", at: q(-1.9, null, -2.2), look: [IN + 180, 0], belt: ["lantern"], camera: "eyes", do: [{ at: -0.35, route: [flat(q(-1.25, 0, -3.4))] }, { at: 0.35, look: [IN + 180, 0] }, ...jumps(0.63), { at: 4.4, say: "well_made" }] },
    { name: "Juno", style: "real", worn: IRON, at: q(4.9, null, -3.5), look: [IN + 90, 0], camera: "eyes", do: [{ at: -0.35, route: [flat(q(1.35, 0, -3.4))], sprint: true }, { at: 0.4, look: [IN + 180, 0] }, ...jumps(0.63), { at: 4.3, say: "hail" }] },
  ],
  creatures: [{ kind: "wolf", friend: true, at: q(-0.62, null, -4.7), yaw: IN + 180 }],
});

/** The sound of a look that comes in: beads and a breath of wind. */
export const turned = (at, gain = -2) => [{ at, id: "ui.look", gain }, { at, id: "gust.blow", gain: gain - 9 }];
/** The hook is too fast for beads: its looks fall like cards, and only the last one rings. */
export const flicker = (start, ...looks) => [
  { at: start, id: "thump", gain: 0 }, ...looks.slice(0, -1).flatMap((f) => [{ at: start + f, id: "thump", gain: -5 }, { at: start + f, id: "swing.hand", gain: 3 }]),
  { at: start + looks.at(-1), id: "thump", gain: 0 }, { at: start + looks.at(-1), id: "ui.look", gain: 0 },
];

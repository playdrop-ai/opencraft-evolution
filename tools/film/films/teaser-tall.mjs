/**
 * THE TALL TEASER, for phones: 12 seconds, 1080x1920, in a loop and without sound for most who see it. The scenes are the ones of the trailer
 * (scenes.mjs), but every camera is set up for an upright picture: whoever matters stands in the middle. The names and buttons of a feed cover the
 * top eighth and the lowest quarter, so words stand between them, in the sky.
 *
 *     0  gate     somebody runs towards us, in four looks at once       450  lamp   the last brazier, and the light
 *   150  dig      diamonds                                              600  name   and from the beginning
 *   270  rise     a house beside the lake
 */
import { needed } from "../lib/timeline.mjs";
import { CATCHES, TOWER, VALLEY, ahead, flat, from, round, shots as all, yard } from "./scenes.mjs";

const p = from(VALLEY), q = from(yard()), T = round(TOWER), Y = ahead(VALLEY), LIGHT = T(0, 0.5, 0);
const DIG = 150, RISE = 270, LAMP = 450, NAME = 600;
export const LENGTH = 720;
const { dig, rise, lamp, name } = all(), upright = (shot, camera) => ({ ...shot, needs: undefined, camera: { ...shot.camera, ...camera } });
const shots = {
  gate: {
    about: "Somebody runs towards us over the meadow, the lake and the mountain behind them.", seed: VALLEY.seed, time: 0.36, frames: 150, lead: 0.7, depth: true,
    maker: { at: p(1, null, 5), look: [Y + 180, 0], do: [{ at: -0.7, route: [flat(p(1.6, 0, -16))], sprint: true }] },
    camera: { follow: { who: "maker", soft: 0.1, rise: 0.25 }, path: [p(1.7, 1.4, 0.4), p(1.1, 1.5, 0.9)], look: [p(1.1, 1.75, 5), p(1.1, 1.75, 5)], ease: "linear", fov: 74 },
  },
  dig: upright(dig, { fov: 84 }),
  rise: upright(rise, { path: [q(1.5, 1.8, -9), q(2.5, 2.4, -10), q(3, 3.2, -11)], look: [q(0, 3, 1), q(0, 4.2, 2)], fov: 74 }),
  lamp: upright(lamp, { path: [T(10.6, -1.4, 12), T(10, -1.2, 11.4), T(10.6, 0.4, 12.6), T(12.4, 2.4, 14)], look: [T(6.4, 2.4, 5.4), T(6.2, 2.6, 5.2), T(3.8, 2.4, 2.6), T(2.2, 2, 0.8)], fov: [[0, 74], [5.5, 78]] }),
  name: upright(name, { path: [p(-9, 0, 13), p(-9, 0.6, 10)], look: [p(-9, 5, 44), p(-9, 5.4, 44)], fov: 78 }),
};
shots.name.title = { ...name.title, at: p(-9, 7, 44), width: 28, small: "under" };
const cut = [
  { shot: "gate", frames: DIG, looks: [{ at: 0, split: { panes: ["pixel", "voxel", "toon", "real"], layout: "quarters", fit: "whole", open: 24, ease: "inOut", first: "voxel" } }] },
  { shot: "dig", from: 10, frames: RISE - DIG, looks: [{ at: 0, style: "voxel" }, { at: 60, style: "pixel" }] },
  { shot: "rise", from: 90, frames: LAMP - RISE, looks: [{ at: 0, style: "toon" }, { at: 90, style: "real", by: "blocks", over: 50 }] },
  { shot: "lamp", from: CATCHES - 50, frames: NAME - LAMP, looks: [{ at: 0, style: "pixel" }, { at: 56, style: "toon", by: "ring", over: 50, center: LIGHT }] },
  { shot: "name", from: 20, frames: LENGTH - NAME, looks: [{ at: 0, style: "toon" }, { at: 60, style: "pixel", by: "diagonal", over: 40 }] },
];
export default {
  name: "teaser-tall", size: [1080, 1920], cut, shots: needed(cut, shots),
  store: { mib: 15 },
  sound: {
    out: 0.3, loop: 0.6,
    music: [{ plan: "first light", seed: 1, chord: 0, at: 0, until: LAMP + 50, out: 0.3, strike: [DIG, RISE, LAMP] }, { plan: "rekindled", seed: 1, chord: 0, at: LAMP + 50, from: LAMP + 50, strike: [NAME] }],
    cues: [...[DIG + 60, RISE + 90, NAME + 60].map((at) => ({ at, id: "ui.look", gain: -2 })), { at: LAMP + 50, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }],
  },
  // Whole for a second for every 15 letters in both languages, see selfcheck.mjs, so they are laid fast.
  words: [{ line: "looks", at: 0, until: 146, lay: 10 }, { line: "dig", at: DIG + 6, until: RISE - 4, lay: 14 }, { line: "build", at: RISE + 6, until: LAMP - 4, lay: 14 }, { line: "night", at: LAMP + 4, until: NAME - 4, lay: 14 }].map((w) => ({ place: "high", size: 1.6, wide: 0.8, ...w })),
};

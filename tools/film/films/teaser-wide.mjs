/**
 * THE WIDE TEASER of the store page: 20 seconds, without sound for most who see it, and small among many others. So it tells one thing at a time,
 * in large pictures and few words. Its scenes are the ones of the trailer, see scenes.mjs.
 *
 *      0  run      one world, four looks           780  lamp     the last brazier, and the light
 *    270  dig      diamonds                        960  name     over the lake
 *    390  rise     a house beside the lake
 *    600  fight    night at the door               film cut teaser-wide
 */
import { needed } from "../lib/timeline.mjs";
import { CATCHES, TOWER, round, shots } from "./scenes.mjs";

const LIGHT = round(TOWER)(0, 0.5, 0), DIG = 270, RISE = 390, FIGHT = 600, LAMP = 780, NAME = 960;
export const LENGTH = 1200;
const cut = [
  { shot: "run", frames: DIG, looks: [{ at: 0, style: "pixel" }, { at: 60, style: "voxel", by: "diagonal", over: 40 }, { at: 130, style: "toon", by: "blocks", over: 60 }, { at: 206, style: "real", by: "depth", over: 50 }] },
  { shot: "dig", from: 10, frames: RISE - DIG, looks: [{ at: 0, style: "pixel" }, { at: 60, style: "voxel" }] },
  { shot: "rise", from: 60, frames: FIGHT - RISE, looks: [{ at: 0, style: "toon" }, { at: 110, style: "pixel", by: "tiles", over: 40 }] },
  { shot: "fight", from: 50, frames: LAMP - FIGHT, looks: [{ at: 0, style: "voxel" }, { at: 90, style: "real" }] },
  { shot: "lamp", from: CATCHES - 40, frames: NAME - LAMP, looks: [{ at: 0, style: "pixel" }, { at: 46, style: "toon", by: "ring", over: 60, center: LIGHT }] },
  { shot: "name", frames: LENGTH - NAME, looks: [{ at: 0, style: "real" }, { at: 36, style: "toon", by: "diagonal", over: 40 }, { at: 180, style: "pixel", by: "diagonal", over: 40 }] },
];
export default {
  name: "teaser-wide", size: [1920, 1080], cut, shots: needed(cut, shots()), borrow: ["trailer"],
  // Six films in two languages and the game itself have to fit into the 200 MiB of one upload.
  store: { mib: 24 },
  sound: {
    out: 0.7,
    music: [{ plan: "first light", seed: 1, chord: 0, at: 0, until: LAMP + 40, out: 0.4, strike: [DIG, RISE, FIGHT] }, { plan: "rekindled", seed: 1, chord: 0, at: LAMP + 40, from: LAMP + 40, out: 1, strike: [NAME] }],
    cues: [...[60, 130, 206, DIG + 60, RISE + 110, FIGHT + 90, NAME + 36, NAME + 180].map((at) => ({ at, id: "ui.look", gain: -2 })), { at: LAMP + 40, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }],
  },
  words: [{ line: "looks", at: 4, until: 136, lay: 24, y: 0.15 }, { line: "dig", at: DIG + 6, until: RISE - 10, lay: 14 }, { line: "build", at: RISE + 6, until: RISE + 150, lay: 14 }, { line: "night", at: FIGHT + 5, until: LAMP + 30, lay: 22, y: 0.94 }].map((w) => ({ size: 1.6, wide: 0.8, ...w })),
};

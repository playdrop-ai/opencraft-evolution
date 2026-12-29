/**
 * AFTERLIGHT for the portrait slot of the listing: 16.9 seconds, 1080x1920, nothing but the game. Three friends dig for diamonds, build a cabin
 * and defend it at night. At sunrise they jump together as the world changes style. All of its takes come from afterlight-tall.mjs.
 *
 *     0  pig    72  dig    204  crew    354  breeze    438  night, without a gap    702  dawn, four jumps and four changes
 *
 *   film cut afterlight-phone --lang none
 */
import { needed } from "../lib/timeline.mjs";
import { BLOWS, BREAKS, LEAPS, flicker, turned } from "./afterlight-scenes.mjs";
import tall from "./afterlight-tall.mjs";
import { hammer } from "./launch-scenes.mjs";

const DIG = 72, CREW = 204, DUSK = 354, NIGHT = 438, DAWN = 702;
export const LENGTH = 1014;
/** Frames of the shots with which their clips begin. */
const ORE = 16, RISE = 40, WATCH = 40, STRIKE = 88;
const cut = [
  { shot: "pig", from: 56, frames: DIG, looks: [{ at: 0, style: "real" }, { at: 15, style: "pixel" }, { at: 30, style: "voxel" }, { at: 45, style: "toon" }, { at: 60, style: "real" }] },
  { shot: "dig", from: ORE, frames: CREW - DIG, impacts: BREAKS.map((f, i) => ({ at: f - ORE, place: [0.5, 0.5], kick: 7 + i, flash: 0.7, hold: 1 })), looks: [{ at: 0, style: "real" }, { at: BREAKS[0] - ORE, style: "pixel" }, { at: BREAKS[1] - ORE, style: "real" }] },
  { shot: "crew", from: RISE, frames: DUSK - CREW, looks: [{ at: 0, style: "Tavi-voxel" }, { at: 55, style: "Tavi-toon" }, { at: 110, style: "Tavi-real" }] },
  { shot: "breeze", from: 90, frames: NIGHT - DUSK, looks: [{ at: 0, style: "real" }] },
  { shot: "guard", from: WATCH, frames: STRIKE - WATCH, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "hold", from: STRIKE, frames: DAWN - NIGHT - (STRIKE - WATCH), ears: "Tavi", impacts: BLOWS.map((f, i) => ({ at: f - STRIKE, place: [0.5, 0.45], kick: [8, 9, 12][i] })), looks: [{ at: 0, style: "Tavi-real" }, { at: 52, style: "Mira" }, { at: 126, style: "Tavi-real" }] },
  { shot: "dawn", frames: LENGTH - DAWN, looks: [{ at: 0, style: "Tavi-real" }, ...["pixel", "voxel", "toon", "real"].map((look, i) => ({ at: LEAPS[i], style: `Tavi-${look}` }))] },
];

export default {
  name: "afterlight-phone", size: [1080, 1920], cut, shots: needed(cut, tall.shots), borrow: ["afterlight-tall"],
  store: { most: 28.55, mib: 27.75 },
  words: [],
  sound: {
    out: 0.8, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: -48, until: CREW, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: CREW, from: CREW, until: NIGHT, out: 0.3, strike: [DUSK] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: NIGHT, from: NIGHT, until: DAWN, out: 0.3 },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: DAWN, from: DAWN },
    ],
    cues: [
      ...flicker(0, 15, 30, 45, 60), { at: 62, id: "c.pig.idle", gain: 2 },
      ...BREAKS.slice(0, 2).map((f) => ({ at: DIG + f - ORE, id: "ui.look", gain: -4 })), ...hammer(CREW, RISE, DUSK - CREW), { at: CREW + 55, id: "ui.look", gain: -5 }, ...turned(CREW + 110, -2),
      { at: NIGHT, id: "dusk", gain: 3 }, { at: NIGHT + 14, id: "c.zombie.special", gain: -1 }, ...BLOWS.map((f, i) => ({ at: NIGHT + f - WATCH, id: "hit", gain: i })),
      ...LEAPS.flatMap((f) => turned(DAWN + f, -2)),
    ],
  },
};

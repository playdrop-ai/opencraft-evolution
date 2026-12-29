/**
 * AFTERLIGHT for the landscape slot of the listing: 1800 frames, 30 seconds, 1920x1080. Nothing but the game: no words, no interface, no
 * title, no end card. All of its takes come from afterlight.mjs.
 *
 *     0  pig      96  meet    300  dig     450  crew    636  ride    720  party   862  breeze, and the storm begins
 *  1010  fight  1104  hold   1310  lamp, it catches on 1390        1500  dawn
 *
 *   film cut afterlight-wide --lang none
 */
import { needed } from "../lib/timeline.mjs";
import { BLOWS, BREAKS, LEAPS, flicker, turned } from "./afterlight-scenes.mjs";
import long from "./afterlight.mjs";
import { hammer } from "./launch-scenes.mjs";
import { CATCHES } from "./scenes.mjs";

const MEET = 96, DIG = 300, CREW = 450, RIDE = 636, PARTY = 720, DUSK = 862, FIGHT = 1010, HOLD = 1104, LAMP = 1310, CATCH = 1390, DAWN = 1500;
export const LENGTH = 1800;
/** Frames of the shots with which their clips begin. */
const ORE = 4, STRIKE = 84;
const cut = [
  { shot: "pig", from: 40, frames: MEET, looks: [{ at: 0, style: "real" }, { at: 15, style: "pixel" }, { at: 30, style: "voxel" }, { at: 45, style: "toon" }, { at: 60, style: "real" }] },
  { shot: "meet", from: 20, frames: DIG - MEET, ears: "Tavi", looks: [{ at: 0, split: { panes: ["Tavi-pixel", "Tavi-voxel", "Tavi-toon", "Tavi-real"], layout: "slants", fit: "each", hero: 0.5, open: 20 } }, { at: 120, style: "Tavi-real", by: "tiles", over: 34 }] },
  // The first two diamonds turn the look, the third falls in Real.
  { shot: "dig", from: ORE, frames: CREW - DIG, impacts: BREAKS.map((f, i) => ({ at: f - ORE, place: [0.5, 0.5], kick: 7 + i, flash: 0.7, hold: 1 })), looks: [{ at: 0, style: "real" }, { at: BREAKS[0] - ORE, style: "pixel" }, { at: BREAKS[1] - ORE, style: "real" }] },
  { shot: "crew", frames: RIDE - CREW, ears: "Tavi", looks: [{ at: 0, style: "Mira" }, { at: 66, style: "Tavi" }] },
  { shot: "ride", from: 120, frames: PARTY - RIDE, looks: [{ at: 0, style: "real" }] },
  { shot: "party", from: 100, frames: DUSK - PARTY, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "breeze", from: 60, frames: FIGHT - DUSK, looks: [{ at: 0, style: "real" }] },
  { shot: "fight", from: 130, frames: HOLD - FIGHT, impacts: [{ at: 7, place: [0.6, 0.5], kick: 9 }, { at: 33, place: [0.6, 0.5], kick: 11 }], looks: [{ at: 0, style: "real" }] },
  { shot: "hold", from: STRIKE, frames: LAMP - HOLD, ears: "Tavi", impacts: [{ at: BLOWS[0] - STRIKE, place: [0.5, 0.45], kick: 8 }, { at: BLOWS[2] - STRIKE, place: [0.5, 0.45], kick: 12 }], looks: [{ at: 0, style: "Tavi-real" }, { at: 54, style: "Mira" }, { at: 130, style: "Tavi-real" }] },
  { shot: "lamp", from: CATCHES - (CATCH - LAMP), frames: DAWN - LAMP, impacts: [{ at: CATCH - LAMP, place: [0.5, 0.45], kick: 6, flash: 0.4, hold: 0 }], looks: [{ at: 0, style: "real" }] },
  { shot: "dawn", frames: LENGTH - DAWN, looks: [{ at: 0, style: "Tavi-toon" }, { at: LEAPS[0], style: "Tavi-pixel" }, { at: LEAPS[1], style: "Tavi-voxel" }, { at: LEAPS[2], style: "Tavi-real" }] },
];

export default {
  name: "afterlight-wide", size: [1920, 1080], cut, shots: needed(cut, long.shots), borrow: ["afterlight"],
  store: { most: 28.55, mib: 27.75 },
  words: [],
  sound: {
    out: 1.2, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: -24, until: DIG, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: DIG, from: DIG, until: DUSK, out: 0.5, strike: [CREW, RIDE, PARTY] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: DUSK, from: DUSK, until: CATCH, out: 0.3, strike: [FIGHT, HOLD, LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, strike: [DAWN] },
    ],
    cues: [
      ...flicker(0, 15, 30, 45, 60), { at: 66, id: "c.pig.idle", gain: 2 }, { at: MEET, id: "swing.sword", gain: -2 }, { at: MEET + 8, id: "friend", gain: -1 }, ...turned(MEET + 120, -2),
      ...BREAKS.slice(0, 2).map((f) => ({ at: DIG + f - ORE, id: "ui.look", gain: -4 })), ...hammer(CREW, 0, RIDE - CREW), { at: CREW + 150, id: "card", gain: 1 }, { at: RIDE + 4, id: "c.horse.special", gain: -2 },
      { at: DUSK, id: "dusk", gain: 3 }, { at: FIGHT + 7, id: "hit", gain: 2 }, { at: FIGHT + 33, id: "hit", gain: 2 }, { at: FIGHT + 48, id: "c.zombie.special", gain: -1 }, ...BLOWS.map((f, i) => ({ at: HOLD + f - STRIKE, id: "hit", gain: i })),
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }, ...LEAPS.slice(0, 3).flatMap((f) => turned(DAWN + f, -2)),
    ],
  },
};

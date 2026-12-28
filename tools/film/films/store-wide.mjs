/**
 * THE STORE FILM for the landscape slot of the listing: 30 seconds, 1920x1080, nothing but the game. No words, no interface, no title, no end card.
 * All of its takes come from evolution.mjs and launch.mjs, so nothing has to be recorded for it.
 *
 *      0  dash    a run through all four looks        990  hold    three friends keep the door at night
 *    360  dig     diamonds                           1200  lamp    the last brazier, it catches on 1254
 *    510  crew    a house, seen by each of the three 1374  dawn    three leaps, four looks
 *    690  ride    on horseback along the wood
 *    810  party   the same evening in four looks
 *
 *   film cut store-wide --lang none
 */
import { needed } from "../lib/timeline.mjs";
import wide from "./evolution.mjs";
import { FALLS, LEAPS, hammer } from "./launch-scenes.mjs";
import launch from "./launch.mjs";

const DIG = 360, CREW = 510, RIDE = 690, PARTY = 810, HOLD = 990, LAMP = 1200, CATCH = 1254, DAWN = 1374;
export const LENGTH = 1800;
/** Frame of `hold` with which its clip begins: Tavi's first blow has just been struck. */
const STRIKE = 90;
const clip = (shot) => wide.cut.find((c) => c.shot === shot), shots = { ...wide.shots, ...launch.shots };
const cut = [
  clip("dash"), clip("dig"),
  { shot: "crew", frames: RIDE - CREW, ears: "Tavi", looks: [{ at: 0, style: "Mira" }, { at: 52, style: "Juno" }, { at: 116, style: "Tavi" }] },
  clip("ride"),
  { shot: "party", frames: HOLD - PARTY, looks: [{ at: 0, split: { panes: ["Tavi-pixel", "Tavi-voxel", "Tavi-toon", "Tavi-real"], layout: "slants", fit: "each", hero: 0.64, open: 24 } }, { at: 130, style: "Tavi-real", by: "tiles", over: 40 }] },
  { shot: "hold", from: STRIKE, frames: LAMP - HOLD, ears: "Tavi", impacts: [{ at: FALLS - STRIKE, place: [0.55, 0.5], kick: 10 }], looks: [{ at: 0, style: "Mira" }, { at: 120, style: "Tavi-real" }] },
  clip("lamp"),
  { shot: "dawn", frames: LENGTH - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, ...["voxel", "toon", "real"].map((look, i) => ({ at: LEAPS[i], style: `Tavi-${look}`, by: "ring", over: [44, 50, 60][i], center: "maker" }))] },
];

export default {
  name: "store-wide", size: [1920, 1080], cut, shots: needed(cut, shots), borrow: ["evolution", "launch"],
  store: { most: 31, mib: 28.5 },
  words: [],
  sound: {
    out: 1.2, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: 30, until: DIG, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: DIG, from: DIG, until: HOLD, out: 0.5, strike: [CREW, RIDE, PARTY] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: HOLD, from: HOLD, until: CATCH, out: 0.3, strike: [LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, strike: [DAWN] },
    ],
    cues: [
      { at: 0, id: "thump", gain: -1 }, { at: 0, id: "updraft", gain: -3 },
      ...[60, 150, 270, ...LEAPS.map((f) => DAWN + f)].flatMap((at) => [{ at, id: "ui.look", gain: 0 }, { at, id: "gust.blow", gain: -9 }]),
      { at: DIG + 77, id: "ui.look", gain: -4 }, ...hammer(CREW, 0, RIDE - CREW), { at: CREW + 150, id: "card", gain: 1 }, { at: RIDE + 4, id: "c.horse.special", gain: -2 },
      { at: PARTY + 120, id: "friend", gain: 1 }, { at: PARTY + 130, id: "ui.look", gain: -3 },
      { at: HOLD, id: "dusk", gain: 3 }, { at: HOLD + 14, id: "c.zombie.special", gain: -1 }, { at: HOLD + FALLS - STRIKE, id: "hit", gain: 1 },
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 },
    ],
  },
};

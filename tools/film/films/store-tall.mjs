/**
 * THE STORE FILM for the portrait slot of the listing: 14.1 seconds, 1080x1920, nothing but the game. No words, no interface, no title, no end card.
 * All of its takes come from evolution-tall.mjs and launch-tall.mjs, so nothing has to be recorded for it.
 *
 *     0  dash   somebody leaps towards us            396  ride   on horseback along the wood
 *   180  dig    diamonds                             486  hold   three friends keep the door at night
 *   300  crew   the house goes up                    606  dawn   they leap from look to look
 *
 * "first light" strikes on 20, where the first look changes, and opens wide on 110 with the second.
 *
 *   film cut store-tall --lang none
 */
import { needed } from "../lib/timeline.mjs";
import tall from "./evolution-tall.mjs";
import { FALLS, LEAPS, hammer } from "./launch-scenes.mjs";
import launch from "./launch-tall.mjs";

const DIG = 180, CREW = 300, RIDE = 396, HOLD = 486, DAWN = 606;
export const LENGTH = 846;
/** Frames of the shots with which their clips begin. */
const RUN = 40, STRIKE = 180, LEAP = 150;
const shots = { ...tall.shots, ...launch.shots };
const cut = [
  { shot: "dash", from: RUN, frames: DIG, looks: [{ at: 0, style: "pixel" }, { at: 60 - RUN, style: "voxel", by: "ring", over: 40, center: "maker" }, { at: 150 - RUN, style: "toon", by: "ring", over: 50, center: "maker" }] },
  { shot: "dig", from: 20, frames: CREW - DIG, impacts: [{ at: 8, place: [0.5, 0.5], kick: 7, flash: 0.7, hold: 1 }, { at: 57, place: [0.5, 0.5] }], looks: [{ at: 0, style: "pixel" }, { at: 57, style: "voxel" }] },
  { shot: "crew", from: 90, frames: RIDE - CREW, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "ride", from: 120, frames: HOLD - RIDE, looks: [{ at: 0, style: "real" }] },
  { shot: "hold", from: STRIKE, frames: DAWN - HOLD, impacts: [{ at: FALLS - STRIKE, place: [0.55, 0.5], kick: 10 }], looks: [{ at: 0, style: "Tavi-real" }] },
  { shot: "dawn", from: LEAP, frames: LENGTH - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, { at: LEAPS[1] - LEAP, style: "Tavi-toon", by: "ring", over: 44, center: "maker" }, { at: LEAPS[2] - LEAP, style: "Tavi-real", by: "ring", over: 54, center: "maker" }] },
];

export default {
  name: "store-tall", size: [1080, 1920], cut, shots: needed(cut, shots), borrow: ["evolution-tall", "launch-tall"],
  store: { most: 31, mib: 28.5 },
  words: [],
  sound: {
    out: 0.8, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: -10, until: CREW, out: 0.3, strike: [DIG] },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: CREW, from: CREW, until: HOLD, out: 0.3, strike: [RIDE] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: HOLD, from: HOLD, until: DAWN, out: 0.3 },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: DAWN, from: DAWN },
    ],
    cues: [
      { at: 0, id: "thump", gain: -1 }, { at: 0, id: "updraft", gain: -3 },
      ...[60 - RUN, 150 - RUN, DAWN + LEAPS[1] - LEAP, DAWN + LEAPS[2] - LEAP].flatMap((at) => [{ at, id: "ui.look", gain: 0 }, { at, id: "gust.blow", gain: -9 }]),
      { at: DIG + 57, id: "ui.look", gain: -4 }, ...hammer(CREW, 90, RIDE - CREW), { at: CREW + 60, id: "card", gain: 1 }, { at: RIDE + 4, id: "c.horse.special", gain: -2 },
      { at: HOLD, id: "dusk", gain: 2 }, { at: HOLD + FALLS - STRIKE, id: "hit", gain: 1 },
    ],
  },
};

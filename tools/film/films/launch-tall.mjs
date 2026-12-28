/**
 * THE LAUNCH SHORT for TikTok, Shorts and Reels: 14.4 seconds, 1080x1920. A blow lands in its sixth frame. Two lines of words, both between
 * the top eighth and the lowest quarter that a feed covers. It ends by itself and needs no end card.
 *
 *     0  fight   three blows at the door, alone       396  ride    on horseback along the wood
 *    90  hold    Mira's eyes: the friends are there   486  lamp    the last brazier, it catches on 534
 *   150  hold    all three strike at once             624  dawn    three friends leap from look to look
 *   210  dig     diamonds
 *   300  crew    the house goes up
 *
 * "first light" strikes on 0, 30 and 60, opens wide on 90, where the friends come in, and brightens on 210. The leaps lie on 654 and 774.
 *
 *   film record launch-tall hold --only Tavi,Mira, film record launch-tall dawn --only Tavi, film cut launch-tall --lang en
 */
import { needed } from "../lib/timeline.mjs";
import tall from "./evolution-tall.mjs";
import { FALLS, LEAPS, dawn, hammer, hold } from "./launch-scenes.mjs";
import { CATCHES, TOWER, from, round, yard } from "./scenes.mjs";

const FRIENDS = 90, TOGETHER = 150, DIG = 210, CREW = 300, RIDE = 396, LAMP = 486, CATCH = 534, DAWN = 624;
export const LENGTH = 864;
const q = from(yard()), LIGHT = round(TOWER)(0, 0.5, 0);
/** Frames of `hold` and `dawn` with which their clips begin. */
const STRIKE = 222, LEAP = 150;

const shots = {
  ...tall.shots,
  hold: hold({ fov: 88, camera: { path: [q(-2.1, 1.7, -9.8), q(1.44, 1.5, -9.55)], look: [q(-1.5, 1.15, -4), q(-1.05, 1.04, -4.65), q(1.34, 1.06, -4.2), q(1.48, .95, -4.35)], lookTimes: [0, 3.4, 4.25, 5.2], ease: "linear", fov: 72 } }),
  dawn: dawn({ path: [q(-0.7, 1.5, -10.6), q(0.5, 2.2, -12.2), q(1.8, 3.2, -13.4)], look: [q(0.1, 1.4, -3), q(0, 2, -2), q(-0.1, 2.5, -1)], ease: "glide", fov: 62 }),
};
const cut = [
  { shot: "fight", from: 132, frames: FRIENDS, impacts: [{ at: 5, place: [0.6, 0.5], kick: 8 }, { at: 30, place: [0.6, 0.5], kick: 11 }], looks: [{ at: 0, style: "voxel" }, { at: 30, style: "real" }] },
  { shot: "hold", from: 96, frames: TOGETHER - FRIENDS, ears: "Tavi", looks: [{ at: 0, style: "Mira" }] },
  { shot: "hold", from: STRIKE, frames: DIG - TOGETHER, ears: "Tavi", impacts: [{ at: FALLS - STRIKE, place: [0.55, 0.5], kick: 11 }], looks: [{ at: 0, style: "Tavi-voxel" }] },
  { shot: "dig", from: 20, frames: CREW - DIG, impacts: [{ at: 8, place: [0.5, 0.5], kick: 7, flash: 0.7, hold: 1 }, { at: 57, place: [0.5, 0.5] }], looks: [{ at: 0, style: "pixel" }, { at: 57, style: "voxel" }] },
  { shot: "crew", from: 90, frames: RIDE - CREW, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "ride", from: 120, frames: LAMP - RIDE, looks: [{ at: 0, style: "real" }] },
  { shot: "lamp", from: CATCHES - (CATCH - LAMP), frames: DAWN - LAMP, looks: [{ at: 0, style: "pixel" }, { at: CATCH - LAMP + 6, style: "toon", by: "ring", over: 60, center: LIGHT }] },
  { shot: "dawn", from: LEAP, frames: LENGTH - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, { at: LEAPS[1] - LEAP, style: "Tavi-toon", by: "ring", over: 44, center: "maker" }, { at: LEAPS[2] - LEAP, style: "Tavi-real", by: "ring", over: 54, center: "maker" }] },
];

export default {
  name: "launch-tall", size: [1080, 1920], cut, shots: needed(cut, shots), borrow: ["evolution-tall"],
  store: { most: 31, mib: 28.5 },
  words: [
    { line: "friends", at: FRIENDS + 6, until: DIG - 4, lay: 14, place: "high", size: 1.3, wide: 0.8 },
    // Small enough for one row, under the feet of the three.
    { line: "launch", at: DAWN + 88, until: LENGTH, lay: 18, place: "waist", stay: true, plate: 0.3, size: 0.7, wide: 0.8, fr: { size: 0.55 } },
  ],
  sound: {
    out: 0.8, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: -30, until: DIG, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: DIG, from: DIG, until: CATCH, out: 0.4, strike: [CREW, RIDE, LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, strike: [DAWN] },
    ],
    cues: [
      { at: 0, id: "thump", gain: 0 }, { at: 5, id: "hit", gain: 1 }, { at: 30, id: "hit", gain: 1 }, { at: 30, id: "ui.look", gain: -5 }, { at: FRIENDS, id: "friend", gain: 1 }, { at: TOGETHER + FALLS - STRIKE, id: "hit", gain: 2 },
      { at: DIG + 57, id: "ui.look", gain: -4 }, ...hammer(CREW, 90, RIDE - CREW), { at: CREW + 60, id: "card", gain: 1 }, { at: RIDE + 4, id: "c.horse.special", gain: -2 },
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 },
      ...[LEAPS[1], LEAPS[2]].flatMap((f) => [{ at: DAWN + f - LEAP, id: "ui.look", gain: 0 }, { at: DAWN + f - LEAP, id: "gust.blow", gain: -9 }]),
    ],
  },
};

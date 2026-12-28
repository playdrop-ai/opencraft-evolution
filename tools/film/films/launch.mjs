/**
 * THE LAUNCH FILM for YouTube: 50 seconds, 1920x1080. One day and one night of three friends. It begins with somebody who leaps alone through
 * the four looks and ends with three who do it together. The last shot holds on the name of the game before the end card. See LAUNCH.md.
 *
 *      0  dash    alone, through all four looks       1486  fight    night, alone at the door
 *    360  meet    two friends come along              1654  hold     the friends keep it together
 *    600  dig     diamonds, through the maker's eyes  1954  lamp     the last brazier, and the light
 *    750  crew    a house, seen by each of the three  2194  dawn     three leaps, four looks
 *    936  farm    carrots                             2614  sunrise  the name of the game
 *   1116  ride    on horseback along the wood
 *   1246  party   the evening before their house
 *
 * The storm begins on 1486 and two of its chords, of 264 frames each, end on 2014, where the lamp catches. "rekindled" goes in beats of
 * about 30 frames from there: the leaps lie on 2254, 2374 and 2494.
 *
 *   film record launch meet hold --only Tavi,Mira, film record launch dawn --only Tavi, film record launch farm sunrise, film cut launch --lang en
 */
import { needed } from "../lib/timeline.mjs";
import wide from "./evolution.mjs";
import { FALLS, LEAPS, dawn, farm, hammer, hold, meet, sunrise } from "./launch-scenes.mjs";
import { CATCHES, TOWER, from, round, yard } from "./scenes.mjs";

const MEET = 360, DIG = 600, CREW = 750, FARM = 936, RIDE = 1116, PARTY = 1246, FIGHT = 1486, HOLD = 1654, LAMP = 1954, CATCH = 2014, DAWN = 2194, NAME = 2614;
export const LENGTH = 3000;
const q = from(yard()), LIGHT = round(TOWER)(0, 0.5, 0), clip = (shot) => wide.cut.find((c) => c.shot === shot);

const shots = {
  ...wide.shots, meet, farm, sunrise,
  hold: hold({ fov: 74, camera: { path: [q(-0.8, 1.75, -8.6), q(0.16, 1.46, -7.85)], look: [q(0.6, 1.25, -3), q(0.96, 1.1, -3.95)], ease: "linear", fov: 58 } }),
  dawn: dawn({ path: [q(-1.4, 1.4, -8.4), q(0.4, 2.3, -11.2), q(2.6, 3.9, -14)], look: [q(0.1, 1.3, -3), q(0, 2.1, -1.5), q(-0.6, 2.6, 0)], ease: "glide", fov: 56 }),
};
const cut = [
  clip("dash"),
  { shot: "meet", frames: DIG - MEET, ears: "Tavi", looks: [{ at: 0, style: "Tavi" }, { at: 156, style: "Mira" }] },
  clip("dig"),
  { shot: "crew", frames: FARM - CREW, ears: "Tavi", looks: [{ at: 0, style: "Mira" }, { at: 50, style: "Juno" }, { at: 116, style: "Tavi" }] },
  { shot: "farm", from: 12, frames: RIDE - FARM, looks: [{ at: 0, style: "voxel" }, { at: 90, style: "toon", by: "blocks", over: 60 }] },
  { shot: "ride", from: 100, frames: PARTY - RIDE, looks: [{ at: 0, style: "real" }] },
  // Every strip shows Tavi, who stands a little to the right of the middle.
  { shot: "party", frames: FIGHT - PARTY, looks: [{ at: 0, split: { panes: ["Tavi-pixel", "Tavi-voxel", "Tavi-toon", "Tavi-real"], layout: "slants", fit: "each", hero: 0.64, open: 24 } }, { at: 150, style: "Tavi-real", by: "tiles", over: 40 }] },
  { shot: "fight", from: 50, frames: HOLD - FIGHT, impacts: [{ at: 112, place: [0.6, 0.5], kick: 11 }], looks: [{ at: 0, style: "voxel" }, { at: 112, style: "real" }] },
  { shot: "hold", frames: LAMP - HOLD, ears: "Tavi", impacts: [{ at: FALLS, place: [0.55, 0.5], kick: 10 }], looks: [{ at: 0, style: "Tavi-voxel" }, { at: 78, style: "Mira" }, { at: 210, style: "Tavi-real" }] },
  { shot: "lamp", from: CATCHES - (CATCH - LAMP), frames: DAWN - LAMP, looks: [{ at: 0, style: "pixel" }, { at: CATCH - LAMP + 6, style: "toon", by: "ring", over: 60, center: LIGHT }] },
  { shot: "dawn", frames: NAME - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, ...["voxel", "toon", "real"].map((look, i) => ({ at: LEAPS[i], style: `Tavi-${look}`, by: "ring", over: [44, 50, 60][i], center: "maker" }))] },
  { shot: "sunrise", frames: LENGTH - NAME, looks: [{ at: 0, style: "toon" }, { at: 130, style: "real", by: "diagonal", over: 60 }] },
];

export default {
  name: "launch", size: [1920, 1080], cut, shots: needed(cut, shots), borrow: ["evolution"],
  words: [
    { line: "looks", at: 20, until: 150, lay: 16 }, { line: "friends", at: MEET + 14, until: MEET + 150, lay: 16 }, { line: "night", at: FIGHT + 12, until: FIGHT + 156, lay: 16 },
  ],
  sound: {
    out: 1.6, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: 30, until: MEET, out: 0.3 },
      // From chord 7 on four chords follow each other without a breath, which is as long as the day lasts.
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: MEET, from: MEET, until: FIGHT, out: 0.6, strike: [DIG, CREW, FARM, RIDE, PARTY] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: FIGHT, from: FIGHT, until: CATCH, out: 0.3, strike: [HOLD, LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, strike: [DAWN, NAME] },
    ],
    cues: [
      { at: 0, id: "thump", gain: -1 }, { at: 0, id: "updraft", gain: -3 },
      ...[60, 150, 270, ...LEAPS.map((f) => DAWN + f)].flatMap((at) => [{ at, id: "ui.look", gain: 0 }, { at, id: "gust.blow", gain: -9 }]),
      { at: MEET + 8, id: "friend", gain: 0 }, { at: DIG + 77, id: "ui.look", gain: -4 }, ...hammer(CREW, 0, FARM - CREW), { at: CREW + 150, id: "card", gain: 1 },
      { at: FARM + 90, id: "ui.look", gain: -5 }, { at: RIDE + 4, id: "c.horse.special", gain: -2 }, { at: PARTY + 150, id: "ui.look", gain: -3 }, { at: PARTY + 212, id: "c.wolf.idle", gain: -3 },
      { at: FIGHT, id: "dusk", gain: 3 }, { at: FIGHT + 14, id: "c.zombie.special", gain: -1 }, { at: FIGHT + 112, id: "hit", gain: 1 }, { at: HOLD + 60, id: "c.zombie.special", gain: -3 }, { at: HOLD + FALLS, id: "hit", gain: 1 },
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 },
      { at: NAME + 108, id: "lamp.on", gain: 1 }, { at: NAME + 130, id: "ui.look", gain: -6 },
    ],
  },
};

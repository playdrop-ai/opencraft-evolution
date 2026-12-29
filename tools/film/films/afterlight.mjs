/**
 * AFTERLIGHT for YouTube: 58 seconds, 1920x1080. A pig looks into the lens and its world changes three times within a second. Three friends
 * run into that world, dig, build and come home; they keep the door at night and bring the light back. Then the pig is asked what it thinks.
 *
 *      0  pig     120  meet    360  cloudline   570  dash    810  vein    900  dig    1056  crew    1244  ride    1364  farm
 *   1532  party  1790  breeze  2006  fight     2100  night  2404  lamp, it catches on 2534   2714  dawn    3014  pig    3086  name
 *
 * "first light" opens wide on 120 and brightens on 240, where the meadow turns Real. Two chords of the storm, 264 frames each, end on 2534.
 * All takes of afterlight-wide.mjs are in here.
 */
import { needed } from "../lib/timeline.mjs";
import { ALL, BLOWS, BREAKS, BREEZE, CLOUDLINE, DIG as CAVE, LEAPS, PIG, filmed, flicker, leap, nightOf, turned } from "./afterlight-scenes.mjs";
import wide from "./evolution.mjs";
import { farm, hammer, meet, sunrise } from "./launch-scenes.mjs";
import { CATCHES, from, shots as scenes, yard } from "./scenes.mjs";

const q = from(yard()), old = wide.shots;
const MEET = 120, CLOUD = 360, DASH = 570, VEIN = 810, DIG = 900, CREW = 1056, RIDE = 1244, FARM = 1364, PARTY = 1532, DUSK = 1790, STORM = 2006, NIGHT = 2100, LAMP = 2404, CATCH = LAMP + CATCHES, DAWN = 2714, GAG = 3014, NAME = 3086;
export const LENGTH = 3484;

const shots = {
  pig: PIG, dig: CAVE, cloudline: CLOUDLINE, breeze: BREEZE,
  meet: filmed(meet, "Tavi", ALL),
  dash: { ...old.dash, depth: false }, ride: old.ride, fight: old.fight, farm: { ...farm, depth: false }, lamp: { ...old.lamp, depth: false },
  vein: { ...scenes().dig, about: "The same work from outside: the pick in somebody's hands, a torch behind it." },
  crew: filmed(old.crew, "Tavi", ["real"]), party: filmed(old.party, "Tavi", ["real"]),
  ...nightOf({ eyes: 70, mira: 74, camera: { path: [q(-0.8, 1.75, -8.6), q(0.16, 1.46, -7.85)], look: [q(0.6, 1.25, -3), q(0.96, 1.1, -3.95)], ease: "linear", fov: 58 } }),
  dawn: leap({ path: [q(-1.3, 1.4, -8.2), q(-0.1, 1.9, -9.6), q(1.2, 2.6, -11.2)], look: [q(0.1, 1.3, -3), q(0.05, 1.75, -2.4), q(-0.1, 2.1, -1.8)], ease: "glide", fov: 54 }),
  sunrise,
};
const cut = [
  // The first pane is Real, so it stays where it is and the others slide in beside it.
  { shot: "pig", from: 18, frames: MEET, looks: [{ at: 0, style: "pixel" }, { at: 15, style: "voxel" }, { at: 30, style: "toon" }, { at: 45, style: "real" }, { at: 82, split: { panes: ["real", "toon", "voxel", "pixel"], layout: "slants", fit: "each", hero: 0.56, open: 14 } }] },
  { shot: "meet", frames: CLOUD - MEET, ears: "Tavi", looks: [{ at: 0, style: "Tavi-pixel" }, { at: 40, style: "Tavi-voxel", by: "diagonal", over: 18 }, { at: 80, style: "Tavi-toon", by: "diagonal", over: 18 }, { at: 120, style: "Tavi-real", by: "diagonal", over: 26 }] },
  { shot: "cloudline", from: 12, frames: DASH - CLOUD, looks: [{ at: 0, style: "real" }] },
  { shot: "dash", from: 120, frames: VEIN - DASH, looks: [{ at: 0, style: "real" }] },
  { shot: "vein", from: 40, frames: DIG - VEIN, looks: [{ at: 0, style: "real" }] },
  { shot: "dig", from: 4, frames: CREW - DIG, impacts: [{ at: BREAKS[0] - 4, place: [0.5, 0.5], kick: 8, flash: 0.8, hold: 1 }, { at: BREAKS[2] - 4, place: [0.5, 0.5], kick: 9 }], looks: [{ at: 0, style: "pixel" }, { at: BREAKS[0] - 4, style: "real" }] },
  { shot: "crew", frames: RIDE - CREW, ears: "Tavi", looks: [{ at: 0, style: "Mira" }, { at: 58, style: "Tavi" }] },
  { shot: "ride", from: 100, frames: FARM - RIDE, looks: [{ at: 0, style: "real" }] },
  { shot: "farm", from: 12, frames: PARTY - FARM, looks: [{ at: 0, style: "real" }] },
  { shot: "party", frames: DUSK - PARTY, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "breeze", from: 6, frames: STORM - DUSK, looks: [{ at: 0, style: "real" }] },
  { shot: "fight", from: 130, frames: NIGHT - STORM, impacts: [{ at: 7, place: [0.6, 0.5], kick: 9 }, { at: 33, place: [0.6, 0.5], kick: 11 }], looks: [{ at: 0, style: "real" }] },
  // One night without a gap: frames 0 to 46, 46 to 86 and 86 to 304 of the same scene.
  { shot: "hold", frames: 46, looks: [{ at: 0, style: "Mira" }] },
  { shot: "guard", from: 46, frames: 40, looks: [{ at: 0, style: "Tavi" }] },
  { shot: "hold", from: 86, frames: 218, ears: "Tavi", impacts: BLOWS.map((f, i) => ({ at: f - 86, place: [0.5, 0.45], kick: [8, 9, 12][i] })), looks: [{ at: 0, style: "Tavi-real" }, { at: 52, style: "Mira" }, { at: 128, style: "Tavi-real" }] },
  { shot: "lamp", frames: DAWN - LAMP, impacts: [{ at: CATCHES, place: [0.5, 0.45], kick: 6, flash: 0.4, hold: 0 }], looks: [{ at: 0, style: "real" }] },
  { shot: "dawn", frames: GAG - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, { at: LEAPS[0], style: "Tavi-voxel" }, { at: LEAPS[1], style: "Tavi-toon" }, { at: LEAPS[2], style: "Tavi-real" }] },
  { shot: "pig", from: 112, frames: NAME - GAG, looks: [{ at: 0, style: "real" }] },
  { shot: "sunrise", frames: LENGTH - NAME, looks: [{ at: 0, style: "real" }] },
];

export default {
  name: "afterlight", store: false, size: [1920, 1080], cut, shots: needed(cut, shots),
  words: [
    { line: "pig", at: 6, until: MEET - 2, lay: 12, size: 1.3 },
    { line: "looks", at: MEET + 16, until: MEET + 170, lay: 16, size: 1.15 },
    { line: "up", at: CLOUD + 24, until: DASH - 10, lay: 20, size: 1.15 },
    { line: "own", at: CREW + 62, until: RIDE - 6, lay: 14, size: 1.1 },
    { line: "falls", at: DUSK + 72, until: STORM, lay: 20, size: 1.15, stay: true },
    // Hands and blades are below, so this one stands in the sky.
    { line: "brought", at: NIGHT + 14, until: NIGHT + 134, lay: 14, place: "top" },
    { line: "unmoved", at: GAG + 6, until: NAME, lay: 10, size: 1.3, stay: true },
    { line: "play", at: NAME + 114, until: LENGTH, lay: 20, place: "end", stay: true, plate: 0.35, x: 0.523, y: 0.7, size: 1.3, wide: 0.52 },
    { line: "browser", at: NAME + 150, until: LENGTH, lay: 20, place: "end", stay: true, x: 0.523, y: 0.8, size: 0.85, wide: 0.52 },
  ],
  sound: {
    out: 1.6, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: 0, until: CLOUD, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: CLOUD, from: CLOUD, until: STORM, out: 0.4, strike: [DASH, VEIN, DIG, CREW, RIDE, FARM, PARTY, DUSK] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: STORM, from: STORM, until: CATCH, out: 0.3, strike: [NIGHT, LAMP] },
      // It rings out before the pig, and comes back whole with the name.
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, until: GAG, ring: 0.5, strike: [DAWN] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 4, at: NAME, from: NAME },
    ],
    cues: [
      ...flicker(0, 15, 30, 45), { at: 52, id: "c.pig.idle", gain: 2 }, { at: 82, id: "swing.sword", gain: -2 },
      { at: MEET + 6, id: "friend", gain: -1 }, ...[40, 80].flatMap((f) => turned(MEET + f, -5)), ...turned(MEET + 120, -1),
      { at: CLOUD, id: "updraft", gain: -1 }, { at: DASH + 30, id: "swing.hand", gain: 3 }, { at: DASH + 150, id: "swing.hand", gain: 3 },
      { at: DIG + BREAKS[0] - 4, id: "ui.look", gain: -4 }, ...hammer(CREW, 0, RIDE - CREW), { at: CREW + 150, id: "card", gain: 1 },
      { at: RIDE + 4, id: "c.horse.special", gain: -2 }, { at: PARTY + 212, id: "c.wolf.idle", gain: -3 },
      { at: DUSK + 72, id: "dusk", gain: 3 }, { at: STORM + 7, id: "hit", gain: 2 }, { at: STORM + 33, id: "hit", gain: 2 }, { at: STORM + 48, id: "c.zombie.special", gain: -1 },
      { at: NIGHT + 60, id: "c.zombie.special", gain: -3 }, ...BLOWS.map((f, i) => ({ at: NIGHT + f, id: "hit", gain: i })),
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }, ...LEAPS.slice(0, 3).flatMap((f) => turned(DAWN + f, -2)),
      { at: GAG + 34, id: "c.pig.special", gain: 3 }, { at: NAME + 108, id: "lamp.on", gain: 1 },
    ],
  },
};

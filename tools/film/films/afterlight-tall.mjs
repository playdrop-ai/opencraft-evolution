/**
 * AFTERLIGHT for Shorts, Reels and TikTok: 20.5 seconds, 1080x1920. Nobody warned the pig. It ends on its back and begins with its face, so it
 * goes round. Words stand between the top eighth and the lowest quarter that a feed covers.
 *
 *     0  pig     120  crew, a look every 40 frames    280  cloudline    400  dig    524  night, three cameras
 *   718  lamp, it catches on 788                      878  dawn        1160  pig
 *
 * All takes of afterlight-phone.mjs are in here, also the ones that only that film shows (`LENT`).
 */
import { needed } from "../lib/timeline.mjs";
import { ALL, BLOWS, BREAKS, BREEZE, CLOUDLINE, DIG as CAVE, LEAPS, PIG, filmed, flicker, leap, nightOf, turned } from "./afterlight-scenes.mjs";
import tall from "./evolution-tall.mjs";
import { hammer } from "./launch-scenes.mjs";
import { CATCHES, from, yard } from "./scenes.mjs";

const q = from(yard()), old = tall.shots;
const CREW = 120, CLOUD = 280, DIG = 400, NIGHT = 524, LAMP = 718, CATCH = 788, DAWN = 878, GAG = 1160;
export const LENGTH = 1232;

const shots = {
  pig: { ...PIG, camera: { ...PIG.camera, path: [[0.30, 46.1, 10.1], [0.55, 45.8, 9.5], [0.80, 45.62, 8.75]], look: [[0.76, 45.92, 7.22], [0.9, 45.9, 7.22]], fov: [[0, 66], [3, 60]] } },
  dig: { ...CAVE, fov: 82 },
  cloudline: { ...CLOUDLINE, camera: { ...CLOUDLINE.camera, fov: 72, turn: { ...CLOUDLINE.camera.turn, yaw: [[0, 26], [1, 20], [3.8, 2]] } } },
  breeze: { ...BREEZE, camera: { ...BREEZE.camera, fov: 68, turn: { ...BREEZE.camera.turn, yaw: [[0, 84], [1.6, 102], [3.8, 123]] } } },
  crew: filmed(old.crew, "Tavi", ALL, { camera: { path: [q(0.9, 1.5, -10.4), q(1.2, 2.3, -11.2), q(1.6, 3, -12.2)], look: [q(0.1, 1.7, -1), q(0, 2.6, 0)], ease: "inOut", fov: 74 } }),
  lamp: { ...old.lamp, depth: false },
  ...nightOf({ eyes: 88, mira: 88, camera: { path: [q(-2.1, 1.7, -9.8), q(1.44, 1.5, -9.55)], look: [q(-1.5, 1.15, -4), q(-1.05, 1.04, -4.65), q(1.34, 1.06, -4.2), q(1.48, 0.95, -4.35)], lookTimes: [0, 3.4, 4.25, 5.2], ease: "linear", fov: 68 } }),
  dawn: leap({ path: [q(-0.4, 1.4, -9.6), q(0.1, 1.7, -10.2), q(0.6, 2.2, -11)], look: [q(0.05, 1.5, -3), q(0.05, 1.9, -2.4)], ease: "glide", fov: 62 }),
};
/** Frames of the shots with which their clips begin. */
const ORE = 20, LEAP = 30;
const cut = [
  { shot: "pig", from: 20, frames: CREW, looks: [{ at: 0, style: "pixel" }, { at: 15, style: "voxel" }, { at: 30, style: "toon" }, { at: 45, style: "real" }, { at: 84, split: { panes: ALL, layout: "quarters", fit: "whole", first: "real", open: 14 } }] },
  // The roof closes, all three jump, and it is Real.
  { shot: "crew", from: 30, frames: CLOUD - CREW, looks: ALL.map((look, i) => ({ at: i * 40, style: `Tavi-${look}` })) },
  { shot: "cloudline", from: 60, frames: DIG - CLOUD, looks: [{ at: 0, style: "real" }] },
  { shot: "dig", from: ORE, frames: NIGHT - DIG, impacts: [{ at: BREAKS[0] - ORE, place: [0.5, 0.5], kick: 7, flash: 0.7, hold: 1 }, { at: BREAKS[2] - ORE, place: [0.5, 0.5], kick: 10 }], looks: [{ at: 0, style: "real" }] },
  { shot: "hold", from: 84, frames: 60, impacts: [{ at: BLOWS[0] - 84, place: [0.5, 0.45], kick: 9 }, { at: BLOWS[1] - 84, place: [0.5, 0.45], kick: 10 }], looks: [{ at: 0, style: "Tavi-real" }] },
  { shot: "hold", from: 150, frames: 64, ears: "Tavi", looks: [{ at: 0, style: "Mira" }] },
  { shot: "guard", from: 220, frames: 70, impacts: [{ at: BLOWS[2] - 220, place: [0.55, 0.5], kick: 12 }], looks: [{ at: 0, style: "Tavi" }] },
  { shot: "lamp", from: CATCHES - (CATCH - LAMP), frames: DAWN - LAMP, impacts: [{ at: CATCH - LAMP, place: [0.5, 0.45], kick: 6, flash: 0.4, hold: 0 }], looks: [{ at: 0, style: "real" }] },
  { shot: "dawn", from: LEAP, frames: GAG - DAWN, looks: [{ at: 0, style: "Tavi-pixel" }, { at: LEAPS[0] - LEAP, style: "Tavi-voxel" }, { at: LEAPS[1] - LEAP, style: "Tavi-toon" }, { at: LEAPS[2] - LEAP, style: "Tavi-real" }] },
  { shot: "pig", from: 112, frames: LENGTH - GAG, looks: [{ at: 0, style: "real" }] },
];
const LENT = [{ shot: "breeze", looks: [{ style: "real" }] }, { shot: "dig", looks: [{ style: "pixel" }] }];

export default {
  name: "afterlight-tall", store: false, size: [1080, 1920], cut, shots: needed([...cut, ...LENT], shots),
  words: [
    { line: "pig", at: 4, until: CREW - 4, lay: 10, size: 1.1 },
    { line: "looks", at: CREW + 8, until: CLOUD - 8, lay: 12, size: 1.1 },
    { line: "up", at: CLOUD + 6, until: DIG - 2, lay: 12, size: 1.1 },
    { line: "brought", at: NIGHT + 62, until: LAMP - 4, lay: 12, size: 1.1 },
    { line: "game", at: DAWN + 102, until: GAG - 2, lay: 14, size: 0.95 },
    // One row each, right under the name, so that nobody in the picture is covered. They stay through the last joke.
    { line: "play", at: DAWN + 166, until: LENGTH, lay: 14, stay: true, y: 0.31, size: 0.56, fr: { size: 0.36 } },
    { line: "browser", at: DAWN + 180, until: LENGTH, lay: 14, stay: true, y: 0.352, size: 0.38, fr: { y: 0.387, size: 0.4 } },
    { line: "unmoved", at: GAG + 6, until: LENGTH, lay: 10, stay: true, size: 0.75 },
  ].map((w) => ({ place: "high", wide: 0.8, ...w })),
  sound: {
    out: 0.3, loop: 0.6, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: 0, until: CLOUD, out: 0.3 },
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: CLOUD, from: CLOUD, until: NIGHT, out: 0.3, strike: [DIG] },
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: NIGHT, from: NIGHT, until: CATCH, out: 0.3, strike: [LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, until: GAG, ring: 0.4, strike: [DAWN] },
    ],
    cues: [
      ...flicker(0, 15, 30, 45), { at: 52, id: "c.pig.idle", gain: 2 }, { at: 84, id: "swing.sword", gain: -2 },
      ...hammer(CREW, 30, CLOUD - CREW), ...[40, 80].map((f) => ({ at: CREW + f, id: "ui.look", gain: -5 })), ...turned(CREW + 120, -1), { at: CLOUD, id: "updraft", gain: -1 },
      { at: NIGHT, id: "dusk", gain: 2 }, ...BLOWS.slice(0, 2).map((f) => ({ at: NIGHT + f - 84, id: "hit", gain: 1 })), { at: NIGHT + 64, id: "friend", gain: -1 }, { at: NIGHT + 124 + BLOWS[2] - 220, id: "hit", gain: 2 },
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }, ...LEAPS.slice(0, 3).flatMap((f) => turned(DAWN + f - LEAP, -2)),
      { at: GAG + 34, id: "c.pig.special", gain: 3 },
    ],
  },
};

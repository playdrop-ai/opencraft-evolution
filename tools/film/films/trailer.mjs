/**
 * THE TRAILER: 35 and a half seconds from the first morning to the first great lamp. Its scenes are in scenes.mjs, here are only the order, the looks,
 * the music and the words.
 *
 *      0  run      out into the morning, one look after the other      1050  fight    night at the door
 *    270  dig      diamonds                                            1290  lamp     the last brazier, and the light
 *    450  rise     a house beside the lake                             1590  friends  before the house
 *    750  ride     on horseback along the wood                         1800  name     over the lake
 *
 *   film record trailer, film cut trailer
 */
import { CATCHES, TOWER, VALLEY, round, shots } from "./scenes.mjs";

/** The whole film can be told in the first valley of another world: `film scout trailer run --here x,y,z,dx,dz,time,seed`. */
export const place = VALLEY, at = shots;
const LIGHT = round(TOWER)(0, 0.5, 0), RUN = 0, DIG = 270, RISE = 450, RIDE = 750, FIGHT = 1050, LAMP = 1290, FRIENDS = 1590, NAME = 1800;
export const LENGTH = 2130;
export default {
  name: "trailer", size: [1920, 1080], shots: shots(), place, at,
  cut: [
    { shot: "run", frames: 270, looks: [{ at: 0, style: "pixel" }, { at: 60, style: "voxel", by: "diagonal", over: 40 }, { at: 130, style: "toon", by: "blocks", over: 60 }, { at: 206, style: "real", by: "depth", over: 50 }] },
    { shot: "dig", frames: 180, looks: [{ at: 0, style: "voxel" }, { at: 96, style: "pixel" }] },
    { shot: "rise", frames: 300, looks: [{ at: 0, style: "toon" }, { at: 96, style: "pixel", by: "tiles", over: 40 }, { at: 200, style: "voxel", by: "tiles", over: 40 }] },
    { shot: "ride", frames: 300, looks: [{ at: 0, style: "real" }, { at: 130, style: "toon", by: "ring", over: 70, center: "maker" }, { at: 236, style: "pixel", by: "ring", over: 60, center: "maker" }] },
    { shot: "fight", frames: 240, looks: [{ at: 0, style: "voxel" }, { at: 126, style: "real" }] },
    { shot: "lamp", frames: 300, looks: [{ at: 0, style: "pixel" }, { at: CATCHES + 6, style: "toon", by: "ring", over: 60, center: LIGHT }] },
    { shot: "friends", frames: 210, looks: [{ at: 0, split: { panes: ["Tavi-pixel", "Tavi-voxel", "Tavi-toon", "Tavi-real"], layout: "slants", open: 24 } }, { at: 130, style: "Tavi-real", by: "tiles", over: 40 }] },
    // The sun stands behind the letters: Real has left before they are whole, it would have them dark.
    { shot: "name", frames: 330, looks: [{ at: 0, style: "real" }, { at: 40, style: "toon", by: "diagonal", over: 40 }, { at: 200, style: "voxel", by: "diagonal", over: 40 }, { at: 262, style: "pixel", by: "diagonal", over: 40 }] },
  ],
  words: [
    { line: "looks", at: RUN + 20, until: RUN + 150, lay: 14 }, { line: "dig", at: DIG + 10, until: DIG + 130, lay: 14 }, { line: "build", at: RISE + 10, until: RISE + 150, lay: 14 }, { line: "explore", at: RIDE + 10, until: RIDE + 150, lay: 14 },
    { line: "night", at: FIGHT + 10, until: FIGHT + 190, lay: 14 }, { line: "friends", at: FRIENDS + 10, until: FRIENDS + 170, lay: 14 }, { line: "end", at: NAME + 130, until: LENGTH, place: "end", stay: true, plate: 0.5 },
  ],
  sound: {
    out: 1.5,
    music: [
      { plan: "terraces", seed: 3, chord: 0, at: 0, until: FIGHT, out: 1, strike: [DIG, RISE, RIDE] }, { plan: "frayed edge", seed: 1, chord: 0, at: FIGHT, from: FIGHT, until: LAMP + CATCHES, out: 0.3, strike: [LAMP] },
      { plan: "rekindled", seed: 1, chord: 0, at: LAMP + CATCHES, from: LAMP + CATCHES, strike: [FRIENDS, NAME] },
    ],
    cues: [...[60, 130, 206, DIG + 96, RISE + 96, RISE + 200, RIDE + 130, RIDE + 236, FIGHT + 126].map((f) => ({ at: f, id: "ui.look", gain: -3 })), { at: LAMP + CATCHES, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 }],
  },
};

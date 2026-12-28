/**
 * EVOLUTION is a 30-second film in 1800 frames. Each leap changes the look of the same valley.
 * Friends build a cabin, defend it through the night and light the last brazier.
 *
 *      0  dash    a run through all four looks, one leap for each      810  fight   night at the door of that house
 *    360  dig     diamonds by torchlight, through the maker's eyes    1020  lamp    the last brazier, and the light
 *    510  crew    three friends build a house in three seconds        1194  party   the friends before it, four looks at once
 *    690  ride    on horseback along the wood                         1464  name    over the lake, and where to play
 *
 * The cuts lie on the score. "first light" strikes on 30, 60, 90 and 120, opens wide on 150 and brightens on 270: the looks change on 60, 150
 * and 270. A chord of the storm lasts 264 frames, so from 810 it ends on 1074, where the lamp catches; its middle, 942, is the blow of the sword.
 * "rekindled" goes in beats of about 30 frames from there: 1194, 1314, 1404 and 1464.
 *
 *   node tools/film/film.mjs plan evolution
 *   node tools/film/film.mjs record evolution --lang en
 *   node tools/film/film.mjs cut evolution --lang en
 */
import { needed } from "../lib/timeline.mjs";
import { firelight } from "./closeups.mjs";
import { CATCHES, TOWER, VALLEY, ahead, flat, from, house, round, shots as scenes, stands, yard } from "./scenes.mjs";

const DIG = 360, CREW = 510, RIDE = 690, FIGHT = 810, LAMP = 1020, PARTY = 1194, NAME = 1464;
export const LENGTH = 1800;
/** Frames of the film in which a look begins in the run, and in which the lamp catches. */
const VOXEL = 60, TOON = 150, REAL = 270, CATCH = 1074;
/** For whoever lays labels over the run: `from` is the first frame of a look, `whole` the first in which it fills the picture, `until` the first of the next. */
export const LABELS = [
  { look: "Pixel", from: 0, whole: 0, until: VOXEL }, { look: "Voxel", from: VOXEL, whole: VOXEL + 40, until: TOON },
  { look: "Toon", from: TOON, whole: TOON + 50, until: REAL }, { look: "Real", from: REAL, whole: REAL + 60, until: DIG },
];
export const CUTS = { dash: 0, dig: DIG, crew: CREW, ride: RIDE, fight: FIGHT, lamp: LAMP, party: PARTY, name: NAME };

const p = from(VALLEY), q = from(yard()), Y = ahead(VALLEY), IN = ahead(yard()), LIGHT = round(TOWER)(0, 0.5, 0), { ride, fight, lamp, name } = scenes();

/** The cave of closeups.mjs, with somebody at work in it. The diamonds break on frames 28, 76 and 124. */
const cave = firelight(), c = (x, y, z) => [56 + x, 16 + y, z];
/** The house goes up from below to above. What hangs on a wall comes after the walls. */
const hangs = (b) => ["torch", "lantern", "oak_door"].includes(b.block), parts = house(), order = [...parts.filter((b) => !hangs(b)), ...parts.filter(hangs)];
const [ground] = stands(), grown = order.map(({ put, block, v }, i) => ({ put, block, v, at: -0.5 + (2.9 * i) / order.length }));

const shots = {
  dash: {
    about: "Somebody runs towards us over the meadow, the lake behind them, and leaps three times. Time slows down in the air.",
    seed: VALLEY.seed, time: VALLEY.time, frames: 372, lead: 0.4, depth: true, needs: [{ what: "free", by: 0.3 }, { what: "see", who: "maker", tall: 0.2, miss: 10 }],
    // Slow from each change of look on, fast between them. The scene has gone 0.86, 1.54 and 2.45 s when the looks change.
    speed: [[0, 1], [0.6, 1], [1, 0.3], [1.5, 0.3], [1.9, 0.7], [2.1, 0.7], [2.5, 0.25], [3.2, 0.25], [3.6, 0.7], [4.1, 0.7], [4.5, 0.25], [5.3, 0.25], [6, 0.5]],
    camera: { follow: { who: "maker", soft: 0.08, rise: 0.135 }, path: [p(2.3, 1.15, 1.5), p(-0.35, 1.16, 1.65)], look: [p(1, 1.07, 5)], ease: "linear", fov: [[0, 59], [1, 57], [6, 58]] },
    maker: { at: p(1, null, 5), belt: ["diamond_pickaxe"], look: [Y + 180, 0], do: [{ at: -0.4, route: [flat(p(1.6, 0, -24))], sprint: true }, ...[0.65, 1.34, 2.26].map((at) => ({ at, jump: true, for: 0.08 }))] },
    creatures: [["sheep", -3.4, 2, 60], ["cow", 5.4, 0.5, -70], ["chicken", -2.6, -4, 30], ["sheep", 5.2, -7, -100], ["pig", -3.4, -10, -40]].map(([kind, r, a, yaw]) => ({ kind, at: p(r, null, a), yaw: Y + yaw })),
  },
  dig: {
    about: "Through the maker's eyes: three diamonds out of a wall by torchlight, lava below.",
    seed: cave.seed, time: cave.time, frames: 162, lead: 1, mode: "journey", scene: "untiring", camera: "eyes", fov: 66, blocks: cave.blocks,
    maker: { at: c(0.6, 0, 2.6), look: [30, -20], belt: ["diamond_pickaxe"], do: [
      { at: -0.9, aim: c(-0.5, 0.5, 0.5), turn: 0 }, { at: -0.1, dig: true }, { at: 0.48, aim: c(-1.5, 1.5, 1.5), turn: 14 }, { at: 1.3, aim: c(-1.5, 1.5, 0.5) }, { at: 2.12, aim: c(-1.5, 2.5, 0.5) },
    ] },
  },
  crew: {
    about: "Three friends in one world. A house grows before them, lanterns are set on both sides of its door, and they jump as its roof closes.",
    seed: VALLEY.seed, time: 0.2, frames: 192, blocks: [ground, ...grown],
    players: [
      { name: "Tavi", style: "pixel", at: q(1.2, null, -3.6), look: [IN, 4], camera: { path: [q(3, 1.8, -7.5), q(6, 2.8, -7.5), q(8.5, 4, -6.5)], look: [q(-0.5, 1.2, 0), q(-0.5, 2.6, 1)], ease: "inOut", fov: 58 }, do: [{ at: 0.9, look: [IN - 40, 8] }, { at: 1.3, say: "with_me" }, { at: 2.1, look: [IN + 170, 0] }, { at: 2.5, jump: true, for: 0.1 }] },
      { name: "Mira", style: "toon", at: q(-2.2, null, -3.4), look: [IN, -20], belt: ["lantern", "hay_bale"], camera: "eyes", fov: 74, do: [
        { at: -0.6, aim: q(-2.2, 0, -1.5) }, { at: 0.2, place: true, for: 0.05 }, { at: 0.4, slot: 1, aim: q(-3.6, 0, -2) }, { at: 0.66, place: true, for: 0.05 }, { at: 0.76, aim: q(0, 2.6, 0) }, { at: 1.7, look: [IN - 130, 0] }, { at: 2.33, jump: true, for: 0.1 },
      ] },
      { name: "Juno", style: "voxel", worn: [null, "iron_chestplate", "iron_leggings", "iron_boots"], at: q(6.2, null, -4.4), look: [IN + 90, 0], belt: ["lantern"], camera: "eyes", do: [
        { at: 0.8, route: [flat(q(2.6, 0, -3))], sprint: true }, { at: 1.6, aim: q(2.2, 0, -1.5) }, { at: 1.85, place: true, for: 0.05 }, { at: 2.05, look: [IN + 150, 0] }, { at: 2.33, jump: true, for: 0.1 },
      ] },
    ],
  },
  ride: {
    ...ride, depth: false, frames: 234,
    // Aim halfway between saddle and rider, leaving room for the hooves on the lower bank.
    camera: { ...ride.camera, look: [p(-25.2, 0.16, 0), p(-25, 0.33, 0.1)] },
  },
  // The three hits land on frames 917, 943 and 970 of the film.
  fight: {
    ...fight,
    camera: { path: [q(-3.65, 1.8, -5.3), q(-2.75, 1.75, -4.75)], look: [q(0.65, 1.3, -2.5), q(0.68, 1.23, -2.31)], ease: "linear", fov: 57 },
    maker: { ...fight.maker, do: [
      { at: 0.4, aim: q(1.6, 1.19, -3.4), turn: 6 },
      ...[2.26, 2.7, 3.14].map((at) => ({ at, dig: true, for: 0.3 })),
    ] },
  },
  lamp,
  party: {
    about: "The same three before their house in the evening: a lantern, a wave, one comes running, and twice they all jump at once.",
    seed: VALLEY.seed, time: 0.45, frames: 282, preroll: 200, blocks: stands(),
    players: [
      { name: "Tavi", styles: ["pixel", "voxel", "toon", "real"], at: q(1.4, null, -2.6), look: [IN + 160, 0], camera: { path: [q(-3.6, 1.8, -8), q(-1.8, 1.75, -7.2)], look: [q(0.2, 1.4, -1), q(0.4, 1.4, -1)], ease: "glide", fov: 56 }, do: [{ at: 0.5, say: "hail" }, { at: 2, jump: true, for: 0.1 }, { at: 2.8, say: "laugh" }, { at: 3.5, jump: true, for: 0.1 }] },
      // One sees the others about nine ticks late, so they jump that much earlier.
      { name: "Mira", style: "toon", at: q(-2.2, null, -3), look: [IN, 0], belt: ["lantern"], camera: "eyes", do: [{ at: 0.2, aim: q(-2.2, 0, -1.5) }, { at: 1, place: true, for: 0.05 }, { at: 1.4, look: [IN + 170, 0] }, { at: 1.83, jump: true, for: 0.1 }, { at: 2.5, say: "well_made" }, { at: 3.33, jump: true, for: 0.1 }] },
      { name: "Juno", style: "real", worn: [null, "iron_chestplate", "iron_leggings", "iron_boots"], at: q(6.4, null, -4), look: [IN + 90, 0], camera: "eyes", do: [{ at: 0.3, route: [flat(q(3, 0, -3.4))], sprint: true }, { at: 1.3, look: [IN + 150, 0] }, { at: 1.83, jump: true, for: 0.1 }, { at: 2.6, say: "hail" }, { at: 3.33, jump: true, for: 0.1 }] },
    ],
    creatures: [{ kind: "wolf", friend: true, at: q(0, null, -3.4), yaw: IN + 180 }],
  },
  // Nearer than in the trailer, so that the name can be read on a phone, and written faster, so that it stands for four seconds.
  name: { ...name, frames: 348, depth: false, camera: { ...name.camera, fov: 47 }, title: { ...name.title, on: 8, over: 64, lamp: 84 } },
};

const cut = [
  { shot: "dash", frames: DIG, looks: [
    { at: 0, style: "pixel" }, { at: VOXEL, style: "voxel", by: "ring", over: 40, center: "maker" }, { at: TOON, style: "toon", by: "ring", over: 50, center: "maker" }, { at: REAL, style: "real", by: "ring", over: 60, center: "maker" },
  ] },
  // Whoever digs looks at the block, so the light of a blow comes from the middle of the picture.
  { shot: "dig", frames: CREW - DIG, impacts: [{ at: 28, place: [0.5, 0.5], kick: 7, flash: 0.7, hold: 1 }, { at: 77, place: [0.5, 0.5] }], looks: [{ at: 0, style: "pixel" }, { at: 77, style: "voxel" }] },
  { shot: "crew", frames: RIDE - CREW, ears: "Tavi", looks: [{ at: 0, style: "Mira" }, { at: 60, style: "Tavi" }] },
  { shot: "ride", from: 100, frames: FIGHT - RIDE, looks: [{ at: 0, style: "real" }] },
  { shot: "fight", from: 30, frames: LAMP - FIGHT, impacts: [{ at: 132, place: [0.6, 0.5], kick: 11 }], looks: [{ at: 0, style: "voxel" }, { at: 132, style: "real" }] },
  { shot: "lamp", from: CATCHES - (CATCH - LAMP), frames: PARTY - LAMP, looks: [{ at: 0, style: "pixel" }, { at: CATCH - LAMP + 6, style: "toon", by: "ring", over: 60, center: LIGHT }] },
  { shot: "party", frames: NAME - PARTY, looks: [{ at: 0, split: { panes: ["Tavi-pixel", "Tavi-voxel", "Tavi-toon", "Tavi-real"], layout: "slants", open: 24 } }, { at: 150, style: "Tavi-real", by: "tiles", over: 40 }] },
  // Real would have the letters dark against the evening sun, so it stays away from the name.
  { shot: "name", frames: LENGTH - NAME, looks: [{ at: 0, style: "toon" }, { at: 150, style: "voxel", by: "diagonal", over: 40 }, { at: 236, style: "pixel", by: "diagonal", over: 40 }] },
];

/** The room sets the blocks of the house without a sound: stone for the walls, then wood up to the roof. */
const hammer = Array.from({ length: 12 }, (_, i) => ({ at: CREW + 6 + i * 12, id: `m.${i < 4 ? "rock" : "wood"}.place.${i % 3}`, gain: -5 + i * 0.3 }));

export default {
  name: "evolution", size: [1920, 1080], cut, shots: needed(cut, shots),
  store: { most: 31, mib: 28.5 },
  words: [
    ...LABELS.map(({ look, from, until }) => ({
      line: look.toLowerCase(), at: from, until, lay: 6, x: 0.707, y: 0.37, size: 1.10, wide: 0.176,
    })),
    { line: "together", at: PARTY + 22, until: NAME - 14, lay: 14, y: 0.278, size: 0.96 },
    { line: "launch", at: NAME + 92, until: LENGTH, lay: 20, place: "end", stay: true, plate: 0.35, x: 0.523, y: 0.695, size: 1.25, wide: 0.47 },
  ],
  sound: {
    out: 1.2, peak: -1.5,
    music: [
      { plan: "first light", gain: 5, seed: 1, chord: 0, at: 30, until: DIG, out: 0.3 },
      // Chord 7 is the D of the varied theme, where the thread weaves most. "first light" wants to go there.
      { plan: "terraces", gain: 5, seed: 3, chord: 7, at: DIG, from: DIG, until: FIGHT, out: 0.5, strike: [CREW, RIDE] },
      // Chord 2 begins the second part of the storm: its first one is only gusts.
      { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: FIGHT, from: FIGHT, until: CATCH, out: 0.3, strike: [LAMP] },
      { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: CATCH, from: CATCH, strike: [PARTY, NAME] },
    ],
    cues: [
      { at: 0, id: "thump", gain: -1 }, { at: 0, id: "updraft", gain: -3 },
      ...[VOXEL, TOON, REAL].flatMap((at) => [{ at, id: "ui.look", gain: 0 }, { at, id: "gust.blow", gain: -9 }]),
      { at: DIG + 77, id: "ui.look", gain: -4 }, ...hammer, { at: CREW + 150, id: "card", gain: 1 },
      { at: RIDE + 4, id: "c.horse.special", gain: -2 },
      { at: FIGHT, id: "dusk", gain: 3 }, { at: FIGHT + 14, id: "c.zombie.special", gain: -1 }, { at: FIGHT + 132, id: "hit", gain: 1 }, { at: FIGHT + 132, id: "ui.look", gain: -5 },
      { at: CATCH, id: "waylamp", gain: 0, skip: 1.2, wide: 0.4 },
      { at: PARTY + 120, id: "friend", gain: 1 }, { at: PARTY + 150, id: "ui.look", gain: -3 }, { at: PARTY + 212, id: "c.wolf.idle", gain: -3 },
      { at: NAME + 84, id: "lamp.on", gain: 1 }, { at: NAME + 150, id: "ui.look", gain: -6 }, { at: NAME + 236, id: "ui.look", gain: -6 },
    ],
  },
};

/**
 * The test bench of the rig: every word of the shot list and every transition that the test film does not use, each for
 * about a second. Run it after a change of the rig or of the game: `record bench`, `cut bench`.
 * It is no film to show to anybody.
 */
import { VALLEY, ahead, from, yard } from "./scenes.mjs";

const q = from(yard()), IN = ahead(yard()), { seed } = VALLEY, cell = (r, up, a) => q(r, up, a).map(Math.floor);
export default {
  name: "bench",
  cut: [
    // Four styles side by side, first as cuts through one picture, then with the whole picture in every field.
    { shot: "house", frames: 90, looks: [
      { at: 0, split: { panes: ["pixel", "voxel", "toon", "real"], layout: "columns", open: 20 } },
      { at: 30, split: { panes: ["pixel", "voxel", "toon", "real"], layout: "quarters", fit: "whole" } },
      { at: 50, style: "real", by: "depth", over: 30 },
    ] },
    { shot: "hands", frames: 72, by: "tiles", over: 16, looks: [{ at: 0, style: "real" }] },
    { shot: "glass", frames: 60 },
    { shot: "card", frames: 40 },
    { shot: "crowd", frames: 48, looks: [{ at: 0, split: { panes: ["Mira-pixel", "Mira-voxel", "Juno", "Mira-voxel"], layout: "quarters" } }] },
  ],
  sound: { music: [{ plan: "lone lamp", seed: 2, chord: 2, at: 90, until: 200, out: 0.8, gain: [[0, -6], [90, 0]] }], cues: [{ at: 50, id: "ui.look", gain: 2 }] },
  shots: {
    house: {
      about: "A house goes up at dusk while the camera travels with the maker, half of it in slow motion.",
      seconds: 1.8, seed, time: [[0, 0.5], [1.8, 0.56]], depth: true, speed: [[0, 1], [0.7, 1], [0.8, 0.25]],
      camera: { path: [q(-7, 3, -9), q(-4, 3.4, -9)], look: [q(0, 1.4, 1), q(1, 1.4, 1)], follow: { who: "maker" }, hand: 1 },
      maker: { at: q(-3, null, -3), look: [IN, 0], do: [{ at: 0, route: [[q(3, 0, -3)[0], q(3, 0, -3)[2]]], sprint: true }] },
      blocks: [
        { fill: [cell(-2, 0, 0), cell(2, 2, 4)], hollow: true, block: "bricks", at: 0, over: 0.6, heard: true },
        { put: cell(0, 0, -2), block: "lantern" }, { fill: [cell(-3, 3, -1), cell(3, 3, 5)], block: "hay_bale", at: 0.6, over: 0.3, order: "scatter" },
      ],
      creatures: [{ kind: "wolf", at: q(-4.5, null, -2), friend: true }],
    },
    hands: {
      about: "Through the maker's eyes with the interface of a controller: a block is dug and another one set.",
      seconds: 1.2, seed, time: 0.13, styles: ["real"], ui: true, hands: "pad", camera: "eyes",
      maker: { at: q(0, null, -2), look: [IN, -35], belt: ["diamond_shovel", "lantern"], do: [{ at: 0.1, dig: true, for: 0.6 }, { at: 0.8, slot: 1 }, { at: 0.95, place: true, for: 0.05 }] },
    },
    glass: {
      about: "The same game under thumbs: a phone's interface, a pack that opens and a block that is taken out.",
      seconds: 1, seed, time: 0.13, styles: ["toon"], ui: true, hands: "touch", device: { size: [960, 540], touch: true }, camera: "eyes",
      maker: { at: q(0, null, -2), look: [IN + 90, -8], belt: ["bricks"], do: [{ at: 0, move: [0, 1] }] },
      screens: [{ at: 0.3, go: "pack" }, { at: 0.7, press: ".oc-slot:not(.is-empty)" }],
    },
    card: {
      about: "The game's own title over a running world, without its buttons: the closing card.",
      seconds: 1, seed, time: 0.44, styles: ["voxel"], ui: true, camera: { path: [q(-6, 4, -14), q(-5, 4.2, -14)], look: [q(-14, 3, 10)], fov: 50 },
      screens: [{ at: 0, go: "title" }], css: ".oc-line, .oc-ways, .oc-titlefoot { display: none !important; }",
    },
    crowd: {
      about: "Three friends, one of them only holds the camera.",
      seconds: 0.8, seed, time: 0.7,
      players: [
        { name: "Mira", styles: ["pixel", "voxel"], at: q(-4, null, -4), look: [IN, 0], unseen: true, fly: true, camera: { path: [q(0, 2.4, -8)], look: [q(0.4, 0.8, 0)] } },
        { name: "Juno", style: "toon", at: q(-1.8, null, -1), look: [IN - 90, 0], belt: ["lantern"], camera: "eyes", do: [{ at: 0.1, say: "hail" }] },
        { name: "Tavi", style: "real", at: q(2.2, null, -1.6), look: [IN + 90, 0], camera: { path: [q(0, 2.4, -8)], look: [q(0.4, 0.8, 0)] }, do: [{ at: 0.1, jump: true, for: 0.1 }] },
      ],
      blocks: [{ put: cell(0, 0, 0), block: "lantern" }],
    },
  },
};

/**
 * The rig's own test film: 15 seconds, one camera move through all four styles with a different transition each time, and
 * then two players in one shared world. It proves the machinery. It is not a piece of the trailer.
 */
import { VALLEY, ahead, flat, from, yard } from "./scenes.mjs";

const p = from(VALLEY), q = from(yard()), Y = ahead(VALLEY), IN = ahead(yard()), lens = { path: [q(-4.6, 1.8, -7), q(-3, 1.6, -7.4), q(-1, 2, -7)], ease: "glide", look: [q(0, 1, -1), q(0.4, 1.1, -1)], fov: 58 };
export default {
  name: "test",
  cut: [
    { shot: "glide", frames: 540, looks: [
      { at: 0, style: "pixel" },
      { at: 100, style: "voxel", by: "diagonal", over: 44 },
      { at: 210, style: "toon", by: "blocks", over: 90 },
      { at: 380, style: "real", by: "ring", over: 100, center: "maker" },
    ] },
    { shot: "friends", frames: 360, looks: [{ at: 0, split: { panes: ["Mira", "Juno"], layout: "slants", open: 24 } }, { at: 250, style: "Juno", by: "tiles", over: 40 }] },
  ],
  sound: {
    music: [{ plan: "terraces", seed: 3, chord: 6, at: 540 }],
    cues: [{ at: 100, id: "ui.look" }, { at: 210, id: "ui.look" }, { at: 380, id: "ui.look" }],
  },
  shots: {
    glide: {
      about: "Behind a maker from the camp down to the lake, and over their head out onto the water.",
      seconds: 9, seed: VALLEY.seed, time: VALLEY.time, depth: true, lead: 0.5,
      camera: { path: [p(3, 3.4, -9), p(1, 2.6, -2), p(-2, 2, 6), p(-4, 1, 14), p(-5, 2.4, 22)], ease: "glide", fov: [[0, 62], [9, 54]], look: [p(0, 0.6, 2), p(-2, -0.4, 12), p(-4, -1.4, 22), p(-8, 2, 50)] },
      maker: { at: p(0, null, -4), look: [Y, -4], belt: ["stone_pickaxe"], do: [{ at: -0.5, route: [flat(p(-1, 0, 6)), flat(p(-2.5, 0, 12)), flat(p(-3, 0, 19))] }] },
      creatures: [{ kind: "sheep", at: p(-5, null, 7), yaw: 150 }, { kind: "sheep", at: p(-6.5, null, 9), yaw: 40 }, { kind: "cow", at: p(4.5, null, 8), yaw: 100 }, { kind: "chicken", at: p(2.4, null, 5), yaw: 10 }],
    },
    friends: {
      about: "Two friends put up a gate of lanterns on the shelf beside the lake. Each sees the world in another style.",
      seconds: 6, seed: VALLEY.seed, time: VALLEY.time,
      players: [
        {
          name: "Mira", style: "toon", at: q(-2.6, null, -3), look: [IN, -20], belt: ["bricks", "lantern"], camera: lens,
          do: [{ at: 0.6, aim: q(-1.5, null, -1.5) }, { at: 1.2, place: true, for: 0.05 }, { at: 1.8, slot: 1, aim: q(-1.5, null, -1.5) }, { at: 2.4, place: true, for: 0.05 }, { at: 3.4, look: [IN + 140, 0], say: "hail" }, { at: 4.4, jump: true, for: 0.1 }],
        },
        {
          name: "Juno", style: "real", at: q(2.6, null, -3), look: [IN, -20], belt: ["bricks", "lantern"], camera: lens,
          do: [{ at: 0.8, aim: q(1.5, null, -1.5) }, { at: 1.5, place: true, for: 0.05 }, { at: 2, slot: 1, aim: q(1.5, null, -1.5) }, { at: 2.7, place: true, for: 0.05 }, { at: 3.6, look: [IN + 220, 0] }, { at: 4.1, jump: true, for: 0.1, say: "well_made" }],
        },
      ],
      creatures: [{ kind: "sheep", at: q(5, null, -1), yaw: 60 }],
    },
    probe: { about: "One second to try the machine.", seconds: 1, preroll: 30, depth: true, camera: { path: [p(0, 3, 0)], turn: { yaw: Y, pitch: -8 } } },
  },
};

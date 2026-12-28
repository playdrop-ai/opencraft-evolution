/**
 * The scenes that the launch films add to the ones of evolution.mjs. This file is no film: it has no default export.
 *
 *   meet     three friends run from the camp down to the lake            farm     carrots by hand beside the red barn
 *   hold     the same three keep the door of their house at night        dawn     they leap together through all four looks
 *   sunrise  the name of the game over the lake, with the sun on it
 *
 * `meet`, `hold` and `dawn` are shared worlds with three real clients. The marks of the house and its yard are those of `party` and `fight`.
 */
import { harvest } from "./closeups.mjs";
import { NIGHT, VALLEY, ahead, flat, from, shots as scenes, stands, yard } from "./scenes.mjs";

const p = from(VALLEY), q = from(yard()), IN = ahead(yard()), { seed } = VALLEY;
const IRON = [null, "iron_chestplate", "iron_leggings", "iron_boots"];
/** One swing for each time. A blade rests for 0.4 s, so they lie further apart than that. */
const swings = (...times) => times.map((at) => ({ at, dig: true, for: 0.3 }));
const jumps = (...times) => times.map((at) => ({ at, jump: true, for: 0.1 }));

/** Sounds for a house that the room sets without any: stone for the walls, then wood. `from` is where the clip begins in `crew`. */
export const hammer = (start, from, frames) => Array.from({ length: 12 }, (_, i) => ({ at: start + 6 + i * 12 - from, id: `m.${i < 4 ? "rock" : "wood"}.place.${i % 3}`, gain: -5 + i * 0.3 })).filter(({ at }) => at >= start && at < start + frames);

export const meet = {
  about: "Three friends run across the meadow towards the lake and leap down the slope together. Mira follows and sees the other two ahead.",
  seed, time: VALLEY.time, frames: 252,
  players: [
    {
      name: "Tavi", style: "real", at: p(0, null, -9), look: [ahead(VALLEY), -4], belt: ["iron_pickaxe"],
      camera: { follow: { who: "maker", soft: 0.25, rise: 0.4 }, path: [p(1.5, 2.7, -15.2), p(1.1, 2.2, -13)], look: [p(0.1, 1.3, -7), p(-0.3, 1.2, -4)], ease: "linear", fov: [[0, 64], [4.2, 58]] },
      do: [{ at: -0.6, route: [flat(p(-1, 0, 6)), flat(p(-2.5, 0, 12)), flat(p(-3, 0, 20))], sprint: true }, ...jumps(2.2)],
    },
    // A point far ahead keeps her head still while her feet follow the path.
    { name: "Mira", style: "toon", at: p(-1.4, null, -11.6), look: [ahead(VALLEY), -4], camera: "eyes", fov: 74, do: [{ at: -0.6, route: [flat(p(-2.6, 0, 4)), flat(p(-4.2, 0, 11)), flat(p(-4.6, 0, 17))], aim: p(10, 0, 60), sprint: true }, ...jumps(3)] },
    { name: "Juno", style: "voxel", worn: IRON, at: p(2.2, null, -7), look: [ahead(VALLEY), -4], camera: "eyes", do: [{ at: -0.6, route: [flat(p(1.6, 0, 6)), flat(p(0, 0, 12)), flat(p(-0.8, 0, 18))], sprint: true }, ...jumps(2.03)] },
  ],
  creatures: [["sheep", -7, 6, 60], ["sheep", -8, 9, -100], ["cow", 5.5, 8, -70], ["cow", 7, 11, 150]].map(([kind, r, a, yaw]) => ({ kind, at: p(r, null, a), yaw: ahead(VALLEY) + yaw })),
};

/** The farm of closeups.mjs without its interface. `s` counts from the same first block. */
const field = harvest(), s = (x, up, z) => [x, up === null ? null : 44 + up, z], row = [2.5, 1.5, 0.5, -0.5];
export const farm = {
  about: "Somebody walks along the field beside the barn and picks four ripe carrots. The roots stay in the ground and grow again.",
  seed: field.seed, time: field.time, frames: 210, lead: 0.5, depth: true, blocks: field.blocks, creatures: field.creatures,
  needs: [{ what: "free", by: 0.4 }, { what: "see", who: "maker", tall: 0.1 }],
  camera: { path: [s(2.6, 3.2, 8.9), s(1.9, 2.6, 7.4)], look: [s(0.2, 1.3, 1), s(-0.6, 1.4, -1)], ease: "glide", fov: 60 },
  maker: { at: s(1.3, null, 3.6), look: [90, -20], belt: ["iron_hoe"], do: row.flatMap((z, i) => [
    { at: i * 0.6 - 0.1, route: [[1.3, z]], aim: s(-0.5, 1.35, z) }, { at: i * 0.6 + 0.35, place: true, for: 0.05 },
  ]) },
};

/**
 * Night at the door. Every blow is a real one of the shared world: 7 points from diamond, and a zombie has 20.
 *   first   comes for Tavi:   1.40, 1.85 Tavi, 2.05 Juno
 *   second  comes for Mira:   2.40, 2.85, 3.30 Mira
 *   third   meets all three:  4.10 Tavi, 4.15 Juno, 4.20 Mira
 * As soon as a real hit lands the creature is free to recoil and fight back. The room reports hits a few frames later.
 */
export const hold = ({ camera, fov }) => ({
  about: "Night. Mira sets a lantern and draws her sword, Juno comes running, and the three friends keep the door together.",
  seed, time: NIGHT, frames: 312, mode: "journey", preroll: 200, blocks: stands(),
  players: [
    { name: "Tavi", styles: ["voxel", "real"], at: q(0.6, null, -2.4), look: [IN + 180, 0], belt: ["diamond_sword"], camera, do: [
      { at: 0.3, aim: q(2.7, 1.15, -3.6), turn: 6 }, ...swings(1.4, 1.85), { at: 2.7, aim: q(-0.9, 1.15, -5) }, { at: 3.5, route: [flat(q(.9, 0, -3.55))], aim: q(1.65, 1.15, -5.2) }, ...swings(4.1), ...jumps(4.95),
    ] },
    { name: "Mira", style: "toon", at: q(-2.2, null, -3), look: [IN, -20], belt: ["lantern", "diamond_sword"], camera: "eyes", fov, do: [
      { at: -0.6, aim: q(-2.2, 0, -1.5) }, { at: 0.35, place: true, for: 0.05 }, { at: 0.7, slot: 1, aim: q(2, 1.2, -3.5) }, { at: 2, aim: q(-1, 1.15, -5), turn: 8 }, ...swings(2.4, 2.85, 3.3),
      { at: 3.52, route: [flat(q(-.16, 0, -4.12))], aim: q(1.65, 1.15, -5.2), sprint: true }, ...swings(4.2), ...jumps(4.95),
    ] },
    { name: "Juno", style: "voxel", worn: IRON, at: q(7.2, null, -2.6), look: [IN + 90, 0], belt: ["diamond_sword"], camera: "eyes", do: [
      { at: 0.95, route: [flat(q(4.5, 0, -2.8))], sprint: true }, { at: 1.6, aim: q(2.6, 1.15, -3.5) }, ...swings(2.05), { at: 2.5, route: [flat(q(3.4, 0, -3.7))] }, { at: 3.65, route: [flat(q(2.90, 0, -4.28))], aim: q(1.65, 1.15, -5.2) }, ...swings(4.15), ...jumps(4.95),
    ] },
  ],
  creatures: [
    { kind: "zombie", freeOnHit: true, route: [q(5.6, null, -5.6), q(2.75, null, -3.6), q(2.5, null, -3.4)], times: [0, 1.3, 2.8] },
    { kind: "zombie", freeOnHit: true, route: [q(3.6, null, -9), q(-0.9, null, -5.1), q(-1.2, null, -4.8)], times: [0.2, 2.3, 4] },
    { kind: "zombie", freeOnHit: true, route: [q(5.4, null, -8.2), q(1.5, null, -5.1), q(1.2, null, -4.6)], times: [2.3, 4.15, 5.2] },
  ],
});

/** Frames of `hold` in which the last zombie has fallen, and of `dawn` in which the three are highest in their leaps. */
export const FALLS = 264, LEAPS = [60, 180, 300];
/** The sun has just come up on the right of the lens. One sees the others about nine ticks late, so they leap that much earlier. */
export const dawn = (camera) => ({
  about: "The first sun after that night. The three friends and their wolf stand before the house and leap three times together, and the lens draws back.",
  seed, time: 0.08, frames: 432, preroll: 200, blocks: stands(),
  players: [
    { name: "Tavi", styles: ["pixel", "voxel", "toon", "real"], depth: true, at: q(0, null, -1.4), look: [IN + 180, 0], camera, do: [
      { at: -0.2, route: [flat(q(0.1, 0, -3.7))] }, { at: 0.4, look: [IN + 180, 0] }, ...jumps(0.8, 2.8, 4.8), { at: 1.5, say: "hail" }, { at: 3.5, say: "laugh" }, { at: 5.6, look: [IN + 250, 2] },
    ] },
    { name: "Mira", style: "toon", at: q(-2.2, null, -2.2), look: [IN + 180, 0], belt: ["lantern"], camera: "eyes", do: [
      { at: -0.35, route: [flat(q(-1.7, 0, -3.4))] }, { at: 0.35, look: [IN + 180, 0] }, ...jumps(0.63, 2.63, 4.63), { at: 1.7, say: "well_made" }, { at: 5.75, look: [IN + 245, 2] },
    ] },
    { name: "Juno", style: "real", worn: IRON, at: q(5.5, null, -3.5), look: [IN + 90, 0], camera: "eyes", do: [
      { at: -0.35, route: [flat(q(1.9, 0, -3.4))], sprint: true }, { at: 0.4, look: [IN + 180, 0] }, ...jumps(0.63, 2.63, 4.63), { at: 3.4, say: "thanks" }, { at: 5.5, look: [IN + 250, 2] },
    ] },
  ],
  creatures: [{ kind: "wolf", friend: true, at: q(-0.85, null, -4.4), yaw: IN + 180 }],
});

const { name } = scenes();
/** The morning sun stands behind the lens and lights the letters, so Real may show them as well. In the evening it has them dark. */
export const sunrise = {
  ...name, about: "The name of the game over the lake in the first sun, and the house of the three friends beside it.", time: 0.09, frames: 398, depth: false,
  camera: { ...name.camera, fov: 47 }, title: { ...name.title, on: 16, over: 84, lamp: 108, glow: 0.1 }, needs: [...name.needs, { what: "light", least: 0.2 }],
};

/**
 * THE SCENES that the films and the pictures of the store page share. This file is no film: it has no default export.
 *
 * All but two are told from one point, the camp of world 2, in the words of that valley: p(right, up, ahead), as seen by somebody who
 * has just woken up. Every world begins in such a valley (src/world/gen/layout.ts): a meadow, the edge of a wood on the left, a
 * lake ahead with a mountain behind it, a rock with a cave on the right. If the land has changed: `film scout trailer`, move the numbers here, done.
 * Morning sun stands in the east, behind whoever looks at that lake.
 *
 *   run     through the meadow, animals to both sides         rise    a house goes up beside the lake
 *   ride    on a horse along the wood                         fight   night, and somebody at the door
 *   dig     diamonds, deep down                               lamp    the last brazier of a Waylamp
 *   friends three of them before the house                    name    the name of the game over the lake
 */
/** The first valley of world 2. `o` is the block of ground one looks out from, `d` the way to the lake. */
export const VALLEY = { seed: 2, o: [0, 44, 0], d: [-1, 0], time: 0.13 };
/** A tower with a dead lamp in the desert of world 7: `lamp` is its number, `o` the block of the lamp. */
export const TOWER = { seed: 7, lamp: 1, o: [77, 56, -185] };

/** Words of a valley: steps to the right, up from the ground of the camp, and ahead. A null for up lies on the ground. */
export const from = ({ o: [x, y, z], d: [dx, dz] }) => (right, up, ahead) => [x + 0.5 + dx * ahead - dz * right, up === null ? null : y + 1 + up, z + 0.5 + dz * ahead + dx * right];
/** The same for a tower: along +x, up from the lamp, along +z. */
export const round = ({ o: [x, y, z] }) => (dx, up, dz) => [x + 0.5 + dx, up === null ? null : y + up, z + 0.5 + dz];
export const flat = ([x, , z]) => [x, z];
/** The yaw of somebody who looks ahead. */
export const ahead = ({ d: [dx, dz] }) => (Math.atan2(-dx, -dz) * 180) / Math.PI;
/** The four sides as blocks number them: 0 is +x, 1 is -x, 2 is +z, 3 is -z. */
const sideOf = (dx, dz) => (dx ? (dx > 0 ? 0 : 1) : dz > 0 ? 2 : 3);

// ---- The house -------------------------------------------------------------------------------------------------------
/**
 * The yard before the house: the level shelf between the slope and the lake. `o` is the block of ground under its door, `d` the way in. The lake lies on the left
 * of whoever looks at the door, the slope to the camp on the right, the rock with the cave behind.
 */
export const yard = ({ o: [x, y, z], d: [dx, dz] } = VALLEY) => ({ o: [x + dx * 16 - dz * 2, y - 3, z + dz * 16 + dx * 2], d: [-dz, dx] });
/** A small house of the first evenings, from below to above: { put, block, v, level, front, side }; `front` counts from its front wall, `side` from its middle. It is seven wide, six deep, and its ridge runs from front to back. */
export function house(place = VALLEY) {
  const { o: [x, y, z], d: [dx, dz] } = yard(place), out = [], wood = "oak_planks", post = "oak_log", side = { front: sideOf(-dx, -dz), back: sideOf(dx, dz), right: sideOf(-dz, dx), left: sideOf(dz, -dx) };
  const cell = (r, level, a) => [x + dx * a - dz * r, y + 1 + level, z + dz * a + dx * r];
  const put = (r, level, a, block, v = 0) => out.push({ put: cell(r, level, a), block, v, level, front: a, side: r });
  for (let a = 0; a < 6; a++) for (let r = -3; r <= 3; r++) put(r, -1, a, "cobblestone");
  for (let level = 0; level < 3; level++) for (let a = 0; a < 6; a++) for (let r = -3; r <= 3; r++) {
    const edge = Math.abs(r) === 3, end = a === 0 || a === 5;
    if (!edge && !end) continue;
    if (edge && end) { put(r, level, a, post); continue; }
    if (a === 0 && r === 0 && level < 2) { put(r, level, a, "oak_door", side.front | (level ? 8 : 0)); continue; }
    const window = level === 1 && (a === 0 ? Math.abs(r) === 2 : edge ? a === 2 || a === 3 : Math.abs(r) < 2);
    put(r, level, a, window ? "glass_pane" : level ? wood : "cobblestone");
  }
  // The gable, and a roof that hangs over by one block on every side.
  for (let up = 0; up < 5; up++) {
    const half = 4 - up;
    for (const a of [0, 5]) for (let r = -half + 1; r < half; r++) put(r, 3 + up, a, up === 1 && r === 0 ? "glass_pane" : wood);
    for (let a = -1; a <= 6; a++) if (half) { put(-half, 3 + up, a, "spruce_stairs", side.right); put(half, 3 + up, a, "spruce_stairs", side.left); } else put(0, 3 + up, a, "spruce_slab");
  }
  for (let level = 0; level < 6; level++) put(4, level, 4, "bricks");
  for (const r of [-1, 1]) put(r, 1, -1, "torch", 4 | side.front);
  put(0, 2, 2, "lantern"); put(0, 1, 2, "crafting_table"); put(0, 0, 2, "bookshelf"); put(-2, 0, 4, "chest", side.front);
  return out.sort((a, b) => a.level - b.level || a.front - b.front);
}
/** The room it needs: grass and flowers go first. */
const cleared = (place) => { const list = house(place).map((b) => b.put), low = [0, 1, 2].map((i) => Math.min(...list.map((p) => p[i]))), high = [0, 1, 2].map((i) => Math.max(...list.map((p) => p[i]))); low[1] = yard(place).o[1] + 1; return { fill: [low, high], block: "air" }; };
/** All of it at once. `skip` leaves blocks away. */
export const stands = (place = VALLEY, skip = () => false) => [cleared(place), ...house(place).filter((b) => !skip(b)).map(({ put, block, v }) => ({ put, block, v }))];
/** Block by block, from second `at` on, within `over` seconds. */
const grows = (place, at, over) => { const list = house(place); return [cleared(place), ...list.map(({ put, block, v }, i) => ({ put, block, v, at: at + (over * i) / list.length, heard: i % 3 === 0 }))]; };

// ---- The scenes ------------------------------------------------------------------------------------------------------
/** Hour of the night in which the four skies are alike. */
export const NIGHT = 0.62;
/** The last brazier catches in this frame of `lamp`. */
export const CATCHES = 130;

/** Somebody climbs on a friendly horse and rides: `at` is where the horse waits, `way` the yaw of the ride. Both are in the saddle a second before the first frame. */
export const rider = (p, [r, a], way, { start = -0.6, dye = 1, turn = [] } = {}) => ({
  maker: { at: p(r + 1.3, null, a - 0.4), look: [way, 0], do: [{ at: -2.4, aim: p(r, 1, a), turn: 0 }, { at: -2.2, place: true, for: 0.06 }, { at: -1.8, look: [way, -2], turn: 5, move: [0, 0] }, { at: start, move: [0, 1] }, { at: start + 0.3, sprint: true }, ...turn] },
  creatures: [{ kind: "horse", friend: true, dye, at: p(r, null, a), yaw: way }],
});
const herd = (p, list) => list.map(([kind, r, a, yaw, dye = 0]) => ({ kind, dye, at: p(r, null, a), yaw }));

export function shots(place = VALLEY) {
  const p = from(place), Y = ahead(place), day = { seed: place.seed, time: place.time ?? VALLEY.time }, T = round(TOWER), home = yard(place), q = from(home), IN = ahead(home);
  return {
    run: {
      about: "Somebody runs out into the morning, between sheep and cows, down to the lake.", ...day, frames: 270, lead: 0.6, depth: true,
      camera: { path: [p(1.6, 2.6, -13), p(1.2, 2.2, -10.4)], look: [p(-0.4, 1.4, -5), p(-0.2, 1.3, -3)], ease: "linear", follow: { who: "maker", soft: 0.25, rise: 0.4 }, fov: [[0, 66], [4.5, 58]] },
      maker: { at: p(0, null, -9), look: [Y, -4], belt: ["iron_pickaxe"], do: [{ at: -0.6, route: [flat(p(-1, 0, 6)), flat(p(-2.5, 0, 12)), flat(p(-3, 0, 20))], sprint: true }] },
      creatures: herd(p, [["sheep", -5, 7, Y + 60], ["sheep", -6.5, 9, Y - 100], ["cow", 4.5, 8, Y - 70], ["cow", 7, 11, Y + 150], ["chicken", 2.4, 5, Y + 30], ["pig", -4.5, 14, Y - 40]]),
    },
    rise: {
      about: "A house goes up beside the lake, block by block, while the day moves on.", seed: place.seed, time: [[0, 0.1], [5, 0.4]], frames: 300, lead: 0.2, depth: true, needs: [{ what: "free", by: 0.4 }, { what: "sky", least: 0.1 }],
      camera: { path: [q(3, 1.8, -7.5), q(6, 2.8, -7.5), q(8.5, 4, -6.5)], look: [q(-1, 1.2, 1), q(-1, 2.6, 2)], ease: "inOut", fov: 60 },
      blocks: grows(place, 0.1, 4.2),
    },
    dig: {
      about: "Deep down, by torchlight: a pickaxe on a vein of diamonds, and lava behind.", seed: place.seed, time: 0.13, frames: 200, lead: 1, mode: "journey", scene: "untiring",
      ...deep(p),
    },
    ride: {
      about: "Along the edge of the wood on horseback, the lake and the mountain behind.", ...day, frames: 300, lead: 2.6, depth: true, needs: [{ what: "free", by: 0.4 }, { what: "see", who: "maker", tall: 0.15 }],
      ...rider(p, [-26, 0], Y - 90, { start: -0.7 }),
      camera: { path: [p(-23.4, 1.9, -5.3), p(-24.4, 1.6, -4.9)], look: [p(-25.2, 1.35, 0), p(-25, 1.4, 0.1)], ease: "linear", follow: { who: "maker", soft: 0.12, rise: 0.3 }, fov: 60 },
    },
    fight: {
      about: "Night. Light falls out of the windows, and zombies come up to somebody who stands before the door with a sword.", seed: place.seed, time: NIGHT, frames: 260, lead: 0.8, mode: "journey", scene: "untiring", blocks: stands(place),
      camera: { path: [q(-4.4, 1.7, -6.6), q(-3.4, 1.6, -5.9)], look: [q(0.6, 1.5, 0), q(0.5, 1.5, 0)], ease: "linear", fov: 58 },
      maker: { at: q(0, null, -1.3), look: [IN + 180, 0], belt: ["iron_sword", "torch"], do: [{ at: 0.4, aim: q(1.6, 1.3, -5), turn: 1 }, { at: 2.1, dig: true, for: 0.3 }, { at: 2.7, dig: true, for: 0.3 }, { at: 3.3, dig: true, for: 0.3 }] },
      creatures: [
        { kind: "zombie", route: [q(5, null, -5.5), q(1.6, null, -3.4), q(1.5, null, -3.3)], times: [-0.8, 2, 5] },
        { kind: "zombie", route: [q(3.6, null, -9), q(2.7, null, -4.4), q(2.6, null, -4.2)], times: [-0.8, 3, 5] },
        { kind: "skeleton", route: [q(7.5, null, -2), q(5.6, null, -1.4)], times: [-0.8, 5] },
      ],
    },
    lamp: {
      about: "The last of four braziers catches under the maker's hand, the storm over it lets go, and the old lamp wakes.", seed: TOWER.seed, time: NIGHT, frames: 330, lead: 0.8, depth: true, needs: [{ what: "free", by: 0.3 }],
      camera: { path: [T(10.6, -1.2, 11.4), T(9.8, -1.2, 10.8), T(10.6, 0.6, 12), T(12.4, 3.4, 13.6)], times: [0, 2.1, 3.4, 5.5], look: [T(5.4, 1.2, 5.6), T(5.2, 1.4, 5.4), T(2, 1, 2), T(0.5, 0.6, 0.5)], lookTimes: [0, 2.1, 3.2, 5.5], fov: [[0, 50], [2.1, 48], [5.5, 58]] },
      maker: { at: T(8.4, null, 7.4), look: [60, 0], belt: ["torch"] },
      scene: { name: "storm", lamp: TOWER.lamp, burning: [1, 2, 3], light: [[CATCHES, 0, "maker"]], angle: 40 },
    },
    friends: {
      about: "Three friends before the house they have built: one sets the last lantern, one waves, one comes running.", seed: place.seed, time: 0.45, frames: 240, preroll: 200, blocks: stands(place),
      players: [
        { name: "Tavi", styles: ["pixel", "voxel", "toon", "real"], at: q(1.4, null, -2.6), look: [IN + 160, 0], camera: { path: [q(-3.6, 1.8, -8), q(-2.6, 1.8, -7.6)], look: [q(0.2, 1.3, -1), q(0.4, 1.3, -1)], ease: "glide", fov: 56 }, do: [{ at: 0.6, say: "hail" }, { at: 2.6, jump: true, for: 0.1 }] },
        { name: "Mira", style: "toon", at: q(-2.2, null, -3), look: [IN, 0], belt: ["lantern"], camera: "eyes", do: [{ at: 0.2, aim: q(-2.5, null, -1.2) }, { at: 1.1, place: true, for: 0.05 }, { at: 1.8, look: [IN + 170, 0] }, { at: 2.2, say: "well_made" }] },
        { name: "Juno", style: "real", worn: [null, "iron_chestplate", "iron_leggings", "iron_boots"], at: q(6.4, null, -4), look: [IN + 90, 0], camera: "eyes", do: [{ at: 0.3, route: [flat(q(3, 0, -3.4))], sprint: true }, { at: 2.4, look: [IN + 150, 0], jump: true, for: 0.1 }] },
      ],
      creatures: [{ kind: "wolf", friend: true, at: q(0, null, -3.4), yaw: IN + 180 }],
    },
    name: {
      about: "The name of the game over the lake, in the last light, and the house with its windows lit.", seed: place.seed, time: 0.46, frames: 330, lead: 0.5, depth: true, blocks: stands(place), needs: [{ what: "free", by: 0.4 }, { what: "letters", most: 0.08 }],
      camera: { path: [p(-6, -0.6, 13), p(-6, 0.6, 8.5)], look: [p(-6, 2.6, 44), p(-5, 3.2, 44)], ease: "glide", fov: 58 },
      title: { at: p(-6, 0.4, 44), yaw: Y, width: 32, on: 20, by: "write", over: 80, lamp: 120, glow: 0.35 },
    },
  };
}

/** A hollow with a vein in its wall, cut out of the dark rock 30 blocks below the meadow, where diamonds lie. */
function deep(p) {
  const F = -32, box = (r0, u0, a0, r1, u1, a1, block) => ({ fill: [p(r0, F + u0, a0), p(r1, F + u1, a1)].map((q) => q.map(Math.floor)), block });
  const one = (r, u, a, block, v = 0) => ({ put: p(r, F + u, a).map(Math.floor), block, v });
  return {
    blocks: [
      box(-6, -2, -5, 6, 6, 5, "dark_stone"), box(-4, 0, -3, 3, 2, 2, "air"), box(-3, 3, -2, 2, 3, 1, "air"), box(-3, 0, 3, 1, 1, 3, "air"), box(4, 0, -2, 4, 1, 0, "air"),
      box(3, -1, 1, 4, -1, 2, "lava"), box(3, 0, 1, 3, 1, 2, "air"), one(2, 0, 2, "dark_stone"), one(-4, 0, 2, "dark_stone"), one(-4, 1, 2, "dark_stone"),
      ...[[-5, 1, 0], [-5, 2, 0], [-5, 1, -1], [-5, 0, 1], [-5, 1, 1]].map(([r, u, a]) => one(r, u, a, "diamond_ore")), ...[[0, 2, 3], [1, 2, 3], [1, 1, 4]].map(([r, u, a]) => one(r, u, a, "gold_ore")), one(-3, 3, 2, "umbrite_ore"),
      one(-3, 0, -2, "torch"), one(-1, 0, 3, "torch"),
    ],
    camera: { path: [p(-0.6, F + 1.75, -2.2), p(-1, F + 1.65, -1.9)], look: [p(-4, F + 1.1, 0.3), p(-4.2, F + 1.1, 0.2)], ease: "linear", fov: 70 },
    maker: { at: p(-2.7, F, 0), look: [0, 0], belt: ["diamond_pickaxe"], do: [{ at: -0.8, aim: p(-4.6, F + 1.5, 0) }, { at: 0.1, dig: true }] },
  };
}

import past from "./afterlight.mjs";

const friends = { Josh: "josh", Nat: "nat", Sol: "sol" };
const team = (scene, cameras) => ({
  ...scene, profiles: friends, creatures: [],
  players: scene.players.map((actor, i) => {
    const { name, style, styles, ...base } = actor;
    return { ...base, name: Object.keys(friends)[i], style: "real", depth: false,
      do: base.do?.filter(move => !move.jump), ...cameras[i] };
  }),
});

/** A lakeside cottage built out of the game's ordinary blocks. Leave a
 * clear lane through the middle of the yard for the fight at sundown. */
export function cottage(grow = false) {
  const base = past.shots.fight.blocks, start = [
    base[0],
    { fill: [[-20, 40, -1], [-11, 41, 3]], block: "grass_block" },
    { fill: [[-20, 42, -1], [-11, 46, 3]], block: "air" },
    { fill: [[-17, 41, -1], [-15, 41, 3]], block: "coarse_dirt" },
    { fill: [[-19, 41, -1], [-12, 41, 0]], block: "spruce_planks" },
  ];
  const build = [];
  const put = (x, y, z, block, v = 0) => build.push({ put: [x, y, z], block, v });
  for (const { put: p, block, v } of base.slice(1)) {
    const [x, y, z] = p;
    let material = block;
    if (block === "spruce_stairs") material = z === -1 || z === -8 ? "spruce_stairs" : "brick_stairs";
    if (block === "spruce_slab") material = "brick_slab";
    if (block === "oak_planks") material = y === 45 || x === -16 || (y > 45 && Math.abs(x + 16) === 2) ? "spruce_log" : "birch_planks";
    if (block === "oak_log") material = "spruce_log";
    if (block === "bricks") material = "stone_bricks";
    if (block === "cobblestone" && y >= 42) material = "stone_bricks";
    if (block === "torch") continue;
    put(x, y, z, material, v);
  }
  for (const x of [-19, -13]) {
    put(x, 42, -1, "stone_bricks");
    put(x, 43, -1, "spruce_fence");
    put(x, 44, -1, "spruce_fence");
    put(x, 45, -1, "spruce_log");
    put(x, 42, -3, "oak_leaves");
    put(x, 42, -4, "oak_leaves");
    put(x, 42, -5, "oak_leaves");
    const hedge = x === -19 ? -20 : -12;
    put(hedge, 42, 0, "oak_leaves");
    put(hedge, 42, 1, "oak_leaves");
    put(hedge, 42, 2, "cornflower");
  }
  for (const x of [-18, -14]) {
    put(x, 42, -1, "oak_leaves");
    put(x, 44, -1, "lantern", 1);
  }
  for (let x = -18; x <= -14; x++) put(x, 45, -1, "spruce_log", 1);
  put(-16, 46, -1, "oak_fence"); put(-16, 47, -1, "oak_fence");
  put(-17, 46, -1, "oak_fence"); put(-15, 46, -1, "oak_fence");
  put(-12, 48, -6, "campfire");
  // Keep each cell unique and join the work in courses. The camera starts
  // in Nat's view before the first wall is complete.
  const rows = [...new Map(build.map(b => [b.put.join(","), b])).values()];
  rows.sort((a, b) => a.put[1] - b.put[1] || a.put[2] - b.put[2] || a.put[0] - b.put[0]);
  return start.concat(rows.map((b, i) => grow ? { ...b, at: -.46 + 3.12 * i / rows.length } : b));
}

/** Three clients in one shared world. Nat places the first lantern,
 * Josh sets down a chest, and Sol lights the other end of the porch. */
export function build(tall) {
  const scene = past.shots.crew;
  return team({ ...scene, about: "Three players furnish the porch as the new cottage rises.", frames: 212, time: .136, blocks: cottage(true) }, [
    { camera: {
      path: tall ? [[-19.2, 44.1, 8.7], [-16.2, 44.65, 9.8], [-12.8, 46.8, 11.5]]
        : [[-18.95, 43.83, 5.64], [-15.4, 44.46, 6.36], [-10.25, 45.42, 8.68]],
      look: [[-16.1, 43.01, .7], [-15.66, 43.92, -.82], [-15.8, 45.34, -2.52]], ease: "glide", fov: tall ? 58 : 53 },
      at: [-15.31, 42, 2.52], belt: ["spruce_planks", "chest"],
      do: [{ at: .24, route: [[-14.48, 1.75]] }, { at: .87, aim: [-14.4, 41.92, .5], slot: 1 }, { at: 1.23, place: true, for: .05 },
           { at: 1.51, look: [12, 24], turn: 12 }, { at: 2.03, aim: [-15.5, 47, -1.5] }, { at: 2.82, look: [34, 6] }] },
    { at: [-17.49, 42, 2.39], style: "toon", belt: ["lantern", "crafting_table"],
      do: [{ at: -.65, aim: [-17.37, 41.95, .22] }, { at: .17, place: true, for: .05 },
           { at: .33, aim: [-18.24, 41.92, .32], slot: 1 }, { at: .67, place: true, for: .05 },
           { at: .81, aim: [-15.5, 44.2, -1.5] }, { at: 1.43, route: [[-16.92, 1.58]] }, { at: 2.08, look: [-24, 20] }] },
    { at: [-10.98, 42, 3.46], do: [{ at: .55, route: [[-13.1, 2.56]] }, { at: 1.36, aim: [-13.48, 41.95, .33] },
      { at: 1.69, place: true, for: .05 }, { at: 2.06, aim: [-15.45, 46.6, -1.63] }] },
  ]);
}

export function ridge(tall) {
  const shelf = (a, b, block) => ({ fill: [a, b], block });
  return {
    about: "Above the snow line, pull back past the two friends to reveal the canyon.",
    seed: 7, frames: 264, time: .039, profiles: { Josh: "josh", Nat: "nat" },
    blocks: [
      shelf([-148, 83, -152], [-143, 86, -144], "stone"),
      shelf([-148, 86, -152], [-143, 86, -144], "snow_block"),
      shelf([-148, 87, -152], [-143, 92, -143], "air"),
    ],
    players: [
      { name: "Josh", at: [-146.45, 87, -151], look: [8, 2], belt: ["diamond_pickaxe"], style: "real", depth: false,
        do: [{ at: 1.05, look: [24, -4], turn: 12 }, { at: 2.08, look: [7, -2], turn: 22 }],
        camera: { path: tall ? [[-145.13, 88.32, -148], [-144.71, 88.83, -146.97], [-143.64, 89.26, -146.74], [-142.93, 90.78, -145.62]]
          : [[-145.42, 88.28, -149.04], [-144.68, 88.64, -147.41], [-142.78, 89.22, -146.56], [-141.84, 90.48, -145.4]],
          look: [[-145.66, 88.23, -151.37], [-145.84, 88.21, -151.81], [-146.75, 88.37, -153.37], [-148.29, 88.46, -156.9]],
          times: [0, 1.1, 2.4, 4.4], lookTimes: [0, 1.1, 2.4, 4.4], ease: "glide", fov: tall ? 56 : 49 } },
      { name: "Nat", at: [-144.63, 87, -151], look: [2, 0], belt: [], style: "real", camera: "eyes",
        do: [{ at: 1.06, look: [52, -2], turn: 19 }, { at: 2.34, look: [5, -6], turn: 19 }] },
    ],
  };
}

/** Small sets made of ordinary blocks. Positions are relative to the first block under the scene.
 * Return the same shot format as the other films so a screenshot can also be used as a cut. */
function set([x, y, z]) {
  const blocks = new Map();
  const point = (dx, dy, dz) => [x + dx, y + dy, z + dz];
  function put(i, j, k, block, v = 0) {
    const at = point(i, j, k);
    blocks.set(at.join(","), { put: at, block, v });
  }
  function fill([x1, y1, z1], [x2, y2, z2], block) {
    for (let i = x1; i <= x2; i++) for (let j = y1; j <= y2; j++) for (let k = z1; k <= z2; k++) {
      put(i, j, k, typeof block === "string" ? block : block(i, j, k));
    }
  }
  return { point, put, fill, finish: () => [...blocks.values()] };
}

const view = {
  camera: "eyes", ui: true, hands: "keyboard", device: { size: [960, 540] }, preroll: 60,
  css: ".oc-held, .oc-goal, .oc-hands, .oc-said, .oc-call, .oc-rail, .oc-thumb, .oc-line, .oc-notes { display: none !important; }",
};

export function harvest() {
  const { point, fill, put, finish } = set([0, 44, 0]);
  fill([-11, 1, -10], [10, 8, 9], "air");
  fill([-10, -1, -10], [10, 0, 9], "grass_block");
  for (let x = -8; x <= -1; x++) for (let z = -5; z <= 6; z++) {
    if (x === -4) { put(x, 0, z, "water"); continue; }
    put(x, 0, z, "farmland", 1);
    if (x < -4) put(x, 1, z, "wheat", x === -6 ? 5 : 7);
    else put(x, 1, z, "carrots", x === -3 && z < 1 ? 2 : x === -1 && z === 3 ? 1 : 3);
  }
  for (const z of [-6, 4]) fill([2, 1, z], [8, 1, z], "oak_fence");
  for (const x of [2, 8]) {
    fill([x, 1, -6], [x, 1, 4], "oak_fence");
    for (const z of [-6, 4]) { put(x, 1, z, "oak_log"); put(x, 2, z, "lantern"); }
  }
  for (let x = -7; x <= -1; x++) {
    const height = 6 - Math.abs(x + 4);
    fill([x, 1, -9], [x, height - 1, -6], height === 3 ? "oak_log" : "red_wool");
    fill([x, height, -9], [x, height, -6], "spruce_planks");
  }
  fill([-5, 1, -7], [-3, 2, -6], "air");
  fill([-5, 3, -6], [-3, 3, -6], "birch_planks");
  put(-4, 4, -6, "glass_pane"); put(-4, 2, -7, "lantern", 4);
  fill([0, 1, -6], [1, 1, -5], "hay_bale"); fill([0, 2, -6], [0, 2, -5], "hay_bale");
  put(-7, 1, 5, "pumpkin", 2); put(-6, 1, 6, "pumpkin", 2);
  fill([0, 0, -5], [1, 0, 7], "coarse_dirt");
  return {
    ...view, seed: 2, time: 0.2, fov: 65, blocks: finish(),
    maker: { at: point(5.3, 2.08, 8.9), fly: true, count: 1, look: [25, -14],
      belt: ["carrot", "iron_hoe", "wheat", "oak_fence", "lantern", "hay_bale", "pumpkin", "oak_log"] },
    creatures: [
      ["cow", 3.5, 2.3, 148], ["cow", 5.25, -0.8, 126], ["sheep", 3.1, -3.56, 178],
      ["chicken", 1, 4, 165], ["pig", 6.65, 0.87, 159], ["chicken", -0.65, 4.7, 205],
    ].map(([kind, x, z, yaw]) => ({ kind, at: point(x, 1, z), yaw })),
  };
}

/** The pig on the style cards. Full-sized and title cards use the same frame
 * in the same pasture, so switching looks only changes the renderer. */
export function greeting() {
  const field = harvest();
  const eye = [0.55, 45.80, 9.70], focus = [0.72, 45.72, 7.22];
  const flowers = [[-1, "dandelion"], [2, "poppy"]];
  const flowersAtTheGate = flowers.map(([x, block]) => ({ put: [x, 45, 7], block, v: 0 }));
  const byTheGate = field.blocks.filter(({ put: [x, y, z] }) => !(y === 45 && z === 7 && flowers.some(([u]) => u === x)));
  return {
    seed: field.seed, time: 0.165, preroll: 60,
    camera: { path: [eye, eye], look: [focus, focus], fov: 55 },
    blocks: [...byTheGate, ...flowersAtTheGate],
    creatures: field.creatures.map((a) => a.kind === "pig" ? { ...a, at: [0.72, 45, 7.22], yaw: 188 } : a),
  };
}

export function firelight({ backlight = false } = {}) {
  const { point, fill, put, finish } = set([56, 16, 0]);
  function rock(x, y, z) {
    const grain = Math.abs(x * 157 + y * 29 + z * 67 + x * z * 13) % 17;
    return grain < 2 ? "andesite" : grain < 5 ? "dark_stone" : "stone";
  }
  fill([-6, -1, -6], [5, 5, 6], rock);
  fill([-4, 0, -4], [3, 3, 5], "air"); fill([-3, 4, -3], [1, 4, 3], "air");
  fill([-4, 0, -3], [-2, 2, 1], rock); fill([-4, 0, 2], [-3, 1, 3], rock); fill([2, 0, -2], [3, 1, 0], rock);
  fill([-2, 0, -1], [-2, 1, 1], "diamond_ore"); put(-2, 2, 0, "diamond_ore"); put(-1, 0, 0, "diamond_ore");
  put(-1, 0, 2, "torch"); put(3, 1, 2, "torch");
  if (backlight) put(1, 0, 5, "torch");
  fill([0, -1, -4], [2, -1, 0], "lava"); fill([2, 0, -4], [2, 3, -4], "lava");
  put(1, 1, -5, "gold_ore"); put(1, 2, -5, "gold_ore"); fill([-1, 2, -5], [0, 3, -5], "coal_ore");
  fill([3, 0, 1], [3, 1, 3], "stone"); put(3, 2, 1, "iron_ore");
  return {
    ...view, seed: 7, time: 0.25, fov: 66, blocks: finish(),
    maker: { at: point(1.2, 0.05, 4.3), fly: true, count: 1, look: [14, -12],
      belt: ["iron_pickaxe", "torch", "iron_sword", "cobblestone", "ladder", "oak_planks", "bread", "lantern"] },
  };
}

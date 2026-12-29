/** The same ground, people, timing and targets in both orientations.
 * Use ordinary input for each gesture. Camera rails belong to the film. */
import landscape from "./afterlight.mjs";
import upright from "./afterlight-tall.mjs";
import { ALL } from "./afterlight-scenes.mjs";
import { build, cottage, ridge } from "./horizon-valley.mjs";

const josh = { maker: "josh" }, nat = { maker: "nat" };
const road = [
  { fill: [[-8, 44, -2], [16, 44, 1]], block: "coarse_dirt" },
  { fill: [[-8, 45, -2], [16, 48, 3]], block: "air" },
];
const stride = () => [{ at: -.46, move: [0, 1], sprint: true }];

function together(tall) {
  return {
    // Keep the snow line in the same terrain detail band through the dolly.
    seed: 2, time: .165, frames: 209, quality: { viewDistance: 176 }, blocks: road, profiles: { Josh: "josh", Nat: "nat" },
    players: [
      { name: "Josh", at: [-4.5, 45, tall ? .53 : .66], look: [270, 0], belt: ["diamond_pickaxe"],
        styles: ALL, depth: false, do: stride(),
        camera: {
          follow: { who: "maker", soft: .02, rise: .09 },
          path: tall ? [[-.51, 46.11, .21], [.23, 45.81, .42]] : [[-1.95, 46.16, .21], [-1.23, 45.95, .28]],
          look: [[-4.5, 46.24, .07], [-4.6, 45.99, .04]], ease: "glide", fov: tall ? 58 : 45,
        } },
      { name: "Nat", at: [-3.3, 45, tall ? -.53 : -.66], look: [270, 0], belt: [], style: "real", camera: "eyes", do: stride() },
    ],
  };
}

/** One performance drives all four panes. Let the boots cross their shadow,
 * and leave both hands free so a pane never slices through a tool. */
function run(tall) {
  return {
    seed: 2, time: .13, frames: 172, lead: .6,
    // Clear only the camera lane beside the path. Grass can cross the lens in the last stride.
    blocks: [...road, { fill: [[-3, 45, -4], [19, 47, -3]], block: "air" }], styles: ALL, profiles: josh, depth: false,
    camera: {
      follow: { who: "maker", soft: .01, rise: .12 },
      path: [[-.77, 45.94, -2.34], [-1.11, 45.72, -2.66]],
      look: [[-4.5, 45.94, -.5]], ease: "glide", fov: tall ? 43 : 41,
    },
    maker: { at: [-4.5, 45, -.5], look: [270, 0], belt: [], do: stride() },
  };
}

function gallop(tall) {
  return {
    ...landscape.shots.ride, frames: 164, profiles: nat, shutter: 3, time: .138,
    speed: [[0, .74], [2.74, .78]],
    camera: {
      follow: { who: "maker", soft: .017, rise: .06 },
      path: tall ? [[3.07, 45.42, 19.7], [4.2, 46.3, 20.11]] : [[3.46, 45.48, 21.18], [4.65, 45.79, 22.74]],
      look: [[.83, 45.26, 24.91], [.81, 45.3, 24.78]], ease: "glide", fov: tall ? 54 : 41,
    },
  };
}

/** Match a steady walking pace to successive rows so the hoe never has
 * to jump from plant to plant. */
function reap(field, tall) {
  return {
    ...field, profiles: josh,
    maker: {
      ...field.maker, at: [.85, null, 3.22], look: [90, -43],
      do: [{ at: 0, move: [.38, 0] }, ...[.42, 1.03, 1.64, 2.25].map(at => ({ at, place: true, for: .06 })),
        { at: 2.52, move: [0, 0] }],
    },
    camera: {
      path: [[-2.61, 46.85, 5.8], [-1.97, 46.62, 1.58]],
      look: [[.19, 45.88, 3.22], [.12, 45.81, -.92]],
      times: [0, 2.58], lookTimes: [0, 2.58], ease: "linear", fov: tall ? 58 : 46,
    },
  };
}

function vein(tall) {
  const scene = landscape.shots.vein;
  return {
    ...scene, frames: 95, profiles: nat,
    maker: { ...scene.maker, at: [.5, 13, 3.88],
      do: [{ at: -.8, aim: [.5, 14.18, 5.01], turn: 0 }, { at: .1, dig: true, for: .64 }] },
    camera: {
      path: tall ? [[-2.42, 14.59, 3.03], [-2.13, 14.42, 3.43]] : [[-1.68, 14.6, 3.28], [-1.52, 14.39, 3.57]],
      look: [[.42, 14.12, 4.33], [.33, 14.05, 4.58]], ease: "linear", fov: tall ? 57 : 48,
    },
  };
}

/** The last blow of the encounter. Both cameras run the same simulation.
 * At frame 65 the blade meets the enemy and the game takes over the fall. */
function duel(tall) {
  return {
    ...landscape.shots.fight, profiles: josh, frames: 165, lead: 1.3, time: .513,
    about: "Josh defends the cottage at dusk.",
    speed: [[0, 1], [.41, .9], [.56, .52], [.81, .35], [1.03, .38], [1.5, .92]],
    blocks: [...cottage(), { put: [-13, 42, 4], block: "lantern", v: 0 }],
    maker: { at: [-15.5, null, .05], look: [-143, -9], belt: ["diamond_sword"],
      do: [{ at: -.75, aim: [-14.48, 43.17, 1.37], turn: 0 }, { at: .615, dig: true, for: .17 }] },
    creatures: [{ kind: "zombie", remaining: 5, freeOnHit: true,
      route: [[-12.4, null, 4.2], [-14.38, null, 1.51], [-14.72, null, 1.03]], times: [-1, .55, 1.2] }],
    camera: {
      path: tall ? [[-18.84, 43.23, 5.02], [-17.74, 43.04, 4.9]] : [[-18.03, 43.23, 3.55], [-16.68, 42.88, 3.37]],
      look: [[-14.8, 43.13, .94], [-14.71, 42.89, 1.02]], ease: "linear", fov: tall ? 56 : 44,
    },
  };
}

// Hold the wraith, Josh and the final brazier together until the flame catches.
// The wide crane starts behind a cactus. Clear just the patch in its sightline.
function tower(scene, tall) {
  const lamp = { ...scene, maker: { ...scene.maker, at: [84.85, null, -177.65] } };
  if (tall) return { ...lamp, profiles: josh };
  return {
    ...lamp, profiles: josh, blocks: [{ fill: [[82, 54, -176], [91, 58, -169]], block: "air" }],
    camera: {
      path: [[88.15, 55.32, -170.18], [87.87, 55.18, -171.44], [89.16, 56.54, -171.44], [91.56, 60, -171.02]],
      look: [[83.35, 59.35, -179.56], [83.42, 58.22, -179.64], [82.65, 57.43, -180.19], [80.8, 56.77, -181.8]],
      times: [0, 2.1, 3.4, 5.5], lookTimes: [0, 2.1, 3.4, 5.5], fov: [[0, 66], [2.1, 60], [5.5, 54]],
    },
  };
}

export function takes(tall) {
  const a = landscape.shots, b = tall ? upright.shots : a, fight = duel(tall);
  return {
    chase: together(tall), run: run(tall), cloudline: b.cloudline,
    vein: vein(tall), dig: { ...b.dig, profiles: nat },
    crew: build(tall), ride: gallop(tall),
    farm: reap(a.farm, tall),
    breeze: { ...b.breeze, time: [[0, .455], [1, .47], [2.35, .496], [3.4, .519]] },
    duel: fight, clash: { ...fight, camera: "eyes", fov: tall ? 89 : 77 },
    lamp: tower(b.lamp, tall), ridge: ridge(tall),
    sunrise: { ...a.sunrise, title: { ...a.sunrise.title, on: 2, over: 35, lamp: 46, glow: .14 } },
  };
}

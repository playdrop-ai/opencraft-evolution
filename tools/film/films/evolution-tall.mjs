/**
 * The 30-second trailer for phones. Same actions and score, with new vertical cameras:
 * the jump over the meadow stays below the label and all three friends share the middle of the frame.
 *   node tools/film/film.mjs record evolution-tall --lang en
 *   node tools/film/film.mjs cut evolution-tall --lang en
 */
import wide, { CUTS } from "./evolution.mjs";
import teaser from "./teaser-tall.mjs";
import { VALLEY, ahead, from, flat, yard } from "./scenes.mjs";

const p = from(VALLEY), q = from(yard()), IN = ahead(yard());
const w = wide.shots, shots = {
  ...w,
  dash: { ...w.dash, camera: { ...w.dash.camera, path: [p(1.86, 1.52, 1.32), p(0.26, 1.41, 1.41)], look: [p(1.1, 0.97, 5)], fov: 66 } },
  dig: { ...w.dig, fov: 82 },
  crew: { ...w.crew, players: w.crew.players.map((player) => player.name !== "Tavi" ? player : {
    ...player, camera: { path: [q(2.3, 1.55, -11.8), q(3, 2.9, -13), q(4.1, 3.75, -14.2)], look: [q(-0.46, 1.8, -1), q(-0.36, 2.4, 0)], ease: "inOut", fov: 78 },
  }) },
  ride: { ...w.ride, camera: { ...w.ride.camera, look: [p(-23.25, -0.12, 0.22), p(-22.94, 0.1, 0.24)], fov: 73 } },
  fight: { ...w.fight, camera: { ...w.fight.camera, path: [q(1.0, 1.6, -8.78), q(2.45, 1.51, -6.35)], look: [q(1.31, 1.1, -2.5), q(1.08, 1.04, -2.3)], fov: 69 } },
  lamp: { ...w.lamp, camera: teaser.shots.lamp.camera, needs: undefined },
  party: {
    ...w.party,
    players: w.party.players.map((player) => {
      if (player.name === "Tavi") return {
        ...player, at: q(0.04, null, -3.65), look: [IN + 172, 0],
        camera: { path: [q(-1.75, 1.72, -12.2), q(-0.57, 1.49, -11.84)], look: [q(0.1, 1.42, -2.8), q(0.01, 1.34, -2.8)], ease: "glide", fov: 72 },
      };
      if (player.name === "Juno") return {
        ...player, at: q(5.5, null, -3.5), do: [{ at: 0.3, route: [flat(q(1.61, 0, -3.12))], sprint: true }, ...player.do.slice(1)],
      };
      return player;
    }),
    creatures: [{ ...w.party.creatures[0], at: q(-1.08, null, -3.78) }],
  },
  name: {
    ...w.name, camera: teaser.shots.name.camera, needs: undefined,
    title: { ...w.name.title, at: p(-9.65, 7.8, 44), width: 17.2, small: "under" },
  },
};
const cut = wide.cut.map((clip) => {
  if (clip.shot !== "party") return clip;
  const [first, last] = clip.looks;
  return { ...clip, looks: [{ ...first, split: { ...first.split, layout: "quarters", fit: "whole" } }, last] };
});
const words = wide.words.map((line) => {
  // A single line below the logo leaves room for Home's title, rank and controls.
  if (line.line === "launch") return { ...line, x: 0.48, y: 0.522, size: 0.44, wide: 0.61, fr: { size: 0.36 } };
  if (line.line === "together") return { ...line, x: 0.5, y: 0.513, until: CUTS.party + 155, size: 0.74, wide: 0.63 };
  return { ...line, x: 0.5, y: 0.20, size: 0.95, wide: 0.46 };
});
export default { ...wide, name: "evolution-tall", size: [1080, 1920], cut, shots, words };

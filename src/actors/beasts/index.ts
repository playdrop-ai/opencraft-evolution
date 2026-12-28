/** The animals of 2.0: what the rules call them, how large they stand and how they are drawn in the pixel look. */
import type { Clip } from "./kit/types";
import { beast, type BeastModel, type Skeleton } from "./beast";
import skeletons from "./data/herd.json";
import * as farm from "./pixel/farm";
import * as wild from "./pixel/wild";

const bones = skeletons as unknown as Record<string, Skeleton>;
/** `zoom` brings the sculpture to the size the rules give it; widths and heights are those of src/content/creatures.ts. */
export const cow = beast({ skeleton: bones.cow, boxes: farm.cow, zoom: 0.88, width: 0.9, height: 1.4, look: 45 });
export const pig = beast({ skeleton: bones.pig, boxes: farm.pig, zoom: 0.98, width: 0.9, height: 0.9, look: 35 });
export const sheep = beast({ skeleton: bones.sheep, boxes: farm.sheep, zoom: 1.2, width: 0.9, height: 1.3, look: 45 });
/** A sheep that has just been shorn: the same bones under another coat. */
export const shorn = beast({ skeleton: bones.shorn, boxes: farm.shorn, zoom: 1.2, width: 0.9, height: 1.3, look: 45 });
export const chicken = beast({ skeleton: bones.chicken, boxes: farm.chicken, zoom: 1.12, width: 0.4, height: 0.7, look: 60 });
export const horse = beast({ skeleton: bones.horse, boxes: wild.horse, zoom: 0.96, width: 1.4, height: 1.6, mount: true, look: 50, clips: { special: "rear" } });
/** Haunches down, front legs straight, eyes on whoever told it to. */
const sit: Clip = { seconds: 0.7, hold: true, keys: [{ t: 0 }, { t: 1, move: [0, -0.17, -0.03], feet: { F: [0, 0, -0.05, 0], H: [0.03, 0, 0.23, -58] }, bones: { body: [-38, 0, 0], neck: [18, 0, 0], head: [16, 0, 0], tail1: [30, 0, 0], tail2: [10, 0, 0] } }] };
export const wolf = beast({ skeleton: bones.wolf, boxes: wild.wolf, zoom: 0.85, width: 0.6, height: 0.85, look: 55, extra: { sit }, clips: { special: "call" } });
/** The mouth landmark is in front of the lips. Put the haft behind them, between the jaws. */
const mouth = bones.wolf.points.mouth!, pixels = 16 * wolf.fit!.zoom;
export const WOLF_JAW = wolf.bones.findIndex((b) => b.name === "jaw");
export const WOLF_GRIP = {
  pixel: { bone: wolf.bones.findIndex((b) => b.name === "box-head"), at: [0, 10 / pixels, 13.6 / pixels] as const },
  sculpt: { bone: wolf.bones.findIndex((b) => b.name === mouth.bone), at: [mouth.at[0], mouth.at[1] - 0.009, mouth.at[2] - 0.091] as const },
};
export const WOLF_NECK = {
  pixel: { bone: wolf.bones.findIndex((b) => b.name === "box-body"), at: [0, 10.5 / pixels, 6.46 / pixels] as const },
  sculpt: { bone: wolf.bones.findIndex((b) => b.name === "neck"), at: bones.wolf.points.collar!.at },
};
export const spider = beast({ skeleton: bones.spider, boxes: wild.spider, zoom: 1.2, width: 1.4, height: 0.9, look: 25 });
export const fish = beast({ skeleton: bones.fish, boxes: wild.fish, zoom: 1.3, width: 0.3, height: 0.25 });

export const BEASTS = { cow, pig, sheep, shorn, chicken, horse, wolf, spider, fish } as const;
export type BeastKey = keyof typeof BEASTS;
export const isBeast = (key: string): key is BeastKey => Object.hasOwn(BEASTS, key);
export type { BeastModel };

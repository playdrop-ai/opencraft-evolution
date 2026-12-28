/** Every actor by kind. Animals come baked from src/actors/beasts and our dangers from src/actors/dangers; people are bodies of src/actors/people. */
import type { ActorView } from "../../contract";
import { chicken, cow, fish, horse, isBeast, pig, sheep, shorn, spider, wolf } from "../beasts";
import { dimming, emberwisp, hushling, isDanger } from "../dangers";
import type { ActorModel } from "./kit";

export type ActorKind = ActorView["kind"];
/** What can stand in the world: every kind, and a sheep without its wool, which is a body of its own. */
export type BodyKey = ActorKind | "shorn";
/** Kinds with a human shape: src/actors/people draws them, with bodies that come from files. */
export type PersonKind = "maker" | "zombie" | "skeleton";
/** What the rest of the actors needs to know about such a body: how large it is. It has no sculpt and carries nobody. */
const PERSON: ActorModel = { sculpt: { key: "person", bones: [], groups: [], voxel: 1, cell: 1, scale: 1 }, bones: [], animate: () => {}, size: { width: 0.6, height: 1.8, length: 0.6 } };
export const ACTORS: Readonly<Record<BodyKey, ActorModel>> = { maker: PERSON, cow, pig, sheep, shorn, chicken, horse, wolf, fish, spider, zombie: PERSON, skeleton: PERSON, emberwisp, hushling, dimming };
export const isPerson = (kind: string): kind is PersonKind => kind === "maker" || kind === "zombie" || kind === "skeleton";
/** Every body with a crowd of its own in draw/layer.ts. */
export const BODY_KEYS = (Object.keys(ACTORS) as BodyKey[]).filter((k) => !isPerson(k));
export const ACTOR_KINDS = (Object.keys(ACTORS) as BodyKey[]).filter((k): k is ActorKind => k !== "shorn");
export const bodyKey = (a: Pick<ActorView, "kind" | "shorn">): BodyKey => (a.kind === "sheep" && a.shorn ? "shorn" : a.kind);
export { isBeast, isDanger };
/** Whether its meshes come from the baked files. */
export const isBaked = (key: string): boolean => isBeast(key) || isDanger(key);
export type { ActorModel } from "./kit";

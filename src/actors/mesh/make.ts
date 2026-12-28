/** Finds a sculpt by name and builds one mesh of it. The same code runs in the worker, on the page and in tests. */
import type { StyleId } from "../../contract";
import { ACTORS, type BodyKey } from "../models";
import { itemModel } from "../items";
import type { Sculpt } from "../sculpt/model";
import { buildLook, type Detail, type LookMesh } from "./build";

/** "cow", "item:iron_pickaxe". */
export type ModelKey = string;
export function sculptOf(key: ModelKey): Sculpt {
  if (key.startsWith("item:")) return itemModel(key.slice(5)).sculpt;
  const model = ACTORS[key as BodyKey];
  if (!model?.bones.length) throw new Error(`no model named ${key}`);
  return model.sculpt;
}
export const makeMesh = (key: ModelKey, look: StyleId, detail: Detail): LookMesh => buildLook(sculptOf(key), look, detail);

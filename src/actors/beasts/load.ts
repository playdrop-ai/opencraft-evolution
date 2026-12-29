/**
 * Fetches the animals of one look when that look comes on, after the first picture: meshes from one packed file each, and
 * for the real look the two pictures of their coats. The pixel look needs no file, its boxes are painted on the spot.
 */
import type { StyleId } from "../../contract";
import type { Detail, LookMesh } from "../mesh/build";
import { anatomy } from "./anatomy";
import type { BeastModel } from "./beast";
import skeletons from "./data/herd.json";
import paintLarge from "./data/herd-paint.webp?url";
import paintSmall from "./data/herd-paint-small.webp?url";
// Which way the hair lies changes slowly over a coat: at half the size nobody sees a difference, and it takes 17 MB less on the card. The large one stays for the tools.
import leaning from "./data/herd-lean-small.webp?url";
import real from "./data/herd-real.bin?url";
import toon from "./data/herd-toon.bin?url";
import voxel from "./data/herd-voxel.bin?url";
import { boxMesh } from "./pixel/box";
import { partOf, unpack } from "./unpack";
import { Pictures } from "../pictures";

const FILES: Partial<Record<StyleId, string>> = { voxel, toon, real };
const files = new Map<StyleId, Promise<Uint8Array>>();
/** Opens a gzip file. Browsers do this themselves; the package needs no code for it. */
export async function gunzip(packed: Response): Promise<Uint8Array> {
  if (!packed.ok || !packed.body) throw new Error(`animals: ${packed.status} for ${packed.url}`);
  return new Uint8Array(await new Response(packed.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
const file = (look: StyleId): Promise<Uint8Array> => {
  let f = files.get(look);
  if (!f) { f = fetch(FILES[look]!).then(gunzip); f.catch(() => files.delete(look)); files.set(look, f); }
  return f;
};
/** Frees the packed file of a look once its animals stand. */
export const forgetFile = (look: StyleId): void => { files.delete(look); };

const opening = new Map<string, Promise<LookMesh["solid"][]>>();
let line: Promise<unknown> = Promise.resolve();
/** All levels of one animal. They are unpacked one animal a task, 1 to 12 ms each, so that frames keep coming, and once for all levels that are asked for together. */
function open(look: StyleId, kind: string): Promise<LookMesh["solid"][]> {
  const id = `${look}|${kind}`, packed = file(look); let job = opening.get(id);
  if (!job) {
    // Only the unpacking stands in line. A file that is slow to come, or never comes, holds up no animal of another look.
    job = packed.then((bytes) => { const mine = line.then(() => new Promise((next) => setTimeout(next, 0))).then(() => { const all = unpack(partOf(bytes, kind), tileOf(kind)); return look === "real" ? anatomy(kind, all) : all; }); line = mine.catch(() => undefined); return mine; });
    opening.set(id, job); const done = (): void => { opening.delete(id); }; job.then(done, done);
  }
  return job;
}

/** Meshes in a file by level of detail: cubes and enamel have two and three, the real look a body and its fur three times. */
export function pickLevel(look: StyleId, all: LookMesh["solid"][], detail: Detail): LookMesh {
  if (look === "real") return { solid: all[detail * 2], veil: all[detail * 2 + 1].index.length ? all[detail * 2 + 1] : null };
  return { solid: all[look === "voxel" ? (detail === 2 ? 1 : 0) : Math.min(detail, all.length - 1)], veil: null };
}
/** Our own dangers have no picture in the shared one: their colours lie in the mesh. */
export const tileOf = (kind: string): [number, number, number, number] => (skeletons as unknown as Record<string, { tile: [number, number, number, number] } | undefined>)[kind]?.tile ?? [0, 0, 1, 1];
export async function beastMesh(model: BeastModel, look: StyleId, detail: Detail): Promise<LookMesh> {
  if (look === "pixel") return { solid: boxMesh(model.boxes, model.fit!.zoom, model.bones.length - model.boxes.bones.length, detail === 2 ? 2 : 1), veil: null };
  return pickLevel(look, await open(look, model.baked), detail);
}

/** Both pictures: the paint of the coats, and which way hair lies. */
export async function coatPictures(small: boolean, whole = false): Promise<Pictures> {
  const get = async (url: string): Promise<Blob> => { const got = await fetch(url); if (!got.ok) throw new Error(`animals: ${got.status} for ${got.url}`); return got.blob(); };
  const [paint, lean] = await Promise.all([get(small ? paintSmall : paintLarge), get(leaning)]), anisotropy = small ? 2 : 6;
  return Pictures.of([{ blob: paint, color: true, anisotropy }, { blob: lean, color: false, anisotropy }], whole);
}

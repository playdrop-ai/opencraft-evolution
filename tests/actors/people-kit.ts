/** Bodies, motions and people for tests: read from the files of the game, without a browser or a graphics card. */
import { readFileSync, readdirSync } from "node:fs";
import { vi } from "vitest";
import * as Kit from "@playdrop/avatar-kit";
import type { ActionId, ActorView } from "../../src/contract";
import { BODIES, LEVEL, type BodyId } from "../../src/actors/people/cast";
import { readBody, type BodyFile } from "../../src/actors/people/file";
import type { Moves } from "../../src/actors/people/kit";
import { modelOf, type PersonModel } from "../../src/actors/people/model";

export { BODIES };
export const LEVELS = Object.values(LEVEL);
const HERE = new URL("../../src/actors/people/bodies/", import.meta.url), MOTIONS = new URL("../../vendor/avatar-kit/motions.bin", import.meta.url), bytes = (url: URL): ArrayBuffer => { const b = readFileSync(url); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
export const bodyFiles = (): string[] => readdirSync(HERE).filter((f) => f.endsWith(".glb"));
export const sizeOf = (file: string): number => bytes(new URL(file, HERE)).byteLength;
export const bodyBytes = (file: string): ArrayBuffer => bytes(new URL(file, HERE));
export const openBody = (file: string): Promise<BodyFile> => readBody(bodyBytes(file));

export const moves = (): Moves => ({ module: Kit, bank: Kit.readMotions(bytes(MOTIONS)) });
const models = new Map<string, Promise<PersonModel>>();
/** Pictures are not decoded here: nothing in a test looks at them. */
export function modelFor(body: BodyId, level: number, small = false): Promise<PersonModel> {
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap ??= () => Promise.resolve({ width: 1, height: 1, close() {} });
  const file = `${body}${level}${small && level > 3 ? ".phone" : ""}.glb`; let m = models.get(file);
  if (!m) models.set(file, (m = openBody(file).then((f) => modelOf(f, moves(), small))));
  return m;
}
export const someone = (action: ActionId, more: Partial<ActorView> = {}): ActorView => ({ id: 5, kind: "maker", x: 0, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 0, vy: 0, vz: 0, action, actionTime: 0.3, stride: 0.7, held: null, hurt: 0, ...more }) as ActorView;

/**
 * Answers the game's own requests from the files of the project: bodies and motions, unless their level is on the list of those that
 * never come. The animals have tests of their own, so nothing comes for them unless `herd` says so. A name in `broken` fails once for every
 * time it stands there. Undo it with `vi.unstubAllGlobals()`.
 */
export function serve(): { late: number[]; asked: string[]; broken: string[]; herd: boolean } {
  const state = { late: [] as number[], asked: [] as string[], broken: [] as string[], herd: false };
  vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 1, height: 1, close() {} }));
  vi.stubGlobal("fetch", (url: string) => {
    const name = String(url).replace(/[?#].*$/, "").replace(/^.*\//, ""), level = Number(/(\d)(\.phone)?\.glb$/.exec(name)?.[1]); state.asked.push(name);
    const at = state.broken.indexOf(name); if (at >= 0) { state.broken.splice(at, 1); return Promise.resolve({ ok: false, status: 503, url: name }); }
    if (state.herd && name.startsWith("herd-")) return Promise.resolve(new Response(readFileSync(new URL(`../../src/actors/beasts/data/${name}`, import.meta.url))));
    if (state.late.includes(level) || !(level || name === "motions.bin")) return new Promise(() => {});
    return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(level ? bodyBytes(name) : bytes(MOTIONS)) });
  });
  return state;
}

/** Waits of a second and more happen only when `pass` says so; all shorter ones run as ever. Undo it with `vi.unstubAllGlobals()`. */
export function longWaits(): (seconds: number) => void {
  const real = setTimeout, clear = clearTimeout, list = new Map<object, { at: number; run: () => void }>(); let now = 0;
  vi.stubGlobal("setTimeout", (run: () => void, ms = 0) => { if (ms < 1000) return real(run, ms); const id = {}; list.set(id, { at: now + ms, run }); return id; });
  vi.stubGlobal("clearTimeout", (id: object) => { if (!list.delete(id)) clear(id as never); });
  return (seconds) => { now += seconds * 1000; for (const [id, w] of [...list]) if (w.at <= now) { list.delete(id); w.run(); } };
}

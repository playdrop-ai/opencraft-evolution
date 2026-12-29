/**
 * The bounced light of Real, run for real: the shaders of the game itself on the processor (`wgsl-run.ts`), in small worlds made of a few boxes. It holds the
 * room that was measured in the browser: limestone, a red and a blue wall of wool, white columns, and a hole in the roof that the sun of noon falls through.
 */
import * as THREE from "three/webgpu";
import { HEIGHT, makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { sunDirection } from "../../src/sim/clock";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { GX, GY, GZ, LOOKS } from "../../src/render/styles/real/faces";
import { buildLooks } from "../../src/render/styles/real/looks";
import { FLAMES_AT, SOFT_AT, STATE_AT } from "../../src/render/styles/real/relight";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { CraftTable } from "../../src/render/styles/real/ground/craft";
import { Fn, float, instanceIndex, storage, vec4, type N } from "../../src/render/styles/real/tsl";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";
import { CpuCompute } from "./wgsl-run";

type P3 = readonly [number, number, number];
export const NOON = 0.25, MIDNIGHT = 0.75;
/** A place and a direction, and two numbers more for whoever has a use for them. */
export interface Asked { readonly p: P3; readonly n: P3; readonly w?: number; readonly v?: number }

/** A world held in a map. */
export class Boxes {
  private readonly cells = new Map<number, number>();
  private readonly key = (x: number, y: number, z: number): number => ((x + 512) * 1024 + (z + 512)) * 128 + y;
  /** `ground`: flat stone up to and with this height. */
  constructor(readonly ground = -1) {}
  put(x: number, y: number, z: number, block: string | 0, variant = 0): void { this.cells.set(this.key(x, y, z), block === 0 ? 0 : makeState(BLOCK[block], variant)); }
  fill(a: P3, b: P3, block: string | 0, variant = 0): this { for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) this.put(x, y, z, block, variant); return this; }
  readonly get = (x: number, y: number, z: number): number => (y < 0 || y >= HEIGHT ? 0 : this.cells.get(this.key(x, y, z)) ?? (y <= this.ground ? makeState(BLOCK.stone) : 0));
  readonly view = { get: this.get, light: () => 0xf000, isLoaded: () => true, top: () => 100 } as unknown as WorldView;
}

let table: Float32Array | null = null;
/** The colours of the blocks as the game has them, with the means of the photographed maps. */
export const colours = (): Float32Array => { if (!table) { table = buildLooks().mean; new CraftTable({ when: () => Promise.resolve(false) } as never).paint(table); } return table; };
const noise = buildNoiseTexture();

export class Rig {
  readonly cpu = new CpuCompute();
  readonly volume: BounceVolume;
  readonly sky = skyOn(noise);
  readonly eye: THREE.Vector3;
  /** Invocations handed to the graphics card in the last frame. */
  work = 0;
  /** Places that are asked about in one go. */
  readonly most = 1024;
  /** Light arriving on surfaces, as a pixel there reads it: point and direction for each. The fourth number is how much of it is known. */
  readonly light: (...at: Asked[]) => number[][];

  constructor(readonly world: { readonly view: WorldView }, eye: P3, phase = NOON, high = true) {
    // No clouds: they are read from a smaller copy of the noise, which the processor does not have.
    Object.assign(this.sky, { cloudShade: () => float(1) });
    this.cpu.strict = true; this.eye = new THREE.Vector3(...eye); this.hour(phase);
    const renderer = { compute: (n: THREE.ComputeNode, size?: number) => { this.work += size ?? (n.count as number); this.cpu.compute(n, size ?? null); } };
    this.volume = new BounceVolume({ world: world.view, renderer } as unknown as RenderContext, this.sky, colours(), high);
    this.light = this.ask((p, n) => this.volume.gather(this.volume.spot(p.xyz, n.xyz), n.xyz, n.xyz));
  }
  /** Any question to the shaders of the volume, for any number of places: `p` and `n` as given, each with one more number, `w` and `v`. */
  ask(answer: (p: N, n: N) => N): (...at: Asked[]) => number[][] {
    const { most } = this, points = new Float32Array(most * 8), out = new Float32Array(most * 4), from = storage(new THREE.StorageBufferAttribute(points, 4), "vec4", most * 2).toReadOnly(), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", most);
    const node = (Fn(() => { const p: N = from.element(instanceIndex.mul(2)).toVar(), n: N = from.element(instanceIndex.mul(2).add(1)).toVar(); to.element(instanceIndex).assign(vec4(answer(p, n)).mul(float(1))); })() as N).compute(most) as THREE.ComputeNode;
    const some = (at: Asked[]): number[][] => { at.forEach(({ p, n, w = 0, v = 0 }, i) => { points.set([...p, w, ...n, v], i * 8); }); this.cpu.compute(node, at.length); return at.map((_, i) => [...out.subarray(i * 4, i * 4 + 4)]); };
    return (...at) => { const all: number[][] = []; for (let i = 0; i < at.length; i += most) all.push(...some(at.slice(i, i + most))); return all; };
  }
  /** Sun and moon as the game has them. */
  hour(phase: number, hush = 0): void { this.sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView); }
  run(frames: number): this { for (let i = 0; i < frames; i++) { this.work = 0; this.volume.update(this.eye, 1 / 60); } return this; }
  /** Changes the world as a player does: the blocks at once, and the mesh of the ground around them with them. */
  edit(change: (world: Boxes) => void): this { change(this.world as Boxes); for (const x of [-32, 0, 32]) for (const z of [-32, 0, 32]) this.volume.rebuilt(x, z, 32); return this; }
  /** The same averaged over a patch of floor, wall or ceiling. */
  patch(a: P3, b: P3, n: P3, steps = 5): number[] {
    const at: { p: P3; n: P3 }[] = [], mid = (i: number, k: number): number => a[k] + ((b[k] - a[k]) * (i + 0.5)) / steps, [u, v] = [0, 1, 2].filter((k) => n[k] === 0);
    for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) { const p = [...a] as [number, number, number]; p[u] = mid(i, u); p[v] = mid(j, v); at.push({ p, n }); }
    return this.light(...at).reduce((s, l) => s.map((x, i) => x + l[i] / at.length), [0, 0, 0, 0]);
  }
  /** What the volume keeps for one side of one cell: soft light, light of lamps, and the share of the sun, or null where there is no face. */
  face(x: number, y: number, z: number, look: number): { soft: number[]; lamps: number[]; sun: number } | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { relight, list } = this.volume as any, words = relight.kept.value.array as Uint32Array, n = (list.told as Uint16Array)[(((z & (GZ - 1)) * GY + (y & (GY - 1))) * GX + (x & (GX - 1))) * 6 + look] - 1; if (n < 0) return null;
    const open = (w: number): number[] => [w & 255, (w >>> 8) & 255, (w >>> 16) & 255].map((v) => v * 2 ** (((w >>> 24) & 31) - 22)), bits = (w: number): number => { let k = 0; for (; w; w &= w - 1) k++; return k; };
    const home = n * relight.stride; return { soft: open(words[home + SOFT_AT]), lamps: open(words[home + FLAMES_AT]), sun: bits(words[home + STATE_AT] >>> 16) / 16 };
  }
  /** Light of the sky from one direction, as the last frame had it. */
  glow([x, y, z]: readonly number[]): number[] {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sky = ((this.volume as any).relight.rayData.array as Uint32Array).subarray(256), all = Math.abs(x) + Math.abs(y) + Math.abs(z), f = [x / all, z / all], q = y >= 0 ? f : [(1 - Math.abs(f[1])) * (f[0] < 0 ? -1 : 1), (1 - Math.abs(f[0])) * (f[1] < 0 ? -1 : 1)];
    const [u, v] = q.map((c) => Math.min(31, Math.floor((c * 0.5 + 0.5) * 32))), w = sky[v * 32 + u]; return [w & 255, (w >>> 8) & 255, (w >>> 16) & 255].map((c) => c * 2 ** (((w >>> 24) & 31) - 22));
  }
  /** Every face in a box of cells, with the colour of the block it belongs to. */
  *faces(a: P3, b: P3): Generator<{ at: P3; look: number; soft: number[]; lamps: number[]; sun: number; albedo: number[]; slant: number }> {
    const o = this.volume.occupancy, L = (this.sky.lightDir as unknown as { value: THREE.Vector3 }).value;
    for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) for (let look = 0; look < 6; look++) {
      const n = LOOKS[look], behind: P3 = [x - n[0], y - n[1], z - n[2]]; if (o.body(x, y, z) || !o.body(...behind)) continue;
      const f = this.face(x, y, z, look), line = o.idAt(...behind) * 24 + (look === 2 ? 8 : look === 3 ? 16 : 0); if (f) yield { at: [x, y, z], look, ...f, albedo: [...colours().subarray(line, line + 3)], slant: Math.max(0, n[0] * L.x + n[1] * L.y + n[2] * L.z) };
    }
  }
  dispose(): void { this.volume.dispose(); }
}
export const luma = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

/** Inside of the room: 17 wide, 11 high, 24 deep. The sun of noon comes from the front and the right, and falls on the far wall. */
export const ROOM = { x: 0, y: 83, z: 0, w: 17, h: 11, d: 24 } as const;
export const EYE: P3 = [8.5, 84.66, 21.5];
export function room(left = "red_wool", right = "blue_wool", hole = true): Boxes {
  const { x, y, z, w, h, d } = ROOM, b = new Boxes(60);
  b.fill([x - 1, y - 1, z - 1], [x + w, y + h, z + d], "limestone").fill([x, y, z], [x + w - 1, y + h - 1, z + d - 1], 0);
  b.fill([x - 1, y, z], [x - 1, y + h - 1, z + d - 1], left).fill([x + w, y, z], [x + w, y + h - 1, z + d - 1], right);
  b.fill([4, y, 10], [5, y + 4, 11], "white_wool").fill([10, y, 7], [11, y + 7, 8], "white_wool");
  if (hole) opening(b, 0);
  return b;
}
export const opening = (b: Boxes, block: string | 0): Boxes => b.fill([5, ROOM.y + ROOM.h, 4], [11, ROOM.y + ROOM.h, 7], block);

/** Growable vertex storage in the one layout that every actor and item mesh uses (32 bytes a vertex). */
import type { PolySink } from "./poly";

/** `share` and `uv` only come with animals of the real look: how much each of the four bones in `bind` holds, and where a point lies in the shared picture of all coats and on the tile of close detail. */
export interface MeshData {
  /** Rest-pose position, 3 floats. */
  position: Float32Array;
  /** Rest-pose normal, signed 16-bit normalised, 4 per vertex. */
  normal: Int16Array;
  /** sRGB red, green, blue, glow. */
  paint: Uint8Array;
  /** First bone, second bone, share of the second, flutter. */
  bind: Uint8Array;
  /** Substance id, seam distance, openness, dye (or opacity in the veil pass). */
  finish: Uint8Array;
  index: Uint16Array | Uint32Array;
  share?: Uint8Array;
  uv?: Float32Array;
}
export const transferList = (d: MeshData): ArrayBuffer[] =>
  [d.position, d.normal, d.paint, d.bind, d.finish, d.index].map((a) => a.buffer as ArrayBuffer);

const hexCache = new Map<string, number>();
export function hexToInt(hex: string): number {
  let v = hexCache.get(hex);
  if (v === undefined) { v = parseInt(hex.slice(1), 16); hexCache.set(hex, v); }
  return v;
}
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** What the next vertices are made of. */
export interface Coat { color(x: number, y: number, z: number): number; trim: number | null; glow: number; sub: number; trimSub: number; last: number; /** Paints that take no dye. */ plain?: readonly number[] }

export class MeshSink implements PolySink {
  count = 0;
  private tris = 0;
  position = new Float32Array(3 * 1024);
  normal = new Int16Array(4 * 1024);
  paint = new Uint8Array(4 * 1024);
  bind = new Uint8Array(4 * 1024);
  finish = new Uint8Array(4 * 1024);
  index = new Uint32Array(3 * 2048);
  coat: Coat = { color: () => 0xffffff, trim: null, glow: 0, sub: 0, trimSub: 6, last: 0 };

  private room(): void {
    if (this.count * 3 < this.position.length) return;
    const grow = <T extends Float32Array | Int16Array | Uint8Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a as never); return b; };
    this.position = grow(this.position); this.normal = grow(this.normal); this.paint = grow(this.paint);
    this.bind = grow(this.bind); this.finish = grow(this.finish);
  }
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, bone: number, trim: boolean): number {
    this.room();
    const i = this.count++, c = this.coat, brass = trim && c.trim !== null;
    const rgb = brass ? c.trim! : c.color(x, y, z);
    this.position.set([x, y, z], i * 3);
    this.normal.set([Math.round(nx * 32767), Math.round(ny * 32767), Math.round(nz * 32767), 0], i * 4);
    this.paint.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, byte(brass ? 0 : c.glow)], i * 4);
    this.bind.set([bone, bone, 0, 0], i * 4);
    this.finish.set([brass ? c.trimSub : c.sub, 255, 255, c.plain?.includes(rgb) ? 0 : byte(c.last)], i * 4);
    return i;
  }
  tri(a: number, b: number, c: number): void {
    if ((this.tris + 1) * 3 > this.index.length) { const g = new Uint32Array(this.index.length * 2); g.set(this.index); this.index = g; }
    this.index[this.tris * 3] = a; this.index[this.tris * 3 + 1] = b; this.index[this.tris * 3 + 2] = c;
    this.tris++;
  }
  weights(i: number, b0: number, b1: number, share: number): void { this.bind[i * 4] = b0; this.bind[i * 4 + 1] = b1; this.bind[i * 4 + 2] = byte(share); }
  flutter(i: number, v: number): void { this.bind[i * 4 + 3] = byte(v); }
  seam(i: number, v: number): void { this.finish[i * 4 + 1] = byte(v); }
  open(i: number, v: number): void { this.finish[i * 4 + 2] = byte(v); }
  last(i: number, v: number): void { this.finish[i * 4 + 3] = byte(v); }
  get triangles(): number { return this.tris; }
  done(): MeshData {
    const n = this.count;
    return {
      position: this.position.slice(0, n * 3), normal: this.normal.slice(0, n * 4), paint: this.paint.slice(0, n * 4),
      bind: this.bind.slice(0, n * 4), finish: this.finish.slice(0, n * 4), index: n <= 65535 ? new Uint16Array(this.index.subarray(0, this.tris * 3)) : this.index.slice(0, this.tris * 3),
    };
  }
}

/** Collects triangles with colour, detail coordinates and the bones that move them, then makes one geometry. */
import { BufferAttribute, BufferGeometry } from 'three';
import { cross, linear, norm, sub, type RGB, type V3 } from './math';

export type Hold = [bone: number, weight: number][];

export class Sheet {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly col: number[] = []; readonly uv: number[] = [];
  readonly joint: number[] = []; readonly weight: number[] = []; readonly index: number[] = [];

  get count(): number { return this.pos.length / 3; }

  /** Adds a point and returns its number. Colours are sRGB 0..1. */
  point(p: V3, n: V3, c: RGB, hold: Hold, u = 0, v = 0): number {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
    this.col.push(linear(c[0]), linear(c[1]), linear(c[2])); this.uv.push(u, v);
    for (let i = 0; i < 4; i++) { this.joint.push(hold[i]?.[0] ?? 0); this.weight.push(hold[i]?.[1] ?? 0); }
    return this.count - 1;
  }
  tri(a: number, b: number, c: number): void { this.index.push(a, b, c); }

  /** One flat triangle or quad with its own points. Corners run anticlockwise seen from outside. */
  face(corners: V3[], color: RGB | RGB[], holds: Hold[] | Hold, normal?: V3): void {
    const n = normal ?? norm(cross(sub(corners[1], corners[0]), sub(corners[corners.length - 1], corners[0])));
    const many = Array.isArray(color[0]) ? color as RGB[] : null;
    const each = Array.isArray(holds[0]?.[0]) ? holds as Hold[] : null;
    const ids = corners.map((p, i) => this.point(p, n, many ? many[i] : color as RGB, each ? each[i] : holds as Hold));
    for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry(), n = this.count;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(this.joint), 4));
    g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(this.weight), 4));
    g.setIndex(new BufferAttribute(n > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    return g;
  }
}

/**
 * A block that was just put down gets its weight here. For a quarter of a second a frame comes down around it, meets its
 * edges and sinks into them, in the style's own language: square texels that step into place in Pixel, a hail of small
 * cubes in Voxel, a brass wire that closes round the pour in Toon. In Real a low bank of dust rolls out from under it instead.
 * The block itself stands from the first moment. Nothing waits for this, and nothing in the world knows of it.
 */
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../contract";
import type { Shape } from "../../content/blocks";
import type { N, RenderContext, SceneLayer, StyleRenderer } from "../types";
import type { Paints } from "../core/particles";
import { Fn, abs, attribute, clamp, dot, exp, floor, max, mix, normalLocal, positionGeometry, rgb, sin, smoothstep, uniform, varying, vec3, vec4 } from "../core/tsl";

/** Seconds until the frame meets the block, and until it is gone. */
export const MEET = 0.075, GONE = 0.34;
/** Dust takes longer to lie down. */
const DUST = 0.8;
/** Blocks from the edge at which it starts: sideways, and away from what the block sits on. */
const WIDE = 0.09, HIGH = 0.14;
/** Low corner and size of the frame around each shape that gets one. The rest is too slight to have weight. */
const HULL: Partial<Record<Shape, readonly [number, number]>> = { cube: [1, 1], stair: [1, 1], half: [1, 0.5], lamp: [0.6, 1] };
export const frames = (shape: Shape): boolean => shape in HULL;

/** How far out the frame still is `t` seconds after the block was put down: 1 at the start, 0 once it has met the block. It falls, so it is fastest at the end. */
export const away = (t: number): number => { const u = Math.min(1, Math.max(0, t / MEET)); return 1 - u * u; };

const EDGES: readonly (readonly [0 | 1 | 2, number, number])[] = ([0, 1, 2] as const).flatMap((axis) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [axis, a, b] as const));
const onEdge = ([axis, a, b]: readonly [number, number, number], along: number): [number, number, number] => { const p: [number, number, number] = [0, 0, 0]; p[axis] = along; p[(axis + 1) % 3] = a * 0.5; p[(axis + 2) % 3] = b * 0.5; return p; };

/**
 * All pieces of a frame around a cube of size 1 about the origin. `spot` is where a corner of a piece belongs, `position`
 * how far it lies from there in metres, `own` a number 0..1 per piece.
 */
export function frameGeometry(style: StyleId): THREE.BufferGeometry {
  if (style === "real") return bankGeometry();
  const position: number[] = [], normal: number[] = [], spot: number[] = [], own: number[] = [];
  const cube = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = cube.getAttribute("position"), n = cube.getAttribute("normal");
  const piece = (at: (x: number, y: number, z: number) => readonly [number, number, number], size: number, k: number) => {
    for (let i = 0; i < p.count; i++) {
      const v = [p.getX(i), p.getY(i), p.getZ(i)] as const;
      position.push(v[0] * size, v[1] * size, v[2] * size); normal.push(n.getX(i), n.getY(i), n.getZ(i)); spot.push(...at(...v)); own.push((k * 0.618034) % 1);
    }
  };
  if (style === "toon") {
    // Wires are whole: the ends of each belong to two corners of the block, so it grows and shrinks with the frame.
    EDGES.forEach((e, k) => piece((x, y, z) => onEdge(e, Math.sign([x, y, z][e[0]]) * 0.5), 0.042, k));
    for (let k = 0; k < 8; k++) piece(() => [(k & 1) - 0.5, ((k >> 1) & 1) - 0.5, (k >> 2) - 0.5], 0.07, k);
  } else {
    const across = style === "pixel" ? 8 : 10, size = style === "pixel" ? 1 / 8 : 1 / 10;
    let k = 0;
    // Corners belong to three edges and are set once.
    for (const e of EDGES) for (let i = e[0] === 0 ? 0 : 1; i < across - (e[0] === 0 ? 0 : 1); i++) { const at = onEdge(e, (i + 0.5) / across - 0.5); piece(() => at, size, k++); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("spot", new THREE.Float32BufferAttribute(spot, 3)); g.setAttribute("own", new THREE.Float32BufferAttribute(own, 1));
  return g;
}

/** A strip around the foot of the block. `spot` is the place on its outline and the share of the way out, `position` the direction out. */
function bankGeometry(around = 48, out = 5): THREE.BufferGeometry {
  const position: number[] = [], spot: number[] = [], own: number[] = [], index: number[] = [];
  for (let i = 0; i <= around; i++) for (let k = 0; k <= out; k++) {
    const a = (i / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), edge = 0.5 / Math.max(Math.abs(c), Math.abs(s));
    position.push(c, 0, s); spot.push(c * edge, k / out, s * edge); own.push(a);
    if (i < around && k < out) { const q = i * (out + 1) + k; index.push(q, q + out + 1, q + 1, q + 1, q + out + 1, q + out + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("spot", new THREE.Float32BufferAttribute(spot, 3)); g.setAttribute("own", new THREE.Float32BufferAttribute(own, 1)); g.setIndex(index);
  return g;
}

export class Settle implements SceneLayer {
  private readonly meshes = new Map<StyleId, THREE.Mesh>();
  private readonly time: N = uniform(1); private readonly middle: N = uniform(new THREE.Vector3()); private readonly size: N = uniform(new THREE.Vector3(1, 1, 1)); private readonly up: N = uniform(new THREE.Vector3(0, 1, 0));
  private readonly pale: N = uniform(new THREE.Vector3(1, 1, 1)); private readonly plain: N = uniform(new THREE.Vector3(1, 1, 1)); private readonly light: N = uniform(new THREE.Vector4(1, 0, 0, 0));
  private left = 0;
  /** Seconds since the last block was put down, or Infinity once its frame has gone. */
  get since(): number { return this.left > 0 ? DUST - this.left : Infinity; }

  /** `up` points away from what the block sits on. */
  start(x: number, y: number, z: number, shape: Shape, up: readonly [number, number, number], paints: Paints, light: THREE.Vector4): void {
    const hull = HULL[shape];
    if (!hull) return;
    this.left = DUST; this.time.value = 0;
    this.middle.value.set(x + 0.5, y + hull[1] / 2, z + 0.5); this.size.value.set(hull[0], hull[1], hull[0]); this.up.value.set(...up); this.light.value.copy(light);
    const by = [...paints].sort((a, b) => b[0] + b[1] + b[2] - a[0] - a[1] - a[2]);
    this.pale.value.set(...by[0]); this.plain.value.set(...by[Math.min(1, by.length - 1)]);
  }
  step(dt: number): void { if (this.left > 0) { this.left -= dt; this.time.value = DUST - this.left; } }
  stop(): void { this.left = 0; }

  attach(style: StyleRenderer, root: THREE.Group, _ctx: RenderContext): void {
    const geometry = frameGeometry(style.id);
    if (style.id === "real") { this.keep(style, root, geometry, this.bank(style)); return; }
    const { time, middle, size, up } = this, own = attribute("own", "float"), toon = style.id === "toon", pixel = style.id === "pixel";
    const material = style.objectMaterial({
      key: "settle", diffuseOnly: true, rough: 0.6, metal: toon ? 0.8 : 0, lightNode: varying(this.light),
      colorNode: toon ? rgb("#f3cf86") : mix(this.plain, this.pale, varying(own)),
      positionNode: Fn(() => {
        // Pixel moves in steps, as its whole picture does. Cubes of Voxel come down one after the other.
        const t = (pixel ? floor(time.div(0.025)).mul(0.025) : style.id === "voxel" ? max(time.sub(own.mul(0.06)), 0) : time).toVar(), u = clamp(t.div(MEET), 0, 1), out = u.mul(u).oneMinus().toVar(), after = max(t.sub(MEET), 0).toVar();
        // It meets the block with a short give: flatter and a little wider, once.
        const give = exp(after.mul(-22)).mul(sin(after.mul(38))).toVar(), spot = attribute("spot", "vec3").toVar();
        const push = spot.mul(out.mul(WIDE * 2).add(give.mul(0.06))).add(up.mul(out.mul(HIGH).sub(give.mul(0.05)))).toVar();
        if (pixel) push.assign(floor(push.mul(16).add(0.5)).div(16));
        const small = smoothstep(GONE, MEET + 0.05, time.add(pixel ? floor(own.mul(4)).mul(0.03) : own.mul(0.06)));
        return middle.add(spot.mul(size)).add(push).add(positionGeometry.mul(small.mul(toon ? 1 : 0.94).add(0.0001)));
      })(),
    });
    this.keep(style, root, geometry, material);
  }
  private keep(style: StyleRenderer, root: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "settle"; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = style.id === "real" ? 3 : 0;
    root.add(mesh); this.meshes.set(style.id, mesh);
  }
  /** Dust that is pressed out from under the block and rolls away over the ground, thick at its front and torn into lobes. */
  private bank(style: StyleRenderer): THREE.Material {
    const { time, middle, size, up } = this, spot = attribute("spot", "vec3"), a = attribute("own", "float"), age = clamp(time.div(DUST), 0, 1).toVar();
    // Two directions along the foot, square to `up`.
    const one = mix(vec3(1, 0, 0), vec3(0, 1, 0), up.x.abs().add(up.z.abs())), two = mix(vec3(0, 0, 1), vec3(1, 0, 0), up.z.abs()), flat = (x: N, z: N): N => one.mul(x).add(two.mul(z));
    const lobes = sin(a.mul(5).add(middle.x)).mul(0.5).add(sin(a.mul(9).add(middle.z.mul(3))).mul(0.3)), reach = exp(time.mul(-7)).oneMinus().mul(lobes.mul(0.14).add(0.5)).add(0.03);
    const turn = varying(a), way = varying(spot.y);
    return style.objectMaterial({
      key: "settle", diffuseOnly: true, rough: 1, opacity: 0.99, doubleSided: true, lightNode: varying(this.light),
      positionNode: Fn(() => {
        const rise = spot.y.mul(spot.y.oneMinus()).mul(4).mul(lobes.mul(0.03).add(0.1)).mul(age.mul(0.8).add(0.6));
        normalLocal.assign(up);
        return middle.sub(up.mul(dot(abs(up), size).mul(0.5).sub(0.03))).add(flat(spot.x, spot.z).mul(size.x)).add(flat(positionGeometry.x, positionGeometry.z).mul(reach.mul(spot.y))).add(up.mul(rise));
      })(),
      colorNode: Fn(() => {
        const torn = sin(turn.mul(13).add(way.mul(5)).sub(time.mul(6))).mul(0.5).add(sin(turn.mul(23).sub(way.mul(9)).add(time.mul(4))).mul(0.3)).add(sin(turn.mul(41).add(way.mul(17))).mul(0.2)).mul(0.5).add(0.5);
        const body = smoothstep(0, 0.5, way).mul(smoothstep(1, 0.62, way)).mul(torn.mul(0.75).add(0.35));
        return vec4(mix(this.plain, this.pale, 0.75).mul(0.8).add(0.06), body.mul(age.oneMinus().pow(1.4)).mul(0.62));
      })(),
    });
  }
  update(style: StyleId, _frame: FrameView): void { const m = this.meshes.get(style); if (m) m.visible = this.left > (style === "real" ? 0 : DUST - GONE); }
  detach(style: StyleId): void { this.meshes.get(style)?.geometry.dispose(); this.meshes.delete(style); }
  dispose(): void { for (const m of this.meshes.values()) m.geometry.dispose(); this.meshes.clear(); }
}

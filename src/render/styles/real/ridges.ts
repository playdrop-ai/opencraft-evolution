/** Distant terrain in Real. Trace a coarse height field into a small HDR image so
 * distant mountains leave the depth precision of a nearby tool unchanged. The loaded world and its collision grid are untouched. */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../../types";
import { farPalette } from "./far-tones";
import { LIMIT, SIDE, SAMPLES, SPACING, type Order, type Outlook, type Survey } from "./survey";
import type { Sky } from "./sky";
import type { View } from "./view";
import {
  Break, Fn, If, Loop, abs, clamp, dot, exp, float, floor, fract, int, ivec2, length, max, min, mix, normalize,
  screenCoordinate, screenUV, select, smoothstep, step, texture, textureLoad, uniform, vec2, vec3, vec4, type N,
} from "./tsl";

const STRIDE = 8 * SPACING;
// Keep a whole strip in reserve while the next one is in flight. The
// last half-strip accounts for rounding the camera to a survey centre.
const START = 168, END = LIMIT - STRIDE * 1.5;
const CROSSED = Math.ceil((END - START) / SPACING * Math.SQRT2) + 3;
/** Seconds of play until another worker is tried after one has failed. Each failure in a row doubles the wait, up to a minute. */
const RETRY = 2, LONGEST_RETRY = 60;
const snap = (x: number): number => Math.round(x / STRIDE) * STRIDE;
const range = (a: Outlook, b: Outlook): number => a.seed === b.seed ? Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z)) : Infinity;

/** Follow the one-metre steps along a ray, without storing millions of
 * blocks. Skip eight-metre patches whose highest point lies below the ray.
 * The remaining steps share a bilinear height, rounded to a whole block. */
export function traceRidges(eye: N, ray: N, origin: N, heights: THREE.DataTexture): { world: N; wall: N; hit: N } {
  const dir = ray.div(max(0.0001, length(ray.xz))).toVar();
  // A vector comparison inside select tests both axes together. Each axis must advance independently.
  const signs = step(vec2(0), dir.xz).mul(2).sub(1).toVar(), next = max(signs, vec2(0)).toVar();
  const inv = max(abs(dir.xz), vec2(0.00001)).reciprocal().toVar(), delta = inv.mul(SPACING).toVar();
  const t = float(START).toVar(), end = float(END);
  const start = eye.xz.add(dir.xz.mul(t)).sub(origin).div(SPACING).toVar(), cell = floor(start).toVar();
  const boundary = abs(next.sub(fract(start))).mul(delta).add(t).toVar();
  const hit = float(0).toVar(), wall = vec2(0).toVar(), mask = vec2(0).toVar();
  Loop({ start: int(0), end: int(CROSSED), name: "regionIndex" }, () => {
    const y = eye.y.add(dir.y.mul(t)).toVar();
    If(t.greaterThanEqual(end).or(y.greaterThan(146).and(dir.y.greaterThanEqual(0))), () => { Break(); });
    const h = textureLoad(heights, ivec2(cell)).mul(255).toVar();
    const high = max(max(h.x, h.y), max(h.z, h.w)), leave = min(boundary.x, boundary.y).toVar();
    If(min(y, eye.y.add(dir.y.mul(leave))).lessThanEqual(high), () => {
      const local = eye.xz.add(dir.xz.mul(t)).sub(origin).sub(cell.mul(SPACING)).toVar();
      const tile = clamp(floor(local.add(signs.mul(0.0002))), vec2(0), vec2(SPACING - 1)).toVar();
      const crossing = max(tile.add(next).sub(local).mul(signs), vec2(0)).mul(inv).add(t).toVar();
      Loop({ start: int(0), end: int(SPACING * 2 + 1), name: "tileIndex" }, () => {
        const uv = tile.add(0.5).div(SPACING).toVar();
        // The same choice in every view, and a constant level stays flat.
        const loc = origin.add(cell.mul(SPACING)).add(tile).toVar();
        const roll = fract(dot(loc, vec2(0.06711056, 0.00583715)).fract().mul(52.9829189));
        const rounding = roll.mul(0.90).add(0.05);
        const level = floor(mix(mix(h.x, h.y, uv.x), mix(h.z, h.w, uv.x), uv.y).add(rounding)).toVar();
        const stop = min(crossing.x, crossing.y).toVar();
        const top = eye.y.sub(level).div(max(0.00001, dir.y.negate())).toVar();
        If(eye.y.add(dir.y.mul(t)).lessThanEqual(level), () => {
          wall.assign(signs.mul(mask).negate()); hit.assign(1); Break();
        });
        If(dir.y.lessThan(0).and(top.lessThanEqual(stop)), () => { t.assign(top); hit.assign(1); Break(); });
        If(stop.greaterThanEqual(leave.sub(0.00025)), () => { Break(); });
        mask.assign(select(crossing.x.lessThan(crossing.y), vec2(1, 0), vec2(0, 1)));
        crossing.addAssign(mask.mul(inv)); tile.addAssign(mask.mul(signs)); t.assign(stop);
      });
      If(hit.greaterThan(0), () => { Break(); });
    });
    mask.assign(select(boundary.x.lessThan(boundary.y), vec2(1, 0), vec2(0, 1)));
    boundary.addAssign(mask.mul(delta)); cell.addAssign(mask.mul(signs)); t.assign(leave);
  });
  return { world: eye.add(dir.mul(t)).toVar(), wall, hit };
}

function strip(name: string, smooth = true): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(SAMPLES * 4), SIDE, SIDE);
  tex.name = "real-ridges-" + name;
  if (smooth) tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface Maps { heights: THREE.DataTexture; grade: THREE.DataTexture; color: THREE.DataTexture; arc: THREE.DataTexture }

function surface(sky: Sky, view: View, origin: N, size: N, maps: Maps): THREE.QuadMesh {
  const m = new THREE.NodeMaterial();
  m.name = "real-ridges"; m.fog = m.lights = m.toneMapped = m.depthTest = m.depthWrite = false;
  m.fragmentNode = Fn(() => {
    const result = vec4(0).toVar();
    // The picture lies in the corner of a larger one, so the size of the target says nothing here.
    const { world: positionWorld, wall, hit } = traceRidges(view.eye, view.worldRay(screenCoordinate.xy.div(size)).toVar(), origin, maps.heights);
    If(hit.greaterThan(0), () => {
      const uv = positionWorld.xz.sub(origin).div(SPACING).add(0.5).div(SIDE).toVar();
      const land = texture(maps.color, uv).level(0).toVar(), dir = positionWorld.sub(view.eye).toVar(), far = length(dir.xz).toVar();
      const look = normalize(dir).toVar(), slope = texture(maps.grade, uv).level(0).xyz.mul(2).sub(1);
      const side = dot(wall, wall).toVar(), face = vec3(wall.x, side.oneMinus(), wall.y);
      const n = normalize(mix(slope, face, side.mul(0.34).add(0.24))).toVar();
      const wood = texture(sky.noise, positionWorld.xz.mul(0.009)).level(1).toVar(), crag = texture(sky.noise, positionWorld.xz.mul(0.0017)).level(0).toVar();
      const cloud = sky.cloudShade(positionWorld);
      const terraces = side.mul(-0.42).add(0.08);
      const arc = texture(maps.arc, uv).level(0).toVar(), x = normalize(sky.lightDir.xz).x;
      const east = mix(arc.y, arc.x, smoothstep(0.48, 0.94, x)), west = mix(arc.z, arc.w, smoothstep(-0.48, -0.94, x));
      const crest = mix(west, east, smoothstep(-0.48, 0.48, x)).toVar();
      const direct = smoothstep(-0.045, 0.065, sky.lightDir.y.sub(crest).add(wood.b.sub(0.5).mul(0.064)));
      const sun = max(dot(sky.lightDir, n), 0).mul(cloud).mul(direct).toVar();
      const light = sky.up.mul(n.y.mul(0.33).add(0.67)).add(sky.lightColor.mul(sun));
      const ground = land.rgb.mul(light).mul(wood.b.mul(0.83).add(crag.g.mul(0.23)).add(terraces.mul(0.34)).add(0.5)).div(Math.PI).toVar();
      const mist = sky.haze(look, float(0.025)).toVar();
      const shine = max(dot(normalize(sky.lightDir.sub(look)), vec3(0, 1, 0)), 0).pow(220);
      const water = mist.mul(0.56).add(sky.lightColor.mul(shine).mul(0.2)).add(ground.mul(0.25));
      const fog = exp(far.mul(-1 / 885).mul(clamp(float(83).sub(positionWorld.y).mul(0.012).add(0.56), 0.45, 1.45))).toVar();
      const shown = mix(mist, mix(ground, water, smoothstep(0.37, 0.63, land.w)), fog);
      const cover = smoothstep(END, END - 2 * STRIDE, far);
      result.assign(vec4(shown.mul(cover), cover));
    });
    return result;
  })();
  const quad = new THREE.QuadMesh(m); quad.name = m.name; return quad;
}

export class Ridges {
  private readonly origin = uniform(new THREE.Vector2());
  private readonly maps: Maps = { heights: strip("height", false), grade: strip("grade"), color: strip("color"), arc: strip("arc") };
  /** `post.ts` lends the space for the picture, right before it reads it. This much of it is used. */
  readonly size = uniform(new THREE.Vector2(1, 1));
  readonly quad: THREE.QuadMesh;
  private readonly strength = uniform(0);
  private readonly palette = farPalette();
  private current?: Outlook;
  private worker?: Worker;
  private pending = false;
  private ready?: Survey;
  private fade = 0;
  private on = true;
  private woken = false;
  private failures = 0;
  private wait = 0;

  constructor(private readonly ctx: RenderContext, sky: Sky, view: View) {
    this.quad = surface(sky, view, this.origin, this.size, this.maps);
  }

  /** The normal sky stays in place on a failed or late survey. */
  private request(where: Outlook): void {
    if (this.pending || this.wait > 0) return;
    try {
      if (!this.worker) {
        const w = this.worker = new Worker(new URL("./survey-worker.ts", import.meta.url), { type: "module", name: "OpenCraft mountains" });
        w.onmessage = ({ data }: MessageEvent<Survey>) => {
          if (w !== this.worker) return;
          this.ready = data; this.pending = false; this.failures = 0;
        };
        w.onmessageerror = w.onerror = () => { if (w === this.worker) this.stumble(); };
      }
      this.pending = true; this.worker.postMessage({ ...where, palette: this.palette } satisfies Order);
    } catch { this.stumble(); }
  }

  /** What is on show is still right and stays until one has walked away from it. A new worker gets its turn later. */
  private stumble(): void {
    this.dismiss();
    this.wait = Math.min(LONGEST_RETRY, RETRY * 2 ** this.failures++);
  }
  private dismiss(): void { this.worker?.terminate(); this.worker = undefined; this.pending = false; }

  /** A lower setting lets the mountains fade, then draws and surveys nothing more. The last survey is kept for the way back. */
  set enabled(on: boolean) { this.on = on; if (!on) this.dismiss(); }

  private show(data: Survey): void {
    const { x, z, seed } = data;
    this.origin.value.set(x - LIMIT, z - LIMIT);
    const set = (tex: THREE.DataTexture, buf: Uint8Array): void => {
      tex.image.data = buf; tex.needsUpdate = true;
    };
    set(this.maps.heights, data.heights); set(this.maps.grade, data.normals);
    set(this.maps.color, data.colors); set(this.maps.arc, data.shade);
    this.current = { x, z, seed };
  }

  /** Settles what this frame shows of the mountains. The picture itself is drawn later, and only if `shown`. */
  update(cam: THREE.PerspectiveCamera, width: number, height: number, open: number, dt: number): void {
    const { world } = this.ctx, step = Math.max(dt, 1 / 120), woken = this.woken;
    this.strength.value = 0; this.woken = false; this.wait = Math.max(0, this.wait - step);
    // Flat test rooms and preview worlds supply no generated landscape.
    if (!world || !("generator" in world) || open <= 0.001) { if (!this.on) this.fade = 0; return; }
    const where = { seed: world.seed, x: snap(cam.position.x), z: snap(cam.position.z) };
    if (this.ready) {
      if (range(this.ready, where) <= STRIDE) this.show(this.ready);
      this.ready = undefined;
    }
    const gap = this.current ? range(this.current, where) : Infinity;
    if (gap && this.on) this.request(where);
    if (gap > STRIDE) { this.fade = 0; return; }
    // Back from another style the whole picture is new, so mountains that still fit it need no fade.
    this.fade = this.on && woken ? 1 : Math.min(1, Math.max(0, this.fade + (this.on ? step : -step) * 3));
    this.strength.value = this.fade;
    const scale = Math.min(0.68, 768 / height);
    this.size.value.set(Math.ceil(width * scale), Math.ceil(height * scale));
  }
  /** Whether this frame needs the picture. Without it `blend` reads nothing, for something else lies in its place. */
  get shown(): boolean { return (this.strength.value as number) > 0; }

  /** How much of what lies behind a place the mountains hide, 0 to 1, before anything is laid over it (`Air.see`). Reads nothing where `share` is 0. */
  cover(share: N, picture: (at: N) => N): N {
    const k = share.mul(this.strength).toVar(), hid = float(0).toVar();
    If(k.greaterThan(0.001), () => { hid.assign(clamp(picture(screenUV).w.mul(k), 0, 1)); });
    return hid;
  }

  /** The coverage also fades out at the far edge of the coarse mesh. `picture`: reads what `quad` has drawn. */
  blend(color: N, share: N, picture: (at: N) => N): void {
    const k = share.mul(this.strength).toVar();
    If(k.greaterThan(0.001), () => {
      const ridge = picture(screenUV).toVar();
      color.assign(color.mul(ridge.w.mul(k).oneMinus()).add(ridge.rgb.mul(k)));
    });
  }

  get bytes(): number { return SAMPLES * 16; }
  /** The survey on show stays as well. It fits again if one comes back to the same place. */
  sleep(): void { this.dismiss(); this.fade = 0; this.strength.value = 0; this.woken = true; }
  dispose(): void {
    this.sleep(); for (const map of Object.values(this.maps)) map.dispose(); (this.quad.material as THREE.Material).dispose();
  }
}

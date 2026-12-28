/**
 * Clouds as bodies of mist that light walks through. They are too much work for every pixel of every picture, and they
 * change slowly, so they are painted in rest: a round map of the whole sky (zenith in the middle, horizon at its rim), a
 * tile per frame. We paint only the hidden map and finish fading between maps before reusing the old one. A map
 * holds how much sunlight and how much light of the sky each place sends to the eye, not colours: the hour paints those.
 *
 * Small heaps drift in a layer over the land, thickest where the shadows of clouds fall on the ground. The great banks
 * stand where the rule of all styles puts them (core/sky-rule.ts), as towers a dozen layer heights away.
 */
import * as THREE from "three/webgpu";
import { BILL_BYTES, EDGE, cloudData } from "./billows";
import { largeMaps } from "../../core/quality";
import type { RenderContext } from "../../types";
import { bankHeight, bankPlace, cloudCover, cloudDrift, skyWindow } from "../../core/sky-rule";
import {
  Break, Fn, If, Loop, abs, clamp, cos, dot, exp, float, fract, int, length, max, min, mix, normalize, pixelNoise, pow, screenCoordinate, select, smoothstep, sqrt, step, texture, texture3D, uniform, vec2, vec3, vec4, type N,
} from "./tsl";

export interface CloudLight { lightDir: N; lightColor: N; up: N; ground: N; night: N; haze: (dir: N) => N }

/** Heights are measured in heights of the layer's floor over the eye. TALL is where the largest small heap ends. */
export const TALL = 1.5;
/** Blocks from the ground to the floor of the layer, as the shadows on the ground tell, and how often the field of heaps repeats in it. */
export const LAYER_BLOCKS = 110, FIELD = 0.3;
/** Small picture of the field from which the outline of a heap is read. */
const HEAP_LEVEL = 2.4;
/** How much the land's curve sinks the layer near the horizon. */
const SINK = 0.05;
/** Light lost on one layer height of thick cloud. */
const THICK = 60;
/** Sunlight is stored as a share of this, so that eight bits reach far enough. */
const MOST = 0.7;
/** Tiles along one side of a map: one is painted per frame. */
const TILES = 14;
// One update takes about 172 visible tiles. Half as many frames for each fade keeps
// the oldest visible sample within two full updates, including time spent drawing it.
const FADE_FRAMES = 86;

/** How dense the field of heaps has to be for a cloud, by the share of sky that clouds may take. The same for the sky and for the shadows on the ground. */
export const CUT = { most: 0.63, from: 0.3, slope: 0.42 } as const;
export const cutFor = (cover: N): N => float(CUT.most).sub(cover.sub(CUT.from).mul(CUT.slope));
/** The field of heaps over the land, 0 to 1. `at` in layer heights, with the drift. */
export const heapField = (noise: N, at: N, level: N = float(0)): N => { const n: N = texture(noise, at.mul(FIELD)).level(level); return n.r.mul(0.66).add(n.g.mul(0.34)); };

let cached: Uint8Array | undefined;

/** Keep one immutable volume across texture swaps and graphics recovery. */
async function volume(): Promise<Uint8Array> {
  if (cached) return cached;
  if (typeof Worker !== "undefined") {
    try {
      const data = await new Promise<Uint8Array | null>((resolve) => {
        const worker = new Worker(new URL("./billows-worker.ts", import.meta.url), { type: "module", name: "billows" });
        const done = (bytes: Uint8Array | null) => { clearTimeout(timer); worker.terminate(); resolve(bytes); };
        const timer = setTimeout(() => done(null), 5000);
        worker.onmessage = ({ data }) => done(data instanceof Uint8Array && data.length === BILL_BYTES ? data : null);
        worker.onerror = (e) => { e.preventDefault(); done(null); };
        worker.onmessageerror = () => done(null);
      });
      if (data) return cached = data;
    } catch { /* A restricted page may refuse the worker at construction. */ }
  }
  return cached = cloudData();
}

export function billows(data: Uint8Array = cached ??= cloudData()): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, EDGE, EDGE, EDGE);
  t.name = "real-billows"; t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 2; t.needsUpdate = true;
  return t;
}

/** Bodies of cloud at a point, over 0 inside, in layer heights of depth. `p.y` is the height. `fine`: with the small billows, for looking; without, for light. */
interface Field { small: (p: N, fine: boolean) => N; bank: (p: N, fine: boolean) => N }
/** How the steps of a walk are dealt out: at most so many, the first stride toward the sun and how many of those, and how wide a stride is against the best one. */
export interface CloudSteps { most: number; sun: number; stride: number }
export const CLOUD_STEPS: Record<"strong" | "weak", CloudSteps> = { strong: { most: 96, sun: 8, stride: 1 }, weak: { most: 44, sun: 4, stride: 2.1 } };
/** How far under zero the coarse body may lie where the small billows still reach out of it. */
const REACHES = 0.13;

/** What a ray meets: vec4(sunlight / MOST, light of the sky, how far away, share hidden). */
export function cloudWalk(noise: N, puffs: N, lightDir: N, steps: CloudSteps): N {
  const billow = (p: N): N => texture3D(puffs, p).level(0);
  return Fn(([ray, dice]: [N, N]) => {
    const drift = cloudDrift, cut = cutFor(cloudCover).toVar(), out = vec4(0, 0, 0, 0).toVar();
    const dir = normalize(vec3(ray.x, ray.y.max(0).add(SINK), ray.z)).toVar(), flat = normalize(dir.xz.add(vec2(1e-5, 0))).toVar(), low = length(dir.xz).toVar();
    const L = normalize(vec3(lightDir.x, lightDir.y.max(0.02), lightDir.z)).toVar(), cosine = dot(ray, lightDir).toVar();
    // The bank this ray can meet: compass place, half width, form, and its floor and crown as heights at its distance.
    const place = vec4(0, 1, 0.3, 0).toVar(), tall = vec2(1, 2).toVar(), any = float(0).toVar();
    for (let i = 0; i < bankPlace.length; i++) {
      const p = bankPlace[i], h = bankHeight[i], u = flat.x.mul(p.y).sub(flat.y.mul(p.x)).div(p.z.sin());
      If(dot(flat, p.xy).greaterThan(0).and(abs(u).lessThan(1.35)), () => { place.assign(p); tall.assign(h); any.assign(1); });
    }
    const away = float(1.02).div(tall.x.add(SINK)).toVar(), half = away.mul(place.z.sin()).toVar(), rise = tall.y.sub(tall.x).mul(away).toVar();
    // How deep a point lies in the folds between two billows, for light of the sky: 0 in a fold, 1 on a brow.
    const brow = float(1).toVar();

    const field: Field = {
      small: (p, fine) => {
        const q = p.xz.add(drift), up = p.y.sub(1).toVar();
        // Nothing stands over the landmark of the first view.
        const window = smoothstep(0.86, 0.97, dot(normalize(p.xz.add(1e-4)), skyWindow)).mul(smoothstep(7.5, 5, length(p.xz)));
        // From above a heap has a smooth outline; the torn one comes from its billows. Read any finer, the rule would scatter crumbs and drops around it.
        const body = heapField(noise, q, float(HEAP_LEVEL)).sub(cut).mul(3.1).sub(window).toVar(), whole = clamp(body.div(1.05), 0, 1).toVar();
        // A small heap stays a flat scrap; a wide one swells up steeply, never higher than half its width.
        const top = whole.oneMinus().mul(whole.oneMinus()).oneMinus().mul(TALL - 1).toVar(), small = smoothstep(11, 3, length(p)).mul(smoothstep(-0.05, 0.25, body).mul(0.6).add(0.4)).toVar();
        const at = vec3(q.x, p.y.mul(1.15), q.y), b = billow(at.mul(0.83)).toVar();
        const d = min(top.sub(up).mul(0.8), body.mul(0.5).sub(up.max(0).mul(0.3)).sub(0.01)).add(b.r.sub(0.5).mul(smoothstep(0, 0.45, body).mul(0.42).add(0.08))).toVar();
        if (fine) {
          const s = billow(at.mul(2.7).add(b.r.mul(0.09))).toVar(), t = billow(at.mul(7.3).add(s.g.mul(0.05))).toVar();
          d.addAssign(s.g.sub(0.5).mul(0.19).mul(small.mul(0.7).add(0.3)).add(t.g.sub(0.5).mul(0.08).mul(small))); brow.assign(clamp(b.r.mul(0.5).add(s.g.mul(0.8)).add(t.g.mul(0.4)).sub(0.38), 0, 1));
          // All floors lie at one height, where rising air begins to rain out: nearly level, and frayed a little.
          d.assign(min(d, up.add(s.g.sub(0.5).mul(0.03)).add(t.g.sub(0.5).mul(0.012)).mul(5)));
        } else d.assign(min(d, up.mul(5)));
        return d;
      },
      bank: (p, fine) => {
        const form = place.w, side = p.x.mul(place.y).sub(p.z.mul(place.x)).div(half).toVar(), deep = p.x.mul(place.x).add(p.z.mul(place.y)).sub(away).div(half.mul(0.62)).toVar(), up = p.y.sub(1).toVar();
        const crown = sqrt(clamp(side.mul(side).oneMinus(), 0, 1)).mul(abs(cos(side.mul(3.4).add(form))).mul(0.27).add(abs(cos(side.mul(8.3).add(form.mul(2.3)))).mul(0.13)).add(0.6)).mul(sqrt(clamp(deep.mul(deep).oneMinus(), 0, 1)).mul(0.75).add(0.25)).toVar();
        const at = vec3(p.x.add(form), p.y, p.z), b = billow(at.mul(0.17)).toVar();
        const rim = max(abs(side), abs(deep)).oneMinus().mul(half).mul(0.55), swell = smoothstep(0, 0.5, up.div(rise)).mul(0.6).add(0.4);
        const d = min(min(crown.mul(rise).sub(up).mul(0.55), rim), 0.75).add(b.r.sub(0.54).mul(0.95).mul(swell)).toVar();
        if (fine) {
          const m = billow(at.mul(0.5).add(b.r.mul(0.05))).toVar(), s = billow(at.mul(1.45).add(m.r.mul(0.06))).toVar(), t = billow(at.mul(4.3).add(s.g.mul(0.05))).toVar();
          d.addAssign(m.r.sub(0.5).mul(0.42).mul(swell).add(s.g.sub(0.5).mul(0.17)).add(t.g.sub(0.5).mul(0.07))); brow.assign(clamp(m.r.mul(0.7).add(s.g.mul(0.7)).add(t.g.mul(0.35)).sub(0.42), 0, 1));
          d.assign(min(d, up.add(m.r.sub(0.5).mul(0.16)).add(s.g.sub(0.5).mul(0.06)).mul(2.4)));
        } else d.assign(min(d, up.mul(2.4)));
        return d;
      },
    };

    const light = vec2(0).toVar(), keep = float(1).toVar(), far = float(0).toVar(), seen = float(1e-4).toVar();
    // Drops throw light on nearly straight, and a little back: a thin rim before the sun burns, and a cloud opposite it shines whole.
    const lobe = (g: number, c: N): N => float((1 - g * g) / (4 * Math.PI)).div(pow(c.mul(-2 * g).add(1 + g * g), 1.5));
    const phases = [1, 0.5, 0.25].map((k) => lobe(0.8 * k, cosine).mul(0.62).add(lobe(-0.32 * k, cosine).mul(0.38)).toVar());
    // Long strides through clear air, short ones as soon as a body is near. `grain`: the short one at the distance of one layer height.
    const walk = (from: N, to: N, body: (p: N, fine: boolean) => N, sharp: number, thick1: number, grain: number, first: number, reaches: number, floor: (p: N) => N): void => {
      const near = float(0).toVar(), t = from.add(from.mul(grain * steps.stride * 5).mul(dice)).toVar();
      Loop({ start: int(0), end: int(steps.most), name: "c" }, () => {
        If(t.greaterThan(to).or(keep.lessThan(0.015)), () => { Break(); });
        const p = dir.mul(t).toVar(), short = t.mul(grain * steps.stride).toVar(), rough = body(p, false).toVar();
        If(rough.lessThan(-reaches), () => { near.assign(0); t.addAssign(short.mul(5)); })
          // Back to where the long stride began, and on from there with care.
          .ElseIf(near.lessThan(0.5), () => { near.assign(1); t.subAssign(short.mul(4.2)); })
          .Else(() => {
            const d = body(p, true).toVar();
            If(d.greaterThan(0), () => {
              const thick = clamp(d.mul(sharp), 0, 1).mul(thick1).toVar(), lost = float(0).toVar();
              // Toward the sun in growing strides, the first of them shorter than the smallest billow.
              let s = 0; for (let i = 0; i < steps.sun; i++) { const w = first * (steps.sun > 4 ? 1.66 : 2.9) ** i; lost.addAssign(clamp(body(p.add(L.mul(fract(dice.add(i * 0.618)).mul(0.6).add(0.2).mul(w).add(s))), false).add(i < 2 ? brow.sub(0.5).mul(0.1) : 0).mul(sharp), 0, 1).mul(thick1 * w)); s += w; }
              // Light that has met many drops goes further than light that went straight, and forgets where it came from.
              const sun = exp(lost.negate()).mul(phases[0]).add(exp(lost.mul(-0.3)).mul(phases[1]).mul(0.7)).add(exp(lost.mul(-0.075)).mul(phases[2]).mul(0.75)).add(exp(lost.mul(-0.016)).mul(0.036));
              const gone = exp(thick.mul(short).negate()).toVar(), part = keep.mul(gone.oneMinus()).toVar(), high = floor(p).toVar();
              light.addAssign(vec2(sun.mul(high.mul(0.55).add(0.45)).mul(brow.mul(0.3).add(0.8)), high.mul(0.7).add(0.3).mul(brow.mul(0.6).add(0.55)).clamp(0, 1)).mul(part)); far.addAssign(t.mul(part)); seen.addAssign(part); keep.mulAssign(gone);
            });
            t.addAssign(short);
          });
      });
    };
    If(ray.y.greaterThan(0.004), () => {
      const near = float(1).div(dir.y).toVar();
      walk(near, min(near.mul(TALL), near.add(5)), field.small, 9, THICK, 0.0085, 0.016, REACHES, (p) => clamp(p.y.sub(1).div(0.3), 0, 1));
      If(any.greaterThan(0.5).and(keep.greaterThan(0.015)).and(dir.y.div(low).mul(away.add(half)).greaterThan(0.9)).and(dir.y.div(low).mul(away.sub(half.mul(0.7))).lessThan(rise.mul(1.25).add(1.2))), () => {
        walk(away.sub(half.mul(0.72)).div(low), away.add(half.mul(0.72)).div(low), field.bank, 4.5, THICK * 0.6, 0.0052, 0.045, 0.34, (p) => clamp(p.y.sub(1).div(rise.mul(0.6)), 0, 1));
      });
    });
    const cover = keep.oneMinus().toVar();
    out.assign(vec4(light.x.div(seen).div(MOST).clamp(0, 1).sqrt(), light.y.div(seen).clamp(0, 1), far.div(seen).div(40).clamp(0, 1), cover));
    return out;
  });
}

/** Round map of the sky: the zenith in the middle, the horizon at the rim, the same number of points to a degree in every direction. */
const RIM = 0.985;
export const onMap = (dir: N): N => dir.xz.div(dir.y.max(0).add(1)).mul(0.5 * RIM).add(0.5);
/** The way back. Outside of the rim it gives points under the horizon. */
const offMap = (at: N): N => { const p = at.sub(0.5).mul(2 / RIM).toVar(), r = dot(p, p); return vec3(p.x.mul(2), r.oneMinus(), p.y.mul(2)).div(r.add(1)); };

export class CloudMaps {
  readonly size: number;
  private readonly maps: THREE.RenderTarget[];
  private readonly quad: THREE.QuadMesh;
  private readonly puffs = billows(cached ?? new Uint8Array(BILL_BYTES));
  private readonly seen: [N, N];
  /** Drift of the wind when each shown map was painted, against now. */
  private readonly moved: [N, N] = [uniform(new THREE.Vector2()), uniform(new THREE.Vector2())];
  private readonly melt = uniform(1);
  private readonly drifts = [new THREE.Vector2(), new THREE.Vector2()];
  private readonly lightDir = uniform(new THREE.Vector3(0, 1, 0)); private readonly turn = uniform(0);
  private readonly suns = [new THREE.Vector3(), new THREE.Vector3()];
  private tile = 0; private fade = 0; private painting = 0; private shown = 0; private before = 0; private ready = false;

  constructor(private readonly ctx: RenderContext, noise: THREE.Texture, private readonly light: THREE.Vector3, private readonly now: () => CloudLight) {
    const q = ctx.quality, strong = ctx.caps.backend === "webgpu" && !q.mobile;
    const large = strong && largeMaps(q, ctx.renderer.domElement);
    this.size = q.mobile || q.tier === "low" ? 704 : large ? 1536 : 1024;
    this.maps = [0, 1].map((i) => { const t = new THREE.RenderTarget(this.size, this.size, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false }); t.texture.name = `real-clouds-${i}`; t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter; return t; });
    this.seen = [texture(this.maps[0].texture), texture(this.maps[1].texture)];
    const m = new THREE.NodeMaterial(); m.name = "real-clouds"; m.depthTest = m.depthWrite = false; m.fog = m.lights = false; m.toneMapped = false;
    const walk = cloudWalk(noise as unknown as N, this.puffs as unknown as N, this.lightDir, CLOUD_STEPS[strong ? "strong" : "weak"]);
    m.fragmentNode = Fn(() => {
      const dir = offMap(screenCoordinate.xy.div(this.size)).toVar(), dice = pixelNoise(screenCoordinate.xy, this.turn);
      return select(dir.y.lessThan(-0.05), vec4(0), walk(dir, dice));
    })();
    this.quad = new THREE.QuadMesh(m); this.quad.name = m.name;
  }
  get material(): THREE.Material { return this.quad.material as THREE.Material; }

  /** The sky's clouds along a ray: vec4(light, share of the sky hidden). */
  readonly along: N = Fn(([dir]: [N]) => {
    const s = this.now(), up = dir.y.max(0.03);
    // The walk casts a die in every point of a map. Four looks between the points weigh three by three of them, over which the dice are dealt out
    // evenly: the light comes to rest, by the cloud that each of them holds, and the border stays as sharp as the map has it.
    const rested = (i: 0 | 1, at: N): N => {
      const look = (x: number, y: number): N => this.seen[i].sample(at.add(vec2(x, y).div(this.size))).level(0).toVar(), own = look(0, 0), [a, b, c, d] = [look(-0.75, -0.75), look(0.75, -0.75), look(-0.75, 0.75), look(0.75, 0.75)], held = a.w.add(b.w).add(c.w).add(d.w).toVar();
      return vec4(select(held.greaterThan(1e-3), a.xyz.mul(a.w).add(b.xyz.mul(b.w)).add(c.xyz.mul(c.w)).add(d.xyz.mul(d.w)).div(held.max(1e-3)), own.xyz), own.w.add(held.mul(0.25)).mul(0.5));
    };
    // The small heaps have drifted since a map was painted. The higher one looks, the more that shows; the banks stay.
    const one = (i: 0 | 1): N => { const free = smoothstep(0.32, 0.6, dir.y), back = normalize(vec3(dir.x.add(this.moved[i].x.mul(up).mul(free)), up, dir.z.add(this.moved[i].y.mul(up).mul(free)))); return rested(i, onMap(back)); };
    const m = mix(one(0), one(1), this.melt).toVar(), horizon = s.haze(dir).toVar();
    const color = s.lightColor.mul(m.x.mul(m.x).mul(MOST * 1.12)).add(s.up.mul(m.y.mul(0.31))).add(s.ground.mul(m.y.oneMinus().mul(0.034))).mul(s.night.mul(-0.62).add(1)); // By night they are dark shapes with a pale rim, not lamps.
    // Far down the clouds stand in the haze of a day's ride.
    return vec4(mix(horizon, color, exp(m.z.mul(-3.4)).mul(0.9).add(0.1)), m.w.mul(smoothstep(0.015, 0.075, dir.y)));
  });

  private paint(map: number, from: number, count: number): void {
    const r = this.ctx.renderer, t = this.maps[map], side = Math.ceil(this.size / TILES), before = { target: r.getRenderTarget(), auto: r.autoClear };
    if (t.width !== this.size) t.setSize(this.size, this.size);
    r.autoClear = false;
    // A viewport, not a scissor: three asks only the canvas whether it is to cut.
    if (count >= TILES * TILES) { t.viewport.set(0, 0, this.size, this.size); r.setRenderTarget(t); this.quad.render(r); }
    else for (let i = from; i < from + count; i++) {
      const x = (i % TILES) * side, y = Math.floor(i / TILES) * side;
      t.viewport.set(x, y, Math.min(side, this.size - x), Math.min(side, this.size - y)); r.setRenderTarget(t); this.quad.render(r);
    }
    r.autoClear = before.auto; r.setRenderTarget(before.target);
  }
  private begin(map: number): void { this.suns[map].copy(this.light); this.lightDir.value.copy(this.light); this.drifts[map].copy(cloudDrift.value as THREE.Vector2); this.turn.value = ((this.turn.value as number) + 1) % 64; }

  /** Once a frame. `jump`: the light or the hour has changed at once, so the whole sky is painted at once. */
  update(jump: boolean): void {
    if (!this.ready || jump || this.suns[this.shown].dot(this.light) < 0.985) {
      this.shown = this.before = 0; this.begin(0); this.paint(0, 0, TILES * TILES);
      this.ready = true;
      this.nextMap();
    } else if (this.before !== this.shown) {
      this.melt.value = ++this.fade / FADE_FRAMES;
      if (this.fade >= FADE_FRAMES) this.nextMap();
    } else {
      if (this.tile === 0) this.begin(this.painting);
      // Tiles outside the circle hold nothing.
      while (!this.inside(this.tile)) this.tile++;
      this.paint(this.painting, this.tile++, 1);
      while (this.tile < TILES * TILES && !this.inside(this.tile)) this.tile++;
      if (this.tile === TILES * TILES) {
        this.before = this.shown; this.shown = this.painting;
        this.fade = 0; this.melt.value = 0;
      }
    }
    this.seen[0].value = this.maps[this.before].texture; this.seen[1].value = this.maps[this.shown].texture;
    const drift = cloudDrift.value as THREE.Vector2; [this.before, this.shown].forEach((k, i) => this.moved[i].value.subVectors(drift, this.drifts[k]));
  }
  private nextMap(): void {
    this.before = this.shown; this.melt.value = 1;
    this.painting = 1 - this.shown; this.tile = 0;
  }
  private inside(i: number): boolean {
    const x = i % TILES, y = Math.floor(i / TILES), near = (k: number): number => Math.max(0, Math.abs(k + 0.5 - TILES / 2) - 0.5);
    return Math.hypot(near(x), near(y)) < TILES / 2;
  }
  async warm(): Promise<void> {
    // Compiling needs only the format. Supply the volume before the first draw.
    const [data] = await Promise.all([volume(), this.ctx.compile([this.quad], null, this.maps[0], this.quad.camera)]);
    if (this.puffs.image.data !== data) {
      this.puffs.image.data = data;
      this.puffs.needsUpdate = true;
    }
  }
  /** Keep a complete sky. The hidden map is painted again after the player returns. */
  trim(): void {
    if (!this.ready) return;
    this.nextMap();
    this.maps[this.painting].setSize(1, 1);
  }
  get bytes(): number { return this.maps.reduce((n, t) => n + t.width * t.height * 4, BILL_BYTES); }
  dispose(): void { for (const t of this.maps) t.dispose(); this.puffs.dispose(); this.material.dispose(); }
}

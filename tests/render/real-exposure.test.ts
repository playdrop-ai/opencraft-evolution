/** The exposure of Real while frames are busy: a playing picture never steps, a new place still settles quickly. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { createRealStyle, windowLight } from "../../src/render/styles/real";
import { Air } from "../../src/render/styles/real/air";
import { Post, haste, stepExposure } from "../../src/render/styles/real/post";
import { float, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { ask, cameraFor } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

it("only recovers bright daylight indoors with an opening to the sky", () => {
  for (const sky of [0, 0.002, 0.01, 0.06, 0.12, 0.5, 1]) {
    expect(windowLight(sky, 1, false)).toBe(0);
    expect(windowLight(sky, 0, true)).toBe(0);
    const day = windowLight(sky, 0, false);
    expect(day).toBeGreaterThanOrEqual(0);
    expect(day).toBeLessThanOrEqual(1);
    if (!sky || sky >= 0.12) expect(day).toBe(0);
    expect(windowLight(sky, 0.5, false)).toBeCloseTo(day / 2);
  }
  expect(windowLight(0.01, 0, false)).toBeGreaterThan(0.95);
  expect(windowLight(0.002, 0, false)).toBeCloseTo(0.5, 2);
});

// Same smooth curve in stops as the meter pass.
function rate(wish: number, current: number): number {
  const closing = wish < current, gap = Math.abs(Math.log2(wish / current));
  const t = Math.max(0, Math.min(1, closing ? (gap - 1) / 2 : (gap - 0.3) / 2.1));
  return (closing ? 2.6 : 1.4) + (closing ? 6.4 : 3.6) * t * t * (3 - 2 * t);
}

function advance(current: number, wish: number, dt: number): number {
  const lag = Math.abs(Math.log2(current / wish)) * Math.max(0, 1 - dt * rate(wish, current));
  const excess = Math.max(0, lag - 1);
  const left = lag - excess ** 2 / (excess + (current > wish ? 0.15 : 0.65));
  return wish * 2 ** (current > wish ? left : -left);
}

/** Plays `finish` on a post chain without a graphics device, with the meter's own arithmetic behind it. */
function play(frames: readonly { dt: number; wish: number }[], seen: number): number[] {
  let exposure = seen, wish = seen, downs = 0; const out: number[] = [], quad = (name: string) => name, target = { width: 1, height: 1, texture: null };
  const post = Object.assign(Object.create(Post.prototype), {
    ctx: { renderer: null, caps: { hdr: false } }, view: { cut: false }, steady: true, fresh: { value: 0 }, dt: { value: 0 }, age: 60, flip: 0, meterFlip: 0,
    glowSize: { value: { set: () => {} } }, oldSize: { value: { set: () => {} } }, history: [target, target], meter: [target, target], glow: Array(9).fill(target), rise: Array(9).fill(target), scene: target,
    tex: new Proxy({}, { get: () => ({ value: null }) }), q: new Proxy({}, { get: (_, k) => quad(String(k)) }),
    run(q: string) {
      if (q === "down") downs++;
      if (q === "meter") {
        if (downs !== 3) throw Error("The meter did not see the current frame");
        downs = 0;
        exposure = advance(exposure, wish, this.dt.value);
      }
    },
  }) as unknown as Post;
  for (const f of frames) { wish = f.wish; post.finish({ target: {}, clip: null } as never, f.dt); out.push(exposure); }
  return out;
}
const steps = (list: number[]): number => Math.max(...list.slice(1).map((v, i) => Math.abs(v / list[i] - 1)));

describe("exposure", () => {
  it("keeps each frame current and eases a one-stop shift without a jump", () => {
    const list = Array.from({ length: 300 }, (_, i) => ({ dt: 1 / 60, wish: i < 20 ? 1 : 0.5 }));
    expect(steps(play(list, 1))).toBeLessThan(0.035);
  });
  it("limits glare and blackouts on the actual meter curve", () => {
    const cases = [30, 60, 90, 144, 240].flatMap((hz) =>
      [[6, 0.3], [0.3, 6], [6, 0.05], [0.05, 6], [0.3, 0.3], [1, 0.5]].map(([old, wish]) => [old, wish, 1 / hz, 0]));
    const results = ask(cases.length, [Float32Array.from(cases.flat())], (v) => vec4(stepExposure(v.x, v.y, v.z), 0, 0, 0));
    for (const [i, [old, wish, dt]] of cases.entries()) {
      const next = results[i * 4];
      expect(next).toBeCloseTo(advance(old, wish, dt), 5);
      expect(Math.log2(next / wish)).toBeLessThan(1.15);
      expect(Math.log2(next / wish)).toBeGreaterThan(-1.65);
    }
  });
  it("does not step after a stutter either, however long one frame took", () => {
    const list = Array.from({ length: 200 }, (_, i) => ({ dt: i % 40 === 21 ? 0.1 : 1 / 60, wish: i < 20 ? 1 : 0.5 }));
    expect(steps(play(list, 1))).toBeLessThan(0.065);
  });
  it("adapts to a large change in light at the same speed on high refresh screens", () => {
    const at = (hz: number, from: number, to: number) =>
      play(Array.from({ length: hz }, () => ({ dt: 1 / hz, wish: to })), from).at(-1)!;
    // Compare one second with the last torch gone, then the first torch lit.
    const dark = at(60, 0.4, 6), bright = at(60, 6, 0.4);
    expect(dark).toBeGreaterThan(4); expect(bright).toBeLessThan(.5);
    for (const hz of [90, 120, 144, 240]) {
      expect(Math.abs(at(hz, .4, 6) / dark - 1)).toBeLessThan(.025);
      expect(Math.abs(at(hz, 6, .4) / bright - 1)).toBeLessThan(.025);
    }
  });
  it("hurries in a new place and slows down smoothly", () => {
    expect(haste(0)).toBe(9); expect(haste(2.5)).toBe(1); expect(haste(60)).toBe(1);
    for (let t = 0; t < 3; t += 1 / 60) expect(haste(t) - haste(t + 1 / 60)).toBeLessThan(0.12);
  });
});

describe("a change of resolution", () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const nodes = new FrameUniforms().nodes, sky = skyOn(new THREE.DataTexture(new Uint8Array(4).fill(128), 1, 1));
  /** The real chain of passes on a card that only takes notes. */
  function chain(steady = true, ridges?: object) {
    const drawn: { pass: string; to: number[]; fresh: number; old: number[]; read: number[]; lent: THREE.Texture }[] = [], view = { cut: false }; let target: THREE.RenderTarget | null = null;
    const size = (t: { width: number; height: number }): number[] => [t.width, t.height], renderer = {
      autoClear: true, hasFeature: () => true, getRenderTarget: () => target, setRenderTarget: (t: THREE.RenderTarget) => { target = t; }, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, setClearColor: () => undefined, clear: () => undefined,
      render: (o: THREE.Object3D) => { drawn.push({ pass: o.name, to: size(target!), fresh: post.fresh.value, old: post.oldSize.value.toArray(), read: steady ? size(post.tex.old.value.image) : [], lent: post.tex.lent.value }); },
    };
    const post: any = new Post({ quality: { ...profileFor("high", false), post: steady }, caps: { backend: "webgpu", hdr: false }, nodes, renderer } as never, Object.assign(new View(), view), sky, new Air(sky, nodes), {} as never, null, ridges as never), out = { target: new THREE.RenderTarget(8, 8), clip: null };
    const frame = () => { drawn.length = 0; post.beforeFluids(true); post.finish(out, 1 / 60); return { still: drawn.find((d) => d.pass === "real-still")!, copy: drawn.find((d) => d.pass === "real-copy")!, lit: drawn.find((d) => d.pass === "real-lit")!, meters: drawn.filter((d) => d.pass === "real-meter").length }; };
    return { post, frame };
  }
  const STEPS = [[1728, 972], [1536, 864], [1344, 756], [1536, 864], [1728, 972], [1920, 1080]] as const;

  it("goes on from the last picture and the exposure it has, takes no more memory than either size, and forgets both only at a cut", () => {
    const { post, frame } = chain(); post.resize(1920, 1080); expect(frame()).toMatchObject({ meters: 6, still: { fresh: 1 } }); expect(frame()).toMatchObject({ meters: 1, still: { fresh: 0 } }); frame();
    let last = [1920, 1080], held = post.bytes;
    for (const [w, h] of STEPS) {
      post.resize(w, h); const during = [post.bytes], f = frame(); during.push(post.bytes);
      // The old picture is read at the size it was drawn in, and what water looks through has the new one.
      expect(f).toMatchObject({ meters: 1, still: { fresh: 0, to: [w, h], old: last, read: last }, copy: { to: [w, h] } });
      expect(frame()).toMatchObject({ meters: 1, still: { fresh: 0, to: [w, h], old: [w, h], read: [w, h] }, copy: { to: [w, h] } });
      expect(post.history.map((t: THREE.RenderTarget) => [t.width, t.height])).toEqual([[w, h], [w, h]]); expect(Math.max(...during)).toBeLessThanOrEqual(Math.max(held, post.bytes)); held = post.bytes; last = [w, h];
    }
    // A window that is pulled larger changes size several times between two pictures.
    post.resize(1000, 700); post.resize(900, 500); expect(frame()).toMatchObject({ meters: 1, still: { fresh: 0, to: [900, 500], old: last, read: last } });
    post.view.cut = true; expect(frame()).toMatchObject({ meters: 6, still: { fresh: 1 } }); post.view.cut = false; post.reset(); expect(frame()).toMatchObject({ meters: 6, still: { fresh: 1 } }); post.dispose();
  });
  it("does not step the exposure either where no picture is steadied", () => { const { post, frame } = chain(false); post.resize(1280, 720); expect(frame().meters).toBe(6); post.resize(896, 504); expect(frame().meters).toBe(1); post.dispose(); });
  it("lets go of both pictures when another style takes over", () => {
    const { post, frame } = chain(), style = createRealStyle(), nothing = { sleep: () => undefined }; Object.assign(style, { post, shadows: nothing }); post.resize(1920, 1080); frame(); frame();
    style.sleep!(); expect(post.history.map((t: THREE.RenderTarget) => t.width)).toEqual([1, 1]); expect(post.bytes).toBeLessThan(200); post.dispose();
  });
  it("never leaves the mountains bound to a picture that was thrown away, also once a lower quality draws none", () => {
    const ridges = { quad: Object.assign(new THREE.QuadMesh(new THREE.NodeMaterial()), { name: "ridges" }), size: { value: new THREE.Vector2(4, 4) }, shown: true, cover: () => float(0), blend: () => undefined }, { post, frame } = chain(true, ridges);
    const lives = new Map<THREE.Texture, number>(), life = (t: THREE.Texture): number => lives.get(t) ?? 0; for (const t of post.history as THREE.RenderTarget[]) t.addEventListener("dispose", () => lives.set(t.texture, life(t.texture) + 1));
    // Three goes on with what a pass was given last until the pass is given another picture.
    let bound: THREE.Texture | null = null, since = 0; const play = (told: string) => { for (let i = 0; i < 3; i++) { const { lent } = frame().lit; if (lent !== bound) { bound = lent; since = life(lent); } expect(life(lent), `${told}, picture ${i}`).toBe(since); } };
    post.resize(1920, 1080); play("high"); post.resize(1536, 864); play("high, resized");
    post.setExtras(false); ridges.shown = false; play("low"); for (const [w, h] of STEPS) { post.resize(w, h); play(`low, ${w} by ${h}`); }
    post.reset(); post.resize(1, 1); post.resize(1920, 1080); post.reset(); play("low, after another style"); expect(lives.size).toBe(2); post.dispose();
  });

  it("is written for WebGPU and WebGL 2 with nothing left unset, and binds no more pictures for it", () => {
    for (const backend of ["webgpu", "webgl2"] as const) {
      const post: any = new Post({ quality: { ...profileFor("high", false), tier: "low" }, caps: { backend, hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, new View(), sky, new Air(sky, nodes), {} as never, null), { fragment } = shaderText(post.q.still.material, backend === "webgl2", false);
      expect(readUnset(fragment), backend).toEqual([]); expect(fragment).not.toMatch(/NaN|undefined/);
      // The new picture and its depth, the last one, the meter, and the way of bodies. WebGL asks the depth of the solid world as well, for bodies that have gone.
      expect(fragment.match(/: texture_\w+|uniform \w* ?sampler2D\w*/g)!.length, backend).toBeLessThanOrEqual(6); post.dispose();
    }
  });

  const picture = (w: number, h: number, at: (x: number, y: number) => readonly number[]): THREE.DataTexture => { const data = new Float32Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(at(x, y), (y * w + x) * 4); const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  it("averages a grainy picture with the last one, place by place, whatever number of pixels that had", () => {
    const [W, H] = [40, 24], camera = cameraFor({ eye: [0, 1.6, 0], at: [0, 1.6, -4], w: W, h: H }), view = new View(); view.update(camera, W, H, true); view.update(camera, W, H, true);
    const post: any = new Post({ quality: { ...profileFor("high", false), tier: "low" }, caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, view, sky, new Air(sky, nodes), {} as never, null);
    const true_ = (u: number, v: number): number => 0.3 + 0.4 * u + 0.2 * v, grain = (x: number, y: number): number => { const k = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return (k - Math.floor(k) - 0.5) * 0.2; };
    Object.entries({ scene: picture(W, H, (x, y) => { const c = true_((x + 0.5) / W, (y + 0.5) / H) + grain(x, y); return [c, c, c, 1]; }), over: picture(W, H, () => [0.99, 0, 0, 1]), depth: picture(W, H, () => [0.99, 0, 0, 1]), way: picture(W, H, () => [8, 0, 0, 1]), meterOld: picture(1, 1, () => [1, 0, 0, 1]) }).forEach(([name, map]) => { post.tex[name].value = map; });
    // The shader of the game. (On this road three writes 1 over the alpha of whatever is not transparent.)
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = post.q.still.material.fragmentNode; const { pixel } = new Stages(m, new THREE.PlaneGeometry(), camera);
    Object.assign((pixel as any).cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(W, H), getPixelRatio: () => 1 });
    const given = Object.fromEntries(pixel.inputs.map((s) => [s.name, new Float32Array(W * H * s.size)])); for (let i = 0; i < W * H; i++) given.fragCoord?.set([(i % W) + 0.5, Math.floor(i / W) + 0.5, 0.5, 1], i * 4);
    const ages = (x: number, y: number): number => ((x + y) % 2 ? 3 : 20);
    const off = (rgba: Float32Array): number => { let sum = 0, n = 0; for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { sum += (rgba[(y * W + x) * 4] - true_((x + 0.5) / W, (y + 0.5) / H)) ** 2; n++; } return Math.sqrt(sum / n); };
    const draw = (w: number, h: number, fresh: number): Float32Array => { post.tex.old.value = picture(w, h, (x, y) => { const c = true_((x + 0.5) / w, (y + 0.5) / h); return [c, c, c, ages(x, y)]; }); post.oldSize.value.set(w, h); post.fresh.value = fresh; return pixel.run(given, W * H).color.slice(0, W * H * 4); };
    const raw = off(draw(W, H, 1)), same = off(draw(W, H, 0)); expect(raw).toBeGreaterThan(0.05); expect(same).toBeLessThan(raw * 0.4);
    for (const [w, h] of [[28, 17], [36, 22], [44, 27], [57, 34]]) {
      const now = draw(w, h, 0), told = `from ${w} by ${h}`; expect(off(now), told).toBeLessThan(same * 1.15);
      // How many pictures a place already holds is never mixed from two of them: an average of 3 grows to 4, a full one stays at what it may hold.
      for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) expect(now[(y * W + x) * 4 + 3], `${told}, ${x} ${y}`).toBeCloseTo(ages(Math.floor(((x + 0.5) / W) * w), Math.floor(((y + 0.5) / H) * h)) === 3 ? 4 : 1 / 0.07, 1);
    }
    post.dispose();
  }, 60000);
});

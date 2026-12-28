/**
 * People on a turntable: tools/people-sheet.html on the dev server. `looks`, `bodies`, `turns` (degrees), `acts` lists what is shown;
 * `t` how long the action has lasted, `held` (a list: one column each), `off`, `worn` (one name of a metal for all four pieces, or four keys), `draw`, `speed`,
 * `size` of a cell in pixels, `span` metres high, `up` metres above the middle, `pitch` of the view.
 */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { bench } from "./bench";
import { STYLES, type ActionId, type ActorView, type StyleId, type Worn } from "../../contract";
import { PIECES } from "../../content/items";
import { ActorLayer } from "../draw/layer";
import { previewFactory, SUN } from "../draw/preview";

const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d), list = (k: string, d: string) => (q.get(k) ?? d).split(",").filter(Boolean);
export const wornOf = (s: string): Worn | undefined => { if (!s) return undefined; const p = s.split(":"); return (p.length === 1 ? PIECES.map((x) => `${s}_${x}`) : [0, 1, 2, 3].map((i) => p[i] || null)) as unknown as Worn; };

async function start(): Promise<void> {
  const canvas = document.getElementById("view") as HTMLCanvasElement, looks = list("looks", STYLES.join(",")) as StyleId[], bodies = list("bodies", "player,second,zombie,skeleton"), turns = list("turns", "0,90,180").map(Number), acts = list("acts", "idle") as ActionId[], things = q.get("held") ? list("held", "") : [null];
  const cell = num("size", 300), wide = Math.round(cell * num("wide", 0.72)), span = num("span", 2.15), columns = bodies.length * acts.length * things.length * turns.length, renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: q.get("backend") === "webgl" });
  await renderer.init();
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false; renderer.setPixelRatio(1); renderer.setSize(columns * wide, looks.length * cell);
  const time = uniform(0), room = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture, layer = new ActorLayer(q.get("crowd") ? {} : { reach: 1e6 });
  const scenes = new Map<StyleId, THREE.Scene>(), began = performance.now();
  for (const id of looks) {
    const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root); scenes.set(id, scene);
    if (id === "real") { scene.environment = room; scene.environmentIntensity = 0.5; const sun = new THREE.DirectionalLight("#fff0d6", 3.2); sun.position.copy(SUN).multiplyScalar(50); scene.add(sun, sun.target); }
    layer.attach({ id, ...previewFactory(id, { value: 0 }) }, root, { nodes: { time: time as never } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => (out ?? new THREE.Vector4()).set(1, 0, 0, 0), quality: { tier: q.get("small") ? "low" : "high", viewDistance: q.get("crowd") ? 128 : 1e6, mobile: !!q.get("small"), shadowDistance: 1e6 } } as never);
  }
  await Promise.all(looks.map((l) => layer.ready(l)));
  if (q.get("crowd")) { await bench(renderer, layer, scenes.get(looks[0])!, looks[0], SUN, performance.now() - began); return; }
  if (q.get("first")) { await firstPerson(renderer, layer, scenes, looks, acts, things); return; }
  const people: ActorView[] = [];
  bodies.forEach((b, i) => acts.forEach((act, k) => things.forEach((thing, h) => {
    const speed = q.has("speed") ? num("speed", 0) : act === "walk" ? 1.6 : act === "run" || act === "swim" ? 4.3 : act === "sneak" ? 1.2 : act === "climb" ? 0 : 0, dead = b === "zombie" || b === "skeleton";
    people.push({ id: 1 + i * 400 + k * 40 + h, kind: dead ? (b as "zombie") : "maker", x: people.length * 60, y: 0, z: 0, yaw: Math.PI, pitch: num("aim", 0), vx: 0, vy: act === "jump" ? 3 : act === "fall" ? -6 : 0, vz: speed, action: act, actionTime: 0, stride: 0, held: thing === "none" ? null : thing, offhand: q.get("off") || null, worn: wornOf(q.get("worn") ?? ""), avatar: { body: b === "second" ? "second" : "builder" }, draw: num("draw", 0), hurt: num("hurt", 0), burning: !!q.get("burning") } as ActorView);
  })));
  // Half a second of life first, so that every pose has settled and items are on their shelves.
  const at = num("t", 0.3), steps = num("steps", 40);
  const camera = new THREE.PerspectiveCamera(22, wide / cell, 0.05, 400);
  for (let n = 0; n <= steps; n++) {
    const now = 1 + n / 30; time.value = now;
    for (const a of people) { a.actionTime = Math.max(0, at - (steps - n) / 30) || (n === steps ? at : 0); a.stride += Math.hypot(a.vx, a.vz) / 30; }
    const frame = { time: now, dt: 1 / 30, dayPhase: 0.25, sunDir: SUN, daylight: 1, hush: 0, underwater: false, region: "lab", camera: { x: 0, y: 1.6, z: 4, yaw: 0, pitch: 0, fov: 60 }, actors: people, drops: [], target: null, held: null, firstPerson: false } as never;
    for (const l of looks) layer.update(l, frame);
    if (n % 8 === 0) await new Promise((r) => setTimeout(r, 30));
  }
  await new Promise((r) => setTimeout(r, num("wait", 400)));
  renderer.setScissorTest(false); renderer.setClearColor(new THREE.Color(q.get("back") ?? "#8fa3a8"), 1); renderer.clear(); renderer.setScissorTest(true);
  looks.forEach((l, row) => people.forEach((a, i) => turns.forEach((deg, k) => {
    const x = (i * turns.length + k) * wide, y = row * cell, yaw = deg * Math.PI / 180, d = span * 0.5 / Math.tan(11 * Math.PI / 180), pitch = num("pitch", 6) * Math.PI / 180, mid = 0.95 + num("up", 0);
    camera.position.set(a.x + Math.sin(yaw) * Math.cos(pitch) * d, mid + Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d); camera.lookAt(a.x, mid, 0); camera.updateProjectionMatrix();
    renderer.setViewport(x, y, wide, cell); renderer.setScissor(x, y, wide, cell); renderer.render(scenes.get(l)!, camera);
  })));
  Object.assign(window, { __layer: layer, __report: { stats: layer.stats, people: layer.people.stats } });
  document.body.dataset.ready = "1";
}
/** `first=1`: through the eyes of the first body. One column for each thing and action, `aspect` of the picture, `touch=1` as on a phone, `fov`. */
async function firstPerson(renderer: THREE.WebGPURenderer, layer: ActorLayer, scenes: ReadonlyMap<StyleId, THREE.Scene>, looks: readonly StyleId[], acts: readonly ActionId[], things: readonly (string | null)[]): Promise<void> {
  const cell = num("size", 300), wide = Math.round(cell * num("aspect", 16 / 9)), fov = num("fov", 70), camera = new THREE.PerspectiveCamera(fov, wide / cell, 0.03, 400), at = num("t", 0.3), steps = num("steps", 20);
  renderer.setSize(wide * things.length * acts.length, looks.length * cell); renderer.setScissorTest(false); renderer.setClearColor(new THREE.Color(q.get("back") ?? "#8fa3a8"), 1); renderer.clear(); renderer.setScissorTest(true);
  layer.localId = 1; layer.calm = true; layer.view = { aspect: wide / cell, touch: !!q.get("touch") };
  let column = 0, now = 1;
  for (const act of acts) for (const thing of things) {
    const held = thing === "none" ? null : thing, a = { id: 1, kind: "maker", x: 0, y: 0, z: 0, yaw: 0, pitch: num("aim", 0), vx: 0, vy: 0, vz: 0, action: act, actionTime: 0, stride: 0, held, offhand: q.get("off") || null, worn: wornOf(q.get("worn") ?? ""), avatar: { body: list("bodies", "player")[0] === "second" ? "second" : "builder" }, draw: num("draw", 0), hurt: 0 } as ActorView;
    for (let n = 0; n <= steps; n++) {
      now += 1 / 30; a.actionTime = n === steps ? at : Math.max(0, at - (steps - n) / 30);
      const frame = { time: now, dt: 1 / 30, dayPhase: 0.25, sunDir: SUN, daylight: 1, hush: 0, underwater: false, region: "lab", camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: a.pitch, fov }, actors: [a], drops: [], target: null, held, firstPerson: true } as never;
      for (const l of looks) layer.update(l, frame);
      if (n % 8 === 0) await new Promise((r) => setTimeout(r, 40));
    }
    await new Promise((r) => setTimeout(r, num("wait", 150)));
    camera.position.set(0, 1.62, 0); camera.rotation.set(a.pitch, 0, 0, "YXZ"); camera.updateMatrixWorld();
    looks.forEach((l, row) => { renderer.setViewport(column * wide, row * cell, wide, cell); renderer.setScissor(column * wide, row * cell, wide, cell); renderer.render(scenes.get(l)!, camera); });
    column++;
  }
  Object.assign(window, { __layer: layer, __report: { stats: layer.stats } });
  document.body.dataset.ready = "1";
}
start().catch((e: Error) => { console.error(e); document.body.dataset.ready = "error"; });

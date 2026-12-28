/**
 * Model sheet: every actor and item in every look, on a turntable. Open tools/actors-sheet.html on the dev server.
 * `view` is lineup, turn, acts, items or hands. `ink=1` shows outlines only. All controls are address parameters,
 * so any picture can be taken again. `rider=1` puts a Maker on whoever carries one. `far=1` and `far=2` show the coarser meshes, `world=1` the generated world (see world.ts).
 */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { STYLES, type ActionId, type FrameView, type StyleId } from "../../contract";
import { ITEMS } from "../../content/items";
import type { ActorKind } from "../models";
import { ActorLayer } from "../draw/layer";
import { previewFactory, SUN } from "../draw/preview";
import { ACTIONS, ACTOR_KINDS, frameOf, layOut, type Sheet, type Shot, type Wish } from "./scenes";

const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const pick = <T extends string>(k: string, all: readonly T[]): T[] => { const s = q.get(k)?.split(",").filter((v): v is T => all.includes(v as T)); return s?.length ? s : [...all]; };
const wish = (): Wish => ({
  view: q.get("view") ?? "lineup", kinds: pick("kinds", ACTOR_KINDS as readonly ActorKind[]), looks: pick("looks", STYLES), act: (q.get("act") as ActionId) ?? "idle", t: num("t", 0.4),
  stride: num("stride", 0.35), speed: num("speed", 1.6), yaw: num("yaw", 32), tilt: num("tilt", 10), held: q.get("held") || null, tint: num("tint", 0), hurt: num("hurt", 0), zoom: num("zoom", 1), up: num("up", 0), rider: num("rider", 0) > 0, shorn: num("shorn", 0) > 0, tame: num("tame", 0) > 0, count: num("count", q.get("view") === "turn" ? 6 : 4),
});

async function start(): Promise<void> {
  const stage = document.getElementById("stage")!, canvas = document.getElementById("view") as HTMLCanvasElement, tags = document.getElementById("tags")!;
  const live = q.get("live") !== "0", ink = { value: num("ink", 0) };
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: q.get("backend") === "webgl" });
  await renderer.init();
  // Encoded by the preview materials themselves; see draw/preview.ts.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = false;
  const time = uniform(0), layer = new ActorLayer({ reach: 1e6, detail: Math.min(2, num("far", 0)) as 0 | 1 | 2, shelves: 130, worker: q.get("worker") !== "0" }), room = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  const scenes = new Map<StyleId, THREE.Scene>(), looks = wish().looks;
  for (const id of looks) {
    const scene = new THREE.Scene(), root = new THREE.Group();
    scene.background = null;
    if (id === "real") { scene.environment = room; scene.environmentIntensity = 0.55; const sun = new THREE.DirectionalLight("#fff0d6", 3.4); sun.position.copy(SUN).multiplyScalar(50); scene.add(sun, sun.target); }
    // Ground that hides what is buried. In outline mode it has the colour of the page.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2).translate(0, -0.002, 0), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(ink.value ? "#ddd2b8" : "#4c6a63").convertLinearToSRGB(), fog: false }));
    if (q.get("ground") !== "0" && !["items", "hands"].includes(q.get("view") ?? "")) scene.add(floor);
    scene.add(root); scenes.set(id, scene);
    layer.attach({ id, ...previewFactory(id, ink) }, root, { nodes: { time: time as never } as never, lightAt: (_x, _y, _z, out) => (out ?? new THREE.Vector4()).set(1, 0, 0, 0), quality: { tier: "high", viewDistance: 1e6, mobile: false, shadowDistance: 1e6 } });
  }
  const camera = new THREE.PerspectiveCamera(24, 1, 0.02, 400), turning = { on: live && q.get("spin") !== "0", by: 0 };
  let sheet: Sheet = layOut(wish()), cell = num("cell", 260);

  const place = () => {
    sheet = layOut(wish());
    const wide = q.get("view") === "hands" ? 16 / 9 : 1, columns = sheet.columns, rows = Math.ceil(sheet.shots.length / columns);
    cell = num("cell", Math.max(120, Math.min(420, Math.floor((innerWidth - 4) / columns / wide))));
    const w = columns * cell * wide, h = rows * cell;
    renderer.setPixelRatio(Math.min(num("dpr", devicePixelRatio), 8192 / Math.max(w, h))); renderer.setSize(w, h);
    stage.style.width = `${w}px`; stage.style.height = `${h}px`; tags.textContent = "";
    sheet.shots.forEach((s, i) => { const d = document.createElement("span"); d.textContent = s.label; d.style.left = `${(i % columns) * cell * wide + 8}px`; d.style.top = `${Math.floor(i / columns) * cell + 6}px`; tags.append(d); });
  };
  const aim = (s: Shot) => {
    const wide = s.eye ? 16 / 9 : 1;
    camera.aspect = wide; camera.fov = s.eye ? 70 : 24; camera.updateProjectionMatrix();
    if (s.eye) { camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.near = 0.02; camera.far = 10; camera.updateProjectionMatrix(); return; }
    const yaw = ((s.yaw + turning.by) * Math.PI) / 180, pitch = (s.pitch * Math.PI) / 180, d = (s.span * 0.62) / Math.tan((12 * Math.PI) / 180);
    camera.position.set(s.at[0] + Math.sin(yaw) * Math.cos(pitch) * d, s.at[1] + Math.sin(pitch) * d, s.at[2] + Math.cos(yaw) * Math.cos(pitch) * d);
    camera.lookAt(...s.at); camera.near = d * 0.05; camera.far = d * 2 + 20; camera.updateProjectionMatrix();
  };
  const draw = (f: FrameView) => {
    time.value = f.time;
    renderer.setScissorTest(false); renderer.setClearColor(ink.value ? "#e2d8c0" : "#8fa7a4", 1); renderer.clear();
    renderer.setScissorTest(true);
    const wide = q.get("view") === "hands" ? 16 / 9 : 1, w = cell * wide;
    for (const id of looks) layer.update(id, f);
    sheet.shots.forEach((s, i) => {
      const x = (i % sheet.columns) * w, y = Math.floor(i / sheet.columns) * cell;
      renderer.setViewport(x, y, w, cell); renderer.setScissor(x + 1, y + 1, w - 2, cell - 2);
      aim(s); renderer.render(scenes.get(s.look)!, camera);
    });
  };
  place(); addEventListener("resize", place);
  const began = performance.now(), at0 = num("clock", 1);
  if (!live) {
    draw(frameOf(sheet, at0));
    await Promise.all(looks.map((l) => layer.ready(l)));
    // Items are ordered when they are first seen, so give them a few rounds.
    for (let i = 0; i < num("rounds", 14); i++) { draw(frameOf(sheet, at0 + i * 1e-4)); await new Promise((r) => setTimeout(r, 60)); }
    const info = renderer.info.render;
    Object.assign(window, { __report: { triangles: info.triangles, calls: info.drawCalls, ms: Math.round(performance.now() - began) } });
    document.body.dataset.ready = "1";
    return;
  }
  controls(place, ink, turning);
  let last = began;
  renderer.setAnimationLoop((now: number) => {
    const t = at0 + (now - began) / 1000, dt = (now - last) / 1000; last = now;
    if (turning.on) turning.by += dt * 28;
    const w = wish(), loop = w.act === "idle" || w.act === "walk" || w.act === "run" || w.act === "swim" || w.act === "glide" || w.act === "rest" ? t : t % 1.6;
    for (const a of sheet.actors) if (w.view !== "acts") { a.action = w.act; a.actionTime = loop; a.stride = t * w.speed; }
    draw(frameOf(sheet, t));
    document.body.dataset.ready = "1";
  });
}

function controls(place: () => void, ink: { value: number }, turning: { on: boolean }): void {
  const bar = document.getElementById("bar")!;
  const set = (k: string, v: string) => { if (v) q.set(k, v); else q.delete(k); history.replaceState(null, "", `?${q}`); place(); };
  const choose = (name: string, key: string, options: readonly string[], blank: string | null, now: string) => {
    const l = document.createElement("label"), s = document.createElement("select");
    l.textContent = name;
    for (const o of blank === null ? options : ["", ...options]) { const e = document.createElement("option"); e.value = o; e.textContent = o || blank!; e.selected = o === now; s.append(e); }
    s.onchange = () => set(key, s.value); l.append(s); bar.append(l);
  };
  choose("View", "view", ["lineup", "turn", "acts", "items", "hands"], null, q.get("view") ?? "lineup");
  choose("Actor", "kinds", ACTOR_KINDS, "everyone", q.get("kinds") ?? "");
  choose("Action", "act", ACTIONS, null, q.get("act") ?? "idle");
  choose("Held", "held", ITEMS.map((d) => d.key), "nothing", q.get("held") ?? "");
  const tick = (name: string, on: boolean, f: (v: boolean) => void) => { const l = document.createElement("label"), c = document.createElement("input"); c.type = "checkbox"; c.checked = on; c.onchange = () => f(c.checked); l.append(c, name); bar.append(l); };
  tick("Outline only", ink.value > 0, (v) => { ink.value = v ? 1 : 0; });
  tick("Turn", turning.on, (v) => { turning.on = v; });
}
/** `world=1` swaps the turntable for the generated world, drawn by the real styles. */
async function openWorldView(): Promise<void> {
  const stage = document.getElementById("stage")!;
  stage.style.width = "100vw"; stage.style.height = "100vh";
  const canvas = document.getElementById("view") as HTMLCanvasElement;
  canvas.style.width = "100%"; canvas.style.height = "100%";
  await (await import("./world")).openWorld(q, canvas);
}
(q.get("world") === "1" ? openWorldView() : start()).catch((e: Error) => { console.error(e); document.body.dataset.ready = "error"; document.getElementById("tags")!.textContent = `This sheet needs WebGPU or WebGL 2. ${e.message}`; });

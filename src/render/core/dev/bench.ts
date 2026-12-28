/**
 * Render bench: draws a world with a free camera so styles can be judged on their own.
 * Keys 1-4 switch style, WASD and QE fly, drag to look, T moves the time of day, G digs the block ahead.
 * `?world=real` streams the generated world of src/world around the camera; without `pos` it starts at the spawn.
 * `&put=torch,3,46,8;oak_door,4,46,8,2` sets blocks in it: key, place and variant.
 */
import { makeState, type DropView, type Face, type FrameView } from "../../../contract";
import { BLOCK, blockDef } from "../../../content/blocks";
// The land comes first: its parts ask for each other in a ring, and entered from the renderer's side one is read too early.
import { WorldClient } from "../../../world";
import { RenderCore, installCapture, readCaptureParams, skyAt } from "../index";
import { SyntheticWorld } from "./synthetic";

const params = readCaptureParams(), canvas = document.querySelector<HTMLCanvasElement>("#game")!, note = document.querySelector<HTMLElement>("#note")!;
const query = new URLSearchParams(location.search);
const real = query.get("world") === "real" ? new WorldClient(params.seed ?? 7) : null, chart = real ? null : new SyntheticWorld(params.seed ?? 7, 6, query.get("only"));
const world = (real ?? chart)!;

const cam = { x: params.x ?? 14, y: params.y ?? 64, z: params.z ?? 16, yaw: params.yaw ?? 0.7, pitch: params.pitch ?? -0.18, fov: params.fov ?? 70 };
let phase = params.time ?? 0.16, dig = Number(query.get("dig") ?? 0), digging = false;
const keys = new Set<string>();

/** Walks the view ray in small steps until it meets a block. Good enough for a bench. */
function aim(): FrameView["target"] {
  const d = [-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
  let last = [Math.floor(cam.x), Math.floor(cam.y), Math.floor(cam.z)];
  for (let t = 0; t < 9; t += 0.02) {
    const c = [Math.floor(cam.x + d[0] * t), Math.floor(cam.y + d[1] * t), Math.floor(cam.z + d[2] * t)];
    const s = world.get(c[0], c[1], c[2]);
    if (s && blockDef(s).shape !== "liquid") {
      const n = [0, 1, 2].findIndex((i) => c[i] !== last[i]);
      return { x: c[0], y: c[1], z: c[2], face: (n < 0 ? 2 : n * 2 + (last[n] < c[n] ? 1 : 0)) as Face, dig };
    }
    last = c;
  }
  return null;
}

const drops: DropView[] = ["iron_ingot", "dirt", "diamond_pickaxe"].map((item, i) => ({ id: i + 1, item, x: 5 + i, y: 46, z: 8, age: 5 }));
const started = performance.now();
let last = started, clock = 0;

if (real && params.x === null) {
  Object.assign(cam, { x: real.spawn.x, y: real.spawn.y + 1.62, z: real.spawn.z });
  if (params.yaw === null) { cam.yaw = Math.atan2(-real.look.x, -real.look.z); cam.pitch = -0.08; }
}

function frame(dt: number): FrameView {
  const sky = skyAt(phase);
  return {
    time: clock, dt, dayPhase: phase, ...sky, hush: Number(query.get("hush") ?? 0), underwater: stateIsWater(), region: query.get("region") ?? "plains",
    camera: cam, actors: [], drops, target: params.clean && dig === 0 ? null : aim(), held: null, firstPerson: true,
  };
}
const stateIsWater = () => { const s = world.get(Math.floor(cam.x), Math.floor(cam.y), Math.floor(cam.z)); return s !== 0 && blockDef(s).shape === "liquid"; };

const core = await RenderCore.open({
  canvas, style: params.style ?? "pixel", tier: params.tier ?? undefined, forceWebGL: params.backend === "webgl",
  onFatal: (m) => { note.textContent = m; },
});
core.setWorld(world);
if (chart) for (const [rx, rz] of chart.all()) core.setRegion(chart.mesh(rx, rz));
if (real) {
  real.onRegion((m) => core.setRegion(m)); real.onRegionGone((rx, rz) => core.removeRegion(rx, rz));
  real.stream(cam.x, cam.z, core.quality.viewDistance);
  const put = (query.get("put") ?? "").split(";").filter(Boolean).map((p) => p.split(","));
  if (put.length) void real.ready(cam.x, cam.z, 40).then(() => { for (const [key, x, y, z, v] of put) real.setBlock(Number(x), Number(y), Number(z), makeState(BLOCK[key], Number(v ?? 0))); });
}
if (params.clock !== null) core.hold({ clock: params.clock });

let shown: () => void;
const ready = new Promise<void>((done) => { shown = done; });
installCapture(core, ready);
if (query.get("warm") !== "0") void core.warmOthers();

let drawn = 0, settled = 0;
function tick(now: number): void {
  requestAnimationFrame(tick);
  if (!core.due(now)) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
  const speed = (keys.has("ShiftLeft") ? 24 : 8) * dt, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
  const f = Number(keys.has("KeyW")) - Number(keys.has("KeyS")), r = Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
  cam.x += (-s * f + c * r) * speed; cam.z += (-c * f - s * r) * speed; cam.y += (Number(keys.has("KeyE")) - Number(keys.has("KeyQ"))) * speed;
  if (digging) { dig = (dig + dt * 0.6) % 1; const t = aim(); if (t) core.handle({ type: "digProgress", x: t.x, y: t.y, z: t.z, amount: dig }); }
  real?.stream(cam.x, cam.z, core.quality.viewDistance);
  core.render(frame(dt));
  // Pictures wait until the whole view has arrived and stood still for a moment.
  const busy = real !== null && (real.progress.total === 0 || real.progress.done < real.progress.total);
  settled = busy ? 0 : settled + 1;
  if (settled === (real ? 12 : 3)) shown();
  drawn++;
  if (!params.clean && drawn % 20 === 0) {
    const st = core.stats();
    note.textContent = `${st.style} ${st.backend} ${st.tier}  ${st.width}x${st.height} @${st.scale}\n${st.fps} fps  cpu ${st.cpuMs} ms  draws ${st.draws}  tris ${st.triangles}\npipelines ${st.pipelines}  ${Object.entries(st.styles).map(([k, v]) => `${k}:${v}`).join(" ")}\n${cam.x.toFixed(1)}, ${cam.y.toFixed(1)}, ${cam.z.toFixed(1)}  phase ${phase.toFixed(2)}`;
  }
}
requestAnimationFrame(tick);

window.addEventListener("keydown", (e) => {
  keys.add(e.code);
  const n = Number(e.key);
  if (n >= 1 && n <= 4) core.switchStyle((["pixel", "voxel", "toon", "real"] as const)[n - 1]);
  if (e.code === "KeyT") phase = (phase + 0.03) % 1;
  if (e.code === "KeyG") { digging = !digging; dig = 0; }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("pointermove", (e) => { if (e.buttons) { cam.yaw -= e.movementX * 0.004; cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - e.movementY * 0.004)); } });
/** Whether a block is ground one stands on, for tools that put the camera at eye height. */
const ground = (id: number): boolean => { const d = blockDef(id); return d.shape === "cube" && !["leaf", "plant"].includes(d.family) && !d.key.endsWith("_log"); };
Object.assign(window, { bench: { cam, world, core, ground, setPhase: (p: number) => { phase = p; }, setDig: (d: number) => { dig = d; } } });

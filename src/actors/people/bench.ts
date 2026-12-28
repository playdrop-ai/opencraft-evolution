/** `crowd=1` on the sheet: what one look costs with oneself, four friends and ten zombies in view. Numbers go to `window.__report`. */
import * as THREE from "three/webgpu";
import type { ActionId, ActorView, StyleId } from "../../contract";
import type { ActorLayer } from "../draw/layer";

const IRON = ["iron_helmet", "iron_chestplate", "iron_leggings", "iron_boots"] as const;
const THINGS = ["iron_sword", "bow", "diamond_pickaxe", "torch"] as const, ACTS: readonly ActionId[] = ["walk", "dig", "strike", "idle"];
/** `friends` and `dead` stand where they do in a night at the edge of a camp: friends 3 to 7 blocks off, the dead 6 to 20. */
export function crowd(friends: number, dead: number, dressed: boolean): ActorView[] {
  const one = (id: number, kind: "maker" | "zombie", x: number, z: number, more: Partial<ActorView>): ActorView => ({ id, kind, x, y: 0, z, yaw: id * 1.7, pitch: 0, vx: 0, vy: 0, vz: 1.2, action: "walk", actionTime: 0, stride: 0, held: null, hurt: 0, ...more }) as ActorView;
  const all = [one(1, "maker", 0, 0, { yaw: 0, vz: 0, action: "idle", held: "iron_sword", worn: dressed ? IRON : undefined })];
  for (let i = 0; i < friends; i++) all.push(one(2 + i, "maker", (i - 1.5) * 1.6, -3 - i * 1.3, { action: ACTS[i % 4], held: THINGS[i % 4], avatar: { body: i % 2 ? "second" : "builder" }, worn: dressed ? IRON : undefined }));
  for (let i = 0; i < dead; i++) all.push(one(100 + i, "zombie", ((i * 7) % 10 - 4.5) * 1.3, -6 - i * 1.5, { worn: dressed && i % 5 === 0 ? IRON : undefined }));
  return all;
}

export async function bench(renderer: THREE.WebGPURenderer, layer: ActorLayer, scene: THREE.Scene, look: StyleId, sun: THREE.Vector3, loaded: number): Promise<void> {
  const W = 1280, H = 720, camera = new THREE.PerspectiveCamera(70, W / H, 0.05, 200); camera.position.set(0, 1.62, 0);
  renderer.setSize(W, H); renderer.setClearColor(new THREE.Color("#8fa3a8"), 1); renderer.autoClear = true; layer.localId = 1; layer.view = { aspect: W / H, touch: false };
  const finished = async (): Promise<void> => { const b = renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } }; gl?: WebGL2RenderingContext }; if (b.device) await b.device.queue.onSubmittedWorkDone(); else if (b.gl) b.gl.readPixels(0, 0, 1, 1, b.gl.RGBA, b.gl.UNSIGNED_BYTE, new Uint8Array(4)); };
  let now = 1; const rows: Record<string, unknown> = {};
  const cases: Record<string, ActorView[]> = { nobody: [], self: crowd(0, 0, false), "self dressed": crowd(0, 0, true), "friends 4": crowd(4, 0, false), "friends 4 dressed": crowd(4, 0, true), "zombies 10": crowd(0, 10, false), all: crowd(4, 10, false), "all dressed": crowd(4, 10, true) };
  for (const [name, actors] of Object.entries(cases)) {
    let update = 1e9, draw = 1e9, whole = 1e9, first = 0, draws = 0, triangles = 0;
    for (let batch = 0; batch < 7; batch++) {
      let u = 0, d = 0; const start = performance.now();
      for (let n = 0; n < 20; n++) {
        now += 1 / 60; for (const a of actors) { a.actionTime = now % 0.5; a.stride += Math.hypot(a.vx, a.vz) / 60; }
        const t0 = performance.now();
        layer.update(look, { time: now, dt: 1 / 60, dayPhase: 0.9, sunDir: sun, daylight: 0.5, hush: 0, underwater: false, region: "lab", camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors, drops: [], target: null, held: actors[0]?.held ?? null, firstPerson: true } as never);
        renderer.info.reset(); const t1 = performance.now(); renderer.render(scene, camera); const t2 = performance.now(); u += t1 - t0;
        // Read at once: outside an animation loop of three's own, the counts only go up.
        const i = renderer.info.render as unknown as { drawCalls: number; triangles: number }; draws = i.drawCalls; triangles = i.triangles; d += t2 - t1; if (!batch && !n) first = t2 - t0;
      }
      await finished(); const all = performance.now() - start;
      // The first two batches still load and warm. Of the others the quickest counts: the machine has other work too.
      if (batch > 1) { update = Math.min(update, u / 20); draw = Math.min(draw, d / 20); whole = Math.min(whole, all / 20); }
      await new Promise((r) => setTimeout(r, 60));
    }
    rows[name] = { draws, triangles, updateMs: +update.toFixed(2), submitMs: +draw.toFixed(2), frameMs: +whole.toFixed(2), firstMs: +first.toFixed(1), near: layer.people.stats.near, far: layer.people.stats.far };
  }
  const got = performance.getEntriesByType("resource").filter((r) => /\.glb/.test(r.name)) as PerformanceResourceTiming[];
  Object.assign(window, { __report: { look, backend: (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? "webgpu" : "webgl2", readyMs: Math.round(loaded), files: got.length, kB: Math.round(got.reduce((s, r) => s + r.decodedBodySize, 0) / 1024), rows } });
  document.body.dataset.ready = "1";
}

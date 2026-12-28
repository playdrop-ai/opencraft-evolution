/**
 * The actors in a real landscape, drawn by the real styles: tools/actors-sheet.html?world=1&style=toon&time=0.3
 * `time` is the time of day, `first=1` looks through the Maker's eyes with `held` in hand, `act` moves everyone,
 * `herd=20` adds that many more bodies, `spots=0` leaves out the ones that stand near, `at=x,z` stands elsewhere. `away=30&lift=4&face=90` puts everybody that far off, that high above
 * the eye and turned by that many degrees, to see how a body reads from there. Used to check light, fog, shadows and draw counts.
 */
// The plan of the land and the places in it name each other, so the plan has to be read first.
import "../../world/gen/layout";
import type { ActionId, ActorView, DropView, FrameView, StyleId } from "../../contract";
// First, or the land generator is entered in the middle of its own circle of imports.
import { WorldClient } from "../../world";
import { RenderCore, skyAt } from "../../render/core";
import { ActorLayer } from "../draw/layer";
import { ACTOR_KINDS, type ActorKind } from "../models";

/** Where each body stands: metres to the right of and in front of the camera. */
const SPOTS: Record<ActorKind, [right: number, ahead: number, up?: number]> = {
  maker: [-0.6, 4.6], cow: [2.4, 6.2], pig: [0.7, 4.6], sheep: [-2.6, 6.4], chicken: [-1.4, 3.6], horse: [-0.4, 8.6], wolf: [1.9, 4.4], fish: [0, 3, 1],
  zombie: [6, 9], skeleton: [7, 9], spider: [4.6, 7], emberwisp: [3, 5, 0.9], hushling: [-5.4, 8.6, 0.2], dimming: [2, 17, 0.6],
};
const DROPS = ["grass_block", "stone_pickaxe", "iron_axe", "glow_crystal", "torch", "fern", "bricks", "diamond_sword"];

export async function openWorld(q: URLSearchParams, canvas: HTMLCanvasElement): Promise<void> {
  const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
  const core = await RenderCore.open({ canvas, style: (q.get("style") ?? "real") as StyleId, forceWebGL: q.get("backend") === "webgl", tier: (q.get("tier") as "low" | null) ?? undefined });
  const actors = new ActorLayer({ localId: 1, worker: q.get("worker") !== "0" });
  core.setDropLayer(actors);
  const world = new WorldClient(q.get("seed") ?? 7); let [ax, az] = q.has("at") ? q.get("at")!.split(",").map(Number) : [world.spawn.x, world.spawn.z];
  core.setWorld(world);
  world.onRegion((m) => core.setRegion(m)); world.onRegionGone((x, z) => core.removeRegion(x, z));
  world.stream(ax, az, core.quality.viewDistance);
  await world.ready(ax, az, 48);
  // `meadow=1` walks to the most level place near by and looks the way that is flattest.
  let flat: number | null = null;
  if (q.get("meadow") === "1") {
    let best = Infinity; const [x0, z0] = [ax, az];
    for (let x = x0 - 80; x <= x0 + 80; x += 5) for (let z = z0 - 80; z <= z0 + 80; z += 5) for (let turn = 0; turn < 12; turn++) {
      const a = (turn * Math.PI) / 6, s = Math.sin(a), c = Math.cos(a), h = world.top(x, z); let bad = 0;
      for (let far = 0; far <= 26; far += 2) for (let side = -6; side <= 6; side += 3) { const px = x - s * far + c * side, pz = z - c * far - s * side; bad += world.isLoaded(px, pz) && world.boxesAt(px, world.top(px, pz), pz).length ? Math.min(6, Math.abs(world.top(px, pz) - h)) : 6; }
      if (bad < best) { best = bad; ax = x; az = z; flat = a; }
    }
    world.stream(ax, az, core.quality.viewDistance); await world.ready(ax, az, 48);
  }
  const yaw = flat ?? (q.has("yaw") ? (num("yaw", 0) * Math.PI) / 180 : Math.atan2(-world.look.x, -world.look.z)), first = q.get("first") === "1", act = (q.get("act") ?? "idle") as ActionId;
  const right = [Math.cos(yaw), -Math.sin(yaw)], ahead = [-Math.sin(yaw), -Math.cos(yaw)], held = q.get("held");
  const stand = (r: number, a: number): [number, number, number] => { const x = ax + right[0] * r + ahead[0] * a, z = az + right[1] * r + ahead[1] * a; return [x, world.top(x, z) + 1, z]; };
  const began = performance.now(), fixed = q.has("clock") ? num("clock", 0) : null, crowd = num("herd", 0), eye = world.top(ax, az) + 1 + num("up", 1.62);
  let last = 0;
  const body = (kind: ActorKind, id: number, r: number, a: number, up: number, t: number): ActorView => {
    const [x, ground, z] = stand(r, a), y = q.has("away") ? eye : ground, pace = act === "walk" ? 1.4 : act === "run" ? 4.5 : 0;
    // Everyone faces the camera, a little to one side.
    return { id, kind, x, y: y + up, z, yaw: yaw + Math.PI + (q.has("face") ? (num("face", 0) * Math.PI) / 180 : Math.sin(id * 1.7) * 0.7), pitch: 0, vx: 0, vy: 0, vz: pace, action: act, actionTime: act === "idle" ? t : num("t", t % 2), stride: pace * t, held: kind === "maker" ? held : null, hurt: num("hurt", 0), tint: (id * 0.37) % 1 };
  };
  const frameAt = (now: number): FrameView => {
    const time = fixed ?? (now - began) / 1000, phase = num("time", 0.3), kinds = ACTOR_KINDS.filter((k) => !q.has("kinds") || q.get("kinds")!.split(",").includes(k));
    const list = (q.get("spots") === "0" ? [] : kinds).map((k, i) => (k === "maker" && first ? { ...body(k, 1, 0, 0, 0, time), yaw } : body(k, k === "maker" ? 1 : i + 2, q.has("away") ? 0 : SPOTS[k][0], num("away", SPOTS[k][1]), num("lift", SPOTS[k][2] ?? 0), time)));
    // A herd stands from `near` metres on, as deep as `deep`.
    for (let i = 0; i < crowd; i++) list.push(body(kinds[i % kinds.length], 100 + i, (((i * 7.3) % 24) - 12) * num("wide", 1), num("near", 8) + ((i * 5.1) % num("deep", 30)), 0, time));
    const drops: DropView[] = DROPS.map((item, i) => { const [x, y, z] = stand(-2.4 + i * 0.62, 2.9); return { id: 500 + i, item, x, y, z, age: 5 + time }; });
    const frame: FrameView = {
      time, dt: Math.min(0.1, Math.max(0.001, time - last)), dayPhase: phase, ...skyAt(phase), hush: num("hush", 0), underwater: false, region: "lab", actors: list, drops: q.get("drops") === "0" ? [] : drops, target: null, held: first ? held : null, firstPerson: first,
      camera: { x: ax, y: eye, z: az, yaw, pitch: (num("pitch", -8) * Math.PI) / 180, fov: num("fov", 60) },
    };
    last = time;
    return frame;
  };
  Object.assign(window, { __core: core, __actors: actors, __frameAt: frameAt });
  let frames = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (!core.due(now)) return;
    core.render(frameAt(now));
    if (++frames === 40) void actors.ready((q.get("style") ?? "real") as StyleId).then(async () => {
      while (world.progress.done < world.progress.total) await new Promise((r) => setTimeout(r, 60));
      await new Promise((r) => setTimeout(r, 900));
      Object.assign(window, { __report: { ...core.stats(), bodies: actors.stats.actors, things: actors.stats.items } });
      document.body.dataset.ready = "1";
    });
  };
  requestAnimationFrame(loop);
}

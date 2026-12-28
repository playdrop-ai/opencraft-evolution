/**
 * The part of walk.mjs that runs in the page: plays the real game one sixtieth of a second at a time and hands every picture over.
 * The hands and feet are those of the film rig, so a walk goes through the simulation as a player's does.
 */
import { BLOCK, blockDef } from "/src/content/blocks.ts";
import { DAY_TICKS } from "/src/contract.ts";
import { Hands } from "/tools/film/page/actors.js";
import { track } from "/tools/film/lib/path.mjs";

const RAD = Math.PI / 180, clock = window.__steps, wait = (ms) => new Promise((done) => setTimeout(done, ms));
let app, core, renderer, device, reader = null, last = null, drawn = 0, hands = null, scene = 0, pan = null, blows = [];

export function open() {
  app = window.__game; core = app.core; renderer = core.device.renderer; device = renderer.backend.device ?? null;
  // Pictures are judged at full size, in the tier that was asked for, however busy the machine is.
  core.resolution.enabled = false; core.resolution.scale = 1; core.autoTier = false; core.styles.resize(core.size.width, core.size.height, 1);
  app.ui.el.style.display = "none";
  const render = core.render.bind(core); core.render = (f) => { last = f; drawn++; render(f); };
  const tell = app.tell.bind(app); app.tell = (e) => { if (e.type === "blockChanged") blows.push(`${e.edit.state & 1023 ? "set" : "gone"} ${e.edit.x},${e.edit.y},${e.edit.z}`); tell(e); };
  app.hub.sample = (tick) => {
    const p = app.session.sim.player; Object.assign(p, { health: 20, food: 20, air: 300 });
    if (!hands) return { tick, moveX: 0, moveZ: 0, yaw: app.hub.yaw, pitch: app.hub.pitch, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: app.hub.slot, flyToggle: false };
    const i = hands.input(tick, scene); scene += 1 / 60;
    if (pan) { hands.yaw = i.yaw = pan.yaw(scene) * RAD; hands.pitch = i.pitch = pan.pitch(scene) * RAD; }
    Object.assign(app.hub, { yaw: i.yaw, pitch: i.pitch, slot: i.slot }); return i;
  };
  const { width, height } = core.styles.picture();
  return { width, height, backend: core.caps.backend, tier: core.quality.tier, cap: core.quality.fpsCap, view: core.quality.viewDistance };
}

/** Puts the player on the mark and waits, in real time, until the land around stands. */
export async function prepare(w, blocks) {
  const { sim } = app.session, world = app.land.world, p = sim.player, [x, y, z] = w.at.length === 3 ? w.at : [w.at[0], null, w.at[1]];
  hands = null; sim.mode = w.mode ?? "workshop"; core.hold(w.hours ? { time: w.hours[0][1] } : null);
  const stand = (h) => Object.assign(p, { x, y: h, z, px: x, py: h, pz: z, vx: 0, vy: 0, vz: 0, peak: h, flying: true });
  stand(y ?? 90); Object.assign(app.hub, { yaw: w.look[0] * RAD, pitch: w.look[1] * RAD, slot: 0 });
  p.slots.fill(null); for (const [i, item] of (w.bar ?? []).entries()) p.slots[i] = { item, count: /_(pickaxe|axe|shovel)$/.test(item) ? 1 : 64 };
  if (w.time !== undefined) sim.dayTick = Math.round(w.time * DAY_TICKS);
  if (!w.early) { await wait(400); while (!app.land.settled) await wait(100); }
  const list = [...blocks, ...(w.floor ?? []).map(([b, a, c]) => { let h = Math.floor(y + 1); while (h > 1 && !(world.get(a, h - 1, c) & 1023)) h--; return `${b}@${a},${h},${c}`; })];
  if (list.length) { window.__oce.build(list); await wait(1500); while (!app.land.settled) await wait(100); }
  let h = y; if (h === undefined || h === null) { h = 120; while (h > 1) { const b = blockDef(world.get(Math.floor(x), h - 1, Math.floor(z))); if (b.solid && !/leaves|log/.test(b.key)) break; h--; } }
  stand(h); p.flying = !!w.fly;
  clock.hold();
  // Light that is gathered over many pictures, the meter and the average of pictures come to rest before the first one counts.
  for (let i = w.early ? 0 : w.settle ?? 200; i > 0; i--) { step(); await through(); }
  hands = new Hands({ look: w.look, do: w.do ?? [] }, sim); scene = 0; pan = w.pan ? { yaw: track(w.pan.yaw, "linear"), pitch: track(w.pan.pitch, "linear") } : null; blows = [];
  return { feet: [p.x, p.y, p.z].map((v) => +v.toFixed(2)) };
}
export function finish() { hands = pan = null; clock.release(); }

function step() { const was = drawn, cpu = clock.step(1000 / 60); return { cpu, drew: drawn > was }; }
const through = () => (device ? device.queue.onSubmittedWorkDone() : wait(0));

/**
 * One sixtieth of a second: the game takes its step and, where it drew, the picture goes to `url`. A phone draws every second time.
 * `hour`: the hour that is shown. `still`: the same moment is drawn forty times more, until its average has settled, and handed over as well.
 */
export async function play(url, frame, { hour, still } = {}) {
  if (hour !== undefined) core.hold({ time: hour % 1 });
  const { cpu, drew } = step(); if (!drew) return null;
  await send(url, `frame=${frame}`);
  if (still) {
    const f = { ...last, dt: 0 }, draw = Object.getPrototypeOf(core).render.bind(core);
    for (let i = 0; i < 40; i++) { renderer._nodes.nodeFrame.update(); draw(f); await through(); }
    await send(url, `frame=${frame}&still=1`);
  }
  const p = app.session.sim.player, c = last.camera, { far, regions } = { far: core.farLand.reach, regions: core.terrain.regionCount };
  return { frame, cpu: +cpu.toFixed(1), eye: [c.x, c.y, c.z].map((v) => +v.toFixed(3)), look: [c.yaw / RAD, c.pitch / RAD].map((v) => +v.toFixed(2)), ground: p.ground, hour: +last.dayPhase.toFixed(5), regions, far, pipelines: core.device.pipelines(), stuff: core.styles.get("real")?.ground?.stuff?.arrived.size ?? null, ...(blows.length ? { said: blows.splice(0) } : {}) };
}

async function send(url, words) {
  const { width: w, height: h, texture } = core.styles.picture(); let body;
  if (device) {
    // One buffer for all pictures: three makes a new one for each and never gives it back.
    const wide = Math.ceil((w * 4) / 256) * 256; reader ??= device.createBuffer({ size: wide * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const e = device.createCommandEncoder(); e.copyTextureToBuffer({ texture: renderer.backend.get(texture).texture }, { buffer: reader, bytesPerRow: wide }, { width: w, height: h }); device.queue.submit([e.finish()]);
    await reader.mapAsync(GPUMapMode.READ); const raw = new Uint8Array(reader.getMappedRange());
    if (wide === w * 4) body = raw.slice(); else { body = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) body.set(raw.subarray(y * wide, y * wide + w * 4), y * w * 4); }
    reader.unmap();
  } else body = (await clock.meanwhile(() => core.readPicture())).data;
  await fetch(`${url}?${words}`, { method: "POST", mode: "no-cors", body: new Blob([body]) });
  if (++sent % 8 === 0) window.gc?.();
}
let sent = 0;
export const known = (key) => key in BLOCK;

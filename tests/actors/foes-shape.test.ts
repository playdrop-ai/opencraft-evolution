/** The two common dead in the Real look, on their real bodies: the head that is pressed into shape, how they carry themselves, and what a blow does to them. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView } from "../../src/contract";
import { itemModel } from "../../src/actors/items";
import { gaunt, press, shapeOf } from "../../src/actors/people/foes";
import { placeIn } from "../../src/actors/people/hold";
import type { PersonModel } from "../../src/actors/people/model";
import { Mover } from "../../src/actors/people/motion";
import { SOCKET, worldOf, writeSkin } from "../../src/actors/people/skin";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J } = kit.module, DEG = 180 / Math.PI;
const FILES = [["zombie", false], ["zombie", true], ["skeleton", false], ["skeleton", true]] as const;
type Attributes = Record<string, THREE.BufferAttribute>;

/**
 * What one sees looking at an eye through a window of four by three centimetres, a point every quarter of a millimetre: how many are
 * empty with head all around, and at how many the nearest thing turns its back. `yaw` and `pitch` say from where, in radians: 0 is straight ahead.
 */
function front(at: Attributes, index: ArrayLike<number>, e: { x: number; y: number; z: number }, yaw = 0, pitch = 0): { holes: number; back: number } {
  const S = 0.00025, [x0, x1, y0, y1] = [-0.02, 0.02, -0.016, 0.016], w = Math.round((x1 - x0) / S), h = Math.round((y1 - y0) / S), depth = new Float32Array(w * h).fill(-9), kind = new Uint8Array(w * h), o = at.position, [cy1, sy1, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const turned = new Float32Array(o.count * 3); for (let i = 0; i < o.count; i++) { if (o.getY(i) < 1.5) { turned[i * 3] = 9; continue; } const x = o.getX(i) - e.x, y = o.getY(i) - e.y, z = o.getZ(i) - e.z, ahead = x * sy1 + z * cy1; turned[i * 3] = x * cy1 - z * sy1; turned[i * 3 + 1] = y * cp - ahead * sp; turned[i * 3 + 2] = y * sp + ahead * cp; }
  const p = new THREE.BufferAttribute(turned, 3);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]], ax = p.getX(a), ay = p.getY(a), bx = p.getX(b), by = p.getY(b), cx = p.getX(c), cy = p.getY(c);
    if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(ay, by, cy) < y0 || Math.min(ay, by, cy) > y1) continue;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(area) < 1e-14) continue;
    for (let j = Math.max(0, Math.floor((Math.min(ay, by, cy) - y0) / S)); j < Math.min(h, (Math.max(ay, by, cy) - y0) / S); j++) for (let i = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / S)); i < Math.min(w, (Math.max(ax, bx, cx) - x0) / S); i++) {
      const x = x0 + (i + 0.5) * S, y = y0 + (j + 0.5) * S, u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, q = 1 - u - v; if (u < 0 || v < 0 || q < 0) continue;
      const z = u * p.getZ(a) + v * p.getZ(b) + q * p.getZ(c), n = j * w + i; if (z > depth[n]) { depth[n] = z; kind[n] = area > 0 ? 1 : 2; }
    }
  }
  // What is empty and hangs together with the rim of the window is the sky beside the head.
  const todo: number[] = []; for (let n = 0; n < w * h; n++) if (n < w || n >= w * (h - 1) || n % w === 0 || n % w === w - 1) todo.push(n);
  while (todo.length) { const n = todo.pop()!; if (kind[n]) continue; kind[n] = 3; if (n >= w) todo.push(n - w); if (n < w * (h - 1)) todo.push(n + w); if (n % w) todo.push(n - 1); if (n % w < w - 1) todo.push(n + 1); }
  const count = (k: number): number => kind.reduce((s, v) => s + (v === k ? 1 : 0), 0); return { holes: count(0), back: count(2) };
}

describe("the head", () => {
  it.each(FILES)("of the %s (phone: %s) is pressed without a fold, a tear or a new triangle, and nothing below it moves", async (body, small) => {
    const model = await modelFor(body, 5, small), { attributes: now, room } = shapeOf(model, body), was = model.mesh.attributes; let most = 0, moved = 0, below = 0;
    expect(room).toBeGreaterThan(0.25); expect(now.position.count).toBe(was.position.count); for (const k of ["uv", "color", "bones", "pull"]) expect(now[k]).toBe(was[k]);
    const spots = new Map<string, number>(); let torn = 0;
    for (let i = 0; i < was.position.count; i++) {
      const far = Math.hypot(now.position.getX(i) - was.position.getX(i), now.position.getY(i) - was.position.getY(i), now.position.getZ(i) - was.position.getZ(i)); most = Math.max(most, far); if (far > 0.001) moved++; if (was.position.getY(i) < 1.5) below = Math.max(below, far);
      expect(Math.hypot(now.normal.getX(i), now.normal.getY(i), now.normal.getZ(i))).toBeGreaterThan(0.97);
      // Corners that lay on one spot still do, or the skin would open along a seam of its picture.
      const key = `${was.position.getX(i)},${was.position.getY(i)},${was.position.getZ(i)}`, twin = spots.get(key); if (twin === undefined) spots.set(key, i); else torn = Math.max(torn, Math.hypot(now.position.getX(i) - now.position.getX(twin), now.position.getY(i) - now.position.getY(twin), now.position.getZ(i) - now.position.getZ(twin)));
    }
    expect(torn).toBeLessThan(1e-6); expect(below).toBeLessThan(1e-6); expect(most).toBeGreaterThan(0.002); expect(most).toBeLessThan(0.009); expect(moved).toBeGreaterThan(20);
    // The model itself is as it was: another look may borrow it.
    expect(shapeOf(model, body).attributes).toBe(now); expect(model.mesh.attributes.position).not.toBe(now.position);
  });
  it("of the zombie has its lids further apart, one eye wider than the other, and all between them comes along", () => {
    // Two rims four millimetres apart, and what lies between them, right before the ball.
    const gap = (s: number): number[] => [-0.002, -0.001, 0, 0.001, 0.002].map((y) => { const p: [number, number, number] = [s * 0.034, 1.62 + y, 0.108]; press(gaunt, p, [0, 0, 1]); return p[1]; }), right = gap(-1), left = gap(1), wide = (g: number[]): number => (g[4] - g[0]) / 0.004;
    expect(wide(left)).toBeGreaterThan(1.4); expect(wide(right)).toBeGreaterThan(wide(left) * 1.05); expect(wide(right)).toBeLessThan(2.2); for (const g of [left, right]) for (let i = 1; i < 5; i++) expect(g[i] - g[i - 1]).toBeGreaterThan(0.001);
  });
  it.each([false, true])("of the zombie shows no hole around its eyes from any side, near and far (phone: %s)", async (small) => {
    // From ahead, from both sides, from above, for a bent head is looked down on, and from below.
    const model = await modelFor("zombie", 5, small), { attributes: now } = shapeOf(model, "zombie"), was = model.mesh.attributes, views = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.45], [0, -0.35]] as const, all = 160 * 128;
    for (const x of [-0.034, 0.034]) for (const [name, index] of [["near", model.mesh.index.array], ["far", model.mesh.far.array]] as const) for (const [yaw, pitch] of views) {
      const eye = { x, y: 1.62, z: 0.098 }, before = front(was, index, eye, yaw, pitch), after = front(now, index, eye, yaw, pitch), where = `${name}, ${x}, from ${yaw} ${pitch}`; expect(after.holes, where).toBeLessThanOrEqual(before.holes + 4); expect(after.back - before.back, where).toBeLessThan(all * 0.01);
    }
  });
  it("of the skeleton has no nails, and of the zombie only the fingers have some", async () => {
    const [skull, zombie] = await Promise.all([modelFor("skeleton", 5), modelFor("zombie", 5)]); expect(shapeOf(skull, "skeleton").attributes.normal.array.every((v, i) => i % 4 !== 3 || v === 0)).toBe(true);
    const { position: p, normal: n } = shapeOf(zombie, "zombie").attributes, sides = { L: 0, R: 0 }; let nails = 0;
    for (let i = 0; i < p.count; i++) { const m = n.array[i * 4 + 3]; if (m > 0) { nails++; sides[p.getX(i) > 0 ? "L" : "R"]++; expect(Math.abs(p.getX(i)), "nothing before the thumbs").toBeGreaterThan(0.65); expect(n.getY(i)).toBeGreaterThan(0.2); } }
    expect(sides.L).toBeGreaterThan(20); expect(sides.R).toBeGreaterThan(20); expect(nails).toBeLessThan(p.count * 0.05);
  });
  it("turns a normal along with the surface it stands on", () => {
    const lump = [{ at: [0, 0, 0], size: [1, 1, 1], move: [0, 0, 0.3] }] as const, on = (x: number, y: number) => { const p: [number, number, number] = [x, y, 0], n: [number, number, number] = [0, 0, 1]; press(lump, p, n); return { p, n }; };
    const E = 1e-4, { p, n } = on(0.4, 0.2), a = on(0.4 + E, 0.2).p, b = on(0.4, 0.2 + E).p; expect((a[0] - p[0]) * n[0] + (a[1] - p[1]) * n[1] + (a[2] - p[2]) * n[2]).toBeCloseTo(0, 7); expect((b[0] - p[0]) * n[0] + (b[1] - p[1]) * n[1] + (b[2] - p[2]) * n[2]).toBeCloseTo(0, 7); expect(n[0]).toBeGreaterThan(0.1);
  });
});

/** How high the rules have the one of these tests at the moment. */
const stand = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 };
type Going = Partial<ActorView> & { /** A blow as the rules deal it: hurt, thrown a hop into the air, and shoved that fast to its left and ahead. */ shove?: readonly [left: number, ahead: number]; /** Frames over which a friend's machine sees it come in. */ over?: number };
/** Somebody of the dead who has stood or walked for a while. */
function one(model: PersonModel, kind: "zombie" | "skeleton", seed = 3): { mover: Mover; go: (a: Going, seconds: number, each?: (t: number) => void, dt?: number) => void } {
  const mover = new Mover(kit, model, kind, seed), base = { kind, held: kind === "skeleton" ? "bow" : null };
  mover.step(someone("idle", { ...base, actionTime: 0 }), 1);
  return { mover, go: ({ shove, over = 1, ...a }, seconds, each, dt = 1 / 60) => {
    let n = 0; for (let t = 0; t < seconds - 1e-9; t += dt) {
      const share = Math.min(1, ++n / over), left = shove ? Math.max(0, 1 - t / 0.23) * share : 0; stand.y = shove ? Math.max(0, 3.5 * t - 16 * t * t) : 0;
      mover.step(someone(a.action ?? "idle", { ...base, ...a, y: stand.y, vx: (a.vx ?? 0) + (shove?.[0] ?? 0) * left, vz: (a.vz ?? 0) + (shove?.[1] ?? 0) * left, actionTime: (a.actionTime ?? 0) + t, hurt: shove ? Math.max(0, 1 - t * 3) * share : a.hurt ? Math.max(0, a.hurt - t * 3) : 0 }), dt); each?.(t);
    } } };
}
const FRONT = [0, -4.4] as const, BEHIND = [0, 4.4] as const, SIDE = [4.4, 0] as const;
/** Where a joint is in the world and which way it looks. */
const spot = (m: Mover, joint: number): THREE.Vector3 => worldOf(m, stand, joint, new THREE.Vector3(), new THREE.Vector3());
const ahead = (m: Mover, joint: number): THREE.Vector3 => { const spin = new THREE.Quaternion(); worldOf(m, { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 }, joint, new THREE.Vector3(), new THREE.Vector3(), spin); return new THREE.Vector3(0, 0, 1).applyQuaternion(spin); };
/** Lowest and highest corner of the body as it is drawn. */
function reach(model: PersonModel, mover: Mover): { low: number; high: number } {
  const m = new Float32Array(model.bones.length * 12); writeSkin(m, 0, model, mover, stand); const { position: p, bones: b, pull: w } = model.mesh.attributes; let low = 9, high = -9;
  for (let i = 0; i < p.count; i += 11) { let y = 0, all = 0; for (let k = 0; k < 4; k++) { const s = w.getComponent(i, k), o = Math.round(b.getComponent(i, k) * 255) * 12 + 4; y += s * (m[o] * p.getX(i) + m[o + 1] * p.getY(i) + m[o + 2] * p.getZ(i) + m[o + 3]); all += s; } low = Math.min(low, y / all); high = Math.max(high, y / all); }
  return { low, high };
}

describe("the bearing", () => {
  it("of a zombie is bent, crooked and level-eyed: one hand far ahead, the other low and wide", async () => {
    const { mover, go } = one(await modelFor("zombie", 5), "zombie"); let looks = 0;
    go({}, 6, () => {
      const chest = ahead(mover, J.spine2), head = spot(mover, J.head), hips = spot(mover, J.hips), R = spot(mover, J.handR), L = spot(mover, J.handL), face = ahead(mover, J.head);
      expect(-chest.y).toBeGreaterThan(0.15); expect(head.z - hips.z).toBeGreaterThan(0.12); expect(R.z - hips.z).toBeGreaterThan(0.4); expect(R.y - L.y).toBeGreaterThan(0.05); expect(L.x - hips.x).toBeGreaterThan(hips.x - R.x);
      expect(Math.abs(Math.asin(face.y)) * DEG).toBeLessThan(16); expect(Math.abs(Math.atan2(face.x, face.z)) * DEG).toBeLessThan(14); looks++;
    });
    expect(looks).toBeGreaterThan(300); expect(mover.knuckle.R).toBeLessThan(0.5); expect(mover.grip.R).toBeGreaterThan(0.3);
  });
  it("of an archer lays the arrow on whoever is looked at, up and down as well, with the face behind it", async () => {
    const model = await modelFor("skeleton", 5), bow = itemModel("bow");
    for (const pitch of [-0.4, 0, 0.4]) {
      const { mover, go } = one(model, "skeleton"); go({ action: "shoot", draw: 1, pitch }, 1.2);
      const place = new THREE.Vector3(), spin = new THREE.Quaternion(); worldOf(mover, stand, J.handL, model.sockets.handL, place, spin);
      const at = placeIn({ place, spin: spin.multiply(SOCKET.L), zoom: 1 }, bow, "L"), way = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...at.spin)), string = worldOf(mover, stand, J.handR, model.sockets.handR, new THREE.Vector3()), line = place.clone().sub(string).normalize(), want = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
      expect(line.angleTo(want) * DEG, `hands at ${pitch}`).toBeLessThan(12); expect(way.angleTo(want) * DEG, `bow at ${pitch}`).toBeLessThan(16); expect(ahead(mover, J.head).angleTo(want) * DEG, `face at ${pitch}`).toBeLessThan(20);
      expect(place.distanceTo(string)).toBeGreaterThan(0.4); expect(Math.abs(string.y - spot(mover, J.head).y)).toBeLessThan(0.2);
    }
  });
  it.each(["zombie", "skeleton"] as const)("of a %s keeps the soles on the ground and the head under a roof of two blocks, whatever it does", async (kind) => {
    const model = await modelFor(kind, 5), { mover, go } = one(model, kind), deeds: [Going, number][] = [[{}, 1], [{ action: "walk", vz: 1.4 }, 1], [{ action: kind === "zombie" ? "strike" : "shoot", shove: FRONT }, 0.36], [{ action: "run", vz: 3.4 }, 0.8], [{ shove: FRONT }, 0.6], [{ shove: SIDE }, 0.6], [{ shove: BEHIND }, 0.6]];
    for (const [a, seconds] of deeds) { let n = 0; go(a, seconds, (t) => { if (n++ % 4) return; const { low, high } = reach(model, mover); expect(low, `${a.action} at ${t}`).toBeGreaterThan(-0.12); /* A runner leaves the ground between two steps. */ expect(low, `${a.action} at ${t}`).toBeLessThan(a.action === "run" ? 0.22 : 0.12); expect(high, `${a.action} at ${t}`).toBeLessThan(2.05); }); }
  });
  it("goes from one deed into the next without a jump, and the blow still lands when it always did", async () => {
    const { mover, go } = one(await modelFor("zombie", 5), "zombie"); let was = [spot(mover, J.handR), spot(mover, J.handL), spot(mover, J.head)], fast = 0; const lands: [number, number][] = [];
    const watch = (t: number, strikes: boolean): void => { const now = [spot(mover, J.handR), spot(mover, J.handL), spot(mover, J.head)]; now.forEach((p, i) => (fast = Math.max(fast, p.distanceTo(was[i])))); was = now; if (strikes) lands.push([t, now[0].y]); };
    go({}, 1, (t) => watch(t, false)); go({ action: "strike" }, 0.35, (t) => watch(t, true)); go({}, 0.6, (t) => watch(t, false));
    expect(fast).toBeLessThan(0.2); const top = Math.max(...lands.map(([, y]) => y)), down = lands.find(([t, y]) => t > 0.1 && y < top - 0.3)!; expect(top).toBeGreaterThan(1.45); expect(down[0]).toBeGreaterThan(0.12); expect(down[0]).toBeLessThan(0.26);
  });
});

describe("a blow", () => {
  it.each(["zombie", "skeleton"] as const)("throws the chest of a %s back and the head after it, bends the knees, and leaves the standing foot where it was", async (kind) => {
    const { mover, go } = one(await modelFor(kind, 5), kind); go({}, 1);
    const lean = (j: number): number => Math.asin(ahead(mover, j).y) * DEG, feet = [spot(mover, J.footL), spot(mover, J.footR)], hips = spot(mover, J.hips).y, chest = lean(J.spine2), head = lean(J.head); const backs: number[] = [], nods: number[] = [], drop: number[] = [], slid = [0, 0]; let lifted = 0;
    // The rules lift it a hand's breadth off the ground meanwhile. What is drawn stays down.
    go({ shove: FRONT }, 1, () => { backs.push(lean(J.spine2) - chest); nods.push(lean(J.head) - head); drop.push(hips - spot(mover, J.hips).y); [J.footL, J.footR].forEach((j, i) => { const p = spot(mover, j); slid[i] = Math.max(slid[i], Math.hypot(p.x - feet[i].x, p.z - feet[i].z)); lifted = Math.max(lifted, Math.abs(p.y - feet[i].y)); }); });
    const top = backs.indexOf(Math.max(...backs)); expect(backs[top]).toBeGreaterThan(8); expect(backs[top]).toBeLessThan(24); expect(top / 60).toBeLessThan(0.14); expect(Math.max(...drop)).toBeGreaterThan(0.02); expect(Math.max(...drop)).toBeLessThan(0.12);
    // The head is heavy: it goes last, and further.
    expect(nods.indexOf(Math.max(...nods))).toBeGreaterThan(top); expect(Math.max(...nods)).toBeLessThan(40);
    expect(Math.min(...slid)).toBeLessThan(0.03); expect(Math.max(...slid)).toBeGreaterThan(0.05); expect(Math.max(...slid)).toBeLessThan(0.2); expect(lifted).toBeLessThan(0.07);
    // A second later only the slow sway of its bearing is left, some degrees either way.
    expect(Math.abs(backs.at(-1)!)).toBeLessThan(5); expect(mover.tilt.x).toBeCloseTo(0, 6);
  });
  it("is the same on a slow machine, gives way to the next one, and never adds up to a broken neck", async () => {
    const model = await modelFor("zombie", 5), run = (dt: number): number => { const { mover, go } = one(model, "zombie"); go({}, 0.5, undefined, dt); let top = 0; const rest = ahead(mover, J.spine2).y; go({ shove: FRONT }, 0.4, () => (top = Math.max(top, ahead(mover, J.spine2).y - rest)), dt); return Math.asin(top) * DEG; };
    expect(Math.abs(run(1 / 120) - run(1 / 25))).toBeLessThan(3);
    const { mover, go } = one(model, "zombie"); let most = 0; for (let i = 0; i < 8; i++) go({ shove: FRONT }, 0.12, () => (most = Math.max(most, Math.asin(ahead(mover, J.head).y) * DEG))); expect(most).toBeLessThan(55);
  });
  it("throws it where it was pushed: forward from behind, over to the side from the side, and as one blow when it comes in over several frames", async () => {
    const model = await modelFor("zombie", 5), after = (g: Going): { back: number; left: number } => { const { mover, go } = one(model, "zombie"); go({}, 0.5); const rest = ahead(mover, J.spine2).y, was = spot(mover, J.head).x - spot(mover, J.hips).x; let back = 0, left = 0; go(g, 0.2, () => { const b = Math.asin(ahead(mover, J.spine2).y - rest) * DEG, l = spot(mover, J.head).x - spot(mover, J.hips).x - was; if (Math.abs(b) > Math.abs(back)) back = b; if (Math.abs(l) > Math.abs(left)) left = l; }); return { back, left }; };
    const front = after({ shove: FRONT }), behind = after({ shove: BEHIND }), side = after({ shove: SIDE }), slow = after({ shove: FRONT, over: 4 }); expect(front.back).toBeGreaterThan(8); expect(behind.back).toBeLessThan(-6); expect(side.left).toBeGreaterThan(0.04); expect(Math.abs(side.back)).toBeLessThan(6);
    expect(slow.back).toBeGreaterThan(front.back * 0.5); expect(slow.back).toBeLessThan(front.back * 1.3);
  });
  it("is only a wince when nothing pushed: fire and thorns hurt twice a second", async () => {
    const { mover, go } = one(await modelFor("zombie", 5), "zombie"); go({ action: "walk", vz: 1.4 }, 1); const rest = ahead(mover, J.spine2).y; let most = 0, least = 9; for (let i = 0; i < 4; i++) go({ action: "walk", vz: 1.4, hurt: 1 }, 0.5, () => { most = Math.max(most, Math.abs(Math.asin(ahead(mover, J.spine2).y - rest)) * DEG); least = Math.min(least, mover.animator.strideWeight); }); expect(most).toBeLessThan(9); expect(least).toBeGreaterThan(0.95);
  });
  describe("as it really comes in", () => {
    /** Leans of the chest from how it was before, in degrees, back above 0, and the lowest height of a foot against the ground under it, while `path` says what is shown of it. */
    const show = async (path: (t: number) => Partial<ActorView>, seconds: number, before: Partial<ActorView> = {}): Promise<{ back: number; ahead: number; late: number; sunk: number }> => {
      const m = new Mover(kit, await modelFor("zombie", 5), "zombie", 3), dt = 1 / 60, base = { kind: "zombie" as const, held: null, yaw: 0 }, lean = (): number => Math.asin(ahead(m, J.spine2).y) * DEG;
      m.step(someone("walk", { ...base, ...before }), 1); for (let i = 0; i < 30; i++) m.step(someone("walk", { ...base, ...before }), dt);
      const rest = lean(), out = { back: 0, ahead: 0, late: 0, sunk: 0 };
      for (let t = 0; t < seconds; t += dt) { m.step(someone("walk", { ...base, ...before, ...path(t) }), dt); const d = lean() - rest; out.back = Math.max(out.back, d); out.ahead = Math.min(out.ahead, d); if (t > 0.9) out.late = Math.max(out.late, Math.abs(d)); out.sunk = Math.min(out.sunk, m.lift); }
      return out;
    };
    // At yaw 0 it looks along -Z: a blow from ahead pushes it to +Z. Legs win or lose 26 metres a second in a second.
    const fades = (t: number): number => Math.max(0, 4.4 - 26 * t), hurt = (t: number): number => Math.max(0, 1 - 3 * t);
    it("an arrow, whose shove is blended in over the next three frames, throws it like a sword", async () => {
      const sword = await show((t) => ({ hurt: hurt(t), vz: fades(t) }), 0.4), arrow = await show((t) => ({ hurt: hurt(t), vz: fades(t) * Math.min(1, 0.1 + t * 20) }), 0.4); expect(sword.back).toBeGreaterThan(8); expect(arrow.back).toBeGreaterThan(sword.back * 0.65); expect(arrow.back).toBeLessThan(sword.back * 1.25);
    });
    it("a friend's machine shows the shove a sixth of a second after the wound, and it still counts", async () => {
      const sword = await show((t) => ({ hurt: hurt(t), vz: fades(t) }), 0.4), late = await show((t) => ({ hurt: hurt(t), vz: t < 0.16 ? 0 : fades(t - 0.16) * Math.min(1, (t - 0.15) * 20) }), 0.6); expect(late.back).toBeGreaterThan(sword.back * 0.5);
    });
    it("who burns after a blow only winces, also when it turns and stops meanwhile", async () => {
      const burns = (t: number): number => Math.max(hurt(t), t > 0.5 ? 1 - 3 * ((t - 0.5) % 0.5) : 0), walks = (t: number): Partial<ActorView> => ({ hurt: Math.max(0, burns(t)), vz: t < 0.3 ? -2.7 + fades(t) : t < 1 ? -2.7 : Math.min(0, -2.7 + 26 * (t - 1)), vx: t > 1.6 ? Math.min(2.7, 26 * (t - 1.6)) : 0 });
      const one = await show(walks, 2.6, { vz: -2.7 }); expect(one.back).toBeGreaterThan(8); expect(one.late).toBeLessThan(9);
    });
    it("who burns and runs into a wall is not thrown back by the wall", async () => {
      const wall = await show((t) => ({ hurt: hurt(t), vz: t < 0.05 ? -2.7 : 0 }), 0.5, { vz: -2.7 }), free = await show((t) => ({ hurt: hurt(t), vz: Math.min(0, -2.7 + Math.max(0, t - 0.05) * 26) }), 0.5, { vz: -2.7 }); expect(wall.back).toBeLessThan(free.back + 1.5);
    });
    it("who is struck on the way up a ledge stands on it afterwards, not in it", async () => {
      const up = (t: number): number => Math.min(1, 0.7 + 7.6 * t - 12 * t * t), climb = await show((t) => ({ y: t < 0.1 ? 7 * t : up(t - 0.1), hurt: t < 0.1 ? 0 : hurt(t - 0.1), vz: t < 0.1 ? -1 : -fades(t - 0.1) }), 0.7, { vz: -1 }); expect(climb.sunk).toBeGreaterThan(-0.01);
      const hop = await show((t) => ({ y: Math.max(0, 3.5 * t - 12 * t * t), hurt: hurt(t), vz: fades(t) }), 0.7); expect(hop.sunk).toBeLessThan(-0.12);
    });
  });
  it("lets the fingers close and open, they never snap", async () => {
    const { mover, go } = one(await modelFor("skeleton", 5), "skeleton"); let was = mover.knuckle.R, jump = 0; const watch = (): void => { jump = Math.max(jump, Math.abs(mover.knuckle.R - was)); was = mover.knuckle.R; };
    go({}, 0.5, watch); go({ action: "shoot", draw: 1 }, 0.6, watch); expect(mover.knuckle.R).toBe(1); go({}, 0.6, watch); expect(mover.knuckle.R).toBeLessThan(0.32); expect(jump).toBeLessThan(0.2);
  });
  it.each(["zombie", "skeleton"] as const)("that kills a %s leaves its death to the shared deed from the first frame on, and draws it no lower", async (kind) => {
    const model = await modelFor(kind, 5), { mover, go } = one(model, kind), plain = one(model, kind); plain.mover.real = false; for (const m of [go, plain.go]) { m({}, 1); m({ shove: FRONT }, 0.1); }
    const deed = (m: Mover): string => (m.animator as unknown as { action: { id: string } }).action.id, lifts: number[] = [], others: number[] = [];
    go({ action: "die", hurt: 0.8 }, 0.7, () => { expect(deed(mover)).toBe("fallen"); lifts.push(mover.lift); }); plain.go({ action: "die", hurt: 0.8 }, 0.7, () => others.push(plain.mover.lift)); lifts.forEach((v, i) => expect(v).toBeCloseTo(others[i], 1)); expect(ahead(mover, J.spine2).angleTo(ahead(plain.mover, J.spine2)) * DEG).toBeLessThan(2);
  });
  it("is not played again for whoever comes into view while it is still red from one", async () => {
    const model = await modelFor("zombie", 5), lean = (hurt: number): number[] => { const m = new Mover(kit, model, "zombie", 3), out: number[] = []; for (let i = 0; i < 20; i++) { m.step(someone("walk", { kind: "zombie", held: null, vz: -3, hurt: Math.max(0, hurt - i / 20) }), i ? 1 / 60 : 1); out.push(Math.asin(ahead(m, J.spine2).y) * DEG); } return out; };
    const calm = lean(0); lean(0.9).forEach((v, i) => expect(v).toBeCloseTo(calm[i], 6));
  });
  it("and the bearing are those of everybody where the same body is lent to another look", async () => {
    const { mover, go } = one(await modelFor("zombie", 5), "zombie"), deed = (): string => (mover.animator as unknown as { action: { id: string } }).action.id; go({}, 0.3); expect(deed()).toBe("stalk"); expect(mover.knuckle.R).toBeLessThan(0.5);
    mover.real = false; go({}, 0.3); expect(deed()).not.toBe("stalk"); expect(mover.knuckle).toEqual({ L: 1, R: 1 }); let tipped = 0; go({ hurt: 1 }, 0.3, () => (tipped = Math.max(tipped, Math.abs(mover.tilt.x)))); expect(tipped).toBeGreaterThan(0.1);
  });
  it("does not make it run backwards: a shove is no step", async () => {
    const { mover, go } = one(await modelFor("zombie", 5), "zombie"); go({ action: "walk", vz: 1.4 }, 1); let runs = 0; go({ action: "walk", vz: 1.4, shove: [0, -7.4] }, 0.2, () => (runs = Math.max(runs, mover.animator.runWeight))); expect(runs).toBeLessThan(0.05);
  });
  it("still tips the bodies of the other looks as before, and nobody but these two has a claw", async () => {
    const [toon, player, real] = await Promise.all([modelFor("zombie", 4), modelFor("player", 5), modelFor("zombie", 5)]), old = one(toon, "zombie"); let tipped = 0; old.go({ hurt: 1 }, 0.3, () => (tipped = Math.max(tipped, Math.abs(old.mover.tilt.x)))); expect(tipped).toBeGreaterThan(0.1); expect(old.mover.knuckle).toEqual({ L: 1, R: 1 }); expect(old.mover.grip.R).toBeCloseTo(0.42, 2);
    const p = new Mover(kit, player, null, 3); for (let i = 0; i < 20; i++) p.step(someone("idle"), 1 / 30); expect(p.knuckle).toEqual({ L: 1, R: 1 }); expect(p.grip.R).toBeCloseTo(0.3, 2);
    // Whoever falls, falls as ever.
    const a = one(real, "zombie"); a.go({ action: "die" }, 0.8); expect(a.mover.knuckle).toEqual({ L: 1, R: 1 }); expect(a.mover.tilt.x).toBeGreaterThan(0.6);
  });
});

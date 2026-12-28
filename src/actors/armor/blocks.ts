/** Armor of the Voxel look: the same pieces out of blocks with cut edges, laid around the body in bands. */
import { add, mix, PLATE, STRAP, Suit, TRIM, type Axis, type V3, type Weigh } from "./smith";
import { pointsOf, slices, type Figure, type Slice } from "./measure";

const UP: V3 = [0, 1, 0], FRONT: V3 = [0, 0, 1], LEFT: V3 = [1, 0, 0];
const all = (bone: string): Weigh => () => [[bone, 1]];
type Side = "front" | "back" | "left" | "right";
const ROUND: readonly Side[] = ["front", "back", "left", "right"];

export function* blockSuit(suit: Suit, b: Figure): Generator<void> {
  const J = b.at; let count = 0;
  const block = (mid: V3, half: V3, weigh: Weigh, sub = PLATE, frame?: readonly [V3, V3, V3]): void => { suit.tint = (count++ * 0.618) % 1; suit.block(mid, half, weigh, sub, 0.006, frame); };
  /** Plates around a limb between two places on it. `more` lays them further out, `short` leaves room at the corners. */
  const band = (on: Axis, at: (t: number) => Slice, t0: number, t1: number, weigh: Weigh, { sides = ROUND, thick = 0.011, more = 0, sub = PLATE, wide = 1 }: { sides?: readonly Side[]; thick?: number; more?: number; sub?: number; wide?: number } = {}): void => {
    const m = (t0 + t1) / 2, a = at(t0), c = at(t1), e = at(m), s: Slice = { mu: e.mu, mv: e.mv, hu: Math.max(a.hu, c.hu, e.hu) + more, hv: Math.max(a.hv, c.hv, e.hv) + more }, o = add(add(add(on.o, on.a, m), on.u, s.mu), on.v, s.mv), tall = (t1 - t0) / 2;
    for (const side of sides) {
      const f = side === "front" ? 1 : side === "back" ? -1 : 0, l = side === "left" ? 1 : -1;
      if (f) block(add(o, on.u, f * (s.hu + thick)), [(s.hv + thick * 0.9) * wide, tall, thick], weigh, sub, [on.v, on.a, on.u]);
      else block(add(o, on.v, l * (s.hv + thick)), [thick, tall, (s.hu + thick * 0.4) * wide], weigh, sub, [on.v, on.a, on.u]);
    }
  };
  const hips = J("hips"), spine2 = J("spine2"), neck = J("neck"), arm = J("armL"), waist = mix(hips[1], spine2[1], 0.45), broad = arm[0], pit = arm[1] - 0.085;
  const trunk: Axis = { o: [0, 0, 0], a: UP, u: FRONT, v: LEFT }, skin = pointsOf(b, ["hips", "spine", "spine1", "spine2", "shoulderL", "shoulderR"]).filter((p) => Math.abs(p[0]) < broad);
  const girth = slices(skin, trunk, hips[1] - 0.1, neck[1], { hu: 0.095, hv: 0.135, most: 1.7 }, 14), chest = all("spine2"), belly: Weigh = () => [["spine1", 0.5], ["spine", 0.5]], loin: Weigh = () => [["hips", 0.8], ["spine", 0.2]];

  // --- trunk -------------------------------------------------------------------------------------------------------
  suit.piece = 1;
  const breast = mix(waist, pit, 0.42);
  band(trunk, girth, waist - 0.075, waist - 0.005, belly, { more: 0.002 });
  band(trunk, girth, waist, breast, chest, { more: 0.006, thick: 0.013 });
  band(trunk, girth, breast + 0.002, pit, chest, { more: 0.012, thick: 0.015 });
  band(trunk, girth, pit + 0.002, arm[1] - 0.012, chest, { sides: ["front", "back"], more: 0.01, thick: 0.014, wide: 0.84 });
  const s = girth(breast), deep = s.hu + s.mu;
  if (!suit.coarse) {
    block([0, mix(breast, pit, 0.5), deep + 0.045], [0.018, (pit - breast) / 2 + 0.012, 0.008], chest, TRIM);
    for (const x of [-1, 1]) block([x * s.hv * 0.56, arm[1] - 0.028, deep + 0.034], [0.017, 0.017, 0.007], chest, TRIM);
  }
  const top = girth(neck[1] - 0.03), high = Math.max(neck[1] - 0.005, arm[1] + 0.05), wide = 0.085;
  for (const [x, z, hx, hz] of [[0, top.mu + 0.086, wide + 0.018, 0.014], [0, top.mu - 0.086, wide + 0.018, 0.014], [wide + 0.008, top.mu, 0.014, 0.074], [-wide - 0.008, top.mu, 0.014, 0.074]]) block([x, high, z], [hx, 0.027, hz], chest, TRIM);
  for (const side of ["L", "R"] as const) { yield; limb(side, side === "L" ? 1 : -1); }
  yield;

  // --- belt and skirt ----------------------------------------------------------------------------------------------
  suit.piece = 2;
  band(trunk, girth, hips[1] + 0.055, hips[1] + 0.09, loin, { sub: STRAP, more: 0.001 });
  const b0 = girth(hips[1] + 0.07); if (!suit.coarse) block([0, hips[1] + 0.072, b0.mu + b0.hu + 0.027], [0.026, 0.024, 0.007], loin, TRIM);
  const seat = slices(pointsOf(b, ["hips", "upLegL", "upLegR"]), trunk, hips[1] - 0.12, hips[1] + 0.06, { hu: 0.1, hv: 0.15, most: 1.6 }, 5), q = seat(hips[1] - 0.03);
  for (const x of [1, -1]) {
    const sway: Weigh = () => [["hips", 0.5], [x > 0 ? "upLegL" : "upLegR", 0.5]];
    for (const z of [1, -1]) block([x * (q.hv * 0.5 + 0.006), hips[1] - 0.018, q.mu + z * (q.hu + 0.016)], [q.hv * 0.47, 0.07, 0.011], sway);
    block([x * (q.hv + 0.012), hips[1] - 0.004, q.mu], [0.011, 0.058, q.hu * 0.8], sway);
  }

  function limb(side: "L" | "R", w: 1 | -1): void {
    const out: V3 = [w, 0, 0], shoulder = J(`arm${side}`), elbow = J(`forearm${side}`), hand = J(`hand${side}`), hung = all(`arm${side}`);
    // Angle 0 is up at rest, which is outward once the arm hangs down.
    const upper: Axis = { o: shoulder, a: out, u: UP, v: [0, 0, 1] }, span = Math.abs(elbow[0] - shoulder[0]), sleeve = slices(pointsOf(b, [`arm${side}`, `shoulder${side}`]).filter((p) => (p[0] - shoulder[0]) * w > -0.02), upper, 0, span, { hu: 0.05, hv: 0.052, most: 1.7 }), r = sleeve(0.04);
    suit.piece = 1;
    const mid = add(add(shoulder, UP, r.mu), [0, 0, 1], r.mv), S = r.hu + 0.016, D = r.hv + 0.02;
    block(add(add(mid, UP, S), out, 0.012), [0.074, 0.016, D + 0.012], hung);                                   // outer side
    block(add(add(mid, UP, 0.012), out, -0.052), [0.015, S + 0.002, D + 0.004], hung);                          // on top of the shoulder
    for (const z of [1, -1]) block(add(add(mid, [0, 0, z], D), UP, 0.012), [0.056, S * 0.72, 0.012], hung);
    if (!suit.coarse) block(add(add(mid, UP, S + 0.012), out, 0.05), [0.02, 0.011, D * 0.92], hung, TRIM);
    const t = span * 0.33 + 0.02; block(add(add(mid, UP, S - 0.012), out, t + 0.026), [0.034, 0.012, D * 0.92], hung); for (const z of [1, -1]) block(add(add(mid, [0, 0, z], D - 0.01), out, t + 0.024), [0.03, S * 0.62, 0.01], hung);
    const fore: Axis = { o: elbow, a: out, u: UP, v: [0, 0, 1] }, long = Math.abs(hand[0] - elbow[0]), cuff = slices(pointsOf(b, [`forearm${side}`]), fore, 0, long, { hu: 0.036, hv: 0.038, most: 1.8 }), lower = all(`forearm${side}`);
    band(fore, cuff, long * 0.3, long * 0.62, lower, { more: 0.002 }); band(fore, cuff, long * 0.64, long * 0.86, lower, { more: -0.001, thick: 0.009, sub: TRIM });

    suit.piece = 2;
    const hip = J(`upLeg${side}`), knee = J(`leg${side}`), foot = J(`foot${side}`), high = all(`upLeg${side}`), down: V3 = [0, -1, 0];
    const thigh: Axis = { o: hip, a: down, u: FRONT, v: [w, 0, 0] }, tall = hip[1] - knee[1], meat = slices(pointsOf(b, [`upLeg${side}`]), thigh, 0, tall, { hu: 0.062, hv: 0.062, most: 1.7 }), three: Side[] = ["front", "back", "left"];
    band(thigh, meat, tall * 0.2, tall * 0.52, high, { sides: three, more: 0.004 }); band(thigh, meat, tall * 0.53, tall * 0.84, high, { sides: three, more: 0.001, thick: 0.01 });
    const calf: Axis = { o: knee, a: down, u: FRONT, v: [w, 0, 0] }, drop = knee[1] - foot[1], shin = slices(pointsOf(b, [`leg${side}`]), calf, 0, drop, { hu: 0.05, hv: 0.05, most: 1.7 }), k = shin(0.02), joint: Weigh = () => [[`upLeg${side}`, 0.5], [`leg${side}`, 0.5]];
    block(add(add(knee, FRONT, k.mu + k.hu + 0.016), [w, 0, 0], k.mv), [k.hv * 0.8, 0.045, 0.018], joint, TRIM);

    suit.piece = 3;
    const boot = all(`leg${side}`), sole = all(`foot${side}`); band(calf, shin, drop * 0.3, drop * 0.62, boot, { more: 0.004 }); band(calf, shin, drop * 0.63, drop * 0.95, boot, { more: 0.001, thick: 0.01 });
    if (!suit.coarse) band(calf, shin, drop * 0.24, drop * 0.3, boot, { more: 0.008, thick: 0.01, sub: TRIM });
    const toes = pointsOf(b, [`foot${side}`]); if (toes.length < 8) return;
    const zs = toes.map((p) => p[2]), z0 = Math.min(...zs), z1 = Math.max(...zs), tread: Axis = { o: [foot[0], 0, 0], a: FRONT, u: UP, v: [w, 0, 0] }, last = slices(toes, tread, z0, z1, { hu: 0.035, hv: 0.045, most: 1.8 }, 6);
    const c = mix(z0, z1, 0.42), e = mix(z0, z1, 0.72); band(tread, last, z0 + 0.004, c, sole, { sides: ["left", "right"], thick: 0.008 }); band(tread, last, c, e, sole, { sides: ["front", "left", "right"], thick: 0.009 }); band(tread, last, e + 0.002, z1 - 0.004, sole, { sides: ["front", "left", "right"], thick: 0.01, more: 0.002 });
    const h = last(z0 + 0.03); block([foot[0] + w * h.mv, Math.max(h.hu + 0.006, h.mu), z0 - 0.008], [h.hv + 0.01, h.hu, 0.01], sole);
    const f = last(z1 - 0.02); block([foot[0] + w * f.mv, Math.max(f.hu + 0.006, f.mu), z1 + 0.008], [f.hv + 0.012, f.hu + 0.004, 0.012], sole, TRIM);
  }

  // --- helmet ------------------------------------------------------------------------------------------------------
  suit.piece = 0;
  const points = pointsOf(b, ["head"]), rigid = all("head"), brow = b.eye[1] + 0.045, crown = points.filter((p) => p[1] > brow), xs = crown.map((p) => p[0]), z = crown.map((p) => p[2]), peak = Math.max(...crown.map((p) => p[1])) - 0.012;
  const hx = Math.max(0.11, Math.max(...xs.map(Math.abs)) * 0.9) + 0.004, zb = Math.min(...z), zf = Math.max(...z), hz = Math.max(0.11, (zf - zb) / 2 * 0.92) + 0.004, zm = (zf + zb) / 2, th = 0.013, chin = b.eye[1] - 0.1, nape = b.eye[1] - 0.09, H = (y0: number, y1: number): [number, number] => [(y0 + y1) / 2, (y1 - y0) / 2];
  const ring = (y0: number, y1: number, cut: number, sub = PLATE, more = 0): void => { const [m, h] = H(y0, y1), t = th + more; for (const f of [1, -1]) block([0, m, zm + f * (hz + th - cut + more * 0.5)], [hx + t * 1.6 - cut, h, t], rigid, sub); for (const f of [1, -1]) block([f * (hx + th - cut + more * 0.5), m, zm], [t, h, hz - cut + t * 0.6], rigid, sub); };
  ring(brow, brow + 0.034, 0, TRIM, 0.005); ring(brow + 0.035, mix(brow, peak, 0.7), 0);
  // The crown steps in twice.
  const y1 = mix(brow, peak, 0.7), y2 = peak + 0.012; block([0, y1 + 0.02, zm], [hx - 0.004, 0.02, hz - 0.004], rigid); block([0, Math.max(y1 + 0.045, y2), zm], [hx * 0.74, 0.016, hz * 0.76], rigid);
  if (!suit.coarse) block([0, Math.max(y1 + 0.052, y2 + 0.012), zm - 0.01], [0.015, 0.021, hz * 0.94], rigid, TRIM);
  // Cheeks and neck.
  for (const f of [1, -1]) { const [m, h] = H(chin, brow - 0.001), [n, g] = H(nape, brow - 0.001); block([f * (hx + th), n, zm - hz * 0.42], [th, g, hz * 0.62], rigid); block([f * (hx + th + 0.002), m, zm + hz * 0.62], [th, h, hz * 0.34], rigid); }
  { const [m, h] = H(nape, brow - 0.001); block([0, m, zm - hz - th], [hx + th * 1.4, h, th], rigid); block([0, nape - 0.012, zm - hz - th - 0.012], [hx + th, 0.016, th + 0.012], rigid, TRIM); }
}

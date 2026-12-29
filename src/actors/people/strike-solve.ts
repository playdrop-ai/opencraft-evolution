/**
 * The arm of a blow, by geometry alone: a shoulder, a point to hit and an edge. Everything happens in one plane through the shoulder and
 * the point, which leans to the right as the tool wants it, so the edge leads all the way. Metres in the space of the body, +Z ahead, +X
 * to its left. No bone is ever longer than it is, no elbow goes straight and no wrist folds: what is too far away stays too far away.
 */
import * as THREE from "three/webgpu";
import type { Edge } from "./strike-edge";

const RAD = Math.PI / 180;
/** An arm opens so far: this share of its length leaves the elbow bent by some twenty degrees. */
export const STRETCH = 0.985;
/** The hand turns so far from the line of the forearm, in degrees. Beyond `EASY` it is a strain. */
export const WRIST = 60; const EASY = 38;
/** The tool against the line to the target, in degrees: 0 points at it, 90 lies across it. */
const FLAT = 8, STEEP = 128;

export interface Arm {
  /** Lengths of the two bones, or of the whole stiff arm of a classic body with a fist at its end. */ upper: number; fore: number; stiff: boolean;
  /** From the wrist to the middle of the grip, in the axes of the hand joint. */ palm: THREE.Vector3;
}
/** A solved blow: the plane, and arm and tool in it. Angles in radians from the line to the target, upward. */
export interface Blow {
  ahead: THREE.Vector3; up: THREE.Vector3; side: THREE.Vector3;
  /** The fist about the shoulder, how far it is from it, and the haft. */ turn: number; far: number; haft: number;
  /** Which part of the edge lands. */ at: number;
  /** Angle of the line over the horizon. */ rise: number;
  /** Metres by which the edge stays short of the point. */ short: number;
}
export const newBlow = (): Blow => ({ ahead: new THREE.Vector3(), up: new THREE.Vector3(), side: new THREE.Vector3(), turn: 0, far: 0, haft: 0, at: 0, rise: 0, short: 0 });

const SOCKET_BACK = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const u = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3(), w = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), line = new THREE.Vector3(), pole = new THREE.Vector3(), elbow = new THREE.Vector3(), heading = new THREE.Vector3(), goal = new THREE.Vector3();

/** How the hand joint is turned when the haft stands at `haft` in the plane of the blow. The edge looks where the tool goes. */
export function handAt(b: Blow, haft: number, out: THREE.Quaternion): THREE.Quaternion {
  u.copy(b.ahead).multiplyScalar(Math.cos(haft)).addScaledVector(b.up, Math.sin(haft));
  f.copy(b.ahead).multiplyScalar(Math.sin(haft)).addScaledVector(b.up, -Math.cos(haft));
  return out.setFromRotationMatrix(m.makeBasis(n.crossVectors(u, f), f.negate(), u)).multiply(SOCKET_BACK);
}
/** The farthest point an edge comes to, from the shoulder, with the arm open by `open` and the wrist turned by `bent` degrees. */
export function reachOf(arm: Arm, e: Edge, at: number, open: number, bent: number): number {
  const long = (arm.upper + arm.fore) * open, out = (arm.stiff ? 0 : -arm.palm.x) + e.out, along = (arm.stiff ? 0 : arm.palm.z) + at, s = bent * RAD;
  return Math.sqrt(long * long + out * out + along * along + 2 * long * (out * Math.cos(s) + along * Math.sin(s)));
}
/** The edge is in line with the arm there, if the wrist can bring it. */
const farthest = (arm: Arm, e: Edge): number => reachOf(arm, e, e.high, arm.stiff ? 1 : STRETCH * 0.995, Math.min(WRIST - 12, Math.atan2(e.high, e.out) / RAD));
/** Where a blow feels right: the elbow a little bent, the middle of the blade on the target. */
export const handy = (arm: Arm, e: Edge): number => Math.min(farthest(arm, e) * 0.95, reachOf(arm, e, e.low + (e.high - e.low) * 0.6, arm.stiff ? 1 : 0.86, 28));

/** What a way to hold the tool costs. The edge is on the point in all of them. */
function strain(b: Blow, arm: Arm, e: Edge, from: THREE.Vector3, haft: number, at: number, elbowTo: THREE.Vector3): number {
  handAt(b, haft, q);
  // `u` is the haft now and `f` the back of the edge.
  p.copy(goal).addScaledVector(u, -at).addScaledVector(f, e.out);
  const across = 1 - Math.sin(haft), middle = at - (e.low + (e.high - e.low) * 0.6);
  let cost = 0.5 * across * across + 1.6 * middle * middle;
  if (arm.stiff) { const miss = p.distanceTo(from) - arm.fore - arm.upper; return cost * 0.4 + 900 * miss * miss; }
  w.copy(arm.palm).applyQuaternion(q); w.subVectors(p, w).sub(from);
  const d = w.length(), whole = arm.upper + arm.fore, open = d / whole; line.copy(w).divideScalar(Math.max(1e-5, d));
  cost += 3 * (open - 0.86) * (open - 0.86);
  if (open > STRETCH) cost += 4000 * (open - STRETCH) * (open - STRETCH) + 40 * (open - STRETCH);
  if (open < 0.42) cost += 60 * (0.42 - open) * (0.42 - open);
  // The elbow, as the solver of the kit will put it, and the forearm from there.
  const l = Math.min(d, whole * 0.9995), cos = Math.max(-1, Math.min(1, (arm.upper * arm.upper + l * l - arm.fore * arm.fore) / (2 * arm.upper * l)));
  pole.copy(elbowTo).addScaledVector(line, -elbowTo.dot(line)).normalize();
  elbow.copy(line).multiplyScalar(cos * arm.upper).addScaledVector(pole, Math.sqrt(1 - cos * cos) * arm.upper);
  const bent = Math.acos(Math.max(-1, Math.min(1, -w.sub(elbow).normalize().dot(f)))) / RAD;
  if (bent > EASY) cost += 0.35 * ((bent - EASY) / 20) ** 2;
  if (bent > WRIST - 4) cost += 0.5 * (bent - WRIST + 4) ** 2;
  return cost;
}

/**
 * Finds the blow that puts the edge on `target` from a shoulder at `from`. Whatever is farther than arm and tool go is struck at on its
 * own line, as far as they do. `elbowTo` is the way the elbow points.
 */
export function solveBlow(b: Blow, arm: Arm, e: Edge, from: THREE.Vector3, target: THREE.Vector3, elbowTo: THREE.Vector3): Blow {
  b.ahead.subVectors(target, from); const d = Math.max(1e-4, b.ahead.length()), most = farthest(arm, e), now = Math.min(d, most);
  b.ahead.divideScalar(d); b.short = d - now; b.rise = Math.asin(Math.max(-1, Math.min(1, b.ahead.y)));
  // Straight up or down there is no heading in the line, so there it comes from the body.
  const flat = Math.hypot(b.ahead.x, b.ahead.z), own = THREE.MathUtils.smoothstep(flat, 0.05, 0.4);
  heading.set((b.ahead.x / Math.max(1e-5, flat)) * own, 0, 1 - own + (b.ahead.z / Math.max(1e-5, flat)) * own); if (heading.lengthSq() < 1e-6) heading.set(0, 0, 1); heading.normalize();
  b.side.set(-heading.z, 0, heading.x);                                                      // to the right
  b.up.crossVectors(b.side, b.ahead).normalize();
  // Toward the ground a slant would take the blade through one's own leg.
  const lean = e.slant * RAD * (1 - 0.6 * THREE.MathUtils.smoothstep(-b.rise, 0.35, 1.1));
  b.side.crossVectors(b.ahead, b.up); b.up.multiplyScalar(Math.cos(lean)).addScaledVector(b.side, Math.sin(lean)).normalize(); b.side.crossVectors(b.ahead, b.up).normalize();
  goal.copy(from).addScaledVector(b.ahead, now);

  let best = Infinity, haft = 60 * RAD, at = e.high; const wide = e.high - e.low, rows = wide > 0.01 ? 5 : 1, turns = arm.stiff ? 54 : 18;
  for (let i = 0; i < rows; i++) for (let k = 0; k <= turns; k++) {
    const h = (FLAT + ((STEEP - FLAT) * k) / turns) * RAD, y = rows === 1 ? e.high : e.low + (wide * i) / (rows - 1), c = strain(b, arm, e, from, h, y, elbowTo);
    if (c < best) { best = c; haft = h; at = y; }
  }
  for (let dh = 3 * RAD, dy = wide / 8; dh > 1e-5; dh *= 0.5, dy *= 0.5) for (let turn = 0; turn < 2; turn++) for (const [sh, sy] of rows === 1 ? ALONG : AROUND) {
    const h = Math.max(FLAT * RAD, Math.min(STEEP * RAD, haft + sh * dh)), y = Math.max(e.low, Math.min(e.high, at + sy * dy)), c = strain(b, arm, e, from, h, y, elbowTo);
    if (c < best) { best = c; haft = h; at = y; }
  }
  handAt(b, haft, q); p.copy(goal).addScaledVector(u, -at).addScaledVector(f, e.out).sub(from);
  b.haft = haft; b.at = at; b.turn = Math.atan2(p.dot(b.up), p.dot(b.ahead)); b.far = p.length();
  return b;
}
const ALONG = [[1, 0], [-1, 0]] as const, AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** The middle of the fist at another moment of the same blow, from where the shoulder is then. */
export function fistAt(b: Blow, from: THREE.Vector3, turn: number, far: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(from).addScaledVector(b.ahead, Math.cos(turn) * far).addScaledVector(b.up, Math.sin(turn) * far);
}

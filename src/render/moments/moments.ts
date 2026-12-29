/**
 * The world answers. Everything the game reports, and what the renderer can see for itself between two frames, becomes
 * something that moves: chips and dust under the hand, splashes and rings, landings, footprints, the light that runs
 * out from a lamp. Core calls `handle` for every event and `step` once a frame. Nothing here knows about styles, and
 * nothing it does is seen by the rules of the game.
 */
import * as THREE from "three/webgpu";
import { stateVariant, type ActorView, type BlockState, type FrameView, type SimEvent, type WorldView } from "../../contract";
import { chipAxis } from "../core/impact";
import { blockDef, type BlockDef } from "../../content/blocks";
import { CREATURES } from "../../content/creatures";
import { V_DIMMED } from "../../world/variants";
import { gust } from "../core/decode";
import type { Ground, Particles } from "../core/particles";
import type { RenderContext } from "../types";
import { AirLife } from "./air-life";
import { FINE, meet, spray } from "./blows";
import { Mining } from "./mining";
import { Smoke } from "./smoke";
import { BOOT, Marks } from "./marks";
import { CREATURE_PAINTS, DEW, DRIP, DUST, FOAM, FOND, HOT, RIPPLE, SOOT, WARM, WATER, blockPaints, itemPaints } from "./paints";
import { Scout, type Spring } from "./scout";
import { Settle } from "./settle";
import { Veil } from "./veil";
import { WAVE_SECONDS, Waves, waveRadius } from "./wave";

/** Metres from the eye past which small things are not worth a particle, and past which a lamp's light still is. */
const NEAR = 38, LAMP_FAR = 90;
/** Metres from the eye inside which no grain of dust begins to float, and seconds between two grains: four or five are in the air at most. */
export const DUST_FROM = 3.6, DUST_EVERY = 0.75;
/** Loud things one frame may start. A felled tree or a rebuilt floor would otherwise empty the pool at once. */
const LOUD = 5;
const NORMAL: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Fall speeds in m/s: a hop, and a drop that hurts. */
export const LAND_SOFT = 5, LAND_HARD = 17;
/** 0..1, how heavy a landing is. */
export const landingPower = (before: number, now: number): number => (now > -1.5 && before < -LAND_SOFT ? Math.min(1, 0.2 + (-before - LAND_SOFT) / (LAND_HARD - LAND_SOFT) * 0.8) : 0);
export const isLit = (state: BlockState): boolean => { const b = blockDef(state); return b.shape === "lamp" && b.glow[0] > 0 && !(stateVariant(state) & V_DIMMED); };
/** What a change of a block does to the light: a lamp caught fire, went out, or neither. */
export function lampChange(before: BlockState, state: BlockState): "lit" | "out" | null {
  const was = isLit(before), is = isLit(state);
  return is && !was ? "lit" : was && !is && blockDef(state).shape === "lamp" ? "out" : null;
}

interface Track { vy: number; wet: boolean; seen: number; ripple: number }
interface Lying { id: number; x: number; y: number; z: number; item: string; wet: boolean }
/** Most dropped things remembered from one frame to the next. */
const LYING = 48;

export class Moments {
  readonly marks = new Marks();
  readonly air = new AirLife();
  /** Smoke over the fires of the land. */
  readonly smoke = new Smoke();
  /** The frame that comes down around a block as it is put in its place. */
  readonly seat = new Settle();
  readonly waves = new Waves();
  readonly veil = new Veil();
  /** What a tool knocks out of a block while Real is on screen. */
  readonly mining: Mining;
  /** Less motion: no running front, thinner air, no gusts. */
  calm = false;
  /** Ask the page for that setting now and then, until somebody sets it. */
  asks = true;
  private readonly scout = new Scout();
  private readonly tracks = new Map<number, Track>();
  private readonly lying: Lying[] = Array.from({ length: LYING }, () => ({ id: 0, x: 0, y: 0, z: 0, item: "", wet: false }));
  private lies = 0;
  private readonly wanted: string[] = [];
  private world: WorldView | null = null;
  private frame: FrameView | null = null;
  private frames = 0;
  private clock = 0; private dusted = -9; private open = 1;
  private loud = 0;
  /** Blows that Real has shown since the last picture. */
  private blows = 0;
  private foot = 1;
  private breath = 0;
  private spray = 0; private pillar = 0; private dew = 0; private blow = 0;
  /** How fast the player has been falling, and whether the eye was under water in the frame before. */
  private falling = 0; private under: boolean | null = null;
  private readonly eye = new THREE.Vector3(0, -1e4, 0);
  private readonly light = new THREE.Vector4(); private readonly below = new THREE.Vector4();

  private readonly at: Pick<RenderContext, "lightAt">;

  constructor(private readonly loose: Particles, lightAt: RenderContext["lightAt"]) {
    this.at = { lightAt };
    loose.onImpact = (x, y, z, ground, drip) => this.impact(x, y, z, ground, drip);
    loose.groundAt = (x, y, z) => this.groundAt(x, y, z);
    this.mining = new Mining(loose, this.at, (x, y, z) => this.groundAt(x, y, z));
  }

  /** 0 air, 1 something to land on, 2 water. */
  private groundAt(x: number, y: number, z: number): Ground {
    const s = this.world?.get(x, y, z) ?? 0;
    if (s === 0) return 0;
    const b = blockDef(s);
    return b.shape === "liquid" ? 2 : b.solid ? 1 : 0;
  }
  private far(x: number, y: number, z: number): number { return Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z); }
  /** Amounts follow the device, but a moment never disappears. */
  private some(n: number): number { return Math.max(1, Math.round(n * this.loose.share)); }

  setWorld(world: WorldView | null): void { this.world = world; this.smoke.setWorld(world); this.mining.setWorld(world); this.tracks.clear(); this.lies = 0; this.falling = 0; this.under = null; this.seat.stop(); this.veil.reset(); for (const s of this.scout.springs) s.live = false; }

  // ---- What the game reports --------------------------------------------------------------------------------------

  handle(e: SimEvent): void {
    switch (e.type) {
      case "blockChanged": this.blockChanged(e.edit.x, e.edit.y, e.edit.z, e.edit.before, e.edit.state, e.by); break;
      case "digProgress": if (this.loose.look !== "real") this.dig(e.x, e.y, e.z, e.amount); else if (this.frame) { this.mining.calm = this.calm; this.mining.strike(e, this.frame); } break;
      case "step": this.stepOn(e.x, e.y, e.z); break;
      case "splash": this.splash(e.x, e.y, e.z, e.strength); break;
      case "hit": if (e.amount > 0) { if (this.loose.look === "real") this.struck(e); else this.hit(e.target, e.x, e.y, e.z, e.striker !== undefined); } break;
      case "defeated": {
        const big = e.kind === "dimming" ? 3 : 1, p = this.loose;
        p.burst("mote", e.x, e.y + 0.6, e.z, this.some(16 * big), WARM, this.at, 0.5 * big, 1, 0.9);
        p.burst("leaf", e.x, e.y + 0.6, e.z, this.some(9 * big), CREATURE_PAINTS[e.kind], this.at, 0.4 * big, 1, 0.4, 0.8);
        p.burst("dust", e.x, e.y + 0.3, e.z, this.some(6 * big), CREATURE_PAINTS[e.kind], this.at, 0.35 * big);
        break;
      }
      case "tamed": case "born": this.loose.burst("mote", e.x, e.y + CREATURES[e.kind].height * 0.7, e.z, this.some(18), FOND, this.at, 0.45, 1.2, 0.7); break;
      case "pickup": if (this.wanted.length < 8) this.wanted.push(e.item); break;
      case "waylampLit": this.waylampLit(e.x + 0.5, e.y + 0.7, e.z + 0.5); break;
      case "dusk": this.blow = 1; break;
      case "dawn": this.blow = 0.6; this.dew = 4; break;
      default:
    }
  }

  private blockChanged(x: number, y: number, z: number, before: BlockState, state: BlockState, by: number): void {
    const far = this.far(x + 0.5, y + 0.5, z + 0.5), change = lampChange(before, state), was = blockDef(before), now = blockDef(state);
    if (far < LAMP_FAR) this.smoke.edited(x, y, z, before, state);
    if (change === "lit" && far < LAMP_FAR && now.key !== "waylamp_lit") this.lampLit(x + 0.5, y + 0.62, z + 0.5);
    else if (change === "out" && far < NEAR) this.loose.burst("smoke", x + 0.5, y + 0.85, z + 0.5, this.some(5), SOOT, this.at, 0.08);
    if (far > NEAR) return;
    if (state === 0 && before !== 0 && was.shape !== "liquid") this.breakUp(x + 0.5, y + 0.5, z + 0.5, was, by === 0 || ++this.loud > LOUD,
      by === this.frame?.actors[0]?.id ? this.frame.target : null);
    else if (state !== 0 && now.shape !== "liquid" && (before === 0 || was.id !== now.id) && by !== 0) this.settle(x, y, z, now);
  }

  /** Light for what flies off a block that is gone. Its own cell was solid a moment ago and still counts as dark, so the brightest side speaks for it. */
  private freed(x: number, y: number, z: number): THREE.Vector4 {
    const out = this.at.lightAt(x, y, z, new THREE.Vector4());
    for (const [nx, ny, nz] of NORMAL) out.max(this.at.lightAt(x + nx, y + ny, z + nz, this.light));
    return out;
  }

  /** A block comes apart: pieces with weight, crumbs, and the dust that was in it. */
  private breakUp(x: number, y: number, z: number, b: BlockDef, quiet: boolean, target: FrameView["target"]): void {
    const p = this.loose, { bits, dust } = blockPaints(b), light = this.freed(x, y, z), at = { lightAt: () => light }, n = (v: number) => this.some(quiet ? v * 0.3 : v);
    if (p.look === "real") { this.mining.calm = this.calm; this.mining.crumble(Math.floor(x), Math.floor(y), Math.floor(z), b, quiet, light, target); return; }
    switch (b.family) {
      case "leaf": p.burst("leaf", x, y, z, n(15), bits, at, 0.42, 1); break;
      case "plant": p.burst("leaf", x, y - 0.15, z, n(7), bits, at, 0.22, 0.7, 0.2, 0.8); break;
      case "sand": p.burst("grain", x, y, z, n(30), bits, at, 0.4, 1, 0, 1.15); p.burst("dust", x, y - 0.15, z, n(9), dust, at, 0.36); break;
      case "cloth": p.burst("leaf", x, y, z, n(8), bits, at, 0.35, 0.8, 0, 0.8); p.burst("dust", x, y, z, n(5), dust, at, 0.3); break;
      case "glass": p.burst("chunk", x, y, z, n(6), bits, at, 0.34, 1, 0, 0.7); p.burst("chip", x, y, z, n(18), bits, at, 0.4, 1.2); break;
      case "metal": p.burst("chunk", x, y, z, n(4), bits, at, 0.25, 1, 0, 0.8); p.burst("spark", x, y, z, n(12), HOT, at, 0.25, 1.1); break;
      case "wood": p.burst("chunk", x, y, z, n(8), bits, at, 0.36, 1.1); p.burst("chip", x, y, z, n(14), bits, at, 0.42, 1); p.burst("dust", x, y - 0.1, z, n(4), dust, at, 0.34); break;
      default: p.burst("chunk", x, y, z, n(9), bits, at, 0.36, 1); p.burst("chip", x, y, z, n(14), bits, at, 0.42, 1.1); p.burst("dust", x, y - 0.12, z, n(9), dust, at, 0.38);
    }
  }

  /** Way from what a new block sits on to its middle: up from the ground if there is any, else off the wall or ceiling that holds it. */
  private seatOf(x: number, y: number, z: number): readonly [number, number, number] {
    for (const f of [2, 0, 1, 4, 5, 3]) { const n = NORMAL[f]; if (this.groundAt(x - n[0], y - n[1], z - n[2]) === 1) return n; }
    return NORMAL[2];
  }

  /**
   * A placed block sits down with its weight: its frame closes round it, and all along its foot dust shoots out low and
   * flat, with crumbs of the block that hop and lie still. On a wall the foot is at the wall.
   */
  private settle(x: number, y: number, z: number, b: BlockDef): void {
    const p = this.loose, { bits, dust } = blockPaints(b), up = this.seatOf(x, y, z), slight = b.shape === "plant" || b.shape === "flat", soft = b.family === "leaf" || b.family === "plant" || b.family === "cloth";
    const light = this.at.lightAt(x + 0.5 + up[0] * 0.7, y + 0.5 + up[1] * 0.7, z + 0.5 + up[2] * 0.7, this.light), n = this.some(slight ? 5 : 22), crumb = b.family === "sand" ? "grain" : soft ? "leaf" : "chip";
    // Two directions along the foot, square to `up`.
    const [ux, uy, uz] = up, ax = uy ? 1 : 0, ay = ux || uz ? 1 : 0, bx = uz ? 1 : 0, bz = uy || ux ? 1 : 0;
    if (!this.calm) this.seat.start(x, y, z, b.shape, up, bits, light);
    for (let i = 0; i < n; i++) {
      // Around the foot, evenly, always outward.
      const a = ((i + p.random() * 0.7) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = 0.55 / Math.max(Math.abs(c), Math.abs(s)), far = i % 2, v = far ? 2.5 + p.random() * 1.1 : 1.2 + p.random() * 0.8, rise = far ? 0.1 : 0.35 + p.random() * 0.3;
      const px = x + 0.5 - ux * 0.43 + (ax * c + bx * s) * k, py = y + 0.5 - uy * 0.43 + ay * c * k, pz = z + 0.5 - uz * 0.43 + bz * s * k, vx = ax * c + bx * s, vy = ay * c, vz = bz * s;
      p.emit("dust", px, py, pz, vx * v + ux * rise, vy * v + uy * rise, vz * v + uz * rise, dust, light, far ? 0.75 : 1.15, far ? 0.75 : 1);
      if (i % 2 === 0 && (!slight || i % 4 === 0)) { const w = 1.5 + p.random() * 1.2, hop = 1.3 + p.random() * 1.1; p.emit(crumb, px, py, pz, vx * w + ux * hop, vy * w + uy * hop, vz * w + uz * hop, bits, light, soft ? 0.7 : 1, soft ? 0.6 : 1); }
    }
  }

  private dig(x: number, y: number, z: number, amount: number): void {
    if (amount <= 0 || !this.frame || !this.mining.due(x, y, z, this.frame.camera)) return;
    const state = this.world?.get(x, y, z) ?? 0, t = this.frame?.target;
    if (!state) return;
    const b = blockDef(state), { bits, dust } = blockPaints(b), p = this.loose;
    // Out of the face that is being worked on; without a target, off the top.
    const target = t && t.x === x && t.y === y && t.z === z && t.face < 6 ? t : null;
    const [nx, ny, nz] = NORMAL[target ? target.face : 2];
    const at = target?.point;
    // Keep chips on the struck face even at the very edge of the block.
    const px = chipAxis(x, nx, at?.x);
    const py = chipAxis(y, ny, at?.y);
    const pz = chipAxis(z, nz, at?.z);
    const spread = at ? 0.14 + amount * 0.14 : 0.74;
    const light = this.at.lightAt(x + 0.5 + nx * 0.7, y + 0.5 + ny * 0.7, z + 0.5 + nz * 0.7, this.light);
    const kind = b.family === "sand" ? "grain" : b.family === "leaf" || b.family === "plant" || b.family === "cloth" ? "leaf" : "chip";
    for (let i = this.some(2 + amount * 3); i > 0; i--) {
      const u = (p.random() - 0.5) * spread, v = (p.random() - 0.5) * spread, out = 1.1 + p.random() * 1.5, sx = (p.random() - 0.5) * 1.6, sy = 0.5 + p.random() * 1.7, sz = (p.random() - 0.5) * 1.6;
      p.emit(kind, px + nx * 0.03 + (nx ? 0 : u), py + ny * 0.03 + (ny ? 0 : nx ? u : v), pz + nz * 0.03 + (nz ? 0 : v), nx * out + sx, ny * out + sy, nz * out + sz, bits, light, kind === "leaf" ? 0.6 : 1);
    }
    if (b.family === "metal" || b.family === "glass") p.burst("spark", px + nx * 0.05, py + ny * 0.05, pz + nz * 0.05, 2, HOT, this.at, 0.15, 0.7);
    else if (kind !== "leaf" && p.random() < 0.6) p.burst("dust", px + nx * 0.1, py + ny * 0.1, pz + nz * 0.1, 1, dust, this.at, 0.25, 0.4, 0, 0.75);
  }

  /** A step stirs up sand, snow and earth, and leaves a boot on what is soft enough to keep it. */
  private stepOn(x: number, y: number, z: number): void {
    const state = this.world?.get(Math.floor(x), Math.floor(y - 0.1), Math.floor(z)) ?? 0, b = blockDef(state);
    if (!state || (b.family !== "sand" && b.family !== "earth")) return;
    const { dust, dent } = blockPaints(b), snow = b.key.startsWith("snow"), soft = snow || b.family === "sand" || b.key === "clay" || b.key === "mud";
    const me = this.frame?.actors[0], yaw = me?.yaw ?? this.frame?.camera.yaw ?? 0, side = (this.foot = -this.foot), sx = Math.cos(yaw) * 0.12 * side, sz = -Math.sin(yaw) * 0.12 * side;
    this.loose.burst("dust", x + sx, y + 0.06, z + sz, soft ? 2 : 1, dust, this.at, 0.1, 0.45, 0, 0.6);
    if (!soft) return;
    this.loose.burst("grain", x + sx, y + 0.05, z + sz, this.some(3), dust, this.at, 0.08, 0.45, -0.4, 0.8);
    if (b.shape === "cube") this.marks.add("print", x + sx, Math.floor(y - 0.1) + 1.012, z + sz, BOOT, yaw, dent, 1, this.at.lightAt(x, y + 0.3, z, this.light), side);
  }

  /** Surface over a wet place, or -1 when there is no water there. */
  private surface(x: number, y: number, z: number): number {
    const w = this.world, fx = Math.floor(x), fz = Math.floor(z);
    if (!w) return -1;
    let c = Math.floor(y);
    if (blockDef(w.get(fx, c, fz)).shape !== "liquid") { if (blockDef(w.get(fx, c - 1, fz)).shape !== "liquid") return -1; c--; }
    for (let i = 0; i < 24 && blockDef(w.get(fx, c + 1, fz)).shape === "liquid"; i++) c++;
    return c + 0.885;
  }

  private molten(x: number, y: number, z: number): boolean {
    return !!this.world && blockDef(this.world.get(Math.floor(x), Math.floor(y), Math.floor(z))).key === "lava";
  }

  /** Steam rises from hot rock. It never spawns secondary water drops. */
  private steam(x: number, y: number, z: number): void {
    const light = this.at.lightAt(x, y + 0.2, z, this.light);
    this.loose.emit("smoke", x, y + 0.03, z, 0.03, 0.38, 0, DUST, light, 0.8, 0.5);
  }

  private splash(x: number, y: number, z: number, strength: number): void {
    if (this.far(x, y, z) > NEAR) return;
    const top = this.surface(x, y, z), p = this.loose;
    if (top < 0) {
      // The same event tells of a Glow Arrow that bursts. Out of the water that is light, not spray.
      p.burst("spark", x, y, z, this.some(16), HOT, this.at, 0.12, 1.2); p.burst("mote", x, y, z, this.some(10), WARM, this.at, 0.3, 2, 0.3);
      return;
    }
    if (this.molten(x, top, z)) {
      this.steam(x, top, z);
      p.burst("spark", x, top + 0.05, z, this.some(2 + Math.min(1, strength) * 6), HOT, this.at, 0.08, 0.75, 0.4);
      return;
    }
    const s = Math.min(1, Math.max(0.08, strength)), light = this.at.lightAt(x, top + 0.6, z, this.light), wide = 0.12 + s * 0.42, n = this.some(9 + s * 30);
    for (let i = 0; i < n; i++) {
      // A crown: thin at the rim, highest just outside the hole.
      const a = ((i + p.random() * 0.6) / n) * Math.PI * 2, r = wide * (0.7 + p.random() * 0.5), out = (0.7 + p.random() * 1.1) * (0.6 + s), up = (1.7 + p.random() * 2.1) * (0.75 + s * 0.85);
      p.emit("drop", x + Math.cos(a) * r, top + 0.04, z + Math.sin(a) * r, Math.cos(a) * out, up, Math.sin(a) * out, WATER, light, 0.8 + s * 0.6);
    }
    if (s > 0.35) for (let i = this.some(s * 9); i > 0; i--) p.emit("drop", x + (p.random() - 0.5) * 0.12, top + 0.1, z + (p.random() - 0.5) * 0.12, (p.random() - 0.5) * 0.5, 3.4 + p.random() * 2.6 * s, (p.random() - 0.5) * 0.5, WATER, light, 1.25);
    p.burst("dust", x, top + 0.05, z, this.some(3 + s * 7), FOAM, this.at, wide * 0.7, 0.7, 0.3, 0.7);
    for (let i = this.some(4 + s * 12); i > 0; i--) p.emit("bubble", x + (p.random() - 0.5) * wide * 2, top - 0.35 - p.random() * (0.4 + s), z + (p.random() - 0.5) * wide * 2, (p.random() - 0.5) * 0.7, -1.4 * s, (p.random() - 0.5) * 0.7, FOAM, light);
    this.marks.add("ring", x, top + 0.012, z, 0.75 + s * 1.5, 0, RIPPLE, 1, light);
    if (s > 0.3) this.marks.add("ring", x, top + 0.014, z, 0.4 + s * 0.8, 0, RIPPLE, 0.8, light);
  }

  /**
   * The eye goes under. The body drags air down with it: a crowd of bubbles all around the view, which then stream up past
   * it, and torn foam at its edges. `power` is 0 for wading in and 1 for a dive from a cliff.
   */
  private plunge(frame: FrameView, power: number): void {
    const p = this.loose, c = frame.camera, s = Math.sin(c.yaw), k = Math.cos(c.yaw), light = this.at.lightAt(c.x, c.y, c.z, this.light);
    const n = this.some((this.calm ? 12 : 30) + power * (this.calm ? 12 : 60));
    for (let i = 0; i < n; i++) {
      // Ahead of the eye and to its sides, near enough to pass it, never on it.
      const far = 0.55 + p.random() * 1.15, side = (p.random() - 0.5) * 2, wide = side * (0.35 + far * 0.75), x = c.x - s * far + k * wide, z = c.z - k * far - s * wide;
      p.emit("bubble", x, c.y - 0.05 - p.random() * 1.1, z, k * side * (0.6 + power) - s * 0.5, -(0.6 + power * 2.6) * p.random(), -s * side * (0.6 + power) - k * 0.5, FOAM, light, (0.16 + far * 0.36) * (0.7 + p.random() * p.random() * (0.8 + power)), 0.35 + p.random() * 0.3);
    }
    if (!this.calm) for (let i = this.some(4 + power * 7); i > 0; i--) {
      const side = i & 1 ? 1 : -1, far = 0.9 + p.random() * 0.5, wide = side * (0.45 + p.random() * 0.5);
      p.emit("dust", c.x - s * far + k * wide, c.y - 0.2 - p.random() * 0.5, c.z - k * far - s * wide, k * side * 0.9, 0.5 + p.random(), -s * side * 0.9, WATER, light, 0.7 + power * 0.4, 0.55);
    }
  }
  /** The eye comes up again: water runs off it. */
  private surfaced(frame: FrameView): void {
    const p = this.loose, c = frame.camera, s = Math.sin(c.yaw), k = Math.cos(c.yaw), light = this.at.lightAt(c.x, c.y + 0.2, c.z, this.light);
    for (let i = this.some(this.calm ? 5 : 14); i > 0; i--) { const far = 0.4 + p.random() * 0.4, wide = (p.random() - 0.5) * 1.1; p.emit("drop", c.x - s * far + k * wide, c.y + 0.12 + p.random() * 0.3, c.z - k * far - s * wide, k * wide * 0.8, 0.2, -s * wide * 0.8, WATER, light, 0.5, 0.7); }
  }

  /** Something small fell on something. */
  private impact(x: number, y: number, z: number, ground: Ground, drip: boolean): void {
    if (ground === 2 && this.molten(x, y - 0.1, z)) {
      if (drip) this.steam(x, y - 0.115, z);
      return;
    }
    const light = this.at.lightAt(x, y + 0.3, z, this.light), p = this.loose;
    if (ground === 2) this.marks.add("ring", x, y - 0.103, z, drip ? 0.5 : 0.24, 0, RIPPLE, drip ? 0.9 : 0.6, light);
    if (!drip) return;
    for (let i = 0; i < 3; i++) p.emit("drop", x, y + (ground === 2 ? -0.08 : 0.03), z, (p.random() - 0.5) * 1.5, 1.1 + p.random() * 0.9, (p.random() - 0.5) * 1.5, WATER, light, 0.55, 0.6);
  }

  private hit(target: number, x: number, y: number, z: number, melee: boolean): void {
    const f = this.frame, body = f?.actors.find((a) => a.id === target);
    if (body && body === f!.actors[0]) return;                         // the player feels it, the screen tells
    const p = this.loose, paints = CREATURE_PAINTS[body?.kind ?? "sheep"], dx = x - this.eye.x, dz = z - this.eye.z, d = Math.max(0.5, Math.hypot(dx, dz));
    if (melee) {
      // The hit event is the point on the skin. Keep a bright, short fan
      // in the plane facing the viewer, instead of scattering behind the mob.
      const light = this.at.lightAt(x, y, z, this.light), n = this.some(10);
      const rx = dz / d, rz = -dx / d;
      for (let i = 0; i < n; i++) {
        const angle = (i + .3 * p.random()) * Math.PI * 2 / n;
        const speed = 2.2 + p.random() * 2.4, side = Math.cos(angle) * speed;
        const out = .45 + p.random() * .7;
        p.emit("spark", x + rz * .04, y, z - rx * .04, rx * side + rz * out,
          Math.sin(angle) * speed + .7, rz * side - rx * out, HOT, light, i % 2 ? 1.4 : .84, .32);
      }
      return;
    }
    p.burst("spark", x - dx / d * 0.25, y, z - dz / d * 0.25, this.some(7), HOT, this.at, 0.1, 0.9);
    const light = this.at.lightAt(x, y, z, this.light);
    for (let i = this.some(9); i > 0; i--) p.emit(i % 3 ? "leaf" : "chip", x + (p.random() - 0.5) * 0.3, y + (p.random() - 0.5) * 0.3, z + (p.random() - 0.5) * 0.3, dx / d * (1.5 + p.random() * 2) + p.random() - 0.5, 1.4 + p.random() * 1.6, dz / d * (1.5 + p.random() * 2) + p.random() - 0.5, paints, light, 0.7, 0.7);
  }

  /**
   * Where a blow came from. One's own comes from one's own eye. Of a friend's the room says only that it was a friend: then it is whoever
   * stands there and strikes, or else the side of the body on which it landed. An arrow names nobody and is seen from here.
   */
  private from(e: Extract<SimEvent, { type: "hit" }>, body: ActorView | undefined, f: FrameView): readonly [number, number, number] {
    const me = f.actors[0], { eye } = this, mine = (): readonly [number, number, number] => (f.firstPerson === false && me ? [me.x, me.y + 1.55, me.z] : [eye.x, eye.y, eye.z]);
    if (e.striker === undefined || !me || e.striker === me.id) return mine();
    let who: ActorView | null = null, near = 5.5;
    for (const a of f.actors) if (a !== me && a.kind === "maker" && a.action === "strike") { const d = Math.hypot(a.x - e.x, a.z - e.z); if (d < near) { near = d; who = a; } }
    if (who) return [who.x, who.y + 1.55, who.z];
    const dx = body ? e.x - body.x : 0, dz = body ? e.z - body.z : 0, l = Math.hypot(dx, dz); return l > 0.05 ? [e.x + dx / l * 1.5, e.y + 0.3, e.z + dz / l * 1.5] : mine();
  }
  /** A blow in Real: see `blows.ts`. Whoever stands on the ground is shoved over it as well, and its feet tear that up. */
  private struck(e: Extract<SimEvent, { type: "hit" }>): void {
    const f = this.frame, body = f?.actors.find((a) => a.id === e.target); if (!f || (body && body === f.actors[0])) return;
    const p = this.loose, kind = body?.kind ?? "maker", [fx, fy, fz] = this.from(e, body, f), room = Math.hypot(e.x - fx, e.y - fy, e.z - fz), way = room > 0.05 ? ([(e.x - fx) / room, (e.y - fy) / room, (e.z - fz) / room] as const) : ([0, 0, -1] as const);
    const { at, out } = body ? meet(kind, body, [e.x, e.y, e.z], way, room) : { at: [e.x, e.y, e.z] as const, out: [-way[0], -way[1], -way[2]] as const }, far = this.far(...at), wet = this.groundAt(Math.floor(at[0]), Math.floor(at[1]), Math.floor(at[2])) === 2;
    // Whoever is struck first gets the most. Many at once share the pool, and each of them still answers.
    const share = (this.calm ? 0.6 : 1) * (++this.blows <= 3 ? 1 : this.blows <= 8 ? 0.55 : 0.3), some = (n: number): number => this.some(n * share), light = this.at.lightAt(at[0] + out[0] * 0.2, at[1] + out[1] * 0.2, at[2] + out[2] * 0.2, this.light);
    spray(kind, { at, out, way, sweeps: e.striker !== undefined, amount: e.amount, far, wet, worn: body?.worn }, some, { random: () => p.random(), emit: (k, x, y, z, vx, vy, vz, paints, scale, last) => { p.emit(k, x, y, z, vx, vy, vz, paints, light, scale, last); } });
    if (!body || e.striker === undefined || far > FINE || wet || (body.kind !== "maker" && CREATURES[body.kind].flies)) return;
    const state = this.world?.get(Math.floor(body.x), Math.floor(body.y - 0.1), Math.floor(body.z)) ?? 0, b = blockDef(state); if (!state || !b.solid) return;
    const ground = blockPaints(b), low = this.at.lightAt(body.x, body.y + 0.3, body.z, this.light);
    for (let i = some(5); i > 0; i--) {
      const w = (p.random() - 0.5) * 2.4, c = Math.cos(w), s = Math.sin(w), v = 0.8 + p.random() * 1.3, vx = (way[0] * c - way[2] * s) * v, vz = (way[2] * c + way[0] * s) * v, x = body.x + (p.random() - 0.5) * 0.3, z = body.z + (p.random() - 0.5) * 0.3;
      p.emit(i % 2 ? "grain" : "dust", x, body.y + 0.06, z, vx, i % 2 ? 1 + p.random() * 1.2 : 0.2, vz, i % 2 ? ground.bits : ground.dust, low, i % 2 ? 1 : 0.7, 0.7);
    }
  }

  private lampLit(x: number, y: number, z: number): void {
    this.waves.start("small", x, y, z);
    if (this.far(x, y, z) > NEAR) return;
    this.loose.burst("spark", x, y + 0.1, z, this.some(12), HOT, this.at, 0.08, 0.8, 0.5);
    this.loose.burst("mote", x, y, z, this.some(12), WARM, this.at, 0.35, 1.6, 0.4);
  }
  private waylampLit(x: number, y: number, z: number): void {
    this.waves.start("great", x, y, z); this.veil.lit();
    this.pillar = 1.7; this.blow = 1;
    this.loose.burst("spark", x, y + 0.4, z, this.some(46), HOT, this.at, 0.2, 1.7, 1.6, 1.6);
    this.loose.burst("mote", x, y, z, this.some(34), WARM, this.at, 0.8, 3, 0.6, 1.5);
  }

  // ---- What it sees by itself -------------------------------------------------------------------------------------

  /**
   * Once a frame, before any style draws. Returns the Hush the picture should show. `open` is how much sky is around
   * the camera. With `dt` 0 the clock is held and nothing moves.
   */
  step(frame: FrameView, dt: number, open: number): number {
    const c = frame.camera, world = this.world, p = this.loose;
    this.frame = frame; this.frames++; this.clock += dt; this.loud = this.blows = 0; this.open = open; this.mining.step(dt);
    this.eye.set(c.x, c.y, c.z);
    if (this.asks && this.frames % 90 === 1) this.calm = this.asked();
    const wave = this.waves.greatFor, hush = this.veil.step(frame.hush, dt, wave, c.x, c.y, c.z);
    this.waves.step(dt, this.calm);
    this.blow = Math.max(0, this.blow - dt / 5);
    gust.value = this.calm ? 0 : Math.sin(Math.min(1, this.blow * 1.4) * Math.PI / 2) * Math.min(1, (1 - this.blow) * 6 + 0.1);
    this.air.calm = this.calm;
    this.air.step(frame, dt, world, open);
    this.smoke.calm = this.calm; this.smoke.step(frame, dt);
    const s = Math.sin(c.yaw), k = Math.cos(c.yaw), me = frame.actors[0];
    if (frame.firstPerson || !me) p.home.set(c.x - s * 0.3, c.y - 0.42, c.z - k * 0.3); else p.home.set(me.x, me.y + 1.05, me.z);
    if (world && dt > 0) {
      // The game slows a diver within a tick, so the fall is remembered for a moment.
      this.falling = Math.max(this.falling - dt * 14, -(me?.vy ?? 0), 0);
      if (frame.firstPerson && this.under !== null && frame.underwater !== this.under) { if (frame.underwater) this.plunge(frame, Math.min(1, this.falling / 13)); else this.surfaced(frame); }
      this.under = frame.underwater;
      this.bodies(frame, world, dt); this.dropped(frame, world);
      if (frame.underwater) this.breathe(dt, s, k);
      this.scout.look(world, c.x, c.y, c.z, frame.time);
      this.scout.due(frame.time, this.spring);
      if (wave >= 0) this.front(wave, dt, world);
      if (this.pillar > 0) this.rise(dt);
      if (this.dew > 0) this.morning(dt, world);
    }
    this.wanted.length = 0;
    p.step(dt); this.marks.step(dt); this.seat.step(dt);
    return hush;
  }

  private asked(): boolean {
    if (typeof document === "undefined") return false;
    return document.querySelector('[data-motion="less"]') !== null || matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Landings, plunges and wading. The first body is the player: the game reports their splash itself. */
  private bodies(frame: FrameView, world: WorldView, dt: number): void {
    for (let i = 0; i < frame.actors.length; i++) {
      const a = frame.actors[i], old = this.tracks.get(a.id), wet = blockDef(world.get(Math.floor(a.x), Math.floor(a.y + 0.15), Math.floor(a.z))).shape === "liquid";
      if (!old) { this.tracks.set(a.id, { vy: a.vy, wet, seen: this.frames, ripple: 0 }); continue; }
      if (this.far(a.x, a.y, a.z) < NEAR) {
        // Fed and in the mood: a few warm motes rise from it.
        if (a.fond && a.kind !== "maker" && this.loose.random() < dt * 5) { const { half, height } = CREATURES[a.kind], turn = this.loose.random() * 6.283; this.loose.emit("mote", a.x + Math.cos(turn) * half, a.y + height * (0.7 + this.loose.random() * 0.4), a.z + Math.sin(turn) * half, 0, 0.5, 0, FOND, this.at.lightAt(a.x, a.y + height, a.z, this.light), 1.3, 0.6); }
        const power = wet || old.wet ? 0 : landingPower(old.vy, a.vy);
        if (power > 0) this.land(a, power, world);
        if (wet && !old.wet && i > 0 && (old.vy < -1.5 || Math.hypot(a.vx, a.vz) > 2.5)) this.splash(a.x, a.y + 0.3, a.z, Math.min(1, 0.15 - old.vy / 16) * (a.kind === "dimming" || a.kind === "horse" || a.kind === "cow" ? 1.3 : 0.8));
        if (wet && Math.hypot(a.vx, a.vz) > 0.6 && (old.ripple -= dt) <= 0) {
          // Swimmers and waders draw rings behind them while they are at the surface.
          const top = this.surface(a.x, a.y + 0.15, a.z);
          old.ripple = 0.42;
          if (top > 0 && top - a.y < 2 && !this.molten(a.x, top, a.z)) this.marks.add("ring", a.x, top + 0.012, a.z, 0.85, 0, RIPPLE, 0.55, this.at.lightAt(a.x, top + 0.4, a.z, this.light));
        }
      }
      old.vy = a.vy; old.wet = wet; old.seen = this.frames;
    }
    if (this.frames % 240 === 0) for (const [id, t] of this.tracks) if (this.frames - t.seen > 120) this.tracks.delete(id);
  }

  private land(a: ActorView, power: number, world: WorldView): void {
    const state = world.get(Math.floor(a.x), Math.floor(a.y - 0.1), Math.floor(a.z));
    if (!state) return;
    const b = blockDef(state), { dust, bits } = blockPaints(b), p = this.loose, light = this.at.lightAt(a.x, a.y + 0.4, a.z, this.light), n = this.some(5 + power * 16);
    if (b.shape === "liquid") return;
    for (let i = 0; i < n; i++) {
      const w = ((i + p.random() * 0.6) / n) * Math.PI * 2, v = (0.9 + p.random() * 0.8) * (0.7 + power * 2);
      p.emit(b.family === "leaf" ? "leaf" : "dust", a.x + Math.cos(w) * 0.28, a.y + 0.07, a.z + Math.sin(w) * 0.28, Math.cos(w) * v, 0.2 + p.random() * 0.4, Math.sin(w) * v, b.family === "leaf" ? bits : dust, light, 0.75 + power * 0.6);
      if (power > 0.35 && i % 3 === 0) p.emit("chip", a.x + Math.cos(w) * 0.25, a.y + 0.08, a.z + Math.sin(w) * 0.25, Math.cos(w) * v * 0.9, 1.4 + power * 2 * p.random(), Math.sin(w) * v * 0.9, bits, light, 0.9);
    }
  }

  /** Dropped things: those that vanish because the player took them fly to the hand; those that fall in water splash. */
  private dropped(frame: FrameView, world: WorldView): void {
    for (const item of this.wanted) {
      for (let i = 0; i < this.lies; i++) {
        const o = this.lying[i];
        if (o.item !== item || this.far(o.x, o.y, o.z) > 6) continue;
        let gone = true;
        for (const d of frame.drops) if (d.id === o.id) { gone = false; break; }
        if (!gone) continue;
        const light = this.at.lightAt(o.x, o.y + 0.2, o.z, this.light), paints = itemPaints(item), p = this.loose;
        for (let n = 0; n < 7; n++) p.emit("fetch", o.x + (p.random() - 0.5) * 0.2, o.y + 0.12 + p.random() * 0.15, o.z + (p.random() - 0.5) * 0.2, (p.random() - 0.5) * 1.8, 1 + p.random() * 1.2, (p.random() - 0.5) * 1.8, paints, light);
        o.item = "";
        break;
      }
    }
    let n = 0;
    for (const d of frame.drops) {
      if (n >= LYING) break;
      // Slots stay put while the list does, so what was dry in the frame before is found again by its place.
      let was = true;
      for (let i = 0; i < this.lies; i++) if (this.lying[i].id === d.id) { was = this.lying[i].wet; break; }
      const wet = blockDef(world.get(Math.floor(d.x), Math.floor(d.y + 0.05), Math.floor(d.z))).shape === "liquid";
      if (wet && !was) this.splash(d.x, d.y, d.z, 0.1);
      const o = this.lying[n], swap = n < this.lies && o.id !== d.id;
      if (swap) { const k = this.lying.findIndex((l, i) => i > n && i < this.lies && l.id === d.id); if (k > 0) { this.lying[n] = this.lying[k]; this.lying[k] = o; } }
      const into = this.lying[n++];
      into.id = d.id; into.x = d.x; into.y = d.y; into.z = d.z; into.item = d.item; into.wet = wet;
    }
    this.lies = n;
  }

  private breathe(dt: number, s: number, k: number): void {
    if ((this.breath -= dt) > 0) return;
    const p = this.loose, e = this.eye;
    this.breath = 0.8 + p.random() * 0.9;
    for (let i = 2 + Math.floor(p.random() * 4); i > 0; i--) p.emit("bubble", e.x - s * 0.55 + k * (p.random() - 0.5) * 0.7, e.y - 0.34 - p.random() * 0.2, e.z - k * 0.55 - s * (p.random() - 0.5) * 0.7, 0, 0.3, 0, FOAM, this.at.lightAt(e.x, e.y, e.z, this.light), 0.7);
  }

  /** The light a drop falls with: the least along its first five metres. One that kept the light of a bright ceiling would shine all the way down into the dark. */
  fallLight(x: number, y: number, z: number, out: THREE.Vector4): THREE.Vector4 {
    this.at.lightAt(x, y, z, out);
    for (let down = 1; down <= 5 && this.groundAt(x, y - down, z) !== 1; down++) out.min(this.at.lightAt(x, y - down, z, this.below));
    return out;
  }

  private readonly spring = (s: Spring): void => {
    const p = this.loose, far = this.far(s.x + 0.5, s.y + 0.5, s.z + 0.5), light = this.light;
    if (far > 20) return;
    if (s.kind === "drip") { p.emit("drip", s.x + 0.2 + p.random() * 0.6, s.y + 0.93, s.z + 0.2 + p.random() * 0.6, 0, -0.1, 0, DRIP, this.fallLight(s.x + 0.5, s.y + 0.5, s.z + 0.5, light), 1.2); return; }
    // Dust that a lamp shows: under a roof only, a few grains at a time, and none that comes near the eye.
    if (this.open > 0.5 || this.clock - this.dusted < DUST_EVERY) return;
    const a = p.random() * 6.283, out = s.kind === "lamp" ? 0.5 + p.random() * 0.9 : 0.7, x = s.x + 0.5 + Math.cos(a) * out, y = s.y + 0.2 + p.random() * 0.9, z = s.z + 0.5 + Math.sin(a) * out;
    if (this.far(x, y, z) < DUST_FROM) return;
    this.dusted = this.clock;
    p.emit("speck", x, y, z, Math.cos(a) * 0.1, 0.05, Math.sin(a) * 0.1, DUST, this.at.lightAt(x, y, z, light));
  };

  /** The light throws up what lies on the ground where its front passes: embers of its own, leaves, dust. */
  private front(t: number, dt: number, world: WorldView): void {
    if (t >= WAVE_SECONDS || this.calm) return;
    this.spray += dt * 190 * this.loose.share;
    const o = this.waves.centre, r = waveRadius(t), p = this.loose, look = this.frame!.camera.yaw;
    for (; this.spray >= 1; this.spray--) {
      const a = p.random() * 6.283, d = Math.max(0.4, r - p.random() * 2.2), x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d, ex = x - this.eye.x, ez = z - this.eye.z;
      // Behind the player nobody sees it.
      if (ex * -Math.sin(look) + ez * -Math.cos(look) < -2 || ex * ex + ez * ez > 62 * 62 || !world.isLoaded(Math.floor(x), Math.floor(z))) continue;
      const y = this.floorNear(x, o.y, z, world), b = blockDef(world.get(Math.floor(x), y - 1, Math.floor(z))), big = 1 + Math.hypot(ex, ez) / 15, light = this.light.set(0.6, 0.9, 0.7, 0.45);
      p.emit(p.random() < 0.4 ? "spark" : "mote", x, y + 0.1 + p.random() * 0.5, z, Math.cos(a) * 1.8, 1.4 + p.random() * 2.6, Math.sin(a) * 1.8, WARM, light, 1.1 * big, 0.6);
      if ((b.family === "leaf" || b.family === "plant") && p.random() < 0.5) p.emit("leaf", x, y + 0.1, z, Math.cos(a) * 3, 1.5 + p.random() * 1.4, Math.sin(a) * 3, blockPaints(b).bits, light, 0.8 * big);
    }
  }
  /** First free height over firm ground near a level, so that a bridge or a crown overhead does not count as ground. */
  private floorNear(x: number, y: number, z: number, world: WorldView): number {
    const fx = Math.floor(x), fz = Math.floor(z), top = world.top(fx, fz) + 1;
    if (top < y + 9) return top;
    for (let c = Math.floor(y) + 8; c > y - 14; c--) if (this.groundAt(fx, c, fz) === 0 && this.groundAt(fx, c - 1, fz) !== 0) return c;
    return top;
  }
  /** The first breath of a Waylamp goes straight up. */
  private rise(dt: number): void {
    const o = this.waves.centre, p = this.loose, light = this.light.set(1, 1, 0.85, 0.6);
    this.spray += dt * 130 * this.loose.share * Math.min(1, this.pillar);
    for (; this.spray >= 1; this.spray--) { const a = p.random() * 6.283, r = p.random() * 0.28; p.emit("spark", o.x + Math.cos(a) * r, o.y + 0.3, o.z + Math.sin(a) * r, Math.cos(a) * 0.5, 7 + p.random() * 8, Math.sin(a) * 0.5, WARM, light, 2.3, 1.5); }
    this.pillar -= dt;
  }
  /** First light: dew leaves the grass. */
  private morning(dt: number, world: WorldView): void {
    this.dew -= dt; this.spray += dt * 22 * this.loose.share;
    for (; this.spray >= 1; this.spray--) {
      const p = this.loose, a = p.random() * 6.283, r = 2.5 + p.random() * 14, x = this.eye.x + Math.cos(a) * r, z = this.eye.z + Math.sin(a) * r, y = world.top(Math.floor(x), Math.floor(z)) + 1;
      if (Math.abs(y - this.eye.y) < 8) p.emit("mote", x, y + 0.1, z, 0.15, 0.35, 0.05, DEW, this.at.lightAt(x, y + 0.5, z, this.light), 1, 1.2);
    }
  }

  dispose(): void { this.marks.dispose(); this.seat.dispose(); this.air.dispose(); this.smoke.dispose(); this.waves.stop(); }
}

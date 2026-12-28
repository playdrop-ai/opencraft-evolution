/** Moves the maker for one 60 Hz tick: ground, air, water, ladder, glide, grapple and Workshop flight. */
import { SLOT, type PlayerInput, type Vec3 } from "../contract";
import { blockDef } from "../content/blocks";
import { stateId } from "../contract";
import type { Sim } from "./sim";
import type { WorldPort } from "./world-port";
import type { Maker } from "./maker";
import { blocked, guardEdge, liquidAt, moveBody } from "./body";
import { approach, clamp, cos, len2, len3, sin, yawTo } from "./num";
import { BODY, DT, EFFORT, JUMP_SPEED, LIFE, MOVE, seconds } from "./tuning";
import { inWell, warmAir } from "./ring";
import { GLOWSPRING, bedStep, facingOf, facingStep, isHead, isRung } from "./variants";
import { guarded, tire, wear } from "./vitals";

/** Pulls horizontal speed toward a goal without ever overshooting it. */
function steer(p: Maker, gx: number, gz: number, accel: number): void {
  const dx = gx - p.vx, dz = gz - p.vz, d = len2(dx, dz), step = accel * DT;
  if (d <= step) { p.vx = gx; p.vz = gz; } else { p.vx += dx / d * step; p.vz += dz / d * step; }
}
const falling = (p: Maker) => !p.ground && !p.liquid && !p.climbing && !p.flying;
/** Slot of the glider in the bar, the pack or the other hand, or -1. */
const gliderIn = (p: Maker): number => p.slots.findIndex((s, i) => s?.item === "glider" && i <= SLOT.offhand);

/** True when a glowspring lies below within reach of its warm air. */
function overSpring(sim: Sim, p: Maker): boolean {
  if (inWell(sim, p.x, p.y, p.z)) return true;
  const x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y);
  for (let d = 0; d <= 9; d++) {
    const s = sim.world.get(x, y - d, z);
    if (stateId(s) === GLOWSPRING) return true;
    if (blockDef(s).solid) return false;
  }
  return false;
}

/** A fall through warm air never counts for more than this many metres, once it has been slowed. */
const HELD = 1.7;
/**
 * Warm air over the glowspring in the Well holds up whoever falls: they sink no faster than after a hop from a low wall, sail
 * or not. Somebody who comes down the long shaft at full speed is braked first, and pays for the speed that is left.
 */
function buoy(sim: Sim, p: Maker, x0: number, y0: number, z0: number): void {
  if (p.vy > -MOVE.warmFall || !warmAir(sim, p.x, p.y, p.z)) return;
  const speed = -p.vy, fallen = p.peak - p.y;
  p.vy = Math.min(-MOVE.warmFall, p.vy + MOVE.warmBrake * DT);
  if (fallen <= HELD) return;
  // Said once, as the air takes hold: on coming in from above it, or when a fall inside it grows longer than a hop.
  if (p.peak - y0 < HELD - 0.01 || !warmAir(sim, x0, y0, z0)) sim.tell({ type: "splash", x: p.x, y: p.y, z: p.z, strength: 0.2 }, { type: "warmAir", speed, x: p.x, y: p.y, z: p.z });
  p.peak = Math.min(p.peak, p.y + Math.max(HELD, p.vy * p.vy / (2 * MOVE.gravity)));
}

function footfall(sim: Sim, p: Maker): void {
  const { x, y, z } = p, on = p.climbing ? null : sim.underfoot(x, y, z);
  sim.tell({ type: "step", family: p.climbing ? "wood" : on?.family ?? "earth", x, y, z }, p.climbing || on ? { type: "footfall", block: p.climbing ? "ladder" : on!.key, x, y, z } : null);
}

export function moveMaker(sim: Sim, p: Maker, input: PlayerInput): void {
  const w = sim.world;
  // Hold still until the ground has streamed in.
  if (!w.isLoaded(Math.floor(p.x), Math.floor(p.z))) { p.vx = p.vy = p.vz = 0; return; }

  const pressed = input.jump && !p.jumpWas;
  p.jumpWas = input.jump;
  if (!input.jump) p.jumpLock = false;
  // Holding jump keeps hopping up terraces, except right after a glide.
  const again = input.jump && !p.jumpLock && p.footed >= 4;
  p.jumpBuffer = pressed || again ? MOVE.jumpBuffer : Math.max(0, p.jumpBuffer - 1);
  if (input.flyToggle && !p.flyWas && sim.mode === "workshop") { p.flying = !p.flying; p.vy = 0; }
  p.flyWas = input.flyToggle;

  // Wish direction. Diagonals are not faster.
  let mx = clamp(input.moveX, -1, 1), mz = clamp(input.moveZ, -1, 1);
  const ml = len2(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const sy = sin(p.yaw), cy = cos(p.yaw);
  const wx = mx * cy - mz * sy, wz = -mx * sy - mz * cy;
  const moving = ml > 0.05;

  // Stance. Standing up needs head room.
  const tall = !blocked(w, p.x, p.y, p.z, BODY.half, BODY.height);
  p.crouching = !p.flying && !p.liquid && (input.crouch || (p.crouching && !tall));
  const height = p.crouching ? BODY.crouchHeight : BODY.height;

  // Surroundings
  const waist = liquidAt(w, p.x, p.y + height * 0.5, p.z), wasLiquid = p.liquid;
  p.liquid = waist || (wasLiquid ? liquidAt(w, p.x, p.y + 0.2, p.z) : 0);
  p.under = liquidAt(w, p.x, p.y + (p.crouching ? BODY.crouchEye : BODY.eye), p.z) !== 0;
  if (p.liquid && !wasLiquid) {
    if (p.vy < -2) sim.emit({ type: "splash", x: p.x, y: p.y + height * 0.5, z: p.z, strength: clamp(-p.vy / 14, 0.15, 1) });
    p.vy *= 0.35;
  }
  const bx = Math.floor(p.x), bz = Math.floor(p.z);
  // An open trapdoor over a ladder carries on the ladder's wall.
  const lower = w.get(bx, Math.floor(p.y + 0.1), bz), upper = w.get(bx, Math.floor(p.y + 1), bz);
  const ladder = isRung(lower, w.get(bx, Math.floor(p.y + 0.1) - 1, bz)) ? lower : isRung(upper, lower) ? upper : 0;
  p.climbing = ladder !== 0 && !p.flying && !p.liquid && !(p.ground && mz <= 0 && !input.jump);

  // Whoever is too hungry, or busy eating, drawing a bow or holding up a shield, walks.
  const busy = p.meal !== null || p.draw > 0 || p.guard > 0;
  const canRun = input.sprint && mz > 0.1 && !p.crouching && !busy && (p.food >= LIFE.run || sim.mode === "workshop");
  p.sprinting = canRun && moving;
  const wasGround = p.ground;
  let gravity: number = MOVE.gravity;

  // A glider in the pack opens on a fresh jump press in the air, or by itself after a long held fall. Over the open Well the warm air carries even without one.
  const wing = gliderIn(p), carried = p.vy < 0 && inWell(sim, p.x, p.y, p.z);
  if (!falling(p) || !input.jump || p.grapple || (wing < 0 && !inWell(sim, p.x, p.y, p.z))) p.gliding = false;
  else if (!p.gliding && p.coyote <= 0 && (pressed || p.vy < -11 || carried)) { p.gliding = p.jumpLock = true; sim.stats.sails++; }

  if (p.grapple) {
    const g = p.grapple, dx = g.x - p.x, dy = g.y - (p.y + height * 0.6), dz = g.z - p.z, d = len3(dx, dy, dz);
    if (d < 1.1 || pressed || input.crouch) {
      p.grapple = null;
      if (pressed || d < 1.1) p.vy = Math.max(p.vy, JUMP_SPEED * 0.8);     // hop onto the ledge you reached
    } else {
      const s = MOVE.grapple / d;
      p.vx = dx * s; p.vy = dy * s; p.vz = dz * s; gravity = 0;
      p.peak = p.y;
    }
  } else if (p.flying) {
    const s = input.sprint ? MOVE.flySprint : MOVE.fly;
    steer(p, wx * s, wz * s, 90);
    p.vy = approach(p.vy, ((input.jump ? 1 : 0) - (input.crouch ? 1 : 0)) * s * 0.8, 90 * DT);
    gravity = 0;
  } else if (p.liquid) {
    const lava = p.liquid === 3, s = lava ? MOVE.wade : p.sprinting ? MOVE.swimSprint : MOVE.swim;
    steer(p, wx * s, wz * s, 18);
    // Glowspring carries you up unless you push down against it. Nobody sinks who cannot steer: they rise until their eyes are out.
    const idle = guarded(p) ? (p.under ? MOVE.sink : 0) : -MOVE.sink;
    const lift = p.liquid === 2 && !input.crouch ? MOVE.springLift : (input.jump ? MOVE.swimUp : input.crouch ? -MOVE.swimUp : idle) * (lava ? 0.5 : 1);
    p.vy = approach(p.vy, lift, 20 * DT);
    gravity = 0;
  } else if (p.climbing) {
    const [fx, fz] = facingStep(facingOf(ladder));
    const toWall = -(wx * fx + wz * fz), up = input.jump || toWall > 0.3 || (moving && mz > 0.3 && p.pitch > -0.5);
    steer(p, wx * 1.6, wz * 1.6, 40);
    // The leaf of an open trapdoor stands off the wall, so whoever comes up under it leans out around it.
    if (isRung(w.get(bx, Math.floor(p.y + height + 0.3), bz), ladder) && !blockDef(w.get(bx, Math.floor(p.y + height + 0.3), bz)).climb) {
      const away = Math.min(2, (BODY.half + 0.19 - (fx ? (fx > 0 ? p.x - bx : bx + 1 - p.x) : fz > 0 ? p.z - bz : bz + 1 - p.z)) / DT);
      if (fx) p.vx = fx * Math.max(p.vx * fx, away); else p.vz = fz * Math.max(p.vz * fz, away);
    }
    p.vy = up ? MOVE.climb : input.crouch ? 0 : p.pitch < -0.5 && mz > 0.3 ? -MOVE.climb : -MOVE.ladderSlide;
    gravity = 0; p.peak = p.y;
  } else if (p.gliding) {
    const s = MOVE.glide, fx = -sy, fz = -cy;
    // The glider always carries you forward, except in the narrow Well, where it only follows your lead.
    const least = inWell(sim, p.x, p.y, p.z) ? 0 : 0.55;
    steer(p, fx * s * (least + (least ? 0.45 : 0.4) * Math.max(0, mz)) + mx * cy * 4, fz * s * (least + (least ? 0.45 : 0.4) * Math.max(0, mz)) - mx * sy * 4, MOVE.glideAccel);
    // A Storm Veil in the pack halves the sinking, and warm air lifts.
    const sink = MOVE.glideFall * (p.slots.some((k, i) => k?.item === "storm_veil" && i <= SLOT.offhand) ? 0.5 : 1);
    p.vy = approach(p.vy, overSpring(sim, p) ? MOVE.updraft : -sink, 42 * DT);
    gravity = 0; p.peak = p.y;
    if (++p.aloft % seconds(1) === 0) { if (wing >= 0) wear(sim, p, wing); sim.stats.glided = Math.max(sim.stats.glided, p.aloft / seconds(1)); }
  } else {
    p.gliding = false;
    const s = (p.crouching ? MOVE.crouch : p.sprinting ? MOVE.sprint : MOVE.walk) * (busy ? 0.4 : 1);
    // Who leapt out of a run keeps the push in the air, whichever way they turn, and gives it up on the ground.
    const fast = p.sprinting && !p.ground ? Math.max(s, Math.min(MOVE.leap, len2(p.vx, p.vz)) - MOVE.drag * DT) : s;
    steer(p, wx * fast, wz * fast, p.ground ? (moving ? MOVE.accel : MOVE.stop) : moving ? MOVE.airAccel : 4);
  }

  // Jumps work for a moment after leaving a ledge and are remembered for a moment before landing.
  if (p.jumpBuffer > 0 && (p.ground || p.coyote > 0) && !p.flying && !p.liquid && !p.grapple && !p.climbing) {
    p.vy = JUMP_SPEED; p.jumpBuffer = 0; p.coyote = 0; p.ground = false; p.peak = p.y;
    if (p.sprinting) {
      const now = len2(p.vx, p.vz), more = Math.max(0, Math.min(MOVE.leap, now + MOVE.push) - now), one = len2(wx, wz);
      p.vx += wx / one * more; p.vz += wz / one * more;
    }
    tire(sim, p, p.sprinting ? EFFORT.leap : EFFORT.jump);
    footfall(sim, p);
  }

  let dx = p.vx * DT, dz = p.vz * DT;
  if (p.crouching && p.ground) [dx, dz] = guardEdge(w, { x: p.x, y: p.y, z: p.z, half: BODY.half, height }, dx, dz);
  // Exact parabola: the peak does not depend on the tick rate.
  const dy = p.vy * DT - 0.5 * gravity * DT * DT;
  p.vy = Math.max(-MOVE.fallMax, p.vy - gravity * DT);

  const body = { x: p.x, y: p.y, z: p.z, half: BODY.half, height };
  const x0 = p.x, y0 = p.y, z0 = p.z, hit = moveBody(w, body, dx, dy, dz, p.flying || p.liquid ? 0 : MOVE.stepUp, wasGround && p.vy <= 0);
  p.x = body.x; p.y = body.y; p.z = body.z;
  if (hit.x) p.vx = 0;
  if (hit.z) p.vz = 0;
  if (hit.stepped !== 0) p.ease = clamp(p.ease + hit.stepped, -0.6, 0.6);

  // Pull yourself out of water at a bank.
  if (p.liquid && (hit.x || hit.z) && input.jump) p.vy = 6.4;
  if (hit.ceiling) p.vy = Math.min(0, p.vy);
  p.ground = hit.floor; p.footed = hit.floor ? Math.min(99, p.footed + 1) : 0;
  if (hit.floor) {
    // Water takes a fall, also when it is only a block deep and nobody can swim in it.
    if (!wasGround && !p.liquid && liquidAt(w, p.x, p.y + 0.1, p.z)) { if (p.vy < -2) sim.emit({ type: "splash", x: p.x, y: p.y + 0.6, z: p.z, strength: clamp(-p.vy / 14, 0.15, 1) }); }
    else if (!wasGround) sim.landed(p, Math.max(0, p.peak - p.y));
    p.vy = 0; p.coyote = MOVE.coyote; p.peak = p.y; p.gliding = false;
    if (p.flying && input.crouch) p.flying = false;
  } else {
    p.coyote = Math.max(0, p.coyote - 1);
    p.peak = p.liquid || p.flying ? p.y : Math.max(p.peak, p.y);
    if (gravity > 0) buoy(sim, p, x0, y0, z0);
  }
  if (!p.gliding) p.aloft = 0;

  // Footsteps follow distance, not time, so they match the stride in every style.
  const gone = len2(p.x - x0, p.z - z0);
  if (gone > 0 && (p.sprinting || p.liquid) && !p.flying) tire(sim, p, gone * (p.sprinting ? EFFORT.run : EFFORT.swim));
  if (p.ground || p.climbing) {
    p.stride += p.climbing ? Math.abs(dy) : gone;
    if (p.stride >= p.nextStep) {
      p.nextStep = p.stride + (p.sprinting ? 2.3 : 1.7);
      if (!p.crouching) footfall(sim, p);
    }
  }
}

/** Nearest free standing spot straight up from a point, for respawns and leaving a mount. */
export function freeSpot(sim: Sim, x: number, y: number, z: number): number {
  for (let up = 0; up < 40; up++) if (!blocked(sim.world, x, y + up, z, BODY.half, BODY.height)) return y + up;
  return y;
}

/** How far around a bed a place to stand is looked for. */
const ROOM = 4;
const BESIDE = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0], [0, 1, 0]] as const;
/**
 * Where somebody stands up at home. Under a ceiling too low to stand on the bed that is the nearest free floor of the same room,
 * looked for through the air around it, so never behind a wall. Only where there is none does the way lead up through the roof.
 */
export function wakeSpot(sim: Sim, x: number, y: number, z: number): [x: number, y: number, z: number] {
  const w = sim.world, fits = (a: number, b: number, c: number) => !blocked(w, a, b, c, BODY.half, BODY.height);
  for (const up of [0, 1]) if (fits(x, y + up, z)) return [x, y + up, z];
  const bx = Math.floor(x), by = Math.floor(y + 0.05), bz = Math.floor(z), seen = new Set(["0,0,0"]), cells: [number, number, number][] = [[0, 0, 0]];
  for (const [a, b, c] of cells) {
    const cx = bx + a, cy = by + b, cz = bz + c;
    const top = blockDef(w.get(cx, cy, cz)).solid ? w.boxesAt(cx, cy, cz).reduce((m, k) => Math.max(m, k.y1), 0) : 0;
    if (top >= 1 && (a || b || c)) continue;                              // a wall, or furniture as high as one
    if (fits(cx + 0.5, cy + top, cz + 0.5) && !fits(cx + 0.5, cy + top - 0.1, cz + 0.5) && !liquidAt(w, cx + 0.5, cy + top + BODY.eye, cz + 0.5)) return [cx + 0.5, cy + top, cz + 0.5];
    for (const [i, j, k] of BESIDE) {
      const n: [number, number, number] = [a + i, b + j, c + k], key = n.join();
      if (Math.abs(n[0]) > ROOM || Math.abs(n[2]) > ROOM || n[1] < -2 || n[1] > 1 || seen.has(key)) continue;
      seen.add(key); cells.push(n);
    }
  }
  return [x, freeSpot(sim, x, y, z), z];
}
/** How high a sleeper lies in a bed. */
export const LYING = 9 / 16;
/** The bed at a cell, as the place where somebody lies in it, or null. `x` and `z` are the middle of its two cells. */
export function bedAt(w: Pick<WorldPort, "isLoaded" | "get">, x: number, y: number, z: number): { x: number; y: number; z: number; lie: number } | null {
  const s = w.get(x, y, z);
  if (blockDef(s).shape !== "bed") return null;
  const [dx, dz] = bedStep(s), other = w.get(x + dx, y, z + dz), k = isHead(s) ? -1 : 1;
  if (stateId(other) !== stateId(s) || isHead(other) === isHead(s)) return null;
  return { x: x + 0.5 + dx / 2, y: y + LYING, z: z + 0.5 + dz / 2, lie: yawTo(dx * k, dz * k) };
}
/** Whether home is still a bed that somebody can lie in. Where nobody can look, it is. */
export function bedAtHome(w: Pick<WorldPort, "isLoaded" | "get">, home: Vec3): boolean {
  const x = Math.floor(home.x - 0.01), y = Math.floor(home.y), z = Math.floor(home.z - 0.01);
  return !w.isLoaded(x, z) || bedAt(w, x, y, z) !== null;
}
/** Where somebody wakes. A bed that is gone is home no longer: then it is the camp, and the maker hears why. */
export function homeOf(sim: Sim, p: Maker): Vec3 {
  const atCamp = p.home.x === p.camp.x && p.home.y === p.camp.y && p.home.z === p.camp.z;
  if (!atCamp && !bedAtHome(sim.world, p.home)) { p.home = { ...p.camp }; sim.say("bed_gone"); }
  return p.home;
}
/** Gets up from a bed. */
export function getUp(sim: Sim, p: Maker): void { [p.x, p.y, p.z] = wakeSpot(sim, p.x, p.y, p.z); p.px = p.x; p.py = p.y; p.pz = p.z; }

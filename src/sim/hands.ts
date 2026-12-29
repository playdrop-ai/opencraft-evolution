/** What the maker's two hands do: aim, dig, strike, shoot, use and place. A swing begins on the input tick and lands as the animation crosses the aim. */
import type { BlockState, PlayerInput } from "../contract";
import { DIG_AT, DIG_SWING, SLOT, STRIKE_SECONDS, STRIKE_TICKS, TICK_HZ, digBlows, makeState, stateId, stateVariant, type Vec3 } from "../contract";
import { BLOCK, blockDef, canPick, lootOf, swings } from "../content/blocks";
import { FIST, digSeconds, itemDef, type ToolDef } from "../content/items";
import { CREATURES } from "../content/creatures";
import type { Sim } from "./sim";
import { cast, reel, tendLine } from "./fishing";
import { liquidAhead } from "./water-ray";
import type { RayHit } from "./world-port";
import type { Creature } from "./creatures/brain";
import { eyeHeight, heldItem, offItem, type Maker } from "./maker";
import { addItem, countOf, stackOf, takeFrom, takeItem } from "./inventory";
import { NORMAL, drawRow, isPlant, nextOf, partner, place, planAt, thrives, type Plan, type Refusal } from "./laying";
import { cos, sin } from "./num";
import { BOW, DIG, DT, EFFORT, KINDLE, REACH, ROW, seconds } from "./tuning";
import { besideLid, isBelow, isLid, outOfGlow, rouse } from "./deep";
import { deepLamp } from "./ring";
import { startMeal, tire, wear } from "./vitals";
import { closeUp } from "./bag";
import { discover } from "./crafting";
import { befriendOrFeed, boxOf, mount, untouchable, wants } from "./creatures/index";
import { freshen, useWaylamp } from "./waylamps";
import { linksAt } from "../world/shapes";
import {
  V_DOOR_TOP, V_WALL, V_UPPER, WATER, LAVA, WAYLAMP_DARK, WAYLAMP_LIT, facingOf, facingStep, hasSide, isDimmed, isLamp, isLiquid, isReplaceable, isSturdy, liquidLevel, isOpen, lookFacing, setDimmed, toggleOpen, withFacing,
} from "./variants";

type Look = readonly [number, number, number];
/** Blocks that open something on the screen. */
const STATIONS: ReadonlySet<string> = new Set(["crafting_table", "furnace", "chest"]);
/** Ground a hoe turns into a field. */
const TILLED: ReadonlySet<string> = new Set(["grass_block", "dirt", "coarse_dirt", "forest_floor", "snowy_grass"]);

export const lookVector = (yaw: number, pitch: number): [number, number, number] => {
  const c = cos(pitch); return [-sin(yaw) * c, sin(pitch), -cos(yaw) * c];
};

/** Distance along a ray to a creature's box, or Infinity. */
export function rayBox(ox: number, oy: number, oz: number, d: readonly number[], c: { x: number; y: number; z: number }, half: number, height: number): number {
  let near = 0, far = Infinity;
  const o = [ox, oy, oz], lo = [c.x - half, c.y, c.z - half], hi = [c.x + half, c.y + height, c.z + half];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return Infinity; continue; }
    const a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i];
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : Infinity;
}
/** Test actual bodies before the first solid cell. The nearest surface wins,
 * independent of spawn order. Feeding and mounting keep their wider reach. */
function aimCreature(sim: Sim, p: Maker, d: readonly number[], reach: number, using = false) {
  let best: Creature | null = null, distance = reach;
  const eye = p.y + eyeHeight(p), pad = using ? .1 : 0;
  for (const c of sim.creatures) {
    if (c.id === p.ride || untouchable(c)) continue;
    const { half, height } = boxOf(c);
    if (Math.abs(c.x - p.x) > distance + half + pad || Math.abs(c.z - p.z) > distance + half + pad) continue;
    const at = rayBox(p.x, eye, p.z, d, c, half + pad, height + pad);
    if (at < distance) { best = c; distance = at; }
  }
  return best && { creature: best, distance };
}

/**
 * A reticle can point out a creature farther away than a hand can hit.
 * Cap damaging strikes by the arm, step and working edge together, in
 * metres from the eye to the surface. There is more room to reach down
 * than overhead. These limits are shared by all looks and by the room.
 * Block editing, mounting, feeding and ranged items keep their own reach.
 */
export function strikeReach(blade: ToolDef, elevation: number, above = 0): number {
  // Use the common reach of both base rigs across all four looks. Measure
  // this against the posed steel in maker-strike-measure.test.ts.
  const level = blade === FIST ? 1.27 : blade.kind === "sword" ? 1.5 : 1.31;
  const down = Math.min(.32, Math.max(0, -elevation) * .44);
  // A rider or a player standing on a step can strike below their
  // boots. Include the vertical drop to the other footing only when
  // looking down. This doesn't add any range on level ground.
  const drop = Math.min(1.15, Math.max(0, above)) * Math.max(0, -elevation);
  return Math.min(blade.range, level + down + drop - Math.max(0, elevation) * .74);
}

export function useHands(sim: Sim, p: Maker, input: PlayerInput): void {
  if (p.cooldown > 0) p.cooldown--;
  if (p.useCooldown > 0) p.useCooldown--;
  const d = lookVector(p.yaw, p.pitch), ey = p.y + eyeHeight(p), workshop = sim.mode === "workshop";
  const hit = sim.world.raycast(p.x, ey, p.z, d[0], d[1], d[2], workshop ? REACH.workshop : REACH.dig);
  sim.aim = hit;
  const held = heldItem(p), tool = held ? itemDef(held)?.tool : undefined, blade = tool && tool.kind !== "bow" && tool.kind !== "rod" && tool.kind !== "grapple" ? tool : FIST;
  const reeling = !!p.fishing && input.secondary && !p.useWas;
  if (p.fishing) tendLine(sim, p, tool?.kind === "rod" ? tool.range : 0, reeling);
  const focus = aimCreature(sim, p, d, Math.min(blade.range, hit?.distance ?? Infinity));
  const near = focus && focus.distance <= strikeReach(blade, d[1], p.y - focus.creature.y) ? focus : null;
  // A distant animal doesn't consume a pick or spade aimed at a block.
  // Swords and hostile targets retain attack intent before getting close,
  // so that a tap can't open a door or set a torch behind an approaching foe.
  const hostile = !!focus && !!CREATURES[focus.creature.kind].hostile;
  const armed = !!focus && !focus.creature.friend && !focus.creature.owner && (tool?.kind === "sword" || tool?.kind === "axe");
  const mining = tool?.kind === "pickaxe" || tool?.kind === "shovel" || tool?.kind === "hoe";
  const target = focus && !near && hit && mining && !hostile ? null : focus;
  sim.meleeAim = target ? { id: target.creature.id, distance: target.distance, hostile, armed, inReach: !!near } : null;
  const swing = p.stroke, first = input.primary && !p.primaryHeld;
  p.primaryHeld = input.primary;
  // Follow the actual surface through the wind-up. Losing the target or
  // changing tools releases the pose as well as cancelling the hit.
  if (swing) {
    if (near?.creature.id === swing.target && p.slot === swing.slot && held === swing.item) {
      markContact(p, "strike", p.actionTick, onRay(p, ey, d, near.distance));
    } else contacts.delete(p);
  }
  // The room may receive zero or several inputs in a single step. Count
  // hand updates, just like cooldown, so no contact can fall between steps.
  if (swing && (--swing.left === 0 || p.slot !== swing.slot || held !== swing.item)) {
    delete p.stroke;
    // Resolve even on a released tap. Recheck the ray so a fresh wall, a
    // sidestep, another target or a switched tool can never take a stale hit.
    if (swing.left === 0 && p.slot === swing.slot && held === swing.item && near?.creature.id === swing.target) {
      hitWith(sim, p, near.creature, blade, onRay(p, ey, d, near.distance));
    }
  }
  // Swing a sword on a tap even against a backdrop. Holding it on the same
  // block can still cut leaves. Other tools start mining immediately.
  if (input.primary && (target || !hit || (first && !workshop && tool?.kind === "sword" && digSeconds(sim.world.get(hit.x, hit.y, hit.z), tool).time > .05))) {
    stopDig(sim, p);
    if (p.cooldown <= 0) {
      p.cooldown = seconds(blade.pause);
      sim.gesture(p, "strike", STRIKE_SECONDS);
      // A moving target can enter reach during the wind-up. Lock identity
      // now and grant contact only on the damage tick, after the last ray.
      if (target) p.stroke = { left: STRIKE_TICKS, slot: p.slot, item: held, target: target.creature.id };
      if (near) markContact(p, "strike", sim.tick, onRay(p, ey, d, near.distance));
      else contacts.delete(p);
    }
  } else if (input.primary && hit) dig(sim, p, hit, tool, d, ey);
  else stopDig(sim, p);

  const pressed = input.secondary && !p.useWas;
  p.useWas = input.secondary; p.crouchWas = input.crouch;
  if (!input.secondary) { p.row = null; p.pressDone = false; if (p.meal?.held) p.meal = null; }
  else if (p.row) {
    // A row lasts as long as the button is down and the same block is in hand.
    if (held === p.row.item) { drawRow(sim, p, p.row, d); return; }
    p.row = null; p.pressDone = true;
  }
  if (reeling && !p.fishing && tool?.kind === "rod") { p.pressDone = true; return; }
  if (kindle(sim, p, input.secondary ? hit : null)) { p.pressDone = true; p.draw = p.guard = 0; return; }
  if (input.secondary && (pressed || p.useCooldown <= 0)) {
    p.useCooldown = seconds(ROW.beat);
    if (use(sim, p, hit, aimCreature(sim, p, d, Math.min(REACH.use, hit?.distance ?? Infinity), true)?.creature ?? null, d, pressed, input)) p.pressDone = true;
  }
  drawBow(sim, p, input.secondary, pressed, heldItem(p) === held ? tool : undefined, d);
  p.guard = input.secondary && !p.pressDone && raises(p, tool) ? Math.min(999, p.guard + 1) : 0;
}
/** Whether the button that uses things lifts a shield: one in the hand, or one in the other hand while this one has nothing to do. */
function raises(p: Maker, tool: ToolDef | undefined): boolean {
  if (tool?.kind === "shield") return true;
  const held = itemDef(heldItem(p) ?? "");
  return itemDef(offItem(p) ?? "")?.tool?.kind === "shield" && tool?.kind !== "bow" && tool?.kind !== "rod" && tool?.kind !== "grapple" && !held?.places && !held?.meal && !p.meal;
}

function hitWith(sim: Sim, p: Maker, c: Creature, blade: ToolDef, contact: Vec3): void {
  if (c.friend) return;
  // A blow on the way down weighs more.
  const down = p.vy < -0.5 && !p.ground && !p.climbing && !p.liquid && !p.flying && !p.ride;
  sim.strike(c, blade.damage * (down ? 1.5 : 1), p.x, p.z, false, p.id, contact);
  tire(sim, p, EFFORT.strike);
  if (blade !== FIST) wear(sim, p, p.slot);
}

function stopDig(sim: Sim, p: Maker): void {
  if (!p.dig) return;
  sim.emit({ type: "digProgress", x: p.dig.x, y: p.dig.y, z: p.dig.z, amount: 0 });
  p.dig = null;
}

// Hold the exact world point through the follow-through, even when the block
// has gone or the victim has already recoiled. Never use a pose to award hits.
const contacts = new WeakMap<Maker, { action: "dig" | "strike"; start: number; point: Vec3 }>();
function onRay(p: Maker, eye: number, d: Look, at: number): Vec3 {
  return { x: p.x + d[0] * at, y: eye + d[1] * at, z: p.z + d[2] * at };
}
function markContact(p: Maker, action: "dig" | "strike", start: number, point: Vec3): void {
  if (contacts.get(p)?.point !== point) contacts.set(p, { action, start, point });
}
export function handContact(p: Maker): Vec3 | undefined {
  const mark = contacts.get(p);
  return mark && mark.action === p.action && mark.start === p.actionTick ? mark.point : undefined;
}

// A pose and the last audible blow for each maker. It survives the instant p.dig clears on a break,
// without being included in snapshots, simulation hashes or network traffic.
interface Stroke { start: number; end: number; changed: number; phase: number; blows: number }
const strokes = new WeakMap<Maker, Stroke>();
const MAX_RATE = 3;

export function handTime(p: Maker, now: number): number {
  const age = (now - p.actionTick) / TICK_HZ;
  const stroke = p.action === "dig" ? strokes.get(p) : undefined;
  if (!stroke || stroke.start !== p.actionTick) return age;
  // Tiny plants go in as few as two ticks. Leave at least four for the arm.
  const fitted = digTime(age, Math.max(4, stroke.end - stroke.start) / TICK_HZ);
  // A jump can make the predicted break five times later. Keep the current
  // pose, then catch up without going backwards or snapping ahead on landing.
  const elapsed = Math.max(0, now - stroke.changed) / TICK_HZ;
  return Math.max(stroke.phase, Math.min(fitted, stroke.phase + MAX_RATE * elapsed));
}

function predictBreak(p: Maker, tick: number, end: number): Stroke {
  const start = p.action === "dig" ? p.actionTick : tick;
  const before = strokes.get(p);
  if (before?.start === start && before.end === end) return before;
  const phase = before?.start === start ? handTime(p, tick) : (tick - start) / TICK_HZ;
  const blows = before?.start === start ? before.blows : digBlows((tick - start - 1) / TICK_HZ);
  const stroke = { start, end, changed: tick, phase, blows };
  strokes.set(p, stroke);
  return stroke;
}

/** Play the last stroke into the break. Earlier blows still fall on their
 * ordinary beats. Only the view uses this clock, never the mining rules. */
export function digTime(age: number, end: number): number {
  const hits = digBlows(end), last = hits ? DIG_AT + (hits - 1) * DIG_SWING : 0;
  if (age <= last) return age;
  const span = end - last, through = Math.max(0, age - end);
  // When there is no time to lift again, keep cutting into the block.
  if (hits && span < DIG_AT) return last + Math.min(0.03, span, age - last) + through;
  const next = hits ? DIG_SWING : DIG_AT;
  return last + Math.min(1, (age - last) / span) * next + through;
}

function dig(sim: Sim, p: Maker, hit: RayHit, tool: ToolDef | undefined, d: Look, ey: number): void {
  const state = sim.world.get(hit.x, hit.y, hit.z), def = blockDef(state), workshop = sim.mode === "workshop";
  // Bedrock and Waylamps stay put in both modes; a site cannot be broken by accident.
  if (def.toughness === Infinity || sim.isSiteBrazier(hit.x, hit.y, hit.z)) {
    stopDig(sim, p);
    if (besideLid(sim, p, hit.x, hit.y, hit.z)) sim.say("lid_beside");
    return;
  }
  if (!workshop && isLid(sim, hit.x, hit.y, hit.z) && !(tool?.kind === "pickaxe" && tool.tier >= 4)) { stopDig(sim, p); sim.say("lid_hard"); return; }
  if (workshop) {
    if (p.cooldown > 0) return;
    strokes.delete(p);
    markContact(p, "dig", p.action === "dig" ? p.actionTick : sim.tick, onRay(p, ey, d, hit.distance));
    p.cooldown = seconds(0.2); sim.gesture(p, "dig", 0.2);
    sim.breakBlock(hit.x, hit.y, hit.z, p.id, null);
    return;
  }
  if (!p.dig || p.dig.x !== hit.x || p.dig.y !== hit.y || p.dig.z !== hit.z) {
    stopDig(sim, p);
    if (p.cooldown > 0) return;
    p.dig = { x: hit.x, y: hit.y, z: hit.z, face: hit.face, amount: 0 };
  }
  // Keep the mark still when the player moves their head. A new side needs its own point.
  if (!p.dig.point || p.dig.face !== hit.face) p.dig.point = onRay(p, ey, d, hit.distance);
  markContact(p, "dig", p.action === "dig" ? p.actionTick : sim.tick, p.dig.point);
  p.dig.face = hit.face;
  const { time, yields } = digSeconds(state, tool);
  // Swimming and hanging in the air slow the arms down.
  const progress = DT / time * (!p.under && (p.ground || p.climbing || p.liquid || p.ride) ? 1 : DIG.loose);
  p.dig.amount += progress;
  // A prediction for the animation only. Update it if the maker jumps or changes tools.
  const stroke = predictBreak(p, sim.tick, sim.tick + Math.max(0, Math.ceil((1 - p.dig.amount) / progress - 1e-8)));
  sim.gesture(p, "dig", 0.12);
  if (p.dig.amount >= 1) {
    p.dig = null; p.cooldown = seconds(time > 0.1 ? DIG.pause : 0.05);
    if (!yields && def.tier > 0) sim.say("too_soft");
    // What still stands has cost nobody anything, neither strength nor a tool.
    if (!sim.breakBlock(hit.x, hit.y, hit.z, p.id, tool ?? FIST)) return;
    tire(sim, p, EFFORT.dig);
    if (tool && def.toughness > 0.1) wear(sim, p, p.slot);
  } else if (p.action === "dig") {
    // Progress accrues every tick. Loose chips and sound come together when the hand lands.
    // In a party two inputs may share a tick, or skip over the contact tick.
    // Send one paired effect as soon as we cross it, even after a late packet.
    const blows = digBlows((sim.tick - p.actionTick) / TICK_HZ);
    if (blows <= stroke.blows) return;
    stroke.blows = blows;
    const { x, y, z } = hit, amount = p.dig.amount;
    sim.tell({ type: "digProgress", x, y, z, amount }, { type: "digStroke", block: def.key, amount, x: x + 0.5, y: y + 0.5, z: z + 0.5 });
  }
}

/**
 * Secondary button. Creatures come first, then blocks that answer to touch, then whatever is held. Returns true when the
 * press has done its one thing: whoever opens a door and holds on does not set the block in hand as well.
 */
function use(sim: Sim, p: Maker, hit: RayHit | null, near: Creature | null, d: Look, pressed: boolean, input: PlayerInput): boolean {
  const held = heldItem(p);
  if (p.fishing && pressed) { reel(sim, p); return true; }
  if (near && pressed && (befriendOrFeed(sim, near, p, held) || mount(sim, near, p))) return true;
  if (hit && pressed && !input.crouch && hit.distance <= REACH.dig && touch(sim, p, hit)) return true;
  const def = held ? itemDef(held) : undefined;
  if (pressed && def && (def.pours || held === "bucket") && bucket(sim, p, held!, hit, d)) return true;
  if (def?.tool?.kind === "hoe") return pressed && !!hit && till(sim, p, hit, def.tool);
  if (def?.tool?.kind === "flint_and_steel") return pressed && !!hit && strikeFire(sim, p, hit);
  if (def?.tool?.kind === "rod") { if (pressed) cast(sim, p, d, def.tool.range); return true; }
  if (def?.tool?.kind === "grapple") { if (pressed) hook(sim, p, def.tool, d); return false; }
  // Guarding and drawing are held actions. Leave the press available to them, even over a placeable face.
  if (def?.tool?.kind === "bow" || def?.tool?.kind === "shield") return false;
  let no: Plan | null = null;
  // The other hand sets its block down while this one holds a tool, which is how a miner lights the way.
  const off = !def?.places && !def?.meal && !def?.pours && held !== "bucket" && itemDef(offItem(p) ?? "")?.places ? SLOT.offhand : p.slot, item = p.slots[off]?.item;
  if (item && itemDef(item)?.places && !p.pressDone) {
    const onto = item === "lily_pad" ? pondAt(sim, p, d) ?? hit : hit, at = onto && place(sim, p, onto, item, d, off);
    if (at?.done) return false;
    // A beat lies between two blocks. Where none went down there is nothing to wait for, so a button that is held while the
    // view looks for a place sets the first block in the very tick in which the marks show that it fits.
    p.useCooldown = 0; no = at?.plan ?? null;
  }
  if (def?.meal && pressed) return startMeal(sim, p, p.slot, true);
  if (no?.why && pressed && off === p.slot) sim.cue({ type: "cantPlace", why: no.why, block: blockDef(no.state).key, x: no.x + 0.5, y: no.y + 0.5, z: no.z + 0.5 });
  return false;
}

// ---- buckets, hoe, fire ----------------------------------------------------------------------------------------------

/** The top of open water in view, as a place to set a lily pad on. */
function pondAt(sim: Sim, p: Maker, d: Look): RayHit | null {
  const l = liquidAhead(sim, p, d, REACH.dig);
  return l && stateId(sim.world.get(l.x, l.y, l.z)) === WATER && sim.world.get(l.x, l.y + 1, l.z) === 0 ? { ...l, face: 2, distance: 3 } : null;
}
/** Scoops up a full liquid, or pours one out. */
function bucket(sim: Sim, p: Maker, held: string, hit: RayHit | null, d: Look): boolean {
  const pours = itemDef(held)?.pours, free = sim.mode === "workshop";
  if (!pours) {
    const at = liquidAhead(sim, p, d, Math.min(REACH.dig, hit?.distance ?? Infinity)), id = at ? stateId(sim.world.get(at.x, at.y, at.z)) : 0;
    const full = id === WATER ? "water_bucket" : id === LAVA ? "lava_bucket" : null;
    if (!at || !full || !sim.setBlock(at.x, at.y, at.z, 0, p.id)) return false;
    if (!free) {
      takeFrom(p.slots, p.slot, 1);
      if (!p.slots[p.slot]) p.slots[p.slot] = stackOf(full, 1); else if (addItem(p.slots, full, 1)) sim.toss(full, 1, p.x, p.y + 1, p.z);
      discover(sim, full);
    }
  } else {
    if (!hit) return false;
    let { x, y, z } = hit;
    if (!isReplaceable(sim.world.get(x, y, z))) { const n = NORMAL[hit.face]; x += n[0]; y += n[1]; z += n[2]; }
    const there = sim.world.get(x, y, z), id = BLOCK[pours];
    if (!isReplaceable(there) || y < 1 || y > 126 || (stateId(there) === id && liquidLevel(there) === 0) || !sim.mayPour(x, y, z, id)) return false;
    if (!sim.setBlock(x, y, z, makeState(id), p.id)) return false;
    if (!free) p.slots[p.slot] = stackOf("bucket", 1);
  }
  sim.emit({ type: "splash", x: p.x + d[0], y: p.y + 1 + d[1], z: p.z + d[2], strength: 0.2, by: p.id });
  sim.gesture(p, "place", 0.3);
  return true;
}
function till(sim: Sim, p: Maker, hit: RayHit, hoe: ToolDef): boolean {
  const { x, y, z } = hit;
  if (hit.face === 3 || !TILLED.has(blockDef(sim.world.get(x, y, z)).key) || !isReplaceable(sim.world.get(x, y + 1, z)) || isLiquid(sim.world.get(x, y + 1, z))) return false;
  if (sim.world.get(x, y + 1, z)) sim.breakBlock(x, y + 1, z, p.id, hoe);
  if (!sim.setBlock(x, y, z, makeState(BLOCK.farmland), p.id)) return false;
  sim.planted(x, y, z);
  sim.gesture(p, "place", 0.3);
  wear(sim, p, p.slot);
  return true;
}
/** Flint and steel: a powder keg, or any light that has gone out. */
function strikeFire(sim: Sim, p: Maker, hit: RayHit): boolean {
  const { x, y, z } = hit, s = sim.world.get(x, y, z);
  if (stateId(s) === BLOCK.powder_keg) { if (!sim.lightKeg(x, y, z, p.id)) return false; }
  else if (isLamp(s) && isDimmed(s) && !sim.isSiteBrazier(x, y, z)) sim.setBlock(x, y, z, setDimmed(s, false), p.id);
  else return false;
  sim.gesture(p, "place", 0.3);
  wear(sim, p, p.slot);
  return true;
}

/** Site braziers take a held touch to catch, so lighting one is a choice with the storm overhead. Home lamps are instant. */
function kindle(sim: Sim, p: Maker, hit: RayHit | null): boolean {
  // A touch anywhere on the plinth counts: from close by, its top edge hides the brazier.
  const at = hit && sim.brazierAbove(hit.x, hit.y, hit.z), s = at ? sim.world.get(at[0], at[1], at[2]) : 0;
  if (!at || !isLamp(s) || !isDimmed(s)) {
    // A gust that knocks you off does not waste the work: the ember fades slowly, so come straight back.
    if (p.kindle && (p.kindle.amount -= DT * 0.25) <= 0) p.kindle = null;
    return false;
  }
  const k = p.kindle, [x, y, z] = at;
  if (!k || k.x !== x || k.y !== y || k.z !== z) p.kindle = { x, y, z, amount: 0 };
  p.kindle!.amount += DT / KINDLE;
  sim.gesture(p, "place", 0.1);
  if (p.kindle!.amount >= 1) { p.kindle = null; sim.setBlock(x, y, z, setDimmed(s, false), p.id); freshen(sim, x, y, z); sim.stats.rekindled++; }
  return true;
}

/** Whether a block answers to a touch: doors, gates, trapdoors, tables, furnaces, chests, beds, ripe crops and bushes, dark lamps, and Waylamps that are ready. */
export function answers(sim: Sim, x: number, y: number, z: number): boolean {
  const state = sim.world.get(x, y, z), def = blockDef(state), id = stateId(state);
  if (swings(def) || STATIONS.has(def.key) || def.shape === "bed" || canPick(state) || (isLamp(state) && isDimmed(state))) return true;
  if (id !== WAYLAMP_DARK && id !== WAYLAMP_LIT) return false;
  const w = sim.waylamps.find((s) => s.x === x && s.z === z && Math.abs(s.y - y) < 2);
  return !!w && (w.state === "lit" || (w.state !== "awake" && w.raised));
}
function touch(sim: Sim, p: Maker, hit: RayHit): boolean {
  const { x, y, z } = hit, state = sim.world.get(x, y, z), def = blockDef(state);
  if (!answers(sim, x, y, z)) return false;
  if (def.shape === "door") {
    const other = y + ((stateVariant(state) & V_DOOR_TOP) !== 0 ? -1 : 1), pair = sim.world.get(x, other, z);
    sim.setBlock(x, y, z, toggleOpen(state), p.id);
    if (stateId(pair) === stateId(state)) sim.setBlock(x, other, z, toggleOpen(pair), p.id);
    sim.gesture(p, "place", 0.2);
    return true;
  }
  if (swings(def)) {
    // The leaves of a gate swing away from whoever opens it.
    const look = lookFacing(p.yaw), away = def.shape === "gate" && !isOpen(state) && look >> 1 === facingOf(state) >> 1;
    sim.setBlock(x, y, z, toggleOpen(away ? withFacing(stateId(state), look, stateVariant(state) & ~3) : state), p.id);
    sim.gesture(p, "place", 0.2);
    return true;
  }
  if (STATIONS.has(def.key)) {
    closeUp(sim, p);
    sim.open = { station: def.key, x, y, z };
    // Whoever opens a table or furnace somebody else has built knows its recipes from that moment on.
    if (def.key === "chest") sim.containerAt(x, y, z); else { discover(sim, def.key); if (def.key === "furnace") sim.furnaceAt(x, y, z); }
    sim.emit({ type: "openStation", station: def.key, x, y, z });
    return true;
  }
  if (def.shape === "bed") { sim.beginRest(p, { x, y, z }); return true; }
  if (canPick(state)) {
    // Reserve one seed or root from this harvest. Change the shared plot
    // first so two people picking together can never both get the yield.
    const crop = def.shape === "crop";
    if (!sim.setBlock(x, y, z, makeState(def.id, crop ? 0 : 1), p.id)) return true;
    if (crop) sim.stats.reaped++;
    for (const l of lootOf(state, "none", 0, () => sim.rng.next())) {
      const amount = crop && l.item === def.drop ? l.count - 1 : l.count;
      if (amount > 0) sim.toss(l.item, amount, x + 0.5, y + 0.6, z + 0.5);
    }
    sim.planted(x, y, z);
    sim.gesture(p, "place", 0.3);
    return true;
  }
  if (isLamp(state) && isDimmed(state)) {
    sim.setBlock(x, y, z, setDimmed(state, false), p.id);
    sim.stats.rekindled++; sim.gesture(p, "place", 0.3);
    return true;
  }
  return useWaylamp(sim, p, x, y, z);
}

/** Where a press of place would set the held block down, for the marks a style draws in the world. */
export interface Preview {
  x: number; y: number; z: number;
  /** Facing, upright or upside down, exactly as it would be set. */
  state: BlockState;
  /** The other cell of a door or a bed, or null. */
  other: { x: number; y: number; z: number; state: BlockState } | null;
  /** Sides that a pane, wall or fence would join: bit 0 +X, 1 -X, 2 +Z, 3 -Z, as `linksAt` in src/world. */
  links: number;
  /** Null when it goes down, or the same reason a refused press gives. */
  why: Refusal | null;
  /** The next block of the row that is being drawn, instead of a new one. */
  row: boolean;
}
/** Reads only. Null when nothing would be set: no block in hand, nothing in reach, or the press belongs to a door, a creature or a brazier. */
export function preview(sim: Sim, p: Maker): Preview | null {
  const held = heldItem(p);
  if (!held || p.rest > 0 || !itemDef(held)?.places) return null;
  const d = lookVector(p.yaw, p.pitch), row = p.useWas ? p.row : null;
  if (row) { const next = row.item === held ? nextOf(sim, p, row, d) : null; return next && shown(sim, next.plan, true); }
  if (p.useWas && p.pressDone) return null;
  const seen = sim.world.raycast(p.x, p.y + eyeHeight(p), p.z, d[0], d[1], d[2], sim.mode === "workshop" ? REACH.workshop : REACH.dig);
  const hit = held === "lily_pad" ? pondAt(sim, p, d) ?? seen : seen;
  if (!hit) return null;
  const flame = sim.brazierAbove(hit.x, hit.y, hit.z), s = flame ? sim.world.get(flame[0], flame[1], flame[2]) : 0;
  if (flame && isLamp(s) && isDimmed(s)) return null;
  if (!p.useWas) {
    const near = aimCreature(sim, p, d, Math.min(REACH.use, hit.distance), true)?.creature;
    if (near && wants(sim, near, p, held)) return null;
    if (!p.crouchWas && hit.distance <= REACH.dig && answers(sim, hit.x, hit.y, hit.z)) return null;
  }
  const plan = planAt(sim, p, hit, held, d);
  // What can be eaten is eaten where it cannot be planted, so that press is no refusal.
  return plan && !(plan.why && itemDef(held)?.meal) ? shown(sim, plan, false) : null;
}
const shown = (sim: Sim, at: Plan, row: boolean): Preview => ({
  ...at, row, other: partner(at.state, at.x, at.y, at.z), links: linksAt((x, y, z) => sim.world.get(x, y, z), at.x, at.y, at.z, at.state),
});

// ---- bow and line ----------------------------------------------------------------------------------------------------

/** The arrow that goes next: what lies in the other hand, Glow Arrows while a storm is awake, and otherwise whatever comes first in the pack. */
function nextArrow(sim: Sim, p: Maker): string | null {
  const off = offItem(p);
  if (off && itemDef(off)?.shot) return off;
  const has = (k: string) => countOf(p.slots, k) > 0, storm = sim.waylamps.some((w) => w.state === "awake");
  const order = storm ? ["glow_arrow", "arrow"] : ["arrow", "glow_arrow"];
  return order.find(has) ?? (sim.mode === "workshop" ? order[0] : null);
}
function drawBow(sim: Sim, p: Maker, down: boolean, pressed: boolean, tool: ToolDef | undefined, d: Look): void {
  const bow = tool?.kind === "bow";
  if (bow && down && !p.pressDone && !p.meal) {
    if (pressed && !nextArrow(sim, p)) { outOfGlow(sim, p); if (!sim.waylamps.some((w) => w.state === "awake")) sim.say("no_arrows"); p.pressDone = true; return; }
    if (p.draw > 0 || p.cooldown <= 0) { p.draw = Math.min(9999, p.draw + 1); if (p.draw % 20 === 1) sim.gesture(p, "shoot", 0.5); }
    return;
  }
  if (bow && !down && p.draw >= seconds(BOW.least)) loose(sim, p, tool, d);
  p.draw = 0;
}
/** How far a bow is drawn, 0 to 1. The first half of the way goes slower than the second. */
export const drawn = (p: Maker): number => { const t = Math.min(1, p.draw / seconds(BOW.full)); return Math.min(1, (t * t + 2 * t) / 3); };
function loose(sim: Sim, p: Maker, tool: ToolDef, d: Look): void {
  const item = nextArrow(sim, p), off = item !== null && offItem(p) === item, free = sim.mode === "workshop";
  if (!item || !(free || (off ? takeFrom(p.slots, SLOT.offhand, 1) : takeItem(p.slots, item, 1)))) return;
  outOfGlow(sim, p);
  const shot = itemDef(item)!.shot!, power = drawn(p), speed = BOW.speed * power, deep = deepLamp(sim);
  if (shot.light && deep && isBelow(p, deep)) rouse(sim, deep);
  p.cooldown = seconds(tool.pause);
  sim.gesture(p, "shoot", 0.25);
  const x = p.x + d[0] * 0.5, y = p.y + eyeHeight(p) - 0.1 + d[1] * 0.5, z = p.z + d[2] * 0.5;
  sim.emit({ type: "shot", item, x, y, z });
  sim.addShot({
    item, x, y, z, vx: d[0] * speed + p.vx * 0.3, vy: d[1] * speed, vz: d[2] * speed + p.vz * 0.3,
    damage: (tool.damage + shot.damage) * power, light: shot.light, from: p.id, weight: BOW.weight, keep: !free,
  });
  wear(sim, p, p.slot);
}

function hook(sim: Sim, p: Maker, tool: ToolDef, d: Look): void {
  if (p.grapple) { p.grapple = null; return; }
  const ey = p.y + eyeHeight(p), hit = sim.world.raycast(p.x, ey, p.z, d[0], d[1], d[2], tool.range);
  sim.gesture(p, "special", 0.3);
  if (!hit || !blockDef(sim.world.get(hit.x, hit.y, hit.z)).solid) return;
  const n = NORMAL[hit.face], at = hit.distance;
  p.grapple = { x: p.x + d[0] * at + n[0] * 0.4, y: ey + d[1] * at + (n[1] > 0 ? 0.9 : 0), z: p.z + d[2] * at + n[2] * 0.4 };
  sim.stats.hooked++;
  wear(sim, p, p.slot);
}

/** Whether a block may stay where it is after something next to it went away. */
export function holds(sim: Sim, x: number, y: number, z: number): boolean {
  const w = sim.world, s = w.get(x, y, z), def = blockDef(s), below = w.get(x, y - 1, z);
  if (isPlant(s)) return thrives(w, s, x, y, z);
  switch (def.shape) {
    case "layer": return isSturdy(below);
    case "station": return isSturdy(below);
    case "door": case "bed": {
      const o = partner(s, x, y, z)!, other = w.get(o.x, o.y, o.z), top = def.shape === "door" && (stateVariant(s) & V_DOOR_TOP) !== 0;
      // The two halves may stand open or closed on their own for a moment, so only the kind counts.
      return (!w.isLoaded(o.x, o.z) || stateId(other) === stateId(s)) && (top || isSturdy(below) || (def.shape === "bed" && isSturdy(w.get(o.x, o.y - 1, o.z))));
    }
    case "ladder": { const [fx, fz] = facingStep(facingOf(s)); return hasSide(w.get(x - fx, y, z - fz)) || stateId(w.get(x, y + 1, z)) === stateId(s); }
    case "torch": { if (!(stateVariant(s) & V_WALL)) return isSturdy(below); const [fx, fz] = facingStep(facingOf(s)); return hasSide(w.get(x - fx, y, z - fz)); }
    case "lamp": return def.toughness === Infinity || (stateVariant(s) & V_UPPER && def.key === "lantern" ? isSturdy(w.get(x, y + 1, z)) : isSturdy(below));
    default: return true;
  }
}

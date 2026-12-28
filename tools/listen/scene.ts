/**
 * Five minutes of play from a script, for the mix: title, building, a mine, dusk, the storm, a Waylamp, morning. The world is a
 * few lines of arithmetic (a slope, rock under it, a cave, a lake), but the events are the ones the simulation sends, at the pace
 * a person makes them. Two more scenes play the great fights the way src/sim plays them: a storm around a Waylamp, and the one
 * around the deep lamp up to the ending.
 */
import { makeState, type ActionId, type CreatureKind, type SimEvent } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { V_DIMMED, V_OPEN } from "../../src/world/variants";
import type { AudioDirector, SoundView } from "../../src/audio";
import { dice } from "../../src/audio/synth";
import type { UiCue } from "../../src/ui/model";

export const GROUND = 64;
/** What is where. The cave is a hall under x 40 to 70, the lake lies north of z 40, the hall of the deep lamp under the middle. */
export function familyAt(x: number, y: number, z: number): string {
  if (z >= 40 && z < 80 && y < GROUND && y > 52) return "liquid";
  if (Math.hypot(x, z) < 18 && y >= 13 && y < 30) return "liquid";
  if (x >= 40 && x < 70 && Math.abs(z) < 7 && y >= 30 && y < 36) return "liquid";
  return y >= GROUND ? "liquid" : y >= GROUND - 4 ? "earth" : "rock";
}
type Pose = { x: number; y: number; z: number; yaw: number; region: string; day: number; hush: number; under: boolean; action: ActionId; held: string | null; vx: number; vy: number; title: boolean };
interface Creature { id: number; kind: CreatureKind; x: number; y: number; z: number; action: ActionId; since: number }
type Step = [at: number, act: (d: AudioDirector) => void];

export class Scene {
  readonly pose: Pose = { x: 0, y: GROUND, z: 0, yaw: 0, region: "plains", day: 0.12, hush: 0, under: false, action: "idle", held: null, vx: 0, vy: 0, title: true };
  private readonly creatures = new Map<number, Creature>(); private readonly steps: Step[] = []; private next = 0; private since = 0; private readonly r = dice(77); private time = 0;
  readonly seconds: number;
  constructor(script: (s: Scene) => number) { this.seconds = script(this); this.steps.sort((a, b) => a[0] - b[0]); }

  at(t: number, act: (d: AudioDirector) => void): void { this.steps.push([t, act]); }
  event(t: number, e: SimEvent): void { this.at(t, (d) => d.event(e)); }
  cue(t: number, ...c: UiCue[]): void { c.forEach((k, i) => this.at(t + i * 0.45, (d) => d.cue(k))); }
  set(t: number, p: Partial<Pose>): void { this.at(t, () => { if (p.action && p.action !== this.pose.action) this.since = t; Object.assign(this.pose, p); }); }
  /** Moves a value of the pose evenly from one moment to another. */
  slide(from: number, to: number, key: "x" | "y" | "z" | "day" | "hush" | "yaw", a: number, b: number): void { for (let t = from; t <= to; t += 0.1) this.at(t, () => { this.pose[key] = a + ((b - a) * (t - from)) / (to - from); }); this.at(to, () => { this.pose[key] = b; }); }
  /** Walks along x. A step every 0.36 s, as the simulation sends them. */
  walk(from: number, to: number, family: string, x0: number, x1: number, y = GROUND): void {
    this.set(from, { action: "walk", vx: 4 }); this.slide(from, to, "x", x0, x1);
    for (let t = from + 0.2; t < to; t += 0.36) this.at(t, (d) => d.event({ type: "step", family, x: this.pose.x, y: y - 0.02, z: this.pose.z } as SimEvent));
    this.set(to, { action: "idle", vx: 0 });
  }
  /** Digs one block to the end and picks it up. Returns when the hand is free. */
  dig(t: number, key: string, seconds: number, x: number, y: number, z: number, item = key): number {
    const state = makeState(BLOCK[key]); this.set(t, { action: "dig" });
    for (let k = 0.15; k < seconds; k += 0.15) this.event(t + k, { type: "digProgress", x, y, z, amount: k / seconds } as SimEvent);
    this.at(t + seconds, (d) => d.event({ type: "blockChanged", edit: { x, y, z, state: 0, before: state }, by: 1 } as SimEvent));
    this.event(t + seconds + 0.35, { type: "pickup", item, count: 1 } as unknown as SimEvent);
    return t + seconds + 0.12;
  }
  place(t: number, key: string, x: number, y: number, z: number, variant = 0): void { this.set(t, { action: "place" }); this.event(t, { type: "blockChanged", edit: { x, y, z, state: makeState(BLOCK[key], variant), before: 0 }, by: 1 } as SimEvent); this.set(t + 0.25, { action: "idle" }); }
  door(t: number, open: boolean, x: number, y: number, z: number): void { const s = makeState(BLOCK.oak_door, open ? V_OPEN : 0), b = makeState(BLOCK.oak_door, open ? 0 : V_OPEN); for (const k of [0, 1]) this.event(t, { type: "blockChanged", edit: { x, y: y + k, z, state: s, before: b }, by: 1 } as SimEvent); }
  dim(t: number, x: number, y: number, z: number, off = true, by = off ? 99 : 1): void { const a = makeState(BLOCK.lantern), b = makeState(BLOCK.lantern, V_DIMMED); this.event(t, { type: "blockChanged", edit: { x, y, z, state: off ? b : a, before: off ? a : b }, by } as SimEvent); }
  creature(t: number, id: number, kind: CreatureKind, x: number, y: number, z: number): void { this.at(t, () => { this.creatures.set(id, { id, kind, x, y, z, action: "idle", since: t }); }); }
  does(t: number, id: number, action: ActionId): void { this.at(t, () => { const c = this.creatures.get(id); if (c) { c.action = action; c.since = t; } }); }
  /** Puts a creature somewhere else, for a storm that dives over a flame. */
  move(t: number, id: number, x: number, y: number, z: number): void { this.at(t, () => { const c = this.creatures.get(id); if (c) { c.x = x; c.y = y; c.z = z; } }); }
  swap(t: number, x: number, y: number, z: number, before: string, state: string | null, by = 1): void { this.event(t, { type: "blockChanged", edit: { x, y, z, state: state ? makeState(BLOCK[state]) : 0, before: makeState(BLOCK[before]) }, by } as SimEvent); }
  /** One gust: a breath of `breath` seconds, then the blow. */
  gust(t: number, id: number, breath: number, harm = false): void { this.does(t, id, "strike"); this.does(t + breath, id, "idle"); if (harm) this.at(t + breath, (d) => d.event({ type: "hit", target: 1, amount: 1, x: this.pose.x, y: this.pose.y, z: this.pose.z } as unknown as SimEvent)); }
  /** Blows with light that land while the storm hangs over a flame. */
  hits(t: number, id: number, n: number): void { for (let i = 0; i < n; i++) { this.strike(t + i * 0.7); this.at(t + i * 0.7 + 0.15, (d) => { const c = this.creatures.get(id); if (c) d.event({ type: "hit", target: id, amount: 3, x: c.x, y: c.y, z: c.z } as unknown as SimEvent); }); } }
  come(from: number, to: number, id: number, x: number, z: number): void { for (let t = from; t < to; t += 0.1) this.at(t, () => { const c = this.creatures.get(id); if (c) { c.x += (x - c.x) * 0.02; c.z += (z - c.z) * 0.02; } }); }
  leave(t: number, id: number): void { this.at(t, () => { this.creatures.delete(id); }); }
  strike(t: number): void { this.set(t, { action: "strike" }); this.set(t + 0.4, { action: "idle" }); }
  fight(t: number, id: number, blows: number, taken: number): void {
    for (let i = 0; i < blows; i++) { this.strike(t + i * 0.75); this.at(t + i * 0.75 + 0.14, (d) => { const c = this.creatures.get(id); if (c) d.event({ type: "hit", target: id, amount: 2, x: c.x, y: c.y, z: c.z } as unknown as SimEvent); }); }
    for (let i = 0; i < taken; i++) this.at(t + 0.5 + i * 1.9, (d) => d.event({ type: "hit", target: 1, amount: 1, x: this.pose.x, y: this.pose.y, z: this.pose.z } as unknown as SimEvent));
    this.at(t + blows * 0.75, (d) => { const c = this.creatures.get(id); if (c) { d.event({ type: "defeated", id, kind: c.kind, x: c.x, y: c.y, z: c.z } as unknown as SimEvent); this.creatures.delete(id); } });
  }
  pick(n: number): number { return Math.floor(this.r() * n); }

  /** Everything up to now, then the frame. */
  play(d: AudioDirector, t: number, dt: number): void {
    this.time = t; while (this.next < this.steps.length && this.steps[this.next][0] <= t) this.steps[this.next++][1](d);
    d.update(this.view(dt));
  }
  view(dt: number): SoundView {
    const p = this.pose, self = { id: 1, kind: "maker" as const, x: p.x, y: p.y, z: p.z, action: p.action, actionTime: this.time - this.since, held: p.held, vx: p.vx, vy: p.vy, vz: 0 };
    return { time: this.time, dt, dayPhase: p.day, region: p.region, hush: p.hush, underwater: p.under, camera: { x: p.x, y: p.y + 1.6, z: p.z, yaw: p.yaw }, actors: p.title ? [] : [self, ...[...this.creatures.values()].map((c) => ({ ...c, actionTime: this.time - c.since }))] } as unknown as SoundView;
  }
}

/** Ordinary play and one great moment. */
export function evening(s: Scene): number {
  // Title, then in.
  s.cue(3, "move", "move", "look"); s.cue(8, "start"); s.set(8.6, { title: false }); s.creature(9, 11, "sheep", 9, GROUND, 6); s.creature(9, 12, "chicken", -6, GROUND + 5, -8);
  // Morning: earth, a tree, reeds.
  s.walk(10, 17, "earth", 0, 12); s.set(17.2, { held: "wood_shovel" }); let t = 17.4; for (let i = 0; i < 4; i++) t = s.dig(t, i ? "dirt" : "grass_block", 0.6, 14, GROUND - 1 - i, 1);
  s.walk(21, 24, "earth", 12, 18); s.set(24, { held: "wood_axe" }); t = 24.3; for (let i = 0; i < 4; i++) t = s.dig(t, "oak_log", 1.2, 20, GROUND + i, 1); for (let i = 0; i < 5; i++) t = s.dig(t, "oak_leaves", 0.3, 20 + (i % 2), GROUND + 4, i % 3);
  s.walk(33, 37, "earth", 18, 26); s.set(37, { held: "shears" }); t = 37.2; for (const k of ["sugar_cane", "brown_mushroom", "sugar_cane"]) t = s.dig(t, k, 0.2, 27, GROUND, 1);
  // The chest: things made.
  s.cue(41, "open", "move", "slot", "pick", "drop", "move"); s.event(45, { type: "crafted", recipe: "boards", item: "oak_planks", count: 4 } as unknown as SimEvent); s.event(47, { type: "crafted", recipe: "stone_pickaxe", item: "stone_pickaxe", count: 1 } as unknown as SimEvent); s.cue(48.4, "deny", "close"); s.event(49.4, { type: "cardFound", card: "sheep" } as unknown as SimEvent);
  // A wall, a floor, a door, two lamps.
  s.set(50, { held: "oak_planks" }); for (let i = 0; i < 14; i++) s.place(50.5 + i * 0.42, "oak_planks", 27 + (i % 5), GROUND + Math.floor(i / 5), 3); for (let i = 0; i < 6; i++) s.place(57 + i * 0.45, i % 2 ? "stone_bricks" : "sandstone", 27 + i, GROUND, -2);
  s.walk(60, 63, "wood", 26, 30); s.place(63.4, "oak_door", 31, GROUND, 1); s.door(64.6, true, 31, GROUND, 1); s.door(66, false, 31, GROUND, 1); s.place(67.4, "lantern", 29, GROUND, 2); s.place(68.6, "torch", 27, GROUND + 2, 2); s.place(69.8, "glass", 28, GROUND + 1, 3); s.place(70.6, "white_wool", 28, GROUND, 0);
  // Into the rock.
  s.walk(72, 80, "earth", 30, 42); s.set(80, { held: "stone_pickaxe" }); s.slide(80, 88, "y", GROUND, 30); s.at(80, () => { s.pose.region = "plains"; });
  t = 88.5; for (let i = 0; i < 5; i++) t = s.dig(t, i === 3 ? "coal_ore" : "stone", 1.1, 45, 30 + (i % 3), 1); s.walk(95.5, 100, "rock", 42, 52, 30);
  s.creature(96, 21, "spider", 58, 30, 2); s.creature(96, 22, "spider", 60, 30, -3); s.set(100, { held: "wood_sword" }); s.come(98, 101, 21, 54, 1); s.fight(101, 21, 3, 1); s.fight(104.4, 22, 3, 1); s.set(107.6, { held: "stone_pickaxe" });
  t = 108; for (let i = 0; i < 6; i++) t = s.dig(t, i % 3 === 1 ? "iron_ore" : "stone", 1.1, 55, 30 + (i % 3), 1); s.place(116, "lantern", 54, 30, -1); s.slide(118, 125, "y", 30, GROUND);
  // The lake.
  s.at(125, () => { s.pose.x = 20; }); s.slide(126, 132, "z", 0, 42); for (let k = 126.2; k < 131.6; k += 0.36) s.at(k, (d) => d.event({ type: "step", family: k > 130 ? "sand" : "earth", x: s.pose.x, y: s.pose.y - 0.02, z: s.pose.z } as SimEvent));
  s.at(132, (d) => { d.event({ type: "splash", x: s.pose.x, y: GROUND, z: s.pose.z, strength: 0.7 } as unknown as SimEvent); }); s.set(132.2, { action: "swim", vx: 3, y: GROUND - 1 }); s.creature(132, 13, "pig", 18, GROUND, 38); s.set(136, { under: true, y: GROUND - 5 }); s.set(141, { under: false, y: GROUND - 1 }); s.set(145, { action: "idle", vx: 0, y: GROUND, z: 36 }); s.set(147, { action: "eat" }); s.set(149, { action: "idle" });
  // Dusk: five warnings, the Hush rises.
  s.slide(120, 150, "day", 0.3, 0.42); for (let i = 0; i < 5; i++) s.event(151 + i * 7, { type: "dusk", step: i + 1 } as unknown as SimEvent); s.slide(151, 183, "day", 0.42, 0.52); s.slide(165, 185, "hush", 0, 0.55);
  s.slide(152, 160, "z", 36, 2); for (let k = 152.2; k < 160; k += 0.36) s.at(k, (d) => d.event({ type: "step", family: "earth", x: s.pose.x, y: s.pose.y - 0.02, z: s.pose.z } as SimEvent));
  for (let i = 0; i < 8; i++) s.place(161 + i * 0.6, "stone_bricks", 22, GROUND + (i % 3), i - 4); s.place(167, "lantern", 21, GROUND, 3); s.creature(170, 31, "hushling", 28, GROUND, 7); s.come(171, 176, 31, 23, 2); s.set(174, { held: "wood_sword" }); s.fight(176, 31, 4, 2);
  // The Dimming.
  s.creature(190, 40, "dimming", 60, GROUND + 8, 10); s.come(191, 214, 40, 26, 4); s.slide(188, 195, "hush", 0.55, 0.9); for (let i = 0; i < 3; i++) s.dim(199 + i * 3.1, 21 + i, GROUND, 3); s.does(203, 40, "special"); s.walk(204, 209, "earth", 20, 27); s.does(212, 40, "special");
  for (let i = 0; i < 4; i++) { s.strike(213 + i * 2.6); s.at(213.15 + i * 2.6, (d) => d.event({ type: "hit", target: 40, amount: 3, x: 30, y: GROUND + 4, z: 4 } as unknown as SimEvent)); } s.event(218, { type: "hit", target: 1, amount: 3, x: 27, y: GROUND, z: 0 } as unknown as SimEvent);
  s.at(226, (d) => d.event({ type: "defeated", id: 40, kind: "dimming", x: 30, y: GROUND + 4, z: 4 } as unknown as SimEvent)); s.leave(226.1, 40); s.slide(226, 230, "hush", 0.9, 0); s.event(229, { type: "waylampLit", index: 1, x: 32, y: GROUND + 2, z: 0 } as unknown as SimEvent);
  for (let i = 0; i < 3; i++) s.dim(236 + i * 0.5, 21 + i, GROUND, 3, false); s.at(242, (d) => d.event({ type: "blockChanged", edit: { x: 24, y: GROUND, z: 3, state: makeState(BLOCK.waylamp_lit), before: makeState(BLOCK.brazier) }, by: 1 } as SimEvent));
  s.walk(244, 252, "earth", 27, 42); s.set(252, { held: "oak_planks" }); for (let i = 0; i < 10; i++) s.place(253 + i * 0.5, "oak_planks", 44 + (i % 4), GROUND + (i >> 2), 2); s.walk(259, 266, "wood", 42, 50);
  s.creature(262, 14, "sheep", 53, GROUND, 2); s.does(268, 14, "special");
  s.slide(266, 272, "day", 0.6, 0.99); s.event(272, { type: "dawn", day: 2 } as unknown as SimEvent); s.at(272, () => { s.pose.day = 0.01; });
  s.set(279, { action: "glide", vx: 11, vy: -3, y: GROUND + 26 }); s.slide(279, 287, "y", GROUND + 26, GROUND + 3); s.set(287, { action: "fall", vx: 4, vy: -8 }); s.set(288, { action: "idle", vx: 0, vy: 0, y: GROUND }); s.walk(289, 297, "earth", 50, 66);
  return 300;
}
/** A storm around the last of the four Waylamps, about a minute, won with the fourth flame. Then the ring is whole and lamps wake along the trail. */
export function storm(s: Scene): number {
  Object.assign(s.pose, { title: false, day: 0.6, hush: 0.6, held: "stone_sword", x: 1, z: 2 }); const at = [[6, 6], [-6, 6], [-6, -6], [6, -6]] as const, up = GROUND + 5, D = 40;
  const lit = (t: number, i: number) => s.dim(t, at[i][0], GROUND, at[i][1], false), over = (t: number, i: number) => { s.does(t, D, "special"); s.move(t + 0.6, D, at[i][0] + 0.5, GROUND + 1.6, at[i][1] + 0.5); }, taken = (t: number, i: number) => { s.dim(t, at[i][0], GROUND, at[i][1], true, D); s.does(t + 0.05, D, "idle"); s.move(t + 0.4, D, 3, up, -3); };
  s.creature(4, D, "dimming", 0, up, 0); s.gust(9, D, 1.5, true); s.walk(5, 10, "rock", 1, 5);
  lit(12, 0); over(13.5, 0); taken(17.5, 0); s.gust(20, D, 1.6); lit(23, 0); s.walk(24, 27, "rock", 5, -5); lit(29, 1);
  over(30.5, 0); s.hits(31.5, D, 3); s.does(33.8, D, "hurt"); s.does(37, D, "idle"); s.move(37, D, -2, up, 3); s.walk(34, 36.5, "rock", -5, -6);
  lit(38.6, 2); over(40.5, 1); taken(45, 1); s.gust(47.5, D, 1.75, true); lit(51, 1); s.walk(52, 56, "rock", -6, 6); over(53, 2); s.hits(54.5, D, 3); s.does(56.8, D, "hurt"); s.does(60, D, "idle"); lit(61, 3);
  s.at(61.2, (d) => d.event({ type: "defeated", target: D, kind: "dimming", x: 0, y: up, z: 0 } as unknown as SimEvent)); s.leave(61.3, D); s.swap(61.2, 0, GROUND + 1, 0, "waylamp_dark", "waylamp_lit"); s.event(61.25, { type: "waylampLit", index: 3, x: 0, y: GROUND + 1, z: 0 }); s.slide(61, 64, "hush", 0.6, 0);
  // The camp is a hundred blocks away and its floor begins to glow. Then the lamps of the trail, one after another.
  for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) s.swap(74, 100 + x, GROUND - 1, z, "clay", "glow_crystal", 0);
  s.walk(80, 88, "earth", 6, 30); for (let i = 0; i < 7; i++) s.event(81 + i * 0.8, { type: "blockChanged", edit: { x: 12 + i * 4, y: GROUND, z: 3, state: makeState(BLOCK.lantern), before: 0 }, by: 0 } as SimEvent);
  return 92;
}
/** The hall of the deep lamp: the lid gives way, four flames turn to gold, the storm splits in two at the second, and the ending. */
export function deep(s: Scene): number {
  Object.assign(s.pose, { title: false, day: 0.3, hush: 0.3, held: "bow", x: 0, y: 41, z: 0 }); const at = [[8, 8], [-8, 8], [-8, -8], [8, -8]] as const, top = 20, A = 50, B = 51;
  for (let i = 0; i < 3; i++) s.dig(1 + i * 1.6, "umbrite_ore", 1.4, 0, 39 - i, 0); s.set(6, { action: "glide", vy: -3 }); s.slide(6, 11, "y", 40, 13); s.set(11, { action: "idle", vy: 0, x: 3, z: 3 });
  const lit = (t: number, i: number) => s.dim(t, at[i][0], top, at[i][1], false), over = (t: number, id: number, i: number) => { s.does(t, id, "special"); s.move(t + 0.6, id, at[i][0] + 0.5, top + 0.9, at[i][1] + 0.5); };
  const gild = (t: number, id: number, i: number) => { s.hits(t - 2.2, id, 3); s.swap(t, at[i][0], top, at[i][1], "brazier", "waylamp_lit"); s.does(t + 0.05, id, "hurt"); s.does(t + 3.5, id, "idle"); s.move(t + 3.5, id, i - 2, top + 2, 2 - i); };
  s.creature(18, A, "dimming", 0, top + 1, 0); s.gust(23, A, 1.4); lit(26, 0); over(27.5, A, 0); s.dim(32, at[0][0], top, at[0][1], true, A); s.does(32.05, A, "idle"); s.gust(34.5, A, 1.5, true);
  lit(38, 0); over(39.5, A, 0); gild(43, A, 0); lit(48, 1); s.gust(49, A, 1.5); over(52, A, 1); gild(56, A, 1); s.creature(57, B, "dimming", 0, top + 2, 0);
  s.gust(61, B, 1.4); lit(63, 2); over(65, A, 2); s.gust(67, B, 1.4, true); gild(69.5, A, 2); s.gust(73, B, 1.35); lit(75, 3); over(76.5, B, 3); s.gust(78, A, 1.4); gild(82, B, 3);
  for (const id of [A, B]) { s.at(82.6, (d) => d.event({ type: "defeated", target: id, kind: "dimming", x: 0, y: top, z: 0 } as unknown as SimEvent)); s.leave(82.7, id); }
  s.swap(82.6, 0, 14, 0, "waylamp_dark", "waylamp_lit"); s.event(82.65, { type: "waylampLit", index: 4, x: 0, y: 14, z: 0 }); s.slide(82, 86, "hush", 0.3, 0);
  for (const y of [39, 38, 37]) for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s.swap(82.7, x, y, z, "umbrite_ore", null, 0);
  s.set(97, { action: "glide", vy: 3 }); s.slide(97, 108, "y", 13, GROUND); s.set(108, { action: "idle", vy: 0 });
  return 112;
}
/** Two minutes of plain building and digging: the loudness a player lives with. */
export function daywork(s: Scene): number {
  s.pose.title = false; s.pose.day = 0.2; let t = 2;
  while (t < 116) {
    const x = Math.floor(t) % 40;
    s.walk(t, t + 3, "earth", x, x + 6); t += 3.2; s.set(t, { held: "stone_pickaxe" });
    for (let i = 0; i < 4; i++) t = s.dig(t, ["stone", "dirt", "oak_log", "sand"][s.pick(4)], 0.9, x + 8, GROUND, i - 1);
    s.set(t, { held: "oak_planks" }); for (let i = 0; i < 7; i++) s.place(t + 0.3 + i * 0.42, ["oak_planks", "stone_bricks", "thatch"][s.pick(3)], x + 7, GROUND + (i % 3), i - 3); t += 3.6;
  }
  return 120;
}
/** Four minutes on foot through three regions, with company on the way: most of an evening is this. */
export function stroll(s: Scene): number {
  Object.assign(s.pose, { title: false, day: 0.16, held: "wood_axe" }); let t = 1;
  for (const [k, [region, ground, kind, other]] of ([["plains", "earth", "sheep", "chicken"], ["forest", "earth", "chicken", "wolf"], ["desert", "sand", "horse", "spider"]] as const).entries()) {
    const x = k * 60; s.set(t, { region }); s.creature(t, 60 + k, kind, x + 14, GROUND + (kind === "horse" ? 6 : 0), 5); s.creature(t, 70 + k, other, x + 34, GROUND, -7);
    // Two walks, a look around after each, and something picked on the way.
    for (const i of [0, 1]) { s.walk(t, t + 11, ground, x + i * 26, x + i * 26 + 24); t += 13; t = s.dig(t, i ? "oak_leaves" : "sugar_cane", 0.3, x + i * 26 + 25, GROUND, 1) + 4; s.does(t, (i ? 70 : 60) + k, "special"); t += 1.4; s.does(t, (i ? 70 : 60) + k, "idle"); t += 8; }
    s.leave(t, 60 + k); s.leave(t, 70 + k); t += 1;
  }
  return t + 4;
}
/** Two and a half minutes of nearly nothing: somebody stands at the edge of the fen and looks, with a creature or two about. */
export function still(s: Scene): number { Object.assign(s.pose, { title: false, day: 0.2, region: "swamp", z: 36 }); s.creature(0, 80, "pig", 9, GROUND, 44); s.creature(0, 81, "sheep", -12, GROUND, 30); s.walk(70, 76, "earth", 0, 9); s.set(120, { action: "eat" }); s.set(122, { action: "idle" }); return 150; }
/** Three minutes of night: a lamp set down, a few steps, one visitor, and otherwise the dark. */
export function night(s: Scene): number {
  Object.assign(s.pose, { title: false, day: 0.62, region: "forest", held: "lantern", hush: 0.1 }); s.place(6, "lantern", 4, GROUND, 2); s.creature(0, 90, "sheep", 12, GROUND, 8); s.walk(20, 32, "earth", 0, 26); s.place(35, "lantern", 28, GROUND, 2); s.set(60, { held: "wood_sword" });
  s.slide(60, 80, "hush", 0.1, 0.35); s.creature(66, 91, "hushling", 40, GROUND, 6); s.come(70, 76, 91, 29, 1); s.fight(77, 91, 4, 1); s.slide(84, 100, "hush", 0.35, 0.1); s.walk(110, 124, "earth", 26, 54); s.slide(0, 180, "day", 0.62, 0.8); return 180;
}
/** As much at once as the game can send, with every slider at the top: the ceiling has to hold. */
export function worst(s: Scene): number {
  s.pose.title = false; s.pose.held = "diamond_pickaxe"; s.creature(0, 40, "dimming", 6, GROUND, 4); const keys = ["stone", "oak_log", "glass", "iron_ore", "lantern", "sand"];
  for (let t = 1; t < 28; t += 0.11) { const k = keys[s.pick(6)], x = s.pick(6) - 3, z = s.pick(6) - 3; s.event(t, { type: "blockChanged", edit: { x, y: GROUND + 1, z, state: s.pick(2) ? makeState(BLOCK[k]) : 0, before: s.pick(2) ? 0 : makeState(BLOCK[k]) }, by: 1 } as SimEvent); if (s.pick(5) === 0) s.event(t, { type: "hit", target: 1, amount: 3, x: 0, y: GROUND, z: 0 } as unknown as SimEvent); if (s.pick(6) === 0) s.event(t, { type: "splash", x: 1, y: GROUND, z: 1, strength: 1 } as unknown as SimEvent); }
  s.event(6, { type: "waylampLit", index: 4, x: 0, y: GROUND, z: 0 } as unknown as SimEvent); s.event(16, { type: "waylampLit", index: 3, x: 0, y: GROUND, z: 0 } as unknown as SimEvent); s.event(21, { type: "fainted" } as unknown as SimEvent);
  return 30;
}
export const SCENES: Record<string, (s: Scene) => number> = { evening, daywork, worst, storm, deep, stroll, still, night };
export const familyOf = (key: string): string => BLOCKS[BLOCK[key]].family;

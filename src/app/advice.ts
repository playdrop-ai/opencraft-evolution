/**
 * The goal, what the game says beside it, and whether a start has been made: then the advice folds away and only the line of
 * the goal stays. The goal and its place in the world stay on screen while the game speaks.
 */
import { ITEM } from "../content/items";
import { RECIPES, SMELTS, accepts } from "../content/recipes";
import type { GuideView, HudView } from "../sim";

export interface Said { id: string; text: string }

/** What a goal with one step is about. Whoever holds more of anything that goes into it has made a start. */
export const ABOUT: Readonly<Record<string, readonly string[]>> = {
  table: ["crafting_table"], pickaxe: ["wood_pickaxe"], stone: ["stone_pickaxe"], torches: ["torch"], bed: ["bed"], furnace: ["furnace"], iron: ["iron_ingot"], iron_pickaxe: ["iron_pickaxe"],
  armor: ["leather_helmet", "iron_helmet"], bow: ["bow", "arrow"], diamond_pickaxe: ["diamond_pickaxe"], spark: ["wayspark"], next_spark: ["wayspark"], last_spark: ["wayspark"], glow_arrows: ["glow_arrow"],
};
/** Blocks nearer to the place of a goal than at first. */
const NEARER = 10;
/** Goals such as the first night have nothing to count. Then the advice stays for as long as it takes to read it twice. */
const READ = 45;

/** An item and all that goes into it, down to what lies on the ground. */
export function partsOf(items: readonly string[]): ReadonlySet<string> {
  const all = new Set<string>(), open = [...items];
  for (let k = open.pop(); k !== undefined; k = open.pop()) {
    if (all.has(k) || !ITEM[k]) continue;
    all.add(k);
    for (const r of RECIPES) if (r.gives.item === k) for (const n of r.needs) open.push(...accepts(n.item));
    for (const s of SMELTS) if (s.gives === k) open.push(s.takes);
  }
  return all;
}

interface Counts { stats: { made: Readonly<Record<string, number>>; found: Readonly<Record<string, number>> }; player: { x: number; y: number; z: number } }

export class GoalWatch {
  /** The goal, also while the game says something else. */
  goal: GuideView | null = null;
  said: Said | null = null;
  /** The first step toward it is made, so its advice may fold away. */
  begun = false;
  private readonly known = new Set<string>();
  private parts: ReadonlySet<string> | null = null;
  private have = 0; private far = 0; private got = 0; private time = 0;

  /** Once a frame. Cheap: the slow part runs only when the goal changes. */
  take(guide: GuideView | null, notice: HudView["notice"], sim: Counts): void {
    const id = notice && `say.${notice.id}`;
    if (this.said?.id !== id) this.said = notice && { id: id!, text: notice.text };
    // While the simulation says something it puts that where the goal stands. The screen has a place for each, so the goal stays.
    if (guide?.id.startsWith("say.")) return;
    const was = this.goal?.id;
    this.goal = guide;
    if (guide && guide.id !== was) this.start(guide, sim);
    else if (guide && !this.begun && (guide.have > this.have || (guide.marker && this.distance(guide, sim) < this.far - NEARER))) this.begin(guide.id);
  }

  /** A few times a second: looks into what was found and made. */
  slow(sim: Counts, dt: number): void {
    const g = this.goal;
    if (!g || this.begun || this.said) return;
    if (this.parts) { if (this.count(sim) > this.got) this.begin(g.id); }
    else if (g.need <= 1 && !g.marker && (this.time += dt) >= READ) this.begin(g.id);
  }

  private start(g: GuideView, sim: Counts): void {
    this.begun = this.known.has(g.id); this.time = 0;
    this.have = g.have; this.far = g.marker ? this.distance(g, sim) : 0;
    this.parts = g.need <= 1 && !g.marker && ABOUT[g.id] ? partsOf(ABOUT[g.id]) : null;
    this.got = this.count(sim);
  }
  /** The night may push a goal aside for a while. When it comes back, what was begun stays begun. */
  private begin(id: string): void { this.begun = true; this.known.add(id); }
  private count(sim: Counts): number {
    let n = 0;
    if (this.parts) for (const k of this.parts) n += (sim.stats.made[k] ?? 0) + (sim.stats.found[k] ?? 0);
    return n;
  }
  private distance(g: GuideView, { player: p }: Counts): number { const m = g.marker!; return Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z); }
}

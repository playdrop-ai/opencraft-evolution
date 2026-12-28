/** One goal at a time. A goal that is already met is skipped, so nobody is asked to repeat what they worked out alone. */
import type { Vec3 } from "../contract";
import { WOODS } from "../content/blocks";
import { ITEM } from "../content/items";
import { GOAL_TEXT, NOTICE_TEXT, type GoalId, type GoalText, type NoticeId } from "../content/story";
import type { Sim } from "./sim";
import { countOf } from "./inventory";
import { wornBy } from "./maker";
import { PICKS } from "./almanac";
import { isBelow, lidOpen } from "./deep";
import { teachSail } from "./lesson";
import { DEEP, deepLamp, goldFlames, ringLit } from "./ring";
import { len2 } from "./num";
import { NOTICE, biting, seconds } from "./tuning";

export interface GuideView {
  id: string;
  /** Short line for the HUD. */
  title: string;
  /** One sentence that says how. */
  hint: string;
  have: number; need: number;
  /** Where to go, when the goal has a place. */
  marker: Vec3 | null;
  /** All goals are done. */
  done: boolean;
}
/** `cards` are recipes the text speaks of. The book knows them with the goal, for whoever joins a shared world in the middle of the story. */
interface Goal { id: GoalId; need: number; cards?: readonly string[]; have(sim: Sim): number; marker?(sim: Sim): Vec3 | null }

/** Raise this when goals move or go, so a saved place in the list is not read as a place in another one. */
export const GUIDE_VERSION = 4;

const held = (sim: Sim, item: string) => countOf(sim.player.slots, item);
const made = (sim: Sim, ...ids: string[]) => ids.reduce((n, id) => n + (sim.stats.made[id] ?? 0), 0);
/** Counts what is carried now or was ever picked up, so spending materials never undoes a goal. */
const found = (sim: Sim, ...items: string[]) => items.reduce((n, i) => n + Math.max(held(sim, i), sim.stats.found[i] ?? 0), 0);
const placed = (sim: Sim, ...blocks: string[]) => blocks.reduce((n, b) => n + (sim.stats.placedOf[b] ?? 0), 0);
const nextLamp = (sim: Sim): Vec3 | null => {
  const p = sim.player, open = sim.waylamps.filter((w) => w.index < DEEP && w.state !== "lit");
  if (!open.length) return null;
  const w = open.reduce((a, b) => (len2(a.x - p.x, a.z - p.z) <= len2(b.x - p.x, b.z - p.z) ? a : b));
  return { x: w.x + 0.5, y: w.y, z: w.z + 0.5 };
};
/** The camp floor over the Well, the lid in the shaft, and the lamp at the bottom. */
const camp = (sim: Sim): Vec3 | null => { const w = deepLamp(sim) ?? sim.world.deep; return w ? { x: w.x + 0.5, y: sim.world.deep?.plate.y ?? sim.player.y, z: w.z + 0.5 } : null; };
/** The old camp beside the trail of the next Waylamp. Where nobody knows it, the lamp itself has to do. */
const wayside = (sim: Sim): Vec3 | null => {
  const p = sim.player, near = sim.waylamps.filter((w) => w.index < DEEP && w.state !== "lit").sort((a, b) => len2(a.x - p.x, a.z - p.z) - len2(b.x - p.x, b.z - p.z))[0];
  const road = near && sim.world.roads?.[near.index], c = near?.camp ?? road?.[road.length >> 1];
  return c ? { x: c.x + 0.5, y: c.y, z: c.z + 0.5 } : nextLamp(sim);
};
const under = (sim: Sim): Vec3 | null => { const w = deepLamp(sim) ?? sim.world.deep; return w ? { x: w.x + 0.5, y: w.y, z: w.z + 0.5 } : null; };
/** The old bed in the hall. */
const bed = (sim: Sim): Vec3 | null => { const h = sim.world.deep?.hammock; return h ? { x: h.x + 0.5, y: h.y, z: h.z + 0.5 } : under(sim); };
/** Down in the hall with a bed there, so a faint no longer costs the whole way. Whoever wakes the lamp first needs no telling. */
const settled = (sim: Sim): number => {
  const w = deepLamp(sim), h = sim.world.deep?.hammock, home = sim.player.home;
  return w && isBelow(sim.player, w) && (!h || w.state === "awake" || (len2(home.x - h.x, home.z - h.z) < 4 && Math.abs(home.y - h.y) < 4)) ? 1 : 0;
};
/** Umbrite lies in caves as well. The third one only counts once there is a way through the lid, or nobody would be told where to dig. */
const throughLid = (sim: Sim): number => Math.min(found(sim, "umbrite"), !sim.world.deep || lidOpen(sim) ? Infinity : 2);
const LOGS = WOODS.map((w) => `${w}_log`), COOKED = Object.keys(ITEM).filter((k) => k.startsWith("cooked_"));
const worn = (sim: Sim): number => (sim.stats.worn || wornBy(sim.player).some(Boolean) ? 1 : 0);
const eaten = (sim: Sim, ...ids: string[]) => ids.reduce((n, id) => n + (sim.stats.eaten[id] ?? 0) + (sim.stats.smelted[id] ?? 0), 0);

const GOALS: readonly Goal[] = [
  // The first day
  // Whoever has made a table or a pickaxe had wood enough, however few logs that took, and a pickaxe takes a table, whoever set it up.
  { id: "wood", need: 4, have: (s) => (made(s, "crafting_table", ...PICKS) || placed(s, "crafting_table") ? 4 : found(s, ...LOGS)) },
  { id: "table", need: 1, have: (s) => placed(s, "crafting_table") + made(s, ...PICKS) },
  { id: "pickaxe", need: 1, have: (s) => made(s, ...PICKS) },
  { id: "stone", need: 1, have: (s) => made(s, ...PICKS.slice(1)) },
  { id: "torches", need: 1, have: (s) => found(s, "torch") + made(s, "torch") },
  { id: "shelter", need: 1, have: (s) => s.stats.roofed },
  { id: "bed", need: 1, have: (s) => placed(s, "bed") },
  { id: "night", need: 1, have: (s) => s.stats.dawns },
  // Up to diamond
  { id: "furnace", need: 1, have: (s) => placed(s, "furnace") },
  { id: "meal", need: 1, have: (s) => eaten(s, ...COOKED) },
  { id: "iron", need: 1, have: (s) => found(s, "iron_ingot") + (s.stats.smelted.iron_ingot ?? 0) },
  { id: "iron_pickaxe", need: 1, have: (s) => made(s, "iron_pickaxe", "diamond_pickaxe") },
  { id: "armor", need: 1, have: worn },
  { id: "bow", need: 1, have: (s) => Math.min(found(s, "bow") + made(s, "bow"), found(s, "arrow", "glow_arrow") + made(s, "arrow")) },
  { id: "diamond", need: 1, have: (s) => found(s, "diamond") },
  { id: "diamond_pickaxe", need: 1, have: (s) => made(s, "diamond_pickaxe") },
  // The lamps
  { id: "spark", need: 1, cards: ["wayspark"], have: (s) => made(s, "wayspark") + ringLit(s) },
  { id: "first_lamp", need: 1, have: ringLit, marker: nextLamp },
  { id: "wayside", need: 1, have: (s) => (s.allLamps.some((w) => w.camp?.found) || ringLit(s) > 1 ? 1 : 0), marker: wayside },
  { id: "next_spark", need: 1, cards: ["wayspark"], have: (s) => Math.max(held(s, "wayspark"), made(s, "wayspark") - 1, ringLit(s) - 1) },
  { id: "all_lamps", need: 4, have: ringLit, marker: nextLamp },
  // The second act. A guest's world may not know the hall yet. Then the first of these waits: the room tells of the fifth lamp.
  { id: "lights_home", need: 1, have: (s) => { const c = camp(s); return c && len2(c.x - s.player.x, c.z - s.player.z) < 14 ? 1 : 0; }, marker: camp },
  { id: "glow_arrows", need: 16, cards: ["glow_arrow"], have: (s) => Math.max(made(s, "glow_arrow"), held(s, "glow_arrow")) },
  { id: "last_spark", need: 1, cards: ["wayspark"], have: (s) => Math.max(held(s, "wayspark"), made(s, "wayspark") - 4) },
  { id: "lid", need: 3, have: throughLid, marker: camp },
  { id: "descend", need: 1, have: settled, marker: (s) => { const w = deepLamp(s); return w && isBelow(s.player, w) ? bed(s) : under(s); } },
  { id: "deep_lamp", need: 4, have: (s) => { const w = deepLamp(s); return !w ? 0 : w.state === "lit" ? 4 : goldFlames(s, w); }, marker: under },
];
const SECOND = GOALS.findIndex((g) => g.id === "lights_home");
const place = (id: GoalId) => GOALS.findIndex((g) => g.id === id), NIGHT = place("night"), SHELTER = place("shelter"), TORCHES = place("torches");
const DONE: GuideView = { id: "free", title: GOAL_TEXT.free.title.en, hint: GOAL_TEXT.free.hint.en, have: 1, need: 1, marker: null, done: true };
/** Goals somebody else has settled for everybody: a hall that has been entered, and a lamp that has had its Wayspark. */
const ENTERED: readonly GoalId[] = ["lights_home", "lid"], GIVEN: readonly GoalId[] = [...ENTERED, "last_spark"];
/**
 * The story belongs to the world. Whoever joins late, or comes back to it, starts where it stands: with the ring whole the
 * whole first act is behind everybody, and what others did below counts too. A weapon and the way down stay one's own.
 */
function told(sim: Sim, g: Goal): boolean {
  if (GOALS.indexOf(g) < SECOND) return ringLit(sim) === 4;
  const w = deepLamp(sim);
  return w?.state === "lit" || (!!w?.met && ENTERED.includes(g.id)) || (!!w && (w.sparked || w.state === "awake") && GIVEN.includes(g.id));
}
const met = (sim: Sim, g: Goal) => g.have(sim) >= g.need || told(sim, g);

/** Moves on past every goal that is met, and past no other. Returns true when the shown goal changed. */
export function advanceGuide(sim: Sim): boolean {
  const from = sim.goal;
  while (sim.goal < GOALS.length && met(sim, GOALS[sim.goal])) sim.goal++;
  for (const c of GOALS[sim.goal]?.cards ?? []) sim.cards.add(c);
  if (sim.goal < SECOND) teachSail(sim);
  return sim.goal !== from;
}
/**
 * The goal to show. The first night is asked for when it comes, never before: by day the list carries on with what can be
 * done now, and from the first dusk warning the night comes first: a shelter for it, then a light, then the morning.
 */
function current(sim: Sim): Goal | null {
  const first = GOALS[sim.goal];
  if (!first) return null;
  if (sim.goal <= NIGHT && !met(sim, GOALS[NIGHT])) {
    if (sim.duskStep >= 1) return [SHELTER, TORCHES].map((i) => GOALS[i]).find((g) => !met(sim, g)) ?? GOALS[NIGHT];
    if (sim.goal === NIGHT) return GOALS.find((g, i) => i > NIGHT && !met(sim, g)) ?? first;
  }
  return first;
}
export function guideView(sim: Sim): GuideView | null {
  if (sim.mode === "workshop") return null;
  // A refusal is shown where the goal stands, until the interface has a place of its own for it.
  const said = noticeNow(sim);
  if (said) return { id: `say.${said.id}`, title: said.text, hint: "", have: 0, need: 1, marker: null, done: false };
  const g = current(sim);
  if (!g) return DONE;
  const text: GoalText = GOAL_TEXT[g.id];
  return { id: g.id, title: text.title.en, hint: text.hint.en, have: Math.min(g.need, g.have(sim)), need: g.need, marker: g.marker?.(sim) ?? null, done: false };
}
/** What the game says right now, or null once it has been up long enough. */
export function noticeNow(sim: Sim): { id: NoticeId; text: string } | null {
  const line = sim.player.fishing, n = sim.notice;
  // A delayed room message must never ask the player to strike after the chance has gone.
  if (line && biting(line)) return { id: "fish_bite", text: NOTICE_TEXT.fish_bite.en };
  if (n?.id === "fish_bite" || (n?.id === "fish_wait" && (!line || line.age >= line.wait))) return null;
  return n && sim.tick - n.tick < seconds(NOTICE) ? { id: n.id, text: NOTICE_TEXT[n.id].en } : null;
}

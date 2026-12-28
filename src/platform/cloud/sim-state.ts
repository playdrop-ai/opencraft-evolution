/**
 * Joins the state of two histories of one world. The history with the sole pack change leads, otherwise the longer one leads; from the other we take what belongs to the place
 * and not to the maker: what was put into chests and furnaces, what is growing, known lamps, rekindled Waylamps, found cards.
 *
 * Nothing in a box may vanish. What the other history put in since the shared version is added to the leading one's
 * box. What it took out stays in, because its maker's pack, where those things went, is not kept. What a furnace made of what
 * was in it is the same thing and not a new one. What lies on the ground there is not kept either: the leading history may
 * long have picked up the same pile. Worn things keep their wear on every way.
 *
 * Which block a cell holds is settled before, cell by cell, and may come from either side. A box follows that block: what lay in a chest
 * where a wall won falls out of it, and a chest that won has a box, or it would count as one that nobody has opened yet.
 */
import { CHEST } from "../../contract";
import type { SimSnapshot, Slots, Stack } from "../../sim";
import { BLOCK } from "../../content/blocks";
import { smeltOf } from "../../content/recipes";
import { createFurnace } from "../../sim/furnace";
import { addItem, copySlots, emptySlots } from "../../sim/inventory";

/**
 * `spill` holds, by box, things whose box is full or gone. It travels with the saved state and is not dropped into
 * the world at once: the running game knows nothing of a join until it loads the world, and would leave them behind.
 */
type Joined = SimSnapshot & { spill?: [string, Stack[]][] };
type Furnace = SimSnapshot["furnaces"][number][1];

const listed = (v: unknown): v is unknown[] => Array.isArray(v);
const boxes = (v: unknown): boolean => listed(v) && v.every((c) => listed(c) && typeof c[0] === "string" && listed(c[1]));
const hearths = (v: unknown): boolean => listed(v) && v.every((c) => listed(c) && typeof c[0] === "string" && listed((c[1] as Partial<Furnace> | null)?.slots));
const readable = (s: Joined | null | undefined): s is Joined => !!s && typeof s === "object" && boxes(s.containers) && hearths(s.furnaces) && (s.spill === undefined || boxes(s.spill))
  && [s.lamps, s.waylamps, s.seen, s.cards, s.grows, s.dying, s.loose, s.wet].every(listed);

/**
 * Keep a pack together with its matching floor drops, boxes, statistics and player. Adding the two
 * inventories would duplicate items taken from a chest, or bring back ingredients used for a craft.
 * Only a known common ancestor can establish that just one side touched the pack.
 */
function sameSlots(a: Slots | undefined, b: Slots | undefined): boolean {
  return !!a && !!b && a.length === b.length && a.every((s, i) =>
    s?.item === b[i]?.item && s?.count === b[i]?.count && s?.wear === b[i]?.wear);
}

/** Emptying a chest into a wall can leave the exact same pack as before.
 * Preserve that history too. Crop timers, movement and a hotbar selection
 * alone never justify a second copy of the world. */
function movedStock(now: Joined, base: Joined, blocks: ReadonlySet<string>): boolean {
  const boxes = new Map(now.containers);
  // Some older saves have only a container record and no matching terrain
  // edit. If its record vanished, joinStates recovers the contents as a spill.
  // An emptied chest, or a removal seen in the land, does prove stock moved.
  if (base.containers.some(([k, cells]) => (boxes.has(k) || blocks.has(k)) &&
    cells.some(Boolean) && added(cells, boxes.get(k) ?? []).length > 0)) return true;
  const ovens = new Map(now.furnaces);
  return base.furnaces.some(([k, f]) => {
    const cells = ovens.get(k)?.slots;
    if (!cells) return blocks.has(k) && f.slots.some(Boolean);
    // Burning fuel and turning input into the matching output can run unattended.
    const [raw, fuel, done] = f.slots, out = cells[2];
    if (done && (out?.item !== done.item || out.count < done.count)) return true;
    if (!raw) return !!fuel && (cells[1]?.item !== fuel.item || cells[1].count < fuel.count);
    const used = raw.count - (cells[0]?.item === raw.item ? cells[0].count : 0);
    if (used <= 0) return false;
    return !out || smeltOf(raw.item)?.gives !== out.item || out.count - (done?.count ?? 0) < used;
  });
}

export function packChoice(lead: unknown, other: unknown, base: unknown, blocks: ReadonlySet<string> = new Set()): "lead" | "other" | "split" {
  const a = lead as Joined | null, b = other as Joined | null, c = base as Joined | null;
  if (!readable(a) || !readable(b) || a.v !== b.v || a.seed !== b.seed ||
      a.mode !== "journey" || b.mode !== "journey" || !listed(a.player?.slots) || !listed(b.player?.slots)) return "lead";
  const equal = sameSlots(a.player.slots, b.player.slots);
  if (!readable(c) || c.v !== a.v || c.seed !== a.seed || !listed(c.player?.slots)) return equal ? "lead" : "split";
  const left = !sameSlots(a.player.slots, c.player.slots) || movedStock(a, c, blocks);
  const right = !sameSlots(b.player.slots, c.player.slots) || movedStock(b, c, blocks);
  if (!left && right) return "other";
  if (!left || !right) return "lead";
  return equal && !movedStock(a, b, blocks) && !movedStock(b, a, blocks) ? "lead" : "split";
}

const count = (slots: Slots, item: string): number => slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
/** What `slots` holds beyond `before`: as many of each item as there are more, those first whose wear was not there before. */
function added(slots: Slots, before: Slots): Stack[] {
  const out: Stack[] = [];
  for (const item of new Set(slots.flatMap((s) => (s ? [s.item] : [])))) {
    let more = count(slots, item) - count(before, item);
    const worn = before.flatMap((s) => (s?.item === item ? [s.wear ?? 0] : [])), isNew = (s: Stack) => { const i = worn.indexOf(s.wear ?? 0); if (i < 0) return true; worn.splice(i, 1); return false; };
    const mine = slots.filter((s): s is Stack => s?.item === item), sorted = mine.length > 1 && mine.some((s) => s.wear) ? mine.map((s) => [s, isNew(s) ? 0 : 1] as const).sort((a, b) => a[1] - b[1]).map(([s]) => s) : mine;
    for (const s of sorted) {
      if (more <= 0) break;
      const n = Math.min(more, s.count), last = out.at(-1); more -= n;
      if (last && last.item === item && !last.wear && !s.wear) last.count += n; else out.push(s.wear ? { item, count: n, wear: s.wear } : { item, count: n });
    }
  }
  return out;
}
/**
 * The same for a furnace. What it made since comes off what was put in, or iron would count as ore and as iron. With `guess` nobody knows
 * which of the two is older, so ore here that is iron there counts as the same thing too.
 */
function addedTo(slots: Slots, before: Slots, guess = false): Stack[] {
  const melt = (from: Slots, to: Slots) => {                             // pieces that are raw in the first and done in the second
    const raw = from[0], done = to[2];
    return raw && done && smeltOf(raw.item)?.gives === done.item ? Math.min(Math.max(0, count(from, raw.item) - count(to, raw.item)), Math.max(0, done.count - count(from, done.item))) : 0;
  };
  const off = new Map<string, number>([[slots[2]?.item ?? "", melt(before, slots)]]);
  if (guess && slots[0]) off.set(slots[0].item, melt(slots, before));
  return added(slots, before).map((s) => ({ ...s, count: s.count - (off.get(s.item) ?? 0) })).filter((s) => s.count > 0);
}
/** Puts a stack into a furnace where the same thing lies already, or where it lay in the other one. Returns what is left. */
function stoke(slots: Slots, s: Stack, theirs: Slots): Stack[] {
  const at = theirs.findIndex((o) => o?.item === s.item), rest = at < 0 ? s.count : addItem(slots, s.item, s.count, s.wear, at, at + 1);
  return rest > 0 ? [{ ...s, count: rest }] : [];
}
const spot = (c: readonly number[]): string => c.slice(0, 3).join();
/** Both lists of places, one entry each. Where both know a place, the leading one knows better. */
const places = <T extends readonly number[]>(lead: readonly T[], other: readonly T[]): T[] => [...new Map([...other, ...lead].map((c) => [spot(c), c])).values()];

/** The cells where either history has a box. */
export const boxPlaces = (...states: unknown[]): Set<string> => new Set(states.flatMap((s) => (readable(s as Joined | null) ? [...(s as Joined).containers, ...(s as Joined).furnaces].map(([key]) => key) : [])));

/**
 * `base` is the last version both came from. Without it, only what the leading history has less of can be told apart.
 * `blocks` says which block won each edited cell. Where it says nothing, the entries of both sides have to be enough.
 */
export function joinStates(lead: unknown, other: unknown, base: unknown = null, blocks: ReadonlyMap<string, number> = new Map()): unknown {
  const a = lead as Joined | null, b = other as Joined | null, c = base as Joined | null;
  if (!readable(a) || !readable(b) || a.v !== b.v || a.seed !== b.seed) return lead;
  const shared = readable(c) && c.v === a.v && c.seed === a.seed ? c : null;
  const own = new Map<string, Stack[]>(a.spill), spill = new Map(own);
  const lay = (key: string, things: Stack[]) => { if (things.length) spill.set(key, [...(spill.get(key) ?? []), ...things]); };
  for (const [key, things] of b.spill ?? []) if (!shared?.spill?.some(([k]) => k === key)) lay(key, things);

  /**
   * One kind of box. `taken` says where the leading history has a box of the other kind, so that there is none of this kind to keep. Where the
   * block of the cell is known, it alone decides.
   */
  const join = <B>(kind: number, fresh: () => B, mine: Map<string, B>, theirs: Map<string, B>, before: Map<string, B>, taken: ReadonlyMap<string, unknown>, slotsOf: (b: B) => Slots, news: (now: Slots, then: Slots, guess?: boolean) => Stack[], both: (m: B, t: B, more: Stack[]) => [B, Stack[]]): [string, B][] => {
    const out: [string, B][] = [], standing = [...blocks].flatMap(([key, id]) => (id === kind ? [key] : []));
    for (const key of new Set([...mine.keys(), ...theirs.keys(), ...standing])) {
      const m = mine.get(key), t = theirs.get(key), was = before.get(key), block = blocks.get(key), here = block === kind;
      if (block !== undefined && !here) {
        // Something else stands here now. What the leading history had in it falls, and what the other one has put in since.
        if (m !== undefined) spill.set(key, [...(own.get(key) ?? []), ...news(slotsOf(m), [])]);
        if (t !== undefined) lay(key, news(slotsOf(t), was !== undefined || m !== undefined ? slotsOf((was ?? m)!) : [], was === undefined));
      } else if (here && (m === undefined || t === undefined)) {
        // The box stands, and one side at most has it. If the leading history has taken it down, what was in it then is in its maker's pack.
        const whole = m ?? (was === undefined || t === undefined ? t : undefined);
        if (whole !== undefined || t === undefined) { out.push([key, whole ?? fresh()]); continue; }
        const [box, rest] = both(fresh(), t, news(slotsOf(t), slotsOf(was!)));
        lay(key, rest); out.push([key, box]);
      } else if (m !== undefined && t !== undefined) {
        const [box, rest] = both(m, t, news(slotsOf(t), slotsOf(was ?? m), was === undefined));
        lay(key, rest); out.push([key, box]);
      } else if (m !== undefined) {
        // The other maker broke this box, and the joined world has the gap. "Set", so that joining again adds nothing.
        if (was !== undefined) spill.set(key, [...(own.get(key) ?? []), ...news(slotsOf(m), [])]); else out.push([key, m]);
      } else if (t !== undefined) {
        if (was !== undefined || taken.has(key)) lay(key, news(slotsOf(t), was === undefined ? [] : slotsOf(was))); else out.push([key, t]);
      }
    }
    return out;
  };
  const chests = new Map(a.containers), ovens = new Map(a.furnaces);
  const containers = join(BLOCK.chest, () => emptySlots(CHEST), chests, new Map(b.containers), new Map(shared?.containers), ovens, (s) => s, added, (m, _t, more) => {
    const slots = copySlots(m);
    return [slots, more.map((s) => ({ ...s, count: addItem(slots, s.item, s.count, s.wear) })).filter((s) => s.count > 0)];
  });
  const furnaces = join(BLOCK.furnace, () => createFurnace(a.tick), ovens, new Map(b.furnaces), new Map(shared?.furnaces), chests, (f) => f.slots, addedTo, (m, t, more) => {
    const slots = copySlots(m.slots);
    return [{ ...m, slots }, more.flatMap((s) => stoke(slots, s, t.slots))];
  });
  const left = [...spill].filter(([, things]) => things.length);
  const { spill: _old, ...rest } = a;
  return {
    ...rest, containers, furnaces, lamps: places(a.lamps, b.lamps), ...(left.length ? { spill: left } : {}),
    // Fields the other history has sown go on growing, and water and sand that were on their way there still arrive.
    grows: places(a.grows, b.grows), dying: places(a.dying, b.dying), loose: places(a.loose, b.loose), wet: places(a.wet, b.wet),
    seen: [...new Set([...a.seen, ...b.seen])], cards: [...new Set([...a.cards, ...b.cards])],
    waylamps: a.waylamps.map((w, i) => (w.state !== "lit" && b.waylamps[i]?.state === "lit" ? b.waylamps[i] : w)),
  } satisfies Joined;
}

/** For the game that loads the world: things without a box lie at the maker's feet, where they cannot be missed, for as long as what falls in a faint. */
export function settle(state: unknown): unknown {
  const s = state as Joined | null;
  if (!s || typeof s !== "object" || !s.spill) return state;
  const { spill, ...rest } = s, { x, y, z } = s.player, at = y + 0.5, piles: Stack[] = [];
  let nextId = s.nextId;
  for (const [, things] of spill) for (const t of things) { const p = t.wear ? undefined : piles.find((o) => o.item === t.item && !o.wear); if (p) p.count += t.count; else piles.push({ ...t }); }
  const drops = piles.map((t) => (
    { id: nextId++, ...t, x, y: at, z, px: x, py: at, pz: z, vx: 0, vy: 0, vz: 0, age: 0, hold: 0, ground: false, fell: true }));
  return { ...rest, nextId, drops: [...s.drops, ...drops] } satisfies SimSnapshot;
}

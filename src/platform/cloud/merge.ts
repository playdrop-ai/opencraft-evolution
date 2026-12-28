/**
 * Joins two versions of the save document. Rules, in order of importance:
 *  - a world is only dropped when it was deleted and whoever deleted it had everything that is in it. Clocks of two
 *    devices do not agree, so times never decide it. A world that comes back can be deleted again, a lost one is lost;
 *  - independent Survival pack edits stay as two playable histories. Recent checkpoints travel with the world;
 *  - otherwise blocks merge by region and then by cell, so building in two places on two devices keeps both;
 *  - chests, furnaces and what else belongs to the place are joined, see sim-state.ts, and follow the block that won their cell. The
 *    maker's pack and position follow the only change to the pack, then the longer history;
 *  - a setting follows the side that changed it. The list of shared worlds is joined world by world, see known.ts.
 * What two versions have in common is never assumed. The stamps they carry prove it, or both count as new.
 * Everything here is synchronous and free of side effects.
 */
import { blankDoc, checkpoint, MAX_CHECKPOINTS, type Checkpoint, contains, covers, freeName, guestsOf, joinLines, keepBoth, lineOf, madeOf, pastOf, sameValue, type Gone, type Packed, type SaveDoc, type SavedWorld } from "./doc";
import { KNOWN, joinKnown } from "./known";
import { unpackState } from "./pack";
import { blocksAt, mergeRegion } from "./regions";
import { boxPlaces, joinStates, packChoice } from "./sim-state";

type Known = readonly (SavedWorld | undefined)[];
/** The stamp for a new version of a world that contains all of these. What a stamp promises is in doc.ts. */
export type Stamper = (id: string, from: readonly SavedWorld[]) => string;
/** Everything two versions have in common, as one version. Undefined when `known`, the versions at hand, has none like that. */
function sharedBy(mine: SavedWorld, theirs: SavedWorld, known: Known): SavedWorld | undefined {
  const a = lineOf(mine), b = lineOf(theirs), both = [...a.filter((s) => covers(b, s)), ...b.filter((s) => covers(a, s))];
  return known.find((w) => w && covers(a, w.stamp) && covers(b, w.stamp) && both.every((s) => covers(lineOf(w), s)));
}

/**
 * `mine` is the version on this device. The result keeps `mine.stamp` or `theirs.stamp` when nothing had to be joined.
 * `known` are older versions that are still at hand; the right one, if any, is found by the stamps.
 */
export function mergeWorld(known: Known, mine: SavedWorld, theirs: SavedWorld, stamp: (from: readonly SavedWorld[]) => string): SavedWorld {
  if (contains(mine, theirs)) return withBroken(mine, theirs.broken);
  if (contains(theirs, mine)) return withBroken(theirs, mine.broken);
  const base = sharedBy(mine, theirs, known);
  let broken = keepBoth(mine.broken ?? {}, theirs.broken ?? {});
  const aside = (name: string, part: Packed) => { broken = keepBoth(broken, { [name]: part }); };
  const mineLeads = mine.ticks >= theirs.ticks, lead = mineLeads ? mine : theirs, rest = mineLeads ? theirs : mine;
  const name = base && mine.name === base.name ? theirs.name : mine.name;
  const both = { name, made: Math.min(mine.made, theirs.made), at: Math.max(mine.at, theirs.at), stamp: stamp([mine, theirs]), past: pastOf([mine, theirs]), ...madeOf(mine, theirs) };
  const guest = guestsOf([...(mine.guest ?? []), ...(theirs.guest ?? [])]), guests = guest.length ? { guest } : {};
  // Edits are changes to one land, so those of two lands are never laid over each other: the longer history stays whole, the other goes aside whole.
  if (mine.gen !== theirs.gen) {
    for (const [key, text] of Object.entries(rest.regions)) aside(key, text);
    if (rest.state !== null) aside("state", rest.state);
    const { guest: _guest, broken: _broken, of: _of, ...whole } = lead;
    return withBroken({ ...whole, ...both, ...guests }, broken);
  }
  const regions: Record<string, string> = {};
  for (const key of [...new Set([...Object.keys(mine.regions), ...Object.keys(theirs.regions)])].sort()) {
    const text = mergeRegion(base?.regions[key], mine.regions[key], theirs.regions[key], !!base, (lost) => aside(key, lost));
    if (text !== undefined) regions[key] = text;
  }
  const [state, maker, split] = mergeState(base, lead, rest, regions, (lost) => aside("state", lost));
  // A chest and its contents, a crafted tool and its ingredients must never
  // be joined across two independently changed packs. Keep each world intact.
  const separate = !!split || (lead.state !== null && rest.state !== null && (lead.branch ?? "") !== (rest.branch ?? ""));
  if (separate) {
    const { of: _of, ...current } = lead;
    return withBroken({ ...current, ...both, ...guests, ...history(lead, rest, base, true) }, broken);
  }
  return withBroken({ ...both, ...history(maker, maker === lead ? rest : lead, base, false), seed: maker.seed, gen: maker.gen, mode: maker.mode, day: maker.day, ticks: maker.ticks, regions, state, ...guests }, broken);
}
/** A switched save is an independent branch. Keep the current checkpoint of
 * each, prefer either device's newer copy over an unchanged ancestor, and name
 * a new branch only when both devices independently changed the very same one.
 * Do not order versions by wall clock: two devices can disagree on the date. */
function history(a: SavedWorld, b: SavedWorld, base: SavedWorld | undefined, split: boolean): Pick<SavedWorld, "branch" | "alternates"> {
  const active = a.branch ?? "", chosen: Checkpoint[] = [];
  const branches = new Set([active]), stamps = new Set([a.stamp]);
  const keep = (c: Checkpoint) => {
    if (stamps.has(c.stamp) || chosen.length === MAX_CHECKPOINTS) return;
    const branch = branches.has(c.branch) ? c.stamp : c.branch;
    chosen.push({ ...c, branch }); branches.add(branch); stamps.add(c.stamp);
  };
  if (split) keep(checkpoint(b));
  const old = new Set(base?.alternates?.map(c => c.stamp));
  // A player can progress a world and then switch away from it. Its branch
  // name alone cannot tell whether their newly parked progress was seen.
  const superseded = (c: Checkpoint, other: SavedWorld, keepsCurrent: boolean) =>
    covers(lineOf(other), c.stamp) && !other.alternates?.some(o => o.stamp === c.stamp) &&
    (keepsCurrent || !!other.alternates?.some(o => o.branch === c.branch));
  // If the idle device advanced a parked world, keep its newer copy. Otherwise
  // two devices can each discard the other's only copy as already superseded.
  const forward = (c: Checkpoint): Checkpoint =>
    !split && c.stamp === base?.stamp && b.state !== null ? { ...checkpoint(b), branch: c.branch } : c;
  const pending = [
    ...(a.alternates ?? []).filter(c => !superseded(c, b, split)).map(forward),
    ...(b.alternates ?? []).filter(c => !superseded(c, a, true)),
  ];
  for (const c of pending) if (!old.has(c.stamp)) keep(c);
  for (const c of pending) keep(c);
  return { ...(active ? { branch: active } : {}), ...(chosen.length ? { alternates: chosen } : {}) };
}

/** Broken parts are carried on by every version, so a side without them never knew them. */
function withBroken(w: SavedWorld, more: SavedWorld["broken"]): SavedWorld {
  const broken = keepBoth(w.broken ?? {}, more ?? {}), n = Object.keys(broken).length;
  return n === Object.keys(w.broken ?? {}).length ? w : { ...w, broken };
}
function mergeState(base: SavedWorld | undefined, first: SavedWorld, second: SavedWorld, regions: Record<string, string>, lost: (state: Packed) => void): [Packed | null, SavedWorld, boolean?] {
  const lead = first.state, rest = second.state;
  if (lead === null || rest === null || lead === rest) return lead === null && rest !== null ? [rest, second] : [lead, first];
  const read = (s: Packed): object | null => { try { return unpackState(s) as object; } catch { return null; } };
  const a = read(lead), b = read(rest);
  if (!b) { lost(rest); return [lead, first]; }
  if (!a) { lost(lead); return [rest, second]; }
  const blocks = blocksAt(regions, boxPlaces(a, b));
  // A moved chest can leave no edit behind if its previous location is
  // natural air. Its old region still proves that the box was removed.
  const known = new Set(blocks.keys());
  if (base?.state) for (const key of blocksAt(base.regions, new Set()).keys()) known.add(key);
  const before = base?.state && read(base.state), choice = packChoice(a, b, before, known);
  if (choice === "split" && first.seed === second.seed && first.mode === second.mode) return [lead, first, true];
  const swap = choice === "other";
  const joined = joinStates(swap ? b : a, swap ? a : b, before, blocks);
  return [joined === a ? lead : joined as object, swap ? second : first];       // the text stays packed when there was nothing to join
}

export interface Merged {
  doc: SaveDoc;
  /** Worlds that were only on the other side. */
  added: string[];
  /** Worlds both sides had changed. */
  joined: string[];
}

/**
 * `base` is the last version of the small progress that both sides shared. `known` gives older versions of a world.
 *
 * `inCloud` is for a merge with what the cloud holds now, and only for that. It gives the stamp of a version that was in
 * the cloud before. Nobody writes there without having taken in what is there, so a world that has been deleted from the
 * cloud since was deleted by somebody who had that version, even if the list has forgotten it. The copy on a device
 * promises no such thing: another tab may delete a world there without knowing what the cloud already has.
 */
export function mergeDocs(base: SaveDoc | null, mine: SaveDoc, theirs: SaveDoc, stamp: Stamper, known: (id: string) => Known = () => [], inCloud: (id: string) => string | undefined = () => undefined): Merged {
  const doc = blankDoc(), added: string[] = [], joined: string[] = [], b = base ?? blankDoc();
  /** Deleted on one side, still there on the other: gone unless something happened to it that the first side never saw. */
  const stays = (w: SavedWorld, deleted: Gone | undefined, before?: string) => {
    const seen = (s: string) => s === before || covers(deleted!.was, s);
    return !deleted || !(seen(w.stamp) || (!!w.of?.length && w.of.every(seen)));
  };
  for (const id of new Set([...Object.keys(theirs.worlds), ...Object.keys(mine.worlds)])) {
    const m = mine.worlds[id], t = theirs.worlds[id];
    if (m && t) {
      const w = mergeWorld([...known(id), b.worlds[id]], m, t, (from) => stamp(id, from));
      doc.worlds[id] = w;
      if (w.stamp !== m.stamp && w.stamp !== t.stamp) joined.push(id);
    } else if (m ? stays(m, theirs.gone[id], inCloud(id)) : stays(t, mine.gone[id])) {
      doc.worlds[id] = m ?? t;
      if (!m) added.push(id);
    }
  }
  // Two different worlds may carry one name after a guest signs in. The newcomer from this device gets a number.
  const names = new Set<string>();
  for (const id of Object.keys(doc.worlds).sort((x, y) => Number(!!theirs.worlds[y]) - Number(!!theirs.worlds[x]))) {
    const w = doc.worlds[id], name = freeName(w.name, names);
    names.add(name);
    if (name === w.name) continue;
    const { of: _joined, ...rest } = w;
    doc.worlds[id] = { ...rest, name, stamp: stamp(id, [w]), past: pastOf([w]), ...madeOf(w) };
  }
  // A world this version cannot read is still somebody's world. It goes only when the player deleted that very text.
  const kept = (side: SaveDoc, deleted: Record<string, Gone>) => Object.fromEntries(Object.entries(side.unread)
    .filter(([id, v]) => deleted[id] === undefined || !sameValue(v, b.unread[id])));
  doc.unread = keepBoth(kept(theirs, mine.gone), kept(mine, theirs.gone));
  for (const side of [mine.gone, theirs.gone]) for (const [id, g] of Object.entries(side)) if (!doc.worlds[id] && !(id in doc.unread)) {
    const other = doc.gone[id];
    doc.gone[id] = other ? { at: Math.max(g.at, other.at), was: joinLines([...g.was, ...other.was]).slice(0, 40) } : g;
  }
  // Enough to cover any device that was away for a while, without growing for ever.
  doc.gone = Object.fromEntries(Object.entries(doc.gone).sort((x, y) => y[1].at - x[1].at).slice(0, 40));
  for (const side of [mine.goals, theirs.goals]) for (const [key, n] of Object.entries(side)) doc.goals[key] = Math.max(n, doc.goals[key] ?? 0);
  doc.prefs = { ...theirs.prefs };
  for (const [key, v] of Object.entries(mine.prefs)) {
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), changed = !base || !same(v, base.prefs[key]);
    if (!(key in theirs.prefs)) doc.prefs[key] = v;
    // One setting is as good as another, but this one is a list, and both sides may have learned something.
    else if (key === KNOWN && changed && !same(v, theirs.prefs[key])) doc.prefs[key] = base && same(theirs.prefs[key], base.prefs[key]) ? v : joinKnown(v, theirs.prefs[key]);
    else if (base && changed) doc.prefs[key] = v;
  }
  doc.asked = mine.asked || theirs.asked;
  return { doc, added, joined };
}

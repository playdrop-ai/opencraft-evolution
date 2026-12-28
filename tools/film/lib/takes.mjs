/**
 * What a film needs of each shot, and which takes can give it. A take is good when it was recorded from the same print, in the same size
 * and from the same words, and holds the looks and the frames that the cut asks for. Then it makes no difference which film it was
 * recorded for: a film with `borrow: ["trailer"]` takes from the trailer what it finds there.
 *
 * A shot with the interface on it (`ui: true`) holds words of the game, so it is taken once for every language of the film: `craft` in English
 * and `craft~fr` beside it. All other shots have one take for all languages, and the film without words shows the English ones.
 */
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { needsDepth } from "./masks.mjs";
import { picturesOf, textOf } from "./shot.mjs";
import { sourceFrame } from "./timeline.mjs";

/** The languages of the films. In the first one a take has the name of its shot. */
export const LANGUAGES = ["en", "fr"], HOME = LANGUAGES[0];
/** The languages in which a shot has to be taken for cuts in these ones. */
export const tongues = (shot, langs = [HOME]) => (shot.ui ? [...new Set(langs.map((l) => (l === "none" ? HOME : l)))] : [HOME]);
/** What the take of a shot is called in a language that `tongues` has named. */
export const takeName = (name, lang = HOME) => (lang === HOME ? name : `${name}~${lang}`);

/** Frames beyond the last one of a cut that the sound still hears: neighbours cross over within a quarter of a second. */
const TAIL = 12;

/** How far from its frame in the cut a block may break. Digging a little faster or slower must not stop a film. */
export const LATE = 24;
/** Of the frames in which a block breaks, the one that belongs to the impact in frame `goal`, or null when none is near. */
export const nearest = (frames, goal) => frames.filter((f) => Math.abs(f - goal) <= LATE).sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal) || a - b)[0] ?? null;

/**
 * What the film needs of each shot: the looks as the take calls them, how many frames, the three that are looked at, each with
 * the looks it is seen in, and the frames in which the cut has a block break.
 */
export function wanted(film, line) {
  const need = new Map(), of = (shot) => { if (!need.has(shot)) need.set(shot, { keys: new Set(), first: Infinity, last: 0 }); return need.get(shot); };
  line.pictures.forEach((p, i) => {
    const n = of(p.clip.shot), before = line.pictures[i - 1];
    for (const k of p.keys) n.keys.add(k);
    n.first = Math.min(n.first, sourceFrame(p, p.at)); n.last = Math.max(n.last, sourceFrame(p, p.end - 1));
    if (p.depth && (needsDepth(p.by) || p.clip.blows.length)) n.keys.add(p.depth);
    // Whoever stays whole is also looked for in the shot that is left.
    if (needsDepth(p.by) && before?.depth) of(before.clip.shot).keys.add(before.depth);
  });
  for (const [shot, style] of Object.values(film.desk?.takes ?? {})) { const n = of(shot); n.keys.add(style); n.first = Math.min(n.first, 0); n.last = Math.max(n.last, film.desk.frames - 1); }
  // The page of the looks tells of each whether it is ready, so none may be missing in the picture.
  for (const [shot, n] of need) if (film.shots[shot].screens?.length) for (const s of film.shots[shot].styles) n.keys.add(s);
  return new Map([...need].map(([shot, { keys, first, last }]) => {
    const seen = (f) => { const all = line.pictures.filter((p) => p.clip.shot === shot && sourceFrame(p, p.at) <= f && f <= sourceFrame(p, p.end - 1)).flatMap((p) => p.keys); return [...new Set(all.length ? all : [...keys].filter((k) => !/depth$/.test(k)))]; };
    const blows = [...new Set(line.clips.filter((c) => c.shot === shot).flatMap((c) => c.blows.filter((b) => b.place === "blow").map((b) => c.from + b.at)))];
    return [shot, { blows, keys: [...keys], to: Math.min(film.shots[shot].frames, last + 1 + TAIL), looks: [...new Set([first, Math.round((first + last) / 2), last])].map((f) => ({ frame: f, keys: seen(f) })) }];
  }));
}
/** Everything a shot can give. */
export const whole = (shot) => ({ keys: [...picturesOf(shot)].flatMap(([key, { depth }]) => (depth ? [key, depth] : [key])), to: shot.frames });

/** Why the take with this card cannot stand for this shot, or null when it can. Without a `print` any state of the game will do. A card that names no language is English. */
export function misfit(card, shot, { print, size, need = whole(shot), lang = HOME }) {
  if (!card) return "not recorded";
  if (print && card.print !== print) return "of another print of the game";
  if (card.size.join() !== size.join()) return `recorded in ${card.size.join("x")}`;
  if (textOf(card.spec) !== textOf(shot)) return "of an older text";
  if (shot.ui && (card.lang ?? HOME) !== lang) return `with the words of the game in "${card.lang ?? HOME}" instead of "${lang}"`;
  if (card.from !== 0) return `it begins at frame ${card.from}`;
  const lacks = need.keys.filter((k) => !card.streams[k]), short = need.keys.find((k) => card.streams[k]?.frames < need.to);
  return lacks.length ? `without ${lacks.join(", ")}` : short ? `only ${card.streams[short].frames} frames of ${need.to}` : null;
}
export const readJson = async (file) => { try { return JSON.parse(await readFile(file, "utf8")); } catch { return null; } };
export const cardOf = (folder) => readJson(join(folder, "take.json"));
/** Folders of all finished takes under `folder`, without those that somebody keeps beside the main one. */
export const takesIn = async (folder) => (existsSync(folder) ? (await readdir(folder)).filter((n) => !/[@.]/.test(n) && existsSync(join(folder, n, "take.json"))).sort().map((n) => join(folder, n)) : []);
/** The first of these folders with a take that fits, and what is wrong with the first one if none does. */
export async function findTake(folders, shot, want) {
  let first = null;
  for (const folder of folders) { const why = misfit(await cardOf(folder), shot, want); if (!why) return { folder }; first ??= why; }
  return { folder: null, why: first };
}

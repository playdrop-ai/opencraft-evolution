/**
 * The cut of a film: which picture stands when, and how one goes over into the next. A film says it like this:
 *
 *   cut: [
 *     { shot: "glide", frames: 900, looks: [
 *       { at: 0,   style: "pixel" },
 *       { at: 220, style: "voxel", by: "diagonal", over: 40 },
 *       { at: 700, split: { panes: ["pixel", "voxel", "toon", "real"], open: 20 } },
 *     ] },
 *     { shot: "friends", from: 30, frames: 300, by: "tiles", over: 30, looks: [{ at: 0, style: "Mira" }] },
 *   ]
 *
 * `at` counts frames from the start of the clip, `over` is the length of the transition in frames and `by` its kind; what
 * else stands there are options of that kind (see masks.mjs). Without `by` it is a hard cut. A transition begins at `at`:
 * the frame before is the old picture alone, the frame `at + over` the new one alone. While it runs, the old clip plays on.
 */
import { IMPACT, IMPACT_WORDS, LENGTH, heldFrame } from "./impact.mjs";
import { MIX_WORDS, TRANSITIONS, needsDepth } from "./masks.mjs";
import { picturesOf } from "./shot.mjs";
import { LAYOUTS } from "./split.mjs";

const RESERVED = new Set(["at", "style", "split", "by", "over", "shot", "take", "from", "frames", "looks", "impacts", "punch", "sound", "gain", "ears"]);
/** What each transition can be told. A word that nobody reads would silently change nothing. */
const OPTIONS = { diagonal: ["angle", "steps", "from", "glow"], tiles: ["side", "order", "way", "glow"], blocks: ["center", "order", "reach", "glow"], depth: ["back", "near", "glow"], ring: ["center", "width", "flat", "glow"] };

/** A list of pictures in order, each with its first frame in the film. Throws one error with everything that is wrong. */
export function layOut(film) {
  const wrong = [], pictures = [], clips = [];
  let start = 0;
  for (const [n, clip] of (film.cut ?? []).entries()) {
    const shot = film.shots[clip.shot], where = `clip ${n + 1} (${clip.shot})`;
    if (!shot) { wrong.push(`${where}: there is no such shot`); continue; }
    const from = clip.from ?? 0, frames = clip.frames ?? shot.frames - from, known = picturesOf(shot), looks = clip.looks ?? [{ at: 0, style: [...known.keys()][0] }];
    if (looks[0].at !== 0) wrong.push(`${where}: its first look must be at 0`);
    clips.push({ ...clip, n, from, frames, start, blows: blowsOf(clip, frames, (text) => wrong.push(`${where}, ${text}`)) });
    for (const [i, look] of looks.entries()) {
      // The first look of a clip takes its transition from the clip.
      const way = i ? look : clip, by = way.by ?? "cut", over = by === "cut" ? 0 : way.over ?? 30, options = Object.fromEntries(Object.entries(way).filter(([k]) => !RESERVED.has(k)));
      if (by !== "cut" && !TRANSITIONS[by]) wrong.push(`${where}, look ${i + 1}: unknown transition "${by}"`);
      for (const k of Object.keys(options)) if (TRANSITIONS[by] && !OPTIONS[by].includes(k) && !MIX_WORDS.includes(k)) wrong.push(`${where}, look ${i + 1}: "${by}" does not know "${k}", only ${[...OPTIONS[by], ...MIX_WORDS].join(", ")}`);
      if (look.split && !LAYOUTS.includes(look.split.layout ?? "quarters")) wrong.push(`${where}, look ${i + 1}: unknown layout "${look.split.layout}"`);
      if (!look.split && !look.style) wrong.push(`${where}, look ${i + 1}: needs a style or a split`);
      const keys = look.split ? look.split.panes : [look.style];
      for (const k of keys) if (!known.has(k)) wrong.push(`${where}, look ${i + 1}: the shot has no "${k}", only ${[...known.keys()].join(", ")}`);
      const { depth, player } = known.get(keys[0]) ?? {};
      if (needsDepth(by) && !depth) wrong.push(`${where}, look ${i + 1}: "${by}" follows the world, so the shot needs depth: true`);
      if (look.at >= frames) wrong.push(`${where}, look ${i + 1}: starts at ${look.at}, after the clip has ended`);
      pictures.push({ clip: clips.at(-1), at: start + look.at, keys, depth, player, split: look.split ?? null, by, over, options });
    }
    start += frames;
  }
  pictures.forEach((p, i) => {
    const next = pictures[i + 1], end = next ? next.at + next.over : start, { clip } = p, last = end - clip.start + clip.from, have = film.shots[clip.shot].frames;
    p.end = end;
    if (next && next.at <= p.at) wrong.push(`picture ${i + 2} does not start after picture ${i + 1}`);
    if (next && p.at + p.over > next.at) wrong.push(`picture ${i + 2} starts at ${next.at}, before the transition to picture ${i + 1} is over at ${p.at + p.over}`);
    if (last > have) wrong.push(`clip ${clip.n + 1} (${clip.shot}) needs ${last} frames of its shot, which has ${have}`);
  });
  if (!pictures.length) wrong.push("the film has no cut");
  if (wrong.length) throw new Error(`The cut has mistakes:\n${wrong.join("\n")}`);
  return { pictures, clips, frames: start };
}
/** What stands in one frame of the film: the picture, and the one before it while the transition runs. */
export function standsAt({ pictures }, frame) {
  let i = pictures.length - 1;
  while (i > 0 && pictures[i].at > frame) i--;
  const now = pictures[i], step = frame - now.at;
  return { now, before: i > 0 && step < now.over ? pictures[i - 1] : null, step };
}
/** The impacts of a clip in full words. `punch: false` on the clip takes them all out, `off: true` a single one. */
function blowsOf({ impacts = [], punch = true }, frames, bad) {
  const all = impacts.map((x, i) => {
    for (const k of Object.keys(x)) if (!IMPACT_WORDS.has(k)) bad(`impact ${i + 1}: unknown word "${k}", only ${[...IMPACT_WORDS].join(", ")}`);
    if (!Number.isInteger(x.at) || x.at < 0 || x.at >= frames) bad(`impact ${i + 1}: \`at\` is a frame of the clip, 0 to ${frames - 1}`);
    if (x.hold !== undefined && !(Number.isInteger(x.hold) && x.hold >= 0 && x.hold <= 4)) bad(`impact ${i + 1}: \`hold\` is 0 to 4 frames; more looks like a film that has stopped`);
    if (Array.isArray(x.place) && x.place.length !== 2 && x.place.length !== 3) bad(`impact ${i + 1}: \`place\` is "blow", somebody's name, a point [x, y, z] or a spot of the picture [0..1, 0..1]`);
    return { ...IMPACT, ...x };
  }).sort((a, b) => a.at - b.at);
  all.forEach((x, i) => { if (i && x.at - all[i - 1].at < LENGTH) bad(`impacts at ${all[i - 1].at} and ${x.at} are closer than ${LENGTH} frames; the second would fall into the first`); });
  return punch === false ? [] : all.filter((x) => !x.off);
}
/** Frame of the take that a picture shows in a frame of the film. Under a blow the scene is held for a moment and then catches up. */
export const sourceFrame = (picture, frame) => heldFrame(frame - picture.clip.start, picture.clip.blows) + picture.clip.from;

/** Turns beats of the music into frames. `length` seconds of a beat, `first` second of beat 0 in the film. */
export const beats = (length, first = 0, fps = 60) => (n) => Math.round((first + n * length) * fps);

/**
 * A piece of a clip that another film has cut: `frames` frames of it, from its own frame `from` on, with the looks and blows
 * that lie in them. So a short film shows a scene as its chapter cuts it, and follows when the chapter is changed. It has to
 * begin in a look that stands, and every change of look in it has to be over before it ends. A `gain` that is a line belongs to
 * the frames of the other film and stays behind.
 */
export function part(clip, from, frames, more = {}) {
  const { looks = [], impacts = [], by, over, gain, ...rest } = clip, end = from + frames, i = looks.findLastIndex((l) => l.at <= from), first = looks[i], no = (text) => { throw new Error(`A part of "${clip.shot}", frames ${from} to ${end}: ${text}`); };
  if (from < 0 || (clip.frames !== undefined && end > clip.frames)) no(`the clip has ${clip.frames} frames`);
  if (first && i > 0 && first.by && from > first.at && from < first.at + (first.over ?? 30)) no(`it begins inside the change of look at ${first.at}`);
  if (first?.split && from > first.at && (first.split.open || first.split.shut)) no(`it begins inside the split at ${first.at}`);
  const later = looks.slice(i + 1).filter((l) => l.at < end);
  for (const l of later) if (l.by && l.at + (l.over ?? 30) > end) no(`the change of look at ${l.at} is not over when it ends`);
  return {
    ...rest, ...(typeof gain === "number" ? { gain } : {}), from: (clip.from ?? 0) + from, frames,
    ...(first ? { looks: [first.split ? { at: 0, split: first.split } : { at: 0, style: first.style }, ...later.map((l) => ({ ...l, at: l.at - from }))] } : {}),
    impacts: impacts.filter((x) => x.at >= from && x.at < end).map((x) => ({ ...x, at: x.at - from })), ...more,
  };
}
/** The shots that a cut shows, each only in the looks it is seen in. Shared worlds stay as they are. */
export function needed(cut, shots) {
  const looks = new Map();
  for (const { shot, looks: list } of cut) { if (!shots[shot]) throw new Error(`There is no shot "${shot}"`); looks.set(shot, new Set([...(looks.get(shot) ?? []), ...list.flatMap((l) => (l.split ? l.split.panes : [l.style]))])); }
  return Object.fromEntries([...looks].map(([name, seen]) => [name, shots[name].players ? shots[name] : { ...shots[name], styles: ["pixel", "voxel", "toon", "real"].filter((s) => seen.has(s)) }]));
}

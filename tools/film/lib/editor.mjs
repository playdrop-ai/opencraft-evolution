/**
 * Makes the frames of a film from its takes. It reads recorded frames, checks each against the fingerprint the recorder wrote
 * down and mixes them where the cut asks for it. Any frame can be asked for, in any order.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { party, silhouette } from "./bodies.mjs";
import { FrameReader } from "./ff.mjs";
import { LENGTH, Punch } from "./impact.mjs";
import { Mixer, needsDepth, solidIn } from "./masks.mjs";
import { Splitter } from "./split.mjs";
import { LATE, nearest } from "./takes.mjs";
import { sourceFrame, standsAt } from "./timeline.mjs";

const stateId = (state) => state & 1023;
/** One take on disk: its card, the camera and the blows of each frame, and its streams read in order. */
export class TakeReader {
  constructor(folder, card) { this.folder = folder; this.card = card; this.open = new Map(); this.views = new Map(); }
  static async load(folder) {
    let card;
    try { card = JSON.parse(await readFile(join(folder, "take.json"), "utf8")); } catch { throw new Error(`There is no take in ${folder}. Record it first.`); }
    const take = new TakeReader(folder, card);
    for (const player of card.players?.map((p) => p.name) ?? [null]) {
      const views = [];
      for await (const line of createInterface({ input: createReadStream(join(folder, player ? `log-${player}.jsonl` : "log.jsonl")) })) { const { view: { camera, actors }, events } = JSON.parse(line), blows = events.filter((e) => e.type === "blockChanged" && e.by === 1 && stateId(e.edit.state) === 0).map(({ edit: { x, y, z } }) => [x + 0.5, y + 0.5, z + 0.5]); views.push({ camera, actors, blows }); }
      if (views.length < card.from + card.frames) throw new Error(`The log of ${folder} is shorter than the take`);
      take.views.set(player, views);
    }
    return take;
  }
  /** `player`: whose eyes, in a shared shot. */
  camera(frame, player = null) { return this.views.get(player)[this.card.from + frame].camera; }
  /** Camera and actors in a frame, for a look that may be told as player-look. */
  viewOf(key, frame) { const player = this.views.has(null) ? null : [...this.views.keys()].find((p) => key === p || key.startsWith(`${p}-`)); return this.views.get(player)[this.card.from + frame]; }
  /** The frames in which the maker breaks a block, counted as the cut counts them. */
  blowsOf(player = null) { return this.views.get(player).flatMap((v, f) => (v.blows.length ? [f - this.card.from] : [])); }
  /** The block that the maker broke in or near a frame, as its middle. That is where a blow has landed. */
  blowAt(frame, player = null) {
    const all = this.blowsOf(player), near = nearest(all, frame);
    if (near !== null) return this.views.get(player)[this.card.from + near].blows[0];
    throw new Error(`No block breaks within ${LATE} frames of frame ${frame} of ${this.folder}. ${all.length ? `Blows land in frames ${all.join(", ")}` : "Nobody breaks one in this shot"}. Name the \`place\` of the impact instead`);
  }
  /** Where an actor stands: "maker", a kind of creature (the first of it) or the name of a player. */
  whereIs(who, frame, player = null) {
    const a = this.views.get(player)[this.card.from + frame].actors.find((x) => x.kind === who || x.name === who);
    if (!a) throw new Error(`There is no "${who}" in frame ${frame} of ${this.folder}`);
    return [a.x, a.y + 0.8, a.z];
  }
  /** The room that somebody takes in a frame, with a mount or a rider; empty when they are not there. */
  bodies(names, frame, player = null) { return party(names, this.views.get(player)[this.card.from + frame].actors, this.card.spec?.title); }
  /** The raw picture of a frame. Frames are asked for in rising order most of the time; the last one is kept. */
  async frame(key, frame) {
    const stream = this.card.streams[key];
    if (!stream) throw new Error(`${this.folder} has no ${key}, only ${Object.keys(this.card.streams).join(", ")}`);
    if (frame < 0 || frame >= stream.frames) throw new Error(`${this.folder} has ${stream.frames} frames of ${key}, not number ${frame}`);
    let r = this.open.get(key);
    if (r?.held === frame) return r.pixels;
    // A few frames ahead it is quicker to read on than to open the file again.
    while (r && r.reader.at < frame && frame - r.reader.at <= 12) if (!(await r.reader.next())) break;
    if (!r || r.reader.at !== frame) {
      await r?.reader.close();
      this.open.set(key, (r = { reader: new FrameReader({ file: join(this.folder, stream.file), size: this.card.size, fps: this.card.fps, from: frame }) }));
    }
    const pixels = await r.reader.next();
    if (!pixels) throw new Error(`${stream.file} ended before frame ${frame}`);
    const hashes = stream.encoding === "compact-rgb" ? stream.decodedSha1 : stream.sha1;
    if (!hashes) throw new Error(`${this.folder}/${stream.file}: missing frame hashes, record this take again`);
    if (createHash("sha1").update(pixels).digest("hex") !== hashes[frame]) throw new Error(`${this.folder}/${stream.file}: frame ${frame} is not the one that was recorded`);
    r.held = frame; r.pixels = pixels;
    return pixels;
  }
  /** One frame out of the row, without disturbing whoever reads in order. */
  async peek(key, frame) {
    const { card } = this, reader = new FrameReader({ file: join(this.folder, card.streams[key].file), size: card.size, fps: card.fps, from: frame }), pixels = await reader.next();
    await reader.close();
    if (!pixels) throw new Error(`${this.folder} has no frame ${frame} of ${key}`);
    return pixels;
  }
  async close(key) { const r = this.open.get(key); if (r) { this.open.delete(key); await r.reader.close(); } }
  async closeAll() { for (const key of [...this.open.keys()]) await this.close(key); }
}

/** Makes single frames of a film. */
export class Desk {
  constructor(line, takes, size) { this.line = line; this.takes = takes; this.size = size; this.tools = new Map(); }
  buffer(name) { if (!this.tools.has(name)) this.tools.set(name, Buffer.alloc(this.size[0] * this.size[1] * 4)); return this.tools.get(name); }
  tool(picture, kind, make) { const key = `${kind}${this.line.pictures.indexOf(picture)}`; if (!this.tools.has(key)) this.tools.set(key, make()); return this.tools.get(key); }
  async picture(picture, frame, page) {
    const take = this.takes.get(picture.clip.shot), at = sourceFrame(picture, frame);
    if (!picture.split) return take.frame(picture.keys[0], at);
    const splitter = this.tool(picture, "split", () => new Splitter(picture.split, this.size));
    // Two panes may show the same stream. It is read once, or the second reader would find it already at the next frame.
    const pages = new Map(await Promise.all([...new Set(picture.keys)].map(async (k) => [k, await take.frame(k, at)])));
    return splitter.draw(picture.keys.map((k) => pages.get(k)), frame - picture.at, this.buffer(page));
  }
  /** The scene of a frame for everything that follows the world: its depth, its camera and how far one sees. */
  async world(picture, at, read = "frame") { const take = this.takes.get(picture.clip.shot); return { depth: await take[read](picture.depth, at), camera: take.camera(at, picture.player), far: take.card.far }; }
  /**
   * Who stays whole in a frame of a transition, as masks. Between two shots the body of the old one is looked for as well,
   * at the place and in the pose it had there. Panes of a split have no land of their own, so nobody is looked for in them.
   */
  async solids(now, before, frame, read = "frame", room = (name) => this.tool(now, `solid-${name}`, () => ({}))) {
    if (now.split || before.split) return [];
    const { center } = now.options, scene = async (p) => { const at = sourceFrame(p, frame), take = this.takes.get(p.clip.shot); return { take, at, player: p.player, ...(await this.world(p, at, read)) }; };
    const out = [];
    for (const name of solidIn(now.by, now.options)) {
      const scenes = [await scene(now), ...(before.clip.shot === now.clip.shot && sourceFrame(before, frame) === sourceFrame(now, frame) ? [] : [await scene(before)])];
      const found = silhouette(scenes.map((s) => ({ ...s, bodies: s.take.bodies([name], s.at, s.player) })), this.size, room(name));
      if (found) out.push({ ...found, now: name === center });
    }
    return out;
  }
  /** The mixer of a transition. It sees the world of the first and the last frame before it begins, to know where its front stands. */
  async mixer(now, before) {
    const key = `mix${this.line.pictures.indexOf(now)}`;
    if (!this.tools.has(key)) {
      const take = this.takes.get(now.clip.shot), { center } = now.options, start = sourceFrame(now, now.at), scene = async (step) => ({ ...(await this.world(now, start + step, "peek")), solids: await this.solids(now, before, now.at + step, "peek", () => ({})) }), ends = needsDepth(now.by) ? [await scene(0), await scene(now.over - 1)] : null;
      // A center may name somebody in the scene. The transition then starts where that one stands at its first frame.
      this.tools.set(key, new Mixer(now.by, { ...now.options, ...(typeof center === "string" ? { center: take.whereIs(center, start, now.player) } : {}) }, this.size, now.over, ends));
    }
    return this.tools.get(key);
  }
  async frame(frame) {
    const { now, before, step } = standsAt(this.line, frame);
    let out = await this.picture(now, frame, "after");
    if (before) {
      const mixer = await this.mixer(now, before), world = needsDepth(now.by) ? await this.world(now, sourceFrame(now, frame)) : {};
      out = mixer.mix(await this.picture(before, frame, "before"), out, step, world, this.buffer("out"), await this.solids(now, before, frame));
    }
    // The blow belongs to the clip that began last, also while the one before it is still being replaced.
    for (const impact of now.clip.blows) { const t = frame - now.clip.start - impact.at; if (t >= 0 && t < LENGTH) out = await this.punch(now, impact, out, t, sourceFrame(now, frame)); }
    return out;
  }
  async punch(picture, impact, out, t, at) {
    const take = this.takes.get(picture.clip.shot), key = `punch${this.line.clips.indexOf(picture.clip)}-${impact.at}`, { place } = impact, hit = picture.clip.from + impact.at;
    if (!this.tools.has(key)) this.tools.set(key, new Punch(impact, this.size, place === "blow" ? take.blowAt(hit, picture.player) : typeof place === "string" ? take.whereIs(place, hit, picture.player) : place));
    // In a split every pane has its own land, so the light falls off across the picture there.
    const world = picture.depth && !picture.split ? await this.world(picture, at) : null;
    // A blow named after somebody lights what stands around them. Their own colours stay.
    const named = typeof place === "string" && place !== "blow" ? [place] : [], skin = world && named.length ? silhouette([{ ...world, bodies: take.bodies(named, at, picture.player) }], this.size, this.tool(picture, "skin", () => ({}))) : null;
    return this.tools.get(key).draw(out, t, take.camera(at, picture.player), world, skin?.skin);
  }
}

/** Loads the takes that a cut needs and warns when they were not filmed from the same game. */
export async function takesFor(line, folderOf, size, say) {
  const takes = new Map(), prints = new Map();
  for (const { shot, take } of line.clips) if (!takes.has(shot)) {
    const t = await TakeReader.load(folderOf(shot, take));
    if (t.card.size.join() !== size.join()) throw new Error(`${shot} was recorded in ${t.card.size.join("x")}, the film is ${size.join("x")}`);
    takes.set(shot, t); prints.set(t.card.print, [...(prints.get(t.card.print) ?? []), shot]);
  }
  if (prints.size > 1) say(`Careful: these takes show different states of the game: ${[...prints].map(([p, s]) => `${p} (${s.join(", ")})`).join(", ")}`);
  return takes;
}

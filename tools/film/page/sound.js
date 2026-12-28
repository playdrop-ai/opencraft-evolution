/**
 * Renders the sound of a film in Chrome, faster or slower than life but always the same. It gives the game's own
 * AudioDirector an offline context and replays the log of a take to it, frame by frame: the same view, the same events, at
 * the same times as in the picture. The director cannot tell this from a game that runs.
 *
 * Members it touches that TypeScript calls private: AudioDirector.touch, play, band and bank.
 */
import { stateId } from "../../../src/contract.ts";
import { AudioDirector } from "../../../src/audio/index.ts";
import { playNote } from "../../../src/audio/director.ts";
import { noteFor } from "../../../src/audio/instruments.ts";
import { dice } from "../../../src/audio/synth.ts";
import { BLOCKS } from "../../../src/content/blocks.ts";

const RATE = 48000, FPS = 60;
/** Quiet start of every rendering, cut off later. The director opens its master gently in the first quarter second. */
const HEAD = 1;
/**
 * Samples by which everything leaves the director late: its compressor looks 6 ms ahead, and Chrome pays for that with a
 * delay. In play nobody can tell; in a film it is taken off, so that a sound begins with its frame.
 */
const LATE = 288;

/** Waits until every clip that was asked for is made. In the game a sound that is not ready in time is left out. */
const made = async (d) => { while (d.stats().waiting) await new Promise((done) => setTimeout(done, 2)); };

/** Runs `each(second)` at every step of an offline context, before the sound of that step is rendered. */
async function render(d, context, seconds, every, each) {
  const steps = Math.floor(seconds / every);
  let fail;
  const failed = new Promise((_, no) => { fail = no; });
  const step = async (n) => {
    await each(n * every); await made(d);
    // The context stops at the next whole block of 128 samples, so a sound starts at most 2.7 ms after its picture.
    if (n + 1 < steps) context.suspend((n + 1) * every).then(() => step(n + 1)).then(() => context.resume()).catch(fail);
  };
  await step(0);
  const sound = await Promise.race([context.startRendering(), failed]);
  d.destroy();
  return sound;
}
function director(seconds, levels, seed, familyAt) {
  const context = new OfflineAudioContext(2, Math.ceil(seconds * RATE) + LATE, RATE), d = new AudioDirector(familyAt, { context, random: dice(seed), threads: false });
  d.setLevels(levels); d.unlock();
  return { context, d };
}
/** Sends a part of a rendering: left samples, then right ones. */
async function send(sound, from, length, name) {
  const both = new Float32Array(length * 2);
  for (const c of [0, 1]) both.set(sound.getChannelData(c).subarray(from + LATE, from + LATE + length), c * length);
  const answer = await fetch(`/put?name=${name}`, { method: "POST", body: new Blob([both]) });
  if (!answer.ok) throw new Error(await answer.text());
}

/** The land in earshot, taken back to how it was before the first of `rows`. */
function landOf(cells, { from: [x0, y0, z0], size: [nx, ny, nz] }) {
  const place = (x, y, z) => { const a = x - x0, b = y - y0, c = z - z0; return a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz ? -1 : a + nx * (c + nz * b); };
  const edits = (row) => row.events.filter((e) => e.type === "blockChanged").map((e) => e.edit), put = (e, state) => { const i = place(e.x, e.y, e.z); if (i >= 0) cells[i] = state; };
  return {
    familyAt: (x, y, z) => { const i = place(x, y, z); return i < 0 ? "" : BLOCKS[stateId(cells[i])]?.family ?? ""; },
    undo: (row) => { for (const e of edits(row).reverse()) put(e, e.before); },
    apply: (event) => { if (event.type === "blockChanged") put(event.edit, event.edit.state); },
  };
}

const film = {
  /**
   * What is heard in one clip: steps, tools, blocks, creatures, wind. `rows` of the log are asked for by number. The scene
   * runs `lead` frames before the cut, so that the air of a place is there at once and does not fade in, and `tail` frames
   * after it. Where the take has no pictures for that, its first or last one stands still.
   */
  async world({ n, from, frames, lead, tail, have, land: box, levels, seed }) {
    const first = Math.max(0, from - lead), last = Math.min(have, from + frames + tail), [text, cells] = await Promise.all([fetch(`/rows?clip=${n}&from=${first}`).then((r) => r.text()), fetch(`/land?clip=${n}`).then((r) => r.arrayBuffer())]);
    const rows = text.trim().split("\n").map((line) => JSON.parse(line)), land = landOf(new Uint16Array(cells), box);
    for (let i = rows.length - 1; i >= 0; i--) land.undo(rows[i]);
    const all = lead + frames + tail, seconds = HEAD + all / FPS, { context, d } = director(seconds, { ...levels, music: 0 }, seed, land.familyAt), touch = d.touch.bind(d), log = [];
    let view = null, feet = null;
    // The game puts your own steps into your own ears. A camera that stands away from the maker hears them from there.
    d.touch = (stuff, kind, o) => touch(stuff, kind, o.at === null && feet ? { ...o, at: feet } : o);
    const play = d.play.bind(d);
    d.play = (id, o, pool) => { const done = play(id, o, pool); log.push([Math.round((context.currentTime - HEAD - lead / FPS) * 1000) / 1000, id, done]); return done; };
    await made(d);
    const sound = await render(d, context, seconds, 1 / FPS, (t) => {
      const f = Math.round((t - HEAD) * FPS) + from - lead, row = f >= first && f < last ? rows[f - first] : null;
      view = row?.view ?? { ...(view ?? rows[0].view), dt: 1 / FPS };
      for (const e of row?.events ?? []) {
        land.apply(e);
        const c = view.camera; feet = e.type === "step" && Math.hypot(e.x - c.x, e.y - c.y, e.z - c.z) > 3 ? { x: e.x, y: e.y, z: e.z } : null;
        d.event(e); feet = null;
      }
      for (const cue of row?.cues ?? []) d.cue(cue);
      d.update(view);
    });
    await send(sound, HEAD * RATE, (all / FPS) * RATE, `world${n}`);
    return { log: log.filter(([t]) => t >= -0.02) };
  },
  /** A piece of music through the game's own voices and hall. `notes` are timed from the start of this rendering. */
  async music({ name, notes, seconds, levels, seed }) {
    const { context, d } = director(HEAD + seconds, { ...levels, effects: 0, ambience: 0 }, seed, () => ""), clip = (n) => noteFor(n.inst, n.note).id;
    for (const id of new Set(notes.map(clip))) void d.bank.hold(id);
    await made(d);
    let i = 0, lost = 0;
    const sound = await render(d, context, HEAD + seconds, 0.1, (t) => { for (; i < notes.length && notes[i].at + HEAD < t + 0.35; i++) if (!playNote(d.band, d.bank.get(clip(notes[i])), { ...notes[i], at: notes[i].at + HEAD }, 1)) lost++; });
    await send(sound, HEAD * RATE, seconds * RATE, name);
    return { lost };
  },
  /** Single sounds of the game at exact places, such as a stroke on a change of style. */
  async cues({ list, seconds, levels, seed }) {
    const { context, d } = director(HEAD + seconds, { ...levels, music: 0, ambience: 0 }, seed, () => ""), silent = [];
    for (const { id } of list) void d.bank.hold(id);
    await made(d);
    for (const { id } of list) if (!d.bank.has(id)) silent.push(id);
    const left = list.map((c) => ({ ...c, t: c.at / FPS + HEAD })).sort((a, b) => a.t - b.t);
    const sound = await render(d, context, HEAD + seconds, 0.1, (t) => { while (left.length && left[0].t < t + 0.35) { const c = left.shift(); d.play(c.id, { db: c.gain ?? 0, speed: c.speed ?? 1, pan: c.pan ?? 0, weight: 9, after: Math.max(0, c.t - context.currentTime) }); } });
    await send(sound, HEAD * RATE, seconds * RATE, "cues");
    return { silent };
  },
};
window.film = film;

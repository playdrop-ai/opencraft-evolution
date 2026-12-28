import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BED_IDS } from "../src/audio/ambience";
import { empty, pack, spread, squeeze } from "../src/audio/pack";
import { INSTRUMENTS, ZONES, noteKey } from "../src/audio/instruments";
import { STUFF, TAKES, TOUCHES, materialKey } from "../src/audio/materials";
import { allIds, make, render as fresh, renderSliced } from "../src/audio/render";
import { midi, type Clip } from "../src/audio/synth";
import { faults, measure, spectrum, wav, unwav, type Report, type Sound } from "../tools/listen/measure";

/** These tests count what is done: steps, clips, notes, drops. The machine may be as busy as it likes, so the clock gets no say. */
vi.setConfig({ testTimeout: 600_000 });
const sound = (c: Clip): Sound => ({ rate: c.rate, channels: c.right ? [c.data, c.right] : [c.data], loop: c.loop });
/** Every clip is made and measured once in this file, and the runner may speak in between: on a busy machine it gives up on a file that is silent for a minute. */
const clips = new Map<string, Clip>(), reports = new Map<string, Report>(), breathe = () => new Promise<void>((r) => { setImmediate(r); });
const render = (id: string): Clip | null => { let c = clips.get(id) ?? null; if (!c) { c = fresh(id); if (c) clips.set(id, c); } return c; };
const report = async (id: string): Promise<Report> => { let r = reports.get(id); if (!r) { await breathe(); reports.set(id, (r = measure(sound(render(id)!)))); } return r; };

describe("the meter", () => {
  it("agrees with the reference: a full-scale 997 Hz tone in one channel reads -3 LUFS and 0 dBTP", () => {
    const data = Float32Array.from({ length: 48000 * 4 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / 48000)), r = measure({ rate: 48000, channels: [data] });
    expect(r.integrated).toBeCloseTo(-3, 0); expect(r.truePeak).toBeCloseTo(0, 1); expect(r.dc).toBeLessThan(-80);
  });
  it("reads back the files it writes", () => { const s = sound(render("ui.open")!), b = unwav(wav(s)); expect(b.rate).toBe(s.rate); for (let i = 0; i < 2000; i += 97) expect(b.channels[0][i]).toBeCloseTo(s.channels[0][i], 5); });
});

describe("clips", () => {
  it("has no click, offset, clipping or broken loop anywhere", async () => {
    const bad: string[] = []; for (const id of allIds()) if (!id.startsWith("hall")) for (const f of faults(await report(id), !!render(id)!.loop)) bad.push(`${id}: ${f}`);
    expect(bad).toEqual([]);
  });
  it("keeps each kind of sound at one loudness, so the mix can be built on it", async () => {
    const want = { step: -33.5, dig: -27.5, break: -22.5, place: -24.5, row: -33.5 };
    for (const s of STUFF) for (const t of TOUCHES) for (let i = 0; i < TAKES[t]; i++) expect(Math.abs((await report(materialKey(s, t, i))).momentary - want[t]), `${s} ${t} ${i}`).toBeLessThan(0.8);
  });
  it("does not hit harder than it is loud", async () => { for (const s of STUFF) for (const t of ["step", "dig"] as const) { const r = await report(materialKey(s, t, 0)); expect(r.truePeak - r.momentary, `${s} ${t}`).toBeLessThan(22); } });
  it("leaves enough above 350 Hz for the loudspeaker of a phone", async () => {
    for (const id of allIds().filter((i) => /^m\..*\.0$|^(pickup|ui\.|waylamp|dawn|dusk|storm|hurt|card|lamp|gold|flame|gust|ring|well)|^c\..*idle$/.test(i))) expect((await report(id)).phoneLoss, id).toBeLessThan(10);
  });
  it("loses nothing to the ear when it is packed: the rounding stays 80 dB under the clip in loudness and 77 dB in energy, as pack.ts says, and packing it again changes nothing", async () => {
    let worst = Infinity, which = "", least = Infinity, whose = "";
    for (const id of allIds()) {
      const c = render(id)!, s = sound(c), p = pack(c), back = s.channels.map((x) => new Float32Array(x.length)); p.channels.forEach((x, i) => spread(x, p.step, back[i]));
      const again = squeeze(back, c.rate); expect(again.channels.every((x, i) => x.every((v, k) => v === p.channels[i][k])), id).toBe(true);
      const under = (await report(id)).momentary - measure({ ...s, channels: back.map((x, i) => x.map((v, k) => v - s.channels[i][k])) }).momentary; if (under < worst) { worst = under; which = id; }
      let clip = 0, lost = 0; for (const [i, x] of s.channels.entries()) for (let k = 0; k < x.length; k++) { clip += x[k] * x[k]; lost += (back[i][k] - x[k]) ** 2; } const energy = 10 * Math.log10(clip / lost); if (energy < least) { least = energy; whose = id; }
      // What is done with is given back at once, not left to the garbage collector.
      empty(p.channels); expect(p.channels.every((x) => x.length === 0), id).toBe(true);
    }
    expect(worst, which).toBeGreaterThan(80); expect(least, whose).toBeGreaterThan(77); expect(whose).toBe("i.thread.6");
    // The comment says how it is measured, and both numbers.
    const said = readFileSync(resolve(__dirname, "../src/audio/pack.ts"), "utf8").split("*/")[0]; for (const words of ["BS.1770", "loudest 0.4 s", "80 dB", "energy over the whole clip", "77 dB", "i.thread.6"]) expect(said).toContain(words);
  });
  it("survives being added to one channel", async () => { for (const id of allIds()) { const c = render(id)!; if (c.right && !id.startsWith("hall")) expect((await report(id)).monoLoss, id).toBeLessThan(5); } });
  it("tunes strings, glass and held notes to a few cents", async () => {
    for (const inst of INSTRUMENTS) {
      if (inst === "drum") continue;
      for (let z = 0; z < ZONES[inst].count; z++) {
        await breathe(); const c = render(noteKey(inst, z))!, want = midi(ZONES[inst].low + z * ZONES[inst].step), s = spectrum(sound(c)), bin = c.rate / (s.length * 2), from = Math.floor((want * 0.97) / bin), to = Math.ceil((want * 1.03) / bin);
        // Middle of the energy around the first partial, because the held notes are small crowds.
        let e = 0, m = 0; for (let k = from; k <= to; k++) { e += s[k]; m += s[k] * k * bin; }
        expect(Math.abs(1200 * Math.log2(m / e / want)), noteKey(inst, z)).toBeLessThan(9);
      }
    }
  });
  it("fits its loops and its whole library into little memory", () => {
    const size = (id: string) => { const c = render(id)!; return c.data.byteLength + (c.right?.byteLength ?? 0); };
    for (const b of BED_IDS) expect(size(`bed.${b}`)).toBeLessThan(1e6);
    expect(allIds().reduce((a, id) => a + size(id), 0)).toBeLessThan(45e6);
  });
});

describe("without a worker", () => {
  // Steps are counted, not seconds: a clip that can be left six times can be left on any machine.
  it("makes long clips in many small steps", () => {
    for (const id of ["waylamp.deep", "waylamp", "storm", "dawn", "bed.hush", "i.pad.0", "c.dimming.idle", "ring.whole", "well", "storm.split"]) { const m = make(id)!; expect("next" in m, id).toBe(true); let n = 0; if ("next" in m) while (n < 6 && !m.next().done) n++; expect(n, id).toBe(6); }
  });
  it("gives the page its turn whenever a slice is used up, and makes the same clip", async () => {
    // A clock that only moves when it is read: two of its milliseconds for each step, three for a slice.
    let pauses = 0, reads = 0, steps = 0; const m = make("gold")!; if ("next" in m) while (!m.next().done) steps++;
    const c = await renderSliced("gold", 3, async () => { pauses++; }, () => 2 * reads++); expect(steps).toBeGreaterThan(5); expect(pauses).toBe(Math.floor(steps / 2)); expect(c!.data).toEqual(fresh("gold")!.data);
  });
});

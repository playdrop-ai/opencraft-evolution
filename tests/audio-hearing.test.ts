/** Loudness over an evening, as an ear would have it (tools/listen/hearing.ts). `tools/listen/run.mjs hear` measures half an hour in Chrome; this keeps what was repaired with it. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CREATURE_KINDS } from "../src/content/creatures";
import { render } from "../src/audio/render";
import { hear } from "../src/audio/space";
import { FakeBuffer, QuickWorker } from "../tools/listen/fake";
import { ear, margin, moment, sum, type Speaker } from "../tools/listen/hearing";
import type { Sound } from "../tools/listen/measure";
import { Stand } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });
const RATE = 24000, ON: readonly Speaker[] = ["phone", "headphones"], mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length, mid = (v: readonly number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
/** A sine of 0 dB here arrives at 83 dB, see hearing.ts. */
const tone = (f: number, level: number): Sound => ({ rate: RATE, channels: [Float32Array.from({ length: RATE }, (_, i) => 10 ** ((level - 83) / 20) * Math.sin((2 * Math.PI * f * i) / RATE))] });
const noise = (low: number, high: number, level: number): Sound => { const x = new Float32Array(RATE * 2); for (let j = 0; j < 160; j++) { const f = low + ((high - low) * j) / 160, p = (j * j * 2.399) % 6.283; for (let i = 0; i < x.length; i++) x[i] += Math.sin((2 * Math.PI * f * i) / RATE + p); } const g = 10 ** ((level - 83) / 20) / Math.SQRT2 / Math.sqrt(mean([...x].map((v) => v * v))); return { rate: RATE, channels: [x.map((v) => v * g)] }; };
const heard = (s: Sound) => { const m = ear(s, "headphones").rows.slice(4, -4).map(moment); return { loud: mean(m.map((x) => x.loud)), sharp: mean(m.map((x) => x.sharp)) }; };

describe("the ear", () => {
  it("knows its units: 1 sone, twice as loud for ten decibels, 1 acum, and a hiss that is sharper", () => {
    expect(heard(tone(1000, 40)).loud).toBeCloseTo(1, 1); for (const l of [50, 60, 70]) expect(heard(tone(1000, l)).loud / heard(tone(1000, l - 10)).loud).toBeGreaterThan(1.9); expect(heard(tone(1000, 70)).loud).toBeLessThan(9.5);
    expect(heard(noise(920, 1080, 60)).sharp).toBeCloseTo(1, 1); expect(heard(noise(5000, 9000, 60)).sharp).toBeGreaterThan(3); expect(heard(tone(200, 60)).sharp).toBeLessThan(0.5);
    // Spread over the whole range the same energy is much louder than in one band. That is why wind is louder than its meter says.
    expect(heard(noise(100, 10000, 60)).loud).toBeGreaterThan(2.5 * heard(noise(920, 1080, 60)).loud);
  });
  it("loses a tone in noise of its own pitch, not in noise of another, and the low half of everything on a phone", () => {
    const at = (s: Sound, on: Speaker = "headphones") => ear(s, on).rows[20], band = at(noise(920, 1080, 60)); expect(margin(at(tone(1000, 50)), [band], "headphones")).toBeLessThan(0); expect(margin(at(tone(1000, 62)), [band], "headphones")).toBeGreaterThan(0); expect(margin(at(tone(4000, 40)), [band], "headphones")).toBeGreaterThan(3);
    expect(moment(at(tone(120, 60), "phone")).loud).toBeLessThan(0.2 * moment(at(tone(120, 60))).loud); expect(moment(at(tone(1000, 60), "phone")).loud).toBeCloseTo(moment(at(tone(1000, 60))).loud, 0);
  });
});

/** What a clip does at the end of the line: the gains of the director's own buses, and those of `more`. */
const bus = async () => { const s = new Stand(() => "earth"); await s.idle(); const { buses } = s.inner, g = { effects: buses.effects.gain.value, ambience: buses.ambience.gain.value }; s.end(); return g; };
const played = (id: string, gain: number, copies = 1): Sound => { const c = render(id)!, k = c.rate / RATE, out = new Float32Array(Math.floor(c.data.length / k)); for (let i = 0; i < out.length; i++) { const at = i * k, j = Math.floor(at), f = at - j; out[i] = (c.data[j] * (1 - f) + (c.data[Math.min(c.data.length - 1, j + 1)] ?? 0) * f) * gain * Math.sqrt(copies); } return { rate: RATE, channels: [out] }; };
/** Each bed is played twice at once, see LoopDeck. */
const air = (id: string, gain: number, on: Speaker) => ear(played(`bed.${id}`, gain, 2), on).rows;

describe("an evening", () => {
  it("lets the call of every creature stand well out of the wind at twelve blocks, on a phone and on headphones", async () => {
    const g = await bus(), far = hear({ x: 0, y: 0, z: 0, yaw: 0 }, { x: 0, y: 0, z: -12 }, 0, 0).gain, lost: string[] = [];
    for (const on of ON) for (const bed of ["meadow", "forest", "desert"]) {
      const wind = air(bed, g.ambience, on); for (const kind of CREATURE_KINDS) for (const say of ["idle", "idle2"]) {
        const call = ear(played(`c.${kind}.${say}`, far * g.effects), on).rows, best = [0, 150, 300, 450].map((from) => Math.max(...call.map((row, i) => margin(row, [wind[(from + i) % wind.length]], on)))); if (mid(best) < 8.5) lost.push(`${kind} ${say} in ${bed} on ${on}: ${mid(best).toFixed(1)}`);
      }
    }
    expect(lost).toEqual([]);
  });
  it("keeps calm places calm: wind alone stays under 15 sone on a phone, and a storm is nearly half as loud again", async () => {
    const g = await bus(), s = new Stand(() => "earth"); await s.idle(); const storm = { id: 9, kind: "dimming" as const, x: 2, y: 68, z: 2, action: "idle" as const, actionTime: 1 }; for (let i = 0; i < 40; i++) s.frame(0.05, [storm]); const threat = (s.director as unknown as { threatGain: { gain: { value: number } } }).threatGain.gain.value; s.end();
    for (const on of ON) {
      const loud = (rows: Float64Array[]) => mid(rows.map((r) => moment(r).loud)), gale = air("storm", g.ambience * threat, on), calm: number[] = [], rise: number[] = [];
      for (const bed of ["meadow", "forest", "desert", "wetland", "heights"]) { const wind = air(bed, g.ambience, on), n = Math.min(wind.length, gale.length), one = loud(wind), both = loud(Array.from({ length: n }, (_, i) => sum([wind[i], gale[i]]))); calm.push(one); rise.push(both / one); }
      // Before: 16.6 and 17.5 sone, and a storm that added a third.
      expect(mean(calm), on).toBeLessThan(on === "phone" ? 15 : 16); expect(mean(rise), on).toBeGreaterThan(1.45); expect(Math.min(...rise), on).toBeGreaterThan(1.35);
    }
  });
  it("sets feet softer than hands, and no ground under them hisses", async () => {
    const g = await bus(), top = (id: string) => { const m = ear(played(id, g.effects), "phone").rows.map(moment); return m.reduce((a, b) => (b.loud > a.loud ? b : a)); };
    for (const stuff of ["turf", "earth", "sand", "rock", "wood", "leaf", "frost", "plant"]) { const all = (touch: string) => [0, 1, 2].map((take) => top(`m.${stuff}.${touch}.${take}`)), step = all("step"); expect(mean(step.map((x) => x.loud)), stuff).toBeLessThan(0.85 * mean(all("dig").map((x) => x.loud))); expect(Math.max(...step.map((x) => x.sharp)), stuff).toBeLessThan(2.3); }
  });
});

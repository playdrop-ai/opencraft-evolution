import { describe, expect, it, vi } from "vitest";
import { bandIds, noteFor } from "../src/audio/instruments";
import { allIds, make, render } from "../src/audio/render";
import { MOODS, PLANS, Programme, compose, pickMood } from "../src/audio/score";

/** These tests count what is done: steps, clips, notes, drops. The machine may be as busy as it likes, so the clock gets no say. */
vi.setConfig({ testTimeout: 600_000 });

/** Lets the runner speak between two clips. On a busy machine it gives up on a file that is silent for a minute. */
const breathe = () => new Promise<void>((r) => { setImmediate(r); });

describe("sounds", () => {
  const ids = allIds();
  it("renders every clip clean, audible and short enough for a phone", async () => {
    let effects = 0; const bad: string[] = [];
    for (const id of ids) {
      await breathe(); const clip = render(id); if (!clip) { bad.push(`${id} missing`); continue; }
      for (const data of clip.right ? [clip.data, clip.right] : [clip.data]) {
        let peak = 0, sum = 0, mean = 0; for (const v of data) { peak = Math.max(peak, Math.abs(v)); sum += v * v; mean += v; }
        const rms = Math.sqrt(sum / data.length);
        if (!Number.isFinite(sum) || peak > 0.83 || peak < 0.02 || rms < 0.002 || Math.abs(mean / data.length) > 0.002) bad.push(`${id} peak ${peak.toFixed(2)} rms ${rms.toFixed(4)}`);
        if (clip.loop) { const d = data, n = d.length; let step = 0; for (let i = 1; i < n; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1])); if (Math.abs(d[0] - d[n - 1]) > step * 1.05) bad.push(`${id} seam`); if (data.byteLength > 1e6) bad.push(`${id} too big`); }
        else { effects += data.byteLength; if (Math.abs(data[0]) > 0.004 || Math.abs(data.at(-1)!) > 0.004) bad.push(`${id} clicks`); }
      }
    }
    expect(bad).toEqual([]); expect(effects).toBeLessThan(32e6);
  });
  // One short clip of every maker, so this costs little: what differs would differ in the first sample that is thrown.
  it("is the same every time", () => {
    for (const id of ["m.rock.dig.1", "t.shovel.0", "c.chicken.idle", "l.thimble.0", "gust.draw", "gold", "i.thread.4", "i.drum.1"]) { const a = render(id)!, b = render(id)!; let differ = a.data.length === b.data.length ? 0 : 1; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) differ++; expect(differ, id).toBe(0); }
    // Of a loop only the way it is made: the same number of steps, whatever the machine does.
    const steps = (id: string) => { const m = make(id)!; let n = 0; if ("next" in m) while (n < 6 && !m.next().done) n++; return n; }; expect(steps("bed.hush")).toBe(steps("bed.hush")); expect(steps("bed.hush")).toBeGreaterThan(3);
  });
  it("gives each material, tool and creature its own sound", async () => {
    const sums: string[] = []; for (const id of ids) if (/^[mct]\./.test(id)) { await breathe(); sums.push(render(id)!.data.reduce((a, v) => a + Math.abs(v), 0).toFixed(4)); }
    expect(new Set(sums).size).toBe(sums.length);
  });
});

describe("score", () => {
  it("writes notes in range, in order and with rests", () => {
    for (const mood of MOODS) {
      const plans = PLANS.filter((p) => p.mood === mood && !p.cue); expect(plans.length, mood).toBeGreaterThan(0);
      for (const p of plans) {
        const { notes, sections, ends } = compose(p, 10, 5);
        expect(notes.length, p.name).toBeGreaterThan(40); expect(ends - 10, p.name).toBeGreaterThan(80); expect(ends - 10, p.name).toBeLessThan(260); expect(sections.length, p.name).toBeGreaterThan(4);
        for (const [i, n] of notes.entries()) {
          const s = noteFor(n.inst, n.note); expect(bandIds()).toContain(s.id); expect(s.speed).toBeGreaterThan(0.6); expect(s.speed).toBeLessThan(1.7);
          expect(n.loud).toBeGreaterThan(0); expect(n.loud).toBeLessThan(1.1); expect(n.at).toBeGreaterThanOrEqual(i ? notes[i - 1].at : 10); expect(Math.abs(n.pan)).toBeLessThanOrEqual(1);
        }
        expect(new Set(notes.map((n) => n.note)).size, p.name).toBeGreaterThan(6);
      }
    }
  });
  it("does not play missed notes in a heap after a stall", () => { const p = new Programme(1); for (let t = 0; t < 20; t += 0.1) p.next(t, t + 0.3, "day", "plains"); expect(p.next(100, 100.3, "day", "plains").notes.length).toBeLessThan(6); });
  it("follows the world", () => {
    const v = { dayPhase: 0.2, region: "plains", hush: 0 };
    expect(pickMood(v, 1e9)).toBe("day"); expect(pickMood({ ...v, dayPhase: 0.47 }, 1e9)).toBe("dusk"); expect(pickMood({ ...v, dayPhase: 0.75 }, 1e9)).toBe("night");
    expect(pickMood({ ...v, region: "Caves" }, 1e9)).toBe("underground"); expect(pickMood({ ...v, below: true }, 1e9)).toBe("underground"); expect(pickMood(v, 3)).toBe("waylamp"); expect(pickMood(v, 3, true)).toBe("deep");
    expect(pickMood({ ...v, storm: true }, 1e9)).toBe("storm"); expect(pickMood({ ...v, title: true }, 1e9)).toBe("title");
  });
});

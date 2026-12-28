/** A director on a fake context with somebody who writes down what it plays: for tests that ask what was said, where, and how loud. */
import { AudioDirector, type AudioOptions, type SoundView } from "../../src/audio";
import { render } from "../../src/audio/render";
import type { FamilyAt } from "../../src/audio/space";
import { Fake } from "./fake";

export interface Said { t: number; /** When it begins, on the same clock: some are asked for a little ahead. */ when: number; id: string; /** It got a voice. */ ok: boolean; /** Factor on the clip, with distance. */ gain: number; speed: number; pan: number; at: { x: number; y: number; z: number } | null; tag: string; /** What it may push aside: 0 is a friend, who pushes nobody. */ weight: number }
interface Voice { when?: number; gain?: number; heard?: { gain: number; pan: number }; pan?: number }
interface Inner { play(id: string, o?: { speed?: number; weight?: number; late?: boolean; at?: { x: number; y: number; z: number } }, ...rest: unknown[]): boolean; effects: { play(b: AudioBuffer, o: Voice): boolean }; buses: Record<"music" | "effects" | "ambience", { gain: { value: number } }> }
type Actor = SoundView["actors"][number];
/** Bare names: `m.turf.step`, whatever the take. */
export const bare = (id: string): string => id.replace(/\.\d+$/, "");
export const maker = (o: Partial<Actor> = {}): Actor => ({ id: 1, kind: "maker", x: 0.5, y: 64, z: 0.5, action: "idle", actionTime: 1, vx: 0, vy: 0, vz: 0, ...o });

export class Stand {
  readonly context = new Fake(); readonly director: AudioDirector; readonly said: Said[] = []; readonly inner: Inner; t = 0;
  /** Written next to everything that is said from now on. */
  tag = "";
  constructor(familyAt: FamilyAt, random: () => number = () => 0.5, tall?: AudioOptions["tall"]) {
    const d = (this.director = new AudioDirector(familyAt, { context: this.context as unknown as BaseAudioContext, random, tall })); this.inner = d as unknown as Inner; const { inner } = this; d.unlock();
    // What waits for its clip plays after the call that asked for it, in the order it was asked for. Sounds of the land have voices of their own.
    type Ask = { id: string; speed: number; at: Said["at"]; tag: string; weight: number }; let now: Ask | null = null, played = false; const waits: Ask[] = [], pool = inner.effects.play.bind(inner.effects), play = inner.play.bind(d);
    inner.effects.play = (b, o) => { const ok = pool(b, o), ask = now ?? waits.shift(); played = true; if (ask) this.said.push({ t: this.t, when: this.t + Math.max(0, (o.when ?? 0) - this.context.currentTime), ok, gain: (o.gain ?? 1) * (o.heard?.gain ?? 1), pan: o.pan ?? o.heard?.pan ?? 0, ...ask }); return ok; };
    inner.play = (id, o, ...rest) => { const ask = (now = { id, speed: o?.speed ?? 1, at: o?.at ?? null, tag: this.tag, weight: o?.weight ?? 1 }), before = d.stats().waiting; played = false; const ok = play(id, o, ...rest); now = null; if (!played && o?.late && !rest.length && d.stats().waiting > before) waits.push(ask); return ok; };
  }
  /** Until every clip that was asked for is made, and whoever waited for one has played it. */
  async idle(): Promise<void> { do await new Promise((r) => setTimeout(r, 0)); while (this.director.stats().waiting); await new Promise((r) => setTimeout(r, 0)); }
  frame(dt: number, actors: readonly Actor[] = [maker()], more: Partial<SoundView> = {}): void {
    this.director.update({ time: this.t, dt, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0.5, y: 65.6, z: 0.5, yaw: 0 }, actors, ...more }); this.context.run(dt); this.t += dt;
  }
  names(): string[] { return this.said.map((s) => bare(s.id)); }
  /** What was said, laid over each other as it left for the loudspeaker, in samples of 24 kHz. */
  mix(which: (s: Said) => boolean, start = 0, end = this.t + 1.5): Float32Array {
    const out = new Float32Array(Math.ceil((end - start) * 24000));
    for (const s of this.said) if (s.ok && s.when >= start && s.when < end && which(s)) { const { data, rate } = render(s.id)!, k = (s.speed * rate) / 24000, from = Math.floor((s.when - start) * 24000); for (let i = 0; i * k < data.length && from + i < out.length; i++) out[from + i] += data[Math.floor(i * k)] * s.gain; }
    return out;
  }
  end(): void { this.director.destroy(); }
}

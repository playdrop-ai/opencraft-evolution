/** A fixed set of voices. Gain, filter and panner nodes are made once and reused; only the buffer source is new each time. */
import type { Heard, Spot } from "./space";

export interface PlayOptions {
  /** Factor on the clip's own loudness. */
  gain?: number; speed?: number;
  /** Where it is, as worked out by space.ts. Left out, the sound plays at the listener. */
  heard?: Heard;
  /** World position, for sounds that last: the pool asks again while they play. */
  at?: Spot;
  pan?: number; cutoff?: number; wet?: number;
  /** Context time to start at. */
  when?: number;
  /** Seconds of the sound, as it is played, that are over already: it begins there, softly. */
  skip?: number;
  /** Held notes: the clip loops for `hold` seconds, with a soft start and end. */
  hold?: number; attack?: number; release?: number;
  /** When every voice is busy, a new sound may only take the place of one that matters no more than it does. */
  weight?: number;
}
interface Slot { gain: GainNode; filter: BiquadFilterNode; panner: StereoPannerNode; wet: GainNode; source: AudioBufferSourceNode | null; weight: number; starts: number; ends: number; at: Spot | null; base: number }
const heading = new WeakMap<AudioParam, number>();
/** Lets a value drift to another. Asked again for where it is already going, it does nothing: this runs every frame. */
export function glide(p: AudioParam, to: number, now: number, seconds: number): void {
  const last = heading.get(p);
  if (last !== undefined && Math.abs(last - to) <= Math.abs(to) * 0.01 + 1e-4) return;
  heading.set(p, to); p.setTargetAtTime(to, now, seconds);
}
/** Seconds a stolen voice takes to leave. Short enough to go unnoticed, long enough not to click. */
const YIELD = 0.008;
/** The same for a loop of air, which is lower and wider, so it needs longer. */
const HURRY = 0.06;

export class VoicePool {
  private readonly slots: Slot[] = [];
  /** Voices made and sounds refused, for the soak test. */
  started = 0; refused = 0; private turn = 0;

  /** `hall` receives the part of each voice that the room answers. */
  constructor(private readonly context: BaseAudioContext, size: number, output: AudioNode, hall: AudioNode) {
    for (let i = 0; i < size; i++) {
      const gain = context.createGain(), filter = context.createBiquadFilter(), panner = context.createStereoPanner(), wet = context.createGain();
      filter.type = "lowpass"; filter.frequency.value = 19000; filter.Q.value = -3; wet.gain.value = 0;
      gain.connect(filter); filter.connect(panner); panner.connect(output); filter.connect(wet); wet.connect(hall);
      this.slots.push({ gain, filter, panner, wet, source: null, weight: 0, starts: 0, ends: 0, at: null, base: 1 });
    }
  }
  get size(): number { return this.slots.length; }
  get busy(): number { return this.slots.reduce((n, s) => n + (s.source ? 1 : 0), 0); }
  /** Adds the clips that its voices hold. */
  sounding(into: Set<AudioBuffer>): void { for (const s of this.slots) if (s.source?.buffer) into.add(s.source.buffer); }

  play(buffer: AudioBuffer, o: PlayOptions = {}): boolean {
    const now = this.context.currentTime, weight = o.weight ?? 1, speed = o.speed ?? 1;
    let start = Math.max(now, o.when ?? now), slot = this.slots.find((s) => !s.source) ?? this.slots.find((s) => s.ends <= now);
    if (!slot) {
      // The least important goes first; among equals one that has sounded already, and of those the one that is nearly over. Music is
      // written a third of a second ahead, and a short stroke that has not begun yet would otherwise be the first to go.
      const later = (a: Slot, b: Slot) => a.weight - b.weight || Number(a.starts > now) - Number(b.starts > now) || a.ends - b.ends;
      slot = this.slots.reduce((a, b) => (later(b, a) < 0 ? b : a));
      if (slot.weight > weight) { this.refused++; return false; }
      start = Math.max(start, now + YIELD);
    }
    if (slot.source) this.release(slot, slot.ends > now ? YIELD : 0);
    const source = this.context.createBufferSource(), h = o.heard, level = (o.gain ?? 1) * (h?.gain ?? 1), skip = Math.max(0, o.skip ?? 0), length = o.hold ?? buffer.duration / speed - skip, out = o.release ?? 0;
    source.buffer = buffer; source.playbackRate.value = speed;
    const at = start, vol = slot.gain.gain;
    vol.cancelScheduledValues(at);
    if (o.hold !== undefined) {
      const attack = Math.min(o.attack ?? 0.05, length * 0.7);
      source.loop = true; vol.setValueAtTime(0, at); vol.linearRampToValueAtTime(level, at + attack); vol.setTargetAtTime(0, at + Math.max(attack, length), out / 4);
    } else if (skip > 0.01) { vol.setValueAtTime(0, at); vol.linearRampToValueAtTime(level, at + 0.03); } else vol.setValueAtTime(level, at);
    slot.filter.frequency.cancelScheduledValues(at); slot.filter.frequency.setValueAtTime(Math.min(19000, o.cutoff ?? h?.cutoff ?? 19000), at);
    slot.panner.pan.cancelScheduledValues(at); slot.panner.pan.setValueAtTime(Math.max(-1, Math.min(1, o.pan ?? h?.pan ?? 0)), at);
    slot.wet.gain.cancelScheduledValues(at); slot.wet.gain.setValueAtTime(o.wet ?? h?.wet ?? 0, at);
    source.connect(slot.gain);
    for (const p of [vol, slot.filter.frequency, slot.panner.pan]) heading.delete(p);
    slot.source = source; slot.weight = weight; slot.starts = start; slot.ends = start + length + out * 1.3; slot.at = o.at ?? null; slot.base = o.gain ?? 1;
    const used = slot;
    source.onended = () => { if (used.source === source) this.release(used, 0); };
    // A held note starts somewhere in its loop, so that two of the same never run in step.
    if (o.hold !== undefined) { source.start(start, (this.started * 0.37) % buffer.duration); source.stop(slot.ends); } else if (skip > 0.01) source.start(start, skip * speed); else source.start(start);
    this.started++;
    return true;
  }
  /** Moves long sounds along while you turn and walk. */
  follow(hear: (at: Spot) => Heard): void {
    const now = this.context.currentTime, turn = this.turn++ % 3;
    for (const [i, s] of this.slots.entries()) {
      if (!s.source) continue;
      if (s.ends <= now) { this.release(s, 0); continue; }
      // A third of the voices each frame: finding the walls between here and there costs block reads.
      if (!s.at || i % 3 !== turn || s.ends - now < 0.3) continue;
      const h = hear(s.at);
      glide(s.gain.gain, s.base * h.gain, now, 0.08); glide(s.panner.pan, h.pan, now, 0.08); glide(s.filter.frequency, h.cutoff, now, 0.08);
    }
  }
  /** Lets everything that sounds die away. Notes that have not begun are dropped. */
  fade(seconds: number): void {
    const now = this.context.currentTime;
    for (const s of this.slots) if (s.source) { const v = s.gain.gain; v.cancelScheduledValues(now); v.setTargetAtTime(0, now, seconds / 4); s.ends = now + seconds * 1.25; try { s.source.stop(s.ends); } catch { /* already over */ } }
  }
  silence(): void { for (const s of this.slots) this.release(s, 0); }
  destroy(): void { this.silence(); for (const s of this.slots) for (const n of [s.gain, s.filter, s.panner, s.wet]) n.disconnect(); this.slots.length = 0; }

  /** Interrupted or finished, a source is stopped, unhooked and let go, or phones keep it alive. */
  private release(s: Slot, after: number): void {
    const source = s.source;
    if (!source) return;
    s.source = null; s.at = null; source.onended = null;
    if (after > 0) {
      const now = this.context.currentTime, v = s.gain.gain;
      v.cancelScheduledValues(now); v.setTargetAtTime(0, now, after / 5);
      source.onended = () => { source.disconnect(); source.buffer = null; };
      try { source.stop(now + after); } catch { /* it has already ended */ }
      return;
    }
    try { source.stop(); } catch { /* it had not started or has already ended */ }
    source.disconnect(); source.buffer = null;
  }
}

interface Bed { id: string; gain: GainNode; parts: AudioNode[]; sources: AudioBufferSourceNode[]; ends: number }
/**
 * One long loop at a time with a slow crossfade. Each loop is played twice, on two sides and at two speeds: a short mono
 * clip fills both ears, and the pair repeats only after minutes.
 */
export class LoopDeck {
  private current: Bed | null = null; private readonly leaving: Bed[] = []; private wanted = "";
  constructor(private readonly context: BaseAudioContext, private readonly output: AudioNode, private readonly load: (id: string) => Promise<AudioBuffer | null>, private readonly dropped: (id: string) => void, private readonly fade: number, private readonly random: () => number) {}
  get id(): string { return this.current?.id ?? ""; }

  /** An empty id fades to silence. */
  want(id: string): void {
    if (id === this.wanted) return;
    this.wanted = id;
    if (!id) { this.retire(); return; }
    // Whoever steps back over the border finds the same air again, not a second copy of it beside the one that is leaving.
    const still = this.leaving.findIndex((b) => b.id === id);
    if (still >= 0) {
      const [b] = this.leaving.splice(still, 1), now = this.context.currentTime, up = b.gain.gain; this.retire(); this.current = b; b.ends = Infinity;
      up.cancelScheduledValues(now); up.setTargetAtTime(1, now, this.fade / 3); return;
    }
    void this.load(id).then((buffer) => {
      if (this.wanted !== id || this.current?.id === id) { if (this.current?.id !== id) this.dropped(id); return; }
      this.retire();
      if (buffer) this.start(id, buffer);
    });
  }
  /** Once per frame: puts away what has faded out. */
  tick(): void {
    const now = this.context.currentTime;
    for (let i = this.leaving.length - 1; i >= 0; i--) if (this.leaving[i].ends <= now) this.end(this.leaving.splice(i, 1)[0]);
  }
  destroy(): void { this.wanted = ""; if (this.current) this.end(this.current); this.current = null; for (const b of this.leaving.splice(0)) this.end(b); }

  private start(id: string, buffer: AudioBuffer): void {
    const now = this.context.currentTime, gain = this.context.createGain(), parts: AudioNode[] = [], sources: AudioBufferSourceNode[] = [], from = this.random();
    gain.gain.setValueAtTime(0, now); gain.gain.setTargetAtTime(1, now, this.fade / 3); gain.connect(this.output);
    for (const [side, speed] of [[-0.75, 1], [0.75, 0.927]]) {
      const s = this.context.createBufferSource(), pan = this.context.createStereoPanner();
      s.buffer = buffer; s.loop = true; s.playbackRate.value = speed; pan.pan.value = side; s.connect(pan); pan.connect(gain);
      s.start(now, ((from + (side > 0 ? 0.43 : 0)) % 1) * buffer.duration); parts.push(pan); sources.push(s);
    }
    this.current = { id, gain, parts, sources, ends: Infinity };
  }
  private retire(): void {
    const b = this.current; this.current = null;
    if (!b) return;
    const now = this.context.currentTime;
    b.gain.gain.cancelScheduledValues(now); b.gain.gain.setTargetAtTime(0, now, this.fade / 4); b.ends = now + this.fade * 1.3; this.leaving.push(b);
    // Never more than two loops at once, however fast somebody runs back and forth over a border.
    while (this.leaving.length > 1) this.hurry(this.leaving.shift()!);
  }
  /** It can still be heard, and a wave that breaks off clicks. So it leaves quickly, but it leaves. */
  private hurry(b: Bed): void {
    const now = this.context.currentTime, v = b.gain.gain; let left = b.sources.length;
    v.cancelScheduledValues(now); v.setTargetAtTime(0, now, HURRY / 5);
    for (const s of b.sources) { s.onended = () => { if (--left === 0) this.end(b); }; s.stop(now + HURRY); }
  }
  private end(b: Bed): void {
    for (const s of b.sources) { s.onended = null; try { s.stop(); } catch { /* already over */ } s.disconnect(); s.buffer = null; }
    for (const p of b.parts) p.disconnect();
    b.gain.disconnect(); if (this.wanted !== b.id) this.dropped(b.id);
  }
}

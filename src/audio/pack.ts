/**
 * A clip at rest. A browser plays 32-bit numbers, but no clip of ours needs more than 16 bits against its own peak, and packed it takes
 * half the room. What is lost is the rounding: the clip that comes back, minus the clip that was made. Both are measured alike and compared,
 * for every clip, in tests/audio-clips:
 *   - as loudness, weighted for the ear (ITU-R BS.1770), each in its loudest 0.4 s: the rounding lies more than 80 dB under the clip;
 *   - as bare energy over the whole clip, silence and fading end included: more than 77 dB. Long quiet ends count most here. The rounding goes
 *     on through them at the same strength while the clip has nearly gone, and a plucked note (i.thread.6) comes out lowest.
 * Opening is a hundredth of the work of making the clip again, packing a thirtieth. `tools/listen/run.mjs back` measures both.
 */
import type { Clip } from "./synth";

export interface Pack { rate: number; /** What one step of the numbers is worth. */ step: number; channels: Int16Array[] }
const TOP = 32767;

export function squeeze(channels: readonly Float32Array[], rate: number): Pack {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > peak) peak = v; }
  // The peak lands on the last step exactly, so a clip that is opened and packed again and again comes out the same every time.
  const step = peak / TOP || 1, up = 1 / step;
  return { rate, step, channels: channels.map((c) => { const o = new Int16Array(c.length); for (let i = 0; i < c.length; i++) { const v = c[i] * up; o[i] = v < 0 ? v - 0.5 : v + 0.5; } return o; }) };
}
export const pack = (c: Clip): Pack => squeeze(c.right ? [c.data, c.right] : [c.data], c.rate);
export function spread(from: Int16Array, step: number, to: Float32Array): void { for (let i = 0; i < from.length; i++) to[i] = from[i] * step; }
/**
 * Gives the memory of arrays back now, where the browser can. Left to the garbage collector, the floats of clips long since packed
 * piled up to 64 MB in the worker (measured in Chrome), three times the limit of the whole store.
 */
export function empty(arrays: readonly { buffer: ArrayBufferLike }[]): void { for (const a of arrays) (a.buffer as { transfer?(bytes: number): unknown }).transfer?.(0); }
export const weight = (p: Pack): number => p.channels.length * p.channels[0].length * 2;

export function open(p: Pack): AudioBuffer {
  const b = new AudioBuffer({ length: p.channels[0].length, numberOfChannels: p.channels.length, sampleRate: p.rate });
  p.channels.forEach((c, i) => spread(c, p.step, b.getChannelData(i)));
  return b;
}
export const close = (b: AudioBuffer): Pack => squeeze(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)), b.sampleRate);

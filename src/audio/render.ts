import { BED_IDS, lifeIds, makeBed, renderLife } from "./ambience";
import { effectIds, renderEffect } from "./effects";
import { ZONES, bandIds, makeNote, type Instrument } from "./instruments";
import { halfHall, makeHall } from "./space";
import type { Clip, Making } from "./synth";

/**
 * Makes any clip from its id, in slices. "bed.<place>", "l.<sound>.<take>" (life around you), "i.<instrument>.<zone>",
 * "hall.<sample rate>", or a half of it, "hall.<sample rate>.<0 or 1>"; anything else is an effect.
 */
export function make(id: string): Making | Clip | null {
  const [head, a, b] = id.split(".");
  if (head === "bed") return (BED_IDS as string[]).includes(a) ? makeBed(a) : null;
  if (head === "i") return a in ZONES ? makeNote(a as Instrument, Number(b)) : null;
  if (head === "l") return renderLife(a, Number(b));
  if (head === "hall") return b === undefined ? makeHall(Number(a)) : halfHall(Number(a), Number(b));
  return renderEffect(id);
}
const isMaking = (m: Making | Clip): m is Making => "next" in m;
/** The clip in one go, for the worker and for tests. */
export function render(id: string): Clip | null {
  const m = make(id);
  if (!m || !isMaking(m)) return m;
  for (;;) { const s = m.next(); if (s.done) return s.value; }
}
/** The clip in slices of about `budget` milliseconds, for pages where no worker may run. */
export async function renderSliced(id: string, budget: number, pause: () => Promise<void>, clock: () => number = () => performance.now()): Promise<Clip | null> {
  const m = make(id);
  if (!m || !isMaking(m)) return m;
  let from = clock();
  for (;;) { const s = m.next(); if (s.done) return s.value; if (clock() - from > budget) { await pause(); from = clock(); } }
}
export const allIds = (): string[] => [...effectIds(), ...bandIds(), ...BED_IDS.map((b) => `bed.${b}`), ...lifeIds(), "hall.48000"];

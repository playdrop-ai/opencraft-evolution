/** What the address asks for. Players never see these; pictures and tests do. */
import { readCaptureParams, type CaptureParams } from "../render/core/capture";
import type { SaveMode } from "../platform/save";

export interface Opening extends CaptureParams {
  /** Go straight into this kind of world and leave the player's own saves alone. */
  play: SaveMode | null;
  /** Stop the simulation once the view has settled, so that two pictures show the same moment. */
  still: boolean;
  /** Puts the running game on `window.__game` for scripts. */
  debug: boolean;
}

/** On top of the capture parameters: play=journey|workshop, still=1, debug=1. A place or a time also starts a world. */
export function readOpening(search: string = location.search): Opening {
  const q = new URLSearchParams(search), shot = readCaptureParams(search), play = q.get("play");
  const direct = play === "journey" || play === "workshop" ? play : shot.x !== null || shot.time !== null || shot.clean ? "workshop" : null;
  return { ...shot, play: direct, still: q.get("still") === "1", debug: q.get("debug") === "1" };
}

/** What a picture with a frozen clock holds still: its hour too, or else a slow start makes a dusk into a night. */
export const frozen = ({ clock, time }: Pick<Opening, "clock" | "time">): { clock: number; time?: number } | null => (clock === null ? null : { clock, ...(time !== null ? { time } : {}) });

/** A seed the player typed: a plain number means that number, anything else is a word. */
export const readSeed = (text: string): number | string => (/^-?\d{1,10}$/.test(text) ? Number(text) : text);
export const newSeed = (): number => crypto.getRandomValues(new Int32Array(1))[0];

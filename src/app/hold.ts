/**
 * Whether the hands of the player reach the world at this moment. Several things take them away, and they come and go in any
 * order: a page, a question, the host's cover, a picture that is gone. So nobody remembers what was before; every frame
 * asks again what is there now.
 */
import type { Preview } from "../sim";

export interface Holding { playing: boolean; /** The host covers the game. */ covered: boolean; /** A page or a question is open. */ page: boolean; /** The graphics are gone and on their way back. */ dark: boolean }
export const handsFree = (h: Holding): boolean => h.playing && !h.covered && !h.page && !h.dark;
/** The marks of the next block. In a shared world that is full none goes down, so none is promised there. */
export const marksOf = (sim: { preview(): Preview | null }, o: { hidden: boolean; full: boolean }): Preview | null => (o.hidden || o.full ? null : sim.preview());
/** A cover lies over a shared world, for so many seconds: for a moment the maker still takes steps, with empty hands, so that the room hears every button come up. Then it hears nothing. */
export const letsGo = (covered: number): boolean => covered < 0.5;

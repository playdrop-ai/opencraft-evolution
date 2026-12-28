/** Questions about the ring of Waylamps and the deep lamp in its middle. Asked everywhere, so it depends on nothing big. */
import { stateId } from "../contract";
import type { Sim } from "./sim";
import type { WaylampSite } from "./waylamps";
import { len2 } from "./num";
import { WAYLAMP_RADIUS } from "./tuning";
import { WAYLAMP_LIT } from "./variants";

/** Index of the deep lamp. The four above ground are 0 to 3. */
export const DEEP = 4;

/** Waylamps above ground that burn, 0..4. */
export const ringLit = (sim: Sim): number => sim.allLamps.filter((w) => w.index < DEEP && w.state === "lit").length;
/** The deep lamp, once all four have called it up. */
export const deepLamp = (sim: Sim): WaylampSite | undefined => sim.allLamps.find((w) => w.index === DEEP);
/** A deep flame that was struck free of the storm. It has turned to gold and nothing puts it out again. */
export const isGold = (sim: Sim, b: readonly [number, number, number]): boolean => stateId(sim.world.get(b[0], b[1], b[2])) === WAYLAMP_LIT;
export const goldFlames = (sim: Sim, w: WaylampSite): number => w.braziers.filter((b) => isGold(sim, b)).length;

/** Land inside the lit ring once the deep lamp burns. Nothing of the night settles there again. */
export function inRing(sim: Sim, x: number, z: number): boolean {
  const deep = deepLamp(sim);
  if (deep?.state !== "lit") return false;
  let far = 0;
  for (const w of sim.allLamps) if (w.index < DEEP) far = Math.max(far, len2(w.x - deep.x, w.z - deep.z));
  return len2(x - deep.x, z - deep.z) < far + WAYLAMP_RADIUS;
}
/**
 * Whether the warm air of the glowspring around the deep lamp breaks a fall here. It fills the whole hall and its shaft, from
 * the first day on, and reaches up to the camp once the lamp burns and the lid is gone.
 */
export function warmAir(sim: Sim, x: number, y: number, z: number): boolean {
  const lamp = deepLamp(sim), d = lamp ?? sim.world.deep;
  if (!d || y < d.y - 3 || y > d.y + 60) return false;
  const far = len2(x - d.x - 0.5, z - d.z - 0.5);
  if (y < d.y + HALL.high) return far < HALL.wide;
  return far < HALL.shaft && y < (lamp?.state === "lit" ? (sim.world.deep?.plate.y ?? 60) + 5 : (sim.world.deep?.lid.high ?? d.y + 25) + 1);
}
/** The hall as a body meets it, measured from the lamp: radius, height of the dome, radius of the shaft. */
const HALL = { wide: 18, high: 17, shaft: 3.4 };
/** Waylamps above ground that were won with hardly a flame lost. */
export const proudWins = (sim: Sim): number => sim.allLamps.filter((w) => w.index < DEEP && w.proud).length;

/** Inside the column of warm air that rises from the deep lamp to the camp. */
export function inWell(sim: Sim, x: number, y: number, z: number): boolean {
  const deep = deepLamp(sim), top = sim.world.deep?.plate.y ?? 60;
  return deep?.state === "lit" && y > deep.y - 1 && y < top + 5 && len2(x - deep.x - 0.5, z - deep.z - 0.5) < 3.4;
}

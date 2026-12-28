/** The peace after getting up again in the first night of a new world: time to find one's feet, and one's things. */
import { CREATURES } from "../content/creatures";
import { len2 } from "./num";
import type { Maker } from "./maker";
import type { Sim } from "./sim";
import { FIRST } from "./tuning";

/** Somebody has died and stands at home again. */
export function grantPeace(sim: Sim, p: Maker): void { p.peace = sim.days === 0 && sim.mode === "journey" ? { x: p.x, z: p.z, left: FIRST.peace } : null; }
/** Whether a place lies in somebody's peace, with some steps to spare. */
export const inPeace = (p: Maker, x: number, z: number, more = 0): boolean => !!p.peace && len2(x - p.peace.x, z - p.peace.z) <= FIRST.room + more;
/** Once a second: what strays into it is gone, and it ends by itself. Whoever walks out of it is on their own. */
export function keepPeace(sim: Sim): void {
  const p = sim.player;
  if (!p.peace) return;
  if (--p.peace.left <= 0 || sim.days > 0) { p.peace = null; return; }
  sim.dismiss((c) => CREATURES[c.kind].hostile && c.kind !== "dimming" && inPeace(p, c.x, c.z));
}

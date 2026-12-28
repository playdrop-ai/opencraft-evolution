/** One line for each world: the minute at which the bot of tests/evening-bot.ts had each thing of the first evening. */
import { Bot, evening, iron, night } from "../../tests/evening-bot";

const seeds = process.argv.slice(2).flatMap((s) => { const [a, b] = s.split("-").map(Number); return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i); });
let failed = 0;
for (const seed of seeds.length ? seeds : [1, 2, 3]) {
  const b = new Bot(seed); let end = "";
  try { evening(b); night(b); iron(b); } catch (e) { end = ` STOPPED: ${(e as Error).message}`; failed++; }
  const times = Object.entries(b.marks).map(([what, tick]) => `${what} ${(tick / 3600).toFixed(1)}`).join(", ");
  console.log(`${seed}: ${times} | health ${b.p.health.toFixed(0)}, food ${b.p.food.toFixed(1)}${end}`);
}
process.exitCode = failed ? 1 : 0;

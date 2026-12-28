/** The words of `scene: { name: "storm" }`, and the rules of the game that its times have to keep. */

/** Seconds a fresh flame holds, see STORM.hold in src/sim/tuning.ts. selfcheck compares the two. */
export const HOLD = 3;
/** Frames before a flame goes out in which the storm sets off for it. */
export const TRAVEL = 170;
const WORDS = new Set(["name", "lamp", "burning", "wake", "light", "out", "gust", "hand", "angle", "over"]);

/** Plays the times through and names everything that could not happen in the game. */
export function checkStorm(scene, frames, bad) {
  const { lamp = 0, burning = [], wake = null, light = [], out = [], gust = [] } = scene, isFrame = (f) => Number.isInteger(f) && f >= 0 && f < frames, say = (text) => bad(`storm: ${text}`);
  for (const k of Object.keys(scene)) if (!WORDS.has(k)) say(`unknown word "${k}"`);
  if (![0, 1, 2, 3].includes(lamp)) say("`lamp` is 0 to 3");
  if (wake !== null && !isFrame(wake)) say(`\`wake\` is a frame of the shot, 0 to ${frames - 1}`);
  const caught = Array(4).fill(-Infinity), burns = [0, 1, 2, 3].map((i) => burning.includes(i)), marks = [...light.map(([f, i, by]) => ({ f, i, by, on: true })), ...out.map(([f, i]) => ({ f, i, on: false }))].sort((a, b) => a.f - b.f);
  let won = null, lastOut = -Infinity;
  if (burns.every(Boolean)) say("with all four braziers burning at the start there is no storm");
  for (const { f, i, by, on } of marks) {
    const name = `${on ? "light" : "out"} [${f}, ${i}]`;
    if (!isFrame(f) || ![0, 1, 2, 3].includes(i)) { say(`${name} takes a frame of the shot and a brazier from 0 to 3`); continue; }
    if (by !== undefined && by !== "maker") say(`${name}: only "maker" can stand there`);
    if (won !== null) { say(`${name} comes after the Waylamp has caught in frame ${won}`); continue; }
    if (wake !== null && f < wake) say(`${name} comes before the storm wakes in frame ${wake}, which dims every brazier`);
    if (burns[i] === on) { say(`${name}: that brazier ${on ? "burns already" : "is dark already"}`); continue; }
    if (!on && (f - caught[i]) / 60 < HOLD) say(`${name}: a flame holds for ${HOLD} seconds, and this one caught in frame ${caught[i]}. Not before ${caught[i] + HOLD * 60}`);
    if (!on && f - lastOut < 100) say(`${name}: the storm needs at least 100 frames from one flame to the next`);
    burns[i] = on; if (on) caught[i] = f; else lastOut = f;
    if (burns.every(Boolean)) won = f;
  }
  for (const [f, i] of scene.over ?? []) if (!isFrame(f) || !(burning.includes(i) || light.some(([g, j]) => j === i && g <= f))) say(`over [${f}, ${i}] needs a frame of the shot and a brazier that burns by then`);
  if (scene.hand && wake === null) say("`hand` wakes the lamp, so it needs `wake`");
  for (const f of gust) if (!isFrame(f) || (won !== null && f >= won) || (wake !== null && f < wake)) say(`gust ${f}: there is no storm in that frame`);
  return { won };
}

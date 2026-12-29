/** The words of a shot list, and a check that says what is wrong with one before a browser is started for it. */
import { checkNeeds } from "./needs.mjs";
import { EASE, cameraMove, track } from "./path.mjs";
import { checkStorm } from "./storm.mjs";
import { ENTRANCES, TITLE, TITLE_WORDS } from "./title.mjs";

export const FPS = 60;
export const STYLES = ["pixel", "voxel", "toon", "real"];
export const SHOT_DEFAULTS = {
  seed: 7, time: 0.12, fov: 60, tier: "high", mode: "workshop", styles: STYLES, ui: false, wild: false,
  /** Seconds the scene already runs when the first frame is taken. */
  lead: 0,
  /** Frames drawn at the first camera place before the scene starts, so that light and shadows have settled. */
  preroll: 120,
};
/** Puts into somebody's slots what a shot gives them: `belt` on the bar, `worn` from the head down, where `SLOT.armor` of src/contract.ts begins. */
export function stow(p, { belt = [], count = 50, worn = [] } = {}) {
  for (const [i, item] of belt.entries()) if (item) p.slots[i] = { item, count };
  for (const [i, item] of worn.entries()) if (item) p.slots[36 + i] = { item, count: 1 };
}
const KNOWN = new Set([...Object.keys(SHOT_DEFAULTS), "seconds", "frames", "camera", "speed", "maker", "creatures", "blocks", "scene", "quality", "players", "depth", "seedOfChance", "about", "super", "device", "screens", "hands", "css", "title", "needs", "freshSky", "profiles", "shutter"]);

/** Words of the things in front of the camera; page/actors.js says what each of them does. */
const BLOCK_WORDS = new Set(["at", "put", "fill", "block", "v", "over", "order", "hollow", "heard"]);
const CREATURE_WORDS = new Set(["kind", "at", "yaw", "friend", "dye", "remaining", "freeOnHit", "route", "times", "action", "until"]);
const MOMENT_WORDS = new Set(["at", "for", "move", "route", "look", "aim", "turn", "slot", "dig", "place", "jump", "sprint", "crouch", "tread", "fly", "command", "say", "ping"]);
const number = Number.isFinite, isPoint = (p) => Array.isArray(p) && p.length === 3 && number(p[0]) && (p[1] === null || number(p[1])) && number(p[2]);
const isSpot = (p) => Array.isArray(p) && p.length === 2 && p.every(number);

/** Actors and blocks that are written wrongly would simply be missing from the picture, so they are looked at here. */
function checkCast(shot, bad) {
  const words = (what, thing, known) => { for (const k of Object.keys(thing)) if (!known.has(k)) bad(`${what}: unknown word "${k}"`); };
  (shot.blocks ?? []).forEach((b, i) => {
    const what = `blocks[${i}] (${b.block ?? "?"})`;
    words(what, b, BLOCK_WORDS);
    if (!b.block) bad(`${what} needs a \`block\` key`);
    if (!b.put === !b.fill) bad(`${what} needs either \`put\` or \`fill\``);
    else if (b.put ? !isPoint(b.put) : !(Array.isArray(b.fill) && b.fill.length === 2 && b.fill.every(isPoint))) bad(`${what}: ${b.put ? "put takes one point [x, y, z]" : "fill takes two points [[x, y, z], [x, y, z]]"}`);
  });
  (shot.creatures ?? []).forEach((c, i) => {
    const what = `creatures[${i}] (${c.kind ?? "?"})`;
    words(what, c, CREATURE_WORDS);
    if (c.remaining !== undefined && (!(Number.isFinite(c.remaining) && c.remaining > 0) || shot.players)) bad(what + ": remaining must be positive health in a solo shot");
    if (!c.kind) bad(`${what} needs a \`kind\``);
    if (!c.at === !c.route || (c.at && !isPoint(c.at)) || (c.route && !(Array.isArray(c.route) && c.route.every(isPoint)))) bad(`${what} needs either \`at: [x, y, z]\` or a \`route\` of such points`);
    if (c.dye !== undefined && !(Number.isInteger(c.dye) && c.dye >= 0 && c.dye < 4)) bad(`${what}: \`dye\` is the number of one of its coats, 0 to 3`);
    if (c.route && c.times?.length !== c.route.length) bad(`${what}: a route needs one of \`times\` for every point`);
  });
  for (const m of [shot.maker, ...(shot.players ?? [])]) {
    if (!m) continue;
    const who = m.name ?? "maker";
    if (m.at && !isPoint(m.at)) bad(`${who}: at takes a point [x, y, z]`);
    (m.do ?? []).forEach((d, i) => {
      const what = `${who}, do[${i}]`;
      words(what, d, MOMENT_WORDS);
      if (!number(d.at)) bad(`${what} needs a time: at`);
      if (d.route && !(Array.isArray(d.route) && d.route.every(isSpot))) bad(`${what}: route takes places on the ground [[x, z], ...]`);
      if (d.aim && !isPoint(d.aim)) bad(`${what}: aim takes a point [x, y, z]`);
      if (d.tread !== undefined && d.tread !== null && !number(d.tread)) bad(`${what}: tread takes a height, or null`);
      for (const pair of ["move", "look"]) if (d[pair] && !isSpot(d[pair])) bad(`${what}: ${pair} takes two numbers`);
    });
  }
}

/** The title of a shot, see lib/title.mjs: { at: [x, y, z], yaw, width, on, by, over, lamp, small }. */
function checkTitle(title, frames, bad) {
  const t = { ...TITLE, ...title }, isFrame = (f) => Number.isInteger(f) && f >= 0 && f < frames;
  for (const k of Object.keys(title)) if (!TITLE_WORDS.has(k)) bad(`title: unknown word "${k}"`);
  if (!isPoint(t.at)) bad("title: `at` takes a point [x, y, z], the middle of its lowest edge");
  if (!isFrame(t.on)) bad(`title: \`on\` is a frame of the shot, 0 to ${frames - 1}`);
  if (!ENTRANCES[t.by]) bad(`title: unknown entrance "${t.by}". Known: ${Object.keys(ENTRANCES).join(", ")}`);
  // A lamp that is there before the O around it would hang in the air.
  const stands = t.on + (t.over || ENTRANCES[t.by] || 0);
  if (t.lamp !== null && (!isFrame(t.lamp) || t.lamp < stands)) bad(`title: \`lamp\` is the frame in which its lamp lights, not before all of it stands in frame ${stands}`);
  if (!(t.width >= 3 && t.width <= 60)) bad("title: `width` is 3 to 60 blocks");
  if (t.lamp !== null && t.width < 10) bad("title: a lamp needs a width of at least 10 blocks, or it does not fit into the O");
}

/** Fills in what a shot leaves out and checks the rest. Throws one error that lists everything wrong with it. */
export function readShot(name, raw) {
  const wrong = [], bad = (text) => wrong.push(`${name}: ${text}`), shot = { ...SHOT_DEFAULTS, ...raw };
  for (const key of Object.keys(raw)) if (!KNOWN.has(key)) bad(`unknown word "${key}"`);
  shot.frames = raw.frames ?? Math.round((raw.seconds ?? 0) * FPS);
  if (!Number.isInteger(shot.frames) || shot.frames < 1) bad("needs `seconds` or a whole number of `frames`");
  if (raw.seconds !== undefined && Math.abs(raw.seconds * FPS - shot.frames) > 1e-6) bad(`${raw.seconds} seconds are not a whole number of frames at ${FPS} a second`);
  for (const s of shot.styles) if (!STYLES.includes(s)) bad(`unknown style "${s}"`);
  const attempt = (what, run) => { try { return run(); } catch (error) { bad(`${what}: ${error.message}`); return null; } };
  if (shot.shutter !== undefined && (shot.shutter !== 3 || shot.depth || shot.players || shot.ui || shot.title))
    bad("shutter needs three samples of a solo colour shot without a title or UI");
  if (shot.players) {
    shot.players = shot.players.map((p) => ({ styles: p.style ? [p.style] : STYLES, ...p }));
    const names = shot.players.map((p) => p.name);
    if (names.length < 1 || names.length > 8 || new Set(names).size !== names.length) bad("one to eight players, each with a name of its own");
    for (const p of shot.players) {
      if (!/^[A-Z][A-Za-z]{1,11}$/.test(p.name ?? "")) bad(`"${p.name}" is no name for a player: one word of letters with a capital first`);
      if (!Array.isArray(p.at)) bad(`${p.name} needs a place: at`);
      for (const s of p.styles) if (!STYLES.includes(s)) bad(`${p.name}: unknown style "${s}"`);
    }
    if (typeof shot.time !== "number") bad("a shared world has one time of day: give time as a number");
    for (const word of ["maker", "camera", "speed", "scene", "lead"]) if (raw[word] !== undefined) bad(`"${word}" belongs to a world of one's own. In a shared one it stands with the players, or not at all`);
  }
  if (shot.profiles) {
    const cast = shot.players?.map((p) => p.name) ?? ["maker"];
    if (!cast.every((id) => /^[a-z]+$/.test(shot.profiles[id] ?? "")) || Object.keys(shot.profiles).some((id) => !cast.includes(id))) bad("profiles must cover exactly the named players, or maker in a solo shot");
  }
  const cameras = shot.players ? shot.players.map((p, i) => [`player ${i + 1}`, p]) : [["camera", shot]];
  for (const [who, c] of cameras) {
    if (!c.camera) { bad(`${who} needs a camera: { path, look } or "eyes"`); continue; }
    if (c.camera !== "eyes") attempt(who, () => cameraMove({ fov: shot.fov, ...c.camera }, shot.frames / FPS)(0));
  }
  checkCast(shot, bad);
  if (shot.title) checkTitle(shot.title, shot.frames, bad);
  if (shot.needs) { if (Array.isArray(shot.needs)) checkNeeds(shot.needs, shot, bad); else bad("`needs` is a list, see lib/needs.mjs"); }
  if (shot.players && (shot.title || typeof shot.scene === "object")) bad("titles and scenes belong to a world of one's own");
  if (["storm", "reeling"].includes(shot.scene?.name)) checkStorm(shot.scene, shot.frames, bad);
  if (raw.freshSky !== undefined && raw.freshSky !== true) bad("`freshSky` is true or left out");
  if (typeof shot.time !== "number") attempt("time", () => track(shot.time, "linear"));
  attempt("speed", () => track(shot.speed ?? 1));
  if (wrong.length) throw new Error(wrong.join("\n"));
  return shot;
}
/**
 * All that a picture depends on, as one text. What is only told to people does not count, nor which looks are kept, since all of them show
 * the same scene, nor the ratio of a device, which follows the film.
 */
export const textOf = (shot) => { const { about, needs, styles, depth, ...own } = JSON.parse(JSON.stringify(shot)); if (own.device) delete own.device.ratio; return JSON.stringify(own); };
/** What one player leaves behind: a picture for each style, named after the player, and the depth if asked for. */
export const playerPictures = (p) => [...p.styles.map((style) => ({ key: p.styles.length > 1 ? `${p.name}-${style}` : p.name, style })), ...(p.depth ? [{ key: `${p.name}-depth`, style: "depth" }] : [])];
/** Names of all pictures of a shot, as a cut calls them. Each comes with the name of the depth that belongs to it. */
export function picturesOf(shot) {
  if (!shot.players) return new Map(shot.styles.map((s) => [s, { depth: shot.depth ? "depth" : null, player: null }]));
  return new Map(shot.players.flatMap((p) => playerPictures(p).filter((x) => x.style !== "depth").map((x) => [x.key, { depth: p.depth ? `${p.name}-depth` : null, player: p.name }])));
}
export { EASE };

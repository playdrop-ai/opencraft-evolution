/**
 * What the rig touches in the game, private or not. The game changes under it, so everything it relies on is written
 * down once, here: the stage looks before it begins whether all of it is there (`gone`), and the self check compares the
 * same list with the present source without opening the game (lib/present.mjs).
 *
 * Every entry is a class of the game with the file it is written in, and below it the ways through its members, each with
 * the names that are used at its end. "creatures[]" is one of a list, and a name with "?" may be absent before the rig
 * has done its first work. Ask only for what is really needed.
 */
const BODY = ["x", "y", "z", "px", "py", "pz", "vx", "vy", "vz", "yaw", "pyaw"];

export const TOUCHED = {
  App: { file: "src/app/app.ts", members: {
    "": ["clock", "last", "slowAt", "stage", "land", "actors", "session", "core", "hub", "ui", "audio", "friends", "looks", "rig", "lens", "canvas", "course"],
    core: ["due", "resolution", "autoTier", "breather", "quality", "resized", "around", "compositor", "styles", "camera", "size", "caps", "device", "lightAt", "addLayer", "warmOthers"],
    "core.camera": ["far"], "core.caps": ["backend", "hdr"], "core.quality": ["tier", "mobile"],
    "core.resolution": ["sample", "scale"], "core.breather": ["breathe"], "core.around": ["reset"], "core.compositor": ["set", "quad"], "core.device": ["renderer"],
    "core.styles": ["render", "draw", "prepare", "slots", "active", "lastFrame", "qualityChanged", "get"], "core.styles.slots.pixel": ["target?"],
    land: ["world", "take", "stream", "settled", "regions"], "land.world": ["work", "get", "top", "setBlock", "raycast", "hash", "progress"], actors: ["dye", "orders", "ready", "people"],
    session: ["sim", "pace", "shared", "advance", "view", "command"], "session.pace": ["advance", "alpha"],
    "session.sim": ["tick", "dayTick", "step", "drain", "view", "player", "creatures", "waylamps", "world", "addCreature", "setBlock", "hash", "pace", "paces", "cue", "newId"],
    "session.sim.player": [...BODY, "id", "ride", "flying", "peak", "slots", "slot", "health", "food", "air", "ground", "action", "actionTick", "stride", "gesture", "gestureEnd"],
    "session.sim.creatures[]": [...BODY, "id", "kind", "tint?", "pitch", "ppitch", "trust", "friend", "action", "actionTick", "stride", "herd", "mood", "tx", "ty", "tz", "clock", "stuck"],
    "session.sim.waylamps[]": ["index", "x", "y", "z", "raised", "braziers", "state", "away", "tired?"],
    hub: ["yaw", "pitch", "slot", "sample", "use"], ui: ["el", "play", "go", "liveBackdrop", "setLook", "screen", "pages"], audio: ["cue"], looks: ["now"], rig: ["firstPerson", "calm", "play", "setBehind", "tucked"],
    friends: ["play"], "friends.play": ["you", "emote", "ping"], course: ["enter"],
  } },
  GuestSim: { file: "src/net/guest-sim.ts", members: { "": ["outgoing", "past", "playout", "tracks", "shown", "ghosts", "corrections"], playout: ["reset"], corrections: ["count", "largest", "refused"] } },
  VoxelStyle: { file: "src/render/styles/voxel/index.ts", members: { "": ["solid", "objectMaterial"], solid: ["depthTexture"] } },
  RealStyle: { file: "src/render/styles/real/index.ts", members: { "": ["shadows", "sky", "objectMaterial", "ground"], ground: ["stuff"], "ground.stuff": ["load"], sky: ["solving"], shadows: ["scene", "cascades", "movers"], "shadows.cascades[]": ["dirty"] } },
  AudioDirector: { file: "src/audio/director.ts", members: { "": ["touch", "play", "band", "bank"], bank: ["hold", "has", "get"] } },
};

/** The steps of a way: "session.sim.creatures[]" is session, sim, creatures and then "[]", one of them. */
export const stepsOf = (path) => (path ? path.split(".").flatMap((k) => (k.endsWith("[]") ? [k.slice(0, -2), "[]"] : [k])) : []);
/** A name as a person would write it, for messages. */
export const told = (who, path, name = "") => [who, path, name].filter(Boolean).join(".").replace("?", "");

/**
 * What a running object lacks of its list. A list without anybody in it and a part that is only there in a shared world
 * cannot be looked at and are passed over; that is what the comparison with the source is for.
 */
export function gone(who, it) {
  // The silent stand-in for the sound (page/silent.js) answers to every name without having it.
  const lacks = (at, n) => !(n in at) && at[n] === undefined;
  return Object.entries(TOUCHED[who].members).flatMap(([path, names]) => {
    let at = it, absent = null;
    for (const step of stepsOf(path)) {
      if (at === null || at === undefined) break;
      if (step === "[]") { at = at[0]; continue; }
      if (lacks(at, step)) { absent = told(who, path); break; }
      at = at[step];
    }
    if (absent) return [absent];
    return at === null || at === undefined ? [] : names.filter((n) => !n.endsWith("?") && lacks(at, n)).map((n) => told(who, path, n));
  });
}

const COMMENT = /\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, ROOTS = { app: [], sim: ["session", "sim"], core: ["core"] };
/** What every list, map and function has of its own. */
const OWN = new Set([Array, Map, Set, Function].flatMap((c) => Object.getOwnPropertyNames(c.prototype)));
/**
 * Ways into the game that stand written out in a script of the page, from `app`, `sim` or `core` on, and are missing in the
 * list above. What a script keeps under a shorter name of its own, `p` for the player or `c` for a creature, it does not see.
 */
export function unlisted(text) {
  const { "": first, ...more } = TOUCHED.App.members, known = new Set(first), guest = new Set(TOUCHED.GuestSim.members[""]), found = new Set();
  for (const [path, names] of Object.entries(more)) { const steps = stepsOf(path); for (let i = 1; i <= steps.length; i++) known.add(steps.slice(0, i).join(".")); for (const n of names) known.add([...steps, n.replace("?", "")].join(".")); }
  for (const [, root, way] of text.replace(COMMENT, "").matchAll(/(?<![\w$.])(?:this\.)?(app|sim|core)((?:\??\.[A-Za-z_$][\w$]*)+)/g)) {
    const steps = way.replace(/\?/g, "").split(".").slice(1), base = ROOTS[root];
    for (let i = 1; i <= steps.length; i++) {
      const name = [...base, ...steps.slice(0, i)].join(".");
      if (OWN.has(steps[i - 1]) || (root === "sim" && i === 1 && guest.has(steps[0]))) break;
      // Beyond the last name that is listed below a part, only the parts that have a list of their own are looked into.
      if (!known.has(name)) { const part = [...base, ...steps.slice(0, i - 1)].join("."); if (i === 1 || more[part]) found.add(name); break; }
    }
  }
  return [...found];
}

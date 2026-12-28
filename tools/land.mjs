/**
 * What two pages hold of the same land, for the tools that play with friends. `p` is a player of such a tool: `ask` runs a function in the frame of
 * the game, and `name` is for the messages.
 */

/** What a page holds of the land: the list of edits, and the blocks about the camp as they are drawn and stood on. One of them can be right without the other. */
const CAMP = { wide: 24, low: 20, high: 110 };
const landOf = (p) => p.ask(({ wide, low, high }) => {
  const w = window.__game.land.world, x0 = Math.floor(w.spawn.x) - wide / 2, z0 = Math.floor(w.spawn.z) - wide / 2; let blocks = "";
  for (let x = x0; x < x0 + wide; x++) for (let z = z0; z < z0 + wide; z++) for (let y = low; y < high; y++) blocks += String.fromCharCode(w.get(x, y, z));
  return { list: w.exportEditsText(), blocks, x0, z0 };
}, CAMP);
/**
 * True when both hold the same land. Plants spread by themselves, so only the same moment may be compared, and news needs a moment to arrive, a longer one
 * on a crowded machine. A difference that stays is written out.
 */
export async function sameLand(a, b, ms = 10_000) {
  for (const end = Date.now() + ms; ; await new Promise((done) => setTimeout(done, 250))) {
    const [x, y] = await Promise.all([landOf(a), landOf(b)]);
    if (x.list === y.list && x.blocks === y.blocks) return true;
    if (Date.now() < end) continue;
    const { wide, low, high } = CAMP, tall = high - low, cells = [];
    for (let i = 0; i < x.blocks.length && cells.length < 4; i++) if (x.blocks[i] !== y.blocks[i]) cells.push(`${x.x0 + Math.floor(i / tall / wide)},${low + (i % tall)},${x.z0 + (Math.floor(i / tall) % wide)} is ${x.blocks.charCodeAt(i)} for ${a.name} and ${y.blocks.charCodeAt(i)} for ${b.name}`);
    console.log(`     After ${ms / 1000} s the lists of edits are ${x.list === y.list ? "the same" : `${x.list.length} and ${y.list.length} characters long and differ`}; about the camp ${cells.join("; ") || "every block is the same"}.`);
    return false;
  }
}
/** How many blocks of one kind have been laid, as this page knows it. The sources only read the list, so this also counts in a page of the finished package. */
export const laid = (p, key) => p.ask(async (want) => { const { decodeEdits } = await import("/src/world/index.ts"), { blockDef } = await import("/src/content/blocks.ts"); return decodeEdits(window.__game.land.world.exportEdits()).cells.filter((c) => blockDef(c.state).key === want).length; }, key);

/** The saved list can be right even when the terrain a player walks on is wrong. Check each placed block in that terrain. */
export const keptBuild = (p, edits, key) => p.ask(async ([text, want]) => {
  const { decodeEdits, fromBase64 } = await import("/src/world/index.ts"), { blockDef } = await import("/src/content/blocks.ts");
  const { cells, seed } = decodeEdits(fromBase64(text)), world = window.__game.land.world;
  const built = cells.filter((c) => blockDef(c.state).key === want);
  return seed === world.seed && built.length > 0 && built.every(({ cx, cz, index, state }) => {
    const x = cx * 16 + (index & 15), z = cz * 16 + ((index >> 4) & 15);
    return world.isLoaded(x, z) && world.get(x, index >> 8, z) === state;
  });
}, [edits, key]);

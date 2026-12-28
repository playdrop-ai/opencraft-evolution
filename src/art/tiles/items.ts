/**
 * What one carries, 16 x 16, drawn by hand. Light falls from the upper left, and every thing has a rim in a dark tone of its own colour,
 * never black, so that it stands out on any ground and still belongs to it.
 */
import { CARROT, ROAST_CARROT } from "../garden";
import { ROD, TROUT } from "../angling";
import { draw, type Legend, type Tile } from "./tile";

/** Tones of a metal or another stuff: rim, shade, body, light, glint. */
export type Stuff = readonly [string, string, string, string, string];
export const STUFF = {
  wood: ["#3f2c14", "#6b4f29", "#8a6a3a", "#a9854d", "#c09c62"], stone: ["#3b3b3e", "#626266", "#808084", "#9d9da1", "#b9b9bc"],
  iron: ["#4b4e55", "#8b8f97", "#b9bcc2", "#dcdee1", "#ffffff"], gold: ["#7a4a0c", "#c98a1c", "#f0c332", "#fbe25c", "#fff8bb"],
  diamond: ["#0f4a4f", "#1f9196", "#3fcfcd", "#86ece6", "#dcfffb"], leather: ["#4a2614", "#7a4326", "#9a5a35", "#b87549", "#d09566"],
  copper: ["#5e2413", "#a4502f", "#cf7449", "#e89a70", "#f8c9a6"], brick: ["#4e1d14", "#8a3f2d", "#a9533d", "#c06a51", "#d38b72"],
} as const satisfies Record<string, Stuff>;
const as = (s: Stuff): Legend => ({ o: s[0], d: s[1], m: s[2], l: s[3], w: s[4] });
const HAFT: Legend = { x: "#38260f", y: "#5f4320", z: "#8a6735", Z: "#a68148" };

const TOOLS = {
  pickaxe: `
    ................
    .....ooooo......
    ....olllmmooo...
    .....ooommmmzx..
    ........oomzZyo.
    .........xzZymo.
    ........xzZyodmo
    .......xzZyx.omo
    ......xzZyx..omo
    .....xzZyx...odo
    ....xzZyx....odo
    ...xzZyx.....odo
    ..xzZyx.......o.
    .xzZyx..........
    .xZyx...........
    ..xx............`,
  axe: `
    ................
    ....ooo.........
    ...ollmoo...xx..
    ..olwmmmmooxZzx.
    ..olmmmmmmxzZyx.
    ..olmmmmmxzZyx..
    ..olmmmmxzZyo...
    ..ommmdxzZydo...
    ...oddxzZyoo....
    ....oxzZyx......
    ....xzZyx.......
    ...xzZyx........
    ..xzZyx.........
    .xzZyx..........
    .xZyx...........
    ..xx............`,
  shovel: `
    ................
    ...........oooo.
    ..........ollmmo
    .........ollmmmo
    .........olmmmdo
    .........ommmddo
    ........xzmmddo.
    .......xzZyooo..
    ......xzZyx.....
    .....xzZyx......
    ....xzZyx.......
    ...xzZyx........
    ..xzZyx.........
    .xzZyx..........
    .xZyx...........
    ..xx............`,
  hoe: `
    ................
    ......ooooo.....
    .....olllmmoxx..
    .....olmmmmxZzx.
    ......oomddzZyx.
    ........oxzZyx..
    ........xzZyx...
    .......xzZyx....
    ......xzZyx.....
    .....xzZyx......
    ....xzZyx.......
    ...xzZyx........
    ..xzZyx.........
    .xzZyx..........
    .xZyx...........
    ..xx............`,
  sword: `
    .............ooo
    ............owlo
    ...........owlmo
    ..........owlmo.
    .........owlmo..
    ........owlmo...
    .......owlmo....
    ......owlmo.....
    .oo..owlmo......
    .oloowlmo.......
    ..olmdmo........
    ...omdo.........
    ..xZomdo........
    .xZyx.ooo.......
    oozx............
    ooo.............`,
} as const;
export type ToolKind = keyof typeof TOOLS;
export type ToolStuff = "wood" | "stone" | "iron" | "gold" | "diamond";
export const tool = (kind: ToolKind, stuff: ToolStuff): Tile => draw(TOOLS[kind], { ...HAFT, ...as(STUFF[stuff]) });

const ARMOR = {
  helmet: `
    ................
    ................
    ................
    ....oooooooo....
    ...olllllmmmo...
    ..olwllmmmmmdo..
    ..ollmmmmmmmdo..
    ..olmmmmmmmmdo..
    ..olmdddddddmo..
    ..olmdoooooddo..
    ..olmo....oddo..
    ..ommo....oddo..
    ..oooo....oooo..
    ................
    ................
    ................`,
  chestplate: `
    ................
    ..oooo....oooo..
    .olllmo..olmmdo.
    .olwlmmoommmmdo.
    .ollmmmmmmmmmdo.
    .olmmlwllmmmddo.
    .ommolllmmmdodo.
    .oooollmmmmdooo.
    ...ollmmmmmdo...
    ...olmmmmmmdo...
    ...olmmmmmddo...
    ...olmmmmmddo...
    ...oddddddddo...
    ...ommmmmmddo...
    ....oooooooo....
    ................`,
  leggings: `
    ................
    ...oooooooooo...
    ..ollllllmmmdo..
    ..oddddddddddo..
    ..olwlmmmmmmdo..
    ..ollmmmmmmmdo..
    ..olmmmoommmdo..
    ..olmmo..ommdo..
    ..olmmo..ommdo..
    ..olmmo..ommdo..
    ..olmdo..omddo..
    ..olmmo..ommdo..
    ..olmmo..ommdo..
    ..ommdo..omddo..
    ..ooooo..ooooo..
    ................`,
  boots: `
    ................
    ................
    ................
    ................
    ..oooo....oooo..
    ..ollo....olmo..
    ..ollo....olmo..
    ..olmo....ommo..
    ..olmo....ommo..
    ..olmoo..oommo..
    .ollmmo..ommmdo.
    olwmmmo..ommmmdo
    ollmmdo..ommmddo
    odddddo..odddddo
    ooooooo..ooooooo
    ................`,
} as const;
export type ArmorKind = keyof typeof ARMOR;
export type ArmorStuff = "leather" | "iron" | "gold" | "diamond";
export const armor = (kind: ArmorKind, stuff: ArmorStuff): Tile => draw(ARMOR[kind], as(STUFF[stuff]));

const INGOT = `
  ................ ................ ................ ................ ................
  .......ooooooo.. .....oowllllmoo. ...oowlllllmmdo. ..olllllllmmddo. ..odlllllmmdddo.
  ..omddlmmdddddo. ..ommmddddddoo.. ..oddmmddddoo... ...ooddddoo..... .....oooo.......`;
const LUMP = `
  ................ ................ .....ooooo...... ....olwwlloo.... ...olwllllpmoo.. ..olllpllmmmmo.. ..ollllllmmmmdo. .olllllmmmdmmdo.
  .olpllmmmmmmddo. .ollmmmdmmpmdo.. .ommmmmmmmmddo.. .oddpmmmmdddo... ..oooddmddoo.... .....ooooo...... ................ ................`;
const RAW_IRON: Stuff = ["#54382a", "#93705a", "#bb9880", "#d8bda8", "#efdfd2"], RAW_COPPER: Stuff = ["#4d2a20", "#a0563a", "#c87450", "#dd9069", "#f0b08c"], RAW_GOLD: Stuff = ["#70460f", "#b88420", "#e0b03a", "#f4d263", "#fdf0a8"];
const GEM = `
  ................ ................ ................ ....oooooooo.... ...owwlllmmmo... ..owwlolllmomo..
  .owwloollmmoomo. .oooooooooooooo. .odllommmmoddoo. ..odlomllmoddo.. ...odlommodddo.. ....odlmmoddo...
  .....odmmddo.... ......odddo..... .......ooo...... ................`;

const FLESH: Legend = { o: "#5a1512", d: "#9c2f2a", m: "#c74a40", l: "#dd6f61", f: "#f0c7b4", F: "#fbe7dc", b: "#e9e0cc", B: "#a99e86" };
const ROAST: Legend = { o: "#331a0c", d: "#5e3319", m: "#834a26", l: "#a46438", f: "#b98a55", F: "#d9b27d", b: "#efe6d2", B: "#a99e86" };
const PINK: Legend = { ...FLESH, o: "#7a3030", d: "#cc7068", m: "#e89288", l: "#f4b0a6", f: "#fbdcd3", F: "#fff1ea" };
const TAN: Legend = { ...ROAST, o: "#4a2a10", d: "#8d5a28", m: "#b57d3e", l: "#d19c58", f: "#e2bb7d", F: "#f3dcae" };
const STEAK = `
  ................ ................ .....ooooo...... ...oofffffoo.... ..offFllllffoo.. ..ofllmmmmllffo. .oflmmdmmmmmlfo. .oflmmmmFFmmmfo.
  .offlmmFbBFmmlo. ..oflmmFFmmdmo.. ..offlmmmmmddo.. ...oofllmmddo... .....ooddddo.... .......oooo..... ................ ................`;
const CHOP = `
  ................ ................ ................ .......ooooo.... .....ooflllfo... ....offlmmmlfo.. ...offlmmmmmlo.. ..offlmmmdmmmo..
  ..oflmmmmmmmdo.. ..oflmmmmmmdo... ..ofllmmmddo.... ...offlmddoo.... ....oooooobbo... .........obBo... ..........oo.... ................`;
const LEG = `
  ................ ................ .......ooooo.... .....oolllmmo... ....olFllmmmdo.. ....olllmmmmdo.. ...ollmmmmmmdo.. ...olmmmmmmddo..
  ...olmmmmmmdo... ...odmmmmddo.... ....oddddoo..... ...ooboooo...... .obbbo.......... .obBbo.......... ..oobo.......... ....o...........`;
const SHANK = `
  ................ ................ ..ooooooo....... .offllllloo..... .oflmmmmmllo.... .oflmdmmmmmlo... ..ofmmmmdmmmo... ..offmmmmmmmdo..
  ...offmmmmddo... ....ooffmdddo... ......oooddobo.. .........oobbbo. ...........obbBo ..........obbBo. ...........ooo.. ................`;
const ARROW = `
  ................ ........oooooo.. .......ollllwo.. ........oomlwo.. .........xolmo.. ........xZxolo.. .......xZx.omo.. ......xZx...o...
  .....xZx........ ....xZx......... .ffxZx.......... .fwfx........... .FfffF.......... ..FfwfF......... ...FFf.......... ................`;
const BUCKET: Legend = { o: "#45484f", d: "#7f838b", m: "#adb1b8", l: "#d5d8dc", w: "#f6f7f8", k: "#2e3036", K: "#3d4047" };
const PAIL = (surface: string): string => `
  ................ ................ ....oooooooo.... ..o${surface}o.. .ol${surface.slice(0, 5)}${surface.slice(3, 8)}mo. .olooooooooommo.
  .olwllmmmmmddo.. .oolwlmmmmdddoo. .o.olllmmmddo.o. .o.olwlmmmddo.o. ..ooollmmmddoo.. ....ollmmmdo.... ....olmmmddo.... .....oddddo..... ......oooo...... ................`;

/** Every plain item by its key. */
export const ITEM_TILES: Readonly<Record<string, () => Tile>> = {
  stick: () => draw(`
    ................ ................ .............xx. ............xZyx ...........xZyx. ..........xzZx.. .........xZyx... ........xZyx....
    .......xzZx..... ......xZyx...... .....xZyx....... ....xzZx........ ...xZyx......... ..xZyx.......... ..xyx........... ...x............`, HAFT),
  /** The letter p: grains of another tone in the lump. */
  coal: () => draw(LUMP, { ...as(["#0f0f11", "#1f1f23", "#2f2f34", "#434349", "#6a6a73"]), p: "#8a8a94" }),
  charcoal: () => draw(LUMP, { ...as(["#15100c", "#2a211a", "#3b3027", "#4e4135", "#6e5e4f"]), p: "#221a14" }),
  raw_iron: () => draw(LUMP, { ...as(RAW_IRON), p: "#f4e9e0" }), raw_copper: () => draw(LUMP, { ...as(RAW_COPPER), p: "#5fa88a" }), raw_gold: () => draw(LUMP, { ...as(RAW_GOLD), p: "#fff3a8" }),
  iron_ingot: () => draw(INGOT, as(STUFF.iron)), copper_ingot: () => draw(INGOT, as(STUFF.copper)), gold_ingot: () => draw(INGOT, as(STUFF.gold)), brick: () => draw(INGOT, as(STUFF.brick)),
  diamond: () => draw(GEM, as(STUFF.diamond)),
  umbrite: () => draw(`
    ................ .........o...... ........olo..... ........owmo.... .......olwmo.... ...o...olwmdo... ..olo..olwmdo... ..owmo.olwmdo.o.
    ..olmdoolwmdoolo .oolmdoolmmdolmo .olomdoolmmdolmo .olmodoolmddomdo .olmdoolmmddmddo ..oddoodmdddddo. ...oooooooooooo. ................`, { o: "#2a1050*2", d: "#5b28a0*4", m: "#8a4bd6*5", l: "#b98af0*6", w: "#ead6ff*8" }),
  flint: () => draw(`
    ................ ................ ................ ........ooo..... ......oolldo.... .....olllmddo... ....olwlmmddo... ....ollmmdddo...
    ...olwlmmdddo... ...ollmmddddo... ..ollmmddddo.... ..olmmddddo..... ..oddddooo...... ...oooo......... ................ ................`, as(["#121316", "#2a2c31", "#3f4248", "#5d6169", "#8d929b"])),
  clay_ball: () => draw(`
    ................ ................ ................ ................ ......oooo...... ....oollllmo.... ...ollwllmmmo... ...olwllmmmmdo..
    ..ollllmmmmmdo.. ..olllmmmmmddo.. ..olmmmmmmmddo.. ...ommmmmmddo... ...oddmmmdddo... ....ooddddoo.... ......oooo...... ................`, as(["#565c69", "#868d9b", "#a2a9b7", "#b8bfcb", "#d3d8e0"])),
  leather: () => draw(`
    ................ ................ ..oo........oo.. .olmo..oo..olmo. .olmmoolmoommdo. ..ommmlmmmmmdo.. ...olwlmmmmmo... ...ollmmmmddo...
    ...olmmmmmmdo... ..olmmmmmmmddo.. .olmmmmmmmmmddo. .olmmddoodmmddo. .omddoo..oodddo. ..ooo......ooo.. ................ ................`, as(STUFF.leather)),
  string: () => draw(`
    ................ ................ ........ooo..... .......olwlo.... ......oloooo.... .....olo..oloo.. .....olo...olwo. ......olo...oolo
    .......olooo.olo ........olwloolo ...oo....oooolo. ..olwo.....olo.. .olooloooolo.... .olo.owllwo..... ..o...oooo...... ................`, { o: "#7d7a74", l: "#d9d6cf", w: "#ffffff" }),
  feather: () => draw(`
    ................ ................ ..........ooooo. ........oolllwo. .......ollllqwo. ......olllmqwo.. .....olllmqllo.. .....ollmqlmo...
    ....olllqllmo... ....ollqllmo.... ....olqlldo..... ....oqllmo...... ...oqddoo....... ..oqooo......... .oqo............ ..o.............`, { o: "#6f7076", d: "#b4b6bc", m: "#cfd1d6", l: "#eceef0", w: "#ffffff", q: "#9a9ca3" }),
  bone: () => draw(`
    ................ ................ ...........oo... ..........olwo.. ..........olmoo. ..........olmlwo .........olmmmdo ........olmdooo.
    .......olmdo.... ......olmdo..... ..ooololmdo..... .olwllmdo....... .omdlmdo........ ..oolmo......... ...omdo......... ....oo..........`, { o: "#6d6751", d: "#b9b295", m: "#d9d3bb", l: "#efebd9", w: "#ffffff" }),
  gunpowder: () => draw(`
    ................ ................ ................ ................ ................ ................ .......o........ ......odo..o....
    .....odmmoodo... ....odmllmdmdo.. ...odmlmmldmmdo. ..odmldmlmmdlmdo .odmmlmmdmlmmddo .oddmmdmmmddmddo ..oooooooooooooo ................`, { o: "#2c2b2d", d: "#4a494c", m: "#676669", l: "#8b8a8d" }),
  paper: () => draw(`
    ................ ................ ....ooooooooo... ....owwwwwwlo... ....owddddwlo... ...owwwwwwwlo... ...owdddddwlo... ...owwwwwwlo....
    ...owddddwwlo... ..owwwwwwwwlo... ..owdddddwwlo... ..owwwwwwwlo.... ..olllllllloo... ..oooooooooo.... ................ ................`, { o: "#8b8468", d: "#c4bd9f", l: "#dcd7c0", w: "#f7f4e6" }),
  book: () => draw(`
    ................ ................ ....ooooooooo... ...ollllllmmoo.. ...olwmmmmmmoPo. ...olmyyyymmoPo. ...olmmmmmmmoPo. ...olmyyymmmoPo.
    ...olmmmmmmmoPo. ...olmmmmmmmoPo. ...olmmmmmmdoPo. ...oddddddddopo. ...opppppppppPo. ....oPPPPPPPpo.. .....oooooooo... ................`, { o: "#3f1512", d: "#6d2420", m: "#8d332c", l: "#a9473d", w: "#c96a5c", y: "#dcb851", p: "#cfc7a8", P: "#efe9d2" }),
  wheat: () => draw(`
    ................ ...........o.o.. ..o.......owowo. .owo..o..omwmo.. .omwoowo.omwmo.. ..omwmwo.owmo... ..omwmwoomwo.o.. ...omwmowmoowo..
    ....omwmwmomwo.. .....omwmmwmo... ......omlmmo.... .....orrrro..... ....odlodlo..... ...odlo.odlo.... ..odlo...odlo... ..oo......oo....`, { o: "#6b4e16", d: "#a37a28", l: "#c79c3c", m: "#d9b14b", w: "#f3d97e", r: "#8c3b28" }),
  seeds: () => draw(`
    ................ ................ ................ ....oo.......... ...olmo...oo.... ...omdo..olmo... ....oo...omdo... .......o..oo....
    ..oo..olmo...... .olmo.omdo..oo.. .omdo..oo..olmo. ..oo.......omdo. .....oo.....oo.. ....olmo........ ....omdo........ .....oo.........`, { o: "#2e4716", d: "#5c7d2b", m: "#7fa03e", l: "#aecb66" }),
  sugar: () => draw(`
    ................ ................ ................ ................ ................ ................ .......oo....... ......owlo......
    .....owwldo..... ....owwlwldo.... ...owlwwwlldo... ..owwwlwwwlddo.. .owlwwwlwwlwldo. .odllldlldllddo. ..oooooooooooo.. ................`, { o: "#8f959d", d: "#c0c6cd", l: "#e2e6ea", w: "#ffffff" }),
  egg: () => draw(`
    ................ ................ ................ .......ooo...... ......olllo..... .....olwllmo.... .....owwllmo.... ....olwllmmdo...
    ....olllllmdo... ....ollllmmdo... ....olllmmmdo... .....ommmddo.... ......odddo..... .......ooo...... ................ ................`, { o: "#7d6748", d: "#c2a67d", m: "#d9c199", l: "#ebdab8", w: "#fdf6e4" }),
  arrow: () => draw(ARROW, { ...HAFT, ...as(STUFF.iron), f: "#d9dbe0", F: "#9a9ca3" }),
  glow_arrow: () => draw(ARROW, { ...HAFT, o: "#7d4a10*3", l: "#ffd46a*8", m: "#f3a93c*7", w: "#fff6cf*9", f: "#ecd9a8", F: "#a98c56" }),
  wayspark: () => draw(`
    ................ .......oo....... .......ow....... ......olwo...... ......olwo...... .....odlwlo..... ..oooodlwlooo... .omdddmwwlllwwo.
    ..oomddmwlllwo.. ....oodmmlooo... .....odmlo...... ......omlo...... ......omlo...... .......mo....... .......oo....... ................`, { o: "#a8641a*5", d: "#e29a35*7", m: "#f6c04e*8", l: "#ffe289*9", w: "#fffbe2*9" }),
  storm_veil: () => draw(`
    ................ ...oo........... ..olwoo.....oo.. ..omllwoooooowlo ..odmmllwwwlllmo ...odmmmllllmmdo ...oedmmmmmmmddo ....oeddmmmmddeo
    ....oqeedddddeeo .....oqqeeeeeqo. .....oqyqqqqqqo. ......oqqyqqyqo. ......oqqqqqqo.. .......oqqqqo... ........oooo.... ................`, { o: "#1f2638", q: "#33405e", e: "#465a80", d: "#5a739b", m: "#7891b6", l: "#a3b9d4", w: "#dbe6f2", y: "#f4d35e*7" }),
  ember_spark: () => draw(`
    ................ ................ .......r........ ......rr...r.... ...r..ror.rr.... ...rr.roorror... ....rroyyoor.... ....royyyyor....
    ...rroywwyoorr.. ..rrooywwyyor... ....royyyyor.... ....rooyyoor.... ...rr.roor.rr... ...r...rr...r... ................ ................`, { r: "#a92a08*6", o: "#ee6f18*8", y: "#ffc23f*9", w: "#fff4c0*9" }),
  bowl: () => draw(`
    ................ ................ ................ ................ ................ ................ ..oooooooooooo.. .olddddddddddmo.
    .oloooooooooomo. .olllmmmmmmmddo. ..ollmmmmmmddo.. ..olmmmmmmmddo.. ...ommmmmmddo... ....ooddddoo.... ......oooo...... ................`, as(["#3f2a14", "#5f4423", "#7f5f34", "#9f7b48", "#b8945e"])),
  bucket: () => draw(PAIL("kkkkkkkkkk"), BUCKET),
  water_bucket: () => draw(PAIL("wWWwwWWwwW"), { ...BUCKET, W: "#4f8fd6", w: "#8fbbe8" }),
  lava_bucket: () => draw(PAIL("vVVvVVVvvV"), { ...BUCKET, V: "#f0801e*9", v: "#ffc845*9" }),

  apple: () => draw(`
    ................ ................ .......sgG...... .......sGg...... ....ooosooo..... ...ollmsmmmo.... ..olwlmmmmmmo... ..olllmmmmmdo...
    ..ollmmmmmmdo... ..ommmmmmmmdo... ..ommmmmmmddo... ...ommmmmddo.... ...oddmmdddo.... ....ooddooo..... .....oo.oo...... ................`, { o: "#5a0f12", d: "#9a1c20", m: "#c62a2c", l: "#e04c45", w: "#ffb0a2", s: "#5a3d1c", g: "#4f8a2f", G: "#77b148" }),
  golden_apple: () => draw(`
    ................ ................ .......sgG...... .......sGg...... ....ooosooo..... ...ollmsmmmo.... ..olwlmmmmmmo... ..olllmmmmmdo...
    ..ollmmmmmmdo... ..ommmmmmmmdo... ..ommmmmmmddo... ...ommmmmddo.... ...oddmmdddo.... ....ooddooo..... .....oo.oo...... ................`, { ...as(STUFF.gold), s: "#5a3d1c", g: "#4f8a2f", G: "#77b148" }),
  bread: () => draw(`
    ................ ................ ................ .........oooo... .......oollmmo.. .....oolwlmdmo.. ....olwlmdlmmdo. ...olwldlmmmmdo.
    ..ollldlmmmdddo. ..olldlmmmddoo.. .olllmmmmddo.... .olmmmmddoo..... .odddddoo....... ..oooooo........ ................ ................`, { o: "#4f2f10", d: "#8d5a24", m: "#b57c38", l: "#d3a057", w: "#efcd8c" }),
  raw_beef: () => draw(STEAK, FLESH), cooked_beef: () => draw(STEAK, ROAST), raw_pork: () => draw(CHOP, PINK), cooked_pork: () => draw(CHOP, TAN),
  raw_mutton: () => draw(SHANK, { ...FLESH, o: "#611c1a", d: "#a83c38", m: "#cf5b52", l: "#e07e72" }), cooked_mutton: () => draw(SHANK, ROAST), raw_chicken: () => draw(LEG, { ...PINK, o: "#8a5a45", d: "#d79f86", m: "#ecbda6", l: "#f7d5c3", F: "#fff0e6" }), cooked_chicken: () => draw(LEG, TAN),
  berries: () => draw(`
    ................ ................ ........gG...... ......ggsGg..... .....gG.s.gG.... ....oo..s...oo.. ...olmo.soo.lmo. ...omdos.lmoomdo
    ....oo.soomdo.o. .....s.lmooo.... ....oosomdo..... ...olmo.oo.oo... ...omdo...olmo.. ....oo....omdo.. ...........oo... ................`, { o: "#5e0f22", d: "#a01c38", m: "#cf2f4c", l: "#f27a8c", s: "#4c6b2a", g: "#4a7a31", G: "#6b9c45" }),
  mushroom_stew: () => draw(`
    ................ ................ ................ ................ .....SSssSS..... ...SSsrRssbBSS.. ..oSsssrsssbsso. .olsSbBsssRrsmo.
    .olosssSssssomo. .ollooooooooddo. ..ollmmmmmmddo.. ..olmmmmmmmddo.. ...ommmmmmddo... ....ooddddoo.... ......oooo...... ................`, { ...as(["#3f2a14", "#5f4423", "#7f5f34", "#9f7b48", "#b8945e"]), s: "#c69a68", S: "#a87a4a", r: "#c5342a", R: "#e9604e", b: "#7a573a", B: "#a17c5a" }),
  pumpkin_pie: () => draw(`
    ................ ................ ................ ................ ....oooooooo.... ..oowlwlwlwloo.. .olwpPpppPppwlo. .owpppPpppPppwo.
    .olppPpppppPplo. .owlpppPpppplwo. ..olwlwlwlwlmo.. ..odmlmlmlmldo.. ...oddmdmdmdo... ....oooooooo.... ................ ................`, { o: "#5a3510", d: "#a06c2c", m: "#c28d42", l: "#dcae62", w: "#f1d191", p: "#d9812a", P: "#ee9f47" }),

  shears: () => draw(`
    ................ ................ .........oo..... ........owlo.... ........olmo.oo. .......olmdooolo .......olmo.olwo ......olmdoolmo.
    .....yolmoolmdo. ....yyyyrlmdo... ..yy.yyrdddo.... .yy...yyyoo..... .yy..yy.yy...... .yyyyy..yy...... ..yyy..yyy...... ................`, { ...as(STUFF.iron), y: "#8c2f28", r: "#4b4e55" }),
  flint_and_steel: () => draw(`
    ................ ................ ................ ..ooooo......... .olwlldo........ .oldooodo....... .olo..odo....... .olo...oo..ff...
    .olo......fffk.. .oldo....fFffkk. ..oldoo.fFfffkk. ...oddofFffkkk.. ....oookkkkkk... ......kkkkk..... ................ ................`, { ...as(STUFF.iron), f: "#4a4d54", F: "#7d828b", k: "#23252a" }),
  campfire: () => draw(`
    .......r........ ......rr...r.... ......ror.rr.... ...r.rrooorr.... ...rrrooYoor.... ....rooYYoorr... ....roYYwYoor... ...rrooYwYoor...
    ....rooYwYor.... .kkkkroYYorkkkk. .kZzzkkoYkkzZyk. ..kkzzzZzzzzkk.. .kkzzyykkyyzZkk. .kZzykk..kkyzyk. ..kkk......kkk.. ................`, { k: "#2c1d0d", y: "#5f4320", z: "#7d5b30", Z: "#a68148", r: "#c23a10*7", o: "#f07a1c*9", w: "#fff4c0*9", Y: "#ffc23f*9" }),
  fishing_rod: () => draw(ROD, { k: "#372210", a: "#753e16", h: "#78512f", i: "#cc9c5a", b: "#c07824", c: "#ffce78", y: "#ff5036", w: "#fcf1d6" }),
  carrot: () => draw(CARROT, { k: "#7e341d", a: "#c94d17", b: "#fb7e20", c: "#ffc14a", l: "#9acc38", L: "#327634" }),
  roast_carrot: () => draw(ROAST_CARROT, { k: "#502320", a: "#87301b", b: "#cf6522", c: "#ffa946", h: "#755527" }),
  raw_trout: () => draw(TROUT, { k: "#172b35", a: "#27525c", b: "#4a8686", c: "#9dd4cd", y: "#d87978", z: "#ffb490", w: "#edf8e6" }),
  cooked_trout: () => draw(TROUT, { k: "#492117", a: "#92391c", b: "#b85a22", c: "#dc8538", y: "#9b482f", z: "#af5f39", w: "#ffce79" }),
  bow: () => bow(0),
  shield: () => draw(`
    ................ ...oooooooooo... ..olwllllllmmo.. ..olzZzyzZzymo.. ..olzZzyzZzymo.. ..olzZzyzZzymo.. ..olzZowlozymo.. ..olzZolmozymo..
    ..olzZommozymo.. ..olzZzyzZzymo.. ..ommzZyzZyddo.. ...omzZyzZydo... ....omdzZydo.... .....ommddo..... ......oooo...... ................`, { ...as(STUFF.iron), z: "#7f5a30", Z: "#9b7341", y: "#5f4220" }),
  grapple: () => draw(`
    ................ .........oo..... ....oo..olo.oo.. ...olo..olo.olo. ...olooolmoolmo. ...odmlllmlmdo.. ....oddmmmddo... ......odmo...... 
    ......rRo....... .....rR......... ....rR...rrr.... ....rR..rR.Rr... .....rRrR...rR.. ......rr....rR.. .......rRrRrR... ........rrrr....`, { ...as(STUFF.iron), r: "#a3834f", R: "#d8bb84" }),
  glider: () => draw(`
    ................ .......oo....... .....ooRRoo..... ...ooRRrrRRoo... ..oRRrrccrrRRo.. .oRrrrccccrrrRo. oRrrrccccccrrrRo orrrccccccccrrro
    orqqqqqqqqqqqqro .oo...z..z...oo. .......zz....... .......zz....... ......zzzz...... .....z....z..... ................ ................`, { o: "#4f1a14", r: "#b5402f", R: "#d6614a", q: "#7e2a1e", c: "#ecdfbe", z: "#7a5c34" }),
};

/** The bow, at rest and in three steps of drawing. */
export function bow(drawn: 0 | 1 | 2 | 3): Tile {
  const limbs = draw(`
    ................ ......oooo...... .....oZzzzoo.... ......ooozzzo... .........ozzyo.. ..........ozzo.. ..........oZzyo. ...........ozzo.
    ...........ozzo. ..........oozyo. ..........ozzo.. .........ozzyo.. ......ooozzyo... .....oZzzyoo.... ......oooo...... ................`, { o: "#38260f", y: "#5f4320", z: "#8a6735", Z: "#a68148" });
  const string = [
    "................ ................ ................ ......s......... ......s......... ......s......... ......s......... ......s......... ......s......... ......s......... ......s......... ......s......... ......s......... ................",
    "................ ................ ................ ......s......... .....s.......... .....s.......... ....s........... ....saaaaaaaaah. ....s........... .....s.......... .....s.......... ......s......... ................ ................",
    "................ ................ ................ .....s.......... ....s........... ....s........... ...s............ ..saaaaaaaaaah.. ...s............ ....s........... ....s........... .....s.......... ................ ................",
    "................ ................ ................ .....s.......... ....s........... ...s............ ..s............. saaaaaaaaaaah... ..s............. ...s............ ....s........... .....s.......... ................ ................",
  ][drawn];
  return draw(string, { s: "#e4e1d8", a: "#a68148", h: "#c9ccd0" }, limbs);
}

const TOOL_KEY = new RegExp(`^(wood|stone|iron|gold|diamond)_(${Object.keys(TOOLS).join("|")})$`), ARMOR_KEY = new RegExp(`^(leather|iron|gold|diamond)_(${Object.keys(ARMOR).join("|")})$`);
const kept = new Map<string, Tile | null>();
/** The drawing of whatever lies flat in the hand: tools, armor and goods. Null for a block, which is shown as itself. */
export function itemTile(key: string): Tile | null {
  let t = kept.get(key);
  if (t === undefined) {
    const made = TOOL_KEY.exec(key), worn = ARMOR_KEY.exec(key);
    t = Object.hasOwn(ITEM_TILES, key) ? ITEM_TILES[key]() : made ? tool(made[2] as ToolKind, made[1] as ToolStuff) : worn ? armor(worn[2] as ArmorKind, worn[1] as ArmorStuff) : null;
    kept.set(key, t);
  }
  return t;
}

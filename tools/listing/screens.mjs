/**
 * The twelve screenshots of the store page. Each is one moment of play out of the running game, taken by the film rig. All that
 * makes a picture is data here: the land and the point in it, the hour, who does what, the lens, and the frame that is kept.
 * Nobody touches a finished picture. If the land or a look has changed, change numbers here and run shoot.mjs again.
 *
 * The order moves from food and shelter to a shared home, mining and building, then a ride across the valley.
 * Land, house and tower are the ones of the films, tools/film/films/scenes.mjs. When that land moves, the films and these pictures move together.
 */
import { readFileSync } from "node:fs";
import { harvest, firelight } from "../film/films/closeups.mjs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { CATCHES, TOWER, VALLEY, ahead, from, round, shots, stands, yard } from "../film/films/scenes.mjs";
import { writePng } from "../film/lib/png.mjs";
import { sheet } from "../film/lib/sheet.mjs";
import { lanes, pack, patient, still } from "./lib.mjs";

const WIDE = [1920, 1080], TALL = [1080, 1920];

// Keep exactly one copy of every translation, next to the other store copy.
const app = JSON.parse(readFileSync(new URL("../../catalogue.json", import.meta.url), "utf8")).apps[0];
const editions = { [app.sourceLocale]: app, ...app.listingLocalizations };
function captions(name) {
  const list = name.endsWith("portrait") ? "screenshotsPortrait" : "screenshotsLandscape";
  return Object.fromEntries(Object.entries(editions).map(([lang, { listing }]) => {
    const entry = listing[list].find((m) => m.path === `listing/screenshots/${name}.png`);
    if (!entry) throw new Error(`No caption for ${lang}/${name}`);
    return [lang, { title: entry.title, alt: entry.alt }];
  }));
}

const scenes = shots(), q = from(yard()), tower = round(TOWER), IN = ahead(yard());
/** Another land for the night: the yard is a clearing, and the wood begins right of the house. `o` and `d` are those of a valley, so that every scene could stand there. */
const WOOD = { seed: 42, o: [3, 47, 0], d: [0, -1], time: 0.13 }, night = shots(WOOD).fight, w = from(yard(WOOD));
/** A scene of the films through another lens, or at another hour. */
const seen = (shot, camera, more) => ({ ...shot, needs: undefined, ...more, camera: { ...shot.camera, ...camera } });

// ---- Friends -------------------------------------------------------------------------------------------------------
/** The three before their house. The window that is kept is Tavi's. */
const friends = (camera, more) => ({
  ...scenes.friends, ...more,
  players: scenes.friends.players.map((one) => {
    if (one.name === "Tavi") return { ...one, styles: ["toon"], camera: { ...one.camera, ...camera } };
    if (one.name === "Juno") return { ...one, belt: ["diamond_sword"], do: one.do.map((event) => event.jump ? { ...event, jump: false } : event) };
    return one;
  }),
});

/** Bring the party closer around the wolf so each player fits in the narrow frame. */
function friendsTall() {
  const party = friends({ path: [q(-0.46, 1.22, -8.24)], look: [q(0.57, 2.68, 0)], fov: 85 }, { time: 0.455 });
  const spots = { Tavi: [0.52, -2.4], Mira: [-1.37, -3.1], Juno: [1.9, -3.3] };
  party.players = party.players.map((p) => {
    const [x, z] = spots[p.name];
    return { ...p, at: q(x, null, z), do: p.do.filter((e) => !e.route) };
  });
  party.creatures = party.creatures.map((p) => ({ ...p, at: q(-0.34, null, -3.97) }));
  return party;
}

// ---- Build ---------------------------------------------------------------------------------------------------------
/** Half done: the walls are up to the eaves, gable and roof stand on the side of the lake only, and in front one more plank is missing. */
const HALF = ({ level, front, side }) => level >= 3 && side >= (front === 0 ? -1 : 0);
/**
 * Through the eyes of somebody who hovers before the wall, as one does in Creative, and has just set a plank. The belt lies on the picture as in play; only what
 * explains the first steps, the goal and the corner buttons are left away.
 */
const building = (at, aim, fov, more) => ({
  seed: VALLEY.seed, time: 0.455, preroll: 60, lead: 2, blocks: stands(VALLEY, HALF), camera: "eyes", fov, ui: true, hands: "keyboard", device: { size: [960, 540] },
  css: ".oc-held, .oc-goal, .oc-hands, .oc-said, .oc-call, .oc-rail, .oc-thumb, .oc-line, .oc-notes { display: none !important; }",
  maker: { at: q(...at), fly: true, look: [IN, 0], belt: ["oak_planks", "oak_log", "spruce_stairs", "glass_pane", "cobblestone", "bricks", "torch", "lantern"], do: [{ at: -1.5, slot: 0, aim: q(...aim) }, { at: 0, place: true, for: 0.05 }] }, ...more,
});

/** Leave the hotbar and touch buttons in the frame. The labels and hints depend on language. */
const phone = {
  hands: "touch", device: { size: [450, 800], touch: true },
  css: ".oc-held, .oc-line, .oc-goal, .oc-notes, .oc-said { display: none !important; }",
};
function mineTall() {
  const mine = firelight({ backlight: true });
  return { ...mine, ...phone, fov: 82, maker: { ...mine.maker, at: [56.45, 16.05, 5.22], look: [10, -6] } };
}

// ---- Light ---------------------------------------------------------------------------------------------------------
/** The great lamp in the desert, the second one of world 7. Three of its four fires burn, the last one catches in frame CATCHES, and a moment later the lamp. */
const waking = (path, look, fov, more) => seen(scenes.lamp, { path: [path], look: [look], times: undefined, lookTimes: undefined, fov }, more);

// ---- The pictures --------------------------------------------------------------------------------------------------
/**
 * One entry per picture, in the order of the store page: `file` below listing/, `size`, the `look` it is drawn in, the `shot` in
 * the words of tools/film/README.md, the `frame` that is kept, and in `text` what the store page says about it: only what is
 * truly seen, with names as in the texts of the game. `why` tells why it won. `tried` holds what stood beside it, each with the
 * reason why it lost; `shoot.mjs --tries` makes them all again, small and beside each other, with the chosen one first.
 */
export const SCREENS = {
  "farm-landscape": {
    file: "screenshots/farm-landscape.png", size: WIDE, look: "voxel", tells: "harvest", frame: 12,
    shot: harvest(), tried: {},
    why: "One field seen from above, with two kinds of crops, the animals they feed and a carrot in hand.",
    text: captions("farm-landscape"),
  },
  "voxel-landscape": {
    file: "screenshots/voxel-landscape.png", size: WIDE, look: "voxel", tells: "danger", frame: 150,
    shot: seen(night, { path: [w(-2, 1.6, -5.4)], look: [w(1.7, 1.4, -0.9)] }),
    why: "The one picture in which something is at stake: a lit house at night, somebody with a sword before its door, and what comes out of the dark towards them.",
    text: captions("voxel-landscape"),
    tried: {
      sooner: { why: "Earlier. An arrow has just struck, so the one before the door is red all over.", frame: 40 },
      far: { why: "From further off. One sees more of the house, and the figures are small.", shot: night },
      slope: { why: "At the foot of a dark slope, in world 7. Grass stands before the legs of the maker.", shot: (() => { const B = { seed: 7, o: [36, 44, 75], d: [0, -1], time: 0.13 }, b = from(yard(B)); return seen(shots(B).fight, { path: [b(-2, 1.6, -5.4)], look: [b(1.7, 1.4, -0.9)] }); })() },
    },
  },
  "toon-landscape": {
    file: "screenshots/toon-landscape.png", size: WIDE, look: "toon", eye: "Tavi", tells: "friends", frame: 178,
    shot: friends({ path: [q(-1.8, 1.44, -8.63)], look: [q(0.42, 2.9, 0)], fov: 66 }),
    why: "The three friends celebrate by their lake house. One waves a lantern, one jumps and one has a sword. The wolf wears the same red collar as on the cover.",
    text: captions("toon-landscape"),
    tried: {
      near: { why: "From nearer. The friends are larger, and the house is only a wall.", shot: friends() },
      lake: { why: "From the shore. Lake and cane belong to it, and the cane hides the friends.", shot: friends({ path: [q(-5, 2.6, -12)], look: [q(0, 1.8, -1)] }) },
    },
  },
  "mine-landscape": {
    file: "screenshots/mine-landscape.png", size: WIDE, look: "real", tells: "mining", frame: 18,
    shot: firelight({ backlight: true }), tried: {},
    why: "The moment before the first swing, warm torchlight on cold ore at the edge of the lava pool.",
    text: captions("mine-landscape"),
  },
  "pixel-landscape": {
    file: "screenshots/pixel-landscape.png", size: WIDE, look: "pixel", tells: "build", frame: 30,
    shot: building([2.17, 2.7, -5.9], [-0.6, 3.33, 0], 77, { time: 0.3 }),
    why: "What one sees while one plays: planks in the hand, the bar below, and a house that is half done. The hotbar and crosshair show exactly how to place the next plank.",
    text: captions("pixel-landscape"),
    tried: {
      right: { why: "From the other side. The lake is gone.", shot: building([-3, 2.6, -4.6], [-1, 2.98, 0], 74) },
    },
  },
  "real-landscape": {
    file: "screenshots/real-landscape.png", size: WIDE, look: "real", tells: "creatures", frame: 150,
    shot: scenes.ride,
    why: "The whole promise in one picture: a horse one has tamed, a lake, a wood, a mountain with snow on it, and all of it can be walked to.",
    text: captions("real-landscape"),
    tried: {
      sooner: { why: "At the start of the ride. The post with the flag stands right behind the rider.", frame: 20 },
      later: { why: "At the end. A long flat rock hides the lake.", frame: 290 },
    },
  },
  "mine-portrait": {
    file: "screenshots/mine-portrait.png", size: TALL, look: "real", tells: "mining", frame: 18,
    shot: mineTall(), tried: {},
    why: "The torch below the ore and the one by the player's shoulder light the rock and the hand separately.",
    text: captions("mine-portrait"),
  },
  "pixel-portrait": {
    file: "screenshots/pixel-portrait.png", size: TALL, look: "pixel", tells: "build", frame: 30,
    shot: building([1.21, 1.8, -5.15], [-0.55, 2.47, 0], 82, { time: 0.436, ...phone }), tried: {},
    why: "The wall over the door is within reach and the selected plank is visible beside the touch controls.",
    text: captions("pixel-portrait"),
  },
  "friends-portrait": {
    file: "screenshots/friends-portrait.png", size: TALL, look: "toon", eye: "Tavi", tells: "friends", frame: 178,
    shot: friendsTall(), tried: {},
    why: "All three friends and their wolf fit between the edges of the roof. Tavi is just above the door.",
    text: captions("friends-portrait"),
  },
  "voxel-portrait": {
    file: "screenshots/voxel-portrait.png", size: TALL, look: "voxel", tells: "dig", frame: 130,
    shot: seen(scenes.dig, { fov: 82 }),
    why: "What everybody digs for: diamonds, and a pickaxe of diamond already in the next block of them.",
    text: captions("voxel-portrait"),
    tried: { sooner: { why: "The first block of ore bursts. The pickaxe is hidden behind the shoulder.", frame: 60 } },
  },
  "real-portrait": {
    file: "screenshots/real-portrait.png", size: TALL, look: "real", tells: "creatures", frame: 150,
    shot: seen(scenes.ride, { fov: 62, path: [from(VALLEY)(-23.4, 1.52, -6.2)], look: [from(VALLEY)(-23.47, 1.87, 0)] }, { time: 0.076 }), tried: {},
    why: "The early mist separates the far bank from the rider. The mountain fits above the trees.",
    text: captions("real-portrait"),
  },
  "toon-portrait": {
    file: "screenshots/toon-portrait.png", size: TALL, look: "toon", tells: "light", frame: CATCHES + 70,
    shot: waking(tower(11.4, 1.6, 13), tower(0.8, 2.2, 0.8), 74),
    why: "Night, and a light that opens over the whole desert. The maker stands before it, small, and the tower is seen from foot to crown.",
    text: captions("toon-portrait"),
    tried: {
      catching: { why: "Just as it catches. The glare is still over everything.", frame: CATCHES + 24 },
      near: { why: "From nearer. The edge of the picture cuts the maker in two.", shot: waking(tower(9.4, 0.4, 11), tower(1.6, 1.8, 1.6), 74) },
    },
  },
};

// ---- Making them ---------------------------------------------------------------------------------------------------
/** Smooth looks are drawn twice as large and made smaller, which leaves clean edges. The squares of Pixel are whole pixels and stay as they are. */
const finer = (look, draft) => (draft || look === "pixel" ? 1 : 2);
const take = (print, folder, name, { shot, look, eye, frame }, size, draft, say) => patient(() => still(print, name, shot, { frame, look, eye, size, folder, fine: finer(look, draft), say: (text) => { if (process.env.OC_FILM_TRACE || text.startsWith("Careful")) say(`${name}: ${text}`); } }), name, say);

/**
 * Makes the screenshots named in `only`, all without it, and writes them below `out`.
 *   print  the frozen copy of the game they are taken from      work  a folder for what lies about in between
 *   draft  half the size, every pixel drawn once
 * Returns for each { name, file, size, bytes, far, psnr }, or { name, error } for one that could not be made; the others go on.
 */
export async function make({ print, work, out, only = Object.keys(SCREENS), draft = false, say = (text) => console.log(text) }) {
  const made = [], jobs = only.map((name) => ({ name, ...SCREENS[name], size: SCREENS[name].size.map((v) => (draft ? v / 2 : v)) }));
  const between = await mkdtemp(join(work, "stills-"));
  try {
    await lanes(jobs, async (job) => {
      const { name, size, look } = job;
      try {
        const pixels = await take(print, between, name, job, size, draft, say), { file: data, far, psnr } = await pack(pixels, size), file = join(resolve(out), job.file);
        await mkdir(dirname(file), { recursive: true }); await writeFile(file, data);
        made.push({ name, file, size, bytes: data.length, far, psnr });
        say(`${name}: ${size.join("x")}, ${(data.length / 1024).toFixed(0)} KiB, ${far ? `colours in restless places at most ${far} beside the true ones` : "every bit as the game drew it"}`);
        if (far && look === "pixel") say(`${name}: Careful: the squares of Pixel should keep every bit`);
      } catch (error) { say(`${name}: ${error.message}`); made.push({ name, error: error.message }); }
    });
  } finally { await rm(between, { recursive: true, force: true }); }
  return made;
}

/** For each picture a sheet of the chosen shot and those that lost against it, small, in the order in which they stand above. Returns the files. */
export async function tries({ print, work, out, only = Object.keys(SCREENS), say = (text) => console.log(text) }) {
  const files = [], between = await mkdtemp(join(work, "tries-"));
  try {
    for (const name of only) {
      const screen = SCREENS[name], size = screen.size.map((v) => v / 2), jobs = [["chosen", {}], ...Object.entries(screen.tried)].map(([key, other], i) => ({ ...screen, ...other, key, i })), pictures = [];
      await lanes(jobs, async (job) => { pictures[job.i] = await take(print, between, `${name}-${job.key}`, job, size, true, say); });
      const laid = sheet(pictures, size), file = join(resolve(out), `tries-${name}.png`);
      await writeFile(file, writePng(laid.data, laid.size));
      say(`${name}: ${jobs.map((j) => j.key).join(", ")}`); files.push(file);
    }
  } finally { await rm(between, { recursive: true, force: true }); }
  return files;
}

/** What the store page says about the screenshots, in the shape of its fields, one entry per language. */
export function texts() {
  const list = (way, language) => Object.entries(SCREENS).filter(([name]) => name.endsWith(way)).map(([, s]) => ({ path: `listing/${s.file}`, ...s.text[language] }));
  return Object.fromEntries(Object.keys(editions).map((language) => [language, { screenshotsLandscape: list("landscape", language), screenshotsPortrait: list("portrait", language) }]));
}

/**
 * The two large pictures of the store page. Each is one frozen instant of the running game in all four looks at once, cut into
 * strips, with the name of the game over it. shoot.mjs makes them together with the screenshots.
 *
 * The film rig (tools/film) draws the same instant four times, so every line runs on across a cut, and the cuts
 * run through what stands in the middle: one horse, drawn in three looks. Then the four are cut together, the name is laid over them in one
 * piece, and the file is packed. Nothing is painted, moved or graded by hand: place, hour, action, lens, cuts and name are the
 * numbers in HEROES. If the land or a look has changed, change those.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { VALLEY, ahead, from, rider } from "../film/films/scenes.mjs";
import { openBrowser } from "../film/lib/browser.mjs";
import { LINEAR, project, toByte } from "../film/lib/masks.mjs";
import { tellNeed } from "../film/lib/needs.mjs";
import { writePng } from "../film/lib/png.mjs";
import { scoutShot } from "../film/lib/record.mjs";
import { openLand, rehearse } from "../film/lib/rehearse.mjs";
import { sheet } from "../film/lib/sheet.mjs";
import { readShot } from "../film/lib/shot.mjs";
import { pack, patient } from "./lib.mjs";
import { paintTitle, readWordmark, tallOf } from "./title.mjs";

const LOOKS = ["pixel", "voxel", "toon", "real"], WIDE = [1920, 1080], TALL = [1080, 1920];

// ---- The scene -----------------------------------------------------------------------------------------------------
/** The first view of world 2, where the films begin: the meadow, the lake and the mountain with snow on it. */
const lake = from(VALLEY), YAW = ahead(VALLEY);
/** The hour in which the four skies differ most and yet all are warm: the sun is low, and land and faces still have light. */
const EVENING = 0.44;
/**
 * Somebody gallops up from the lake towards us. The horse waits at `at`, [right, ahead], on the level ground of the camp; `eye` and `look` count from the
 * rider, right, up from the ground and towards us. The lens keeps the distance from where the rider first stood: beside the horse, and a saddle lower.
 * `turn` is how far the way bends from the straight line.
 */
const SADDLE = 1.1, gallop = (at, eye, look, fov, { time = EVENING, turn = 0, dye = 1 } = {}) => {
  const [r, a] = at, near = ([x, y, z]) => lake(r + 1.3 + x, y - SADDLE, a - 0.4 - z);
  return { seed: VALLEY.seed, time, lead: 2.6, ...rider(lake, at, YAW + 180 + turn, { start: -0.9, dye }), camera: { path: [near(eye)], look: [near(look)], fov, follow: { who: "maker", soft: 0.05, rise: 0.05 } } };
};

/**
 * Strips as on the icon of the game, in the order of its looks. The inner two are narrower, so that a square from the middle holds a good piece of all four.
 * The middle line runs behind the rider and through the horse, so it lies a little to the left.
 */
const STRIPS = { way: "across", at: [1 / 3, 0.488, 2 / 3], lean: 12.4 }, NARROW = { ...STRIPS, at: [0.25, 0.46, 0.75] };

/**
 * One entry per file: `file` below listing/, `size`, the four looks, the `shot` in the words of tools/film/README.md, the
 * `frame` that is kept, the `cut`, and where the name stands: its middle, its upper edge and its width as shares of the
 * picture. `sits` says that the maker sits. `why` tells why it won, `tried` holds what lost against it, as in screens.mjs.
 */
export const HEROES = {
  "hero-landscape": {
    file: "hero-landscape.png", size: WIDE, look: LOOKS, frame: 24, cut: STRIPS, title: { x: 0.5, y: 0.1, width: 0.4 }, sits: true,
    shot: gallop([-3, 5], [-2.5, 1.52, 2.9], [0.1, 1.87, 0], 62),
    why: "The horse comes out of Voxel into Toon and on into Real. One sees the face of the rider and the whole gallop, behind them the lake and the mountain.",
    tried: {
      front: { why: "Right at us. The head of the horse hides the rider.", shot: gallop([-3, 5], [1, 1.5, 4.2], [0.1, 1.85, 0], 62) },
      right: { why: "From the other side. The sun stands behind the wood in Real and washes the mountain out, and the horse turns its head away from us.", shot: gallop([-3, 5], [2.9, 1.5, 3.2], [0.1, 1.85, 0], 62) },
      day: { why: "The same in the morning. Clear and friendly, but the four skies are all blue, and a row of games is full of blue skies.", shot: gallop([-3, 5], [-2.5, 1.52, 2.9], [0.1, 1.87, 0], 62, { time: 0.13 }) },
    },
  },
  "hero-portrait": {
    file: "hero-portrait.png", size: TALL, look: LOOKS, frame: 24, cut: NARROW, title: { x: 0.5, y: 0.245, width: 0.76 }, sits: true,
    shot: gallop([-3, 5], [-2.5, 1.7, 3], [0, 2.1, 0], 84),
    why: "One horse in three looks: the tail in Voxel, the rider in Toon, the head in Real. Above them the four skies carry the name.",
    tried: {
      right: { why: "From the other side. The head of the horse lies in Pixel, its face away from us.", shot: gallop([-3, 5], [2.5, 1.7, 3], [0, 2.1, 0], 84) },
      day: { why: "The same in the morning. The four skies are all blue.", shot: gallop([-3, 5], [-2.5, 1.7, 3], [0, 2.1, 0], 84, { time: 0.13 }) },
    },
  },
};

// ---- The cut -------------------------------------------------------------------------------------------------------
/** The line between two looks: cream as the cord of the name, and thin. `wide` is a share of the shorter side. */
const SEAM = { wide: 0.0052, color: [248, 236, 208], strength: 0.92 };

/**
 * Which look a point of the picture belongs to, and how far it is from the nearest line, in pixels. Lines are given by where
 * they pass the middle, 0 to 1, and lean by `lean` degrees, as on the icon of the game.
 *   "across"  strips side by side, `at` counts from the left
 *   "down"    bands one above the other, `at` counts from the top; they climb to the right
 *   "fields"  four fields, `at` is the point in which both lines meet
 */
function cutter({ way, at, lean = 0 }, [w, h]) {
  const t = Math.tan((lean * Math.PI) / 180), k = Math.cos((lean * Math.PI) / 180);
  if (way === "across") return (x, y, out) => { let pane = 0, near = Infinity; for (const a of at) { const d = (x - a * w - (y - h / 2) * t) * k; if (d > 0) pane++; near = Math.min(near, Math.abs(d)); } out.pane = pane; out.near = near; };
  if (way === "down") return (x, y, out) => { let pane = 0, near = Infinity; for (const a of at) { const d = (y - a * h + (x - w / 2) * t) * k; if (d > 0) pane++; near = Math.min(near, Math.abs(d)); } out.pane = pane; out.near = near; };
  if (way === "fields") return (x, y, out) => { const a = (x - at[0] * w - (y - at[1] * h) * t) * k, b = (y - at[1] * h + (x - at[0] * w) * t) * k; out.pane = (a > 0 ? 1 : 0) + (b > 0 ? 2 : 0); out.near = Math.min(Math.abs(a), Math.abs(b)); };
  throw new Error(`Unknown cut "${way}". Known: across, down, fields`);
}

/**
 * Four pictures and the name become one. They come `fine` times as large as the result: every new pixel is the mean light of
 * what it covers, which keeps the edges of the Pixel look hard, for its squares are whole pixels in both sizes.
 * Returns { pixels, pane }: RGB, and for each pixel the look it belongs to, or 255 where a line or the name lies.
 */
export function compose(pictures, name, cut, [w, h], fine = 1) {
  const W = w * fine, H = h * fine, place = cutter(cut, [W, H]), half = (Math.min(W, H) * SEAM.wide) / 2, seam = SEAM.color.map((v) => LINEAR[v]), out = Buffer.alloc(w * h * 3), panes = new Uint8Array(w * h), here = { pane: 0, near: 0 }, n = fine * fine;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, pane = -1;
    for (let v = 0; v < fine; v++) for (let u = 0; u < fine; u++) {
      const X = x * fine + u, Y = y * fine + v, i = (Y * W + X) * 4;
      place(X + 0.5, Y + 0.5, here);
      const from = pictures[here.pane], on = Math.min(1, Math.max(0, half - here.near + 0.5)) * SEAM.strength, a = name ? name.pixels[i + 3] / 255 : 0;
      let R = LINEAR[from[i]], G = LINEAR[from[i + 1]], B = LINEAR[from[i + 2]];
      if (on) { R += (seam[0] - R) * on; G += (seam[1] - G) * on; B += (seam[2] - B) * on; }
      if (a) { R += (LINEAR[name.pixels[i]] - R) * a; G += (LINEAR[name.pixels[i + 1]] - G) * a; B += (LINEAR[name.pixels[i + 2]] - B) * a; }
      pane = on || a || (pane >= 0 && pane !== here.pane) ? 255 : here.pane;
      r += R; g += G; b += B;
    }
    const j = y * w + x;
    out[j * 3] = toByte(r / n); out[j * 3 + 1] = toByte(g / n); out[j * 3 + 2] = toByte(b / n); panes[j] = pane;
  }
  return { pixels: out, pane: panes };
}

// ---- Making them ---------------------------------------------------------------------------------------------------
/** What the film rig is asked to look after. The game never draws more than 1920x1080 by itself, so a finer picture has to ask for it. */
const shotOf = (name, { shot, frame }, large) => readShot(name, {
  ...shot, frames: frame + 1, quality: { maxWidth: Math.max(...large), maxHeight: Math.min(...large) },
  needs: [{ what: "free", by: 0.5 }, { what: "see", who: "maker", tall: 0.12 }, { what: "sky", least: 0.12 }, { what: "apart", who: "maker" }],
});

/** Things that would spoil the picture and that numbers can tell. The rest has to be looked at. Returns the looks in which the maker stands. */
function judge({ title: t, cut, sits }, [w, h], seen, say) {
  const careful = (text) => say(`Careful: ${text}`), tall = seen.tall * t.width * w, box = [(t.x - t.width / 2) * w, t.y * h, (t.x + t.width / 2) * w, t.y * h + tall], side = Math.min(w, h), left = (w - side) / 2, top = (h - side) / 2;
  if (box[0] < 0.1 * w || box[2] > 0.9 * w || box[1] < 0.1 * h || box[3] > 0.9 * h) careful("the name reaches into the outer tenth");
  if (box[0] < left + 0.04 * side || box[2] > left + 0.96 * side || box[1] < top + 0.04 * side || box[3] > top + 0.96 * side) careful("the name does not fit into the middle square");
  const up = sits ? 1.25 : 1.9, body = [0, up * 0.5, up].map((over) => project([seen.maker.x, seen.maker.y + over, seen.maker.z], seen.camera, [w, h])), place = cutter(cut, [w, h]), here = {}, tallness = Math.abs(body[2][1] - body[0][1]), wide = tallness * 0.13;
  const panes = new Set(body.slice(1).flatMap(([x, y]) => [-wide, wide].map((d) => { place(x + d, y, here); return here.pane; })));
  if (!sits && panes.size !== 2) careful("the maker does not stand in two looks: no cut runs through him, or more than one");
  // In an upright picture a horse fills the width long before its rider fills the height.
  if (tallness < (!sits ? 0.38 : h > w ? 0.17 : 0.25) * h) careful("the maker is small");
  if (body.some(([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3])) careful("the name covers the maker");
  if (body.slice(1).some(([x, y]) => x - wide < left || x + wide > left + side || y < top || y > top + side)) careful("head and chest of the maker are not in the middle square");
  say(`the maker is ${((100 * tallness) / h).toFixed(0)} % of the height, in ${[...panes].map((p) => LOOKS[p]).join(" and ")}, feet at ${Math.round((100 * body[0][0]) / w)} % across and ${Math.round((100 * body[0][1]) / h)} % down`);
  return [...panes];
}

/**
 * The game draws the Pixel look in squares of whole pixels: 360 lines of them in a window 1080 high, 270 in one of 540. The
 * larger squares are what one still recognises on a small card, so Pixel is taken from a window whose shorter side is 540, and
 * each of its pixels becomes a square here. Nothing is softened by that. Returns the size of that window and the side of a square.
 */
function windowOf(large) { const side = Math.min(...large) / 540; return Number.isInteger(side) ? { size: large.map((v) => v / side), side } : { size: large, side: 1 }; }
function enlarge(pixels, [w, h], side) {
  const out = Buffer.alloc(w * side * h * side * 4), row = w * side * 4;
  for (let y = 0; y < h; y++) {
    const to = y * side * row;
    for (let x = 0; x < w; x++) { const c = pixels.readUInt32LE((y * w + x) * 4); for (let u = 0; u < side; u++) out.writeUInt32LE(c, to + (x * side + u) * 4); }
    for (let v = 1; v < side; v++) out.copy(out, to + v * row, to, to + row);
  }
  return out;
}
/** Mean difference of two pictures of one size, 0 to 255, looked at in squares of 24 pixels. The same instant gives about 1, another place far more. */
function apart(a, b, [w, h], side = 24) {
  let sum = 0, n = 0;
  for (let y = 0; y + side <= h; y += side) for (let x = 0; x + side <= w; x += side) { let d = 0; for (let v = 0; v < side; v += 3) for (let u = 0; u < side; u += 3) { const i = ((y + v) * w + x + u) * 4; d += a[i] + a[i + 1] + a[i + 2] - b[i] - b[i + 1] - b[i + 2]; } sum += Math.abs(d) / (3 * (side / 3) ** 2); n++; }
  return sum / n;
}
/** The instant in all four looks, `large` pixels each, in the order of LOOKS. */
async function take(print, shot, frame, large) {
  const pictures = [], small = windowOf(large);
  let coarse = null;
  // Both runs play the same simulation, tick for tick; the rig stands for that. Whether it did is looked at below.
  await Promise.all([
    scoutShot(print, shot, { size: large, frames: [frame], see: (look, _, pixels) => { pictures[LOOKS.indexOf(look)] = pixels; } }),
    small.side > 1 && scoutShot(print, shot, { size: small.size, only: ["pixel"], frames: [frame], see: (_, __, pixels) => { coarse = pixels; } }),
  ]);
  if (coarse) {
    const same = enlarge(coarse, small.size, small.side), far = apart(same, pictures[0], large);
    if (far > 6) throw new Error(`the two runs do not show the same instant, they are ${far.toFixed(1)} apart`);
    pictures[0] = same;
  }
  return pictures;
}

/** Opens what all large pictures need, and hands `work` a function that draws one of them: (name, hero, size, fine, say) to { pixels, pane }. */
async function studio(print, work) {
  const browser = await openBrowser();
  try {
    const land = await openLand(print), mark = await readWordmark(print);
    return await work(async (name, hero, size, fine, tell) => {
      const say = (text) => tell(`${name}: ${text}`), large = size.map((v) => v * fine), shot = shotOf(name, hero, large), seen = { tall: tallOf(mark) };
      const place = rehearse(land, shot, { each: (f, { camera, actors }) => { if (f === hero.frame) Object.assign(seen, { camera: { ...camera }, maker: { ...actors.find((a) => a.kind === "maker") } }); } });
      for (const n of place.report()) if (!n.ok) say(`Careful: ${n.text}`);
      const mine = judge(hero, size, seen, say);
      const pictures = await patient(() => take(print, shot, hero.frame, large), name, tell);
      for (const i of mine) place.paint(LOOKS[i], hero.frame, pictures[i], large);
      for (const n of place.report()) if (n.what === "apart") say(`${n.ok ? "" : "Careful: "}${tellNeed(n)}`);
      const { x, y, width } = hero.title, title = await paintTitle(browser, mark, { x: x * large[0], y: y * large[1], width: width * large[0] }, large);
      return compose(pictures, title, hero.cut, size, fine);
    });
  } finally { await browser.close(); }
}

/**
 * Makes the large pictures named in `only`, both without it, and writes them below `out`. Takes and returns the same as `make` in
 * screens.mjs. Smooth looks are drawn twice as large and made smaller, unless it is a `draft`.
 */
export async function make({ print, out, only = Object.keys(HEROES), draft = false, say = (text) => console.log(text) }) {
  const made = [], fine = draft ? 1 : 2;
  await studio(print, async (draw) => {
    for (const name of only) {
      const hero = HEROES[name], size = hero.size.map((v) => (draft ? v / 2 : v)), file = join(resolve(out), hero.file);
      try {
        const { pixels, pane } = await draw(name, hero, size, fine, say), { file: data, far, psnr } = await pack(pixels, size, { strict: Uint8Array.from(pane, (p) => (p === 0 ? 1 : 0)) });
        await mkdir(dirname(file), { recursive: true }); await writeFile(file, data);
        made.push({ name, file, size, bytes: data.length, far, psnr });
        say(`${name}: ${size.join("x")}, ${(data.length / 1024).toFixed(0)} KiB, ${far ? `colours in restless places at most ${far} beside the true ones, skies and Pixel bit for bit` : "every bit as the game drew it"}`);
      } catch (error) { say(`${name}: ${error.message}`); made.push({ name, error: error.message }); }
    }
  });
  return made;
}

/** For each picture a sheet of the chosen scene and those that lost against it, small, in the order in which they stand above. Returns the files. */
export async function tries({ print, out, only = Object.keys(HEROES), say = (text) => console.log(text) }) {
  const files = [];
  await studio(print, async (draw) => {
    for (const name of only) {
      const hero = HEROES[name], size = hero.size.map((v) => v / 2), list = [["chosen", {}], ...Object.entries(hero.tried)], pictures = [];
      for (const [key, other] of list) {
        const { pixels } = await draw(`${name}-${key}`, { ...hero, ...other }, size, 1, () => undefined), rgba = Buffer.alloc((pixels.length / 3) * 4, 255);
        for (let i = 0; i < pixels.length / 3; i++) pixels.copy(rgba, i * 4, i * 3, i * 3 + 3);
        pictures.push(rgba);
      }
      const laid = sheet(pictures, size), file = join(resolve(out), `tries-${name}.png`);
      await writeFile(file, writePng(laid.data, laid.size));
      say(`${name}: ${list.map(([key]) => key).join(", ")}`); files.push(file);
    }
  });
  return files;
}

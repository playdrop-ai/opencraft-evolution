/**
 * THE WORDS OF THE FILM. A few short lines in the lettering of the game's own name (src/ui/screens/wordmark.ts): cream
 * letters with a dark edge. The name only needs the letters of "OpenCraft Evolution"; here the alphabet is complete,
 * drawn the same way as centrelines, so that no font takes part and a line can be written letter by letter.
 *
 * A film exports `words: [{ line, at, until, place }]`: which line of LINES, from which frame until which, and where:
 *   "low"   the usual place, under the middle of the picture (default)
 *   "top"   under the upper edge, where the belt and the cross of the game leave room
 *   "end"   right at the bottom, under the name of the end card
 *   "note"  small, in the lower left corner
 *   "high"  in the sky, below the eighth that feeds and phones cover; for upright films
 *   "waist" under the middle, above the quarter that names and buttons cover; for upright films
 * `lay` is the number of frames in which it is laid, 30 if nothing is said. A single word wants fewer.
 * `size` makes it larger, 1.5 for a film that is seen small. In an upright film a line that is too wide stands in two rows.
 * `x` moves its middle, 0.5 if nothing is said, and `y` its baseline, to where the picture is calm. `wide` is the share of the width it may fill, 0.92.
 * `grand` sets the last word in a row of its own, that many times as large. `plate` darkens the picture softly behind the line, 0 to 1.
 * What is different in one language stands under its name, `fr: { x: 0.16 }`, and leaves the other languages alone.
 * `film cut <film>` lays them, see lib/cut.mjs. The language "none" is the film without words.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openBrowser } from "./browser.mjs";
import { readPng } from "./screen.mjs";
import { LANGUAGES } from "./takes.mjs";

/** One table. The French is the French of the game: it says "vous", and "styles" for the looks (src/ui/text/fr.ts). */
export const LINES = {
  looks: { en: "One world. Four looks.", fr: "Un monde. Quatre styles." },
  pixel: { en: "Pixel", fr: "Pixel" },
  voxel: { en: "Voxel", fr: "Voxel" },
  toon: { en: "Toon", fr: "Toon" },
  real: { en: "Real", fr: "Réel" },
  together: { en: "Play together", fr: "Jouez ensemble" },
  launch: { en: "Free on PlayDrop", fr: "Gratuit sur PlayDrop" },
  hands: { en: "Dig. Build. Craft.", fr: "Creusez. Bâtissez. Fabriquez." },
  // The same three one by one, each on its own chord.
  dig: { en: "Dig.", fr: "Creusez." }, build: { en: "Build.", fr: "Bâtissez." }, craft: { en: "Craft.", fr: "Fabriquez." }, climb: { en: "Climb.", fr: "Grimpez." }, glide: { en: "Glide.", fr: "Planez." }, explore: { en: "Explore.", fr: "Explorez." }, befriend: { en: "Befriend.", fr: "Apprivoisez." },
  // True of every frame: the rig films the running game, see README.md.
  filmed: { en: "Filmed in the game", fr: "Filmé dans le jeu" },
  night: { en: "Keep the light.", fr: "Gardez la lumière." },
  friends: { en: "Better with friends.", fr: "C'est mieux entre amis." },
  devices: { en: "Phone, keyboard or controller.", fr: "Téléphone, clavier ou manette." },
  end: { en: "Free in your browser, on PlayDrop", fr: "Gratuit dans votre navigateur, sur PlayDrop" },
  // The films of afterlight.mjs.
  pig: { en: "Nobody warned the pig.", fr: "Personne n'a prévenu le cochon." },
  unmoved: { en: "Not impressed.", fr: "Pas impressionné." },
  up: { en: "Now turn it all the way up.", fr: "Maintenant, mettez tout à fond." },
  own: { en: "Everyone picks their own look.", fr: "Chacun choisit son style." },
  falls: { en: "Then night falls.", fr: "Puis la nuit tombe." },
  brought: { en: "Good thing you brought friends.", fr: "Heureusement, vos amis sont là." },
  game: { en: "OpenCraft Evolution", fr: "OpenCraft Evolution" },
  play: { en: "Play free on PlayDrop", fr: "Jouez gratuitement sur PlayDrop" },
  quick: { en: "No download", fr: "Sans téléchargement" },
  browser: { en: "No download. Just your browser.", fr: "Sans téléchargement, dans votre navigateur." },
};
export { LANGUAGES };

/** Baseline 64, x-height 26, capitals from 6. [width, centreline]; capital commands are absolute, small ones relative. */
const GLYPH = {
  A: [50, "M1 64 25 6 49 64M10 44H40"], B: [41, "M1 6V64M1 6H20a14 14 0 0 1 0 28H1M20 34h4a15 15 0 0 1 0 30H1"], C: [47, "M47 15C31-3 1 5 1 35s30 38 46 20"], D: [49, "M1 6V64H16C36 64 48 54 48 35S36 6 16 6Z"],
  E: [38, "M37 7H1V64H38M1 35H31"], F: [38, "M37 7H1V64M1 35H30"], G: [48, "M47 15C31-3 1 5 1 35s30 38 46 22V38H30"], H: [44, "M1 6V64M43 6V64M1 35H43"], I: [2, "M1 6V64"], J: [37, "M12 6H36V44C36 69 8 70 1 53"], K: [41, "M1 6V64M38 6 3 38M15 28 40 64"],
  L: [35, "M1 6V64H34"], M: [54, "M1 64V6L27 42 53 6V64"], N: [43, "M1 64V6L42 64V6"], O: [56, "M28 5C11 5 1 17 1 35s10 30 27 30 27-12 27-30S45 5 28 5Z"], P: [39, "M1 64V6H22a16 16 0 0 1 0 32H1"],
  Q: [58, "M28 5C11 5 1 17 1 35s10 30 27 30 27-12 27-30S45 5 28 5ZM37 50 56 69"], R: [41, "M1 64V6H22a16 16 0 0 1 0 32H1M20 38 40 64"], S: [40, "M37 14C29 2 3 3 3 20C3 38 39 31 39 49C39 67 9 69 1 54"], T: [44, "M1 7H43M22 7V64"],
  U: [44, "M1 6V42C1 72 43 72 43 42V6"], V: [46, "M1 6 23 64 45 6"], W: [66, "M1 6 17 64 33 18 49 64 65 6"],
  a: [40, "M39 26V64M39 45a19 19 0 1 0 0 .1"], b: [40, "M1 3V64M1 45a19.5 19.5 0 1 1 0 .1"], c: [34, "M34 32a19 19 0 1 0 0 26"], d: [40, "M39 3V64M39 45a19 19 0 1 0 0 .1"], e: [39, "M1.5 45H39A19 19 0 1 0 33 59"],
  f: [27, "M27 6C14 1 9 9 9 20V64M0 28H23"], g: [40, "M39 26V68c0 21-25 24-35 12M39 45a19 19 0 1 0 0 .1"], h: [36, "M1 3V64M1 44C1 20 35 20 35 44V64"], i: [2, "M1 28V64M1 9v.2"], j: [13, "M12 28V74c0 10-6 13-12 11M12 9v.2"],
  k: [34, "M1 3V64M32 26 3 48M13 41 34 64"], l: [2, "M1 3V64"], m: [58, "M1 26V64M1 44C1 20 29 20 29 44V64M29 44C29 20 57 20 57 44V64"], n: [36, "M1 26V64M1 44C1 20 35 20 35 44V64"], o: [40, "M20 26a19 19 0 1 0 .1 0Z"],
  p: [40, "M1 26V87M1 45a19.5 19.5 0 1 1 0 .1"], q: [40, "M39 26V87M39 45a19 19 0 1 0 0 .1"], r: [23, "M1 26V64M1 46C2 30 11 24 23 27"], s: [31, "M29 32C23 23 3 23 3 35C3 47 30 42 30 54C30 67 7 67 1 57"], t: [26, "M9 10V50c0 13 8 17 17 12M0 28H25"],
  u: [36, "M1 26V46c0 24 34 24 34 0M35 26V64"], v: [38, "M1 26 19 64 37 26"], w: [56, "M1 26 15 64 28 32 41 64 55 26"], x: [34, "M2 26 32 64M32 26 2 64"], y: [38, "M1 26 19 62M37 26 17 76c-3 8-8 11-15 9"], z: [34, "M3 27H31L2 63H33"],
  ".": [3, "M1 63v.2"], ",": [6, "M5 61 1 74"], "'": [5, "M4 4 1 18"], "-": [22, "M1 42H21"],
};
/** Signs above and below, with the middle of the letter at 0. */
const SIGN = { "\u0301": "M-4 13 6 3", "\u0300": "M-6 3 4 13", "\u0302": "M-10 13 0 4 10 13", "\u0327": "M1 66c7 7 2 14-6 13", "\u0308": "M-8 9v.2M8 9v.2" };
const GAP = 17, SPACE = 27;

/** Moves a path right by editing its absolute x values, as the wordmark does. */
const shift = (path, dx) => path.replace(/([MLHCSAVZmlhcsavz])([^MLHCSAVZmlhcsavz]*)/g, (_, cmd, args) => {
  const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  if (cmd === "V" || cmd !== cmd.toUpperCase() || cmd === "Z") return cmd + n.join(" ");
  if (cmd === "H") return cmd + n.map((v) => v + dx).join(" ");
  if (cmd === "A") return cmd + n.map((v, i) => (i % 7 === 5 ? v + dx : v)).join(" ");
  return cmd + n.map((v, i) => (i % 2 === 0 ? v + dx : v)).join(" ");
});
/** A line as one path per letter. Throws for a letter that nobody has drawn yet. */
export function letters(text) {
  const out = []; let at = 0;
  for (const c of text) {
    if (c === " ") { at += SPACE; continue; }
    const [base, ...signs] = c.normalize("NFD"), glyph = GLYPH[base];
    if (!glyph || signs.some((s) => !SIGN[s])) throw new Error(`words.mjs has no letter "${c}"`);
    const high = base === base.toUpperCase() ? -14 : 0;
    out.push(shift(glyph[1], at) + signs.map((s) => shift(SIGN[s], at + glyph[0] / 2).replace(/^(M-?[\d.]+ )(-?[\d.]+)/, (_, a, y) => a + (Number(y) + (s === "\u0327" ? 0 : high)))).join(""));
    at += glyph[0] + GAP;
  }
  return { paths: out, width: at - GAP };
}
for (const line of Object.values(LINES)) for (const lang of LANGUAGES) letters(line[lang]);

const LAY = 30, LEAVE = 12;
/** Height of a small letter as a share of the height of the picture, and the baseline of the last row or the top of the first. */
const PLACES = { low: { x: 0.047, base: 0.885 }, top: { x: 0.047, base: 0.2 }, end: { x: 0.036, base: 0.935 }, note: { x: 0.024, base: 0.945, left: 0.03 }, high: { x: 0.03, top: 0.135 }, waist: { x: 0.03, base: 0.7 } };
/** From one row to the next, in units of the letters: from capitals to the tails of a g and a little air. */
const ROW = 98, EDGE = 24, WIDE = 0.92;
/** A row does not end with one of these: they belong to the word behind them. */
const LEANS = new Set(["la", "le", "les", "un", "une", "des", "the", "a", "an"]);

/**
 * The rows of a line in a picture of this size, and how large a unit of the letters is there. Whatever does not fit gets smaller;
 * in an upright picture it first breaks where both rows are most alike in width, but never between an article and its noun.
 */
export function rowsOf(text, wanted, [w, h], wide = WIDE) {
  const room = (rows) => (w * wide) / (Math.max(...rows.map((r) => letters(r).width)) + EDGE), words = text.split(" ");
  let rows = [text];
  if (h > w && room(rows) < wanted && words.length > 1) rows = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]).filter((_, i) => !LEANS.has(words[i].toLowerCase())).reduce((a, b) => (room(b) > room(a) ? b : a));
  return { rows, scale: Math.min(wanted, room(rows)) };
}

/** The picture of a line while the cord is being laid: `share` 0 to 1. The page is transparent. */
export function svg(text, place, [w, h], share, { size = 1, x: middle = 0.5, y: baseline, wide, grand = 0, plate = 0 } = {}) {
  const cut = grand ? text.lastIndexOf(" ") : text.length, { rows, scale: usual } = rowsOf(text.slice(0, cut), (PLACES[place].x * size * h) / 38, [w, h], wide);
  if (grand) rows.push(text.slice(cut + 1));
  const drawn = rows.map(letters), n = drawn.reduce((sum, r) => sum + r.paths.length, 0);
  const part = (i) => Math.max(0, Math.min(1, (share * (1 + 0.75) - (i / Math.max(1, n - 1)) * 0.75) / 1)), eased = (k) => 1 - (1 - k) ** 3;
  let first = 0;
  const parts = drawn.map(({ paths, width }, row) => {
    const large = grand && row === drawn.length - 1, scale = large ? usual * grand : usual, lift = grand && !large ? (76 * usual * grand) / scale - ROW : 0, from = first, { left, top, base = baseline } = { ...PLACES[place], ...(baseline === undefined ? {} : { base: baseline, top: undefined }) }, x = left === undefined ? w * middle - (width * scale) / 2 : left * w, y = top === undefined ? base * h - (64 + (rows.length - 1 - row) * ROW + lift) * scale : top * h + (row * ROW - 4) * scale; first += paths.length;
    const layer = (style, dash) => paths.map((d, i) => { const k = eased(Math.min(1, part(from + i) * 1.6)); return k <= 0 ? "" : `<path d="${d}" style="${style}" ${dash ? `opacity="${k >= 1 ? 1 : 0}"` : k < 1 ? `pathLength="1" stroke-dasharray="${k} 2"` : ""}/>`; }).join("");
    return `<g transform="translate(${x} ${y}) scale(${scale})">${layer("stroke:#15171f;stroke-width:23")}${layer("stroke:#f7f1e2;stroke-width:12.5")}</g>`;
  });
  const shade = plate ? `<div style="position:absolute;inset:0;opacity:${Math.min(1, share * 1.5)};background:radial-gradient(ellipse 48% 30% at ${middle * 100}% ${((baseline ?? PLACES[place].base ?? PLACES[place].top) - 0.06) * 100}%,rgba(10,14,30,${plate}) 0 35%,rgba(10,14,30,${plate * 0.6}) 60%,rgba(10,14,30,0) 100%)"></div>` : "";
  return `${shade}<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;inset:0;filter:drop-shadow(0 ${Math.min(w, h) * 0.004}px ${Math.min(w, h) * 0.012}px rgba(10,16,30,.55))">${parts.join("")}</svg>`;
}

/**
 * Lays the words over pictures. `over(frame, picture)` changes an RGBA picture in place. The cord is laid within half a second,
 * stands, and leaves in 12 frames; in between nothing has to be drawn again. Every drawing is kept in `folder`: `draw()` makes all of
 * them with one browser, and then any number of programs can lay them without one.
 */
export class Words {
  constructor(words, lang, size, folder) {
    this.lang = lang; this.size = size; this.folder = folder; this.cards = new Map();
    this.words = words.map((all) => {
      const w = { ...all, ...all[lang] }; for (const l of LANGUAGES) delete w[l];
       if (!LINES[w.line]) throw new Error(`There is no line "${w.line}" in words.mjs`); if (!PLACES[w.place ?? "low"]) throw new Error(`There is no place "${w.place}" for words`); if (w.until - w.at < (w.lay ?? LAY) + LEAVE) throw new Error(`"${w.line}" stands for less than ${LAY + LEAVE} frames`); return { place: "low", size: 1, ...w }; });
  }
  async card(word, step) {
    const share = Math.min(1, (step + 1) / (word.lay ?? LAY)), picture = svg(LINES[word.line][this.lang], word.place, this.size, share, word), key = createHash("sha1").update(picture).digest("hex");
    if (!this.cards.has(key)) {
      const file = join(this.folder, `${key}.png`);
      if (!existsSync(file)) {
        this.browser ??= await openBrowser(); this.page ??= await (await this.browser.newContext({ viewport: { width: this.size[0], height: this.size[1] } })).newPage();
        await this.page.setContent(`<body style="margin:0;background:transparent">${picture}</body>`);
        await mkdir(this.folder, { recursive: true }); await writeFile(`${file}.new`, await this.page.screenshot({ omitBackground: true })); await rename(`${file}.new`, file);
      }
      const { data } = readPng(await readFile(file)), dots = [];
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]) dots.push(i);
      this.cards.set(key, { data, dots });
    }
    return this.cards.get(key);
  }
  async draw() { for (const word of this.words) for (let step = 0; step < (word.lay ?? LAY); step++) await this.card(word, step); await this.close(); }
  /** The words that are seen between two frames. */
  within(from, to) { return this.words.filter((w) => w.at < to && w.until > from); }
  async over(frame, picture) {
    for (const word of this.within(frame, frame + 1)) {
      const { data, dots } = await this.card(word, frame - word.at), leave = word.stay ? 1 : Math.min(1, (word.until - frame) / LEAVE);
      for (const i of dots) { const a = (data[i + 3] / 255) * leave; for (let k = 0; k < 3; k++) picture[i + k] += (data[i + k] - picture[i + k]) * a; }
    }
    return picture;
  }
  close() { return this.browser?.close(); }
}

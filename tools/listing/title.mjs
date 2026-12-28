/**
 * The name of the game over a finished picture. The letters are those of the title page (src/ui/screens/wordmark.ts): cream
 * with a dark edge, and a lit lamp in the first O. They are read from the game that is filmed, so
 * a new lettering there is a new lettering here.
 *
 * On the title page "Evolution" is a small word under the end of the large one. A store card is often 240 pixels wide, so here
 * both words stand in the middle, one above the other, and the second one is larger. All of it is one closed shape: nothing
 * of the picture shows through between two letters, and no line between two looks can run through the name.
 */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { linesOf } from "../film/lib/letters.mjs";
import { REPO } from "../film/lib/print.mjs";
import { decode } from "../png.mjs";

/** In units of the letters, whose capitals are 60 high: thickness of the letters and of their edge, and how far the edge goes down. */
const CORD = 13.5, EDGE = 28, DEEP = 7;
const PAINT = { edge: "#15171f", under: "#0a0b10", cord: "#f7f1e2", shade: "#cbb48a", glow: "#5b4526", flame: "#ffb93f", core: "#fff2c4" };
/** Size of the second word beside the first, and the room between their base lines. */
export const SECOND = { scale: 0.76, down: 76 };

/** What the title page draws: the centre lines of both words and the three shapes of the lamp, as SVG tells them. */
export async function readWordmark(print) {
  const { build } = await import("esbuild"), file = join(print.scratch, "wordmark.mjs");
  const bare = { name: "bare", setup(b) { b.onResolve({ filter: /\/dom$/ }, () => ({ path: "dom", namespace: "bare" })); b.onLoad({ filter: /.*/, namespace: "bare" }, () => ({ contents: "export const h = (tag, attrs, ...inside) => ({ tag, attrs, inside: inside.flat(), append(...more) { this.inside.push(...more); } }), svg = h;" })); } };
  await build({ absWorkingDir: print.root, stdin: { contents: `export { wordmark } from "./src/ui/screens/wordmark";`, resolveDir: print.root, loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: file, plugins: [bare], logLevel: "error", nodePaths: [join(REPO, "node_modules")] });
  const { wordmark } = await import(pathToFileURL(file).href), words = [], lamp = {};
  const look = (e) => {
    if (e?.tag === "g") { const [, x, y, scale] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(e.attrs.transform).map(Number); words.push({ d: e.inside[0].attrs.d, x, y, scale }); return; }
    const part = /^w-(glow|flame|core)$/.exec(e?.attrs?.class ?? "")?.[1];
    if (part) lamp[part] = e.attrs; else e?.inside?.forEach?.(look);
  };
  look(wordmark());
  if (words.length !== 2 || !lamp.flame || !lamp.core || !lamp.glow) throw new Error("The title page draws the name in another way now: look at readWordmark in tools/listing/title.mjs");
  return { words, lamp };
}

/** Where everything stands: the middle of the name is 0, the capitals of the first word begin at 0. */
function layOut({ words, lamp }, second) {
  const rows = words.map(({ d, x, y }, i) => {
    const xs = linesOf(d).flat().map((p) => p[0]), left = Math.min(...xs), right = Math.max(...xs), k = i ? second.scale : 1;
    return { d, k, left: ((left - right) / 2) * k, x: (-(left + right) / 2) * k, y: i ? 64 + second.down - 64 * k : 0, wide: (right - left) * k, was: { x, y } };
  });
  // The lamp was drawn for the first word where it stands on the title page.
  return { rows, lamp: { ...lamp, x: rows[0].x - rows[0].was.x, y: rows[0].y - rows[0].was.y }, wide: Math.max(...rows.map((r) => r.wide)) + EDGE, top: 5 - EDGE / 2, high: 64 + second.down + (EDGE / 2) * second.scale + DEEP - 5 + EDGE / 2 };
}
/** Height of the name for a width of 1. */
export const tallOf = (mark, second = SECOND) => { const { wide, high } = layOut(mark, { ...SECOND, ...second }); return high / wide; };

/** The name alone as SVG, `width` pixels wide, the middle of its upper edge at x, y. */
export function drawing(mark, { x, y, width, second }, [w, h]) {
  const { rows, lamp, wide, top } = layOut(mark, { ...SECOND, ...second }), s = width / wide, attrs = (o) => Object.entries(o).filter(([k]) => k !== "class").map(([k, v]) => `${k}="${v}"`).join(" ");
  const cord = (style, down = 0) => rows.map((r) => `<path d="${r.d}" transform="translate(${r.x} ${r.y + down}) scale(${r.k})" style="${style}"/>`).join("");
  const line = (color, thick) => `stroke:${color};stroke-width:${thick}`;
  // A dark strip between the words. Without it one sees a line between two looks run from the one into the other.
  const tie = (color, down = 0) => `<path d="M${rows[1].left} ${78 + SECOND.down * 0.18 + down}H${-rows[1].left - 27}" style="${line(color, 26)}"/>`;
  // Closed letters are filled, so that no speck of the picture is left in the middle of an o.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;inset:0">
<defs><filter id="soft" x="-20%" y="-30%" width="140%" height="170%"><feGaussianBlur stdDeviation="9"/></filter></defs>
<g transform="translate(${x} ${y}) scale(${s}) translate(0 ${-top})">
<g filter="url(#soft)" opacity=".5">${cord(line(PAINT.under, EDGE + 6), DEEP + 5)}</g>
${cord(`${line(PAINT.under, EDGE)};fill:${PAINT.under}`, DEEP)}${tie(PAINT.edge)}${cord(`${line(PAINT.edge, EDGE)};fill:${PAINT.edge}`)}
<g transform="translate(${lamp.x} ${lamp.y})"><circle ${attrs(lamp.glow)} fill="${PAINT.glow}"/></g>
${cord(line(PAINT.shade, CORD), 2.4)}${cord(line(PAINT.cord, CORD))}
<g transform="translate(${lamp.x} ${lamp.y})"><path ${attrs(lamp.flame)} fill="${PAINT.flame}"/><path ${attrs(lamp.core)} fill="${PAINT.core}"/></g>
</g></svg>`;
}

/** Fills what is left open between the letters: every spot from which one cannot walk to the edge of the picture without crossing the edge. */
function whole(name) {
  const { width: w, height: h, channels, pixels } = name, seen = new Uint8Array(w * h), edge = [1, 3, 5].map((i) => parseInt(PAINT.edge.slice(i, i + 2), 16)), open = (i) => !seen[i] && pixels[i * channels + 3] < 250, walk = [];
  const go = (i) => { if (open(i)) { seen[i] = 1; walk.push(i); } };
  for (let x = 0; x < w; x++) { go(x); go((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { go(y * w); go(y * w + w - 1); }
  while (walk.length) { const i = walk.pop(), x = i % w; if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < w * (h - 1)) go(i + w); }
  for (let i = 0; i < w * h; i++) if (open(i)) { const j = i * channels, a = pixels[j + 3] / 255; for (let k = 0; k < 3; k++) pixels[j + k] = Math.round(pixels[j + k] * a + edge[k] * (1 - a)); pixels[j + 3] = 255; }
  return name;
}

/** The name as pixels: { width, height, channels, pixels }, transparent around it. */
export async function paintTitle(browser, mark, place, size) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  try {
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0;background:transparent">${drawing(mark, place, size)}</body>`);
    return whole(decode(await page.screenshot({ omitBackground: true })));
  } finally { await context.close(); }
}

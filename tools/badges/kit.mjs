/**
 * Drawing helpers for the badge family. Everything returns SVG text in a 512 x 512 space, y down.
 * The colors are the badges' own, so this tool runs without a build: warm light, dark violet, and the materials of the game in clear steps.
 */
export const INK = "#1a1328";
export const C = {
  stone: ["#2b3038", "#4a515c", "#737c87", "#a0a9b2", "#d3d9de"],
  iron: ["#4b535e", "#8791a0", "#bcc5cf", "#e6ebf0", "#ffffff"],
  gem: ["#0f5a68", "#1f98a5", "#4ccfd2", "#9cf0e8", "#e9fffb"],
  shale: ["#28313d", "#45525f", "#6a7a85", "#9aa8ab", "#cdd6d3"],
  verdel: ["#0d3a33", "#1a6a55", "#3aa37d", "#93dfb4", "#d3f5dd"],
  sky: ["#33506f", "#5f88b0", "#a0c6de", "#ebf7fb", "#ffffff"],
  gold: ["#7a5320", "#b5842f", "#e3b855", "#fbe6a4", "#fffbe2"],
  brass: ["#5d4319", "#94702e", "#c79a4b", "#f0d38f", "#fff0c4"],
  bronze: ["#2f2620", "#54443a", "#84705a", "#b8a27e", "#d9c79a"],
  coral: ["#8c332e", "#c6503f", "#e87a5c", "#f7b394", "#fbe3c4"],
  peacock: ["#0c3a40", "#14595d", "#2a7f7d", "#76b7ab", "#c6e6da"],
  cream: ["#b9a98a", "#d9caa8", "#efe3c6", "#fcf5e2", "#ffffff"],
  loam: ["#33221a", "#553a2a", "#7a573d", "#a07a58", "#c9a983"],
  moss: ["#1c4a26", "#2f7536", "#4f9f45", "#86cb63", "#c9eaa0"],
  rust: ["#6f2f2b", "#a64d3b", "#d17553", "#efa982", "#fbd9b8"],
  clay: ["#7c4a34", "#ab6d48", "#d39663", "#f0c594", "#fde4c2"],
  paper: ["#c8492c", "#ee7f3f", "#fbb768", "#ffe7b8", "#fff8e2"],
  resin: ["#8a4a1a", "#c67a28", "#efad4c", "#fde2a0", "#fff6d8"],
  reed: ["#6a7d3a", "#8a9b4c", "#a9b566", "#dfe0a0", "#f3f2c8"],
  haft: ["#5a3a1e", "#85592f", "#ab7b45", "#d3a868", "#f0d3a0"],
  glow: ["#e8903c", "#ffb95a", "#ffdc90", "#fff6d8", "#ffffff"],
  violet: ["#241636", "#38234f", "#54386e", "#7a5a9a", "#b9a3d6"],
  navy: ["#0f1a33", "#1b2c55", "#2b467c", "#5577ab", "#a9c4e4"],
  day: ["#2c7f92", "#57a9b5", "#8fd0cf", "#c9ece0", "#f4fbee"],
  dawn: ["#9c3f45", "#d8654d", "#f39a63", "#fcc98c", "#fff0c8"],
  berry: ["#1c2a72", "#2f4fb0", "#6286d8", "#c3d6f7", "#f6fbff"],
};

const n = (v) => Math.round(v * 100) / 100;
export const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${v}"`).join("");

/** Straight-edged outline. */
export const poly = (points, close = true) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}${close ? "Z" : ""}`;
/** Smooth line through the points (Catmull-Rom as cubic curves). */
export function curve(points, close = false) {
  const p = points, m = p.length, at = (i) => (close ? p[(i + m) % m] : p[Math.max(0, Math.min(m - 1, i))]);
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < (close ? m : m - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2);
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return d + (close ? "Z" : "");
}
export const oval = (cx, cy, rx, ry = rx) => `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(rx * 2)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-rx * 2)} 0Z`;
export const box = (x, y, w, h, r = 0) => (r ? `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n(-(w - 2 * r))}a${r} ${r} 0 0 1 ${-r} ${-r}v${n(-(h - 2 * r))}a${r} ${r} 0 0 1 ${r} ${-r}Z` : `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`);

/** A flat pool of color. */
export const fill = (d, color, more = {}) => `<path${attrs({ d, fill: color, ...more })}/>`;
/** A line with round ends. `w` is also handed to the outline pass, so that outlines keep one width. */
export const line = (d, color, w, more = {}) => `<path class="s"${attrs({ d, fill: "none", stroke: color, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round", style: `--w:${w}`, ...more })}/>`;
/** Light that has no outline of its own. */
export const light = (body) => `<g class="n">${body}</g>`;

let ids = 0;
/** Keeps `body` inside the outline `d`: used for facets, bands and shade on one shape. */
export function inside(d, body) { const id = `c${ids++}`; return `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${body}</g>`; }
/** One object: its dark contour first, then the object itself. */
export const object = (body, w = 13) => `<g class="ol" style="--o:${w * 2}">${body.replace(/ id="c(\d+)"/g, ' id="o$1"').replace(/url\(#c(\d+)\)/g, "url(#o$1)")}</g>${body}`;
export const group = (transform, body) => `<g transform="${transform}">${body}</g>`;

/** Turns drawing units of src/art/icons/tools.ts (y up, along the haft) into badge space. */
export function turned(angle, scale, ox, oy) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const at = ([x, y]) => [ox + (x * c - y * s) * scale, oy - (x * s + y * c) * scale];
  return { at, all: (p) => p.map(at), k: scale };
}
export const CSS = `
  svg{display:block} .ol *{fill:${INK}!important;stroke:${INK}!important;stroke-linejoin:round;stroke-linecap:round;stroke-width:calc((var(--w,0) + var(--o))*1px)!important;opacity:1!important}
  .ol .s{fill:none!important} .ol .n,.ol .n *{display:none}`;
/** Same drawing, same ids: called before every picture. */
export const restart = () => { ids = 0; };

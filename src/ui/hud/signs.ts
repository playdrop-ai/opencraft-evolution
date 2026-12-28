/**
 * The small signs over the bar: a heart, a loaf, a shield and a bubble. Drawn here, twice each: on a grid of nine for the
 * Pixel look, and with round lines for the three others. They become pictures in CSS variables, so a sign on the screen is
 * one empty element whose number changes.
 */
export const SIGNS = ["heart", "food", "armor", "air"] as const;
export type Sign = (typeof SIGNS)[number];
/** 2 is a whole one, 1 a half, 0 an empty place. */
export type Fill = 0 | 1 | 2;

/** k line, a dark, b body, c light, w shine. */
const PIXEL: Record<Sign, string> = {
  heart: ".kk...kk.|kcbk.kbbk|kwbbkbbbk|kcbbbbbak|kbbbbbbak|.kbbbbak.|..kbbak..|...kak...|....k....",
  food: ".....kkk.|...kkcbbk|..kccwbbk|.kcwbcbak|kcbbwbak.|kbcbbak..|kbbaak...|.kkkk....|.........",
  armor: "kkkkkkkkk|kcccbbbak|kcbbabbak|kcbbabbak|kbaaaaaak|kcbbabbak|.kbbabak.|..kbaak..|...kkk...",
  air: "..kkkkk..|.kb...ak.|kb.ww..ak|k.ww....k|k.w.....k|k.......k|ka.....ak|.ka...ak.|..kkkkk..",
};
const INK: Record<Sign, Record<string, string>> = {
  heart: { k: "#23080c", a: "#a3161f", b: "#e2323a", c: "#f8666a", w: "#ffd9d6" },
  food: { k: "#2a1506", a: "#8c5320", b: "#cf8f42", c: "#f0c074", w: "#fff0cf" },
  armor: { k: "#15181d", a: "#7f8893", b: "#c0c8d0", c: "#eef2f5", w: "#ffffff" },
  air: { k: "#0e3350", a: "#5fb0e6", b: "#bfe4fb", c: "#ffffff", w: "#ffffff" },
};
const url = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

function pixel(sign: Sign, fill: Fill): string {
  const rows = PIXEL[sign].split("|"), ink = INK[sign];
  let out = "";
  rows.forEach((row, y) => [...row].forEach((p, x) => {
    if (p === ".") { if (sign === "air" && fill && inside(rows, x, y)) out += `<path fill="#7cc4f2" fill-opacity=".45" d="M${x} ${y}h1v1h-1z"/>`; return; }
    // A half one ends behind the middle, and what is empty keeps its place as a dark hollow.
    const on = p === "k" || fill === 2 || (fill === 1 && x < 5);
    out += `<path fill="${on ? ink[p] : "#1b1d22"}"${on ? (p === "k" ? ' fill-opacity=".92"' : "") : ' fill-opacity=".62"'} d="M${x} ${y}h1v1h-1z"/>`;
  }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" shape-rendering="crispEdges">${out}</svg>`;
}
const inside = (rows: string[], x: number, y: number) => rows[y].slice(0, x).includes("k") && rows[y].slice(x + 1).includes("k") && y > 0 && y < 8;

/** On a field of 36: the outline, and what lies on it. */
const ROUND: Record<Sign, { body: string; more: (c: Record<string, string>) => string }> = {
  heart: { body: "M18 32C9 25 3 19.500 3 12.500 3 4.500 13.500 1.500 18 9 22.500 1.500 33 4.500 33 12.500 33 19.500 27 25 18 32Z", more: (c) => `<path d="M8 13c0-3 2-5 4.500-5" fill="none" stroke="${c.w}" stroke-width="2.600" stroke-linecap="round" stroke-opacity=".85"/><path d="M29 12.500C29 18 24 23 18 27.500" fill="none" stroke="${c.a}" stroke-width="2.400" stroke-linecap="round"/>` },
  food: { body: "M3 21C3 11 10 6 18 6s15 5 15 15c0 6-3 8-7 8H10c-4 0-7-2-7-8Z", more: (c) => `<path d="M7 25.500c6 1.500 16 1.500 22 0" fill="none" stroke="${c.a}" stroke-width="2.400" stroke-linecap="round"/><path d="M12.500 10.500c-1.500 2-2 5-2 8M19.500 9.500c-1.500 2-2 5.500-2 9M26 11.500c-1.200 2-1.500 4.500-1.500 7.500" fill="none" stroke="${c.w}" stroke-width="2.400" stroke-linecap="round"/>` },
  armor: { body: "M18 3c5 2.500 9 3.500 13.500 3.500C32 19 28 28 18 33 8 28 4 19 4.500 6.500 9 6.500 13 5.500 18 3Z", more: (c) => `<path d="M18 7v22" stroke="${c.a}" stroke-width="2.600" stroke-linecap="round"/><path d="M9 11c2.500 0 4-.4 5.500-1" fill="none" stroke="${c.w}" stroke-width="2.600" stroke-linecap="round"/>` },
  air: { body: "M18 4.500a13.500 13.500 0 1 0 .1 0Z", more: (c) => `<path d="M10.500 16c.5-3.500 2.500-5.500 5.500-6.500" fill="none" stroke="${c.w}" stroke-width="3" stroke-linecap="round"/>` },
};
function round(sign: Sign, fill: Fill): string {
  const { body, more } = ROUND[sign], c = INK[sign], line = `stroke="${c.k}" stroke-width="2.600" stroke-linejoin="round"`, soft = sign === "air" ? ' fill-opacity=".72"' : "";
  const back = sign === "air" ? "" : `<path d="${body}" fill="#1b1d22" fill-opacity=".58" ${line} stroke-opacity=".8"/>`;
  if (!fill) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">${back}</svg>`;
  const front = `<path d="${body}" fill="${c.b}"${soft} ${line}/>${more(c)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">${back}${fill === 2 ? front : `<clipPath id="h"><path d="M0 0h18v36H0Z"/></clipPath><g clip-path="url(#h)">${front}</g>`}</svg>`;
}

/** The variables a look needs: `--s-heart-2` and so on. */
export function signVars(inPixels: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const sign of SIGNS) for (const fill of [0, 1, 2] as const) out[`--s-${sign}-${fill}`] = url((inPixels ? pixel : round)(sign, fill));
  return out;
}
/** How ten signs show a number of points: two to each, and never an empty row while something is left. */
export function fills(points: number): Fill[] {
  const p = points > 0 ? Math.max(1, Math.ceil(points - 0.001)) : 0;
  return Array.from({ length: 10 }, (_, i) => Math.max(0, Math.min(2, p - i * 2)) as Fill);
}
/** Ten bubbles, of which the last bursts just before the air is gone. */
export const bubbles = (air: number): number => Math.max(0, Math.min(10, Math.ceil(air * 10 - 0.001)));

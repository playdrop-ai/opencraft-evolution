import { h, svg } from "../dom";

/**
 * The title. Every letter is our own centerline, so no font is needed. Units: baseline 64, x-height 26.
 * The Pixel look has letters of its own, set from dots; the style sheet shows one of the two.
 */
const GLYPH: Record<string, [width: number, path: string]> = {
  O: [56, "M28 5C11 5 1 17 1 35s10 30 27 30 27-12 27-30S45 5 28 5Z"], C: [47, "M47 15C31-3 1 5 1 35s30 38 46 20"], E: [38, "M37 7H1V64H38M1 35H31"],
  p: [40, "M1 26V87M1 45a19.500 19.500 0 1 1 0 .1"], e: [39, "M1.500 45H39A19 19 0 1 0 33 59"], n: [36, "M1 26V64M1 44C1 20 35 20 35 44V64"],
  r: [23, "M1 26V64M1 46C2 30 11 24 23 27"], a: [40, "M39 26V64M39 45a19 19 0 1 0 0 .1"], f: [27, "M27 6C14 1 9 9 9 20V64M0 28H23"], t: [26, "M9 10V50c0 13 8 17 17 12M0 28H25"],
  v: [38, "M1 26 19 64 37 26"], o: [40, "M20 26a19 19 0 1 0 .1 0Z"], l: [2, "M1 3V64"], u: [36, "M1 26V46c0 24 34 24 34 0M35 26V64"], i: [2, "M1 28V64M1 9v.2"],
};
function word(text: string, x: number, gap: number): { d: string; width: number } {
  let d = "", at = x;
  for (const c of text) {
    const [w, path] = GLYPH[c];
    d += shift(path, at); at += w + gap;
  }
  return { d, width: at - gap - x };
}
/** Moves a path right by editing its absolute x values; relative commands stay as they are. */
function shift(path: string, dx: number): string {
  return path.replace(/([MLHCSAVZmlhcsavz])([^MLHCSAVZmlhcsavz]*)/g, (_, cmd: string, args: string) => {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (cmd === "V" || cmd !== cmd.toUpperCase() || cmd === "Z") return cmd + n.join(" ");
    if (cmd === "H") return cmd + n.map((v) => v + dx).join(" ");
    if (cmd === "A") return cmd + n.map((v, i) => (i % 7 === 5 ? v + dx : v)).join(" ");
    return cmd + n.map((v, i) => (i % 2 === 0 ? v + dx : v)).join(" ");
  });
}

export function wordmark(): HTMLElement {
  const big = word("OpenCraft", 12, 19), small = word("Evolution", 0, 19), s = 0.56;
  const layer = (cls: string, d: string, extra = {}) => svg("path", { d, class: cls, ...extra });
  const set = (d: string, scale: number, x: number, y: number) => svg("g", { transform: `translate(${x} ${y}) scale(${scale})` }, layer("w-edge", d), layer("w-cord", d));
  const W = Math.round(big.width + 24);
  const art = svg("svg", { class: "cord", viewBox: `-2 -8 ${W + 4} 158`, "aria-hidden": "true" },
    set(big.d, 1, 0, 4), set(small.d, s, W - small.width * s - 14, 96),
    // A lit lamp inside the first O.
    svg("circle", { cx: 40, cy: 39, r: 30, class: "w-glow" }), svg("path", { d: "M40 22c9 10 12 15 12 21a12 12 0 0 1-24 0c0-6 3-11 12-21Z", class: "w-flame" }), svg("path", { d: "M40 35c4 5 5 7 5 10a5 5 0 0 1-10 0c0-3 1-5 5-10Z", class: "w-core" }));
  return h("h1", { class: "oc-wordmark" }, h("span", { class: "oc-sr" }, "OpenCraft Evolution"), art as unknown as Node, dotted() as unknown as Node);
}

/** Capitals of 5 by 7 dots, a row to a number, the leftmost dot in the highest of five bits. */
const DOTS: Record<string, readonly number[]> = {
  O: [14, 27, 17, 17, 17, 27, 14], P: [30, 19, 17, 19, 30, 16, 16], E: [31, 16, 16, 30, 16, 16, 31], N: [17, 25, 29, 23, 19, 17, 17], C: [15, 24, 16, 16, 16, 24, 15],
  R: [30, 19, 17, 30, 20, 18, 17], A: [14, 27, 17, 31, 17, 17, 17], F: [31, 16, 16, 30, 16, 16, 16], T: [31, 4, 4, 4, 4, 4, 4], V: [17, 17, 17, 27, 10, 14, 4], L: [16, 16, 16, 16, 16, 16, 31], U: [17, 17, 17, 17, 17, 27, 14], I: [14, 4, 4, 4, 4, 4, 14],
};
/** The name in dots, each letter a slab with a lit top and a dark foot. */
function dotted(): SVGElement {
  const art = svg("svg", { class: "px", viewBox: "-1 -1 109 30", "aria-hidden": "true", "shape-rendering": "crispEdges" });
  const row = (text: string, s: number, x0: number, y0: number, face: string, lit: string, foot: string, deep: number) => {
    const cells = [...text].flatMap((c, i) => DOTS[c].flatMap((bits, y) => [0, 1, 2, 3, 4].filter((x) => bits & (16 >> x)).map((x) => [x0 + (i * 6 + x) * s, y0 + y * s] as const)));
    const draw = (fill: string, dx: number, dy: number, w: number, d: number) => svg("path", { fill, d: cells.map(([x, y]) => `M${x + dx} ${y + dy}h${w}v${d}h${-w}Z`).join("") });
    const top = new Set(cells.map(([x, y]) => `${x},${y + s}`));
    art.append(draw("#17151b", -0.7, -0.7, s + 1.4, s + 1.4 + deep), draw(foot, 0, 0, s, s + deep), draw(face, 0, 0, s, s),
      svg("path", { fill: lit, d: cells.filter(([x, y]) => !top.has(`${x},${y}`)).map(([x, y]) => `M${x} ${y}h${s}v${s * 0.4}h${-s}Z`).join("") }));
  };
  row("OPENCRAFT", 2, 0, 0, "#f0d9a4", "#fff2cc", "#a0753f", 2); row("EVOLUTION", 1, 27, 19.500, "#8fd06c", "#c6f0a4", "#3f7a35", 1);
  return art;
}

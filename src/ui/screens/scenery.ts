/** The opening valley, painted once in two framings while the player's own world streams in. */
import { h } from "../dom";

export function scenery(): HTMLDivElement {
  return h("div", { class: "oc-scenery", "aria-hidden": "true" }, valley(false), valley(true));
}

function valley(tall: boolean): HTMLCanvasElement {
  const width = tall ? 158 : 432, height = 256;
  const canvas = h("canvas", { width, height });
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return canvas;
  // One pixel grid, including the light on water. No texture downloads or work on later frames.
  let seed = 142;
  const roll = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * n / 4294967296);
  };
  const box = (x: number, y: number, w: number, d: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(Math.floor(x), Math.floor(y), w, d);
  };
  const sky = ctx.createLinearGradient(0, 0, 0, 150);
  sky.addColorStop(0, "#244888"); sky.addColorStop(.38, "#5284c3"); sky.addColorStop(.64, "#e99a90");
  sky.addColorStop(.8, "#ffc481"); sky.addColorStop(1, "#fddec1");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
  const sun = Math.round(width * (tall ? .72 : .78)), light = tall ? 72 : 100, horizon = 158;
  for (let i = 0; i < 65; i++) box(roll(width), roll(55), 1, 1, "#ffffff66");
  for (let s = 54; s >= 10; s -= 2) box(sun - s, light - s, 2 * s, 2 * s, s > 32 ? "#ffc97308" : "#ffd98418");
  box(sun - 10, light - 10, 20, 20, "#fff8c9");
  const cloud = (x: number, y: number, n: number) => {
    const shade = y < 60 ? "#b5b5dc" : "#faac94";
    for (let j = 0; j < n; j++) {
      const d = 2 + roll(4) + Math.min(j, n - j) * 2;
      box(x + 6 * j, y - d, 8, d, shade);
      box(x + 6 * j, y - d, 7, 1 + roll(3), "#ffe1b6");
      if (j > n / 2) box(x + 6 * j, y - d + 2, 8, d - 2, "#ffe6c052");
    }
    box(x - 5, y, n * 6 + 16, 2, "#ffd4ac");
    box(x + 10, y + 5, n * 3, 1, "#ffe1ae");
  };
  cloud(-12, 48, 9); cloud(width - 56, 38, 10);
  cloud(tall ? -34 : sun - 55, light - 20, 7); cloud(sun + 5, light + 3, 8); cloud(width * .24, 94, 8);
  for (let i = 0; i < 9; i++) box(roll(width), 102 + roll(20), 9 + roll(33), 1 + roll(2), "#fff0b494");

  // Snow shelves, then firs on the far bank.
  for (let x = 0; x < width; x += 3) {
    const peak = Math.min(Math.abs(x - width * .074), Math.abs(x - width * .63) + 12, Math.abs(x - width * .92) + 4);
    const y = 77 + Math.min(53, Math.round(peak * (tall ? 1.7 : .95))) + roll(5) - Math.round(5 * Math.sin(x * .18));
    const snow = Math.max(0, Math.floor((119 - y) * .4) - roll(5));
    box(x, y, 3, horizon - y, "#897fa4");
    if (snow) box(x, y, 3, snow, "#ffe2ca");
    if (roll(3)) box(x, y + snow, 3, 3 + roll(20), "#b192af");
    const low = Math.round(135 + 6 * Math.sin(x * .059) + Math.sin(x * .27) * 2);
    box(x, low, 3, horizon - low, "#666a92");
    box(x, low, 3, 2, "#c79499");
    const bank = Math.round(149 - 4 * Math.sin(x * .08));
    box(x, bank - roll(6), 3, 16, "#435880");
    box(x, bank + 1, 3, 11, "#435777");
  }

  const water = ctx.createLinearGradient(0, horizon, 0, height);
  water.addColorStop(0, "#ed9e8b"); water.addColorStop(.27, "#777ca6"); water.addColorStop(.8, "#305888");
  ctx.fillStyle = water; ctx.fillRect(0, horizon, width, height - horizon);
  for (let n = 0; n < width * 2; n++) {
    const x = roll(width), d = roll(90);
    box(x, horizon + d, 2 + roll(10), 1, Math.abs(x - sun) < 8 + d * .32 ? "#ffdc91" : roll(2) ? "#c6d6ff5e" : "#464b844d");
  }

  const fir = (x: number, y: number, h: number, close = false) => {
    const green = close ? "#123e49" : "#294f63", trim = close ? "#367446" : "#42706a";
    box(x - 1, y - h, 2, h, "#3f3444");
    for (let j = 0; j < 4; j++) {
      const w = Math.ceil(h * (.045 + .058 * j)), d = Math.ceil(h * .21), a = y - h + (d - 1) * j;
      box(x - w, a, w * 2, d, green);
      box(x - w, a, w * 2, 1, trim);
      box(x + (x < sun ? 0 : -w), a, w, d - 2, trim);
      if (close) {
        for (let k = -w; k < w; k += 2) {
          box(x + k, a + 1, 2, roll(4), "#709540");
          box(x + k, a + d - 3, 2, 2 + roll(4), "#113442");
          if (roll(2)) box(x + k, a + roll(d), 1, 2, "#548136");
        }
      }
      box(x < sun ? x + w - 2 : x - w, a, 2, d - 3, "#899646");
    }
  };

  const shore = (right: boolean) => {
    const span = Math.round(width * (right ? .29 : .45));
    for (let i = 0; i < span; i += 4) {
      const x = right ? width - i - 4 : i, p = i / span, end = Math.round(173 - p * 12);
      const y = (right ? 109 : 122) + Math.floor(Math.max(0, p - .51) * (right ? 26 : 18)) * 4;
      box(x, y, 4, end - y, ["#424266", "#504564", "#67506a"][roll(3)]);
      box(x, y, 4, 3, "#759454"); box(x, y, 4, 1, "#cfbb65");
      for (let j = y + 3; j < end - 4; j += 5) {
        if (!roll(3)) box(x, j, 4, 5, "#9e677c6c");
        if (!roll(4)) box(x + 1, j, 3, 1, "#e5967968");
        if (!roll(5)) box(x, j + 3, 3, 2, "#392f594a");
      }
      if (end > y + 12 && roll(3)) {
        const drop = roll(12);
        box(x, y + 2, 3, drop, "#405254"); box(x, y + 2, 1, drop + 2, "#66714b");
      }
      if (roll(2)) box(x, end, 4, 1, "#ffd4a8");
      if (i % 8 === 0 && p < .87) fir(x + 2, y, 10 + roll(17));
    }
  };
  shore(false); shore(true);
  const fall = Math.floor(width * .91);
  box(fall, 108, 8, 61, "#7ac3cf"); box(fall - 4, 168, 16, 2, "#bde3de");
  for (let i = 0; i < 25; i++) box(fall + roll(8), 109 + roll(52), 1, roll(9), "#e7ecca");
  for (let i = 0; i < 13; i++) box(fall - 7 + roll(21), 164 + roll(8), 3, 1, "#fff5cd");

  // The watch house faces the last light. Leave the centre clear for the title and the actions.
  const tower = Math.round(width * (tall ? .25 : .205)), base = tall ? 111 : 122;
  const house = (x: number, y: number, high: boolean) => {
    const half = high ? 8 : 6, eave = y - (high ? 30 : 12);
    box(x - half, eave, 2 * half, y - eave, "#75566a");
    box(x - 1, eave, half + 1, y - eave, "#efa878");
    for (let j = eave; j + 7 < y; j += 10) {
      box(x - half - 1, j, half * 2 + 2, 2, "#503451");
      box(x - half + 2, j + 3, 3, 4, "#ffb84a"); box(x - half + 2, j + 3, 2, 3, "#fff097");
      box(x + 2, j + 3, 2, 4, "#754058");
    }
    box(x - 1, y - 6, 3, 6, "#58354b");
    for (let i = 0; i <= half; i += 2) {
      box(x - i - 2, eave - half + i - 2, i * 2 + 4, 2, "#933e4f");
      box(x, eave - half + i - 2, i + 2, 2, "#f37543");
      box(x + i, eave - half + i - 2, 2, 1, "#ffcb74");
    }
    if (high) {
      box(x - 1, eave - 21, 1, 12, "#4a3e62"); box(x, eave - 21, 10, 4, "#e54b38");
      box(x + 7, eave - 20, 6, 4, "#bf3940"); box(x, eave - 21, 8, 1, "#ffb63c");
    }
  };
  if (tall) box(tower - 20, base, 30, 16, "#4a4664");
  house(tower, base, true); house(tower - 11, base, false);
  if (!tall) house(tower + 12, base, false);
  for (let i = 0; i < 4; i++) {
    const x = sun - 34 + i * 6, y = light - 9 + Math.abs(2 - i) * 3;
    box(x, y, 4, 1, "#5b4a6c"); box(x - 1, y - 1, 2, 1, "#5b4a6c"); box(x + 3, y - 1, 2, 1, "#5b4a6c");
  }

  // Terraces, wildflowers and two dark trees give the near bank a silhouette.
  const ground = (at: number) => {
    const x = (at - at % 8) / width;
    return 192 + Math.floor(Math.sin(Math.PI * x) * 7 + 1.8 * Math.sin(x * 20)) * 6;
  };
  for (let i = 0; i < width; i += 8) {
    const y = ground(i);
    box(i, y, 8, height - y, "#203845"); box(i, y, 8, 8, "#316040");
    box(i, y, 8, 2, "#91ab47"); box(i, y + 6 + roll(3), 4, 7, "#294838");
    for (let j = 0; j < 3; j++) {
      const a = i + roll(8), b = y - roll(5);
      box(a, b, 1, y - b + 3, "#70963c");
      if (!roll(4)) box(a - 1, b - 1, 3, 2, ["#ffbb40", "#ff7b62", "#f0d990"][roll(3)]);
    }
  }
  for (const [x, h] of [[10, 84], [24, 38], [width - 8, 61]]) fir(x, ground(x) + 2, h, true);
  const shade = ctx.createLinearGradient(0, 188, 0, height);
  shade.addColorStop(0, "#10193700"); shade.addColorStop(1, "#10193785");
  ctx.fillStyle = shade; ctx.fillRect(0, 188, width, height - 188);
  return canvas;
}

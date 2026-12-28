/**
 * WHEREVER YOU ARE: a phone, a television and a computer, drawn as three simple things on a table. The
 * pictures on their glass are takes of the game with the interface of that device; thumbs, controller and keys move with the
 * hands of the same takes (`presses`), so nothing is pressed that was not pressed.
 *
 * A film exports `desk: { at, frames, takes: { phone, tv, laptop }, presses: { phone, tv, laptop } }`. `takes` are `[shot, style]`, `presses`
 * frames of them. All three stand in the picture from the first frame on, under room for a line of words. From `leave` on the view flies into the television, so that the
 * next shot can take over from its picture. The picture of the cut lies behind it, dark and out of focus. lib/cut.mjs lays it over the cut.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openBrowser } from "./browser.mjs";
import { readPng, writePng } from "./screen.mjs";

const NAVY = "#14243c", CREAM = "#f4e6c6", RED = "#d9603f", MITT = "#e0913f";
/** The table in units of a 960x540 picture. Screens are 16 to 9. */
const PHONE = { x: 26, y: 300, w: 332 }, TV = { x: 294, y: 104, w: 372 }, LAPTOP = { x: 612, y: 254, w: 322 };
const high = (d) => (d.w * 9) / 16;
const box = (d, round, id) => `<foreignObject x="${d.x}" y="${d.y}" width="${d.w}" height="${high(d)}"><img xmlns="http://www.w3.org/1999/xhtml" id="${id}" style="display:block;width:${d.w}px;height:${high(d)}px;border-radius:${round}px"/></foreignObject>`;
const body = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${NAVY}" stroke="${CREAM}" stroke-width="3"/>`;
const stitch = (d) => `<path d="${d}" fill="none" stroke="${RED}" stroke-width="1.4" stroke-dasharray="5 4" stroke-linecap="round"/>`;

function phone() {
  const { x, y, w } = PHONE, h = high(PHONE);
  const thumb = (id, cx, cy, turn) => `<g id="${id}" transform-origin="${cx} ${cy}"><g opacity=".62" transform="translate(${cx} ${cy}) rotate(${turn}) scale(.72)"><rect x="-19" y="-21" width="38" height="92" rx="19" fill="${MITT}" stroke="${NAVY}" stroke-width="3"/><path d="M-9 -7a10 10 0 0 1 18 0" fill="none" stroke="${CREAM}" stroke-width="2.4" stroke-linecap="round"/></g></g>`;
  const palm = (cx, turn) => `<rect x="-38" y="-34" width="76" height="92" rx="34" transform="translate(${cx} ${y + h + 14}) rotate(${turn})" fill="${MITT}" stroke="${NAVY}" stroke-width="3"/>`;
  return `${palm(x + 2, 24)}${palm(x + w + 12, -24)}${body(x - 12, y - 9, w + 24, h + 18, 20)}${box(PHONE, 10, "phone")}
    <g id="well"><circle cx="${x + 44}" cy="${y + h - 42}" r="25" fill="rgba(20,36,60,.35)" stroke="${CREAM}" stroke-width="2" stroke-dasharray="5 4"/></g>
    ${thumb("left", x + 44, y + h - 40, 32)}${thumb("right", x + w - 26, y + h - 14, -38)}`;
}
function tv() {
  const { x, y, w } = TV, h = high(TV), cx = x + w / 2, py = y + h + 74;
  return `<path d="M${cx - 34} ${y + h + 18}h68l8 14h-84z" fill="${NAVY}" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/>${body(x - 9, y - 9, w + 18, h + 18, 9)}${box(TV, 3, "tv")}
    <path d="M${cx - 58} ${py - 34}h116c30 0 42 34 46 68c3 26-24 32-36 12l-13-20h-110l-13 20c-12 20-39 14-36-12c4-34 16-68 46-68z" fill="${NAVY}" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/>
    ${stitch(`M${cx - 54} ${py - 27}h108`)}
    <circle cx="${cx - 52}" cy="${py}" r="17" fill="#22385a" stroke="${CREAM}" stroke-width="2"/><circle id="stick" cx="${cx - 52}" cy="${py}" r="11.5" fill="${MITT}" stroke="${CREAM}" stroke-width="2"/>
    ${[[0, 14, "a"], [14, 0], [-14, 0], [0, -14]].map(([dx, dy, id]) => `<circle ${id ? `id="a"` : ""} cx="${cx + 52 + dx}" cy="${py + dy}" r="7" fill="#22385a" stroke="${CREAM}" stroke-width="2"/>`).join("")}`;
}
function laptop() {
  const { x, y, w } = LAPTOP, h = high(LAPTOP), top = y + h + 12, rows = [], STEP = (w - 6) / 12;
  const key = (kx, ky, kw, id) => `<rect ${id ? `id="${id}"` : ""} x="${kx}" y="${ky}" width="${kw}" height="12.5" rx="3" fill="#22385a" stroke="${CREAM}" stroke-width="1.2"/>`;
  for (let r = 0; r < 3; r++) for (let i = 0; i < 12; i++) rows.push(key(x + 4 + i * STEP + r * 0, top + 8 + r * 16.5, 18, r === 0 && i === 2 ? "w" : r === 2 && i === 0 ? "shift" : null));
  rows.push(key(x + 4 + STEP * 3, top + 8 + 49.5, 18 + STEP * 5, "space"));
  return `${body(x - 9, y - 9, w + 18, h + 18, 9)}${box(LAPTOP, 3, "laptop")}<path d="M${x - 10} ${top}h${w + 20}l12 78h-${w + 44}z" fill="${NAVY}" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/>${rows.join("")}`;
}
/** [middle x, middle y, scale] of the view: a little too near, all three, inside the television. */
const NEAR = [480, 290, 1.1], ALL = [480, 270, 1], INSIDE = [TV.x + TV.w / 2, TV.y + high(TV) / 2, 960 / TV.w];
const PRESS = 11, ARRIVE = 18;

export class Devices {
  constructor(desk, size, folderOf) { Object.assign(this, desk); this.size = size; this.folderOf = folderOf; }
  async open() {
    const [w, h] = this.size;
    this.temp = await mkdtemp(join(tmpdir(), "film-desk-"));
    for (const [name, [shot, style]] of Object.entries(this.takes)) {
      const done = spawnSync("nice", ["-n", "10", "ffmpeg", "-v", "error", "-i", join(this.folderOf(shot), `${style}.mov`), "-frames:v", String(this.frames), "-q:v", "2", join(this.temp, `${name}-%04d.jpg`)]);
      if (done.status !== 0) throw new Error(`The take ${shot}/${style} is not there: ${done.stderr}`);
    }
    const file = join(this.temp, "desk.html");
    await writeFile(file, `<body style="margin:0;background:${NAVY};overflow:hidden"><img id="back" style="position:absolute;left:-5%;top:-5%;width:110%;height:110%;filter:blur(${h * 0.02}px) brightness(.5) saturate(1.1)"/><svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;inset:0;filter:drop-shadow(0 ${h * 0.012}px ${h * 0.02}px rgba(6,10,20,.6))" width="${w}" height="${h}" viewBox="0 0 960 540"><g id="table">${tv()}${phone()}${laptop()}</g></svg></body>`);
    this.browser = await openBrowser();
    this.page = await (await this.browser.newContext({ viewport: { width: w, height: h } })).newPage();
    await this.page.goto(pathToFileURL(file).href);
    return this;
  }
  view(step) {
    const between = (a, b, k) => a.map((v, j) => (j === 2 ? v * (b[2] / v) ** k : v + (b[j] - v) * k)), leave = this.leave ?? this.frames;
    const [x, y, scale] = between(between(NEAR, ALL, 1 - (1 - Math.min(1, step / ARRIVE)) ** 3), INSIDE, Math.max(0, (step + 1 - leave) / (this.frames - leave || 1)) ** 3);
    // It never quite stands still.
    return [x, y, scale * (1 + 0.02 * Math.min(1, step / this.frames))];
  }
  async over(frame, picture) {
    const step = frame - this.at;
    if (step < 0 || step >= this.frames) return picture;
    await writeFile(join(this.temp, "back.png"), writePng(picture, this.size));
    const press = ["phone", "tv", "laptop"].map((name) => Math.max(0, ...(this.presses?.[name] ?? []).map((f) => { const d = step - f; return d < -3 || d > PRESS ? 0 : d < 0 ? 1 + d / 3 : 1 - Math.max(0, d - 7) / (PRESS - 7); })));
    await this.page.evaluate(async ({ n, step, press: [thumb, button, bar], view: [cx, cy, scale], colors: [mitt, dark, red] }) => {
      const $ = (id) => document.getElementById(id), set = (id, src) => { const i = $(id); i.src = src; return i.decode(); };
      await Promise.all([set("back", `back.png?${step}`), ...["phone", "tv", "laptop"].map((d) => set(d, `${d}-${n}.jpg`))]);
      $("table").setAttribute("transform", `translate(480 270) scale(${scale}) translate(${-cx} ${-cy})`);
      const sway = Math.sin(step / 9) * 1.6;
      $("left").setAttribute("transform", `translate(${sway} ${-11 + sway / 2})`); $("right").setAttribute("transform", `translate(${(1 - thumb) * 5} ${(1 - thumb) * 13})`);
      $("stick").setAttribute("transform", `translate(${sway * 0.8} -6)`);
      $("a").setAttribute("fill", button > 0.2 ? red : dark); $("a").setAttribute("stroke-width", 2 + button * 2);
      $("w").setAttribute("fill", mitt); $("shift").setAttribute("fill", mitt); $("space").setAttribute("fill", bar > 0.2 ? red : dark);
    }, { n: String(step + 1).padStart(4, "0"), step, press, view: this.view(step), colors: [MITT, "#22385a", RED] });
    readPng(await this.page.screenshot({ type: "png" })).data.copy(picture);
    return picture;
  }
  async close() { await this.browser?.close(); if (this.temp) await rm(this.temp, { recursive: true, force: true }); }
}

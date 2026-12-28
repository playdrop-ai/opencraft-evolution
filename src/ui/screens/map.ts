import { h } from "../dom";
import { icon } from "../icons";
import type { MapMark } from "../model";
import { regionKey, regionName, t, type TextKey } from "../text";
import type { Page, UiContext } from "./screen";
import type { Nav } from "../../input/actions";

/** Each region has its ground, and a small print that tells it apart without color. `s` is the side of a patch. */
const dots = (at: readonly number[][], w: number, d: number) => (g: CanvasRenderingContext2D, s: number): void => { for (const [x, y] of at) g.rect(s * x, s * y, s * w, s * d); };
const lines = (at: readonly number[][]) => (g: CanvasRenderingContext2D, s: number): void => { for (const [x, y, x2, y2] of at) { g.moveTo(s * x, s * y); g.lineTo(s * x2, s * y2); } };
const tree = (x: number, y: number) => [[x, y, x, y + .2], [x - .1, y + .08, x, y - .08], [x, y - .08, x + .1, y + .08], [x - .1, y + .08, x + .1, y + .08]];
const wave = (y: number) => [[.12, y, .27, y - .05], [.27, y - .05, .42, y], [.42, y, .57, y - .05], [.57, y - .05, .72, y], [.72, y, .87, y - .05]];
interface Ground { base: string; print: string; fill?: boolean; draw(g: CanvasRenderingContext2D, s: number): void }
const GROUND: Record<string, Ground> = {
  plains: { base: "#8fb764", print: "#6d9548", draw: lines([[.2, .3, .2, .4], [.28, .27, .28, .4], [.7, .5, .7, .6], [.78, .47, .78, .6], [.35, .75, .35, .85]]) },
  forest: { base: "#5f9348", print: "#3a6a31", draw: lines([...tree(.27, .28), ...tree(.7, .42), ...tree(.35, .7)]) },
  birchforest: { base: "#84b26c", print: "#e9ecd8", fill: true, draw: dots([[.22, .18], [.62, .3], [.36, .58], [.76, .66]], .06, .2) },
  taiga: { base: "#4f7a5f", print: "#2c5140", draw: lines([...tree(.3, .3), ...tree(.68, .28), ...tree(.5, .68)]) },
  snowypeaks: { base: "#e6edf0", print: "#93a6b4", draw: lines([[.15, .55, .35, .25], [.35, .25, .55, .55], [.5, .8, .68, .5], [.68, .5, .86, .8]]) },
  desert: { base: "#e4d08a", print: "#bfa35d", fill: true, draw: dots([[.2, .22], [.6, .16], [.4, .45], [.78, .5], [.2, .72], [.58, .78]], .07, .07) },
  redcanyon: { base: "#c8743f", print: "#8e4526", draw: lines([[.05, .25, .95, .25], [.05, .5, .6, .5], [.3, .75, .95, .75]]) },
  swamp: { base: "#67774a", print: "#3f5038", draw: lines([...wave(.3), [.3, .55, .3, .75], [.38, .5, .38, .75], [.7, .6, .7, .8]]) },
  river: { base: "#5c93c4", print: "#a9cbe6", draw: lines([...wave(.35), ...wave(.7)]) },
  lake: { base: "#4a80b4", print: "#8fb7da", draw: lines(wave(.5)) },
  water: { base: "#4f8abf", print: "#9cc4e2", draw: lines([...wave(.4), ...wave(.75)]) },
  beach: { base: "#eadfae", print: "#c9b67a", fill: true, draw: dots([[.25, .3], [.7, .55], [.35, .75]], .06, .06) },
  caves: { base: "#77757c", print: "#4b4950", fill: true, draw: dots([[.2, .2], [.55, .35], [.3, .62], [.7, .7]], .16, .1) },
};
const MARK: Record<MapMark["kind"], { icon: string; color: string; text: TextKey }> = {
  waylampLit: { icon: "lamp", color: "#ffd571", text: "map.waylampLit" }, waylampDark: { icon: "lamp", color: "#6a6f8c", text: "map.waylampDark" },
  camp: { icon: "bed", color: "#5fb2ad", text: "map.camp" }, start: { icon: "tent", color: "#5fb2ad", text: "map.start" }, flag: { icon: "flag", color: "#e8705a", text: "map.flag" }, friend: { icon: "friends", color: "#c9a8ec", text: "map.friend" },
  ping: { icon: "signal", color: "#f0c96a", text: "map.ping" }, lost: { icon: "pack", color: "#e8705a", text: "map.lost" },
};
const hash = (x: number, z: number) => { let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

/** The map fills in as the player walks: a square for every patch that was visited, and bare paper everywhere else. */
export class MapPage implements Page {
  readonly el = h("div", { class: "oc-map" });
  private canvas = h("canvas", { "aria-hidden": "true" });
  private zoom = 0;                      // CSS px per patch, zero fits the first view
  private readonly ink = new WeakMap<Uint8ClampedArray, HTMLCanvasElement>();
  private x = 0; private z = 0;           // patch at the middle of the view
  private dirty = true;
  private follow = true;
  private drawnAt = 0;
  private found = h("p", { class: "oc-muted", role: "status" });
  private legend = h("ul", { class: "oc-legend" });
  private words = "";
  private stage: HTMLElement | null = null;

  constructor(private readonly ui: UiContext) {}

  render(): void {
    this.canvas = h("canvas", { "aria-hidden": "true" });
    this.found = h("p", { class: "oc-muted", role: "status" }); this.legend = h("ul", { class: "oc-legend" });
    const tool = (name: string, label: string, run: () => void) => h("button", { class: "oc-btn oc-round", type: "button", "aria-label": label, title: label, on: { click: run } }, icon(name, 22));
    const stage = h("div", { class: "oc-chart", tabindex: "0", role: "group", "aria-label": t("map.title"), "data-first": "" }, this.canvas, h("div", { class: "oc-maptools" },
      tool("plus", t("map.zoomIn"), () => this.scale(1.35)), tool("minus", t("map.zoomOut"), () => this.scale(1 / 1.35)), tool("arrow", t("map.center"), () => { this.follow = true; this.dirty = true; })));
    this.stage = stage;
    this.wirePointer(stage);
    this.el.replaceChildren(stage, h("div", { class: "oc-mapside oc-scroll" }, this.found, this.legend));
    this.follow = true; this.dirty = true; this.words = "";
    this.update();
  }

  hide(): void { this.zoom = 0; this.stage = null; }

  /** With the chart focused, a stick or the arrow keys pan it. Accept finds the player and extra zooms. */
  nav(nav: Nav): boolean {
    if (document.activeElement !== this.stage) return false;
    const step = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as Partial<Record<Nav, number[]>>)[nav];
    if (step) { this.follow = false; this.x += (step[0] * 40) / this.zoom; this.z += (step[1] * 40) / this.zoom; this.dirty = true; return true; }
    if (nav === "accept") { this.follow = true; this.dirty = true; return true; }
    if (nav === "extra") { this.zoom = this.zoom >= 252 ? 20 : Math.min(256, this.zoom * 1.5); this.dirty = true; return true; }
    return false;
  }

  update(): void {
    const map = this.ui.map;
    if (!map) return;
    if (this.follow) {
      const x = map.player.x / map.cell, z = map.player.z / map.cell;
      if (Math.abs(x - this.x) + Math.abs(z - this.z) > 0.02) { this.x = x; this.z = z; this.dirty = true; }
    }
    const now = performance.now();
    if (!this.dirty && now - this.drawnAt < 500) return;
    this.drawnAt = now; this.dirty = false;
    this.draw();
  }

  private scale(by: number): void { this.zoom = Math.max(12, Math.min(256, this.zoom * by)); this.dirty = true; this.ui.cue("move"); }

  private wirePointer(stage: HTMLElement): void {
    const fingers = new Map<number, [number, number]>();
    stage.addEventListener("pointerdown", (e) => { if ((e.target as Element).closest("button")) return; stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); });
    stage.addEventListener("pointermove", (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(was[0] - other[0], was[1] - other[1]), after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
        if (before > 10) this.zoom = Math.max(12, Math.min(256, this.zoom * (after / before)));
      } else { this.x -= (e.clientX - was[0]) / this.zoom; this.z -= (e.clientY - was[1]) / this.zoom; this.follow = false; }
      fingers.set(e.pointerId, [e.clientX, e.clientY]); this.dirty = true;
    });
    const up = (e: PointerEvent) => fingers.delete(e.pointerId);
    stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
    stage.addEventListener("wheel", (e) => { e.preventDefault(); this.zoom = Math.max(12, Math.min(256, this.zoom * Math.exp(-e.deltaY * 0.002))); this.dirty = true; }, { passive: false });
  }

  private draw(): void {
    const map = this.ui.map!, box = this.canvas.parentElement!.getBoundingClientRect(), w = Math.round(box.width), H = Math.round(box.height);
    if (w < 2 || H < 2) { this.dirty = true; return; }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== w * dpr || this.canvas.height !== H * dpr) { this.canvas.width = w * dpr; this.canvas.height = H * dpr; }
    if (!this.zoom) {
      const across = Math.max(2.65, Math.sqrt(map.found) + 0.6);
      this.zoom = Math.round(Math.max(34, Math.min(228, Math.min(w - 24, H - 16) / across)));
    }
    const g = this.canvas.getContext("2d")!, s = this.zoom;
    g.imageSmoothingEnabled = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const paper = g.createRadialGradient(w * .5, H * .5, 0, w * .5, H * .5, Math.hypot(w, H) * .5);
    paper.addColorStop(0, "#f8edce"); paper.addColorStop(1, "#d8c8a1");
    g.fillStyle = paper; g.fillRect(0, 0, w, H);
    const sx = (cx: number) => w / 2 + (cx - this.x) * s, sy = (cz: number) => H / 2 + (cz - this.z) * s;
    const x0 = Math.floor(this.x - w / 2 / s), x1 = Math.ceil(this.x + w / 2 / s), z0 = Math.floor(this.z - H / 2 / s), z1 = Math.ceil(this.z + H / 2 / s);
    // Fine grid at powers of two, anchored to world coordinates.
    const unit = s * 2 ** Math.round(Math.log2(48 / s));
    g.fillStyle = "rgba(107,79,49,.105)";
    for (let x = sx(0) % unit; x < w; x += unit) g.fillRect(Math.round(x), 0, 1, H);
    for (let z = sy(0) % unit; z < H; z += unit) g.fillRect(0, Math.round(z), w, 1);
    // A wide overview uses the printed region patterns. Only zoomed-in,
    // explored patches need the cost of reading their actual surface.
    const detailed = map.surface && (map.found <= 120 || (x1 - x0 + 1) * (z1 - z0 + 1) <= 120) && s >= 34;
    const shown = new Set<string>();
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const region = map.region(cx, cz), X = Math.round(sx(cx)), Y = Math.round(sy(cz)), side = Math.round(sx(cx + 1)) - X, deep = Math.round(sy(cz + 1)) - Y, n = hash(cx, cz);
      if (region === null) continue;
      const ground = GROUND[regionKey(region)] ?? GROUND.plains;
      shown.add(region);
      const tile = detailed ? map.surface!(cx, cz) : null;
      if (tile) {
        let stamp = this.ink.get(tile);
        if (!stamp) {
          stamp = h("canvas"); stamp.width = stamp.height = map.cell;
          stamp.getContext("2d")!.putImageData(new ImageData(tile, map.cell, map.cell), 0, 0);
          this.ink.set(tile, stamp);
        }
        g.drawImage(stamp, X, Y, side, deep);
      } else {
        if (tile === undefined) this.dirty = true;
        g.fillStyle = ground.base; g.fillRect(X, Y, side, deep);
        g.fillStyle = n > .5 ? `rgba(255,255,255,${(n - .5) * .2})` : `rgba(20,24,20,${(.5 - n) * .2})`; g.fillRect(X, Y, side, deep);
        if (s >= 22) {
          g.save(); g.translate(X, Y); g.strokeStyle = g.fillStyle = ground.print; g.globalAlpha = .7; g.lineWidth = Math.max(1, s * .035); g.beginPath(); ground.draw(g, s);
          if (ground.fill) g.fill(); else g.stroke();
          g.restore();
        }
      }
      // The rim of what is known.
      g.fillStyle = "rgba(60,44,24,.6)";
      for (const [dx, dz, x, y, a, b] of [[-1, 0, X, Y, 2, deep], [1, 0, X + side - 2, Y, 2, deep], [0, -1, X, Y, side, 2], [0, 1, X, Y + deep - 2, side, 2]]) if (map.region(cx + dx, cz + dz) === null) g.fillRect(x, y, a, b);
    }
    this.compass(g, s / map.cell, H);
    for (const m of map.marks) this.mark(g, sx(m.x / map.cell), sy(m.z / map.cell), m, w, H);
    this.you(g, sx(map.player.x / map.cell), sy(map.player.z / map.cell), map.player.yaw);
    this.describe([...shown]);
  }

  private compass(g: CanvasRenderingContext2D, step: number, H: number): void {
    g.save();
    const pixel = this.ui.look === "pixel";
    g.font = `${pixel ? "400 16px" : "700 12px"} ${getComputedStyle(this.canvas).fontFamily}`;
    g.lineJoin = "round"; g.lineCap = "round"; g.textAlign = "center";
    g.strokeStyle = "#f8efce"; g.lineWidth = 3; g.fillStyle = "#3e3429";
    const north = t("map.north");
    g.strokeText(north, 24, 24); g.fillText(north, 24, 24);
    g.beginPath(); g.moveTo(24, 29); g.lineTo(31, 49); g.lineTo(24, 44); g.lineTo(17, 49); g.closePath();
    g.stroke(); g.fill(); g.fillStyle = "#ae4d37";
    g.beginPath(); g.moveTo(24, 29); g.lineTo(31, 49); g.lineTo(24, 44); g.fill();
    const n = 2 ** Math.round(Math.log2(72 / step)), width = Math.round(step * n), text = t("map.scale", { n });
    const cx = Math.max(12 + width / 2, 12 + g.measureText(text).width / 2);
    g.fillStyle = "#3e3429"; g.strokeText(text, cx, H - 23); g.fillText(text, cx, H - 23);
    g.beginPath(); g.moveTo(cx - width / 2, H - 17); g.lineTo(cx - width / 2, H - 12);
    g.lineTo(cx + width / 2, H - 12); g.lineTo(cx + width / 2, H - 17);
    g.lineWidth = 5; g.stroke(); g.lineWidth = 2; g.strokeStyle = "#3e3429"; g.stroke();
    g.restore();
  }

  private mark(g: CanvasRenderingContext2D, x: number, y: number, m: MapMark, w: number, H: number): void {
    // Waylamps, friends, pings and lost things out of view stay on the rim, so the way to them is never lost.
    const lamp = m.kind.startsWith("waylamp") || m.kind === "friend" || m.kind === "ping" || m.kind === "lost";
    if (!lamp && (x < -20 || y < -20 || x > w + 20 || y > H + 20)) return;
    x = Math.max(20, Math.min(w - 20, x)); y = Math.max(20, Math.min(H - 20, y));
    const style = MARK[m.kind];
    g.beginPath(); g.arc(x, y, 15, 0, 7); g.fillStyle = m.color ?? style.color; g.fill(); g.lineWidth = 2.5; g.strokeStyle = "#1b1d22"; g.stroke();
    g.save(); g.translate(x - 10, y - 10); g.scale(20 / 24, 20 / 24); g.lineWidth = 2.2; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = m.kind === "waylampDark" ? "#fff" : "#1b1d22";
    g.stroke(new Path2D(icon(m.icon ?? style.icon).firstElementChild!.getAttribute("d")!)); g.restore();
    // Names in the letters of the look. Those of the Pixel look are nine dots high, and two dots of the screen make one of theirs.
    if (m.name) { const pixel = this.ui.look === "pixel"; g.font = `${pixel ? "400 18px" : "700 12px"} ${getComputedStyle(this.canvas).fontFamily}`; g.textAlign = "center"; g.lineWidth = 3.5; g.strokeStyle = "#fff"; g.strokeText(m.name, x, y + 29); g.fillStyle = "#1b1d22"; g.fillText(m.name, x, y + 29); }
  }

  /** The player: an arrow whose point shows where they look. */
  private you(g: CanvasRenderingContext2D, x: number, y: number, yaw: number): void {
    g.save(); g.translate(x, y); g.rotate(-yaw);
    g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath();
    g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = "#1b1d22"; g.stroke(); g.fillStyle = "#fff"; g.fill(); g.restore();
  }

  private describe(regions: string[]): void {
    const map = this.ui.map!, kinds = [...new Set(map.marks.map((m) => m.kind))], key = `${regions.sort().join()}|${kinds.join()}|${map.found}`;
    if (key === this.words) return;
    this.words = key;
    // A longer legend can make the chart smaller, so draw once more at the new size.
    this.dirty = true;
    this.found.textContent = t("map.found", { n: map.found });
    this.legend.replaceChildren(
      ...kinds.map((k) => h("li", null, h("i", { class: "round", style: `background:${MARK[k].color}` }, icon(MARK[k].icon, 14)), t(MARK[k].text))),
      ...regions.map((r) => h("li", null, h("i", { style: `background:${(GROUND[regionKey(r)] ?? GROUND.plains).base}` }), regionName(r))));
  }
}

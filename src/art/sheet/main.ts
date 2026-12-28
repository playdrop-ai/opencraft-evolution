/**
 * Contact sheet of all drawings. Open tools/art-sheet.html with vite.
 *   ?keys=stone,oak   only names that begin so      ?px=96   size of a tile      ?icon=64   size of an icon
 *   ?show=tiles|icons (default both)                ?style=pixel,toon   whose icons
 * A tile stands three by three, so that one sees whether it goes on and whether a mark comes back; one that moves runs.
 */
import { STYLES, type StyleId } from "../../contract";
import { createIconSource, ICON_KEYS } from "../icons";
import { DRAWING_NAMES, DRAWINGS, tileOf } from "../tiles";
import { bled, cutNames } from "../tiles/pack";
import { SIDE } from "../tiles/tile";

const q = new URLSearchParams(location.search), root = document.getElementById("sheet")!, keys = q.get("keys")?.split(","), show = q.get("show") ?? "both";
const px = Number(q.get("px") ?? 32), icon = Number(q.get("icon") ?? 64), wanted = (key: string): boolean => !keys || keys.some((k) => key.startsWith(k));
const el = (tag: string, cls: string, text = "", ...kids: Node[]): HTMLElement => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; e.append(...kids); return e; };

if (show !== "icons") {
  const grid = el("div", "grid"), cut = cutNames(), moving: (() => void)[] = [];
  for (const name of DRAWING_NAMES.filter(wanted)) {
    const { frames, pace } = DRAWINGS[name], times = cut.has(name) ? 1 : 3, c = document.createElement("canvas"), ctx = c.getContext("2d")!;
    c.width = c.height = SIDE * times; c.style.width = c.style.height = `${px * 3}px`;
    const paint = (): void => {
      const img = ctx.createImageData(SIDE, SIDE); img.data.set(bled(tileOf(name, Math.floor((performance.now() / 1000) * pace) % frames)));
      for (let y = 0; y < times; y++) for (let x = 0; x < times; x++) ctx.putImageData(img, x * SIDE, y * SIDE);
    };
    paint(); if (frames > 1) moving.push(paint);
    grid.append(el("figure", "", "", c, el("figcaption", "", frames > 1 ? `${name} (${frames})` : name)));
  }
  root.append(el("h2", "", `${grid.childElementCount} drawings, ${SIDE} x ${SIDE}`), grid);
  setInterval(() => { for (const paint of moving) paint(); }, 100);
}
if (show !== "tiles") for (const style of (q.get("style")?.split(",") ?? STYLES) as StyleId[]) {
  const t = performance.now(), source = createIconSource(style, icon), grid = el("div", "grid icons");
  for (const key of ICON_KEYS.filter(wanted)) { const f = el("figure", "", "", source.canvas(key)); f.title = key; if (icon >= 96) f.append(el("figcaption", "", key)); grid.append(f); }
  root.append(el("h2", "", `${style}: ${grid.childElementCount} icons (${icon} px, ${Math.round(performance.now() - t)} ms)`), grid);
}
Object.assign(window, { __ready: true });

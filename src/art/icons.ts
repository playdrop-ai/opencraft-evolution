/**
 * Item and block icons in every graphics style, painted from the same drawings as the world.
 * `renderIcon` is pure data; `createIconSource` adds the image addresses that the UI wants.
 */
import { BLOCKS } from "../content/blocks";
import { EMBER_SPARK, ITEMS } from "../content/items";
import { STYLES, type StyleId } from "../contract";
import { DEFAULT_ICON_SIZE, forgetPatches, renderIcon } from "./icons-paint";
import { IconStudio } from "./icons-studio";

export { DEFAULT_ICON_SIZE, renderIcon };
/** Every key that has a picture: all items, every block (for editors and captions) and the flying spark. */
export const ICON_KEYS: readonly string[] = [...new Set([...ITEMS.map((d) => d.key), ...BLOCKS.filter((b) => b.key !== "air").map((b) => b.key), EMBER_SPARK])];

export interface IconSource {
  /** Image address for an <img>. Painted on first use, then remembered. Fits UiOptions.iconFor. */
  iconFor(key: string): string;
  canvas(key: string): HTMLCanvasElement;
  /**
   * True while only the page can paint a key. With a worker, asking is ordering: the picture comes by itself, one after
   * the other in the order asked for, and there is nothing left to do here. On the page one picture takes up to 80 ms,
   * and two of them five times a second were the longest pauses of the first minute.
   */
  missing(key: string): boolean;
  /** Paints up to `limit` icons that are still missing; call it while idle. Returns how many are left. */
  warm(limit?: number): number;
  setStyle(style: StyleId): void;
  readonly style: StyleId;
}

/** One studio per size for all sources, with room for everything there is: a picture that was dropped would be ordered again and again. */
const studios = new Map<number, IconStudio>();
function studioFor(size: number): IconStudio {
  let studio = studios.get(size);
  if (!studio) studios.set(size, (studio = new IconStudio({ size, keep: ICON_KEYS.length * STYLES.length + 64 })));
  return studio;
}

/** Icons for the page. Changing the style keeps earlier pictures, so switching back costs nothing. */
export function createIconSource(style: StyleId, size = DEFAULT_ICON_SIZE): IconSource {
  const studio = studioFor(size), ordered = new Set<string>(); let now = style;
  const canvas = (key: string): HTMLCanvasElement => {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const ctx = c.getContext("2d")!, img = ctx.createImageData(size, size); img.data.set(renderIcon(key, now, size)); ctx.putImageData(img, 0, 0);
    return c;
  };
  const iconFor = (key: string): string => studio.now(key, now);
  return {
    iconFor, canvas,
    missing(key) {
      if (studio.has(key, now)) return false;
      if (!studio.away) return true;
      const name = `${now}/${key}`;
      if (!ordered.has(name)) { ordered.add(name); studio.warm([key], now); }
      return false;
    },
    warm(limit = 4) {
      let left = 0;
      for (const d of ITEMS) if (!studio.has(d.key, now)) { if (limit-- > 0) iconFor(d.key); else left++; }
      if (left === 0) forgetPatches();
      return left;
    },
    setStyle(next) { if (next !== now) { now = next; forgetPatches(); } },
    get style() { return now; },
  };
}

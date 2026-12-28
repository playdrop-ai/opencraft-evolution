import type { Nav } from "../input/actions";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex='-1'])";
/** What lies in a closed fold still has a box in some browsers, but it takes no focus. */
export const focusables = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && el.checkVisibility?.() !== false);

/** Pixels by which two boxes may miss each other's row and still be neighbours. */
const ALMOST = 12;

export interface Rect { left: number; top: number; right: number; bottom: number }
/**
 * Picks the nearest box in a direction. Distance along the direction counts once, drift to the side counts double (there is
 * none while the one box lies within the width of the other: a small button at the end of a wide row is right below it),
 * and boxes that share the row or column are preferred; a few pixels between two rows of neighbouring columns still
 * counts as shared. Any other one has to lie wholly on that side: what is below and reaches a little further left is not
 * to the left. Pure, so it is tested without a browser.
 */
export function nearest(from: Rect, boxes: readonly Rect[], dir: "up" | "down" | "left" | "right"): number {
  const level = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  const mid = (r: Rect, x: boolean) => (x ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2);
  let best = -1, bestScore = Infinity;
  boxes.forEach((b, i) => {
    const ahead = (mid(b, level) - mid(from, level)) * sign;
    if (ahead <= 2) return;
    const overlap = level ? Math.min(from.bottom, b.bottom) - Math.max(from.top, b.top) : Math.min(from.right, b.right) - Math.max(from.left, b.left);
    const gap = dir === "right" ? b.left - from.right : dir === "left" ? from.left - b.right : dir === "down" ? b.top - from.bottom : from.top - b.bottom;
    if (overlap <= 0 && gap < -1) return;
    const shares = overlap > 0 || (overlap > -ALMOST && gap >= 0);
    const off = Math.abs(mid(b, !level) - mid(from, !level)), size = (r: Rect) => (level ? r.bottom - r.top : r.right - r.left);
    const drift = Math.max(0, off - Math.abs(size(b) - size(from)) / 2);
    // Among those that are equally near, the one in the middle.
    const score = ahead + drift * 2 + off * 0.01 + (shares ? 0 : 400);
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

/**
 * Whether something in another list than `own` is in sight there, and not above or below what the list shows. A row that scrolls
 * sideways has buttons behind its neighbour as well: from outside only those that can be seen count.
 */
function shows(el: HTMLElement, own: HTMLElement | null, active: HTMLElement): boolean {
  const row = el.closest<HTMLElement>(".oc-chips");
  if (row && !row.contains(active)) {
    const a = row.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (b.right < a.left + ALMOST || b.left > a.right - ALMOST) return false;
  }
  const list = el.closest<HTMLElement>(".oc-scroll");
  if (!list || list === own || list === el) return true;
  const a = list.getBoundingClientRect(), b = el.getBoundingClientRect();
  return b.bottom > a.top + ALMOST && b.top < a.bottom - ALMOST;
}

/** Moves focus for arrow keys and controllers. Sliders use left and right for their value. Returns true when handled. */
export function moveFocus(root: HTMLElement, nav: Nav): boolean {
  const active = root !== document.activeElement && root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
  if (nav === "accept") {
    if (!active) { focusFirst(root); return true; }
    if (active instanceof HTMLInputElement && active.type === "search") {
      // Whoever has typed a name wants what was found, and not the leaves of the book between.
      const found = root.querySelector<HTMLElement>(".oc-entry");
      if (found) found.focus({ preventScroll: true }); else moveFocus(root, "down");
      return true;
    }
    active.click();
    return true;
  }
  if (nav !== "up" && nav !== "down" && nav !== "left" && nav !== "right") return false;
  if (!active) { focusFirst(root); return true; }
  if ((nav === "left" || nav === "right") && active instanceof HTMLInputElement && active.type === "range") {
    if (nav === "right") active.stepUp(); else active.stepDown();
    active.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  // In a row that stands alone, left and right end at its ends. What lies below it is reached by going down.
  const row = nav === "left" || nav === "right" ? active.closest<HTMLElement>("[data-row]") : null;
  // Small buttons inside another one have a button of their own on a controller, and Tab finds them. They must not stand in the way.
  const all = focusables(row ?? root).filter((el) => el !== active && !el.hasAttribute("data-aside"));
  // Up and down go through a list to its end before they leave it. The next row may still be out of sight, and then the
  // tabs that stand under the list on an upright phone would be nearer. Into a list one comes only where it shows.
  const list = active.closest<HTMLElement>(".oc-scroll"), box = active.getBoundingClientRect();
  const pick = (from: HTMLElement[]) => { const i = nearest(box, from.map((el) => el.getBoundingClientRect()), nav); return i < 0 ? null : from[i]; };
  // In a multi-column list prefer the current column. A button in its neighbour mustn't trap focus
  // when the next item directly above this column is the header's Back button.
  const sameColumn = (el: HTMLElement) => {
    if (!list?.contains(el)) return false;
    const { right, left } = el.getBoundingClientRect();
    return Math.min(right, box.right) > Math.max(left, box.left);
  };
  const next = (list && !row && (nav === "up" || nav === "down") ? pick(all.filter(sameColumn)) : null)
    ?? pick(all.filter((el) => shows(el, list, active)));
  if (!next) return false;
  next.focus({ focusVisible: true } as FocusOptions);
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

export function focusFirst(root: HTMLElement): void {
  const items = focusables(root);
  (items.find((el) => el.hasAttribute("data-first")) ?? items[0])?.focus({ focusVisible: true, preventScroll: true } as FocusOptions);
}

/** Keeps Tab inside an open screen. */
export function trapTab(root: HTMLElement, e: KeyboardEvent): void {
  if (e.key !== "Tab") return;
  const items = focusables(root);
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement), last = items.length - 1;
  if (e.shiftKey && at <= 0) { e.preventDefault(); items[last].focus(); }
  else if (!e.shiftKey && (at === last || at < 0)) { e.preventDefault(); items[0].focus(); }
}

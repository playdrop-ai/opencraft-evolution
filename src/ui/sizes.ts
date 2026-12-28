/**
 * How large the squares are. Everything over the world is measured in units of the bar: a slot is 20 of them, a picture in it 16,
 * a sign 9. In the Pixel look a unit is a whole number of dots of the screen, so that nothing is ever smeared.
 */
export type Layout = "wide" | "short" | "tall";
export const layoutOf = (w: number, h: number): Layout => (w < h ? "tall" : h < 520 ? "short" : "wide");
/** Slots of the bar with its frame, in units. */
export const BAR_UNITS = 182;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Down to whole dots of the screen, but never to nothing. */
const dots = (v: number, dpr: number): number => Math.max(1, Math.floor(v * dpr + 0.02)) / dpr;

export interface View { w: number; h: number; /** What is free of the height inside the edges and the corners of the host. */ free?: number; dpr: number; scale: number; pixel: boolean; touch: boolean }
/** One unit of the bar in CSS pixels. `w` and `h` are what is free inside the edges of the screen. */
export function barUnit({ w, h, dpr, scale, pixel, touch }: View): number {
  const layout = layoutOf(w, h);
  // On its side a phone needs both lower corners for the thumbs, and so does a tablet.
  const room = layout === "tall" ? w : layout === "short" ? w - 2 * 146 : touch ? w - 2 * 200 : w - 40;
  const want = layout === "tall" ? 2.6 : layout === "short" ? 2.2 : h >= 1300 ? 4 : h >= 640 ? 3 : 2.4;
  const u = clamp(Math.min(want * scale, room / BAR_UNITS), 1.4, 6);
  return pixel ? dots(u, dpr) : Math.floor(u * 100 + 0.01) / 100;
}
/** Dots of the number on a picture whose own dots are this large: whole ones too, and a little smaller, so that the thing stays to be seen. */
export const countDot = (dot: number, dpr: number): number => Math.max(1, Math.round(dot * dpr * 0.8)) / dpr;

export interface PackSizes { /** Side of a slot. */ slot: number; /** Side of the picture in it. */ icon: number; /** One dot of the Pixel look. */ dot: number }
/** What stands on the pack page beside the pack itself: a grid, a furnace, a chest, or the list of all things in Creative. */
export type PackPlace = "hands" | "crafting_table" | "furnace" | "chest" | "goods";
/**
 * On a phone on its side the right half is one block from top to bottom: the grid over the pack. So many rows stand over the
 * four of the pack, and so many slots lie to the left of it, unless the book takes that side.
 */
const ABOVE: Readonly<Record<PackPlace, number>> = { hands: 2, crafting_table: 3, furnace: 3, chest: 0, goods: 1 }, BESIDE: Readonly<Record<PackPlace, number>> = { hands: 4.1, crafting_table: 5, furnace: 4, chest: 9, goods: 0 };
/** CSS pixels the open book asks for there, and what no slot can have: frame, gaps between fields. */
const BOOK = 340, FRAME = { w: 55, h: 40 };
function shortSlot({ w, h, free = h - 24, pixel }: View, place: PackPlace, book: boolean): number {
  if (place === "chest") return Math.min(48, (w - (pixel ? 48 : 104)) / 18);
  const rows = book || place === "hands" ? ABOVE[place] : 0, gap = pixel ? 0 : 3, seams = gap * (rows + 1);
  // Air between the grid and the pack, unless the squares would become too small for a thumb: then they take that too.
  const tall = Math.max((free - FRAME.h - seams) / (4.3 + rows), Math.min(40, (free - FRAME.h + 7 - seams) / (4 + rows)));
  // With the book open the pack keeps at least the share of the width that a thumb needs, however small the phone.
  const wide = book ? Math.max((w * 0.485) / 9, (w - 36 - gap * 8 - BOOK) / 9) : (w - FRAME.w - gap * 12) / (9 + BESIDE[place]);
  return Math.min(54, tall, wide);
}
/**
 * Sizes on the pack page: four rows of nine, and as much again above them or beside them. On the page of a chest there are two
 * fields of nine: on a phone on its side they stand beside each other and share the width. The smooth looks have a gap between
 * their slots.
 */
export function packSizes(view: View, place: PackPlace = "hands", book = false): PackSizes {
  const { w, h, dpr, pixel, touch } = view;
  const layout = layoutOf(w, h);
  if (layout === "wide") {
    const want = clamp(Math.min(Math.max(h * 0.055 + 6, touch ? 45 : 0), (h - 130) / 8.8), 38, 66), slot = Math.floor(want), dot = dots(want / 20, dpr);
    return pixel ? { slot: dot * 20, icon: dot * 16, dot } : { slot, icon: Math.round(slot * 0.8), dot: 2 };
  }
  // On a phone every bit of width counts for the thumbs: the picture keeps to its dots there, and the square around it does not.
  const slot = Math.floor(layout === "tall" ? Math.min(54, (w - 16) / 9) : Math.max(30, shortSlot(view, place, book))), dot = dots((slot - 3) / 16, dpr);
  return pixel ? { slot, icon: dot * 16, dot } : { slot, icon: Math.round(slot * 0.82), dot: 2 };
}

/** Letters of the Pixel look are nine dots to the em (src/ui/letters). Small print, words, headings and the one large word of a page, in CSS pixels. */
export function letterSizes({ w, h, dpr }: Pick<View, "w" | "h" | "dpr">): [small: number, words: number, heading: number, large: number] {
  const phone = layoutOf(w, h) !== "wide", at = (v: number) => (Math.max(1, Math.round(v * dpr)) / dpr) * 9;
  return phone ? [at(1.5), at(1.67), at(2), at(3.5)] : [at(h >= 1300 ? 2.5 : 1.75), at(2), at(3), at(5)];
}

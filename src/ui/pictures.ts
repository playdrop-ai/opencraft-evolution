/**
 * Item pictures of a page. They are painted away from the page and arrive one after the other, so what is in view is asked
 * for first, a picture that is scrolled to moves up, and another look changes them where they are: an <img> keeps what it
 * shows until the new picture is there, and nothing is built again.
 */
import { h } from "./dom";

/** Puts the picture of an item into an <img>, now or as soon as it is painted. `null` empties it. `soon`: nobody sees it yet. */
export type ShowIcon = (img: HTMLImageElement, item: string | null, soon?: boolean) => void;
/** A clear pixel. An <img> without an address would show a broken picture. */
export const CLEAR = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/** For whoever has nothing but addresses. */
export const showFrom = (iconFor: (item: string) => string): ShowIcon => (img, item) => { const src = item === null ? CLEAR : iconFor(item); if (img.src !== src) img.src = src; };

export class Pictures {
  private readonly items = new Map<HTMLImageElement, string | null>();
  private readonly seen = new Set<Element>();
  private eye: IntersectionObserver | null = null;
  constructor(private readonly show: ShowIcon, private readonly page: HTMLElement) {}

  /** The page is drawn anew: earlier pictures are forgotten. */
  begin(): void {
    this.end();
    if (typeof IntersectionObserver === "undefined") return;
    this.eye = new IntersectionObserver((list) => {
      for (const e of list) {
        const img = e.target as HTMLImageElement;
        if (!e.isIntersecting) { this.seen.delete(img); continue; }
        this.seen.add(img);
        const item = this.items.get(img);
        if (item) this.show(img, item);
      }
      // What a scroller cuts off counts as unseen. Where the browser knows the word, the next row is asked for a little early.
    }, { rootMargin: "60px", scrollMargin: "60px" } as IntersectionObserverInit);
  }
  end(): void { this.eye?.disconnect(); this.eye = null; this.items.clear(); this.seen.clear(); }

  /** A new <img> of an item. */
  of(item: string | null, props: Record<string, unknown> = {}): HTMLImageElement { const img = h("img", { alt: "", draggable: false, ...props }); this.put(img, item); return img; }
  put(img: HTMLImageElement, item: string | null): void {
    if (this.items.has(img) && this.items.get(img) === item) return;
    if (!this.items.has(img)) this.eye?.observe(img);
    this.items.set(img, item); img.dataset.item = item ?? "";
    this.show(img, item, !!this.eye && !this.seen.has(img));
  }
  /** The look has changed: what is in view first. */
  repaint(): void {
    for (const now of [true, false]) for (const [img, item] of this.items) if (item && (!this.eye || this.seen.has(img)) === now) this.show(img, item, !now);
  }
  /** Drops what the page has let go of. */
  tidy(): void { for (const img of this.items.keys()) if (!this.page.contains(img)) { this.items.delete(img); this.seen.delete(img); this.eye?.unobserve(img); } }
}

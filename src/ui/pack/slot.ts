import type { Stack } from "../../contract";
import { itemDef } from "../../content/items";
import { flag, h } from "../dom";
import type { ShowIcon } from "../pictures";
import { itemName, t } from "../text";

/** Uses that a tool or a piece of armor has left, 1..0. Null for everything that does not wear out, and for a new one. */
export function leftOf(s: Pick<Stack, "item" | "wear"> | null): number | null {
  const def = s && itemDef(s.item), most = def?.tool?.wear ?? def?.armor?.wear;
  return !s?.wear || !most || !Number.isFinite(most) ? null : Math.max(0, 1 - s.wear / most);
}
/** Green, then yellow, then red. */
const hue = (left: number): number => Math.round(left * 118);

/** One square with a thing in it: its picture, how many there are, and how worn it is. The bar and the pack show the same. */
export class SlotView {
  readonly el: HTMLButtonElement;
  readonly img = h("img", { alt: "", draggable: false, hidden: true });
  private readonly n = h("span", { class: "n" }); private readonly bar = h("i"); private readonly wear = h("span", { class: "wear", hidden: true }, this.bar);
  item: string | null = null; count = -1; private left: number | null = null;

  constructor(private readonly show: ShowIcon, readonly slot: number, props: Record<string, unknown> = {}, ...more: (Node | null)[]) {
    this.el = h("button", { type: "button", tabindex: "-1", ...props, class: `oc-slot ${props.class ?? ""}`.trim(), "data-slot": String(slot) }, ...more, this.img, this.n, this.wear);
    this.el.classList.add("is-empty");
  }
  /** `name`: what the slot is called when nothing lies in it. Returns true when another thing or another number lies there. */
  set(s: Stack | null, name: string): boolean {
    const item = s?.item ?? null, count = s?.count ?? 0, left = leftOf(s);
    if (item === this.item && count === this.count && left === this.left) return false;
    if (item !== this.item) { this.item = item; this.img.hidden = !item; flag(this.el, "is-empty", !item); this.show(this.img, item); }
    if (count !== this.count) this.n.textContent = count > 1 ? String(count) : "";
    if (left !== this.left) { this.wear.hidden = left === null; if (left !== null) { this.bar.style.width = `${Math.max(6, Math.round(left * 100))}%`; this.bar.style.background = `hsl(${hue(left)} 85% 48%)`; } }
    this.count = count; this.left = left;
    this.el.setAttribute("aria-label", item ? `${name}: ${count > 1 ? `${count} ` : ""}${itemName(item)}${left === null ? "" : `, ${t("pack.left", { n: Math.round(left * 100) })}`}` : `${name}: ${t("hud.empty")}`);
    return true;
  }
  /** Pictures follow the look. */
  repaint(): void { if (this.item) this.show(this.img, this.item); }
  /** Words follow the language. */
  forget(): void { this.count = -1; }
}

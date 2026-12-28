import { itemDef } from "../../content/items";
import { h } from "../dom";
import { icon } from "../icons";
import { Pictures } from "../pictures";
import type { UiContext } from "../screens/screen";
import { itemName, t } from "../text";
import { GOODS, goods, type Good } from "./goods";

const GOOD_ICON: Record<Good, string> = { building: "wall", nature: "leaf", useful: "torch", tools: "pick", armor: "shield", food: "eat", parts: "gem" };
/** What a press on a thing means. The page knows about hands and bars, this list does not. */
export interface Counter { take(item: string, e: MouseEvent | null): void; /** A press on the list with something in hand. */ away(): boolean }

/** The Creative list: everything there is, by kind, with a search over all of it. */
export class GoodsPanel {
  readonly el = h("section", { class: "oc-book is-goods" });
  private readonly pictures: Pictures;
  private readonly list = h("div", { class: "oc-entries oc-scroll" });
  private tab: Good = "building"; private search = "";
  constructor(private readonly ui: UiContext, private readonly counter: Counter) {
    this.pictures = new Pictures((img, item, soon) => ui.showIcon(img, item, soon), this.list);
    this.list.addEventListener("click", (e) => { if (!(e.target as Element).closest(".oc-entry")) counter.away(); });
  }
  render(): void {
    this.pictures.begin();
    const field = h("input", { class: "oc-search", type: "search", style: `--word: ${t("book.search").length}`, placeholder: t("book.search"), "aria-label": t("book.search"), value: this.search, autocomplete: "off", spellcheck: "false", enterkeyhint: "done", on: { input: () => { this.search = field.value; this.list.scrollTop = 0; this.fill(); } } });
    this.el.replaceChildren(h("div", { class: "oc-booktop" }, h("label", { class: "oc-searchbox" }, icon("search", 18), field)),
      h("div", { class: "oc-shelves", role: "tablist" }, GOODS.map((id) => h("button", { type: "button", role: "tab", "data-shelf": id, title: t(`book.${id}`), "aria-label": t(`book.${id}`), "aria-selected": String(id === this.tab && !this.search), on: { click: () => this.open(id) } }, icon(GOOD_ICON[id], 22)))), this.list);
    this.fill();
  }
  private open(id: Good): void {
    this.tab = id; this.search = "";
    const field = this.el.querySelector<HTMLInputElement>(".oc-search");
    if (field) field.value = "";
    this.list.scrollTop = 0; this.ui.cue("move"); this.fill();
  }
  turn(step: 1 | -1): void { this.open(GOODS[(GOODS.indexOf(this.tab) + step + GOODS.length) % GOODS.length]); }
  private fill(): void {
    for (const b of this.el.querySelectorAll<HTMLElement>("[data-shelf]")) b.setAttribute("aria-selected", String(b.dataset.shelf === this.tab && !this.search));
    const list = goods(this.tab, this.search), recent = this.search ? [] : (this.ui.host.recent?.() ?? []).filter((k) => itemDef(k)).slice(0, 8);
    const button = (item: string, late = false) => h("button", { type: "button", class: late ? "oc-entry is-ready is-recent" : "oc-entry is-ready", "data-item": item, "aria-label": itemName(item), title: this.ui.hub.device === "keyboard" ? itemName(item) : undefined, on: { click: (e: MouseEvent) => { if (!this.counter.away()) this.counter.take(item, e.detail ? e : null); } } }, this.pictures.of(item));
    const had = this.list.contains(document.activeElement);
    this.list.replaceChildren(...(recent.length ? [h("h4", null, t("goods.recent")), ...recent.map((k) => button(k, true)), h("h4", null, t(`book.${this.tab}`))] : []), ...(list.length ? list.map((i) => button(i.key)) : [h("p", { class: "oc-muted" }, t("goods.none"))]));
    this.pictures.tidy();
    if (had) this.focus();
  }
  focus(): void { this.list.querySelector<HTMLElement>(".oc-entry")?.focus({ preventScroll: true }); }
  repaint(): void { this.pictures.repaint(); }
  hide(): void { this.pictures.end(); this.search = ""; }
}

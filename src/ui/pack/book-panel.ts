import { itemDef } from "../../content/items";
import { FURNACE, SLOT, type Command } from "../../contract";
import { fitsGrid, fuelOf, timesPossible, type Recipe, type Smelt } from "../../content/recipes";
import { padLabel } from "../../input/prompts";
import { flag, h } from "../dom";
import { icon } from "../icons";
import { Pictures } from "../pictures";
import type { UiContext } from "../screens/screen";
import { itemName, t } from "../text";
import { CHAPTERS, entries, filtered, ghost, holdings, needsOf, keeps, plain, smeltEntries, sorted, type Entry, type GhostCell, type Shelf } from "./book";
import { gridWidth, most, type At, type Place } from "./slots";

export interface Bookshelf { at: At; readonly place: Place; send(command: Command): void; /** Something was pressed in here. */ used(): void }
const SHELF_ICON: Record<Shelf, string> = { all: "book", building: "wall", useful: "torch", tools: "pick", armor: "shield", food: "eat", parts: "gem" };

/**
 * The recipe book. One press lays a recipe out, another one adds one more; what there is no material for shows its ghost in the
 * grid. At a furnace the same book holds what can be smelted, and a press puts it in with something to burn.
 */
export class BookPanel {
  readonly el = h("section", { class: "oc-book" });
  private readonly pictures: Pictures;
  private readonly list = h("div", { class: "oc-entries oc-scroll" });
  private shelf: Shelf = "all"; private only = false; private search = "";
  /** The thing whose recipe is shown, and which of its ways. */
  private picked: { item: string; way: number | null } | null = null;
  private shown: Entry[] = []; private smelts: { smelt: Smelt; have: number }[] = [];
  /** The order of the things, worked out when the book or a shelf is opened. Nothing moves away under a finger that makes one after another. */
  private order: Map<string, number> | null = null;
  /** What was made last from the picked recipe, and how many so far. */
  made: { item: string; n: number } | null = null;
  private stamp = ""; private readonly seen = new Set<string>();
  constructor(private readonly ui: UiContext, private readonly shelfs: Bookshelf) { this.pictures = new Pictures((img, item, soon) => ui.showIcon(img, item, soon), this.list); }

  get holds(): (item: string) => number { return holdings(this.shelfs.at, this.shelfs.place); }
  /** The recipe whose ghost lies in the grid, or whose needs are told. */
  get entry(): Entry | null { return this.picked ? this.shown.find((e) => e.item === this.picked!.item) ?? null : null; }
  get way(): Recipe | null { const e = this.entry; return e && (this.picked!.way === null ? e.way : e.ways[this.picked!.way % e.ways.length]); }
  /** The focus lies on the picked recipe, and there is material for it: the next press makes it. */
  get ready(): boolean { const e = document.activeElement as HTMLElement | null; return !!this.picked && this.list.contains(e) && e!.dataset.item === this.picked.item && this.times > 0; }
  drop(): void { this.picked = null; this.made = null; this.mark(); }
  crafted(item: string, count: number): void { if (item === this.picked?.item) this.made = { item, n: (this.made?.item === item ? this.made.n : 0) + count }; }

  render(): void {
    const furnace = this.shelfs.place === "furnace";
    this.pictures.begin(); this.stamp = ""; this.order = null;
    const cap = (b: number) => (this.ui.hub.device === "pad" ? h("span", { class: "oc-cap", "aria-hidden": "true" }, padLabel(b, this.ui.hub.pad.family)) : null);
    if (furnace) { this.el.replaceChildren(h("h3", null, t("book.smelt")), this.list); this.update(); return; }
    const field = h("input", { class: "oc-search", type: "search", style: `--word: ${t("book.search").length}`, placeholder: t("book.search"), "aria-label": t("book.search"), value: this.search, autocomplete: "off", spellcheck: "false", enterkeyhint: "done", on: { input: () => { this.search = field.value; this.stamp = ""; this.update(); } } });
    const only = h("button", { type: "button", class: "oc-only", "aria-pressed": String(this.only), title: t("book.only"), on: { click: () => { this.only = !this.only; this.order = null; only.setAttribute("aria-pressed", String(this.only)); this.stamp = ""; this.ui.cue("pick"); this.update(); } } }, icon("check", 20), h("span", null, t("book.only")));
    this.el.replaceChildren(
      h("div", { class: "oc-booktop" }, h("label", { class: "oc-searchbox" }, icon("search", 18), field), only),
      h("div", { class: "oc-shelfrow" }, cap(4), h("div", { class: "oc-shelves", role: "tablist" }, (["all", ...CHAPTERS] as Shelf[]).map((id) => h("button", { type: "button", role: "tab", "data-shelf": id, title: t(`book.${id}`), "aria-label": t(`book.${id}`), "aria-selected": String(id === this.shelf), on: { click: () => this.open(id) } }, icon(SHELF_ICON[id], 22)))), cap(5)),
      this.list);
    this.update();
  }
  private open(id: Shelf): void {
    this.shelf = id; this.search = ""; this.stamp = ""; this.order = null;
    const field = this.el.querySelector<HTMLInputElement>(".oc-search");
    if (field) field.value = "";
    for (const b of this.el.querySelectorAll<HTMLElement>("[data-shelf]")) b.setAttribute("aria-selected", String(b.dataset.shelf === id));
    this.list.scrollTop = 0; this.ui.cue("move"); this.update();
  }
  /** The bumpers of a controller go through the chapters. */
  turn(step: 1 | -1): void { const all: Shelf[] = ["all", ...CHAPTERS]; if (this.shelfs.place !== "furnace") this.open(all[(all.indexOf(this.shelf) + step + all.length) % all.length]); }

  /** Every frame. The list is only drawn again when something in it has changed. */
  update(): void {
    const { holds } = this, { place, at } = this.shelfs, known = this.ui.state.mode === "workshop" ? null : this.ui.state.known;
    for (let i = 0; i <= SLOT.offhand; i++) { const s = at(i); if (s) this.seen.add(s.item); }
    if (place === "furnace") {
      this.smelts = smeltEntries(holds, (k) => this.seen.has(k));
      const stamp = this.smelts.map((s) => `${s.smelt.id}${s.have}`).join();
      if (stamp !== this.stamp) { this.stamp = stamp; this.drawSmelts(); }
      return;
    }
    const all = entries(known, place, holds);
    this.shown = this.order ? keeps(all, this.order, this.picked?.item) : sorted(all);
    this.order = new Map(this.shown.map((e, i) => [e.item, i]));
    const list = filtered(this.shown, this.shelf, this.only, this.search, itemName), stamp = `${place}${this.shelf}${this.only}${plain(this.search)}|${list.map((e) => `${e.item}${+e.has}${+e.here}`).join()}`;
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.keep(() => this.list.replaceChildren(...(list.length ? list.map((e) => this.button(e.item, e.count, e.has && e.here ? "is-ready" : e.here ? "is-short" : "is-far", `${itemName(e.item)}${e.has && e.here ? `, ${t("book.can")}` : e.here ? "" : `, ${t("book.table")}`}`, () => this.press(e.item)))
      : [h("p", { class: "oc-muted" }, t(!all.length ? "book.noneYet" : this.search ? "book.none" : this.only ? "book.noneNow" : "book.noneHere"))])));
    this.mark();
  }
  private drawSmelts(): void {
    this.keep(() => this.list.replaceChildren(...(this.smelts.length ? this.smelts.map(({ smelt, have }) => this.button(smelt.gives, 1, have ? "is-ready" : "is-short", `${itemName(smelt.takes)}: ${itemName(smelt.gives)}`, () => this.feed(smelt), smelt.takes))
      : [h("p", { class: "oc-muted" }, t("book.noneSmelt"))])));
  }
  private button(item: string, count: number, cls: string, label: string, run: () => void, from?: string): HTMLElement {
    return h("button", { type: "button", class: `oc-entry ${cls}`, "data-item": item, "aria-label": label, title: this.ui.hub.device === "keyboard" ? label : undefined, on: { click: run } },
      from ? h("span", { class: "from" }, this.pictures.of(from), icon("right", 16)) : null, this.pictures.of(item), count > 1 ? h("span", { class: "n" }, String(count)) : null, cls === "is-far" ? h("span", { class: "far" }, this.pictures.of("crafting_table")) : null);
  }
  /** What had the focus keeps it, on the same thing, when the list is drawn again. */
  private keep(draw: () => void): void {
    const had = this.list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.item : null, top = this.list.scrollTop;
    draw(); this.pictures.tidy(); this.list.scrollTop = top;
    if (had) (this.list.querySelector<HTMLElement>(`[data-item="${had}"]`) ?? this.list.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
  }
  private mark(): void { for (const b of this.list.querySelectorAll<HTMLElement>(".oc-entry")) flag(b, "is-picked", b.dataset.item === this.picked?.item); }

  private press(item: string): void {
    if (this.picked?.item !== item) { this.picked = { item, way: null }; this.made = null; }
    this.mark(); this.shelfs.used();
    const r = this.way, e = this.entry;
    if (r && e && this.times > 0) { this.shelfs.send({ type: "layRecipe", recipe: r.id, all: false }); this.ui.cue("pick"); }
    else { this.shelfs.send({ type: "clearGrid" }); this.ui.cue("move"); }
  }
  /** Preview a first craft with materials already in the pack. Only the Make
   * button spends them. Never move an item or change a recipe on opening. */
  suggest(): boolean {
    if (this.picked || this.shelfs.place !== "hands" || this.search || this.shelf !== "all") return false;
    for (let i = 0; i < 9; i++) if (this.shelfs.at(SLOT.grid + i)) return false;
    const choices = this.shown.filter(e => e.has && e.here);
    const first = choices.find(e => e.item.endsWith("_planks")) ?? choices[0];
    if (!first) return false;
    this.picked = { item: first.item, way: null };
    this.mark();
    return true;
  }

  /** Another way to make the same thing. */
  next(): void { const e = this.entry; if (!e) return; const now = e.ways.indexOf(this.way!); this.picked = { item: e.item, way: (now + 1) % e.ways.length }; this.press(e.item); }
  /** Lays it out as often as there is material, and makes all of it or one. */
  make(all: boolean): void {
    const r = this.way;
    if (!r || !this.times) { this.ui.cue("deny"); return; }
    if (all) this.shelfs.send({ type: "layRecipe", recipe: r.id, all: true });
    else if (this.shelfs.at(SLOT.result)?.item !== r.gives.item) this.shelfs.send({ type: "layRecipe", recipe: r.id, all: false });
    this.shelfs.send({ type: "craft", all }); this.ui.cue("make");
  }
  /** Puts it into the furnace, and something to burn under it when nothing lies there. */
  private feed(s: Smelt): void {
    const { at } = this.shelfs, find = (ok: (item: string) => boolean) => { let best = -1; for (let i = 0; i < SLOT.armor; i++) { const x = at(i); if (x && ok(x.item) && (best < 0 || x.count > at(best)!.count)) best = i; } return best; };
    this.shelfs.used();
    const from = find((k) => k === s.takes), top = at(FURNACE.input);
    if (from < 0) { this.ui.cue("deny"); return; }
    if (top && top.item !== s.takes) this.shelfs.send({ type: "sendStack", from: FURNACE.input });
    // A local move can empty the source immediately. A room may echo it later.
    const count = at(from)!.count, batch = Math.min(most(s.takes), count + (top?.item === s.takes ? top.count : 0));
    this.shelfs.send({ type: "moveStack", from, to: FURNACE.input, count });
    // Coal first. Wood is only burned when there is nothing better, and never the thing that is to be smelted.
    const fuel = at(FURNACE.fuel) ? -1 : [(k: string) => k === "coal" || k === "charcoal", (k: string) => k.endsWith("_planks") || k === "stick", (k: string) => fuelOf(k) > 0 && !itemDef(k)?.tool].map((ok) => find((k) => ok(k) && k !== s.takes)).find((i) => i >= 0) ?? -1;
    if (fuel >= 0) this.shelfs.send({ type: "moveStack", from: fuel, to: FURNACE.fuel, count: Math.min(at(fuel)!.count, Math.max(1, Math.ceil(batch * s.seconds / fuelOf(at(fuel)!.item)))) });
    this.noFuel = fuel < 0 && !at(FURNACE.fuel) && !(this.ui.state.open?.burn ?? 0);
    this.ui.cue("drop");
  }
  /** Something lies in the furnace and nothing burns under it. */
  noFuel = false;

  /** The cells of the picked recipe, while the grid does not hold it yet. */
  ghost(turn: number): GhostCell[] {
    const r = this.way;
    if (!r || this.shelfs.at(SLOT.result)?.item === r.gives.item) return [];
    return ghost(r, this.shelfs.place, this.holds, turn);
  }
  needs(): { item: string; need: number; have: number }[] { const r = this.way; return r ? needsOf(r, this.holds) : []; }
  get fitsHere(): boolean { const r = this.way; return !!r && fitsGrid(r, gridWidth(this.shelfs.place)); }
  /** How many times in a row the picked recipe can be made here. */
  get times(): number { const r = this.way; return r ? timesPossible(r, gridWidth(this.shelfs.place), this.holds) : 0; }
  focus(): void { (this.list.querySelector<HTMLElement>(".oc-entry.is-picked") ?? this.list.querySelector<HTMLElement>(".oc-entry") ?? this.el.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true }); }
  repaint(): void { this.pictures.repaint(); }
  hide(): void { this.pictures.end(); this.picked = null; this.made = null; this.order = null; this.search = ""; this.noFuel = false; }
}

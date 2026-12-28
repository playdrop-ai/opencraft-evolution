import type { Nav } from "../../input/actions";
import { padLabel } from "../../input/prompts";
import { FURNACE, SLOT, type Stack } from "../../contract";
import { PIECES, itemDef } from "../../content/items";
import { data, flag, h, svg } from "../dom";
import { icon } from "../icons";
import { standInIcon } from "../item-art";
import { slotAt, wornBy } from "../model";
import type { Page, UiContext } from "../screens/screen";
import { itemName, itemNote, t, type TextKey } from "../text";
import { BookPanel } from "./book-panel";
import { drawFigure } from "./figure";
import { GoodsPanel } from "./goods-panel";
import { Guess } from "./guess";
import { Hand } from "./hand";
import { SlotView, leftOf } from "./slot";
import { HAND_CELLS, LIST, TABLE_CELLS, gridCells, shares, takes, type Place } from "./slots";

/** A finger that has gone this far drags; one that stays this long takes half, and goes on setting down one by one. */
const FAR = 10, RESTS = 380, AGAIN = 260;
/** Goals that are reached by making something, with little else to do. */
const MAKES: ReadonlySet<string> = new Set(["table", "pickaxe", "stone", "torches"]);
const range = (from: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i);

/**
 * The pack with everything that opens beside it: the player and the small grid, a crafting table, a furnace, a chest, the
 * recipe book, and in Creative the list of all things. What a press means is decided in hand.ts; here it only gets a face.
 */
export class PackPage implements Page {
  /** Fills the screen, because a press beside the frame throws what is in hand. */
  readonly el = h("div", { class: "oc-packwrap" });
  private readonly frame = h("div", { class: "oc-pack", role: "document" });
  private readonly inHand = h("div", { class: "oc-inhand", "aria-hidden": "true", hidden: true });
  private readonly inHandImg = h("img", { alt: "", draggable: false }); private readonly inHandN = h("span", { class: "n" });
  private readonly tip = h("div", { class: "oc-tip", role: "tooltip", hidden: true });
  private readonly tray = h("footer", { class: "oc-tray" });
  private readonly slots = new Map<number, SlotView>();
  private readonly guess: Guess; readonly hand: Hand;
  private readonly book: BookPanel; private readonly goods: GoodsPanel;
  private place: Place = "hands"; private creative = false; private drawn = "";
  /** Null until the player has said so: then the size of the screen decides. */
  private wantsBook: boolean | null = null;
  private pointer = { x: 0, y: 0, over: null as number | null, down: null as { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> | null } | null };
  /** What the words at the bottom are about: the book, or whatever slot was touched last. */
  private about: "book" | "slot" = "slot"; private trayStamp = ""; private inHandItem: string | null = null;
  /** When the last press happened, not when its turn came: a page that stands still for a moment must not make two presses out of a double one. */
  private pressed = 0;
  private flame: HTMLElement | null = null; private arrow: HTMLElement | null = null; private canvas: HTMLCanvasElement | null = null;

  constructor(private readonly ui: UiContext) {
    this.guess = new Guess((n) => slotAt(ui.state, n));
    const page = this, bench = {
      at: this.guess.at, get place() { return page.place; }, now: () => page.pressed, cue: (name: Parameters<UiContext["cue"]>[0]) => ui.cue(name),
      send: (c: Parameters<UiContext["host"]["command"]>[0]) => { this.guess.push(c, performance.now(), gridCells(this.place)); ui.host.command(c); },
    };
    this.hand = new Hand(bench);
    this.book = new BookPanel(ui, { at: this.guess.at, get place() { return page.place; }, send: bench.send, used: () => { this.about = "book"; this.hand.free(); } });
    this.goods = new GoodsPanel(ui, {
      take: (item, e) => {
        // With a mouse it comes to the pointer. A finger, a key or Shift puts it on the bar at once.
        if (e && !e.shiftKey && ui.hub.device === "keyboard") this.hand.fetch(item); else { bench.send({ type: "take", item, count: itemDef(item)!.stack }); ui.cue("pick"); }
      },
      away: () => { if (!this.hand.held) return false; this.hand.discard(); return true; },
    });
    this.inHand.append(this.inHandImg, this.inHandN);
    this.listen();
  }

  private get hasBook(): boolean { return this.place !== "chest"; }
  private get isGoods(): boolean { return this.creative && this.place === "hands"; }
  private get bookOpen(): boolean { return this.hasBook && (this.isGoods || (this.wantsBook ?? this.opensWithBook)); }
  /** A table is there to make things, so its book lies open. The pack shows the player first, where there is no room for both, unless there is something to make for the goal. */
  private get opensWithBook(): boolean { return this.place !== "hands" || this.ui.state.discovery?.hint === "craft" || MAKES.has(this.ui.state.goal?.id ?? "") || this.ui.layout === "wide" || (this.ui.layout === "tall" && innerHeight >= 760); }

  render(): void {
    const { ui } = this;
    this.place = ui.state.open?.station ?? "hands"; this.creative = ui.state.mode === "workshop";
    ui.sizeFor(this.isGoods ? "goods" : this.place, this.bookOpen);
    this.slots.clear(); this.flame = this.arrow = this.canvas = null; this.trayStamp = "";
    this.drawn = `${this.place}${this.creative}${ui.layout}${ui.hub.device}`;
    const title = this.place === "hands" ? t(this.isGoods ? "goods.title" : "pack.title") : t(`station.${this.place}`), key = ui.hub.device === "pad" ? padLabel(1, ui.hub.pad.family) : ui.hub.prompt("pack");
    data(this.frame, "place", this.place); data(this.frame, "book", this.bookOpen ? "on" : "off"); flag(this.frame, "is-creative", this.isGoods);
    const list = this.isGoods ? this.goods : this.book;
    this.frame.replaceChildren(
      h("header", null, h("h2", null, title),
        this.hasBook && !this.isGoods ? h("button", { class: "oc-booktoggle", type: "button", "aria-pressed": String(this.bookOpen), "aria-label": t(this.bookOpen ? "book.shut" : "book.open"), title: t(this.bookOpen ? "book.shut" : "book.open"), on: { click: () => this.toggleBook() } }, icon("book", 24)) : null,
        h("button", { class: "oc-close", type: "button", "aria-label": t("common.close"), on: { click: () => ui.close() } }, key ? h("span", { class: "oc-cap" }, key) : null, icon("close", 24))),
      ...(this.bookOpen ? [list.el] : []), this.upper(),
      h("div", { class: "oc-lower" }, h("div", { class: "oc-nine" }, range(SLOT.pack, 27).map((n) => this.slot(n, t("pack.slot", { n: n - 8 })))), h("div", { class: "oc-nine is-bar" }, range(SLOT.bar, 9).map((n) => this.slot(n, t("hud.slot", { n: n + 1 }))))),
      this.tray);
    this.el.replaceChildren(this.frame, this.inHand, this.tip);
    if (this.bookOpen) list.render();
    if (this.bookOpen && !this.isGoods && !this.hand.held && ui.state.discovery?.hint === "craft" && this.book.suggest()) this.about = "book";
    this.slots.get(ui.state.slot)?.el.setAttribute("data-first", "");
    this.update();
  }
  private readonly names = new Map<number, string>();
  private slot(n: number, name: string, cls = "", empty: string | null = null): HTMLElement {
    const view = new SlotView((img, item, soon) => this.ui.showIcon(img, item, soon), n, { class: cls, tabindex: "0" }, empty ? h("span", { class: "hollow", style: `--hollow:url("${standInIcon(empty)}")` }) : null);
    this.names.set(n, name); this.slots.set(n, view);
    return view.el;
  }
  private upper(): HTMLElement {
    const grid = (cells: readonly number[], w: number) => h("div", { class: "oc-craft" }, h("h3", null, t("pack.craft")),
      h("div", { class: `oc-grid is-${w}` }, cells.map((n, i) => this.slot(n, t("pack.grid", { n: i + 1 })))), arrow(), this.slot(SLOT.result, t("pack.result"), "is-result"));
    if (this.place === "crafting_table") return h("div", { class: "oc-upper" }, grid(TABLE_CELLS, 3));
    if (this.place === "chest") return h("div", { class: "oc-upper" }, h("div", { class: "oc-nine is-box" }, range(SLOT.box, 27).map((n) => this.slot(n, t("pack.box", { n: n - SLOT.box + 1 })))));
    if (this.place === "furnace") {
      this.flame = h("div", { class: "oc-flame", "aria-hidden": "true" }, flame("back"), flame("go")); this.arrow = arrow();
      return h("div", { class: "oc-upper" }, h("div", { class: "oc-smelt" }, h("div", null, this.slot(FURNACE.input, t("pack.input")), this.flame, this.slot(FURNACE.fuel, t("pack.fuel"), "", "coal")), this.arrow, this.slot(FURNACE.output, t("pack.result"), "is-result")));
    }
    this.canvas = h("canvas", { class: "oc-figure", role: "presentation" });
    return h("div", { class: "oc-upper" }, h("div", { class: "oc-body" },
      h("div", { class: "oc-wear" }, PIECES.map((p, i) => this.slot(SLOT.armor + i, t(`pack.${p}` as TextKey), "", `iron_${p}`))), h("div", { class: "oc-stand" }, this.canvas), h("div", { class: "oc-wear is-off" }, this.slot(SLOT.offhand, t("pack.offhand"), "", "shield"))),
      this.creative ? null : grid(HAND_CELLS, 2));
  }

  // ---- once a frame ----
  update(): void {
    const { ui, hand } = this, now = performance.now(), place: Place = ui.state.open?.station ?? "hands";
    if (this.drawn !== `${place}${ui.state.mode === "workshop"}${ui.layout}${ui.hub.device}`) { if (place !== this.place) { hand.free(); this.guess.clear(); this.book.hide(); } this.render(); return; }
    this.guess.settle(now); hand.sync();
    if (this.bookOpen && !this.isGoods) this.book.update();
    const { at } = this.guess, { held } = hand, parts = held && hand.over.length > 1 ? shares(held, hand.over, hand.one, this.place, at) : null, ghosts = this.bookOpen && !this.isGoods ? this.book.ghost(Math.floor(now / 1100)) : [], touch = ui.hub.device !== "keyboard";
    for (const [n, view] of this.slots) {
      const there = at(n), away = hand.carried && held?.from === n ? held.count : 0, more = parts?.get(n) ?? 0, left = (there?.count ?? 0) - away + more, g = there ? undefined : ghosts.find((x) => x.slot === n);
      view.set(g ? { item: g.item, count: 1 } : left > 0 ? { ...(there ?? { item: held!.item }), count: left } as Stack : null, this.names.get(n)!);
      flag(view.el, "is-ghost", !!g); flag(view.el, "is-missing", !!g && !g.has); flag(view.el, "is-held", !hand.carried && held?.from === n); flag(view.el, "is-over", !!parts?.has(n));
      flag(view.el, "is-open", touch && !!held && held.from !== n && takes(held, n, this.place, at));
      flag(view.el, "is-current", n === ui.state.slot);
    }
    this.carry();
    if (this.flame) { this.flame.style.setProperty("--n", (ui.state.open?.burn ?? 0).toFixed(3)); this.arrow!.style.setProperty("--n", (ui.state.open?.cook ?? 0).toFixed(3)); }
    if (this.canvas?.getClientRects().length) {
      const b = this.canvas.getBoundingClientRect(), look = { worn: wornBy(ui.state), held: ui.state.slots[ui.state.slot]?.item ?? null, offhand: ui.state.slots[SLOT.offhand]?.item ?? null, ...this.eyes(b) };
      if (ui.host.figure) ui.host.figure(this.canvas, look); else drawFigure(this.canvas, look);
    }
    this.words();
  }
  /** What follows the pointer. */
  private carry(): void {
    const { held, carried, over, one } = this.hand, show = !!held && carried;
    this.inHand.hidden = !show;
    const spent = show && over.length > 1 ? [...shares(held, over, one, this.place, this.guess.at).values()].reduce((a, b) => a + b, 0) : 0;
    if (show) {
      if (held.item !== this.inHandItem) { this.inHandItem = held.item; this.ui.showIcon(this.inHandImg, held.item); }
      const n = held.count - spent;
      this.inHandN.textContent = n > 1 ? String(n) : ""; this.inHand.style.visibility = n > 0 ? "" : "hidden";
      this.inHand.style.transform = `translate(${this.pointer.x}px, ${this.pointer.y}px)`;
    }
    const at = !held && this.ui.hub.device === "keyboard" && this.pointer.over !== null ? this.guess.at(this.pointer.over) : null;
    this.tip.hidden = !at;
    if (at) { const b = this.el.getBoundingClientRect(); this.tip.textContent = itemName(at.item); this.tip.style.transform = `translate(${Math.min(this.pointer.x + 14, b.width - this.tip.offsetWidth - 6)}px, ${Math.max(4, this.pointer.y - 34)}px)`; }
  }

  // ---- words at the bottom ----
  private words(): void {
    const { ui, hand, guess } = this, device = ui.hub.device, focus = this.focused, { held } = hand;
    const slot = held && held.from !== LIST ? held.from : this.pointer.over ?? (device === "touch" ? null : focus), stack = held && held.from === LIST ? { item: held.item, count: held.count } : slot === null ? null : guess.at(slot);
    const recipe = this.about === "book" && this.bookOpen && !this.isGoods && !held && !(device === "keyboard" && this.pointer.over !== null && stack) ? this.book.way : null, needs = recipe ? this.book.needs() : [], times = recipe ? this.book.times : 0;
    const noFuel = this.place === "furnace" && !recipe && !stack && (this.book.noFuel || !!guess.at(FURNACE.input)) && !guess.at(FURNACE.fuel) && !(ui.state.open?.burn ?? 0);
    const stamp = [device, this.place, recipe?.id, times, needs.map((n) => n.have).join(), stack?.item, stack?.count, stack?.wear, held?.count, slot, noFuel, this.isGoods, device === "pad" && this.inBook, this.book.ready, this.book.made?.n, this.book.made?.item].join("|");
    if (stamp === this.trayStamp) return;
    this.trayStamp = stamp;
    const picture = (item: string) => { const img = h("img", { alt: "", draggable: false }); ui.showIcon(img, item); return img; };
    const btn = (words: string, run: () => void, main = false, cap = "") => h("button", { type: "button", class: `oc-btn${main ? " is-main" : ""}`, on: { click: () => { run(); this.trayStamp = ""; } } }, cap ? h("span", { class: "oc-cap" }, cap) : null, words);
    const sign = (b: number) => (device === "pad" ? padLabel(b, ui.hub.pad.family) : "");
    if (recipe) {
      const { made } = this.book, done = made?.item === recipe.gives.item ? made : null;
      const { gives } = recipe, ways = this.book.entry!.ways, missing = needs.filter((n) => n.have < n.need);
      this.tray.replaceChildren(picture(gives.item), h("div", { class: "words" }, h("b", { class: done ? "is-made" : "" }, done ? t("pack.made", { n: done.n, item: itemName(gives.item, done.n) }) : gives.count > 1 ? t("pack.count", { n: gives.count, item: itemName(gives.item, gives.count) }) : itemName(gives.item)),
        h("div", { class: `needs${done ? " is-over" : ""}` }, needs.map((n) => h("span", { class: n.have < n.need ? "is-short" : "" }, picture(TAG_PICTURE[n.item] ?? n.item), `${Math.min(n.have, 999)}/${n.need}`, h("span", { class: "oc-sr" }, itemName(n.item)))), this.book.fitsHere ? missing.length ? h("em", null, t(done ? "book.again" : "book.missing", { things: missing.map((n) => itemName(n.item)).join(", ") })) : null : h("em", null, t("book.table")))),
        h("div", { class: "oc-acts" }, ways.length > 1 ? btn(t("book.way", { n: ways.indexOf(recipe) + 1, max: ways.length }), () => this.book.next()) : null, times > 0 ? btn(t("pack.make"), () => this.book.make(false), true, this.book.ready ? sign(0) : sign(3)) : null, times > 1 ? btn(t("pack.makeAll"), () => this.book.make(true), false, sign(2)) : null));
      return;
    }
    const pads = (list: [number, TextKey][]) => h("div", { class: "oc-keys" }, list.map(([b, k]) => h("span", null, h("span", { class: "oc-cap" }, padLabel(b, ui.hub.pad.family)), t(k))));
    const keysNow = device === "pad" ? pads(held ? [[0, "pack.set"], [2, "pack.single"], [6, "pack.throw"], [1, "pack.back"]] : this.inBook && this.place !== "furnace" && !this.isGoods ? [[0, "pack.choose"], [3, "pack.make"], [2, "pack.makeAll"]] : this.inBook ? [[0, "pack.take"]] : [[0, "pack.take"], [2, "pack.half"], [3, "pack.send"], [6, "pack.throw"]]) : null;
    if (stack) {
      const def = itemDef(stack.item), left = leftOf(stack as Stack), whole = held ? held.count === (guess.at(held.from)?.count ?? 0) : false;
      const facts = [left !== null ? t("pack.left", { n: Math.round(left * 100) }) : "", def?.meal ? t("pack.meal", { n: def.meal.food / 2 }) : "", def?.meal?.boost ? t("pack.boost", { boost: t(`boost.${def.meal.boost}`), s: def.meal.seconds }) : "", def?.armor ? t("pack.armor", { n: def.armor.points }) : "", def?.tool && def.tool.damage > 1 ? t("pack.damage", { n: def.tool.damage }) : ""].filter(Boolean);
      const acts = device === "touch" && held && held.from !== LIST ? h("div", { class: "oc-acts" },
        def?.meal && ui.state.mode === "journey" && held.from < SLOT.armor ? btn(t("pack.eat"), () => { ui.host.command({ type: "eat", slot: held.from }); hand.free(); }, true) : null,
        whole && held.count > 1 ? btn(t("pack.half"), () => { hand.free(); hand.half(held.from); }) : null, btn(t("pack.send"), () => hand.across(held.from)), btn(t("pack.throw"), () => hand.throwFrom(null, true))) : null;
      this.tray.replaceChildren(picture(stack.item), h("div", { class: "words" }, h("b", null, held ? t("pack.holding", { n: held.count, item: itemName(held.item, held.count) }) : itemName(stack.item), ...facts.map((f) => h("i", null, f))), h("p", null, itemNote(stack.item))), acts ?? keysNow ?? "");
      return;
    }
    const hint = noFuel ? "book.noFuel" : this.isGoods ? (device === "keyboard" ? "pack.hint.creative" : "pack.hint.creativeTouch") : device === "touch" ? "pack.hint.touch" : "pack.hint.keyboard";
    this.tray.replaceChildren(h("p", { class: "hint" }, device === "pad" && !noFuel ? "" : t(hint)), keysNow ?? "");
  }

  // ---- pointer ----
  private slotFrom(target: EventTarget | null): number | null { const el = (target as Element | null)?.closest?.<HTMLElement>(".oc-slot"); return el && this.el.contains(el) ? Number(el.dataset.slot) : null; }
  private under(e: PointerEvent): Element | null { return document.elementFromPoint(e.clientX, e.clientY); }
  /** Where the figure looks: to the pointer, or straight ahead before there was one. */
  private eyes(b: DOMRect): { lookX: number; lookY: number } { const { x, y } = this.pointer; return x || y ? { lookX: (x - b.left - b.width / 2) / 260, lookY: (b.top + b.height * 0.2 - y) / 260 } : { lookX: 0, lookY: 0 }; }
  private place2d(e: PointerEvent): void { const b = this.el.getBoundingClientRect(); this.pointer.x = e.clientX - b.left; this.pointer.y = e.clientY - b.top; }
  private listen(): void {
    const { el, hand } = this;
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("pointerdown", (e) => {
      if (this.pointer.down) return;
      const slot = this.slotFrom(e.target), other = slot === null && (e.target as Element).closest("button, input, a, .oc-book, .oc-tray");
      this.place2d(e);
      if (other || e.button === 1) return;
      const finger = e.pointerType !== "mouse"; this.pressed = e.timeStamp;
      if (slot !== null) { this.about = "slot"; e.preventDefault(); if (this.typing) (document.activeElement as HTMLElement).blur(); }
      if (!finger) el.setPointerCapture(e.pointerId);
      this.pointer.down = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: null };
      if (!finger) { this.pointer.over = slot; hand.down(slot, e.button === 2, e.shiftKey); return; }
      hand.touch(slot);
      if (slot !== null) { const rest = () => { if (this.pointer.down) this.pointer.down.timer = hand.rest() ? setTimeout(rest, AGAIN) : null; }; this.pointer.down.timer = setTimeout(rest, RESTS); }
    });
    el.addEventListener("pointermove", (e) => {
      const { down } = this.pointer;
      if (down && e.pointerId !== down.id) return;
      this.place2d(e);
      const slot = this.slotFrom(down ? this.under(e) : e.target);
      if (e.pointerType === "mouse") { if (slot !== this.pointer.over) { this.pointer.over = slot; if (slot !== null && this.guess.at(slot)) this.about = "slot"; } if (down) hand.move(slot); return; }
      if (!down) return;
      if (down.timer && Math.hypot(e.clientX - down.x, e.clientY - down.y) > FAR) { clearTimeout(down.timer); down.timer = null; hand.slide(); }
      hand.move(slot);
    });
    const up = (e: PointerEvent, lost: boolean) => {
      const { down } = this.pointer;
      if (!down || e.pointerId !== down.id) return;
      if (down.timer) clearTimeout(down.timer);
      this.pointer.down = null; this.pressed = e.timeStamp;
      const target = this.under(e), slot = this.slotFrom(target);
      if (lost) hand.cancel();
      else if (e.pointerType === "mouse") hand.up(slot, !this.frame.contains(target));
      else hand.lifted(slot);
    };
    el.addEventListener("pointerup", (e) => up(e, false)); el.addEventListener("pointercancel", (e) => up(e, true));
    el.addEventListener("pointerleave", () => { if (!this.pointer.down) this.pointer.over = null; });
    // Keys and screen readers press without a pointer.
    el.addEventListener("click", (e) => { const slot = this.slotFrom(e.target); if (slot !== null && e.detail === 0) { this.about = "slot"; hand.accept(slot); } });
  }

  // ---- keys and controllers ----
  private get focused(): number | null { return this.slotFrom(document.activeElement); }
  private get typing(): boolean { return document.activeElement instanceof HTMLInputElement && this.el.contains(document.activeElement); }
  private get inBook(): boolean { return this.book.el.contains(document.activeElement) || this.goods.el.contains(document.activeElement); }
  /** Keys that mean something only here. True when one was used. */
  key(e: KeyboardEvent): boolean {
    if (this.typing || e.metaKey || e.altKey) return false;
    const slot = this.pointer.over ?? this.focused, digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    const entry = this.pointer.over === null ? (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".is-goods .oc-entry") : null;
    if (digit) { if (!e.repeat) { if (entry) this.ui.host.command({ type: "take", item: entry.dataset.item!, count: itemDef(entry.dataset.item!)!.stack, to: Number(digit[1]) - 1 }); else this.hand.digit(slot, Number(digit[1]) - 1); } return true; }
    if (this.ui.hub.keys.actionFor(e.code) === "drop") { this.hand.throwFrom(slot, e.shiftKey || e.ctrlKey); return true; }
    if (this.ui.hub.keys.actionFor(e.code) === "offhand") { if (!e.repeat) this.hand.digit(slot, SLOT.offhand); return true; }
    if (this.focused === null) return false;
    if (e.code === "Space") { if (!e.repeat) this.hand.half(this.focused); return true; }
    if (e.code === "Enter" && e.shiftKey) { if (!e.repeat) this.hand.across(this.focused); return true; }
    return false;
  }
  nav(nav: Nav): boolean {
    const slot = this.focused, { hand } = this, list = this.isGoods ? this.goods : this.book;
    if (nav === "back") { if (!hand.held) return false; hand.free(); this.ui.cue("drop"); return true; }
    if (nav === "tabPrev" || nav === "tabNext") {
      if (!this.hasBook) return true;
      if (this.inBook) { list.turn(nav === "tabNext" ? 1 : -1); list.focus(); } else { if (!this.bookOpen) this.toggleBook(); list.focus(); this.ui.cue("move"); }
      return true;
    }
    if (nav === "drop") { hand.throwFrom(slot, !!hand.held); return true; }
    if (slot === null) {
      if (!this.inBook || this.isGoods || this.place === "furnace") return false;
      // The first press chooses a recipe, the second one on the same recipe makes it. The other two buttons need no choice before them.
      if (nav === "accept" && this.book.ready) { this.book.make(false); this.trayStamp = ""; return true; }
      if ((nav === "send" || nav === "extra") && (document.activeElement as HTMLElement).matches(".oc-entry")) { if (!this.book.ready) (document.activeElement as HTMLElement).click(); this.book.make(nav === "extra"); this.trayStamp = ""; return true; }
      return false;
    }
    this.about = "slot";
    if (nav === "accept") { hand.accept(slot); return true; }
    if (nav === "extra") { hand.half(slot); return true; }
    if (nav === "send") { hand.across(slot); return true; }
    return false;
  }

  /** Something was made, here or by hand in the grid. */
  crafted(item: string, count: number): void { this.book.crafted(item, count); }
  toggleBook(on = !this.bookOpen): void {
    const inBook = this.inBook;
    this.wantsBook = on; this.about = "slot"; this.book.drop();
    this.ui.cue(on ? "open" : "close"); this.render();
    if (inBook) this.frame.querySelector<HTMLElement>(".oc-booktoggle")?.focus({ preventScroll: true });
  }
  repaint(): void { for (const s of this.slots.values()) s.repaint(); this.book.repaint(); this.goods.repaint(); this.inHandItem = null; this.trayStamp = ""; }
  hide(): void { if (this.pointer.down?.timer) clearTimeout(this.pointer.down.timer); this.pointer.down = null; this.pointer.over = null; this.hand.free(); this.guess.clear(); this.book.hide(); this.goods.hide(); this.about = "slot"; }
}

/** A tag has no picture of its own; it borrows that of its everyday member. */
const TAG_PICTURE: Record<string, string> = { any_log: "oak_log", any_planks: "oak_planks", any_wool: "white_wool", any_coal: "coal", any_rough_stone: "cobblestone" };
const arrow = (): HTMLElement => h("div", { class: "oc-arrow", "aria-hidden": "true" }, h("i"));
/** A flame of ours, drawn twice: with a soft edge, and in dots for the Pixel look. `#` is the flame, `o` its bright heart. */
const FLAME = [".....#.....", ".....##....", "....###....", "....####...", ".#..####...", ".##.#####..", ".###.#####.", "#####o#####", "####oo#####", "####ooo####", ".##oooo###.", ".##ooooo##.", "..#ooooo#.."];
const dotted = (sign: string): string => FLAME.flatMap((row, y) => [...row].map((c, x) => (c === sign || (sign === "#" && c === "o") ? `M${x + 1.5} ${y + 0.5}h1v1h-1Z` : ""))).join("");
const flame = (cls: string): Node => svg("svg", { viewBox: "0 0 14 14", class: cls },
  svg("path", { class: "soft", d: "M7 .5C7.600 3.200 11.800 5 11.800 9.100c0 2.700-2.100 4.400-4.800 4.400S2.200 11.800 2.200 9.100C2.200 7.300 3 6 3.800 5c.4 1 .9 1.500 1.500 1.700C5 4.500 5.600 2.200 7 .5Z" }), svg("path", { class: "soft heart", d: "M7 7.800c1 1 2.100 2 2.100 3.400a2.100 2.100 0 0 1-4.200 0C4.900 9.800 6 8.800 7 7.800Z" }),
  svg("path", { class: "dots", "shape-rendering": "crispEdges", d: dotted("#") }), svg("path", { class: "dots heart", "shape-rendering": "crispEdges", d: dotted("o") })) as unknown as Node;

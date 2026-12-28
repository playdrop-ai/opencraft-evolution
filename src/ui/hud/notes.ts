import type { StyleId } from "../../contract";
import { icon } from "../icons";
import { flag, h } from "../dom";
import { itemName, language, t } from "../text";
import type { ShowIcon } from "../pictures";

/** Words that are asked for again when the language changes. A plain text stays as it is. */
export type Words = string | (() => string);
export const read = (w: Words): string => (typeof w === "string" ? w : w());
interface Note { el: HTMLElement; text: HTMLElement; img: HTMLImageElement | null; key: string; item: string | null; count: number; until: number; words: (n: number) => string }
/** So many hang there at once. Upright they stand over the middle of the picture, so there only the newest two stay. */
const MAX = 4, TALL = 2;
/** What one find brings is named after the thing that helps most: "Wooden pickaxe +12", not "Bowl +12". */
const HELPS = [/^crafting_table$/, /_pickaxe$/, /^furnace$/, /^torch$/, /^bed$/, /_axe$/, /_sword$/, /_shovel$/, /^shield$/, /^bow$/, /_(helmet|chestplate|leggings|boots)$/, /^chest$/, /_(door|ladder)$|^ladder$/];
const help = (item: string): number => { const i = HELPS.findIndex((r) => r.test(item)); return i < 0 ? HELPS.length : i; };

/** Pickups gather on one label while they keep coming, so digging a wall does not fill the screen. */
export class Notes {
  readonly el = h("div", { class: "oc-notes", role: "log", "aria-live": "polite" });
  readonly call = h("div", { class: "oc-call", role: "status" });
  private format: Intl.NumberFormat | null = null;
  private loading: { look: StyleId; percent: number; el: HTMLElement; label: HTMLElement; value: HTMLElement } | null = null;
  private notes: Note[] = [];
  private callUntil = 0; private called: Words = "";
  /** Counts up whenever the labels take another place on the screen. */
  moves = 0;
  /** The phone is held upright. */
  tall = false;
  constructor(private readonly show: ShowIcon) {}

  pickup(item: string, count: number, now: number): void { this.push(`pick:${item}`, item, count, now, (n) => t("hud.pickup", { n, item: itemName(item, n) })); }
  /** A tool or a piece of armor broke in use. */
  broke(item: string, now: number): void { this.push(`broke:${item}`, item, 1, now, () => t("hud.broke", { item: itemName(item) }), "is-broke", 3600); }
  crafted(item: string, count: number, now: number): void { this.push(`make:${item}`, item, count, now, (n) => t("hud.crafted", { n, item: itemName(item, n) })); }
  /** One find often brings several recipes at once. They share one label, or they would hang over the middle of a phone. */
  recipe(found: string, now: number): void {
    const old = this.notes.find((n) => n.key === "recipe" && now < n.until)?.item, item = old && help(old) <= help(found) ? old : found;
    this.push("recipe", item, 1, now, (n) => t("hud.recipe", { item: itemName(item) }) + (n > 1 ? ` +${n - 1}` : ""), "is-recipe", 3600);
  }
  /** Words, such as a friend who comes or goes. They are the only notes that also show while a page is open. */
  say(text: Words, now: number): void { this.push(`say:${read(text)}`, null, 1, now, () => read(text), "is-word", 4200); }

  /** One meter follows the last choice. It disappears with the request, even
   * when another style is still loading in the background. */
  preparing(look: StyleId | null, progress = 0): void {
    if (!look) {
      if (this.loading) { this.loading.el.remove(); this.loading = null; this.moves++; }
      return;
    }
    const percent = Math.min(99, Math.max(0, Math.round(progress * 100)));
    if (!this.loading) {
      const label = h("strong"), value = h("span");
      const el = h("div", { class: "oc-note is-warming", role: "progressbar", "aria-live": "off" }, icon("looks", 16), label, value);
      this.el.prepend(el); this.moves++;
      this.loading = { look, percent: -1, el, label, value };
    }
    const meter = this.loading;
    if (meter.look === look && meter.percent === percent) return;
    if (meter.look !== look) this.moves++;
    meter.look = look; meter.percent = percent;
    meter.label.textContent = t(`looks.${look}`);
    this.format ??= new Intl.NumberFormat(language(), { style: "percent" });
    meter.value.textContent = this.format.format(percent / 100);
    meter.el.setAttribute("aria-valuetext", t("looks.warming", { n: percent }));
    meter.el.setAttribute("aria-label", meter.label.textContent);
    meter.el.setAttribute("aria-valuenow", String(percent));
    meter.el.style.setProperty("--loaded", percent + "%");
  }

  /** One large line in the upper middle, for dusk and Waylamps. */
  announce(text: Words, now: number, ms = 3200): void { this.called = text; this.call.textContent = read(text); this.callUntil = now + ms; }

  /** Another language, while something still hangs there. */
  relabel(): void {
    for (const n of this.notes) n.text.textContent = n.words(n.count);
    this.format = null;
    if (this.loading) this.loading.percent = -1;
    this.call.textContent = read(this.called);
    this.moves++;
  }

  update(now: number): void {
    flag(this.call, "is-on", now < this.callUntil);
    for (const n of this.notes) if (now > n.until) n.el.classList.add("is-out");
    const gone = this.notes.filter((n) => now > n.until + 260);
    if (gone.length) { for (const n of gone) n.el.remove(); this.notes = this.notes.filter((n) => !gone.includes(n)); this.moves++; }
  }
  /** Pictures follow the look. */
  repaint(): void { for (const n of this.notes) if (n.img) this.show(n.img, n.item); }
  clear(): void { this.preparing(null); this.moves++; for (const n of this.notes) n.el.remove(); this.notes = []; this.callUntil = 0; flag(this.call, "is-on", false); }

  private push(key: string, item: string | null, count: number, now: number, words: (n: number) => string, kind = "", stay = 2400): void {
    const same = this.notes.find((n) => n.key === key && now < n.until);
    if (same) {
      same.count += count; same.words = words; same.text.textContent = words(same.count); same.until = now + stay;
      if (item && item !== same.item) { same.item = item; this.show(same.img!, item); }
      return;
    }
    const text = h("span", null, words(count)), img = item ? h("img", { alt: "" }) : null;
    if (img) this.show(img, item);
    const el = h("div", { class: kind ? `oc-note ${kind}` : "oc-note" }, img, text);
    if (this.loading) this.loading.el.after(el); else this.el.prepend(el);
    this.moves++;
    this.notes.push({ el, text, img, key, item, count, until: now + stay, words });
    while (this.notes.length > (this.tall ? TALL : MAX)) this.notes.shift()!.el.remove();
  }
}

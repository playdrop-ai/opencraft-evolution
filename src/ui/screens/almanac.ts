import { flag, h } from "../dom";
import { icon } from "../icons";
import type { AlmanacView } from "../model";
import { t, tMaybe } from "../text";
import { makerTitle } from "../words";
import type { Page, UiContext } from "./screen";

/**
 * What the Shelf remembers of its maker: the goal of the moment in full, what they are called by now, and the deeds nobody
 * asks for. Nothing here can be pressed and nothing calls for attention.
 */
export class AlmanacPage implements Page {
  readonly el = h("div", { class: "oc-almanac oc-scroll", tabindex: "0", "data-first": "" });
  private rows = new Map<string, { el: HTMLElement; count: HTMLElement; bar: HTMLElement }>();
  private stamp = "";
  private readonly head = h("p", { class: "oc-muted" });
  private readonly now = h("section", { class: "now" });
  private time = 0;
  constructor(private readonly ui: UiContext) {}

  render(): void {
    this.rows.clear();
    for (const e of inOrder(this.read())) {
      const count = h("span", { class: "count" }), bar = h("i", null);
      const el = h("li", null, h("span", { class: "knot", "aria-hidden": "true" }, icon("check", 18)), h("b", null, tMaybe(`almanac.${e.id}`, e.title)), count, h("p", null, tMaybe(`almanac.${e.id}.hint`, e.hint)), h("span", { class: "thread", "aria-hidden": "true" }, bar));
      this.rows.set(e.id, { el, count, bar });
    }
    this.el.replaceChildren(this.now, h("header", null, this.head, h("p", { class: "oc-muted" }, t("almanac.note"))), h("ul", null, [...this.rows.values()].map((r) => r.el)));
    this.stamp = ""; this.time = -Infinity; this.update();
  }

  /** Counting is cheap, but nobody needs it sixty times a second. */
  update(): void {
    const at = performance.now();
    if (at - this.time < 500) return;
    this.time = at;
    const list = this.read();
    // In a shared world the page can be open before the room has said what it remembers.
    if (new Set(list.map((e) => e.id)).size !== this.rows.size || list.some((e) => !this.rows.has(e.id))) { this.render(); return; }
    const goal = this.ui.state.goal, title = makerTitle(this.ui.state.title), stamp = `${goal?.id}/${goal?.done}/${title}/${list.map((e) => e.have).join()}`;
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.head.textContent = `${title ? `${title}. ` : ""}${t("almanac.count", { n: list.filter((e) => e.done).length, max: list.length })}`;
    this.now.hidden = !goal;
    if (goal) this.now.replaceChildren(h("h3", null, t("almanac.now")), h("b", null, tMaybe(`goal.${goal.id}`, goal.title), goal.need && goal.need > 1 ? h("span", { class: "count" }, ` ${Math.min(goal.done ?? 0, goal.need)}/${goal.need}`) : null), h("p", null, tMaybe(`goal.${goal.id}.hint`, goal.hint ?? "")));
    for (const e of list) {
      const r = this.rows.get(e.id)!;
      flag(r.el, "is-done", e.done); flag(r.el, "is-begun", !e.done && e.have > 0);
      r.count.textContent = e.done ? t("almanac.done") : e.need > 1 ? t("almanac.far", { have: e.have, need: e.need }) : "";
      r.bar.style.width = `${Math.round((e.have / Math.max(1, e.need)) * 100)}%`;
    }
  }
  private read(): readonly AlmanacView[] { return this.ui.host.almanac?.() ?? []; }
}
/** What is under way first, the furthest along at the top, then what nobody has begun, then what is done. It keeps this order while the page is open. */
export function inOrder(list: readonly AlmanacView[]): AlmanacView[] {
  const rank = (e: AlmanacView) => (e.done ? -1 : e.have / Math.max(1, e.need));
  return list.map((e, i) => [e, i] as const).sort((a, b) => rank(b[0]) - rank(a[0]) || a[1] - b[1]).map(([e]) => e);
}

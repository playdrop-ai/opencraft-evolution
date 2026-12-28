import { h } from "../dom";
import type { Question } from "../model";
import { t } from "../text";

/** The second question: a small page over whatever is open. The safe answer has the focus, and Back gives it too. */
export class AskSheet {
  readonly el: HTMLElement;
  /** It may open under a key or a finger that is already down, so only a press that began on it counts. */
  private armed = false;
  constructor(q: Question, private readonly answer: (yes: boolean) => void) {
    const press = (yes: boolean) => (e: Event) => { if (this.armed || !e.isTrusted) this.answer(yes); };
    const preferNo = q.no !== null && (q.danger || q.focusDialog);
    const keydown = (e: KeyboardEvent) => {
      // Arrows held to look around bubble to the menu navigator even after the mode changes.
      if (q.focusDialog && e.repeat) { e.preventDefault(); e.stopPropagation(); return; }
      if (e.repeat && !this.armed) e.preventDefault(); else this.armed = true;
    };
    const no = q.no === null ? null : h("button", { class: "oc-btn", type: "button", ...(preferNo ? { "data-first": "" } : {}), on: { click: press(false) } }, q.no ?? t("common.back"));
    const yes = h("button", { class: `oc-btn ${q.danger ? "is-danger" : "is-main"}`, type: "button", ...(preferNo ? {} : { "data-first": "" }), on: { click: press(true) } }, q.yes);
    this.el = h("div", { class: "oc-ask", role: "alertdialog", "aria-modal": "true", "aria-label": q.title, on: { pointerdown: () => { this.armed = true; }, keydown } },
      h("div", { class: "oc-patch" }, h("h2", null, q.title), h("p", null, q.text), h("div", { class: "answers" }, q.danger ? [no, yes] : [yes, no])));
  }
}

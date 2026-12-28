import { h } from "../dom";
import { icon } from "../icons";
import type { GameMode, NewWorldChoice } from "../model";
import { language, t, type TextKey } from "../text";
import { suggestName } from "../words";

interface FormOptions {
  taken: readonly string[];
  name?: string;
  mode?: GameMode;
  seed?: string;
  start: string;
  note?: string;
  run: (choice: NewWorldChoice) => void;
  cue: () => void;
}

/** Keep the live form on refresh. A translation may replace its labels but never the player's input. */
export class KeptForm {
  private el: HTMLElement | null = null;
  private tongue = "";
  get(options: FormOptions): HTMLElement {
    if (this.el && this.tongue === language()) return this.el;
    if (this.el) {
      const [name, seed] = this.el.querySelectorAll("input");
      const mode = this.el.querySelector('.is-workshop[aria-checked="true"]') ? "workshop" : "journey";
      options = { ...options, name: name.value === name.defaultValue ? undefined : name.value, seed: seed.value, mode };
    }
    this.tongue = language();
    return this.el = newWorldForm(options);
  }
  drop(): void { this.el = null; }
}

/** Name, kind and seed of a world to come. The world list and the friends page use the same one. */
function newWorldForm(o: FormOptions): HTMLElement {
  let mode: GameMode = o.mode ?? "journey";
  const name = h("input", { class: "oc-field", type: "text", maxlength: "32", autocomplete: "off", spellcheck: "false", enterkeyhint: "done", "aria-label": t("worlds.name"), value: suggestName(o.taken) });
  if (o.name !== undefined) name.value = o.name;
  const seed = h("input", { class: "oc-field", type: "text", maxlength: "24", autocomplete: "off", spellcheck: "false", enterkeyhint: "done", placeholder: t("title.seed"), "aria-label": t("title.seed"), value: o.seed ?? "" });
  const kinds = h("div", { class: "oc-kinds", role: "radiogroup", "aria-label": t("worlds.kind") }, (["journey", "workshop"] as const).map((id) => h("button", {
    type: "button", class: `oc-kind is-${id}`, role: "radio", "aria-checked": String(id === mode),
    on: { click: (e: Event) => { mode = id; for (const c of kinds.children) c.setAttribute("aria-checked", String(c === e.currentTarget)); o.cue(); } },
  }, icon(id === "journey" ? "pick" : "wall", 28), h("b", null, t(`title.${id}`)), h("span", null, t(`title.${id}.note` as TextKey)))));
  const start = () => o.run({ name: name.value.trim(), seed: seed.value.trim() || null, mode });
  return h("form", { class: "oc-newworld", on: { submit: (e: Event) => { e.preventDefault(); start(); } } },
    o.note ? h("p", { class: "oc-muted" }, o.note) : null, kinds,
    h("div", { class: "oc-fieldrow" }, name, h("button", { class: "oc-btn", type: "button", "aria-label": t("worlds.another"), title: t("worlds.another"), on: { click: () => { name.value = suggestName([...o.taken, name.value]); o.cue(); } } }, icon("shuffle", 22))),
    seed, h("button", { class: "oc-btn is-main", type: "submit", "data-first": "" }, icon("play", 20), o.start));
}

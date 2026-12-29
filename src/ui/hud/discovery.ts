import type { StyleId } from "../../contract";
import type { InputHub } from "../../input/hub";
import { flag, h } from "../dom";
import type { DiscoveryView } from "../model";
import { lookMiniature } from "../screens/looks";
import { language, t } from "../text";
import { icon } from "../icons";
import { mouse } from "./hands";

/** The preview is the same camera in the actual next renderer. No download or
 * extra rendering for an offer. Rebuild only when the lesson or its key changes. */
export class DiscoveryCard {
  readonly el: HTMLButtonElement;
  private last = "";

  private celebrated: StyleId | null = null;

  constructor(open: () => void, private readonly celebrate: () => void) {
    this.el = h("button", { type: "button", class: "oc-goal oc-discover", tabindex: "-1",
      hidden: true, "aria-live": "polite", "aria-atomic": "true", on: { click: open } });
  }

  get up(): boolean { return !this.el.hidden; }

  update(d: DiscoveryView | undefined, hub: InputHub, current: StyleId): boolean {
    if (!d) {
      if (!this.up) return false;
      this.last = ""; this.el.hidden = true;
      return true;
    }
    const binding = d.ready ? "looks" : d.hint === "craft" ? "book" :
      d.hint === "place" || d.hint === "build" ? "place" :
      d.hint === "break" || d.hint === "collect" ? "dig" : null;
    const cap = binding ? hub.prompt(binding) : "";
    const code = binding && hub.device === "keyboard" ? hub.keys.codesFor(binding)[0] : "";
    const key = [language(), hub.device, code, cap, current, d.target, d.hint, d.done, d.need].join("/");
    if (key === this.last) return false;
    this.last = key;
    this.el.hidden = false;
    flag(this.el, "is-earned", d.ready);
    const style = t(`looks.${d.target}`);
    const count = !d.ready && d.need > 1 ? h("span", { class: "count", dir: "ltr" }, d.done + "/" + d.need) : null;
    const title = t(d.ready ? "discover.unlocked" : "discover.unlock", { style });
    const action = d.hint === "place" && hub.device === "touch" ? t("discover.tap") : t(`discover.${d.hint}`, { style });
    // The same farm from the same camera. Both images are already in the
    // title strip. A short wipe shows what switching does in this world.
    const preview = h("span", { class: "preview" }, lookMiniature(d.target));
    if (d.ready && current !== d.target) {
      preview.append(lookMiniature(current));
      if (this.celebrated !== d.target) { this.celebrated = d.target; this.celebrate(); }
    }
    // Show the actual button to hold. "Click" next to "Hold" sends
    // conflicting instructions on the very first block.
    const hint = code === "Mouse0" || code === "Mouse2"
      ? h("span", { class: "mouse", role: "img", "aria-label": cap, title: cap }, mouse(code === "Mouse0" ? "left" : "right"))
      : cap && h("span", { class: "oc-cap" }, cap);
    this.el.replaceChildren(preview,
      h("span", { class: "task" }, h("b", null, title), count,
        h("span", { class: "action" }, hint, action,
          d.ready && !cap && icon("right", 18))));
    if (!d.ready && d.need > 1) this.el.append(h("span", {
      class: "earned", "aria-hidden": "true", style: "width:" + 100 * d.done / d.need + "%"
    }));
    return true;
  }
}

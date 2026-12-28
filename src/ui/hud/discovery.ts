import type { InputHub } from "../../input/hub";
import { flag, h } from "../dom";
import type { DiscoveryView } from "../model";
import { lookMiniature } from "../screens/looks";
import { language, t } from "../text";

/** The preview is the same camera in the actual next renderer. No download or
 * extra rendering for an offer. Rebuild only when the lesson or its key changes. */
export class DiscoveryCard {
  readonly el: HTMLButtonElement;
  private last = "";

  constructor(open: () => void) {
    this.el = h("button", { type: "button", class: "oc-goal oc-discover", tabindex: "-1",
      hidden: true, "aria-live": "polite", "aria-atomic": "true", on: { click: open } });
  }

  get up(): boolean { return !this.el.hidden; }

  update(d: DiscoveryView | undefined, hub: InputHub): boolean {
    if (!d) {
      if (!this.up) return false;
      this.last = ""; this.el.hidden = true;
      return true;
    }
    const cap = d.ready ? hub.prompt("looks") : d.hint === "craft" ? hub.prompt("book") :
      d.hint === "place" || d.hint === "build" ? hub.prompt("place") :
      d.hint === "collect" ? hub.prompt("dig") : "";
    const key = [language(), hub.device, cap, d.target, d.hint, d.done, d.need].join("/");
    if (key === this.last) return false;
    this.last = key;
    this.el.hidden = false;
    flag(this.el, "is-earned", d.ready);
    const style = t(`looks.${d.target}`);
    const count = !d.ready && d.need > 1 ? h("span", { class: "count", dir: "ltr" }, d.done + "/" + d.need) : null;
    const title = t(d.ready ? "discover.unlocked" : "discover.unlock", { style });
    const action = d.hint === "place" && hub.device === "touch" ? t("discover.tap") : t(`discover.${d.hint}`, { style });
    this.el.replaceChildren(lookMiniature(d.target),
      h("span", { class: "task" }, h("b", null, title), count,
        h("span", { class: "action" }, cap && h("span", { class: "oc-cap" }, cap), action)));
    if (!d.ready && d.need > 1) this.el.append(h("span", {
      class: "earned", "aria-hidden": "true", style: "width:" + 100 * d.done / d.need + "%"
    }));
    return true;
  }
}

import { h } from "../dom";
import type { HudState } from "../model";
import { t } from "../text";

/** In bed: the evening goes out of the eyes, and one button leads back out. In a shared world the night waits for everybody. */
export class Sleep {
  readonly el: HTMLElement;
  private readonly title = h("b"); private readonly note = h("small"); private readonly up: HTMLButtonElement;
  private online: boolean | null = null;
  constructor(up: () => void) {
    this.up = h("button", { type: "button", class: "oc-btn", tabindex: "-1", on: { click: up } });
    this.el = h("div", { class: "oc-sleep", role: "status" }, h("div", null, this.title, this.note, this.up));
  }
  update(s: Pick<HudState, "resting" | "online">): void {
    if (!s.resting || s.online === this.online) return;
    this.online = s.online; this.title.textContent = t("hud.sleep"); this.note.textContent = s.online ? t("hud.sleep.wait") : ""; this.up.textContent = t("hud.getUp");
  }
  relabel(): void { this.online = null; }
}

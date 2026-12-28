import { data, flag, h } from "../dom";
import type { HudState } from "../model";
import { t } from "../text";
import { bubbles, fills, type Sign } from "./signs";

/** A row of ten signs. Only those that changed are touched. */
class Row {
  readonly el: HTMLElement;
  private readonly signs: HTMLElement[];
  private shown = "";
  constructor(sign: Sign) {
    this.signs = Array.from({ length: 10 }, (_, i) => h("i", { "data-n": "0", style: `--i:${i}` }));
    this.el = h("div", { class: `oc-signs is-${sign}`, role: "img" }, this.signs);
  }
  /** Returns true when the picture changed. */
  set(fill: readonly number[], label: string): boolean {
    const now = fill.join("");
    if (now === this.shown) return false;
    this.shown = now;
    fill.forEach((n, i) => data(this.signs[i], "n", String(n)));
    this.el.setAttribute("aria-label", label);
    return true;
  }
}

/**
 * Hearts over the left half of the bar and loaves over its right half, armor above the hearts when some is worn, bubbles above
 * the loaves under water. In Creative there is nothing to count, so nothing stands there.
 */
export class Vitals {
  readonly el: HTMLElement;
  private readonly heart = new Row("heart"); private readonly food = new Row("food");
  private readonly armor = new Row("armor"); private readonly air = new Row("air");
  private last = Infinity; private hitUntil = 0; private lost = Infinity; private burst = 0;

  constructor() { this.el = h("div", { class: "oc-vitals" }, this.armor.el, this.air.el, this.heart.el, this.food.el); }

  /** Returns true when a row came or went, because then whatever stands above has to move. */
  update(s: HudState, now: number): boolean {
    const survival = s.mode === "journey", rows = this.rows;
    this.el.hidden = !survival;
    if (!survival) return this.changed(rows);
    if (s.health < this.last - 0.01) this.hitUntil = now + 420;
    this.last = s.health;
    this.heart.set(fills(s.health), t("hud.health", { n: Math.ceil(s.health) / 2, max: 10 }));
    this.food.set(fills(s.food), t("hud.food", { n: Math.ceil(s.food) / 2, max: 10 }));
    this.armor.set(fills(s.armor), t("hud.armor", { n: Math.ceil(s.armor) / 2, max: 10 }));
    this.armor.el.hidden = !(s.armor > 0);
    const air = bubbles(s.air), under = s.air < 0.999;
    // A bubble that goes swells for a moment, so that the eye notices it.
    if (air < this.lost && under) this.burst = now + 160;
    this.lost = air;
    this.air.set(Array.from({ length: 10 }, (_, i) => (i < air || (i === air && now < this.burst) ? 2 : 0)), t("hud.air", { n: air, max: 10 }));
    this.air.el.hidden = !under;
    flag(this.heart.el, "is-low", s.health > 0 && s.health <= 4); flag(this.heart.el, "is-hit", now < this.hitUntil);
    flag(this.heart.el, "is-mending", s.boosts.some((b) => b.kind === "mend"));
    flag(this.food.el, "is-low", s.food <= 4);
    return this.changed(rows);
  }
  private get rows(): string { return `${this.el.hidden}${this.armor.el.hidden}${this.air.el.hidden}`; }
  private changed(was: string): boolean { return was !== this.rows; }
}

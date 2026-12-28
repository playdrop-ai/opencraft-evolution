import { DAY_TICKS, TICK_HZ } from "../../contract";
import { Text, flag, h } from "../dom";
import type { HudState } from "../model";
import { tMaybe } from "../text";
import { read, type Words } from "./notes";

/** Whole minutes until the sun is up, from the phase of the day. */
export const untilMorning = (phase: number): number => Math.max(1, Math.round((1 - phase) * DAY_TICKS / TICK_HZ / 60));

/**
 * What the game says for a moment, in one line above the bar, where a film has its words. So a notice never stands where
 * the goal stands, and the lamp in the distance stays in sight.
 */
export class Line {
  readonly el = h("div", { class: "oc-said", role: "status" });
  private readonly words = new Text(h("span", null));
  private own: Words = ""; private until = 0;
  /** Something is being said. */
  up = false;
  constructor() { this.el.append(this.words.el); }

  /** An answer to what the hands just tried. It goes before a notice, because it is what the player waits for. */
  tell(text: Words, now: number, ms = 3600): void { this.own = text; this.until = now + ms; }
  hush(): void { this.until = 0; }

  /** `morning` are the minutes until the sun is up, for the lines that speak of it. Returns true when the line came, went or changed its words. */
  update(said: HudState["said"], now: number, morning = 0): boolean {
    const own = now < this.until, text = own ? read(this.own) : said ? tMaybe(`goal.${said.id}`, said.text).replace("{n}", String(morning)) : "", was = this.up;
    this.up = text !== "";
    const news = this.up !== was || (this.up && text !== this.shown);
    // The words stay while the line fades, so that it does not shrink before it is gone.
    if (text) { this.shown = text; this.words.set(text); }
    flag(this.el, "is-on", this.up); flag(this.el, "is-answer", own);
    return news;
  }
  private shown = "";

  /** The ground under it is as wide as the words. Left to itself it keeps the full width when a line breaks, with empty ends. */
  fit(): void {
    this.el.style.width = "";
    const range = document.createRange(), pad = getComputedStyle(this.el);
    range.selectNodeContents(this.words.el);
    this.el.style.width = `${Math.ceil(range.getBoundingClientRect().width + parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight) + parseFloat(pad.borderLeftWidth) * 2) + 1}px`;
  }
}

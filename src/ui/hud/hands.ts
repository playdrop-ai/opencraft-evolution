import type { Action } from "../../input/actions";
import type { InputHub } from "../../input/hub";
import { keyLabel } from "../../input/prompts";
import { flag, h, svg } from "../dom";
import { icon } from "../icons";
import type { Lesson } from "../model";
import { t } from "../text";

/** How long a finished tag shows its check before it goes. */
const FALL = 620;
/** The marks slide off a block and onto the next while somebody looks round. The words wait that long before they ask for a block again. */
const LOST = 600;
interface Tag { lesson: Lesson; el: HTMLElement; gone: number }

/**
 * What the hands have still to find out: small tags above the bar, each with a picture of the thing in the
 * player's hands. There is nothing to press or to close. A tag falls when its deed is done, and only then the next one comes.
 */
export class Hands {
  readonly el = h("div", { class: "oc-hands", role: "note" });
  private tags: Tag[] = [];
  private drawn = "";
  /** The marks are on something the hands can reach, and when they last were. */
  private near = false; private nearAt = -Infinity;
  constructor(private readonly hub: InputHub) {}

  /** `most` is what the screen has room for, `near` whether the marks are on something in reach. Returns true when a tag came, went or changed its words. */
  update(lessons: readonly Lesson[] | undefined, most: number, now: number, near = true, later: readonly Lesson[] = []): boolean {
    const was = this.tags.map((tag) => tag.lesson).join(), told = this.near;
    if (near) this.nearAt = now;
    this.near = now - this.nearAt < LOST;
    this.hang(lessons, most, now, later);
    const dig = told !== this.near && this.tags.find((tag) => tag.lesson === "dig" && !tag.gone);
    if (dig) this.say(dig.el, "dig");
    return !!dig || was !== this.tags.map((tag) => tag.lesson).join();
  }
  private hang(lessons: readonly Lesson[] | undefined, most: number, now: number, later: readonly Lesson[]): void {
    const n = Math.min(most, lessons?.length ?? 0), device = this.hub.device;
    if (device !== this.drawn) { this.drawn = device; this.clear(); }
    if (!n && !this.tags.length) return;
    for (let i = this.tags.length - 1; i >= 0; i--) {
      const tag = this.tags[i], there = !!lessons && lessons.includes(tag.lesson);
      if (tag.gone) { if (now >= tag.gone) { tag.el.remove(); this.tags.splice(i, 1); } }
      else if (!there && lessons && later.includes(tag.lesson)) { tag.el.remove(); this.tags.splice(i, 1); }
      else if (!there) { tag.gone = now + FALL; tag.el.classList.add("is-done"); }
    }
    // The row stays still while one falls, or the others would slide away under the eyes.
    if (!this.tags.some((tag) => tag.gone)) for (let i = 0; i < n && this.tags.length < most; i++) {
      const lesson = lessons![i];
      if (this.tags.some((tag) => tag.lesson === lesson)) continue;
      const el = this.draw(lesson), before = this.tags.find((tag) => lessons!.indexOf(tag.lesson) > i);
      this.el.insertBefore(el, before?.el ?? null);
      this.tags.splice(before ? this.tags.indexOf(before) : this.tags.length, 0, { lesson, el, gone: 0 });
    }
    while (this.tags.length > most) this.tags.pop()!.el.remove();
    flag(this.el, "is-on", this.tags.length > 0);
  }

  /** The language, the keys or the hand that holds the phone changed. */
  clear(): void { for (const tag of this.tags) tag.el.remove(); this.tags = []; flag(this.el, "is-on", false); }

  private draw(lesson: Lesson): HTMLElement {
    const el = h("div", { class: "oc-handtag", "data-lesson": lesson }, h("span", { class: "pic", "aria-hidden": "true" }, this.picture(lesson)), h("span", { class: "word" }), h("span", { class: "sewn", "aria-hidden": "true" }, icon("check", 26)));
    this.say(el, lesson);
    return el;
  }
  private say(el: HTMLElement, lesson: Lesson): void {
    const how = this.how(lesson);
    el.querySelector(".word")!.replaceChildren(h("b", null, t(`hand.${lesson}`)), ...how.split("\n").filter(Boolean).flatMap((line) => [" ", h("small", null, line)]));
  }
  /** The small words below the deed. What takes more than two or three of them stands in two lines, or the row would leave a phone held upright. */
  private how(lesson: Lesson): string {
    const { device, feel } = this.hub;
    // Keys and sticks dig where the marks are, and at the first look round nothing is in reach. So the way there comes before the deed. A finger digs the block it lies on.
    if (device !== "touch") return lesson === "dig" && !this.near ? t("hand.aim") : "";
    return lesson === "walk" ? t(feel.leftHanded ? "hand.right" : "hand.left") : lesson === "look" ? t(feel.leftHanded ? "hand.left" : "hand.right") : lesson === "dig" ? t("hand.hold") : lesson === "place" ? t("hand.tap") : "";
  }

  private picture(lesson: Lesson): (Node | string)[] {
    const { device, keys } = this.hub;
    if (device === "touch") return [lesson === "jump" || lesson === "fly" ? h("span", { class: "thumb" }, icon(lesson, 24)) : lesson === "pack" ? icon("pack", 30) : finger(lesson)];
    if (device === "pad") return [lesson === "walk" || lesson === "look" ? stick(lesson === "walk" ? "L" : "R") : h("span", { class: "oc-cap" }, this.hub.prompt(lesson))];
    if (lesson === "walk") return [h("span", { class: "cross" }, (["forward", "left", "back", "right"] as Action[]).map((a) => h("span", { class: "oc-cap" }, keyLabel(keys.codesFor(a)[0] ?? ""))))];
    if (lesson === "look") return [mouse("move")];
    const code = keys.codesFor(lesson)[0] ?? "";
    return [code === "Mouse0" ? mouse("left") : code === "Mouse2" ? mouse("right") : h("span", { class: "oc-cap" }, keyLabel(code))];
  }
}

const line = (d: string, cls = "l") => svg("path", { d, class: cls });
/** A mouse seen from above, with the button in question filled. */
export function mouse(what: "left" | "right" | "move"): Node {
  const body = "M12 19C12 5 32 5 32 19v9c0 15-20 15-20 0Z";
  return svg("svg", { viewBox: "0 0 44 44", class: `oc-hand is-${what}` },
    ...(what === "move" ? [line("M7 17l-4 5 4 5M37 17l4 5-4 5", "l go")] : [line(what === "left" ? "M22 8.500C15.500 8.500 12 12.500 12 19v1.500h10Z" : "M22 8.500c6.500 0 10 4 10 10.500v1.500H22Z", "fill go")]),
    line(body), line("M12 20.500h20M22 8.500v12")) as unknown as Node;
}
/** A thumb stick from above, leaning. */
function stick(side: "L" | "R"): Node {
  const letter = svg("text", { x: 22, y: 27, class: "letter" });
  letter.textContent = side;
  return svg("svg", { viewBox: "0 0 44 44", class: "oc-hand is-stick" }, svg("circle", { cx: 22, cy: 22, r: 19, class: "l well" }), svg("g", { class: side === "L" ? "go up" : "go side" }, svg("circle", { cx: 22, cy: 22, r: 11, class: "fill" }), letter)) as unknown as Node;
}
/** A hand on glass, its fingertip at 20,14: it pushes a stick, slides, taps, or stays until the ring closes. */
function finger(lesson: Lesson): Node {
  const hand = (cls: string) => svg("g", { class: cls }, line("M16.500 31V15.500a3.500 3.500 0 0 1 7 0V25a3 3 0 0 1 6 .5 3 3 0 0 1 6 1.500V35c0 6-3.500 10-9 10h-3.500c-4 0-6-1.500-8-4.500l-5.500-8c-2-3.500 2-6 4.500-3.500Z", "skin"), line("M29.500 26v4M23.500 25v5", "crease"));
  const parts = lesson === "walk" ? [svg("circle", { cx: 20, cy: 16, r: 14, class: "l well" }), line("M16.500 3.500 20 0l3.500 3.500", "l go"), hand("go up")]
    : lesson === "look" ? [line("M7 10l-5 5 5 5M33 10l5 5-5 5"), hand("go side")]
    : lesson === "dig" ? [svg("circle", { cx: 20, cy: 15, r: 12.500, class: "l well" }), svg("circle", { cx: 20, cy: 15, r: 12.500, class: "l ring", pathLength: 100 }), hand("")]
    : [line("M20 5V0M11.500 8.500 8 5M28.500 8.500 32 5", "l rays"), hand("go tap")];
  return svg("svg", { viewBox: "0 -2 42 48", class: `oc-hand is-finger is-${lesson}` }, ...parts) as unknown as Node;
}

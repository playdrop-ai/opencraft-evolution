import { haptics } from "../../input/haptics";
import { Text, data, flag, h, svg } from "../dom";
import { icon } from "../icons";
import type { GoalMarker, GoalView, HudState } from "../model";
import { t, tMaybe } from "../text";

/** Half the size of a marker, and the room its distance takes below it. */
const PIN = 19, FAR = 40;
/** How long a new goal stays with its advice, and how long one that was asked for: time enough to read the longest. */
const NEW = 26_000, AGAIN = 20_000;
/** A step was counted: the tag shows it and goes. After this long without one, the advice comes back by itself. */
const COUNTED = 4000, STUCK = 150_000;
export interface Box { left: number; top: number; right: number; bottom: number }
interface Safe { t: number; r: number; b: number; l: number }

/** A pin over a place in the world with the way to it below. While the place is out of view it is an arrow at the rim. */
export class Pin {
  readonly el: HTMLElement;
  private readonly far = new Text(h("span", { class: "far" })); private readonly note = new Text(h("small", { class: "note" }));
  private sign: SVGElement; private readonly arrow = icon("arrow");
  /** `low` is how much room the words below it take. */
  constructor(name: string, cls = "", private readonly low = FAR) {
    this.sign = icon(name);
    this.el = h("div", { class: `oc-marker${cls}`, hidden: true, "aria-hidden": "true" }, h("div", { class: "pin" }, this.sign, this.arrow), this.far.el, this.note.el);
  }
  symbol(name: string): void {
    const next = icon(name);
    this.sign.replaceWith(next); this.sign = next;
  }
  /** `boxes` are the parts of the interface it must not lie under. Returns the room it takes, for the next pin to keep clear of. */
  update(m: GoalMarker | null, w: number, H: number, safe: Safe, boxes: readonly Box[], note = ""): Box | null {
    this.el.hidden = !m;
    if (!m) return null;
    this.far.set(away(m)); this.note.set(note);
    const p = aside(edgePlace(m, w, H, safe), boxes, H, w, m.behind ? H / 2 : 0, this.low);
    flag(this.el, "is-edge", p.edge);
    this.sign.style.display = p.edge ? "none" : ""; this.arrow.style.display = p.edge ? "" : "none";
    this.el.style.setProperty("--turn", `${p.turn.toFixed(3)}rad`);
    this.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    return { left: p.x - PIN, top: p.y - PIN, right: p.x + PIN, bottom: p.y + this.low };
  }
}
const away = (m: GoalMarker): string => t("hud.away", { n: m.distance < 100 ? Math.round(m.distance) : Math.round(m.distance / 10) * 10 });

/**
 * One goal at a time, and only when it is needed: it comes with its advice when it is new, shows itself for a moment when a
 * step is counted, comes back when nothing happened for long, and whenever the player asks. The rest of the time the view is
 * free. A goal with a place keeps its marker in the world, or an arrow at the edge of the screen.
 */
export class Goal {
  readonly el: HTMLElement; readonly pin = new Pin("lamp");
  get marker(): HTMLElement { return this.pin.el; }
  /** Where its marker stands on the screen, or null without one. */
  at: Box | null = null;
  /** The tag is read out whole whenever its words change, so the distance, which changes with every step, stays silent. */
  private readonly title = new Text(h("b", null)); private readonly far = new Text(h("small", { "aria-hidden": "true" }));
  private readonly count = new Text(h("span", { class: "count" }));
  private readonly hint = new Text(h("span", { class: "hint" }));
  /** The whole tag is the button, but only its first line: a thumb that looks around may slide over the rest. */
  private readonly press = h("button", { class: "ask", type: "button", tabindex: "-1", on: { click: () => this.onPress() } });
  private readonly key = new Text(h("span", { class: "oc-cap" }));
  private readonly more = h("span", { class: "more", "aria-hidden": "true" }, icon("help", 20), this.key.el);
  private id: string | null = null;
  private open = false; private begun = false; private advises = false; private asked = false;
  /** When the tag goes, and when something last happened to the goal. */
  private until = 0; private news = 0; private done = 0;

  constructor(private readonly onPress: () => void = () => this.toggle()) {
    this.el = h("div", { class: "oc-goal", role: "status" }, h("div", null, this.title.el, this.hint.el, this.far.el), this.count.el, this.more, this.press);
  }

  /** The button with the question mark and its key: whoever asks gets an answer, also when the tag stands there already. It goes by itself. */
  ask(now = performance.now()): void { if (this.id) { this.open = this.asked = true; this.until = now + AGAIN; this.news = now; } }
  /** A press on the tag itself brings its advice, or puts it away. */
  toggle(crowded = false, now = performance.now()): void {
    if (!this.id) return;
    // Advice that has no room beside the lessons is there and cannot be seen: then the press shows it.
    const up = now < this.until && this.open && (this.asked || !crowded);
    this.open = this.asked = !up; this.until = up ? 0 : now + AGAIN; this.news = now;
  }
  /** It stands on the screen now. */
  get up(): boolean { return !this.el.hidden; }
  get requested(): boolean { return this.asked && this.up; }
  /** The key that opens it, on devices that have one. */
  label(key: string): void { this.key.set(key); flag(this.more, "has-key", key !== ""); this.press.setAttribute("aria-label", t("act.goal")); }

  /** `boxes` are the parts of the interface that a marker must not lie under. Returns true when the size of the tag changed. */
  update(goal: GoalView | null, width: number, height: number, safe: Safe, now: number, boxes: readonly Box[] = []): boolean {
    const was = this.stamp, m = goal?.marker ?? null;
    if (goal && goal.id !== this.id) this.pin.symbol(goal.id === "wood" ? "leaf" : "lamp");
    this.at = this.pin.update(m, width, height, safe, boxes);
    if (!goal) { this.id = null; this.stamp = ""; this.el.hidden = true; return was !== ""; }
    const done = goal.done ?? 0;
    if (goal.id !== this.id) {
      this.id = goal.id; this.done = done; this.begun = !!goal.begun; this.asked = false; this.news = now;
      this.el.classList.remove("is-new"); void this.el.offsetWidth; this.el.classList.add("is-new");
      this.open = !goal.begun; this.until = now + (goal.begun ? COUNTED : NEW);
    }
    if (done !== this.done) { this.done = done; this.news = now; this.until = Math.max(this.until, now + COUNTED); }
    // The first step is made: whoever has begun needs no telling.
    if (goal.begun && !this.begun) { this.begun = true; this.news = now; if (!this.asked) { this.open = false; this.until = now + COUNTED; } }
    if (now - this.news > STUCK) { this.news = now; this.open = true; this.until = now + NEW; }
    const up = now < this.until;
    if (!up) this.open = this.asked = false;
    this.el.hidden = !up;
    const title = tMaybe(`goal.${goal.id}`, goal.title);
    this.title.set(title);
    this.advises = !!goal.hint;
    const advise = this.advises && this.open;
    this.hint.set(advise ? tMaybe(`goal.${goal.id}.hint`, goal.hint!) : "");
    flag(this.hint.el, "is-on", advise); flag(this.el, "is-open", advise); flag(this.el, "is-asked", advise && this.asked); flag(this.el, "has-more", this.advises && !advise);
    const wide = String(advise);
    if (this.press.getAttribute("aria-expanded") !== wide) this.press.setAttribute("aria-expanded", wide);
    this.stamp = `${goal.id}${up}${wide}${this.asked}${title}${m ? "m" : ""}`;
    this.count.set(goal.need && goal.need > 1 ? `${Math.min(goal.done ?? 0, goal.need)}/${goal.need}` : "");
    this.far.set(m ? away(m) : "");
    return this.stamp !== was;
  }
  private stamp = "";
}

/** Screen position of the marker, pushed to the rim with a turn angle when the goal is out of view. Pure, for tests. */
export function edgePlace(m: GoalMarker, w: number, h: number, safe: { t: number; r: number; b: number; l: number }): { x: number; y: number; edge: boolean; turn: number } {
  const cx = (safe.l + w - safe.r) / 2, cy = (safe.t + h - safe.b) / 2, rx = (w - safe.l - safe.r) / 2, ry = (h - safe.t - safe.b) / 2;
  // A goal behind the camera keeps its side but always sits low, so the arrow says "turn round", never "look up".
  let x = w / 2 + (m.x * w) / 2, y = h / 2 - (m.y * h) / 2;
  if (m.behind) y = cy + ry * 2;
  let dx = x - cx, dy = y - cy;
  if (!m.behind && Math.abs(dx) <= rx && Math.abs(dy) <= ry) return { x, y, edge: false, turn: 0 };
  if (!dx && !dy) dy = 1;
  const k = Math.min(rx / Math.max(1e-6, Math.abs(dx)), ry / Math.max(1e-6, Math.abs(dy)));
  return { x: cx + dx * k, y: cy + dy * k, edge: true, turn: Math.atan2(dx, -dy) };
}

/**
 * Moves the marker out from under words and buttons that lie over it: up or down to the nearest place that is free, and where a whole
 * column is taken to the nearest one beside it. Never above `low`, so the arrow to a goal behind stays down. `deep` is the room its words take below it. Pure, for tests.
 */
export function aside<P extends { x: number; y: number }>(p: P, boxes: readonly Box[], h: number, w = Infinity, low = 0, deep = FAR): P {
  const free = (x: number, y: number) => boxes.every((b) => x + PIN <= b.left || x - PIN >= b.right || y + deep <= b.top || y - PIN >= b.bottom);
  if (free(p.x, p.y)) return p;
  const rows = [p.y, ...boxes.flatMap((b) => [b.top - deep, b.bottom + PIN])].filter((y) => y >= Math.max(PIN, low) && y <= h - deep);
  const nearest = (columns: readonly number[]): P | null => {
    let best: P | null = null, least = Infinity;
    for (const x of columns) for (const y of rows) { const far = Math.hypot(x - p.x, y - p.y); if (far < least && free(x, y)) { least = far; best = { ...p, x, y }; } }
    return best;
  };
  return nearest([p.x]) ?? nearest(boxes.flatMap((b) => [b.left - PIN, b.right + PIN]).filter((x) => x >= PIN && x <= w - PIN)) ?? p;
}

/** A thin plus at the point of interaction. A held finger has a ring of its own. */
export class Crosshair {
  readonly el: SVGElement;
  private last = 0;
  private clearAt = 0;
  private left = 50; private top = 50;
  constructor() {
    const d = "M12 5v14M5 12h14";
    const diagonal = "M0 0l7 7M24 0l-7 7M0 24l7-7M24 24l-7-7";
    this.el = svg("svg", { class: "oc-cross", viewBox: "0 0 24 24", "aria-hidden": "true" },
      svg("path", { d, class: "under" }), svg("path", { d, class: "over" }),
      svg("g", { class: "oc-contact" }, svg("path", { d: diagonal, class: "under" }), svg("path", { d: diagonal })));
  }
  /** Never signal a prediction, a miss, or a hit confirmed for a friend. */
  contact(now: number): void {
    this.clearAt = now + 185;
    this.el.classList.add("is-contact");
  }
  update(s: HudState): void {
    data(this.el as unknown as HTMLElement, "aim", s.aim);
    if (this.clearAt && performance.now() >= this.clearAt) {
      this.clearAt = 0;
      this.el.classList.remove("is-contact");
    }
    const left = s.reticle ? 50 * (1 + s.reticle.x) : 50, top = s.reticle ? 50 * (1 - s.reticle.y) : 50;
    if (Math.abs(left - this.left) > 0.005 || (left === 50 && left !== this.left)) { this.left = left; this.el.style.left = `${left}%`; }
    if (Math.abs(top - this.top) > 0.005 || (top === 50 && top !== this.top)) { this.top = top; this.el.style.top = `${top}%`; }
    const amount = Math.max(0, Math.min(1, s.dig));
    // It was nearly through and is gone: the block gave way. A quick tap on soft ground never gets that far.
    if (amount === 0 && this.last > 0.6) haptics.play("break");
    this.last = amount;
  }
  /** It does not go there: the plus shakes its head, once. */
  shake(): void {
    this.el.classList.remove("is-no"); void this.el.getBoundingClientRect(); this.el.classList.add("is-no");
    clearTimeout(this.calm); this.calm = setTimeout(() => this.el.classList.remove("is-no"), 380);
  }
  private calm: ReturnType<typeof setTimeout> | undefined;
}

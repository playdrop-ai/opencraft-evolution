import { haptics } from "../../input/haptics";
import { BAR } from "../../contract";
import { flag, h } from "../dom";
import type { HudState } from "../model";
import { SlotView } from "../pack/slot";
import type { ShowIcon } from "../pictures";
import { itemName, t } from "../text";

interface Box { left: number; top: number; right: number; bottom: number }

/** The slot under a finger, or the nearest one. The slot it is in keeps it until it is well inside another. Pure, for tests. */
export function slotUnder(boxes: readonly Box[], x: number, y: number, now = -1, hold = 5): number {
  let best = -1, least = Infinity;
  boxes.forEach((b, i) => {
    const far = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) - (i === now ? hold : 0);
    if (far < least) { least = far; best = i; }
  });
  return best;
}

/** How long the name of a thing stays when it comes to hand. */
const NAMED = 2000;

/**
 * Nine squares in a row at the bottom of the screen, and the name of what is in hand above them for two seconds. A thumb may
 * press a slot or slide along the bar: the slot under it is the one in hand.
 */
export class Hotbar {
  readonly el: HTMLElement;
  readonly held = h("div", { class: "oc-held", "aria-hidden": "true" });
  private readonly slots: SlotView[] = [];
  private slot = -1;
  private heldItem: string | null = null;
  private heldUntil = 0;
  private sliding: { id: number; boxes: Box[]; at: number; from: number; x: number; y: number; time: number; slid?: boolean; dropItem: string | null } | null = null;

  /** `again` is a tap on the slot that is in hand already. */
  constructor(show: ShowIcon, private readonly pick: (slot: number) => void, private readonly again: () => void = () => undefined, private readonly drop?: (slot: number) => void) {
    this.el = h("div", { class: "oc-bar", role: "toolbar" });
    for (let i = 0; i < BAR; i++) {
      const slot = new SlotView(show, i);
      slot.el.addEventListener("click", (e) => { if (e.detail === 0) this.pick(i); });
      this.el.append(slot.el);
      this.slots.push(slot);
    }
    // pointerdown, not click: a thumb that slides a little must still pick the slot.
    this.el.addEventListener("pointerdown", (e) => this.down(e));
    this.el.addEventListener("pointermove", (e) => this.slide(e));
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) this.el.addEventListener(type, (e) => { if (e.pointerId === this.sliding?.id) { if (type === "pointerup") this.lift(e); this.sliding = null; } });
  }
  /** A short tap that stayed where it was, on the slot that was in hand before it. */
  private lift(e: PointerEvent): void {
    const s = this.sliding!;
    if (s.at === s.from && !s.slid && e.timeStamp - s.time < 400 && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 12) this.again();
  }

  private down(e: PointerEvent): void {
    e.preventDefault(); e.stopPropagation();
    if (this.sliding) return;
    const boxes = this.slots.map((s) => s.el.getBoundingClientRect()), at = slotUnder(boxes, e.clientX, e.clientY);
    // A finger stays with the bar by itself. A mouse has to be held, or nobody hears it let go somewhere else.
    if (e.pointerType === "mouse") this.el.setPointerCapture(e.pointerId);
    const dropItem = e.pointerType === "touch" ? this.slots[at].item : null;
    this.sliding = { id: e.pointerId, boxes, at, from: this.slot, x: e.clientX, y: e.clientY, time: e.timeStamp, dropItem };
    this.pick(at);
  }
  private slide(e: PointerEvent): void {
    const s = this.sliding;
    if (!s || e.pointerId !== s.id || (e.pointerType === "mouse" && !e.buttons)) return;
    e.stopPropagation();
    // A walking thumb often lands on the bar. When it leaves upward right away it was after the stick, so it gets one.
    if (e.pointerType === "touch" && e.timeStamp - s.time < 450 && s.y - e.clientY > 26 && s.y - e.clientY > Math.abs(e.clientX - s.x) * 1.3) {
      const area = this.el.closest(".oc-ui")?.querySelector(".oc-touch-area");
      this.sliding = null;
      if (s.from >= 0) this.pick(s.from);
      area?.dispatchEvent(new PointerEvent("pointerdown", { pointerId: e.pointerId, pointerType: "touch", clientX: s.x, clientY: s.y, bubbles: true, cancelable: true, isPrimary: e.isPrimary }));
      return;
    }
    const at = slotUnder(s.boxes, e.clientX, e.clientY, s.at);
    if (at !== s.at || Math.hypot(e.clientX - s.x, e.clientY - s.y) >= 12) s.dropItem = null;
    if (at !== s.at) { s.at = at; s.slid = true; this.pick(at); }
  }

  /** Words where the name of the held thing stands. `none`: the player has nothing of that name. */
  say(text: string, now: number, none = false, ms = 1200): void {
    this.held.textContent = text; this.heldUntil = now + ms; flag(this.held, "is-none", none);
  }
  /** Names what is in hand once more. */
  name(now: number): void { if (this.heldItem) this.say(itemName(this.heldItem), now, false, NAMED); }

  cancelTouch(): void { this.sliding = null; }

  update(s: HudState, now: number): void {
    // Only a stationary touch can drop one item. Never repeat or drop a replacement stack.
    const finger = this.sliding;
    if (finger?.dropItem) {
      if (s.slots[finger.at]?.item !== finger.dropItem || document.hidden) finger.dropItem = null;
      else if (now - finger.time >= 1600) {
        finger.dropItem = null;
        if (s.slot === finger.at) this.drop?.(finger.at);
      }
    }
    for (let i = 0; i < BAR; i++) {
      const view = this.slots[i], { item, count } = view, stack = s.slots[i] ?? null;
      if (!view.set(stack, t("hud.slot", { n: i + 1 })) || count < 0) continue;
      const more = !!stack && (stack.item !== item || stack.count > count);
      if (more) { view.el.classList.remove("is-new"); void view.el.offsetWidth; view.el.classList.add("is-new"); }
      // One less of what is in hand: it was set down, eaten or thrown.
      else if (i === s.slot && i === this.slot && stack?.item === item) haptics.play("place");
    }
    const item = s.slots[s.slot]?.item ?? null;
    if (s.slot !== this.slot || item !== this.heldItem) {
      const first = this.slot < 0;
      if (s.slot !== this.slot) this.slots.forEach((v, i) => (i === s.slot ? v.el.setAttribute("aria-current", "true") : v.el.removeAttribute("aria-current")));
      this.slot = s.slot; this.heldItem = item;
      if (item && !first) this.name(now); else this.heldUntil = 0;
    }
    flag(this.held, "is-on", now < this.heldUntil);
  }

  /** Pictures follow the look. */
  repaint(): void { for (const s of this.slots) s.repaint(); }
  /** Redraw words after a language change. */
  relabel(): void { this.el.setAttribute("aria-label", t("hud.bar")); for (const s of this.slots) s.forget(); this.slot = -1; }
}

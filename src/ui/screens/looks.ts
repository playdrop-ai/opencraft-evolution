import { STYLES, type StyleId } from "../../contract";
import type { Nav } from "../../input/actions";
import { icon } from "../icons";
import { Postcard } from "./postcard";
import { data, flag, h } from "../dom";
import pixel from "../previews/pixel.webp?url";
import voxel from "../previews/voxel.webp?url";
import toon from "../previews/toon.webp?url";
import real from "../previews/real.webp?url";
import pixelTitle from "../previews/title/pixel.webp?inline";
import voxelTitle from "../previews/title/voxel.webp?inline";
import toonTitle from "../previews/title/toon.webp?inline";
import realTitle from "../previews/title/real.webp?inline";
import { t } from "../text";
import type { Page, UiContext } from "./screen";

/** One farm, one camera and the actual four renderers. No renderer has to load just for the menu. */
const pictures: Record<StyleId, string> = { pixel, voxel, toon, real };
/** The title strip and its popovers are at most 330 px wide. Leave the larger pictures for the Looks page. */
const miniatures: Record<StyleId, string> = { pixel: pixelTitle, voxel: voxelTitle, toon: toonTitle, real: realTitle };
export function lookPicture(style: StyleId, source = pictures): HTMLImageElement {
  return h("img", { alt: "", src: source[style], draggable: false, decoding: "async" });
}

export function lookMiniature(id: StyleId): HTMLImageElement { return lookPicture(id, miniatures); }

export function guidedLook(ui: UiContext, id: StyleId): boolean {
  const d = ui.state.discovery;
  return !!(ui.playing && ui.settings.hints && d && id !== ui.look && STYLES.indexOf(id) > d.unlocked);
}

/** A tap picks a style. Holding or sliding a finger compares local
 * screenshots, so exploring on a metered connection never starts a load. */
export function titleLooks(current: StyleId, pick: (id: StyleId) => void): HTMLElement {
  const strip = h("div", { class: "oc-minilooks", role: "group", "aria-label": t("title.look") });
  let touch: { pointer: number; began: number; moved: boolean } | undefined;
  let held: HTMLButtonElement | undefined, skipTap = false;
  const show = (button?: HTMLButtonElement) => {
    held?.classList.remove("is-held");
    held = button; held?.classList.add("is-held");
  };
  for (const id of STYLES) {
    const button = h("button", {
      type: "button", "aria-pressed": String(current === id), "aria-label": t(`looks.${id}`),
    }, lookPicture(id, miniatures), h("span", null, t(`looks.${id}`)),
    h("span", { class: "oc-preview", "aria-hidden": "true" }, lookPicture(id, miniatures), h("b", null, t("title.preview", { style: t(`looks.${id}`) }))));
    button.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      skipTap = false;
      if (e.pointerType === "mouse") return;
      // Preview rendering can delay delivery. Measure the gesture at the input device.
      touch = { pointer: e.pointerId, began: e.timeStamp, moved: false };
      button.setPointerCapture(e.pointerId);
      show(button);
    };
    button.onpointermove = (e) => {
      if (!touch || e.pointerId !== touch.pointer) return;
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("button");
      const next = over && strip.contains(over) ? over : undefined;
      if (next !== held) { touch.moved = true; show(next); }
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = (e) => {
      if (!touch || e.pointerId !== touch.pointer) return;
      skipTap = e.type !== "pointerup" || touch.moved || e.timeStamp - touch.began >= 300;
      touch = undefined;
      show();
    };
    button.onclick = (e) => { if (!skipTap || e.detail === 0) pick(id); skipTap = false; };
    strip.append(button);
  }
  return strip;
}

/** Four pictures, one for each look. A controller walks through them with up and down of its d-pad. A line fills under a picture while its look warms up. */
export class LooksPage implements Page {
  readonly el = h("div", { class: "oc-looks" });
  private card?: Postcard;
  private panes: { id: StyleId; el: HTMLButtonElement; state: HTMLElement; last: string }[] = [];
  constructor(private readonly ui: UiContext, private readonly pick: (id: StyleId) => void) {}

  render(): void {
    if (this.card) { this.card.render(); return; }
    this.panes = STYLES.map((id, i) => {
      const state = h("small", null);
      const el = h("button", { class: "oc-pane", type: "button", "data-look": id, on: { click: () => this.pick(id) } },
        h("span", { class: "glass" }, lookPicture(id)), h("span", { class: "label" }, h("b", null, t(`looks.${id}`)), state), h("span", { class: "oc-cap" }, `F${i + 1}`));
      return { id, el, state, last: "" };
    });
    const camera = h("div", { class: "oc-chips oc-perspective", role: "group", "aria-label": t("act.camera") },
      [false, true].map((behind) => h("button", {
        type: "button", class: "oc-chip", "data-camera": behind ? "third" : "first",
        "aria-pressed": String(behind === this.ui.settings.thirdPerson),
        on: { click: (e: Event) => {
          if (behind === this.ui.settings.thirdPerson) return;
          this.ui.set("thirdPerson", behind);
          for (const c of camera.children) c.setAttribute("aria-pressed", String(c === e.currentTarget));
          this.ui.cue("move");
        } },
      }, t(behind ? "looks.third" : "looks.first"))));
    const panes = h("div", { class: "oc-panes", role: "radiogroup", "aria-label": t("looks.title") }, this.panes.map((p) => p.el));
    const photo = this.ui.playing && this.ui.host.postcard ? h("button", {
      class: "oc-chip oc-take", type: "button", on: { click: () => this.openCard() },
    }, icon("share", 18), t("photo.title")) : null;
    const controls = photo ? h("div", { class: "oc-view-actions" }, camera, photo) : camera;
    const free = this.ui.playing && this.ui.settings.hints && this.ui.state.discovery && this.ui.state.discovery.unlocked < 3;
    const foot = free ? h("button", { type: "button", class: "oc-chip oc-all-looks", on: { click: () => {
      this.ui.host.freeLooks?.();
      this.ui.state.discovery = undefined;
      this.render();
      this.ui.cue("move");
    } } }, t("discover.free")) : h("p", { class: "oc-muted" }, t("looks.hint"));
    this.el.replaceChildren(panes, controls, foot);
    this.update();
  }

  private openCard(): void {
    this.card = new Postcard(this.ui, this.pick, () => this.back());
    this.card.render();
    this.el.classList.add("is-photo");
    this.el.replaceChildren(this.card.el);
    this.card.follow(this.ui.queued ?? this.ui.look);
    this.ui.cue("open");
  }

  private back(): void {
    this.hide(); this.render(); this.ui.cue("close");
    this.el.querySelector<HTMLElement>(".oc-take")?.focus({ preventScroll: true });
  }

  nav(nav: Nav): boolean {
    if (nav !== "back" || !this.card) return false;
    this.back(); return true;
  }

  hide(): void {
    const card = this.card; this.card = undefined;
    card?.dispose();
    this.el.classList.remove("is-photo");
  }

  repaint(): void { this.update(); }

  /** A look asked for by its key takes the focus along, as a press on its pane would. */
  follow(id: StyleId): void {
    if (this.card) { this.card.follow(id); return; }
    if (this.el.contains(document.activeElement)) this.panes.find((p) => p.id === id)?.el.focus({ focusVisible: true, preventScroll: true } as FocusOptions);
  }

  update(): void {
    if (this.card) { this.card.update(); return; }
    for (const p of this.panes) {
      const status = this.ui.looks[p.id], now = this.ui.look === p.id, wait = this.ui.queued === p.id, percent = Math.round(status.progress * 100);
      const guided = guidedLook(this.ui, p.id);
      const key = `${now}${wait}${status.state}${percent}${guided}`;
      if (key === p.last) continue;
      p.last = key;
      const task = p.id === "voxel" ? "break" : p.id === "toon" ? "place" : this.ui.state.mode === "workshop" ? "build" : "craft";
      flag(p.el, "is-guided", guided);
      const words = guided ? t(`discover.${task}`) : now ? t("looks.now") : status.state === "warming" ? t("looks.warming", { n: percent }) : wait ? t("looks.queued") : status.state === "ready" ? t("looks.ready") : status.state === "failed" ? t("looks.failed") : t("looks.waiting");
      p.state.textContent = words;
      flag(p.el, "is-now", now); flag(p.el, "is-queued", wait);
      if (now) p.el.dataset.first = ""; else delete p.el.dataset.first;
      data(p.el, "state", status.state);
      p.el.style.setProperty("--warm", String(status.state === "ready" ? 100 : status.state === "warming" ? percent : 0));
      p.el.setAttribute("role", "radio"); p.el.setAttribute("aria-checked", String(now));
      p.el.setAttribute("aria-label", `${t(`looks.${p.id}`)}. ${t(`looks.${p.id}.note`)}. ${words}`);
    }
  }
}

import type { CreatureKind, HurtBy, StyleId } from "../../contract";
import type { Nav } from "../../input/actions";
import { h } from "../dom";
import { scenery } from "./scenery";
import { icon } from "../icons";
import type { GameMode } from "../model";
import { t, tMaybe } from "../text";
import { makerTitle, saveWords, worldNote } from "../words";
import { titleLooks } from "./looks";
import type { Page, UiContext } from "./screen";
import { wordmark } from "./wordmark";

/**
 * Title: the name over the world, and under it a column of ways in. A first visit offers the two kinds of world, one press
 * each. Later the first way goes on where the player left off, and the second one opens the list.
 */
export class TitlePage implements Page {
  readonly el = h("div", { class: "oc-title" });
  private valley?: HTMLDivElement;
  constructor(private readonly ui: UiContext, private readonly pick: (id: StyleId) => void, private readonly backdrop: boolean) {}

  render(): void {
    const { home, host } = this.ui, last = home.worlds.find((w) => !w.land), looking = home.save.state === "loading" && !last;
    const way = (iconName: string, name: string, note: string, run: () => void, first = false) =>
      h("button", { type: "button", class: `oc-way${first ? " is-main" : ""}`, ...(first ? { "data-first": "" } : {}), on: { click: () => { this.ui.cue("start"); run(); } } }, icon(iconName, 28), h("b", null, name), h("span", null, note));
    const start = (mode: GameMode) => () => host.worlds.create({ name: "", seed: null, mode });
    const ways = last || home.worlds.length || home.broken.length ? [
      last ? way("play", last.name, worldNote(last), () => host.worlds.open(last.id), true) : way("play", t("title.journey"), t("title.journey.note"), start("journey"), true),
      way("cube", t("title.worlds"), !last && home.worlds.some((w) => w.land === "older") ? t("title.worlds.shut") : t("title.worlds.note", { n: home.worlds.filter((w) => !w.land).length, max: home.max }), () => this.ui.go("worlds")),
    ] : [
      way("pick", t("title.journey"), looking ? t("worlds.new") : t("title.journey.note"), start("journey"), true),
      way("wall", t("title.workshop"), looking ? t("worlds.new") : t("title.workshop.note"), start("workshop")),
    ];
    const looks = titleLooks(this.ui.look, this.pick);
    const quiet = (name: string, text: string, run: () => void) => h("button", { class: "oc-btn", type: "button", "aria-label": text, title: text, on: { click: run } }, icon(name, 20), h("span", null, text));
    this.el.replaceChildren(
      ...(this.backdrop ? [this.valley ??= scenery()] : []),
      h("div", { class: "oc-titlebody" }, wordmark(), h("p", { class: "tagline" }, t("title.tagline")),
        h("div", { class: "oc-ways" }, ways, way("friends", t("title.friends"), home.shared.waiting ? t("title.friends.waiting") : home.shared.coming ?? t("title.friends.note"), () => this.ui.go("friends"))),
        h("div", { class: "oc-titlefoot" }, looks, this.saveNote(),
          h("div", { class: "oc-footbtns" }, quiet("gear", t("title.settings"), () => this.ui.go("settings")), quiet("help", t("title.help"), () => this.ui.go("help"))))));
  }
  /** A healthy save needs no words here. Trouble does, and a guest may want to take the worlds along. */
  private saveNote(): HTMLElement | null {
    const { home, host } = this.ui, w = saveWords(home.save);
    if (w.tone === "bad" || home.save.state === "offline" || home.save.unread) return h("button", { type: "button", class: `oc-titlesave is-${w.tone}`, on: { click: () => this.ui.go("worlds") } }, icon(w.icon, 20), h("span", null, w.short));
    if (home.save.state === "loading" && !home.worlds.length)
      return h("span", { class: "oc-titlesave", role: "status" }, icon("cloud", 20), h("span", null, t("title.looking")));
    if (home.canSignIn && home.worlds.length) return h("button", { type: "button", class: "oc-titlesave", on: { click: () => host.signIn("save") } }, icon("cloud", 20), h("span", null, t("save.signIn")));
    return null;
  }
  nav(nav: string): boolean { return nav === "back"; }
}

export class PausePage implements Page {
  readonly el = h("div", { class: "oc-patch", role: "document" });
  constructor(private readonly ui: UiContext) {}
  render(): void {
    const btn = (iconName: string, text: string, run: () => void, main = false) => h("button", { class: `oc-btn${main ? " is-main" : ""}`, type: "button", ...(main ? { "data-first": "" } : {}), on: { click: run } }, icon(iconName, 20), text);
    const title = makerTitle(this.ui.state.title);
    this.el.replaceChildren(h("h2", null, t("pause.title")), ...(title ? [h("p", { class: "maker" }, title)] : []), h("p", { class: "oc-muted" }, t(this.ui.state.online ? "pause.noteOnline" : "pause.note")), ...this.kept(),
      btn("play", t("common.resume"), () => this.ui.close(), true), btn("friends", t(this.ui.crew ? "tab.friends" : "pause.invite"), () => this.ui.go("friends")),
      btn("looks", t("tab.looks"), () => this.ui.go("looks")), btn("gear", t("tab.settings"), () => this.ui.go("settings")), btn("help", t("tab.help"), () => this.ui.go("help")), btn("back", t("pause.leave"), () => this.ui.host.leave()));
  }
  /** Where this world is kept, in two words. A shared one is kept by the room, and the Friends page speaks for it. */
  private kept(): HTMLElement[] {
    if (this.ui.state.online) return [];
    const w = saveWords(this.ui.home.save);
    return [h("p", { class: `oc-badge is-${w.tone}` }, icon(w.icon, 18), h("span", null, w.short))];
  }
}

/** The world is still there behind the red. What happened, where the things are, and one button. */
export class FaintPage implements Page {
  /** What did it and who, from the event. */
  by: HurtBy | null = null; who: CreatureKind | null = null;
  /** Things of theirs lie out there now. Whoever carried nothing has nothing to go back for. */
  lost = false;
  /** The sentence that names it. */
  private get why(): string | null { const by = this.by && t(`faint.${this.by}`); return this.who ? tMaybe(`faint.by.${this.who}`, by ?? "") || null : by; }
  /**
   * Whoever falls often still holds the jump key, or has a thumb where the button appears. Neither the repeats of that key nor the end of
   * that touch may press the button, only a press that began on this page.
   */
  private armed = false;
  readonly el = h("div", { class: "oc-faint", on: {
    pointerdown: () => { this.armed = true; },
    keydown: (e: KeyboardEvent) => { if (!e.repeat) this.armed = true; else if (e.key === " " || e.key === "Enter") e.preventDefault(); },
  } });
  constructor(private readonly ui: UiContext) {}
  render(): void {
    this.armed = false;
    const press = (run: () => void) => (e: Event) => { if (this.armed || !e.isTrusted) run(); };
    this.el.replaceChildren(h("h2", null, t("faint.title")), this.why ? h("p", { class: "why" }, this.why) : "", h("p", null, t(this.ui.state.mode === "workshop" ? "faint.kept" : this.lost ? "faint.note" : "faint.empty")),
      h("button", { class: "oc-btn is-main", type: "button", "data-first": "", on: { click: press(() => { this.ui.host.wake(); this.ui.close(); }) } }, t("faint.up")),
      h("button", { class: "oc-btn is-quiet", type: "button", on: { click: press(() => { this.ui.host.wake(); this.ui.host.leave(); }) } }, t("pause.leave")));
  }
}

/** Loading: the bar follows real progress and never runs in circles. */
export class LoadingPage implements Page {
  readonly el = h("div", { class: "oc-loading" });
  progress = 0; stage: "building" | "world" | "look" | "gate" | "party" | "back" | "failed" | "lost" | "download" | "graphics" | "slow" = "building";
  press: (() => void) | null = null;
  back: (() => void) | null = null;
  private words = h("p", { role: "status", id: "oc-load-status" }); private shown = "";
  nav(nav: Nav): boolean {
    if (nav !== "back" || !this.back) return false;
    this.back(); return true;
  }
  render(): void {
    this.shown = "";
    const failed = this.stage === "failed" || this.stage === "lost" || this.stage === "download" || this.stage === "graphics";
    this.words.setAttribute("role", failed ? "alert" : "status");
    this.el.replaceChildren(wordmark(), failed ? "" : h("div", { class: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" }, h("i")), this.words);
    if (this.press || this.back) {
      const actions = h("div", { class: "oc-load-actions" });
      if (this.press) actions.append(h("button", { class: "oc-btn is-main", type: "button", "data-first": "", "aria-describedby": "oc-load-status", on: { click: () => this.press?.() } }, t("load.retry")));
      if (this.back) actions.append(h("button", { class: "oc-btn", type: "button", "data-first": this.press ? null : "", "aria-describedby": "oc-load-status", on: { click: () => this.back?.() } }, icon("back", 20), t("common.back")));
      this.el.append(actions);
    }
    this.update();
  }
  update(): void {
    const n = Math.round(Math.max(0, Math.min(1, this.progress)) * 100), key = `${n}${this.stage}`;
    if (key === this.shown) return;
    this.shown = key;
    this.el.style.setProperty("--n", String(n / 100));
    const label = t(this.stage === "lost" ? "look.lost" : `load.${this.stage}`);
    const noActions = !this.press && !this.back;
    this.words.textContent = noActions && (this.stage === "failed" || this.stage === "slow" || this.stage === "download")
      ? `${label} ${t("load.reopen")}` : label;
    const bar = this.el.querySelector(".bar");
    bar?.setAttribute("aria-valuenow", String(n));
    bar?.setAttribute("aria-label", label);
  }
}

import CREDITS from "../../content/credits.json";
import { REBINDABLE, type Action } from "../../input/actions";
import { keyLabel } from "../../input/prompts";
import { h } from "../dom";
import { icon } from "../icons";
import type { Settings } from "../model";
import { LANGUAGES, creditLine, language, t, type TextKey } from "../text";
import type { Page, UiContext } from "./screen";
import { saveLine } from "./worlds";

type Section = "play" | "sight" | "sound" | "keys" | "credits";
type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type FlagKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

export class SettingsPage implements Page {
  readonly el = h("div", { class: "oc-settings" });
  private section: Section = "play";
  private body = h("div", { class: "oc-scroll oc-setbody" });
  private stopCapture: (() => void) | null = null;
  constructor(private readonly ui: UiContext) {}

  render(): void {
    const sections: Section[] = ["play", "sight", "sound", "keys", "credits"];
    const tabs = h("div", { class: "oc-chips", role: "group", "aria-label": t("set.title") }, sections.map((s) => h("button", {
      class: "oc-chip", type: "button", "aria-pressed": String(s === this.section), ...(s === this.section ? { "data-first": "" } : {}),
      on: { click: (e: Event) => { this.section = s; for (const c of tabs.children) c.setAttribute("aria-pressed", String(c === e.currentTarget)); this.ui.cue("move"); this.fill(); } },
    }, t(`set.${s}`))));
    this.body = h("div", { class: "oc-scroll oc-setbody" });
    this.el.replaceChildren(tabs, this.body);
    this.fill();
  }
  hide(): void { this.stopCapture?.(); }

  private fill(): void {
    this.stopCapture?.();
    const list: Record<Section, () => HTMLElement[]> = {
      play: () => [this.slider("mouse", "set.mouse", 0.3, 2.5, 0.1, pct), this.slider("touch", "set.touch", 0.3, 2.5, 0.1, pct), this.slider("stick", "set.stick", 0.3, 2.5, 0.1, pct),
        this.toggle("invertY", "set.invertY"), this.toggle("sprintToggle", "set.sprintToggle"), this.toggle("leftHanded", "set.leftHanded"), this.toggle("haptics", "set.haptics"), this.languages(), saveLine(this.ui), ...this.wayOut()],
      sight: () => [this.slider("hudScale", "set.hudScale", 0.85, 1.25, 0.05, pct), this.slider("fov", "set.fov", 55, 95, 1, (v) => `${v}°`), this.toggle("thirdPerson", "set.behind"),
        this.choice("quality", "set.quality", [["auto", t("set.auto")], ["low", t("set.low")], ["medium", t("set.medium")], ["high", t("set.high")]]),
        this.choice("motion", "set.motion", [["auto", t("set.auto")], ["less", t("common.on")]]), this.toggle("hints", "set.hints")],
      sound: () => [this.slider("master", "set.master", 0, 1, 0.05, pct), this.slider("music", "set.music", 0, 1, 0.05, pct), this.slider("effects", "set.effects", 0, 1, 0.05, pct), this.slider("ambience", "set.ambience", 0, 1, 0.05, pct)],
      keys: () => this.keys(), credits: () => this.credits(),
    };
    this.body.replaceChildren(...list[this.section]());
    this.body.scrollTop = 0;
  }

  private slider(key: NumberKey, label: TextKey, min: number, max: number, step: number, show: (v: number) => string): HTMLElement {
    const value = this.ui.settings[key], out = h("output", null, show(value));
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(value), "aria-label": t(label) });
    const paint = (v: number) => { input.style.setProperty("--at", `${((v - min) / (max - min)) * 100}%`); out.textContent = show(v); input.setAttribute("aria-valuetext", show(v)); };
    paint(value);
    input.addEventListener("input", () => { const v = Number(input.value); paint(v); this.ui.set(key, v); });
    return h("label", { class: "oc-row" }, h("span", null, t(label)), input, out);
  }

  private toggle(key: FlagKey, label: TextKey): HTMLElement {
    return this.flip(label, this.ui.settings[key], () => { const on = !this.ui.settings[key]; this.ui.set(key, on); return on; });
  }
  private flip(label: TextKey, now: boolean, press: () => boolean): HTMLElement {
    const el = h("button", { class: "oc-row oc-toggle", type: "button", role: "switch", "aria-checked": String(now) }, h("span", null, t(label)), h("i", { "aria-hidden": "true" }));
    el.addEventListener("click", () => { el.setAttribute("aria-checked", String(press())); this.ui.cue("move"); });
    return el;
  }

  private choice<K extends "quality" | "motion">(key: K, label: TextKey, options: [Settings[K], string][]): HTMLElement {
    const group = h("div", { class: "oc-chips", role: "group", "aria-label": t(label) }, options.map(([value, text]) => h("button", {
      class: "oc-chip", type: "button", "aria-pressed": String(this.ui.settings[key] === value),
      on: { click: (e: Event) => { this.ui.set(key, value); for (const c of group.children) c.setAttribute("aria-pressed", String(c === e.currentTarget)); this.ui.cue("move"); } },
    }, text)));
    return h("div", { class: "oc-row" }, h("span", null, t(label)), group);
  }

  /** The host has its own pause menu, so this is where a hosted player finds the way back to the title. */
  private wayOut(): HTMLElement[] {
    if (!this.ui.playing) return [];
    // The row says which world it is about, and only the button says what it does.
    const { crew, home } = this.ui, name = crew?.name ?? home.worlds.find((w) => w.id === home.running)?.name ?? t("pause.title");
    return [h("div", { class: "oc-row oc-wayout" }, h("span", null, name), h("button", { class: "oc-btn", type: "button", on: { click: () => this.ui.host.leave() } }, icon("back", 20), t(crew ? "friends.leave" : "pause.leave")))];
  }
  failedLanguage: Settings["language"] | null = null;
  private languages(): HTMLElement {
    // Real buttons share keyboard/controller navigation with every other setting.
    const label = t("set.language"), choices = [{ id: "auto" as const, name: t("set.auto") }, ...LANGUAGES];
    const selected = this.failedLanguage === this.ui.settings.language ? language() : this.ui.settings.language;
    const text = (id: Settings["language"]) => choices.find((l) => l.id === id)!.name;
    const caption = (id: Settings["language"]) => id === "auto" ? `${text(id)} · ${text(language())}` : text(id);
    const list = h("div", { class: "oc-language-list", role: "group", "aria-label": label, hidden: true });
    const toggle = h("button", { class: "oc-btn oc-language", type: "button", "aria-expanded": "false", dir: "auto" }, caption(selected));
    const show = (open: boolean) => {
      list.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) list.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    };
    toggle.addEventListener("click", () => show(list.hidden));
    for (const { id, name } of choices) {
      const button = h("button", { class: "oc-chip", type: "button", dir: "auto", lang: id === "auto" ? language() : id, "aria-pressed": String(selected === id) }, name);
      button.addEventListener("click", () => {
        show(false);
        toggle.parentElement?.querySelector(".oc-language-error")?.remove();
        toggle.textContent = caption(id);
        for (const child of list.children) child.setAttribute("aria-pressed", String(child === button));
        toggle.focus({ preventScroll: true });
        this.ui.set("language", id);
      });
      list.append(button);
    }
    return h("div", { class: "oc-row" }, h("span", null, label), toggle,
      this.failedLanguage ? h("p", { class: "oc-language-error", role: "status" }, text(this.failedLanguage) + " · " + t("looks.failed")) : null, list);
  }

  /** Whose work is in the game. The licenses in full lie in a file beside it, and are read out here: a page inside another may not open one. */
  private credits(): HTMLElement[] {
    const rows = CREDITS.map((c, i) => {
      const how = creditLine(i, "changed", c.changed), bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");
      return h("li", null, h("strong", null, creditLine(i, "what", c.what)), h("span", null, c.work ? t("credits.by", { work: c.work, by: c.by }) : c.by),
        h("span", { class: "oc-muted" }, bare(c.from)), h("span", { class: "oc-muted" }, c.terms ? `${c.license} (${bare(c.terms)})` : c.license), how ? h("span", { class: "oc-muted" }, t("credits.changed", { how })) : null);
    });
    const all = h("button", { class: "oc-btn", type: "button", on: { click: async () => {
      all.disabled = true;
      const text = await fetch("./third-party-notices.txt").then((r) => (r.ok ? r.text() : ""), () => "");
      all.replaceWith(text.startsWith("OpenCraft Evolution contains") ? h("pre", { lang: "en" }, text) : h("p", { class: "oc-muted", role: "status" }, t("credits.none")));
    } } }, t("credits.all"));
    return [h("p", null, t("credits.ours")), h("ul", { class: "oc-credits" }, rows), all];
  }

  private keys(): HTMLElement[] {
    const keys = this.ui.hub.keys, note = h("p", { class: "oc-muted", role: "status" });
    const rows = REBINDABLE.map((action) => {
      const name = t(`act.${action}` as TextKey), caps = h("span", { class: "caps" });
      const paint = () => { const codes = keys.codesFor(action); caps.replaceChildren(...codes.map((c) => h("span", { class: "oc-cap" }, keyLabel(c)))); el.setAttribute("aria-label", t("set.rebind", { action: name, key: codes.map(keyLabel).join(", ") })); };
      const el: HTMLButtonElement = h("button", { class: "oc-row oc-keyrow", type: "button", on: { click: () => this.capture(action, el, caps, note, () => rows.forEach((r) => r.paint())) } }, h("span", null, name), caps);
      paint();
      return { el, paint };
    });
    const reset = h("button", { class: "oc-btn", type: "button", on: { click: () => { keys.reset(); this.ui.set("keys", {}); rows.forEach((r) => r.paint()); note.textContent = ""; } } }, t("set.resetKeys"));
    return [h("div", { class: "oc-keygrid" }, rows.map((r) => r.el)), h("div", { class: "oc-keyfoot" }, reset, note)];
  }

  /** The next key goes to this action, or the next mouse button on its row. Escape gives up, and so does a press anywhere else. */
  private capture(action: Action, row: HTMLElement, caps: HTMLElement, note: HTMLElement, done: () => void): void {
    this.stopCapture?.();
    caps.replaceChildren(h("span", { class: "oc-cap is-waiting" }, t("set.press")));
    const take = (code: string) => {
      this.stopCapture?.();
      if (code === "Escape") return;
      const result = this.ui.hub.keys.bind(action, code);
      note.textContent = !result.ok ? t("set.reserved") : result.displaced ? t("set.moved", { key: keyLabel(code), action: t(`act.${result.displaced}` as TextKey) }) : "";
      if (result.ok) this.ui.set("keys", this.ui.hub.keys.save());
      done();
    };
    const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopImmediatePropagation(); take(e.code); };
    const quiet = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const onMouse = (e: PointerEvent) => {
      // What is pressed elsewhere, such as the close button, means itself.
      if (e.pointerType === "touch" || !row.contains(e.target as Node)) { this.stopCapture?.(); return; }
      quiet(e);
      // The click of this press still comes, right after the button is let go. It must not ask for the next key.
      const over = () => setTimeout(() => window.removeEventListener("click", quiet, true), 0);
      window.addEventListener("click", quiet, true); window.addEventListener("pointerup", over, { capture: true, once: true });
      take(`Mouse${e.button}`);
    };
    window.addEventListener("keydown", onKey, true); window.addEventListener("contextmenu", quiet, true);
    // Wait a beat, so the click that opened this is not taken as the new binding.
    const timer = setTimeout(() => window.addEventListener("pointerdown", onMouse, true), 0);
    this.stopCapture = () => {
      clearTimeout(timer); this.stopCapture = null;
      window.removeEventListener("keydown", onKey, true); window.removeEventListener("pointerdown", onMouse, true);
      // The contextmenu event follows its pointerdown, so let that one pass first.
      setTimeout(() => window.removeEventListener("contextmenu", quiet, true), 60);
      done();
    };
  }
}
const pct = (v: number) => `${Math.round(v * 100)}%`;

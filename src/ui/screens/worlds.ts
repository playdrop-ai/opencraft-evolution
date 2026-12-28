import type { Nav } from "../../input/actions";
import { h } from "../dom";
import { icon } from "../icons";
import type { WorldEntry } from "../model";
import { t } from "../text";
import { ago, saveWords, worldNote } from "../words";
import { KeptForm } from "./new-world";
import type { Page, UiContext } from "./screen";

/** What the save is doing, in one line, with a way to sign in where that helps. Used on the world list and the settings. */
export function saveLine(ui: UiContext): HTMLElement {
  const w = saveWords(ui.home.save);
  return h("div", { class: `oc-saveline is-${w.tone}`, role: "status" }, icon(w.icon, 22), h("p", null, w.note, ui.home.canSignIn ? ` ${t("save.signIn.note")}` : ""),
    ui.home.canSignIn ? h("button", { class: "oc-btn", type: "button", on: { click: () => ui.host.signIn("save") } }, t("save.signIn")) : null);
}

/** Up to eight worlds, a row for each. One press plays; the rest waits behind the three dots. Worlds of the test version stand apart. */
export class WorldsPage implements Page {
  readonly el = h("div", { class: "oc-worlds" });
  /** The form for a new world is open: an empty one, or one with a friend's seed in it. */
  private making: "plain" | "linked" | null = null; private readonly form = new KeptForm();
  /** The row that shows its tools, and the one whose name is being written. */
  private open: string | null = null; private naming: string | null = null;
  /** A friend's seed. It waits here until it has grown or the player lets it go. */
  private link: { seed: string; mode: "journey" | "workshop" } | null = null;
  constructor(private readonly ui: UiContext) {}

  /** A friend's link: the form opens with that seed filled in. With all places taken, the list says what to do about it. */
  offer(seed: string, mode: "journey" | "workshop"): void { this.link = { seed, mode }; this.make("linked"); }
  hide(): void { this.make(null); this.open = null; this.naming = null; }
  private make(what: "plain" | "linked" | null): void { this.making = what; this.form.drop(); }

  render(): void {
    const { home, host } = this.ui, { worlds } = home, old = worlds.filter((w) => w.land === "older"), now = worlds.filter((w) => w.land !== "older");
    if (this.making && home.canCreate) {
      const link = this.making === "linked" ? this.link : null;
      this.el.replaceChildren(h("div", { class: "oc-scroll" }, this.form.get({ taken: worlds.map((w) => w.name), mode: link?.mode, seed: link?.seed, note: link ? t("worlds.linked") : undefined, start: t("title.start"), run: (c) => { if (link) this.link = null; host.worlds.create(c); }, cue: () => this.ui.cue("pick") }),
        h("button", { class: "oc-btn is-quiet", type: "button", on: { click: () => this.show(() => this.make(null)) } }, icon("back", 20), t("worlds.title"))));
      return;
    }
    const playable = now.filter((w) => !w.land).length;
    const fresh = h("button", { class: "oc-world is-new", type: "button", disabled: !home.canCreate, ...(now.length ? {} : { "data-first": "" }), on: { click: () => this.show(() => this.make("plain")) } },
      h("span", { class: "badge" }, icon("plus", 24)), h("b", null, t("worlds.new")), h("span", null, home.canCreate ? (worlds.length ? `${playable} / ${home.max}` : t("worlds.empty")) : t("worlds.full", { max: home.max })));
    this.el.replaceChildren(saveLine(this.ui), h("div", { class: "oc-scroll" }, this.link ? this.seedLine() : null, h("div", { class: "oc-worldlist" }, now.map((w, i) => this.tag(w, i === 0)), fresh, home.broken.map((b) => this.unreadable(b))), old.length ? this.older(old) : null));
  }

  /** What was built in the test version cannot be opened any more. It says so, and all of it can go with one answer. */
  private older(old: readonly WorldEntry[]): HTMLElement {
    const { length: n } = old;
    return h("section", { class: "oc-older" }, h("div", { class: "oc-saveline is-calm", role: "note" }, icon("lock", 22), h("p", null, t("worlds.old", { n })),
      h("button", { class: "oc-btn is-danger", type: "button", on: { click: () => void this.clear(old) } }, icon("trash", 20), t("worlds.oldClear", { n }))), h("div", { class: "oc-worldlist" }, old.map((w) => this.tag(w, false))));
  }
  private async clear(old: readonly WorldEntry[]): Promise<void> {
    if (!await this.ui.ask({ title: t("worlds.askOld", { n: old.length }), text: `${old.map((w) => w.name).join(", ")}. ${t("worlds.askDelete.note")}`, yes: t("worlds.yesDelete"), no: t("worlds.keep"), danger: true })) return;
    this.open = null;
    for (const w of old) this.ui.host.worlds.remove(w.id);
  }

  private seedLine(): HTMLElement {
    const { canCreate, max } = this.ui.home;
    return h("div", { class: "oc-saveline is-calm is-link", role: "status" }, icon("leaf", 22), h("p", null, h("b", null, t("worlds.linkWaits")), " ", canCreate ? t("worlds.linkWaits.note") : t("worlds.linkFull", { max })),
      canCreate ? h("button", { class: "oc-btn", type: "button", on: { click: () => this.show(() => this.make("linked")) } }, t("worlds.linkGrow")) : null,
      h("button", { class: "oc-btn is-quiet", type: "button", on: { click: () => this.show(() => { this.link = null; }) } }, t("worlds.linkDrop")));
  }

  nav(nav: Nav): boolean {
    if (nav !== "back") return false;
    if (this.naming) this.show(() => { this.naming = null; }); else if (this.making) this.show(() => this.make(null)); else if (this.open) this.show(() => { this.open = null; }); else return false;
    return true;
  }

  private show(change: () => void, focus = "[data-first]"): void { change(); this.ui.cue("move"); this.render(); (this.el.querySelector<HTMLElement>(focus) ?? this.el.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true }); }

  private tag(w: WorldEntry, first: boolean): HTMLElement {
    const { host, home } = this.ui, open = this.open === w.id;
    if (this.naming === w.id) {
      const name = h("input", { class: "oc-field", type: "text", maxlength: "32", value: w.name, autocomplete: "off", spellcheck: "false", enterkeyhint: "done", "aria-label": t("worlds.name"), "data-first": "" });
      const done = () => { const text = name.value.trim(); this.naming = null; this.open = null; if (text && text !== w.name) host.worlds.rename(w.id, text); this.show(() => undefined); };
      const pad = this.ui.hub.device === "pad" ? h("button", { class: "oc-btn", type: "button", on: { click: () => { name.value = this.other(name.value); } } }, icon("shuffle", 20), t("worlds.another")) : null;
      return h("form", { class: `oc-world is-${w.mode} is-naming`, on: { submit: (e: Event) => { e.preventDefault(); done(); } } }, name, h("div", { class: "tools" }, h("button", { class: "oc-btn is-main", type: "submit" }, t("worlds.keepName")), pad));
    }
    const tool = (name: string, text: string, run: () => void, cls = "") => h("button", { class: `oc-btn ${cls}`, type: "button", on: { click: run } }, icon(name, 20), text);
    // On other land it stays closed. Its face asks what to do with it, and only its name and deleting are left among the tools.
    return h("div", { class: `oc-world is-${w.mode}${w.land ? " is-shut" : ""}${open ? " is-open" : ""}` },
      h("button", { class: "face", type: "button", ...(first && !this.open ? { "data-first": "" } : {}), on: { click: () => host.worlds.open(w.id) } }, h("span", { class: "badge" }, icon(w.land ? "lock" : w.mode === "workshop" ? "wall" : "pick", 24)), h("b", null, w.name), h("span", null, `${worldNote(w)} · ${ago(w.at)}`), w.land === "newer" ? h("span", { class: "held" }, icon("warn", 16), t("worlds.land.newer")) : w.held ? h("span", { class: "held" }, icon("device", 16), t("worlds.held")) : w.swap ? h("span", { class: "held" }, icon("shuffle", 16), String(w.copies)) : null),
      h("button", { class: "more", type: "button", "aria-expanded": String(open), "aria-label": t("worlds.more", { name: w.name }), ...(open ? { "data-first": "" } : {}), on: { click: () => this.show(() => { this.open = open ? null : w.id; }, `[data-world="${w.id}"]`) }, "data-world": w.id }, icon("dots", 24)),
      open ? h("div", { class: "tools" }, tool("pencil", t("worlds.rename"), () => { this.show(() => { this.naming = w.id; }); this.el.querySelector<HTMLInputElement>("input")?.select(); }),
        w.swap && !w.land && home.running !== w.id ? tool("shuffle", t("save.swap"), () => void this.swap(w)) : null,
        home.shared.door === "open" && !w.land ? tool("friends", t("worlds.friends"), () => void this.bring(w)) : null, w.land ? null : tool("share", t("worlds.seed"), () => host.worlds.share(w.id)), tool("trash", t("worlds.delete"), () => void this.remove(w.id, w.name), "is-danger")) : null);
  }
  private async swap(w: WorldEntry): Promise<void> {
    if (!w.swap || !await this.ui.ask({ title: w.name, text: t("save.swap.note"), yes: t("save.swap"), no: t("common.back") })) return;
    this.open = null;
    this.ui.host.worlds.swap?.(w.id, w.swap);
  }
  private other(now: string): string { const all = t("worlds.names").split("|"); return all[(all.indexOf(now) + 1) % all.length]; }

  private unreadable({ id, bytes }: { id: string; bytes: number }): HTMLElement {
    return h("div", { class: "oc-world is-broken is-open" }, h("div", { class: "face" }, h("span", { class: "badge" }, icon("warn", 24)), h("b", null, t("worlds.unreadable")), h("span", null, t("worlds.unreadable.note", { kb: Math.max(1, Math.round(bytes / 1024)) }))),
      h("div", { class: "tools" }, h("button", { class: "oc-btn is-danger", type: "button", on: { click: () => void this.remove(id, t("worlds.unreadable"), true) } }, icon("trash", 20), t("worlds.delete"))));
  }
  private async bring(w: { id: string; name: string }): Promise<void> {
    if (await this.ui.ask({ title: t("friends.askBring", { name: w.name }), text: t("friends.bring.note"), yes: t("friends.bringYes"), no: t("friends.notNow") })) this.ui.host.friends.open({ bring: w.id });
  }
  private async remove(id: string, name: string, unread = false): Promise<void> {
    if (await this.ui.ask({ title: t("worlds.askDelete", { name }), text: t(unread ? "worlds.askUnreadable.note" : "worlds.askDelete.note"), yes: t("worlds.yesDelete"), no: t("worlds.keep"), danger: true })) { this.open = null; this.ui.host.worlds.remove(id); }
  }
}

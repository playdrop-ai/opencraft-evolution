import type { Nav } from "../../input/actions";
import { CODE_LETTERS as LETTERS, readCode } from "../../net/messages";
import { readLaunch, launchFromHash } from "../../platform/launch";
import { h } from "../dom";
import { icon } from "../icons";
import type { CrewView, SharedEntry } from "../model";
import { language, t, type TextKey } from "../text";
import { worldNote } from "../words";
import { KeptForm } from "./new-world";
import type { Page, UiContext } from "./screen";

/** Pasting an invite only fills in the code. Joining still takes an explicit press. */
export function inviteCode(text: string): string | null {
  const direct = readCode(text);
  if (direct || text.length > 2048) return direct;
  try {
    const url = new URL(text.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const values = url.searchParams.getAll("p");
    const launch = values.length === 0 ? launchFromHash(url.hash)
      : values.length === 1 && (url.hostname === "www.playdrop.ai" || url.hostname === "playdrop.ai") ? readLaunch(values[0]) : null;
    return launch?.kind === "room" ? readCode(launch.room) : null;
  } catch { return null; }
}

const partyLink = (text: string): boolean => /^https:\/\/(?:www\.)?playdrop\.ai\/party\/[^/\s?#]+/i.test(text.trim());

const plain = (text: string) => [...text.toUpperCase()].filter((c) => LETTERS.includes(c)).join("").slice(0, 8);
/** What stands in the field while somebody types: capitals, only letters that exist, a dash in the middle. */
export const codeText = (text: string): string => { const s = plain(text); return s.length > 4 ? `${s.slice(0, 4)}-${s.slice(4)}` : s; };

/** Everything about other people. Outside a shared world it opens doors, inside one it shows who is there. */
export class FriendsPage implements Page {
  readonly el = h("div", { class: "oc-friends oc-scroll" });
  private view: "start" | "new" = "start"; private readonly form = new KeptForm();
  private code = ""; private wrong: "friends.badCode" | "friends.partyLink" | null = null;
  constructor(private readonly ui: UiContext) {}
  hide(): void { this.view = "start"; this.form.drop(); this.wrong = null; }

  render(): void {
    const { crew, home } = this.ui;
    const { door } = home.shared, closed = (title: TextKey, note: TextKey) => h("div", { class: "oc-closed" }, icon("gate", 54), h("h3", null, t(title)), h("p", null, t(note)));
    this.el.dataset.view = crew ? "crew" : door !== "open" ? "closed" : this.view;
    if (crew) this.el.replaceChildren(...this.inside(crew));
    else if (door === "none") this.el.replaceChildren(closed("friends.closed", "friends.closed.note"));
    else if (door === "looking") this.el.replaceChildren(closed("friends.looking", "friends.looking.note"));
    else if (this.view === "new") this.el.replaceChildren(this.form.get({ taken: home.shared.worlds.map((w) => w.name), note: t("friends.open.note"), start: t("friends.openNew"), run: (c) => this.ui.host.friends.open(c), cue: () => this.ui.cue("pick") }),
      h("button", { class: "oc-btn is-quiet", type: "button", on: { click: () => this.show("start") } }, icon("back", 20), t("friends.title")));
    else this.el.replaceChildren(...this.outside());
  }
  nav(nav: Nav): boolean { if (nav !== "back" || this.view === "start") return false; this.show("start"); return true; }
  private show(view: "start" | "new"): void { this.view = view; this.form.drop(); this.ui.cue("move"); this.render(); this.el.scrollTop = 0; this.el.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true }); }

  // WebKit can leave a clicked button unfocused. Remember exactly which
  // command opened a question, even through a redraw of the friends list.
  private readonly commands = new WeakMap<HTMLElement, string>();
  private trigger(id: string, button: HTMLButtonElement): HTMLButtonElement {
    this.commands.set(button, id);
    button.addEventListener("click", () => button.focus({ preventScroll: true }), true);
    return button;
  }
  /** True means this button has a specific identity. Even if it disappeared,
   * never match a different world or player by text or position alone. */
  restoreCommand(previous: HTMLElement): boolean {
    const id = this.commands.get(previous);
    if (!id) return false;
    const same = [...this.el.querySelectorAll("button")].find((b) =>
      !b.disabled && this.commands.get(b) === id && b.textContent === previous.textContent);
    same?.focus({ preventScroll: true });
    return true;
  }

  // ---- Outside: three ways in ----------------------------------------------------------------------------------------

  private outside(): HTMLElement[] {
    const { home, host } = this.ui, here = home.worlds.find((w) => w.id === home.running);
    const wide = (name: string, text: string, run: () => void, cls = "", first = false) => h("button", { class: `oc-btn ${cls}`, type: "button", ...(first ? { "data-first": "" } : {}), on: { click: run } }, icon(name, 20), text);
    const others = home.worlds.filter((w) => w !== here && !w.land);
    const party = home.shared.party ? h("section", { class: "oc-door is-party" },
      this.trigger(`party:${home.running ?? ""}`, wide("friends", t(home.shared.startParty ? "title.friends" : "friends.party"), () => host.friends.party(), "is-main", true)),
      h("p", { class: "oc-muted", role: "status" }, home.shared.coming ?? t("friends.party.note"))) : null;
    const open = h("section", { class: "oc-door is-open" }, h("h3", null, icon("gate", 22), t("friends.open")), h("p", { class: "oc-muted" }, t("friends.open.note")),
      here ? this.trigger(`bring:${here.id}`, wide("friends", t("friends.bringHere", { name: here.name }), () => void this.bring(here), party ? "" : "is-main", !party)) : null,
      wide("plus", t("friends.openNew"), () => this.show("new"), here || party ? "" : "is-main", !here && !party),
      others.length ? h("details", { class: "oc-bring" }, h("summary", { class: "oc-btn" }, icon("copy", 20), t("friends.bring")), h("p", { class: "oc-muted" }, t("friends.bring.note")),
        others.map((w) => h("button", { class: "oc-line-btn", type: "button", on: { click: () => host.friends.open({ bring: w.id }) } }, icon(w.mode === "workshop" ? "wall" : "pick", 20), h("b", null, w.name), h("span", null, worldNote(w))))) : null);
    const join = this.join();
    const known = home.shared.worlds.length ? h("section", { class: "oc-door is-known" }, h("h3", null, icon("map", 22), t("friends.known")), home.shared.worlds.map((w) => h("div", { class: "oc-known" },
      h("button", { class: "oc-line-btn", type: "button", on: { click: () => host.friends.join(w.code) } }, icon(w.mode === "workshop" ? "wall" : "pick", 20), h("b", null, w.name || t("friends.unnamed")), h("span", null, w.mine ? `${codeText(w.code)} · ${t("friends.mine")}` : codeText(w.code))),
      this.trigger(`forget:${w.code}`, h("button", { class: "more", type: "button", "aria-label": `${t("friends.forget")}: ${w.name || codeText(w.code)}`, title: t("friends.forget"), on: { click: () => void this.forget(w) } }, icon("close", 20)))))) : null;
    const { waiting } = home.shared, line = (pic: string, text: string, ...more: HTMLElement[]) => h("div", { class: "oc-saveline is-calm" }, icon(pic, 22), h("p", null, text), ...more);
    // PlayDrop itself shows how to get an account when a guest walks up to a gate, so there is no button for it here.
    return [...(waiting ? [line("gate", `${t("friends.waiting")}. ${t("friends.waiting.note")}`, h("button", { class: "oc-btn is-main", type: "button", on: { click: () => host.friends.join(waiting) } }, t("friends.goThere")))] : []),
      ...(home.canSignIn ? [line("friends", t("friends.account"))] : []), h("div", { class: "oc-doors oc-meet" }, party, join, open, known)];
  }

  private join(): HTMLElement {
    const field = h("input", { class: "oc-field oc-code", type: "text", inputmode: "text", autocapitalize: "characters", autocomplete: "off", spellcheck: "false", enterkeyhint: "go", maxlength: "12", placeholder: "ABCD-EFGH", "aria-label": t("friends.code"), value: codeText(this.code) });
    const go = h("button", { class: "oc-btn is-main", type: "submit" }, t("friends.enter")), note = h("p", { class: "wrong", role: "alert" }, this.wrong ? t(this.wrong) : "");
    const put = (text: string) => { this.code = plain(text); field.value = codeText(this.code); this.wrong = null; note.textContent = ""; };
    field.addEventListener("paste", (event) => {
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      const code = inviteCode(text);
      // Small fragments can still be inserted at the caret. Never truncate a URL into an unrelated code.
      if (!code && /^[A-Za-z0-9-]{1,7}$/.test(text)) return;
      event.preventDefault();
      put(code ?? "");
      if (!code) { this.wrong = partyLink(text) ? "friends.partyLink" : "friends.badCode"; note.textContent = t(this.wrong); this.ui.cue("deny"); }
    });
    // Rewriting the field moves the caret to its end, so that only happens while the caret is there.
    field.addEventListener("input", () => { if (field.selectionStart === field.value.length) put(field.value); else this.code = plain(field.value); });
    const enter = (e: Event) => { e.preventDefault(); const code = readCode(field.value); if (code) this.ui.host.friends.join(code); else { this.wrong = "friends.badCode"; note.textContent = t(this.wrong); this.ui.cue("deny"); field.focus(); } };
    const keys = this.ui.hub.device === "pad" ? h("div", { class: "oc-letters", role: "group", "aria-label": t("friends.code") }, [...LETTERS].map((c) => h("button", { type: "button", on: { click: () => { put(this.code + c); this.ui.cue("pick"); } } }, c)),
      h("button", { type: "button", class: "erase", "aria-label": t("friends.erase"), on: { click: () => put(this.code.slice(0, -1)) } }, icon("back", 20))) : null;
    return h("form", { class: "oc-door is-join", on: { submit: enter } }, h("h3", null, icon("latch", 22), t("friends.join")), h("p", { class: "oc-muted" }, t("friends.join.note")), h("div", { class: "oc-fieldrow" }, field, go), note, keys);
  }

  private async bring(w: { id: string; name: string }): Promise<void> {
    if (await this.ui.ask({ title: t("friends.askBring", { name: w.name }), text: t("friends.askBring.note"), yes: t("friends.bringYes"), no: t("friends.notNow") })) this.ui.host.friends.open({ bring: w.id });
  }

  /** Leaving the list costs the code, and for a world of one's own the code is all there is. So it is asked first. */
  private async forget(w: SharedEntry): Promise<void> {
    const code = codeText(w.code);
    if (await this.ui.ask({ title: t("friends.askForget", { name: w.name || code }), text: t(w.mine ? "friends.askForget.mine" : "friends.askForget.note", { code }), yes: t("friends.forgetYes"), no: t("common.back"), danger: true })) this.ui.host.friends.forget(w.code);
  }

  // ---- Inside: who is here -------------------------------------------------------------------------------------------

  private inside(c: CrewView): HTMLElement[] {
    const role = (name: string) => language() === "en" || language() === "fr" ? name.toLowerCase() : name;
    const { host } = this.ui;
    const btn = (name: string, text: string, run: () => void, cls = "") =>
      this.trigger(`crew:${c.code}:${name}`, h("button", { class: `oc-btn ${cls}`, type: "button", on: { click: run } }, icon(name, 20), text));
    const sealed = c.ownerLock && !c.owner;
    const lock = h("button", { class: "oc-row oc-toggle", type: "button", role: "switch", "aria-checked": String(c.locked), on: { click: () => host.friends.lock(!c.locked) } }, h("span", null, t("friends.lock")), h("i", { "aria-hidden": "true" }));
    return [h("div", { class: "oc-doors" },
      h("section", { class: "oc-door is-here" }, h("h3", null, icon(c.mode === "workshop" ? "wall" : "pick", 22), c.name),
        h("p", { class: "oc-bigcode", "aria-label": `${t("friends.code")} ${[...c.code].join(" ")}` }, codeText(c.code)),
        sealed ? h("p", { class: "oc-muted" }, t("friends.ownerLock")) : this.trigger(`invite:${c.code}`,
          h("button", { class: "oc-btn is-main", type: "button", "data-first": "", on: { click: () => host.friends.invite() } }, icon("share", 20), t("friends.invite"))),
        btn("signal", t("friends.signals"), () => this.ui.go("signals")),
        !sealed && this.ui.home.shared.party ? btn("friends", t(this.ui.home.shared.startParty ? "title.friends" : "friends.party"), () => host.friends.party()) : null, this.ui.home.shared.coming ? h("small", { class: "oc-muted", role: "status" }, this.ui.home.shared.coming) : null,
        c.saved ? null : h("p", { class: "wrong" }, t("friends.unsaved")), btn("back", t("friends.leave"), () => host.leave())),
      h("div", { class: "oc-door-col" },
        h("section", { class: "oc-door is-crew" }, h("h3", null, icon("friends", 22), t("friends.crew"), h("small", null, t("friends.count", { n: c.members.length, max: 8 }))),
          h("ul", { class: "oc-crew" }, c.members.map((m) => h("li", { class: m.away ? "is-away" : "" }, h("i", { "aria-hidden": "true" }, icon(m.owner ? "key" : m.keeper ? "latch" : "friends", 18)),
            h("b", null, m.name), h("span", null, [m.you ? t("friends.you") : "", m.owner ? role(t("friends.owner")) : "", m.keeper && !m.owner ? role(t("friends.keeper")) : "", m.away ? t("friends.away") : ""].filter(Boolean).join(", ")),
            c.keeper && !m.you && !m.owner ? this.trigger(`send:${c.code}:${m.id}`,
              h("button", { class: "oc-btn", type: "button", on: { click: () => void this.sendAway(m, c.owner) } }, t("friends.sendAway"))) : null)))),
        (c.keeper && !sealed) || c.owner ? h("section", { class: "oc-door is-keeper" }, h("h3", null, icon("latch", 22), t("friends.keeper")), c.keeper ? lock : null, c.owner ? btn("leaf", t("friends.forgive"), () => host.friends.forgive()) : null, c.owner ? btn("trash", t("friends.remove"), () => void this.remove(c), "is-danger") : null) : null))];
  }
  /** What a stand-in decides holds for the evening; only the owner decides for longer. */
  private async sendAway(m: { id: number; name: string }, owner: boolean): Promise<void> {
    if (await this.ui.ask({ title: t("friends.askSend", { name: m.name }), text: t(owner ? "friends.askSend.note" : "friends.askSend.tonight"), yes: t("friends.sendAway"), no: t("friends.keepThem"), danger: true })) this.ui.host.friends.sendAway(m.id);
  }
  private async remove(c: CrewView): Promise<void> {
    if (await this.ui.ask({ title: t("friends.askRemove", { name: c.name }), text: t("friends.askRemove.note"), yes: t("worlds.yesDelete"), no: t("worlds.keep"), danger: true })) this.ui.host.friends.remove();
  }
}

export interface SignalChoice { id: string; icon: string; color?: string }
/** Words without typing: eight things to say and four ways to point. One press, and the player is back in the world. */
export class SignalsPage implements Page {
  readonly el = h("div", { class: "oc-signals" });
  constructor(private readonly ui: UiContext, private readonly says: readonly SignalChoice[], private readonly points: readonly SignalChoice[]) {}
  render(): void {
    const { friends } = this.ui.host, key = (n: number) => (this.ui.hub.device === "keyboard" ? h("span", { class: "oc-cap" }, String(n)) : null);
    this.el.replaceChildren(h("h3", null, t("signals.say")),
      h("div", { class: "says" }, this.says.map((s, i) => h("button", { type: "button", class: "oc-say", ...(i ? {} : { "data-first": "" }), on: { click: () => { this.ui.close(); friends.emote(s.id); } } }, key(i + 1), icon(s.icon, 26), h("span", null, t(`emote.${s.id}` as TextKey))))),
      h("h3", null, t("signals.point")),
      h("div", { class: "points" }, this.points.map((p) => h("button", { type: "button", class: "oc-say", style: `--dot:${p.color}`, on: { click: () => { this.ui.close(); friends.ping(p.id); } } }, h("i", { "aria-hidden": "true" }, icon(p.icon, 20)), h("span", null, t(`ping.${p.id}` as TextKey))))));
  }
  /** 1 to 8 say it at once. */
  digit(n: number): void { this.el.querySelectorAll<HTMLButtonElement>(".says button")[n - 1]?.click(); }
}

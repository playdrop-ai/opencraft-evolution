import { flag, h, Text } from "../dom";
import { icon } from "../icons";
import type { TagView } from "../model";

interface Tag { el: HTMLElement; name: Text; words: HTMLElement; said: string; shown: string; half: number; seen: boolean }

/** Friends' names and pings, pinned to their places in the world. Friends out of view get no tag; a ping stays on the rim. */
export class Tags {
  readonly el = h("div", { class: "oc-tags", "aria-hidden": "true" });
  private readonly tags = new Map<string, Tag>();

  update(list: readonly TagView[] | undefined, w: number, H: number, safe: { t: number; r: number; b: number; l: number }): void {
    for (const tag of this.tags.values()) tag.seen = false;
    for (const v of list ?? []) {
      const m = v.marker, ping = v.kind === "ping", inside = !m.behind && Math.abs(m.x) <= 1 && Math.abs(m.y) <= 1;
      if (!inside && !ping) continue;
      const tag = this.tags.get(v.id) ?? this.make(v);
      tag.seen = true;
      let x = (m.x * 0.5 + 0.5) * w, y = (0.5 - m.y * 0.5) * H;
      if (ping) {
        // Behind the camera the picture is mirrored; the rim below is where a turn begins.
        if (m.behind) { x = w - x; y = H; }
        x = Math.max(safe.l, Math.min(w - safe.r, x)); y = Math.max(safe.t, Math.min(H - safe.b, y));
      }
      const said = v.emote ? `${v.emote.icon}|${v.emote.text}` : "", shown = m.distance > 12 ? `${v.text}  ${Math.round(m.distance)} m` : v.text;
      tag.name.set(shown);
      if (said !== tag.said) { tag.said = said; tag.words.replaceChildren(...(v.emote ? [icon(v.emote.icon, 22), h("span", null, v.emote.text)] : [])); tag.words.hidden = !v.emote; }
      // Words stay whole: near the edge the tag leans back into the picture. Measured only when they change.
      if (tag.shown !== `${shown}|${said}`) { tag.shown = `${shown}|${said}`; tag.half = Math.max((tag.name.el as HTMLElement).offsetWidth, tag.words.offsetWidth) / 2 + 6; }
      x = Math.max(Math.min(tag.half, w / 2), Math.min(w - Math.min(tag.half, w / 2), x));
      tag.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      tag.el.style.opacity = ping ? "1" : (m.distance > 60 ? 0.45 : 1).toString();
      flag(tag.el, "is-away", !!v.away);
    }
    for (const [id, tag] of this.tags) if (!tag.seen) { tag.el.remove(); this.tags.delete(id); }
  }
  private make(v: TagView): Tag {
    const name = h("b"), words = h("span", { class: "says", hidden: true });
    const el = h("div", { class: `oc-tagged is-${v.kind}`, style: v.color ? `--dot:${v.color}` : undefined }, words, v.icon ? h("i", null, icon(v.icon, 20)) : null, name);
    this.el.append(el);
    const tag = { el, name: new Text(name), words, said: "", shown: "", half: 0, seen: true };
    this.tags.set(v.id, tag);
    return tag;
  }
}

/** A strip that stays while something goes on. Notes come and go; this one waits for the end of it. */
export class Banner {
  readonly el = h("div", { class: "oc-banner", role: "status", hidden: true });
  private shown = "";
  private folding = 0;
  show(v: { icon: string; text: string; busy?: boolean; short?: string } | null): void {
    const key = v ? `${v.icon}|${v.text}` : "";
    if (key === this.shown) return;
    this.shown = key; this.el.hidden = !v;
    clearTimeout(this.folding);
    if (!v) return;
    const words = h("span", null, v.text);
    this.el.replaceChildren(icon(v.icon, 22), words); flag(this.el, "is-busy", !!v.busy); flag(this.el, "is-short", false);
    // Read once, a lasting state needs only a reminder, not half the sky.
    if (v.short) this.folding = window.setTimeout(() => { words.textContent = v.short!; flag(this.el, "is-short", true); }, 8000);
  }
}

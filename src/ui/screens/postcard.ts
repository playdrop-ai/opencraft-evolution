/** A player assembles a picture from their own game. No background loads,
 * no room credentials and no upload until the native Share action. */
import { STYLES, type StyleId } from "../../contract";
import { h } from "../dom";
import { icon } from "../icons";
import { t } from "../text";
import { guidedLook } from "./looks";
import type { UiContext } from "./screen";

/** Two or three looks share a horizon. With four, show the whole frame
 * in each quadrant. Cover the same rectangle if the phone has turned. */
export function compose(canvas: HTMLCanvasElement, photos: ReadonlyMap<StyleId, ImageBitmap>): boolean {
  const order = STYLES.filter((id) => photos.has(id)), count = order.length;
  if (!count) return false;
  const first = photos.get(order[0])!, grid = count === 4, portrait = first.height > first.width;
  const limit = grid ? 2048 : 1600, grow = Math.min(grid ? 2 : 1, limit / Math.max(first.width, first.height));
  const w = canvas.width = Math.round(first.width * grow), h = canvas.height = Math.round(first.height * grow);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return false;
  const cols = grid ? 2 : portrait ? 1 : count, rows = grid ? 2 : portrait ? count : 1;
  order.forEach((id, i) => {
    const photo = photos.get(id)!, col = i % cols, row = Math.floor(i / cols);
    const x = Math.round(col * w / cols), y = Math.round(row * h / rows);
    const right = Math.round((col + 1) * w / cols), bottom = Math.round((row + 1) * h / rows);
    const width = grid ? right - x : w, height = grid ? bottom - y : h;
    const scale = Math.max(width / photo.width, height / photo.height);
    const dw = photo.width * scale, dh = photo.height * scale;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, right - x, bottom - y); ctx.clip();
    ctx.drawImage(photo, (grid ? x : 0) + (width - dw) / 2, (grid ? y : 0) + (height - dh) / 2, dw, dh);
    if (count > 1) {
      const rule = Math.max(1, Math.round(Math.min(w, h) / 440));
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      if (col) ctx.fillRect(x, y, rule, h);
      if (row) ctx.fillRect(x, y, w, rule);
      const size = Math.max(12, Math.round(Math.min(w, h) * (grid ? 0.019 : 0.026)));
      const name = t(`looks.${id}`);
      ctx.font = `bold ${size}px system-ui, sans-serif`;
      ctx.fillStyle = "rgba(10,15,21,0.68)";
      ctx.fillRect(x + size * 0.7, y + size * 0.7, ctx.measureText(name).width + size, size * 1.7);
      ctx.fillStyle = "white"; ctx.fillText(name, x + size * 1.2, y + size * 1.9);
    }
    ctx.restore();
  });
  return true;
}

export class Postcard {
  readonly el = h("div", { class: "oc-postcard" });
  private readonly canvas = h("canvas", { role: "img" });
  private readonly status = h("span", { role: "status", class: "oc-photo-state" });
  private readonly share = h("button", { type: "button", class: "oc-btn is-main" });
  private readonly file = h("button", { type: "button", class: "oc-chip" });
  private readonly photos = new Map<StyleId, ImageBitmap>();
  private readonly options = new Map<StyleId, HTMLButtonElement>();
  private shot?: { id: StyleId; controller: AbortController };
  private revision = 0;
  private blob?: Blob;
  private failed = false;
  private sharing = false;
  private readonly original: StyleId;
  private readonly temporary = new Set<StyleId>();
  private readonly queue = new Set<StyleId>();

  constructor(private readonly ui: UiContext, private readonly pick: (id: StyleId) => void, private readonly back: () => void) {
    this.original = ui.queued ?? ui.look;
    this.share.onclick = async () => {
      if (!this.blob || this.sharing || this.shot) return;
      this.sharing = true; this.update();
      try { await ui.host.postcard?.share(this.blob); }
      finally { this.sharing = false; this.update(); }
    };
    this.file.onclick = () => {
      if (!this.blob) return;
      const url = URL.createObjectURL(this.blob);
      h("a", { href: url, download: "OpenCraft.jpg" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
  }

  render(): void {
    const choose = h("div", { class: "oc-chips oc-photo-looks", role: "group", "aria-label": t("looks.title") });
    for (const id of STYLES) {
      const button = h("button", { type: "button", class: "oc-chip", "data-photo": id, on: { click: () => this.toggle(id) } }, t(`looks.${id}`));
      this.options.set(id, button);
      choose.append(button);
    }
    this.canvas.setAttribute("aria-label", t("photo.title"));
    this.share.replaceChildren(icon("share", 18), t("photo.share"));
    this.file.textContent = t("photo.save");
    const actions = h("div", { class: "oc-chips oc-photo-actions" },
      h("button", { type: "button", class: "oc-chip", "aria-label": t("common.back"), "data-first": "", on: { click: this.back } }, icon("back", 18)),
      this.ui.hosted ? null : this.file, this.share);
    this.el.replaceChildren(h("div", { class: "oc-photo-view" }, this.canvas, this.status),
      h("div", { class: "oc-photo-tools" }, choose, h("p", { class: "oc-muted" }, t(this.ui.crew ? "photo.live" : "photo.hint")), actions));
    this.update();
  }

  private toggle(id: StyleId): void {
    if (this.shot?.id === id) return;
    if (this.queue.delete(id)) { this.update(); return; }
    if (this.photos.has(id) && this.photos.size > 1) {
      this.photos.get(id)!.close(); this.photos.delete(id);
      this.failed = false; this.encode(); this.update(); return;
    }
    if (this.shot) { this.queue.add(id); this.update(); return; }
    // GameUI calls follow() for keys, controllers and these buttons alike.
    this.pick(id);
  }

  follow(id: StyleId): void {
    this.shot?.controller.abort();
    this.queue.delete(id);
    if (this.ui.looks[id].state !== "ready" && id !== this.original) this.temporary.add(id);
    const shot = this.shot = { id, controller: new AbortController() };
    this.failed = false;
    this.share.disabled = this.file.disabled = true;
    const focus = this.options.get(id);
    if (this.ui.hub.device !== "touch") focus?.focus({ preventScroll: true });
    const accept = (photo: ImageBitmap | null) => {
      if (this.shot !== shot) { photo?.close(); return; }
      this.shot = undefined;
      if (photo) {
        this.photos.get(id)?.close(); this.photos.set(id, photo);
        this.encode();
      } else this.failed = true;
      const next = this.queue.values().next().value;
      if (next) { this.queue.delete(next); this.pick(next); }
      this.update();
    };
    void this.ui.host.postcard!.capture(id, shot.controller.signal).then(accept, () => accept(null));
  }

  /** Prepare bytes before the player's gesture so the browser can open its share sheet immediately. */
  private encode(): void {
    const revision = ++this.revision;
    this.blob = undefined;
    if (!compose(this.canvas, this.photos)) { this.failed = true; return; }
    this.canvas.toBlob((blob) => {
      if (revision !== this.revision) return;
      this.blob = blob ?? undefined;
      if (!blob) this.failed = true;
      this.update();
    }, "image/jpeg", 0.96);
  }

  update(): void {
    const id = this.shot?.id;
    if (id && this.ui.looks[id].state === "failed" && this.ui.queued !== id) this.shot?.controller.abort();
    const loading = id ? this.ui.looks[id] : null;
    const text = this.failed ? t("photo.failed") : id && loading ? loading.state === "warming" ?
      t("looks.warming", { n: Math.round(loading.progress * 100) }) : t("photo.taking") : "";
    if (this.status.textContent !== text) this.status.textContent = text;
    const busy = !this.blob || !!this.shot || this.sharing;
    if (this.share.disabled !== busy) this.share.disabled = this.file.disabled = busy;
    for (const [key, button] of this.options) {
      button.disabled = guidedLook(this.ui, key);
      const pressed = String(this.photos.has(key));
      if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
      button.classList.toggle("is-waiting", key === id || this.queue.has(key));
    }
  }

  dispose(): void {
    this.shot?.controller.abort(); this.shot = undefined; this.revision++;
    for (const photo of this.photos.values()) photo.close();
    this.photos.clear(); this.blob = undefined;
    this.canvas.width = this.canvas.height = 1;
    this.queue.clear();
    if (this.ui.look !== this.original || this.ui.queued) this.pick(this.original);
    this.ui.host.postcard?.finish?.([...this.temporary]);
  }
}

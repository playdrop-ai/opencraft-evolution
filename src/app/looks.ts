/**
 * The four looks as the player sees them: which one is on, how warm the others are, and the interface and item
 * pictures that change along with the world. The simulation is never told.
 */
import { STYLES, type StyleId } from "../contract";
import { ICON_KEYS } from "../art/icons-keys";
import { ICON_RANK, IconQueue } from "../art/icons-queue";
import type { RenderCore } from "../render/core";
import type { StyleStatus } from "../render/types";
import type { GameUI } from "../ui";
import type { ShowIcon } from "../ui/pictures";

export class Looks {
  /** All looks share it, so nothing is painted twice. */
  readonly studio = new IconQueue();
  private core: RenderCore | null = null;
  private ui: GameUI | null = null;
  private primed = false;
  /** Asked for before there was a renderer. */
  private early: StyleId | null = null;
  private opening: StyleId | null = null;
  /** Milliseconds of the last few switches, from the press to the end of the wipe. */
  readonly times: { to: StyleId; ms: number }[] = [];

  /** May differ from the visible look while a saved choice loads or a fallback is showing. */
  private preferred: StyleId;
  constructor(public now: StyleId, private readonly chosen: (id: StyleId) => void) { this.preferred = now; }

  bindUi(ui: GameUI): void { this.ui = ui; ui.useIcons(this.showIcon); }
  /** Remember which style the device is building while a cloud save can still arrive. */
  initialStyle(): StyleId { this.opening = this.now; return this.now; }

  restore(id: StyleId): void {
    this.preferred = id;
    if (this.core) { this.pick(id); return; }
    // Loading settings clears the menu's pending choice. Only queue a switch if a different look is already starting.
    this.early = this.opening && this.opening !== id ? id : null;
    this.now = id;
    this.ui?.setLook(id);
  }

  bindCore(core: RenderCore): void {
    this.core = core;
    this.opening = null;
    const asked = this.early;
    this.early = null;
    if (asked) this.pick(asked);
  }

  /** Never makes the page wait: the picture is painted by a worker and arrives a moment later. */
  readonly showIcon: ShowIcon = showing(this.studio, () => this.now);

  /** The player asks for a look. A cold one starts by itself once it is warm: the interface asks again then. One that failed is built anew. */
  pick(id: StyleId): void {
    if (!this.core) { this.early = id; return; }
    this.asked = id;
    if (this.away) { this.core.switchStyle(id); return; }
    // Picking the current look cancels any queued switch in the renderer too.
    if (this.core.switchStyle(id) || this.core.styles.active === id) this.show(id);
  }
  private show(id: StyleId): void { if (this.shown(id) || this.preferred !== id) this.confirm(id); }
  private confirm(id: StyleId): void { this.preferred = id; this.chosen(id); }
  /** The picture is gone. What the player picks until it is back comes back with it. */
  private away = false; private asked: StyleId | null = null;
  lost(): void {
    this.away = true;
    // Keep the outstanding choice, but drop readiness for the old GPU.
    for (const id of STYLES) this.onStatus({ id, state: "unloaded", progress: 0 });
  }
  /** A look is on screen again, after lost graphics for instance. Unless the player asked for it meanwhile, their own choice stays as it was. */
  shown(id: StyleId): boolean {
    if (this.away && this.asked === id) this.confirm(id);
    this.away = false; this.asked = null;
    if (id === this.now) return false;
    this.now = id;
    this.ui?.setLook(id);
    return true;
  }

  /** A fresh renderer gets a fresh set of styles, even ones the previous device rejected. */
  resetStatus(): void {
    this.asked = null;
    for (const id of STYLES) this.onStatus({ id, state: "unloaded", progress: 0 });
  }
  onStatus(s: StyleStatus): void {
    if (s.state === "failed" && s.id === this.asked) this.asked = null;
    this.ui?.setLookStatus(s.id, { state: s.state === "unloaded" ? "waiting" : s.state, progress: s.progress });
  }
  onSwitched(to: StyleId, ms: number): void {
    if (this.core?.styles.active === to && !this.away) this.show(to);
    this.times.push({ to, ms });
    if (this.times.length > 20) this.times.shift();
  }

  /** Prepare late character layers without downloading any other style at startup. */
  prime(): void {
    if (this.primed || !this.core) return;
    this.primed = true;
    void this.core.warmOthers(false);
  }

  /** The first cold switch can take longer than mining two logs on a phone.
   * Give just Voxel a head start while a new builder finishes the first task.
   * The renderer can use spare frames. Only an explicit choice starts a wipe,
   * persists a preference or counts towards discovering a look. */
  private offered = false;
  prepareFirstLook(device: { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } }): void {
    if (this.offered || this.away || !this.core?.canWarmAhead || this.now !== "pixel") return;
    const s = this.core.styles;
    if (s.active !== "pixel" || s.pending || s.waiting || s.switching || s.warming) return;
    this.offered = true;
    const { connection, deviceMemory } = device;
    if ((this.core.caps?.mobile && !connection && !deviceMemory) ||
        connection?.saveData || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? "") ||
        (deviceMemory !== undefined && deviceMemory <= 2)) return;
    // A manual request can retry a failed load. Never start a retry loop here.
    if (s.status("voxel").state === "unloaded") void s.prepare("voxel").catch(() => {});
  }

  /** What was asked for ahead of time already. */
  private warmFor = "";
  /** Asks for item pictures nobody looks at yet: what the player carries in every look, then all others in this one. Cheap to call often. */
  warmIcons(carried: readonly string[]): void {
    const now = `${this.now}/${[...new Set(carried)].sort().join()}`;
    if (now === this.warmFor) return;
    this.warmFor = now;
    for (const id of [this.now, ...STYLES.filter((s) => s !== this.now)]) this.studio.warm(carried, id, ICON_RANK.soon);
    this.studio.warm(ICON_KEYS, this.now);
  }
  dispose(): void { this.studio.dispose(); }
}

/** Puts item pictures into <img>s in the look `now` names. A picture that only had to come soon moves up once it is in view. */
export const showing = (studio: IconQueue, now: () => StyleId): ShowIcon => (img, item, soon) => studio.show(img, item, now(), soon ? ICON_RANK.soon : ICON_RANK.seen);

import { h, svg } from "../dom";

/** Seconds a sign stays whole and how long it takes to go, and the most that show at once. */
const HOLDS = 0.6, FADES = 0.9, MOST = 3;
/** Where somebody stands and looks. */
export interface Eye { x: number; z: number; yaw: number }

/** The way to a place, clockwise from straight ahead: 0 lies in front, a quarter turn to the right, half a turn behind. Pure, for tests. */
export function bearing(eye: Eye, x: number, z: number): number {
  const dx = x - eye.x, dz = z - eye.z, s = Math.sin(eye.yaw), c = Math.cos(eye.yaw);
  return Math.atan2(dx * c - dz * s, -dx * s - dz * c);
}

/**
 * The side a blow came from: an arc round the middle and a red glow at the rim. It stays with the place, so whoever turns round sees it
 * wander to the front, and knows that they have turned far enough.
 */
export class Blows {
  readonly el = h("div", { class: "oc-blows", "aria-hidden": "true" });
  private readonly signs = Array.from({ length: MOST }, () => {
    const arc = svg("svg", { viewBox: "-100 -100 200 200", class: "arc" }, svg("path", { d: "M-40-85A94 94 0 0 1 40-85A300 300 0 0 0-40-85Z" })) as SVGElement, glow = h("i", null);
    this.el.append(glow, arc); arc.style.display = glow.style.display = "none";
    return { arc, glow, x: 0, z: 0, left: 0 };
  });
  /** A blow from a place, just now. The oldest sign makes room. Another blow from almost the same side renews the sign it has. */
  add(x: number, z: number, eye: Eye | null): void {
    const near = eye && this.signs.find((s) => s.left > 0 && Math.cos(bearing(eye, s.x, s.z) - bearing(eye, x, z)) > 0.9);
    Object.assign(near || this.signs.reduce((a, b) => (b.left < a.left ? b : a)), { x, z, left: HOLDS + FADES });
  }
  clear(): void { for (const s of this.signs) if (s.left > 0) { s.left = 0; s.arc.style.display = s.glow.style.display = "none"; } }
  update(eye: Eye, w: number, H: number, dt: number): void {
    for (const s of this.signs) {
      if (s.left <= 0) continue;
      s.left -= dt;
      const on = s.left > 0; s.arc.style.display = s.glow.style.display = on ? "" : "none";
      if (!on) continue;
      const a = bearing(eye, s.x, s.z), dx = Math.sin(a), dy = -Math.cos(a), k = Math.min(w / 2 / Math.max(1e-4, Math.abs(dx)), H / 2 / Math.max(1e-4, Math.abs(dy))), o = Math.min(1, s.left / FADES).toFixed(2);
      s.arc.style.transform = `translate(-50%, -50%) rotate(${a.toFixed(3)}rad)`; s.arc.style.opacity = o;
      s.glow.style.transform = `translate(-50%, -50%) translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`; s.glow.style.opacity = o;
    }
  }
}

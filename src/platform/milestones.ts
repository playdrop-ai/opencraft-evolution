/** Named firsts in one visit. Account, room, seed, item and input data never cross this boundary.
 * A supporting PlayDrop web host supplies its own clock, attempt and activity checks. */
export type Milestone =
  | "playable" | "new_world" | "continue_world" | "first_break" | "first_collect" | "first_place" | "first_craft"
  | "party_join" | "party_together" | "style_1" | "style_2" | "style_3";

const HOSTS = new Set(["https://www.playdrop.ai", "https://playdrop.ai", "https://preview.playdrop.ai"]);

/** Listen before SDK init. Standalone, native and older hosts need no special handling. */
export function milestoneSink(w: Window): (name: Milestone) => void {
  if (!w.parent || w.parent === w) return () => {};
  let host = "";
  const init = (e: MessageEvent) => {
    if (e.source !== w.parent || !HOSTS.has(e.origin) || e.data?.type !== "host:init") return;
    host = e.data.payload?.capabilities?.gameplayMilestoneContext === true ? e.origin : "";
  };
  w.addEventListener("message", init);
  return (name) => {
    if (host) w.parent.postMessage({ type: "client:gameplay-milestone", payload: name }, host);
  };
}

/** Also mark local browser traces for profiling the packaged game without a host. */
export class Milestones {
  private readonly seen = new Set<Milestone>();
  constructor(private readonly send?: (name: Milestone) => void) {}

  mark(name: Milestone): void {
    if (this.seen.has(name)) return;
    this.seen.add(name);
    try { performance.mark("opencraft." + name); } catch { /* performance marks are optional */ }
    try { this.send?.(name); } catch { /* a detached frame cannot interrupt play */ }
  }
}

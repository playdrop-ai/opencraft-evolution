/** First-world goals are personal, including in a room. Only the local maker's
 * actions count. All three counters advance even if the player crafts first. */
import { SLOT, STYLES, type SimEvent, type StyleId } from "../contract";
import { placedBlock } from "../content/items";
import { RECIPE, layOut } from "../content/recipes";
import type { CloudSaves, Platform } from "../platform";
import type { Sim } from "../sim";
import type { DiscoveryView } from "../ui";

type Progress = Pick<CloudSaves, "goal" | "raiseGoal">;
type Marks = Pick<Platform["milestones"], "mark">;
type Visit = "new_world" | "continue_world" | "party_join";
const GUIDE = "styleGuide", DUG = "styleDug", SET = "styleSet", MADE = "styleMade", SHOWN = "styleShown";
// Three logs: two for the start of a wall, one for a first batch of planks.
const BREAK = 3, PLACE = 2, BUILD = 12, OFFER_SECONDS = 12;
const total = (counts: Record<string, number>) => Object.values(counts).reduce((n, v) => n + v, 0);
const watched = { voxel: "style_1", toon: "style_2", real: "style_3" } as const;

export class Discovery {
  private placed: number;
  private beaten: number;
  private crafted: number;
  private pickedUp = false;
  private entered = false;
  private together = false;
  private offerTime = 0;
  private craftCheck = 0;
  private craftable = false;
  private style: StyleId | null = null;
  private guided = false;

  constructor(private readonly sim: Sim, private readonly saves: Progress, private readonly marks: Marks,
    private readonly visit: Visit, private readonly returning: boolean) {
    this.placed = sim.stats.placed;
    this.beaten = total(sim.stats.beaten);
    this.crafted = total(sim.stats.made);
  }

  /** Called only after a rendered frame with working controls. Staying on the title,
   * loading a world, opening a room picker and being in a party lobby don't count. */
  playing(look: StyleId, withFriend: boolean): void {
    if (!this.entered) {
      this.entered = true;
      this.marks.mark("playable");
      this.marks.mark(this.visit);
      const started = this.saves.goal(GUIDE);
      if (!started) this.saves.raiseGoal(GUIDE, this.returning || look !== "pixel" ? 2 : 1);
      this.guided = this.saves.goal(GUIDE) === 1;
    }
    if (!this.together && this.visit === "party_join" && withFriend) {
      this.together = true;
      this.marks.mark("party_together");
    }
    if (this.style !== look) {
      // A choice on the title, with hints off or from synced settings must
      // stay available after the guide becomes visible again.
      if (this.guided && STYLES.indexOf(look) > this.unlocked()) this.skip();
      this.style = look;
      if (look !== "pixel") this.marks.mark(watched[look]);
    }
  }

  skip(): void { this.guided = false; this.saves.raiseGoal(GUIDE, 2); }

  /** Inventory pickups come from the simulation after the item fitted, never from a
   * mining animation. A restored stack or a Creative catalogue selection isn't a pickup. */
  after(events: readonly SimEvent[]): void {
    const { stats, player } = this.sim;
    let broken = 0, checkCraft = false;
    for (const e of events) {
      if (e.type === "blockChanged" && e.by === player.id && e.edit.before !== 0 && e.edit.state === 0) broken++;
      if (e.type === "pickup" && e.count > 0 && !this.pickedUp && placedBlock(e.item) !== 0) {
        this.pickedUp = true;
        this.marks.mark("first_collect");
      }
      if (e.type === "pickup") this.craftCheck = 0;
      if (e.type === "crafted") checkCraft = true;
    }
    if (broken) {
      this.marks.mark("first_break");
      if (this.guided) this.saves.raiseGoal(DUG, Math.min(BREAK, this.saves.goal(DUG) + broken));
    }
    if (stats.placed > this.placed) {
      this.marks.mark("first_place");
      if (this.guided) this.saves.raiseGoal(SET, Math.min(BUILD, this.saves.goal(SET) + stats.placed - this.placed));
      this.placed = stats.placed;
    }
    if (checkCraft && total(stats.made) > this.crafted) {
      this.crafted = total(stats.made);
      this.marks.mark("first_craft");
      if (this.guided) this.saves.raiseGoal(MADE, 1);
    }
    // A room can deliver our kill count several seconds after the defeat event.
    if (this.guided && !this.saves.goal(MADE) && total(stats.beaten) > this.beaten) {
      this.saves.raiseGoal(MADE, 1);
    }
  }

  private unlocked(): number {
    const s = this.saves, placed = s.goal(SET);
    if (s.goal(DUG) < BREAK) return 0;
    if (placed < PLACE) return 1;
    return s.goal(MADE) || (this.sim.mode === "workshop" && placed >= BUILD) ? 3 : 2;
  }

  private canMake(seconds: number): boolean {
    this.craftCheck -= seconds;
    if (this.craftCheck > 0) return this.craftable;
    this.craftCheck = .4;
    const held = new Map<string, number>(), slots = this.sim.player.slots;
    for (let i = 0; i < SLOT.armor; i++) {
      const s = slots[i];
      if (s) held.set(s.item, (held.get(s.item) ?? 0) + s.count);
    }
    const has = (id: string) => held.get(id) ?? 0;
    this.craftable = [...this.sim.cards].some(id => RECIPE[id] && layOut(RECIPE[id], 2, has));
    return this.craftable;
  }

  /** Allow time to decline any switch. No timed lock, lost progress, forced
   * renderer download, camera reset or world reload. Offers pause with the game. */
  view(seconds: number, offerVisible = true): DiscoveryView | undefined {
    const s = this.saves;
    if (!this.guided || s.goal(GUIDE) !== 1) return;
    const dug = s.goal(DUG), placed = s.goal(SET), creative = this.sim.mode === "workshop";
    const unlocked = this.unlocked();
    const actual = this.style ? STYLES.indexOf(this.style) : 0;
    if (actual > s.goal(SHOWN)) {
      s.raiseGoal(SHOWN, actual);
      this.offerTime = 0;
    }
    const shown = s.goal(SHOWN);
    if (shown < unlocked) {
      const pending = STYLES[shown + 1];
      if (offerVisible) this.offerTime += seconds;
      if (this.style !== pending && this.offerTime < OFFER_SECONDS) {
        return { unlocked, target: pending, ready: true, done: 1, need: 1, hint: "try" };
      }
      s.raiseGoal(SHOWN, shown + 1);
      this.offerTime = 0;
      return this.view(0);
    }
    if (unlocked === 3) { this.skip(); return; }
    const { player } = this.sim, inHand = player.slots[player.slot]?.item;
    const hasBlock = !!inHand && !!placedBlock(inHand);
    const pickup = !creative && !hasBlock && this.sim.drops.some(d => placedBlock(d.item) &&
      Math.abs(d.x - player.x) < 6 && Math.abs(d.z - player.z) < 6 && Math.abs(d.y - player.y) < 5);
    if (!unlocked) return { unlocked, target: "voxel", ready: false, done: dug, need: BREAK, hint: pickup ? "pickup" : "break" };
    if (unlocked === 1) return { unlocked, target: "toon", ready: false, done: placed, need: PLACE,
      hint: hasBlock ? "place" : pickup ? "pickup" : player.slots.some(c => c && placedBlock(c.item)) ? "select" : "collect" };
    return { unlocked, target: "real", ready: false, done: creative ? placed : 0, need: creative ? BUILD : 1, hint: creative ? "build" : this.canMake(seconds) ? "craft" : pickup ? "pickup" : "timber" };
  }
}

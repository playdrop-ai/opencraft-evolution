/**
 * A pack without a world, for the page tools and the tests of the pack page: the slots of one player and one open box, with the
 * very rules of src/sim working on them. What is thrown out is only noted down. The game itself never imports this.
 */
import { CARRIED, GRID, SLOT, type Command, type SimEvent, type Stack } from "../../contract";
import type { Sim } from "../../sim/sim";
import type { Maker } from "../../sim/maker";
import { bagCommand } from "../../sim/bag";
import { discover, gridMakes } from "../../sim/crafting";
import { createFurnace, furnaceView, tendFurnace } from "../../sim/furnace";
import { addItem, copySlots, emptySlots, stackOf, type Slots } from "../../sim/inventory";
import type { HudState, OpenStation, OpenView, Slot } from "../model";

const CHEST_SLOTS = 27;
export class PretendBag {
  readonly seen = new Set<string>(); readonly known = new Set<string>();
  readonly fell: Stack[] = [];
  private readonly own: Slots = emptySlots(SLOT.grid + GRID);
  private readonly chest: Slots = emptySlots(CHEST_SLOTS);
  private readonly furnace = createFurnace(0);
  private clock = 0;
  /** The few parts of a simulation and of a player that the rules of the pack look at. */
  private readonly sim: Sim;
  private readonly maker = { slots: this.own, slot: 0, health: 20, food: 20, x: 0, y: 0, z: 0 } as unknown as Maker;

  constructor(creative = false, emit: (e: SimEvent) => void = () => undefined) {
    this.sim = {
      mode: creative ? "workshop" : "journey", open: null, seen: this.seen, cards: this.known, stats: { made: {}, found: {}, smelted: {} }, emit,
      openBox: () => this.box, throwOut: (s: Stack) => this.fell.push(s),
      toss: (item: string, count: number, _x: number, _y: number, _z: number, _scatter: boolean, wear?: number) => this.fell.push(stackOf(item, count, wear)),
    } as unknown as Sim;
  }
  set creative(on: boolean) { (this.sim as { mode: string }).mode = on ? "workshop" : "journey"; }
  get station(): OpenStation | null { return (this.sim.open?.station as OpenStation | undefined) ?? null; }
  set station(s: OpenStation | null) { this.sim.open = s && { station: s, x: 0, y: 0, z: 0 }; }
  private get box(): Slots | null { return this.station === "chest" ? this.chest : this.station === "furnace" ? this.furnace.slots : null; }

  /** What lies in a slot, by its number in the contract. */
  at(slot: number): Slot {
    if (slot === SLOT.result) { const made = gridMakes(this.sim, this.maker)?.gives; return made ? { ...made } : null; }
    return (slot >= SLOT.box ? this.box?.[slot - SLOT.box] : this.own[slot]) ?? null;
  }
  put(slot: number, item: string, count = 1, wear?: number): this { this.lay(slot, stackOf(item, count, wear)); this.meet(item); return this; }
  lay(slot: number, s: Slot): void { if (slot < SLOT.box) this.own[slot] = s; else if (this.box) this.box[slot - SLOT.box] = s; }
  meet(item: string): void { discover(this.sim, item); }
  /** Picks something up from the ground. */
  gain(item: string, count: number): void { addItem(this.own, item, count); this.meet(item); }
  /** Lights the furnace: how much of the fuel is left, and how far the thing on top has come, 0..1. */
  light(burn: number, cook: number): void { Object.assign(this.furnace, { full: 4800, burn: burn * 4800, cook: cook * 600 }); }

  get slots(): Slot[] { return copySlots(this.own.slice(0, CARRIED)); }
  get grid(): Slot[] { return copySlots(this.own.slice(SLOT.grid, SLOT.grid + GRID)); }
  /** Everything there is, for a count. */
  get all(): Slot[] { return [...this.own, ...(this.box ?? [])]; }
  get open(): OpenView | null {
    if (!this.station) return null;
    const { burn, cook } = furnaceView(this.furnace);
    return { station: this.station, slots: copySlots(this.box ?? []), burn, cook };
  }
  /** Writes what the page reads. */
  show(s: HudState): void { s.slots = this.slots; s.grid = this.grid; s.open = this.open; s.known = this.known; }
  run(c: Command, chosen = 0): void { this.maker.slot = chosen; bagCommand(this.sim, this.maker, c); }
  /** The furnace works on. */
  tick(dt: number): void { this.clock += dt * 60; tendFurnace(this.furnace, Math.floor(this.clock)); }
}

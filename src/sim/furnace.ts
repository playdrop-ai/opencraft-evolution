/**
 * A furnace: what is in it, and how far it has come. It keeps no clock of its own, only the tick up to which it has been worked
 * out, so it is just as far along whether somebody watched it every tick or came back after an hour. A piece of fuel is lit only
 * when there is something to smelt and room for what comes of it.
 */
import type { FurnaceView } from "../contract";
import { itemDef } from "../content/items";
import { fuelOf, smeltOf } from "../content/recipes";
import { copySlots, emptySlots, limitOf, stackOf, type Slots } from "./inventory";
import { seconds } from "./tuning";

export interface Furnace {
  /** What is smelted, fuel, and what is done. */
  slots: Slots;
  /** Ticks left of the piece of fuel that burns, ticks it had, and ticks the thing in it has been cooking. */
  burn: number; full: number; cook: number;
  /** The tick up to which all this holds. */
  at: number;
}
export const FURNACE_SLOTS = 3;
const INPUT = 0, FUEL = 1, OUTPUT = 2;
export const createFurnace = (tick: number): Furnace => ({ slots: emptySlots(FURNACE_SLOTS), burn: 0, full: 0, cook: 0, at: tick });

/** What the thing on top becomes, when it is of use and there is room below. */
function turnsTo(f: Furnace): { gives: string; ticks: number } | null {
  const input = f.slots[INPUT], smelt = input && smeltOf(input.item), out = f.slots[OUTPUT];
  if (!smelt || (out && (out.item !== smelt.gives || out.count >= limitOf(smelt.gives)))) return null;
  return { gives: smelt.gives, ticks: seconds(smelt.seconds) };
}
/** Lights the next piece of fuel. A bucket of lava leaves its bucket. */
function light(f: Furnace): boolean {
  const s = f.slots[FUEL], secs = s ? fuelOf(s.item) : 0;
  if (!s || secs <= 0) return false;
  const leaves = itemDef(s.item)?.leaves;
  s.count--;
  if (s.count <= 0) f.slots[FUEL] = leaves ? stackOf(leaves, 1) : null;
  f.burn = f.full = seconds(secs);
  return true;
}
/**
 * Works a furnace on to a tick. Goes from one event to the next, so an hour costs no more than a second. A room plays its makers one after the
 * other, each some ticks into the same step: whoever comes with an earlier tick finds the work done and must not turn the clock back for it.
 */
export function tendFurnace(f: Furnace, tick: number): void {
  if (tick <= f.at) return;
  let left = tick - f.at;
  f.at = tick;
  while (left > 0) {
    const turns = turnsTo(f);
    if (!turns) { f.cook = 0; f.burn = Math.max(0, f.burn - left); return; }
    if (f.burn <= 0 && !light(f)) { f.cook = Math.max(0, f.cook - left * 2); return; }
    const step = Math.min(left, f.burn, turns.ticks - f.cook);
    left -= step; f.burn -= step; f.cook += step;
    if (f.cook < turns.ticks) continue;
    f.cook = 0;
    const input = f.slots[INPUT]!, out = f.slots[OUTPUT];
    if (--input.count <= 0) f.slots[INPUT] = null;
    if (out) out.count++; else f.slots[OUTPUT] = stackOf(turns.gives, 1);
  }
}
/** Whether anything is still going on in it, so that somebody has to look again. */
export const isBusy = (f: Furnace): boolean => f.burn > 0 || (!!turnsTo(f) && fuelOf(f.slots[FUEL]?.item ?? "") > 0);
/** Whether a thing may lie in one of its slots: on top what it can smelt, below what burns, and nothing is ever put where the work comes out. */
export const furnaceTakes = (slot: number, item: string): boolean => (slot === INPUT ? !!smeltOf(item) : slot === FUEL ? fuelOf(item) > 0 : false);
export function furnaceView(f: Furnace): FurnaceView {
  const [input, fuel, output] = copySlots(f.slots), turns = turnsTo(f);
  return { input, fuel, output, burn: f.full ? f.burn / f.full : 0, cook: turns ? f.cook / turns.ticks : 0 };
}

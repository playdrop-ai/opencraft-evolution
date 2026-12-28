/**
 * The hand on the pack page: what a press, a drag, a held finger or a button means. Mouse, touch and the focus of keys and
 * controllers all end here, so all three can do the same. No DOM, so the tests can play it through.
 */
import { SLOT, type Command } from "../../contract";
import type { UiCue } from "../model";
import { LIST, allSlots, gather, handfulOf, landing, most, pick, put, spread, stillHeld, takes, toBar, type At, type Deed, type Held, type Place } from "./slots";

export interface Bench {
  at: At;
  readonly place: Place;
  send(command: Command): void;
  cue(name: UiCue): void;
  now(): number;
}
/** Two presses on the same slot within this time are one double press. */
const TWICE = 300;
type Press =
  | { kind: "pick"; from: number }
  | { kind: "put"; start: number }
  | { kind: "send"; seen: Set<number> }
  | { kind: "out"; one: boolean }
  /** A finger that has neither moved nor rested long enough to mean anything but a tap. */
  | { kind: "finger"; slot: number | null };

export class Hand {
  held: Held | null = null;
  /** The slots a drag has gone over so far, for the shares that are shown. `one`: a single thing goes to each. */
  over: number[] = []; one = false;
  /** What is held follows the pointer. After a tap it stays where it is, with a mark on it. */
  carried = false;
  private press: Press | null = null;
  private last = { slot: NaN, time: -Infinity };
  constructor(private readonly bench: Bench) {}

  // ---- mouse ----
  down(slot: number | null, second: boolean, shift: boolean): void {
    const { at, place } = this.bench, now = this.bench.now(), twice = !second && slot === this.last.slot && now - this.last.time < TWICE;
    this.last = { slot: NaN, time: -Infinity };
    if (slot === null) { this.press = { kind: "out", one: second }; return; }
    if (shift && !second) { this.across(slot); this.press = { kind: "send", seen: new Set([slot]) }; return; }
    if (slot === SLOT.result) { this.press = null; this.takeResult(); return; }
    if (this.held && twice && this.held.from === slot) { this.do(gather(this.held, allSlots(place), at)); return; }
    if (!this.held) {
      if (!this.lift(slot, second)) return;
      this.carried = true; this.press = { kind: "pick", from: slot };
      if (!second) this.last = { slot, time: now };
      return;
    }
    this.press = { kind: "put", start: slot }; this.one = second; this.over = takes(this.held, slot, place, at) ? [slot] : [];
  }
  /** The pointer is over another slot now, or over none. */
  move(slot: number | null): void {
    const { press, held } = this;
    if (slot === null || !press) return;
    if (press.kind === "send") { if (!press.seen.has(slot)) { press.seen.add(slot); if (slot !== SLOT.result) this.across(slot, true); } }
    else if (press.kind === "put" && held && !this.over.includes(slot) && this.over.length < held.count && takes(held, slot, this.bench.place, this.bench.at)) this.over.push(slot);
  }
  /** `outside`: off the page altogether, where things are thrown. */
  up(slot: number | null, outside: boolean): void {
    const { press, over, one } = this;
    this.press = null; this.over = [];
    if (!press || !this.held) return;
    if (press.kind === "out") { if (outside) this.throwHeld(press.one ? 1 : this.held.count); }
    else if (press.kind === "pick") { if (outside) this.throwHeld(this.held.count); else if (slot !== null && slot !== press.from && slot !== SLOT.result) this.set(slot, this.held.count, true); }
    else if (press.kind === "put") { if (over.length > 1) this.do(spread(this.held, over, one, this.bench.place, this.bench.at)); else this.set(press.start, one ? 1 : this.held.count, true); }
  }
  cancel(): void { this.press = null; this.over = []; if (this.carried && this.held?.from !== LIST) this.free(); }

  // ---- touch ----
  touch(slot: number | null): void { this.press = { kind: "finger", slot }; }
  /** The finger has left the spot where it came down: now it drags. */
  slide(): void {
    const { press } = this;
    if (press?.kind !== "finger") return;
    const from = press.slot;
    this.press = null;
    if (from === null || from === SLOT.result) return;
    if (this.held && this.held.from !== from && takes(this.held, from, this.bench.place, this.bench.at)) { this.press = { kind: "put", start: from }; this.one = false; this.over = [from]; }
    else { this.held = null; if (this.lift(from, false)) { this.carried = true; this.press = { kind: "pick", from }; } }
  }
  /** The finger has gone up. A drag that ends nowhere changes nothing: fingers slip. */
  lifted(slot: number | null): void {
    const { press } = this;
    if (press?.kind === "finger") { this.press = null; this.tap(press.slot); }
    else if (press?.kind === "pick") { this.press = null; if (slot !== null && slot !== press.from && slot !== SLOT.result) this.set(slot, this.held?.count ?? 0, false); this.free(); }
    else if (press) this.up(slot, false);
  }
  /** The finger rests. It takes half, or sets down one more each time. True while going on makes sense. */
  rest(): boolean {
    const { press } = this;
    if (press?.kind !== "finger" && press !== null) return false;
    const slot = press ? press.slot : this.resting;
    this.press = null; this.resting = slot;
    if (slot === null) return false;
    if (slot === SLOT.result) { this.across(slot); return false; }
    return this.half(slot) && !!this.held && this.held.from !== slot;
  }
  private resting: number | null = null;
  private tap(slot: number | null): void {
    const now = this.bench.now(), twice = slot === this.last.slot && now - this.last.time < TWICE;
    this.last = { slot: NaN, time: -Infinity };
    if (slot === null) { this.free(); return; }
    if (slot !== SLOT.result && twice) { this.free(); this.across(slot); return; }
    const had = this.held;
    this.accept(slot);
    if (!had && this.held) this.last = { slot, time: now };
  }

  // ---- one slot at a time: taps, keys and controllers ----
  /** Takes what lies there, or sets down what is held. */
  accept(slot: number): void {
    this.carried = false;
    if (slot === SLOT.result) this.makeOne();
    else if (!this.held) this.lift(slot, false);
    else if (this.held.from === slot) this.free();
    else this.set(slot, this.held.count, false);
  }
  /** Takes half of it, or sets down a single one. */
  half(slot: number): boolean {
    this.carried = false;
    if (slot === SLOT.result) { this.makeOne(); return false; }
    return this.held && this.held.from !== slot ? this.set(slot, 1, false) : ((this.held = null), this.lift(slot, true));
  }
  /** Sends a stack across: to the box and back, from the bar to the pack and back, armor to where it is worn. */
  across(slot: number, quiet = false): void {
    if (!this.bench.at(slot)) { if (!quiet) this.bench.cue("deny"); return; }
    if (this.held?.from === slot) this.free();
    this.bench.send({ type: "sendStack", from: slot }); this.bench.cue(slot === SLOT.result ? "make" : "drop");
  }
  /** Throws what is held, or one of what lies there. */
  throwFrom(slot: number | null, all: boolean): void {
    if (this.held) { this.throwHeld(all ? this.held.count : 1); return; }
    const s = slot === null || slot === SLOT.result ? null : this.bench.at(slot);
    if (!s) return;
    this.bench.send({ type: "dropStack", slot: slot!, count: all ? s.count : 1 }); this.bench.cue("drop");
  }
  /** A number key: that place of the bar and the slot under the pointer change places. */
  digit(slot: number | null, bar: number): void {
    if (slot === null || this.held) return;
    const list = toBar(slot, bar, this.bench.place, this.bench.at);
    for (const c of list) this.bench.send(c);
    this.bench.cue(list.length ? "drop" : "deny");
  }
  /** Out of the Creative list, onto the pointer. */
  fetch(item: string, one = false): void {
    if (this.held?.from === LIST && this.held.item === item) this.held = { ...this.held, count: Math.min(most(item), this.held.count + 1) };
    else this.held = { from: LIST, item, count: one ? 1 : handfulOf(item) };
    this.carried = true; this.bench.cue("pick");
  }
  /** Back into the Creative list, where it is gone. */
  discard(): void {
    const { held } = this;
    if (!held) return;
    const there = held.from === LIST ? null : this.bench.at(held.from);
    if (there) { const left = there.count - held.count; this.bench.send({ type: "take", item: held.item, count: left, to: held.from }); }
    this.free(); this.bench.cue("drop");
  }
  free(): void { this.held = null; this.carried = false; this.over = []; }

  /** Once a frame: what is held may have been used up or taken meanwhile. */
  sync(): void { if (this.held && !(this.held = stillHeld(this.held, this.bench.at))) this.free(); }

  // ---- what they all come down to ----
  private lift(slot: number, half: boolean): boolean {
    this.held = pick(slot, this.bench.at, half);
    if (this.held) this.bench.cue("pick");
    return !!this.held;
  }
  private set(slot: number, count: number, keep: boolean): boolean {
    const deed = this.held && put(this.held, slot, count, this.bench.place, this.bench.at, keep);
    if (!deed) { this.bench.cue("deny"); return false; }
    this.do(deed);
    return true;
  }
  private do(deed: Deed): void {
    for (const c of deed.commands) this.bench.send(c);
    this.held = deed.held;
    if (!this.held) this.free();
    this.bench.cue(deed.commands.length || !deed.held ? "drop" : "pick");
  }
  private throwHeld(count: number): void {
    const { held } = this;
    if (!held) return;
    if (held.from !== LIST) this.bench.send({ type: "dropStack", slot: held.from, count });
    if (count >= held.count) this.free(); else this.held = { ...held, count: held.count - count };
    this.bench.cue("drop");
  }
  /** With the mouse what was made comes to the pointer, again and again onto the same heap. */
  private takeResult(): void {
    const { at } = this.bench, made = at(SLOT.result), { held } = this;
    if (!made) return;
    if (held) {
      const there = held.from === LIST ? null : at(held.from);
      if (held.item !== made.item || !there || there.count + made.count > most(made.item)) { this.bench.cue("deny"); return; }
      this.bench.send({ type: "craft", all: false, to: held.from }); this.held = { ...held, count: held.count + made.count };
    } else {
      const to = landing(made, at);
      if (to < 0) { this.bench.cue("deny"); return; }
      this.bench.send({ type: "craft", all: false, to }); this.held = { from: to, item: made.item, count: made.count }; this.carried = true;
    }
    this.bench.cue("make");
  }
  /** With a finger or a button it goes straight into the pack. */
  private makeOne(): void {
    const made = this.bench.at(SLOT.result), to = made ? landing(made, this.bench.at) : -1;
    if (to < 0) { this.bench.cue("deny"); return; }
    this.bench.send({ type: "craft", all: false, to }); this.bench.cue("make");
  }
}

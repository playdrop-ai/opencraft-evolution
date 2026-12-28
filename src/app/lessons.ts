/**
 * What the hands have still to find out in this world: walk, look, dig, place, then jump. Each one is done by doing it, and
 * once done it never comes back here. No page and no clock: only what the player did counts.
 */
import type { GameMode, Lesson } from "../ui";

/** The order in which they are offered. Creative starts with a full bar, so there building comes before digging. */
const ORDER: Record<GameMode, readonly Lesson[]> = {
  journey: ["walk", "look", "dig", "place", "jump"],
  workshop: ["walk", "look", "place", "dig", "fly", "pack"],
};
/** These come only when the ones before them are done. */
const LATER: ReadonlySet<Lesson> = new Set<Lesson>(["jump", "fly", "pack"]);
/** Seconds of walking, and radians of turning. A nudge of the mouse is not yet a look round. */
const WALKED = 0.45, LOOKED = 0.5;
/** So many blocks have to come loose before nobody is told any more how to dig: the first one is often luck. */
const DUG = 3;
/** Seconds without anything in hand that can be set down before the word "place" goes. A slot that runs empty and fills again does not make it blink. */
const BARE = 1.5;

/** What the last frame showed of the player's own hands. */
export interface HandsSeen {
  /** 0..1, how far the stick or the keys ask to walk. */
  walk: number;
  yaw: number; pitch: number;
  /** Their own finger was on the jump button. The hop that thumbs get for free does not count. */
  jump: boolean;
  flying: boolean;
  /** Blocks set down in this world so far. */
  placed: number;
  /** The slot in hand holds something that can be set down. Until then nobody is told to place. */
  canPlace: boolean;
  /** The view turns by itself to the block under a finger. That is no look round. */
  led?: boolean;
}

export class Lessons {
  private readonly learned: Set<Lesson>;
  private readonly order: readonly Lesson[];
  private walked = 0; private turned = 0;
  private last: HandsSeen | null = null;
  /** Something was learned since `save()` was last asked for. */
  fresh = false;
  /** Seconds since the hand last held something that can be set down. */
  private bare = Infinity;
  private loose = 0;

  /** `learned` is what an earlier visit saved. "all" is for worlds that are older than the lessons. */
  constructor(mode: GameMode, learned: readonly string[] | "all" = []) {
    this.order = ORDER[mode];
    this.learned = new Set(learned === "all" ? this.order : this.order.filter((l) => learned.includes(l)));
  }

  /** Still to be found out in this world. */
  needs(lesson: Lesson): boolean { return this.order.includes(lesson) && !this.learned.has(lesson); }
  get done(): boolean { return this.learned.size >= this.order.length; }
  finish(lesson: Lesson): boolean {
    if (this.learned.has(lesson) || !this.order.includes(lesson)) return false;
    this.learned.add(lesson); this.fresh = true;
    return true;
  }

  /** The player's own hand has dug a block away. */
  dug(): void { if (++this.loose >= DUG) this.finish("dig"); }

  /** Once a frame, before the ticks of that frame. */
  watch(s: HandsSeen, dt: number): void {
    const was = this.last;
    this.last = { ...s };
    if (this.done) return;
    this.bare = s.canPlace ? 0 : this.bare + dt;
    if (s.walk > 0.25 && (this.walked += dt) >= WALKED) this.finish("walk");
    if (s.jump) this.finish("jump");
    if (!was) return;
    let turn = Math.abs(s.yaw - was.yaw);
    if (turn > Math.PI) turn = Math.PI * 2 - turn;
    // A jump of the view that nobody's hand made, such as waking up somewhere else, is not a look round.
    if (!s.led && turn < 1.2 && (this.turned += turn + Math.abs(s.pitch - was.pitch)) >= LOOKED) this.finish("look");
    if (s.placed > was.placed) this.finish("place");
    if (s.flying && !was.flying) this.finish("fly");
  }

  /** The ones to show now, at most `most`. While a held finger lays rows, nobody is told that it digs. */
  open(most: number, laying = false): Lesson[] {
    // Nothing to place, or a tool in hand: then the next ones may already come, so that nobody waits for a block that never drops.
    const left = this.order.filter((l) => !this.learned.has(l) && !(laying && l === "dig") && !(l === "place" && this.bare > BARE)), first = left.filter((l) => !LATER.has(l));
    return (first.length ? first : left).slice(0, most);
  }
  /** Still to be learned, but not now. Whoever shows them takes these away without the check of a deed that is done. */
  waiting(open: readonly Lesson[]): Lesson[] { return this.order.filter((l) => !this.learned.has(l) && !open.includes(l)); }

  save(): Lesson[] { this.fresh = false; return this.order.filter((l) => this.learned.has(l)); }
}

/** What was learned in shared worlds, by their code. The newest few are enough: nobody comes back to a hundred gates. */
export type SharedLessons = Record<string, string[]>;
const MOST = 12;
export function readShared(saved: unknown): SharedLessons {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  return Object.fromEntries(Object.entries(saved).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, (v as unknown[]).filter((x): x is string => typeof x === "string")]));
}
export function keepShared(all: SharedLessons, code: string, learned: readonly string[]): SharedLessons {
  const { [code]: _old, ...rest } = all;
  return Object.fromEntries([...Object.entries(rest), [code, [...learned]] as [string, string[]]].slice(-MOST));
}

/**
 * The order of things that could step on each other's toes: questions, and pages that are drawn again. No page here, so
 * the tests can hold both.
 */
import type { Question } from "./model";

interface Waiting { q: Question; answer: Promise<boolean | null>; done: (yes: boolean | null) => void }
const same = (a: Question, b: Question) => a.title === b.title && a.text === b.text && a.yes === b.yes && a.no === b.no;

/** One question at a time. A later one waits for its turn, and the same one asked twice is one question with one answer. */
export class Questions {
  private readonly line: Waiting[] = [];
  /** `show` gets the question that is on top now, or null when none is left. */
  constructor(private readonly show: (q: Question | null) => void) {}
  get open(): boolean { return this.line.length > 0; }
  /** Null when the question was taken away: what it asked about is no longer there. */
  ask(q: Question): Promise<boolean | null> {
    const known = this.line.find((w) => same(w.q, q));
    if (known) return known.answer;
    let done!: Waiting["done"];
    const answer = new Promise<boolean | null>((resolve) => { done = resolve; });
    this.line.push({ q, answer, done });
    if (this.line.length === 1) this.show(q);
    return answer;
  }
  answer(yes: boolean): void {
    const now = this.line.shift();
    if (!now) return;
    this.show(this.line[0]?.q ?? null);
    now.done(yes);
  }
  /** Take back one request by identity, or all requests when leaving a world. */
  withdraw(q?: Question): void {
    if (q) {
      const index = this.line.findIndex((w) => w.q === q);
      if (index < 0) return;
      const [removed] = this.line.splice(index, 1);
      if (index === 0) this.show(this.line[0]?.q ?? null);
      removed!.done(null);
      return;
    }
    const all = this.line.splice(0);
    if (!all.length) return;
    this.show(null);
    for (const w of all) w.done(null);
  }
}

/** The click that belongs to a press comes this soon after it, in milliseconds. */
const CLICK = 60;
/**
 * Drawing a page again puts new buttons in the place of the old ones. While one of them is being pressed that would eat
 * the press, so the drawing waits until the finger, the mouse or the key has let go, and somebody who types is left alone
 * until the field is left. Only the latest drawing counts.
 */
export class Later {
  private pressed = false;
  private job: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly typing: () => boolean = () => false) {}
  press(): void { this.pressed = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  release(): void { if (this.pressed && !this.timer) this.timer = setTimeout(() => { this.timer = null; this.pressed = false; this.go(); }, CLICK); }
  run(job: () => void): void { this.job = job; this.go(); }
  /** The page is another one now and has just been drawn. */
  drop(): void { this.job = null; }
  /** Call when a field was left. */
  go(): void {
    if (!this.job || this.pressed || this.typing()) return;
    const { job } = this;
    this.job = null; job();
  }
}

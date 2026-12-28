/** Just enough of a page for the parts of the interface that are tested without a browser. Import it before anything that touches a page. */
type Listener = (e: unknown) => void;
export class StandIn {
  isConnected = true; hidden = false; src = ""; className = ""; textContent = "";
  readonly dataset: Record<string, string> = {}; readonly style = { setProperty() {} } as unknown as CSSStyleDeclaration; readonly kids: unknown[] = [];
  private readonly heard = new Map<string, Set<Listener>>(); private readonly names = new Set<string>(); private readonly attributes = new Map<string, string>();
  readonly classList = {
    contains: (n: string) => this.names.has(n), add: (...n: string[]) => n.forEach((x) => this.names.add(x)), remove: (...n: string[]) => n.forEach((x) => this.names.delete(x)),
    toggle: (n: string, on = !this.names.has(n)) => { if (on) this.names.add(n); else this.names.delete(n); return on; },
  };
  addEventListener(type: string, fn: Listener): void { let all = this.heard.get(type); if (!all) this.heard.set(type, (all = new Set())); all.add(fn); }
  removeEventListener(type: string, fn: Listener): void { this.heard.get(type)?.delete(fn); }
  fire(type: string, e: object = {}): void { for (const fn of [...(this.heard.get(type) ?? [])]) fn({ type, ...e }); }
  setAttribute(k: string, v: string): void { this.attributes.set(k, v); }
  getAttribute(k: string): string | null { return this.attributes.get(k) ?? null; }
  append(...kids: unknown[]): void { this.kids.push(...kids); }
  replaceChildren(...kids: unknown[]): void { this.kids.splice(0, this.kids.length, ...kids); }
  remove(): void { this.isConnected = false; }
  querySelector(): null { return null; } querySelectorAll(): never[] { return []; } closest(): null { return null; } matches(): boolean { return false; } contains(o: unknown): boolean { return o === this; }
  focus(): void { /* nobody looks */ } setPointerCapture(): void { /* one finger */ }
}
export const win = Object.assign(new StandIn(), { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), setTimeout, clearTimeout }) as unknown as Window & StandIn;
export const doc = Object.assign(new StandIn(), { createElement: () => new StandIn(), createElementNS: () => new StandIn(), activeElement: null, pointerLockElement: null, exitPointerLock() {} }) as unknown as Document & StandIn;
Object.assign(globalThis, { Node: StandIn, window: win, document: doc, HTMLInputElement: class extends StandIn {}, HTMLElement: StandIn });

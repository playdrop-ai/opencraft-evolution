/** A browser page without a browser, for the tests. */
import type { Page } from "../page";
import type { SdkGlobal } from "../sdk";

/** Storage that outlives a page, as a device does. */
export class MockStorage {
  readonly map = new Map<string, string>();
  /** Refuses more characters than this, like a full browser store. */
  room = Infinity;
  getItem(k: string): string | null { return this.map.get(k) ?? null; }
  setItem(k: string, v: string): void { if (v.length > this.room) throw new Error("QuotaExceededError"); this.map.set(k, v); }
  removeItem(k: string): void { this.map.delete(k); }
}

export class MockPage implements Page {
  search = ""; hash = ""; href = "https://example.test/play/"; language = "en-GB"; hidden = false;
  storage: MockStorage | null;
  readonly vars = new Map<string, string>();
  readonly scripts: string[] = [];
  reloads = 0;
  readonly shared: { text?: string; url: string }[] = [];
  private global: SdkGlobal | null = null;
  private readonly visibility: (() => void)[] = []; private readonly leaving: (() => void)[] = []; private readonly onlines: (() => void)[] = [];

  /** `script` is what loading the SDK script leads to: an SDK, a failure, or nothing for ever. */
  constructor(o: { sdk?: SdkGlobal; script?: SdkGlobal | "fails" | "hangs"; storage?: MockStorage | null; hosted?: boolean } = {}) {
    this.global = o.sdk ?? null; this.script = o.script ?? "fails";
    this.storage = o.storage === undefined ? new MockStorage() : o.storage;
    if (o.hosted ?? o.script !== undefined) this.search = "?playdrop_channel=test";
  }
  private readonly script: SdkGlobal | "fails" | "hangs";

  sdk(): SdkGlobal | null { return this.global; }
  reload(): void { this.reloads++; }
  addScript(url: string): Promise<void> {
    this.scripts.push(url);
    if (this.script === "hangs") return new Promise(() => undefined);
    if (this.script === "fails") return Promise.reject(new Error("sdk_script_failed"));
    this.global = this.script;
    return Promise.resolve();
  }
  setVar(name: string, value: string): void { this.vars.set(name, value); }
  onVisibility(fn: () => void): void { this.visibility.push(fn); }
  onLeave(fn: () => void): void { this.leaving.push(fn); }
  onOnline(fn: () => void): void { this.onlines.push(fn); }
  async share(data: { text?: string; url: string }): Promise<"copied"> { this.shared.push(data); return "copied"; }

  show(visible: boolean): void { this.hidden = !visible; for (const f of this.visibility) f(); }
  leave(): void { this.hidden = true; for (const f of [...this.visibility, ...this.leaving]) f(); }
  online(): void { for (const f of this.onlines) f(); }
}

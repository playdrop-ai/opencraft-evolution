/** A list of listeners for one kind of news. One listener that throws never stops the others. */
export class Signal<T> {
  private readonly fns = new Set<(value: T) => void>();
  on(fn: (value: T) => void): () => void { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  emit(value: T): void {
    for (const fn of [...this.fns]) try { fn(value); } catch (error) { console.error("[platform] listener failed", error); }
  }
}

/** Rejects after `ms` instead of waiting for a host that never answers. The late answer is ignored. */
export function within<T>(work: Promise<T>, ms: number, code: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(code)), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e: unknown) => { clearTimeout(timer); reject(e as Error); });
  });
}

/** SDK errors carry a stable code in `code` or in the message. */
export function codeOf(error: unknown): string {
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  return typeof e?.code === "string" ? e.code : typeof e?.message === "string" ? e.message : String(error);
}

/** The few things the adapter needs from the browser page, so tests and the mock host can stand in for it. */
import type { SdkGlobal } from "./sdk";
import { milestoneSink, type Milestone } from "./milestones";

export interface Page {
  readonly search: string;
  readonly hash: string;
  /** Address of the game itself, used for sharing when there is no host. */
  readonly href: string;
  readonly language: string;
  readonly hidden: boolean;
  /** The SDK global, if a script already put it there. */
  sdk(): SdkGlobal | null;
  addScript(url: string): Promise<void>;
  reload(): void;
  setVar(name: string, value: string): void;
  onVisibility(fn: () => void): void;
  /** The page is going away: the last chance to write something down. */
  onLeave(fn: () => void): void;
  onOnline(fn: () => void): void;
  milestone?(name: Milestone): void;
  /** Null when storage is blocked, as in some private or sandboxed frames. */
  readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** The system share sheet or the clipboard. Resolves to what happened. */
  share(data: { text?: string; url: string; image?: Blob }): Promise<"shared" | "copied" | "cancelled" | "failed">;
}

export function browserPage(w: Window & typeof globalThis = window): Page {
  const doc = w.document, nav = w.navigator;
  let storage: Storage | null = null;
  // Reading the property alone can throw when the browser blocks storage in a frame.
  try { storage = w.localStorage; storage.getItem("oce.probe"); } catch { storage = null; }
  return {
    milestone: milestoneSink(w),
    get search() { return w.location.search; },
    get hash() { return w.location.hash; },
    get href() { return `${w.location.origin}${w.location.pathname}`; },
    get language() { return nav.language; },
    get hidden() { return doc.hidden; },
    sdk: () => { const s = (w as unknown as { playdrop?: SdkGlobal }).playdrop; return s && typeof s.init === "function" ? s : null; },
    reload: () => w.location.reload(),
    addScript: (url) => new Promise((resolve, reject) => {
      const early = doc.getElementById("oc-loading-sdk");
      const join = early instanceof w.HTMLScriptElement && early.src === url;
      const el = join ? early : doc.createElement("script");
      el.onload = () => { el.removeAttribute("id"); resolve(); };
      el.onerror = () => { el.remove(); reject(new Error("sdk_script_failed")); };
      if (join) return;
      el.id = "oc-loading-sdk";
      el.src = url;
      doc.head.append(el);
    }),
    setVar: (name, value) => doc.documentElement.style.setProperty(name, value),
    onVisibility: (fn) => doc.addEventListener("visibilitychange", fn),
    onLeave: (fn) => w.addEventListener("pagehide", fn),
    onOnline: (fn) => w.addEventListener("online", fn),
    storage,
    async share({ image, ...data }) {
      try {
        if (typeof nav.share === "function") {
          let packet: ShareData = data;
          if (image && typeof File !== "undefined") {
            try {
              const withImage = { ...data, files: [new File([image], "OpenCraft.jpg", { type: image.type })] };
              if (nav.canShare?.(withImage)) packet = withImage;
            } catch { /* Some browsers allow links but reject even the file query. */ }
          }
          await nav.share(packet);
          return "shared";
        }
      } catch (error) {
        if ((error as Error).name === "AbortError" || (error as Error).name === "InvalidStateError") return "cancelled";
      }
      try { await nav.clipboard.writeText(data.text ? `${data.text} ${data.url}` : data.url); return "copied"; } catch { return "failed"; }
    },
  };
}

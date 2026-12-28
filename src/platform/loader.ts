/** Finds and starts the PlayDrop SDK when the page runs inside a host. */
import type { Page } from "./page";
import type { PlaydropSdk } from "./sdk";

export const SDK_URL = "https://assets.playdrop.ai/sdk/playdrop.js";

/** The host always adds this parameter, and the SDK refuses to start without it. Elsewhere the script is never fetched. */
export const isHosted = (page: Page): boolean => !!page.sdk() || new URLSearchParams(page.search).has("playdrop_channel");

export interface SdkLoad {
  /** The script has run, or never will. It speeds up shader builds on Safari, so create the renderer after this. */
  script: Promise<void>;
  sdk: Promise<PlaydropSdk>;
}
/** `started` runs right before `init()`: PlayDrop's 15 s for `ready()` count from there. */
export function loadSdk(page: Page, started: () => void): SdkLoad {
  const script = (async () => {
    if (page.sdk()) return;
    try { await page.addScript(SDK_URL); }
    catch { await page.addScript(SDK_URL); }           // one lost connection on a phone should not cost the cloud save
    if (!page.sdk()) throw new Error("sdk_script_failed");
  })();
  const sdk = script.then(() => { started(); return page.sdk()!.init(); });
  sdk.catch(() => undefined);                          // the caller may already have given up on it
  return { script: script.catch(() => undefined), sdk };
}

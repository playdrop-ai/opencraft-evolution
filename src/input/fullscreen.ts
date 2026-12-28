import type { Bindings } from "./bindings";

interface Keyboard { lock?(codes?: string[]): Promise<void>; unlock?(): void }
/**
 * In a tab the browser keeps Control with W for itself, so Control cannot run there. In full screen it gives the page its keys, if the page
 * went there by itself and asks. So F11 takes the game's own way there, and Control runs for as long as that lasts.
 */
export function fullKeys(win: Window, keys: Bindings, own: boolean, runs: (on: boolean) => void): () => void {
  const doc = win.document as Document | undefined; if (!doc) return () => { /* no page, no full screen */ };
  const board = (win.navigator as (Navigator & { keyboard?: Keyboard }) | undefined)?.keyboard;
  const change = async (): Promise<void> => {
    let on = false;
    if (doc.fullscreenElement && board?.lock) try { await board.lock(keys.codes); on = !!doc.fullscreenElement; } catch { /* not allowed here, then nothing changes */ }
    if (!on) board?.unlock?.();
    runs(on);
  };
  const press = (e: KeyboardEvent): void => {
    if (e.code !== "F11" || e.repeat || doc.fullscreenElement || !doc.documentElement?.requestFullscreen || !board?.lock) return;
    e.preventDefault(); doc.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => { /* refused: the next press is the browser's own */ });
  };
  doc.addEventListener("fullscreenchange", change); if (own) win.addEventListener("keydown", press);
  return () => { doc.removeEventListener("fullscreenchange", change); win.removeEventListener("keydown", press); };
}

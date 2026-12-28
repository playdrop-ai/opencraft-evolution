/** The installed Chrome for tests that look at the real page. */
import { chromium, type Browser } from "playwright-core";
// @ts-expect-error a plain script without types
import { QUIET } from "../tools/quiet.mjs";

/** Milliseconds a crowded machine may take to start Chrome, or to close it again. */
export const PATIENCE = 90_000;
/**
 * Null only where no Chrome is installed: those tests are skipped then. One that is there and does not start is an error. Taken for a missing one, it
 * would leave out what it was meant to look at, and the run would still be green.
 */
export const openChrome = (launch: () => Promise<Browser> = () => chromium.launch({ channel: "chrome", headless: true, args: [QUIET], timeout: PATIENCE })): Promise<Browser | null> =>
  launch().catch((e: unknown) => { if (/is not (found|supported)/.test(String(e))) return null; throw e; });

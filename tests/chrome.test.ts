import { chromium } from "playwright-core";
import { expect, it } from "vitest";
import { openChrome } from "./chrome";

it("skips the tests of the page only where Chrome is missing, not where it did not start", async () => {
  expect(await openChrome(() => Promise.reject(new Error("browserType.launch: Chromium distribution 'chrome' is not found at /Applications/Google Chrome.app")))).toBeNull();
  await expect(openChrome(() => chromium.launch({ executablePath: "/usr/bin/false" }))).rejects.toThrow();
  await expect(openChrome(() => Promise.reject(new Error("browserType.launch: Timeout 30000ms exceeded.")))).rejects.toThrow("Timeout");
});

import { afterEach, expect, it, vi } from "vitest";
import { importAvatar, importModule } from "../src/retry-module";

afterEach(() => { vi.unstubAllGlobals(); });

function page(vendor: string, protocol = "https:") {
  const get = vi.fn(async (_file: string, _options?: RequestInit) => new Response("export const ready = true"));
  vi.stubGlobal("navigator", { vendor });
  vi.stubGlobal("location", { protocol });
  vi.stubGlobal("document", {
    querySelector: (selector: string) => ({
      content: selector.includes("oc-graphics") ? "assets/graphics.js assets/shared.js" : "assets/icons.js assets/shared.js",
    }),
  });
  vi.stubGlobal("fetch", get);
  return get;
}

it.each([
  ["Google Inc.", "https:"], ["Apple Computer, Inc.", "file:"], ["", "http:"],
])("uses ordinary imports without a second download on %s %s", async (vendor, protocol) => {
  const get = page(vendor, protocol);
  await expect(importModule("graphics", async () => 1)).resolves.toBe(1);
  expect(get).not.toHaveBeenCalled();
});

it("keeps a failed WebKit request out of the module map and shares successful dependencies", async () => {
  const get = page("Apple Computer, Inc.");
  const graphics = vi.fn(async () => "world");
  get.mockResolvedValueOnce(new Response("", { status: 404, headers: { "Cache-Control": "max-age=60" } }));
  await expect(importModule("graphics", graphics)).rejects.toThrow(TypeError);
  expect(graphics).not.toHaveBeenCalled();
  const pair = await Promise.all([importModule("graphics", graphics), importModule("icons-paint", async () => "stone")]);
  expect(pair).toEqual(["world", "stone"]);
  expect(graphics).toHaveBeenCalledTimes(1);
  expect(get.mock.calls.map(([, options]) => options?.cache)).toEqual(["default", "default", "reload", "default"]);
  expect(get.mock.calls.map(([url]) => url)).toEqual(["assets/graphics.js", "assets/shared.js", "assets/graphics.js", "assets/icons.js"]);
});

it("retries a dropped avatar script once, and only a network error", async () => {
  const moves = vi.fn(async () => "moves").mockRejectedValueOnce(new TypeError("connection lost"));
  const fit = vi.fn(async () => { throw new SyntaxError("module"); });
  vi.useFakeTimers();
  try {
    const pending = importAvatar("avatar-kit", moves);
    await vi.advanceTimersByTimeAsync(500);
    await expect(pending).resolves.toBe("moves");
    expect(moves).toHaveBeenCalledTimes(2);
    await expect(importAvatar("fit", fit)).rejects.toThrow("module");
    expect(fit).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});

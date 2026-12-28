/** Cold PlayDrop frames fetch the public script alongside the title. Only the adapter starts a session. */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { loadSdk, SDK_URL } from "../src/platform/loader";
import { browserPage } from "../src/platform/page";

const program = readFileSync("public/prepare-host.js", "utf8");

function frame(search = "?playdrop_channel=prod", top = false) {
  class Script {
    src = "";
    id = "";
    onload?: () => void;
    onerror?: () => void;
    removeAttribute() { this.id = ""; }
    remove() { live.delete(this); }
  }
  const live = new Set<Script>(), requests: Script[] = [];
  const insert = (script: Script) => { live.add(script); requests.push(script); };
  const document = {
    head: { append: insert, appendChild: insert }, createElement: () => new Script(),
    getElementById: (id: string) => [...live].find((s) => s.id === id) ?? null,
  };
  const location = { search }, init = vi.fn(async () => ({})), sdk = { init };
  const window = { location, document, navigator: {}, HTMLScriptElement: Script, playdrop: undefined as typeof sdk | undefined };
  const page = browserPage(window as unknown as Window & typeof globalThis);
  const prepare = () => runInNewContext(program, { window, parent: top ? window : {}, location, document, URLSearchParams });
  const loaded = () => { window.playdrop = sdk; requests.at(-1)?.onload?.(); };
  const start = () => loadSdk(page, () => {}).sdk;
  return { init, requests, prepare, loaded, start };
}

it.each(["early script", "early adapter", "already loaded"])("fetches and initializes just once with an %s", async (order) => {
  const f = frame();
  if (order !== "early adapter") f.prepare();
  if (order === "already loaded") f.loaded();
  const start = f.start();
  if (order === "early adapter") f.prepare();
  expect(f.requests.map((s) => s.src)).toEqual([SDK_URL]);
  expect(f.init).not.toHaveBeenCalled();
  if (order !== "already loaded") f.loaded();
  await start;
  expect(f.init).toHaveBeenCalledOnce();
});

it.each([true, false])("retries a failed preload whether or not the game joined it (%s)", async (joined) => {
  const f = frame();
  f.prepare();
  const pending = joined ? f.start() : null;
  f.requests[0].onerror!();
  const start = pending ?? f.start();
  await Promise.resolve();
  expect(f.requests.map((s) => s.src)).toEqual([SDK_URL, SDK_URL]);
  f.loaded(); await start;
  expect(f.init).toHaveBeenCalledOnce();
});

it("leaves standalone, native and preinstalled SDKs alone", () => {
  const installed = frame();
  installed.loaded();
  for (const f of [installed, frame("", false), frame("?playdrop_channel=prod", true), frame("?playdrop_channel=prod&playdrop_hostRuntime=native")]) {
    f.prepare();
    expect(f.requests).toEqual([]);
    expect(f.init).not.toHaveBeenCalled();
  }
});

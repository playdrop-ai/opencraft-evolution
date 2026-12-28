/** Start-up, pause, sound, corners, language, sharing, goals and the review moment, with a good host, a bad one and none. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLOCKS } from "../src/content/blocks";
import { RECIPES, SMELTS } from "../src/content/recipes";
import { CUT_OFF, GOALS, readLaunch, startPlatform, writeLaunch, type Progress } from "../src/platform";
import { SDK_URL } from "../src/platform/loader";
import { FAKED, pass } from "../src/platform/testing/clock";
import { MockPage } from "../src/platform/testing/mock-page";
import { MockPlaydrop, type MockOptions } from "../src/platform/testing/mock-playdrop";

beforeEach(() => { vi.useFakeTimers({ toFake: [...FAKED], now: 1_800_000_000_000 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const settled = (p: Promise<void>) => { const s = { done: false }; void p.then(() => { s.done = true; }); return s; };
function hosted(o: MockOptions = {}) {
  const sdk = new MockPlaydrop(o), page = new MockPage({ script: sdk }), platform = startPlatform({ page });
  return { sdk, page, platform, state: settled(platform.settled) };
}
const progress = (more: Partial<Progress["stats"]> = {}, rest: Partial<Progress> = {}): Progress => ({
  mode: "journey", waylamps: [{ state: "dark" }, { state: "dark" }, { state: "dark" }, { state: "dark" }], cards: { size: 0 },
  stats: { placed: 0, rekindled: 0, dawns: 0, made: {}, found: {}, placedOf: {}, smelted: {}, ...more }, ...rest,
});

describe("without PlayDrop", () => {
  it("is ready at once, asks no other server for anything and plays normally", async () => {
    const page = new MockPage(), p = startPlatform({ page });
    await pass(vi, 0);
    expect(page.scripts).toEqual([]);
    expect(settled(p.settled)).toBeDefined();
    await p.settled;
    expect(p.hosted).toBe(false);
    expect(p.canReloadPage).toBe(true);
    expect(p.host).toMatchObject({ phase: "play", paused: false, audioAllowed: true, language: "en-GB", corners: null, who: { signedIn: false } });
    expect(p.saves.status.state).toBe("device");
    expect(p.canSignIn).toBe(false);
    expect(await p.signIn()).toBe(false);
    p.ready(); p.fail("nothing happens");
  });
  it("pauses with the tab", async () => {
    const page = new MockPage(), p = startPlatform({ page }), log: string[] = [];
    p.host.onPause.on((r) => log.push(`pause ${r}`)); p.host.onResume.on(() => log.push("resume"));
    page.show(false); page.show(false); page.show(true);
    expect(log).toEqual(["pause tab_hidden", "resume"]);
  });
  it("shares a plain link that opens the same world", async () => {
    const page = new MockPage(), p = startPlatform({ page });
    expect(await p.share.world({ text: "Look", seed: -5, mode: "workshop" })).toBe("copied");
    const url = page.shared[0].url;
    const next = new MockPage(); next.hash = url.slice(url.indexOf("#"));
    expect(startPlatform({ page: next }).launch).toEqual({ kind: "world", seed: -5, mode: "workshop" });
  });
  it("still says so when the browser keeps nothing", async () => {
    const p = startPlatform({ page: new MockPage({ storage: null }) });
    await p.settled;
    expect(p.saves.status.state).toBe("none");
  });
});

describe("starting on PlayDrop", () => {
  it("loads the script once, reads every state and only then says it is ready", async () => {
    const corners = { topLeft: { width: 64, height: 48.5 }, topRight: { width: 0, height: 0 } };
    const { sdk, page, platform, state } = hosted({ language: "fr", audioAllowed: false, corners, launchPayload: writeLaunch({ kind: "room", room: "ab-12" }) });
    expect(platform.host.audioAllowed).toBe(false);                     // silent until the host agrees
    await pass(vi, 0);
    expect(state.done).toBe(true);
    expect(page.scripts).toEqual([SDK_URL]);
    expect(platform.host).toMatchObject({ language: "fr", audioAllowed: false });
    expect(platform.launch).toEqual({ kind: "room", room: "ab-12" });
    expect(Object.fromEntries(page.vars)).toMatchObject({ "--pd-tl-w": "64px", "--pd-tl-h": "49px", "--pd-tr-w": "0px", "--safe-top": "env(safe-area-inset-top, 0px)" });
    expect(sdk.count("ready")).toBe(0);
    platform.ready(); platform.ready();
    expect(sdk.count("ready")).toBe(1);
    await pass(vi, 20_000);
    expect(sdk.count("ready")).toBe(1);
    expect(sdk.count("init")).toBe(1);
  });
  it("follows pause, sound and corners", async () => {
    const { sdk, page, platform } = hosted();
    await pass(vi, 0);
    const log: unknown[] = [];
    platform.host.onPause.on((r) => log.push(r)); platform.host.onResume.on((r) => log.push(r)); platform.host.onAudio.on((on) => log.push(on));
    sdk.pause("detail_hidden"); sdk.setAudio(false); sdk.resume("detail_hidden"); sdk.setAudio(true);
    expect(log).toEqual(["detail_hidden", false, "detail_hidden", true]);
    page.show(false);                                                   // the host decides about pauses, not the tab
    expect(platform.host.paused).toBe(false);
    sdk.setCorners({ topLeft: { width: 1, height: 2 }, topRight: { width: 3, height: 4 } });
    expect(["--pd-tl-w", "--pd-tl-h", "--pd-tr-w", "--pd-tr-h"].map((v) => page.vars.get(v))).toEqual(["1px", "2px", "3px", "4px"]);
    sdk.setCorners(null);
    expect(page.vars.get("--pd-tr-h")).toBe("0px");
  });
  it("says ready by itself after 10 seconds when the game is still loading", async () => {
    const { sdk, platform } = hosted();
    await pass(vi, CUT_OFF - 500);
    expect(sdk.count("ready")).toBe(0);
    await pass(vi, 1000);
    expect(sdk.count("ready")).toBe(1);
    const [init, ready] = ["init", "ready"].map((n) => sdk.calls.find((c) => c.name === n)!.at);
    expect(ready - init).toBeLessThan(15_000);
    platform.ready();
    expect(sdk.count("ready")).toBe(1);
  });
  it.each([
    ["game_boot_failed: renderer_init:not_supported", "game_boot_failed: renderer_init:not_supported"],
    ["game_render_failed: device_lost", "game_render_failed: device_lost"],
    ["game_asset_download_failed", "game_boot_failed: asset_download"],
  ])("asks the host to replace a failed frame once after ready (%s)", async (cause, signal) => {
    const { sdk, platform } = hosted();
    await pass(vi, 0);
    platform.ready(); platform.fail(cause); platform.fail(cause); platform.ready();
    expect(sdk.calls.filter((c) => c.name === "error").map((c) => c.detail)).toEqual([signal]);
    expect([sdk.count("ready"), sdk.count("init")]).toEqual([1, 1]);
  });
  it("reports a game that cannot start instead of saying ready", async () => {
    const { sdk, platform } = hosted({ initDelay: 1000 });
    await pass(vi, 1);
    expect(platform.canReloadPage).toBe(false);
    platform.fail("no_3d");
    await pass(vi, 15_000);
    expect(sdk.calls.filter((c) => c.name === "error").map((c) => c.detail)).toEqual(["no_3d"]);
    expect(sdk.count("ready")).toBe(0);
  });
  it("keeps the browser's language on a host without one", async () => {
    const { platform } = hosted({ language: "" });
    await pass(vi, 0);
    expect(platform.host.language).toBe("en-GB");
  });
});

describe("a host that fails", () => {
  it.each([
    ["the script does not load", () => new MockPage({ script: "fails" }), 0],
    ["init is refused", () => new MockPage({ script: new MockPlaydrop({ initError: "host_init_timeout" }) }), 0],
    ["the script never arrives", () => new MockPage({ script: "hangs" }), CUT_OFF],
    ["init never answers", () => new MockPage({ script: new MockPlaydrop({ initDelay: Infinity }) }), CUT_OFF],
  ])("plays on when %s", async (_name, make, wait) => {
    const page = make(), p = startPlatform({ page }), s = settled(p.settled), script = settled(p.scriptReady);
    if (wait) { await pass(vi, wait - 250); expect(s.done).toBe(false); }
    await pass(vi, 500);
    expect(s.done).toBe(true); expect(script.done).toBe(true);
    expect(p.host).toMatchObject({ audioAllowed: true, paused: false, phase: "play" });
    expect(p.saves.status.state).toBe("device");
    p.saves.create({ seed: 1, gen: 1, mode: "journey" });
    expect(p.pad()).toBeNull();
    page.show(false);
    expect(p.host.paused).toBe(true);
  });
  it("never initializes a late script in a frame already leaving", async () => {
    const sdk = new MockPlaydrop({}), page = new MockPage({ script: sdk }), add = page.addScript.bind(page);
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    page.addScript = async (url) => { await waiting; await add(url); };
    const platform = startPlatform({ page });
    await pass(vi, CUT_OFF + 1);
    expect(platform.canReloadPage).toBe(true);
    platform.restart("game_asset_download_failed"); platform.restart("game_asset_download_failed");
    expect(platform.canReloadPage).toBe(false);
    release(); await pass(vi, 300);
    expect([page.reloads, sdk.count("init"), sdk.count("ready")]).toEqual([1, 0, 0]);
  });
  it.each([
    { initError: "host_init_timeout" },
    { initDelay: Infinity },
    { initDelay: CUT_OFF + 2500 },
  ])("does not reload after an unanswered init ($initDelay, $initError)", async (options) => {
    const { sdk, page, platform } = hosted(options), init = vi.fn();
    platform.onInit.on(init);
    await pass(vi, CUT_OFF + 1);
    expect(init).toHaveBeenCalledTimes(1);
    expect(platform.canReloadPage).toBe(false);
    platform.restart("game_asset_download_failed"); platform.restart("game_asset_download_failed");
    await pass(vi, 3500);
    expect([page.reloads, sdk.count("init"), sdk.count("ready")]).toEqual([0, 1, 0]);
    expect(sdk.count("error")).toBe(Number(options.initDelay === CUT_OFF + 2500));
  });
  it("tries the script a second time", async () => {
    const page = new MockPage({ script: "fails" });
    startPlatform({ page });
    await pass(vi, 0);
    expect(page.scripts).toHaveLength(2);
  });
  it("joins a host that answers late, and tells it ready at once", async () => {
    const { sdk, platform, state } = hosted({ initDelay: 13_000, language: "fr", userId: 7 });
    const seen: string[] = [];
    platform.host.onLanguage.on((l) => seen.push(l)); platform.host.onWho.on((w) => seen.push(String(w.userId))); platform.onSdk.on(() => seen.push("sdk"));
    await pass(vi, CUT_OFF + 250);
    expect(state.done).toBe(true); expect(platform.sdk).toBeNull();
    platform.ready();
    await pass(vi, 3000);
    expect(seen).toEqual(["fr", "7", "sdk"]);
    expect(sdk.calls.find((c) => c.name === "ready")!.at - sdk.calls[0].at).toBeLessThan(15_000);
    expect(platform.saves.status.state).toBe("saved");
  });
});

describe("links", () => {
  it("reads only what it wrote", () => {
    for (const l of [{ kind: "world", seed: 2147483647, mode: "journey" }, { kind: "room", room: "R".repeat(64) }] as const) {
      const text = writeLaunch(l);
      expect(text).toMatch(/^[A-Za-z0-9_-]{1,256}$/); expect(readLaunch(text)).toEqual(l);
    }
    const raw = (v: unknown) => btoa(JSON.stringify(v)).replace(/=+$/, "");
    for (const bad of [null, "", "%%%", "abc", "A".repeat(300), raw(["w", 1.5]), raw(["w", 2 ** 40]), raw(["r", "a b"]), raw(["r", "<b>"]), raw({ w: 1 }), raw(["x"])]) expect(readLaunch(bad)).toBeNull();
    expect(() => writeLaunch({ kind: "room", room: "not a room" })).toThrow();
  });
  it("shares a postcard and a seed, leaving out oversized images and all room data", async () => {
    const { sdk, platform } = hosted();
    await pass(vi, 0);
    const world = { text: "Explore", seed: -5, mode: "workshop" } as const;
    const image = new Blob(["jpeg"], { type: "image/jpeg" });
    const oversized = new Blob([new Uint8Array(8 * 1024 * 1024 + 1)]);
    for (const file of [image, oversized]) expect(await platform.share.world({ ...world, image: file })).toBe("shared");
    const packet = { text: world.text, payload: writeLaunch({ kind: "world", seed: world.seed, mode: world.mode }) };
    expect(sdk.calls.filter((c) => c.name === "share").map((c) => c.detail)).toEqual([{ ...packet, image }, packet]);
  });
  it("shares a room picture without a seed, invitation or room identifier", async () => {
    const { sdk, platform } = hosted();
    await pass(vi, 0);
    const image = new Blob(["jpeg"], { type: "image/jpeg" });
    expect(await platform.share.picture({ image, text: "Our world" })).toBe("shared");
    expect(sdk.calls.filter((c) => c.name === "share").map((c) => c.detail)).toEqual([{ image, text: "Our world" }]);
  });
  it("invites with a card, and with a plain link on an older host", async () => {
    const a = hosted(), b = hosted({ inviteCards: false });
    await pass(vi, 0);
    expect(await a.platform.share.room({ text: "T".repeat(100), room: "r1" })).toBe("shared");
    expect(a.sdk.calls.find((c) => c.name === "share")!.detail).toMatchObject({ invite: true, text: "T".repeat(80), payload: writeLaunch({ kind: "room", room: "r1" }) });
    expect(await b.platform.share.room({ text: "Come", room: "r1" })).toBe("shared");
    expect(b.sdk.calls.find((c) => c.name === "share")!.detail).toEqual({ text: "Come", payload: writeLaunch({ kind: "room", room: "r1" }) });
  });
});

describe("goals", () => {
  it("sends each one once, spaced out, and sums up again for a new player", async () => {
    const { sdk, platform } = hosted();
    await pass(vi, 0);
    const now = progress({ made: { wood_pickaxe: 1 }, placed: 40, dawns: 2 });
    platform.goals.look(now); platform.goals.look(now);
    await pass(vi, 3000);
    const sent = sdk.calls.filter((c) => /^(unlock|progress):/.test(c.name));
    expect(sent.map((c) => [c.name, c.detail])).toEqual([["unlock:first_pick", undefined], ["unlock:first_dawn", undefined], ["progress:blocks_1000", 40], ["progress:dawns_10", 2]]);
    for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(250);
    sdk.setPlayer(5);
    await pass(vi, 3000);
    expect(sdk.count("unlock:first_pick")).toBe(2);
  });
  it("waits when the host refuses, then tries again with the newest total", async () => {
    const { sdk, platform } = hosted();
    await pass(vi, 0);
    let refuse = true; const got: number[] = [];
    platform.sdk!.achievements.setProgressAtLeast = async (_key, n) => { if (refuse) throw new Error("E_RATE_LIMITED"); got.push(n); };
    platform.goals.look(progress({ placed: 10 }));
    await pass(vi, 5000);
    platform.goals.look(progress({ placed: 60 }));
    refuse = false;
    await pass(vi, 20_000);
    expect(got).toEqual([]);
    await pass(vi, 15_000);
    expect(got).toEqual([60]);
    expect(sdk.calls.length).toBeGreaterThan(0);
  });
  it("does not let one key that is always refused hold up the others", async () => {
    const { platform } = hosted(), got: string[] = [], tried: string[] = [];
    await pass(vi, 0);
    platform.sdk!.achievements.unlock = async (key) => { tried.push(key); if (key === "first_pick") throw new Error("unknown achievement"); got.push(key); };
    platform.goals.look(progress({ made: { wood_pickaxe: 1, wayspark: 1 }, dawns: 1 }));
    await pass(vi, 5000);
    expect(got).toEqual(["first_dawn", "wayspark"]);
    await pass(vi, 1_200_000);
    // The refused one is still tried now and then, less and less often, and a new one never waits for it.
    const again = tried.filter((k) => k === "first_pick").length; expect(again).toBeGreaterThan(3); expect(again).toBeLessThan(8);
    platform.goals.look(progress({ made: { wood_pickaxe: 1, wayspark: 1 }, dawns: 1, placedOf: { furnace: 1 } }));
    await pass(vi, 1000);
    expect(got).toContain("clay_kiln");
  }, 20_000);
  it("does not let one call that never answers hold up the others", async () => {
    const { platform } = hosted(), tried: string[] = [];
    await pass(vi, 0);
    platform.sdk!.achievements.unlock = (key) => { tried.push(key); return key === "wayspark" ? new Promise(() => undefined) : Promise.resolve(); };
    platform.goals.look(progress({ made: { wayspark: 1 } })); await pass(vi, 5000);
    platform.goals.look(progress({ made: { wayspark: 1, wood_pickaxe: 1 } })); await pass(vi, 10_000);
    expect(tried, "one at a time").toEqual(["wayspark"]);
    await pass(vi, 10_000); expect(tried).toEqual(["wayspark", "first_pick"]);
    await pass(vi, 60_000); expect(tried.filter((k) => k === "wayspark").length, "and it is tried again").toBeGreaterThan(1);
  });
  it("asks at a gentle pace while nothing works at all, and starts afresh for whoever signs in", async () => {
    const { sdk, platform } = hosted(), tried: number[] = [];
    await pass(vi, 0);
    let refuse = true;
    platform.sdk!.achievements.unlock = platform.sdk!.achievements.setProgressAtLeast = async () => { tried.push(Date.now()); if (refuse) throw new Error("offline"); };
    platform.goals.look(progress({ made: { wood_pickaxe: 1, wayspark: 1 }, dawns: 1, placedOf: { furnace: 1 } }));
    await pass(vi, 20 * 60_000);
    expect(tried.length).toBeLessThan(42);
    for (let i = 2; i < tried.length; i++) expect(tried[i] - tried[i - 1]).toBeGreaterThanOrEqual(29_000);
    refuse = false; const before = tried.length;
    sdk.setPlayer(5); await pass(vi, 3000);
    expect(tried.length).toBe(before + 5);
  }, 20_000);
  it("counts building in Creative but nothing that is given away there", async () => {
    const { platform } = hosted();
    await pass(vi, 0);
    platform.goals.look(progress({ placed: 1000, made: { wayspark: 1 } }, { mode: "workshop" }));
    expect(platform.saves.goal("blocks_1000")).toBe(1000); expect(platform.saves.goal("wayspark")).toBe(0);
  });
  it("sends nothing outside the play phase", async () => {
    const { sdk, platform } = hosted({ phase: "preview" });
    await pass(vi, 0);
    platform.goals.look(progress({ dawns: 1 }));
    await pass(vi, 3000);
    expect(sdk.calls.some((c) => c.name.startsWith("unlock"))).toBe(false);
    sdk.setPhase("play");
    await pass(vi, 1000);
    expect(sdk.count("unlock:first_dawn")).toBe(1);
  });
  it("can each be reached with things that are in the game", () => {
    const every = (keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, 1])), made = every(RECIPES.map((r) => r.gives.item)), smelted = every(SMELTS.map((r) => r.gives)), placedOf = every(BLOCKS.map((b) => b.key));
    const all = progress({ made, smelted, placedOf, dawns: 10, placed: 1000, rekindled: 10 }, { cards: { size: RECIPES.length }, waylamps: [0, 1, 2, 3, 4].map((index) => ({ state: "lit", index })) });
    for (const g of GOALS) expect(g.have(all), g.key).toBeGreaterThanOrEqual(g.total);
    // Any tier will do for the first pickaxe, and only diamond for the hard way.
    const of = (key: string, made: Record<string, number>) => GOALS.find((g) => g.key === key)!.have(progress({ made }));
    expect([of("first_pick", { gold_pickaxe: 1 }), of("first_pick", { wood_axe: 1 }), of("skysteel_tool", { diamond_hoe: 1 }), of("skysteel_tool", { iron_sword: 1 })]).toEqual([1, 0, 1, 0]);
  });
  it("has keys PlayDrop accepts and goals that can be met", () => {
    expect(new Set(GOALS.map((g) => g.key)).size).toBe(GOALS.length);
    for (const g of GOALS) { expect(g.key).toMatch(/^[a-z][a-z0-9_.-]{2,63}$/); expect(Number.isInteger(g.total) && g.total >= 1).toBe(true); expect(g.have(progress())).toBe(0); }
  });
});

describe("the review request", () => {
  const lamp = [{ type: "waylampLit", index: 0, x: 0, y: 0, z: 0 }] as const;
  function play(o: MockOptions, calm = () => true) {
    const sdk = new MockPlaydrop(o), platform = startPlatform({ page: new MockPage({ script: sdk }), calm });
    return { sdk, platform };
  }
  it("comes once, a moment after a Waylamp is lit, when nothing is going on", async () => {
    let calm = false;
    const { sdk, platform } = play({ userId: 3 }, () => calm);
    await pass(vi, 0);
    platform.watch(lamp, progress());
    await pass(vi, 10_000);
    expect(sdk.count("review")).toBe(0);
    calm = true;
    await pass(vi, 3000);
    expect(sdk.count("review")).toBe(1);
    platform.watch(lamp, progress());
    await pass(vi, 60_000);
    expect(sdk.count("review")).toBe(1);
    // A later visit remembers it.
    const again = play({ userId: 3, cloud: sdk.cloud });
    await pass(vi, 0);
    again.platform.watch(lamp, progress());
    await pass(vi, 60_000);
    expect(again.sdk.count("review")).toBe(0);
  });
  it.each([["a guest", { userId: null }], ["a preview", { userId: 3, phase: "preview" as const }]])("never comes for %s", async (_n, o) => {
    const { sdk, platform } = play(o);
    await pass(vi, 0);
    platform.watch(lamp, progress());
    await pass(vi, 120_000, 1000);
    expect(sdk.count("review")).toBe(0);
  });
});

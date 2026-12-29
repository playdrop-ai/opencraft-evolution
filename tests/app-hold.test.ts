/** Who holds the game, and whether the hands reach the world. The app's own rules, run on a stand-in for the page. */
import { doc, StandIn, win } from "./stand-in-page";
import { describe, expect, it, vi } from "vitest";
import { App } from "../src/app/app";
import { Course } from "../src/app/course";
import { PartyWatch } from "../src/app/party-watch";
import type { SdkParty } from "../src/platform";
import { GraphicsLostError } from "../src/render/types";
import { CameraRig, drowned } from "../src/app/camera";
import { handsFree, marksOf } from "../src/app/hold";
import { LaySwitch } from "../src/app/lay";
import { familyAt } from "../src/app/land";
import { Session } from "../src/app/session";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT } from "../src/content/story";
import type { FrameView } from "../src/contract";
import { InputHub } from "../src/input";
import type { Preview } from "../src/sim";
import { GameUI, setLanguage, type HudState } from "../src/ui";
import { Questions } from "../src/ui/questions";
import { LoadingPage } from "../src/ui/screens/full";
import { tMaybe } from "../src/ui/text";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { FAR, FLOOR, FakeWorld } from "./sim-fake-world";

/** The app without its start: only what decides about the hands, with the real hub and the real questions of the interface. */
function app(o: { shared?: boolean } = {}) {
  const surface = new StandIn(); (surface as { ownerDocument?: unknown }).ownerDocument = doc;
  const hub = new InputHub({ surface, win, pads: () => null } as never), ui = Object.create(GameUI.prototype);
  Object.assign(ui, { hub, screen: "", asking: null, before: null, ctx: { cue() {} }, el: new StandIn(), stage: { dir: "ltr" }, inWorld: true, host: {} });
  ui.questions = new Questions((q) => ui.showQuestion(q));
  const host = { paused: false, who: { skin: null } }, seen: string[] = [], a = Object.create(App.prototype);
  Object.assign(a, { hub, ui, audio: { destroy: vi.fn() }, reload() {}, parties: { clear() {} }, dark: false, mirror: { renew() {} }, direct: true, directStage: "play", platform: { host, canReloadPage: true }, session: { shared: !!o.shared }, looks: { now: "voxel", initialStyle: () => "voxel", lost() {}, shown: (id: string) => seen.push(id) } });
  ui.host = a.host();                                     // the real answers of the app to the interface
  return { a, hub, surface, ui, host, seen, frame: () => a.setHands(), pause: (on: boolean) => { host.paused = on; a.setHands(); } };
}

describe("the hands", () => {
  it("are free in a world and nowhere else, and each thing alone holds them", () => {
    const free = { playing: true, covered: false, page: false, dark: false }; expect(handsFree(free)).toBe(true);
    for (const change of [{ playing: false }, { covered: true }, { page: true }, { dark: true }]) expect(handsFree({ ...free, ...change })).toBe(false);
  });
  it.each(["held", "pending"])("releases a %s mouse lock before inviting friends into a full account's chosen world", async (when) => {
    const { a, hub, surface } = app({ shared: true });
    const request = vi.fn(async () => {
      if (when === "pending") await delayed;
      Object.assign(doc, { pointerLockElement: surface });
    });
    let finish!: () => void;
    const delayed = new Promise<void>((resolve) => { finish = resolve; });
    const exit = vi.spyOn(doc as Document, "exitPointerLock").mockImplementation(() => {
      Object.assign(doc, { pointerLockElement: null });
    });
    const opened: boolean[] = [];
    let capture: Promise<boolean> | undefined;
    Object.assign(surface, { requestPointerLock: request });
    Object.assign(a, {
      askFor: async () => true, friends: { atLimit: { code: "HILL", name: "Hill" } },
      course: { async beforeParty() { hub.setMode("play"); capture = hub.mouse.capture(); return true; } },
      parties: { async open() { opened.push(hub.mouse.isCaptured); } },
    });
    try {
      await a.inviteParty();
      finish(); await capture;
      expect(request).toHaveBeenCalledOnce();
      expect(opened).toEqual([false]);
      expect(exit).toHaveBeenCalledOnce();
      expect(hub.mouse.isCaptured).toBe(false);
      // The first click back in the world can lock the mouse again.
      expect(await hub.mouse.capture()).toBe(true);
      expect(hub.mouse.isCaptured).toBe(true);
    } finally {
      finish(); await capture;
      hub.mouse.freePointer(); exit.mockRestore();
      hub.destroy();
    }
  });
  it("come back after a question that came while the host had the game paused, answered or taken away", () => {
    for (const end of ["answered", "taken away", "answered under the cover"] as const) {
      const k = app(); k.frame(); expect(k.hub.getMode()).toBe("play");
      k.pause(true); expect(k.hub.getMode()).toBe("menu");
      void k.ui.ask({ title: "The gate stays shut", text: "", yes: "OK", no: null }); k.frame();
      if (end === "answered under the cover") { k.ui.questions.answer(true); expect(k.hub.getMode(), "not even until the next frame").toBe("menu"); k.frame(); expect(k.hub.getMode(), "still covered").toBe("menu"); k.pause(false); }
      else { k.pause(false); expect(k.hub.getMode(), "the question is still there").toBe("menu"); if (end === "answered") k.ui.questions.answer(true); else k.ui.withdraw(); }
      k.frame(); expect([end, k.ui.blocking, k.hub.getMode()]).toEqual([end, false, "play"]);
    }
  });
});

describe("a guest accepts after the host closed PlayDrop's waiting card", () => {
  const alone: SdkParty = { partyId: "hill", leaderUserId: 7, members: [{ userId: 7 }], revision: 1 };
  const joined: SdkParty = {
    ...alone, revision: 3, members: [{ userId: 7 }, { userId: 8 }],
    participants: [{ userId: 7, state: "inGame" }, { userId: 8, state: "inParty" }],
  };
  async function invite(first: SdkParty = alone, timeout = false) {
    const { a, ui, hub, host } = app({ shared: true });
    const who = Object.assign(host.who, { signedIn: true, userId: 7 });
    const open = vi.fn(async () => {
      a.onParty(first);
      if (timeout) throw new Error("social_host_request_timeout");
    });
    const ask = vi.spyOn(ui, "ask");
    a.platform.sdk = { social: { onPartyChange: () => () => {}, openParty: open } };
    Object.assign(a, {
      parties: new PartyWatch((p) => a.onParty(p)), showFriends() {}, showHome() {},
      friends: { play: { code: "HILL", info: { locked: false } }, crew: { name: "Hill" } },
    });
    const course = a.course = new Course(a.hands());
    course.place = "shared";
    hub.setMode("play");
    await a.inviteParty();
    return { a, ui, ask, open, course, hub, who };
  }
  it.each([true, false])("asks once and only starts with permission (%s)", async (yes) => {
    const { a, ask, ui, open, hub } = await invite();
    a.onParty({ ...joined, revision: 2, participants: [{ userId: 8, state: "disconnected" }] });
    expect(ask).not.toHaveBeenCalled();
    a.onParty(joined); a.onParty(joined); a.onParty(alone);
    expect(ask).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining("Hill") }));
    expect(hub.getMode()).toBe("menu");
    ui.questions.answer(yes); await Promise.resolve();
    a.onParty(joined);
    expect(open).toHaveBeenCalledTimes(yes ? 2 : 1);
    expect(ask).toHaveBeenCalledOnce();
    hub.destroy();
  });
  it.each([false, true])("reoffers after a connection blip, including when already connecting on close (%s)", async (connecting) => {
    const away = { ...joined, revision: 2, participants: [{ userId: 8, state: "disconnected" as const }] };
    const { a, ask, ui, open, hub } = await invite(connecting ? away : alone);
    expect(ask).not.toHaveBeenCalled();
    a.onParty(joined);
    expect(ui.questions.open).toBe(true);
    a.onParty({ ...away, revision: 4 });
    expect(ui.questions.open).toBe(false);
    a.onParty({ ...joined, revision: 5 }); await Promise.resolve();
    expect(ask).toHaveBeenCalledTimes(2);
    ui.questions.answer(false); await Promise.resolve();
    a.onParty({ ...away, revision: 6 }); a.onParty({ ...joined, revision: 7 });
    expect(open).toHaveBeenCalledOnce();
    expect(ui.questions.open).toBe(false);
    hub.destroy();
  });
  it("asks separately before opening a world that the host has locked since sending the link", async () => {
    const { a, ui, open, hub } = await invite();
    a.friends.play.info.locked = true;
    a.friends.play.canLock = true;
    a.onParty(joined);
    ui.questions.answer(true); await Promise.resolve();
    expect(ui.questions.open).toBe(true);
    expect(open).toHaveBeenCalledOnce();
    ui.questions.answer(false); await Promise.resolve();
    expect(open).toHaveBeenCalledOnce();
    hub.destroy();
  });
  it("does not unlock a world for a different party while the gate prompt is pending", async () => {
    const { a, ui, open, hub } = await invite();
    const unlock = a.friends.openForInvite = vi.fn(async () => true);
    a.friends.play.info.locked = true;
    a.friends.play.canLock = true;
    a.onParty(joined);
    ui.questions.answer(true); await Promise.resolve();
    a.onParty({ ...joined, partyId: "other" });
    ui.questions.answer(true); await Promise.resolve(); await Promise.resolve();
    expect(unlock).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledOnce();
    hub.destroy();
  });
  it("keeps a manual start on Friends when the host window has timed out", async () => {
    const { a, ask, hub } = await invite(alone, true);
    a.platform.saves = { status: {}, worlds: () => [], unreadable: () => [] };
    a.onParty(joined);
    expect(ask).not.toHaveBeenCalled();
    expect(a.home().shared.startParty).toBe(true);
    a.onParty({ ...joined, revision: 4, launch: { status: "ready", revision: 1 } });
    expect(a.home().shared.startParty).toBe(false);
    hub.destroy();
  });
  it.each(["party", "account", "world", "launch", "left", "empty", "leader", "too many"])("withdraws only the invitation on a change of %s", async (reason) => {
    const { a, ui, course, open, who, hub } = await invite();
    const other = { title: "Something else", text: "", yes: "OK" };
    const answer = ui.ask(other);
    a.onParty(joined);
    expect(ui.questions.open).toBe(true);
    if (reason === "account") who.userId++;
    if (reason === "world") course.visit++;
    const next = { ...joined, revision: 4 };
    a.onParty(reason === "empty" ? null
      : reason === "party" ? { ...next, partyId: "other" }
      : reason === "leader" ? { ...next, leaderUserId: 8 }
      : reason === "left" ? { ...alone, revision: 4 }
      : reason === "launch" ? { ...next, launch: { status: "joining", revision: 1 } }
      : reason === "too many" ? { ...next, members: [7, 8, 9, 10, 11].map(userId => ({ userId })) }
      : next);
    ui.questions.answer(true);
    expect(await answer).toBe(true);
    expect(ui.questions.open).toBe(false);
    expect(open).toHaveBeenCalledOnce();
    hub.destroy();
  });
  it("never interrupts a normal launch or a picker the host might still have open", async () => {
    for (const setup of [() => invite(joined), () => invite(alone, true), () => invite({ ...alone, leaderUserId: 8 })]) {
      const { a, ask, hub } = await setup();
      a.onParty(joined);
      expect(ask).not.toHaveBeenCalled();
      hub.destroy();
    }
  });
});

describe("a cover over the game", () => {
  it("lets the maker of a shared world let go of everything and then be away, so the room looks after them", () => {
    for (const shared of [true, false]) {
      const k = app({ shared }), runs: number[] = []; Object.assign(k.a, { covered: 0, run: (_: unknown, dt: number) => runs.push(dt) });
      for (let i = 0; i < 60 * 60; i++) k.a.underCover(1 / 60);
      // Every button comes up within a few ticks. A room calls somebody away who has been silent for two seconds (tests/net-absent.test.ts).
      if (shared) { expect(runs.length).toBeGreaterThan(10); expect(runs.length).toBeLessThan(60); } else expect(runs).toEqual([]);
    }
  });
});

describe("saving before retrying graphics", () => {
  function pending() {
    const { a } = app(), restart = vi.fn();
    let finish!: () => void;
    const saving = new Promise<void>((resolve) => { finish = resolve; });
    const beforeReload = vi.fn(() => saving);
    Object.assign(a.platform, { canReloadPage: false, sdk: {}, saves: { beforeReload }, restart });
    Object.assign(a, { directStage: "loading", loadStarted: 1 });
    a.restart("game_asset_download_failed", 1);
    return { a, beforeReload, restart, finish: async () => { finish(); await saving; } };
  }
  it.each(["loaded", "retry", "host", "back", "new"])("cancels the stale retry after a change during the save (%s)", async (change) => {
    const { a, finish, restart } = pending();
    if (change === "loaded") a.core = {};
    if (change === "retry") a.retryDownload = () => {};
    if (change === "host") a.platform.sdk = null;
    if (change === "back") a.directStage = "title";
    if (change === "new") a.loadStarted++;
    await finish();
    expect(restart).not.toHaveBeenCalled();
    expect(a.restarting).toBeNull();
  });
  it("offers Back while entering a party, including when graphics need attention", () => {
    const { a, ui } = app();
    Object.assign(a, {
      directStage: "loading", course: { place: "knocking" }, giveUp: vi.fn(), stalled: vi.fn(), retry: vi.fn(),
      loadStarted: performance.now() - 21_000, lookDone: 0,
    });
    ui.loading = vi.fn();
    a.sew();
    expect(ui.loading).toHaveBeenLastCalledWith(.05, "slow", a.stalled, a.giveUp);
    a.platform.canReloadPage = false; a.sew();
    expect(ui.loading).toHaveBeenLastCalledWith(.05, "slow", null, a.giveUp);
    a.retryDownload = () => {}; a.sew();
    expect(ui.loading).toHaveBeenLastCalledWith(1, "download", a.retry, a.giveUp);
    a.retryDownload = null; a.core = {}; a.sew();
    expect(ui.loading).toHaveBeenLastCalledWith(.4, "world", null, a.giveUp);
  });
  it("retires a local retry as soon as a late host starts taking over", () => {
    const { a, ui } = app(), off = vi.fn(), fail = vi.fn();
    let init!: () => void;
    Object.assign(a.platform, { hosted: true, fail, onInit: { on(f: () => void) { init = f; return off; } } });
    Object.assign(a, { looks: { dispose() {} }, course: { failed() {} } });
    ui.loading = vi.fn();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try { a.failed(new Error("no graphics")); } finally { quiet.mockRestore(); }
    expect(ui.loading).toHaveBeenLastCalledWith(1, "failed", expect.any(Function));
    init();
    expect(ui.loading).toHaveBeenLastCalledWith(1, "failed");
    expect(off).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledTimes(1);
  });
  it("prioritizes a fatal failure and saves only once", async () => {
    const { a, beforeReload, finish, restart } = pending();
    a.core = {};
    a.restart("game_render_failed: device_lost");
    a.restart("game_asset_download_failed", 1);
    expect(restart).not.toHaveBeenCalled();
    await finish();
    expect(beforeReload).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(restart).toHaveBeenCalledWith("game_render_failed: device_lost");
  });
  it("keeps the retry when the same download is still stalled", async () => {
    const { finish, restart } = pending();
    await finish();
    expect(restart).toHaveBeenCalledWith("game_asset_download_failed");
  });
});

describe("graphics that go away", () => {
  /** What the app hands to the renderer when it opens it. */
  async function opened(o: { shared?: boolean } = {}) {
    const k = app(o), core = await import("../src/render/core"); let given: Parameters<typeof core.RenderCore.open>[0] | null = null;
    const open = vi.spyOn(core.RenderCore, "open").mockImplementation(async (x) => { given = x; throw new Error("enough"); });
    Object.assign(k.a, { opening: { backend: "webgl" }, settings: { quality: "auto" }, canvas: new StandIn() }); k.ui.loading = () => undefined;
    try { await expect(k.a.openCore()).rejects.toThrow("Graphics startup failed"); } finally { open.mockRestore(); }
    return { ...k, given: given! };
  }
  it("tries a fresh surface once and reports only the reason category when both fail", async () => {
    const k = app(), core = await import("../src/render/core"), fail = vi.fn(), reset = vi.fn();
    const next = Object.assign(new StandIn(), { ownerDocument: doc });
    const canvas = Object.assign(new StandIn(), { cloneNode: () => next, replaceWith: vi.fn() });
    Object.assign(k.a, { opening: {}, settings: { quality: "auto", look: "voxel" }, canvas, course: { failed() {} }, bootFailed() {} });
    Object.assign(k.a.looks, { resetStatus: reset, dispose() {} }); k.a.platform.fail = fail;
    const loading = vi.fn(); k.ui.loading = loading;
    const attempts: number[] = [];
    const open = vi.spyOn(core.RenderCore, "open").mockImplementation(async () => {
      attempts.push(performance.now());
      throw new DOMException("Sensitive driver text", "NotSupportedError");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined), log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await k.a.boot();
      expect(open.mock.calls.map(([o]) => [o.style, o.forceWebGL, o.conservativeStart])).toEqual([["voxel", false, true], ["pixel", true, true]]);
      expect(canvas.replaceWith.mock.calls[0]?.[0] === next).toBe(true);
      expect(reset).toHaveBeenCalledTimes(1);
      expect(attempts[1] - attempts[0]).toBeGreaterThanOrEqual(300);
      expect(loading).toHaveBeenCalledWith(1, "graphics", expect.any(Function));
      expect(k.a.settings.look).toBe("voxel");
      expect(fail.mock.calls).toEqual([["game_boot_failed: renderer_init:not_supported"]]);
    } finally { open.mockRestore(); warn.mockRestore(); log.mockRestore(); }
  });

  it("gives a lost graphics device a bounded recovery window on Pixel without changing saved preferences", async () => {
    const k = app(), core = await import("../src/render/core");
    const canvas = () => Object.assign(new StandIn(), { ownerDocument: doc, cloneNode: canvas, replaceWith() {} });
    k.ui.loading = () => undefined; k.a.looks.resetStatus = vi.fn();
    Object.assign(k.a, { opening: {}, settings: { quality: "auto", look: "voxel" }, canvas: canvas() });
    vi.stubGlobal("sessionStorage", { getItem: (key: string) => key === "oc-lost" ? "yes" : null });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const open = vi.spyOn(core.RenderCore, "open").mockRejectedValue(new DOMException("Not ready", "NotSupportedError"));
    try {
      await expect(k.a.openCore()).rejects.toThrow("Graphics retry failed");
      expect(open.mock.calls.map(([o]) => [o.style, o.forceWebGL])).toEqual([["pixel", true], ["pixel", true], ["pixel", false]]);
      expect(k.a.settings).toEqual({ quality: "auto", look: "voxel" });
    } finally { warn.mockRestore(); open.mockRestore(); vi.unstubAllGlobals(); }
  }, 15_000);

  it("remembers a loss during the first compile when the next context is refused, then clears it on recovery", async () => {
    const k = app(), core = await import("../src/render/core");
    const canvas = () => Object.assign(new StandIn(), { ownerDocument: doc, cloneNode: canvas, replaceWith() {} });
    const memory = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (n: string) => memory.get(n) ?? null, setItem: (n: string, v: string) => memory.set(n, v), removeItem: (n: string) => memory.delete(n) });
    const ok = vi.fn(), fail = vi.fn();
    Object.assign(k.a, { opening: {}, settings: { quality: "auto" }, canvas: canvas(), bootDone: ok,
      bootFailed: fail, actors: { people: { wardrobe: { profiles: {} } } }, prepareAvatar() {},
      looks: { ...k.a.looks, resetStatus() {}, bindCore() {} }, mark() {} });
    k.ui.loading = () => undefined;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const restored = { setDropLayer() {}, hold() {}, portrait() {} } as unknown as Awaited<ReturnType<typeof core.RenderCore.open>>;
    const open = vi.spyOn(core.RenderCore, "open")
      .mockRejectedValueOnce(new GraphicsLostError("lost during compile"))
      .mockImplementationOnce(async () => {
        expect(memory.get("oc-lost")).toBe("yes");
        throw new DOMException("Busy", "NotSupportedError");
      })
      .mockResolvedValueOnce(restored);
    try {
      await k.a.boot();
      expect(open.mock.calls.map(([o]) => [o.style, o.forceWebGL])).toEqual([["voxel", false], ["pixel", true], ["pixel", true]]);
      expect(memory.has("oc-lost")).toBe(false);
      expect(fail).not.toHaveBeenCalled();
      expect(ok).toHaveBeenCalledWith(restored);
    } finally { warn.mockRestore(); open.mockRestore(); vi.unstubAllGlobals(); }
  }, 15_000);

  it("does not replace the canvas or report a failure when the player leaves during the retry delay", async () => {
    const k = app(), core = await import("../src/render/core"), bootFailed = vi.fn(), fail = vi.fn();
    const canvas = Object.assign(new StandIn(), { cloneNode: vi.fn() });
    Object.assign(k.a, { opening: {}, settings: { quality: "auto" }, canvas, bootFailed });
    k.a.platform.fail = fail;
    k.ui.loading = () => undefined;
    const open = vi.spyOn(core.RenderCore, "open").mockImplementation(async () => {
      setTimeout(() => { k.a.dead = true; }, 0);
      throw new DOMException("No context", "NotSupportedError");
    });
    try {
      await k.a.boot();
      expect(open).toHaveBeenCalledTimes(1);
      expect(bootFailed).toHaveBeenCalledWith(expect.objectContaining({ message: "Opening cancelled" }));
      expect(canvas.cloneNode).not.toHaveBeenCalled();
      expect(fail).not.toHaveBeenCalled();
    } finally { open.mockRestore(); }
  });

  it("hold the hands until a picture is there again, and the look that stands in is shown without being chosen", async () => {
    const k = await opened(); k.frame(); expect(k.hub.getMode()).toBe("play");
    k.given.onLost!(); expect([k.a.dark, k.hub.getMode()]).toEqual([true, "menu"]);
    k.frame(); expect(k.hub.getMode()).toBe("menu");
    k.ui.ctx.queued = "real";
    k.given.onShow!("pixel", true); expect(k.ui.preparingLook).toBe(false);
    expect([k.a.dark, k.hub.getMode(), k.seen]).toEqual([false, "play", ["pixel"]]);
  });
  it("keep the hands also when a question is answered meanwhile", async () => {
    const k = await opened(); k.frame(); k.given.onLost!(); void k.ui.ask({ title: "A friend is here", text: "", yes: "OK", no: null }); k.ui.questions.answer(true); expect(k.hub.getMode()).toBe("menu");
    k.given.onShow!("voxel", false); expect(k.hub.getMode()).toBe("play");
  });
  it("end the painting of small pictures when nothing brings them back", () => {
    const k = app(), dispose = vi.fn(), quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.assign(k.a, { dead: false, core: { running: true }, looks: { dispose }, course: { failed() {} } }); k.ui.loading = () => undefined;
    k.a.failed(new Error("gone")); k.a.failed(new Error("again")); quiet.mockRestore(); expect(dispose).toHaveBeenCalledTimes(1);
    expect(k.a.audio.destroy).toHaveBeenCalledTimes(1);
  });
  it("end on a page that says the picture was lost, and not that the device cannot play", async () => {
    const k = await opened(), shown: unknown[] = [], quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    Object.assign(k.a, { dead: false, core: { running: true }, looks: { dispose() {} }, course: { failed() {} } }); k.ui.loading = (_: number, stage: string, press: unknown) => shown.push([stage, typeof press]);
    const memory = new Map<string, string>(); vi.stubGlobal("sessionStorage", { getItem: (n: string) => memory.get(n) ?? null, setItem: (n: string, v: string) => memory.set(n, v), removeItem: (n: string) => memory.delete(n) });
    k.given.onFatal!("gone"); expect(shown).toEqual([["lost", "function"]]);
    // A browser that refuses graphics for a while does so after the reload as well, and that is still no fault of the device.
    for (const [before, says] of [["lost", "lost"], ["nothing", "failed"]]) {
      if (before === "nothing") memory.clear();
      const next = await opened(); Object.assign(next.a, { dead: false, core: null, platform: { canReloadPage: true, fail() {} }, looks: { dispose() {} }, course: { failed() {} }, openCore: async () => { throw new Error("refused"); }, bootFailed() {} }); shown.length = 0;
      next.ui.loading = k.ui.loading; await next.a.boot(); expect(shown).toEqual([[says, "function"]]);
    }
    quiet.mockRestore(); vi.unstubAllGlobals();
    Object.assign(StandIn.prototype, { getTotalLength: () => 1, getPointAtLength: () => ({ x: 0, y: 0 }) });
    const page = new LoadingPage(); page.stage = "lost"; page.press = () => undefined; page.render();
    expect((page as unknown as { words: HTMLElement }).words.textContent).toBe(en["look.lost"]);
  });
  it("leave an open page open when they come back", async () => {
    const k = await opened(); k.ui.screen = "bag"; k.given.onLost!(); k.given.onShow!("voxel", false); k.frame(); expect(k.hub.getMode()).toBe("menu");
  });
});

describe("the picture", () => {
  it("has the water's veil from the first moment on in which the eye is under, and not above the surface", () => {
    const w = new FakeWorld(); w.put(0, FLOOR + 1, 0, "water"); w.put(0, FLOOR + 2, 0, "water");
    const at = (y: number) => drowned({ x: 0.5, y, z: 0.5 }, w);
    expect([at(FLOOR + 1.5), at(FLOOR + 2.5), at(FLOOR + 2.95), at(FLOOR + 3.5)]).toEqual([true, true, false, false]); expect(drowned({ x: 5.5, y: FLOOR + 1.5, z: 0.5 }, w), "air is not water").toBe(false);
  });
  it("promises no block where none goes down: under a page, and in a shared world that is full", () => {
    const at = { x: 1 } as Preview, sim = { preview: vi.fn(() => at) };
    expect(marksOf(sim, { hidden: false, full: false })).toBe(at); expect(marksOf(sim, { hidden: true, full: false })).toBeNull(); expect(marksOf(sim, { hidden: false, full: true })).toBeNull(); expect(sim.preview).toHaveBeenCalledTimes(1);
  });
});

describe("one frame of the app", () => {
  const land = (w = new FakeWorld()) => Object.assign(w, { spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 }, waylamps: FAR, hash: () => "", forPlaced() {} });
  /** A world that runs under the real frame, with nobody behind the sound and the pages. */
  function running(o: { shared?: boolean; world?: FakeWorld } = {}) {
    const k = app(o), world = land(o.world), session = new Session({ world, mode: "journey" }), huds: HudState[] = [], plans: unknown[] = [];
    if (o.shared) Object.defineProperty(session, "shared", { value: true });
    const nothing = () => undefined, core = { sign: nothing, handle: nothing, plan: (at: unknown) => { plans.push(at); } };
    Object.assign(k.a, { land: { world }, session, rig: new CameraRig(), settings: { fov: 70 }, opening: { fov: null, still: false, clean: false }, canvas: { clientWidth: 844, clientHeight: 390, getBoundingClientRect: () => ({ left: 0, top: 0, width: 844, height: 390 }) }, clock: 0, quiet: 0, helper: null, stations: new Set(["hands"]), core, audio: { sign: nothing, event: nothing }, friends: { play: null, worldFull: false, tags: () => [], marks: () => [], way: () => null }, lay: { update: nothing } });
    k.ui.update = (h: HudState) => { huds.push(h); }; k.ui.event = nothing;
    k.a.help(session, "all");
    const frame = (dt = 1 / 60) => { k.a.setHands(); return k.a.playFrame(session, dt) as FrameView; };
    return { ...k, world, session, huds, plans, run: frame, frames: (n: number) => { for (let i = 0; i < n; i++) frame(); } };
  }
  it("lets a solo world stand still while there is no picture, says so in both languages, and goes on by itself", () => {
    const k = running(); k.frames(10); const { sim } = k.session, at = sim.tick; expect(at).toBeGreaterThan(5); expect(k.huds.at(-1)!.said).toBeNull();
    k.a.dark = true; k.frames(60); expect(sim.tick).toBe(at); expect(k.huds.at(-1)!.said!.text).toBe(en["looks.lost"]);
    setLanguage("fr"); k.run(); expect(k.huds.at(-1)!.said!.text).toBe(fr["looks.lost"]); setLanguage("en");
    k.a.dark = false; k.frames(10); expect(sim.tick).toBeGreaterThan(at); expect(k.huds.at(-1)!.said).toBeNull();
  });
  it("does not stop a shared world for it: its maker only stands still", () => {
    const k = running({ shared: true }); k.frames(5); k.hub.setMode("play"); k.a.dark = true; const { sim } = k.session, at = sim.tick, { x, z } = sim.player;
    k.run(); (k.hub as unknown as { held: Set<string> }).held.add("forward"); k.frames(60);
    expect(sim.tick).toBeGreaterThan(at + 50); expect([sim.player.x, sim.player.z]).toEqual([x, z]); expect(k.huds.at(-1)!.said!.text).toBe(en["looks.lost.shared"]);
  });
  it("never draws the eye under water without the water, on the way in and on the way out", () => {
    const world = new FakeWorld(); for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = -6; y <= 0; y++) world.put(x, FLOOR + y, z, "water");
    const k = running({ world }), p = k.session.sim.player; let under = 0, over = 0; p.y = p.py = FLOOR + 4;
    for (let i = 0; i < 400; i++) {
      if (i >= 200 && i < 240) p.vy = 8;
      const f = k.run(1 / 97), wet = drowned(f.camera, world); expect(f.underwater, `frame ${i}`).toBe(wet); if (wet) under++; else over++;
    }
    expect(under).toBeGreaterThan(20); expect(over).toBeGreaterThan(60);
  });
  it("shows the renderer where the next block would stand, but not in a world that is full", () => {
    const k = running({ shared: true }); k.session.sim.player.slots[0] = { item: "dirt", count: 3 }; k.hub.pitch = -0.8; k.frames(5);
    expect(k.plans.at(-1)).toMatchObject({ why: null }); k.a.friends.worldFull = true; k.run(); expect(k.plans.at(-1)).toBeNull();
  });
  it("shows every line the almanac and the guide have, in the language of the player, without a list of its own", () => {
    const k = running(), host = k.a.host(), lines = host.almanac()!; expect(lines.map((l: { id: string }) => l.id).sort()).toEqual(Object.keys(ALMANAC_TEXT).sort());
    const plain = (text: string) => text.replace(/\u00a0/g, " "), said = (key: string) => plain(tMaybe(key, "?"));
    for (const lang of ["en", "fr"] as const) {
      setLanguage(lang);
      for (const { id } of lines) expect([said(`almanac.${id}`), said(`almanac.${id}.hint`)]).toEqual([plain(ALMANAC_TEXT[id as keyof typeof ALMANAC_TEXT].title[lang]), plain(ALMANAC_TEXT[id as keyof typeof ALMANAC_TEXT].hint[lang])]);
      for (const [id, text] of Object.entries(GOAL_TEXT)) expect(said(`goal.${id}`), id).toBe(plain(text.title[lang]));
      for (const [id, text] of Object.entries(NOTICE_TEXT)) expect(said(`goal.say.${id}`), id).toBe(plain(text[lang]));
    }
    setLanguage("en"); Object.assign(k.a, { session: new Session({ world: land(), mode: "workshop" }) }); expect(host.almanac(), "a Workshop has no list").toBeNull();
  });
  it("asks for the steps of friends when it enters a shared world, and tells the sound that air is nothing", async () => {
    const k = app(), world = land(), { sim } = new Session({ world, mode: "journey" }), play = { sim: Object.assign(sim, { friendSteps: false, ledger: { onRefused: null } }), info: { mode: "journey" }, code: "ABCDEFGH" }, enter = vi.fn(async () => play);
    Object.assign(k.a, { booted: Promise.resolve(), sew() {}, friends: { enter, play }, course: { way: (gate: object) => ({ ...gate, anew: false }) }, land: { world }, platform: { saves: { pref: () => undefined } }, arrive: async () => false });
    await k.a.openGate({ code: "ABCDEFGH" }, () => true); expect(play.sim.friendSteps).toBe(true); expect(enter, "the course says how").toHaveBeenCalledWith({ code: "ABCDEFGH", anew: false, create: undefined, bring: undefined });
    world.put(0, FLOOR + 1, 0, "water"); expect([familyAt(world, 0, FLOOR + 1, 0), familyAt(world, 0, FLOOR + 5, 0), familyAt(undefined, 0, 0, 0), familyAt(world, 0, FLOOR, 0)]).toEqual(["liquid", "", "", "earth"]);
  });
});

describe("the row switch", () => {
  it("counts only while a block for rows is in hand, says once what it does, and starts dark in every world", () => {
    const hub = { laying: false }, told = vi.fn(), s = new LaySwitch(hub, told), el = s.el as unknown as StandIn, press = () => el.fire("pointerdown", { preventDefault() {}, stopPropagation() {} });
    s.update("dirt"); expect([el.hidden, hub.laying]).toEqual([false, false]);
    press(); expect([hub.laying, told.mock.calls.length]).toEqual([true, 1]);
    s.update("wood_pickaxe"); expect([el.hidden, hub.laying], "a pick always digs").toEqual([true, false]);
    s.update("stone_bricks"); expect(hub.laying).toBe(true);
    press(); expect([hub.laying, told.mock.calls.length]).toEqual([false, 1]);
    press(); s.reset(); s.update("dirt"); expect(hub.laying).toBe(false);
  });
});

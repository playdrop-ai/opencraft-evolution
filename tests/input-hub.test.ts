import { describe, expect, it } from "vitest";
import { Bindings, InputHub, type HubEvent, type PadState } from "../src/input";
import { LookGesture, shapeStick } from "../src/input/gestures";

/** Enough of a window and a canvas for the hub to run in Node. */
function rig(options: { standalone?: boolean; keyboard?: object } = {}) {
  let time = 0, freed = 0, pad: PadState | null = null;
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null as unknown, hidden: false, exitPointerLock() { freed++; }, fullscreenElement: null as unknown, documentElement: { requestFullscreen: async () => {} } });
  const win = Object.assign(new EventTarget(), { document: doc, setTimeout, clearTimeout, navigator: { keyboard: options.keyboard } }) as unknown as Window;
  const node = () => Object.assign(new EventTarget(), {
    style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, hidden: false, ownerDocument: doc,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 844, height: 390, right: 844, bottom: 390, x: 0, y: 0 }), setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true,
  }) as unknown as HTMLElement;
  const surface = node(), hub = new InputHub({ surface, win, pads: () => pad, now: () => time, standalone: options.standalone });
  const events: HubEvent[] = []; hub.on((e) => events.push(e));
  const send = (to: EventTarget, type: string, fields: object) => { const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields); to.dispatchEvent(e); return e; };
  return {
    hub, surface, events, node, send, win, doc, freed: () => freed,
    full: async (on: boolean) => { doc.fullscreenElement = on ? doc.documentElement : null; doc.dispatchEvent(new Event("fullscreenchange")); await new Promise((r) => setTimeout(r, 0)); },
    key: (code: string, down = true) => send(win, down ? "keydown" : "keyup", { code, key: code }),
    pass: (ms: number) => { time += ms; hub.update(ms / 1000); },
    setPad: (p: Partial<PadState> | null) => { pad = p && { connected: true, id: "test", mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), ...p } as PadState; },
  };
}
const buttons = (...down: number[]) => Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 }));

describe("a replacement graphics surface", () => {
  it("moves pointer handling to the fresh canvas exactly once and releases both when closed", () => {
    const r = rig(), next = r.node();
    r.hub.setMode("play");
    r.hub.mouse.replaceSurface(next);
    expect(r.send(r.surface, "contextmenu", {}).defaultPrevented).toBe(false);
    expect(r.send(next, "contextmenu", {}).defaultPrevented).toBe(true);
    r.key("KeyW"); expect(r.hub.sample(0).moveZ).toBe(1);
    r.hub.destroy();
    expect(r.send(next, "contextmenu", {}).defaultPrevented).toBe(false);
  });
});

describe("keyboard", () => {
  it("takes F5 for the camera only during play and leaves explicit reload shortcuts alone", () => {
    const r = rig(); r.hub.setMode("play");
    expect(r.key("F5").defaultPrevented).toBe(true);
    r.key("F5", false);
    expect(r.events.filter(e => e.type === "action")).toMatchObject([{ action: "camera" }]);
    expect(r.send(r.win, "keydown", { code: "F5", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(r.send(r.win, "keydown", { code: "F5", shiftKey: true }).defaultPrevented).toBe(false);
    r.hub.setMode("menu"); expect(r.key("F5").defaultPrevented).toBe(false);
    r.hub.destroy();
  });
  it("walks, evens out diagonals and releases", () => {
    const r = rig(); r.hub.setMode("play");
    r.key("KeyW"); expect(r.hub.sample(0)).toMatchObject({ moveX: 0, moveZ: 1 });
    r.key("KeyD"); const i = r.hub.sample(1);
    expect(Math.hypot(i.moveX, i.moveZ)).toBeCloseTo(1, 5);
    r.key("KeyW", false); r.key("KeyD", false);
    expect(r.hub.sample(2)).toMatchObject({ moveX: 0, moveZ: 0 });
  });
  it("lets go of everything with Command, because a Mac says nothing about keys that were let go meanwhile", () => {
    const r = rig(); r.hub.setMode("play");
    r.key("KeyW"); r.key("MetaLeft"); r.key("MetaLeft", false);
    expect(r.hub.sample(0)).toMatchObject({ moveX: 0, moveZ: 0 });
    r.key("KeyW"); expect(r.hub.sample(1).moveZ).toBe(1);
  });
  it("counts a press shorter than one tick exactly once", () => {
    const r = rig(); r.hub.setMode("play");
    r.key("Space"); r.key("Space", false);
    expect([0, 1, 2].map((t) => r.hub.sample(t).jump)).toEqual([true, false, false]);
    r.key("KeyU"); r.key("KeyU", false);
    expect([3, 4].map((t) => r.hub.sample(t).flyToggle)).toEqual([true, false]);
  });
  it("drops held keys when a menu opens and when the window loses focus", () => {
    const r = rig(); r.hub.setMode("play");
    r.key("KeyW"); r.hub.setMode("menu"); r.hub.setMode("play");
    expect(r.hub.sample(0).moveZ).toBe(0);
  });
  it("goes on walking while Control is held, and says once per step that it does not run in a window", () => {
    const r = rig({ standalone: true }); r.hub.setMode("play");
    const hold = (code: string, down = true) => r.send(r.win, down ? "keydown" : "keyup", { code, key: code, ctrlKey: true });
    r.key("KeyW"); hold("ControlLeft"); expect(r.hub.sample(0)).toMatchObject({ moveZ: 1, sprint: false }); expect(r.events.filter((e) => e.type === "noRun")).toHaveLength(1);
    expect(hold("KeyD").defaultPrevented).toBe(true); expect(hold("Space").defaultPrevented).toBe(true); expect(r.hub.sample(1).moveX).toBeGreaterThan(0.5);
    // What the browser means by Control and a letter stays its own, unless it is a step.
    expect(hold("KeyR").defaultPrevented).toBe(false); expect(hold("KeyE").defaultPrevented).toBe(false); expect(r.events.some((e) => e.type === "action")).toBe(false);
    // Only with Control down does the browser ask before it closes the tab.
    expect(r.send(r.win, "beforeunload", {}).defaultPrevented).toBe(true); r.key("ControlLeft", false); expect(r.send(r.win, "beforeunload", {}).defaultPrevented).toBe(false);
  });
  it("runs with Control in a full screen that hands over its keys, and stops with it", async () => {
    const locked: string[][] = [], r = rig({ standalone: true, keyboard: { lock: async (codes: string[]) => { locked.push(codes); }, unlock() {} } }); r.hub.setMode("play");
    expect(r.key("F11").defaultPrevented).toBe(true); await r.full(true); expect(locked[0]).toContain("KeyW"); expect(locked[0]).not.toContain("Escape");
    r.key("KeyW"); r.key("ControlLeft"); expect(r.hub.sample(0)).toMatchObject({ moveZ: 1, sprint: true }); expect(r.events.some((e) => e.type === "noRun")).toBe(false);
    r.key("ControlLeft", false); expect(r.hub.sample(1).sprint).toBe(false); r.key("ControlLeft"); await r.full(false); expect(r.hub.sample(2)).toMatchObject({ moveZ: 0, sprint: false });
  });
  it("releases a late event-only pointer lock after an invite opens", async () => {
    const r = rig(); r.hub.setMode("play");
    Object.assign(r.surface, { requestPointerLock() {} });
    await r.hub.mouse.capture(); // Older browsers have no pending promise to await.
    r.hub.mouse.freePointer();
    r.doc.pointerLockElement = r.surface; r.doc.dispatchEvent(new Event("pointerlockchange"));
    expect(r.freed()).toBe(1);
    expect(r.events.some((e) => e.type === "capture" && e.captured)).toBe(false);
    r.hub.destroy();
  });
  it("leaves the mouse free for whoever goes on with a finger, and does not take that for a pause", () => {
    const r = rig(); let asked = 0; (r.surface as unknown as { requestPointerLock(): Promise<void> }).requestPointerLock = async () => { asked++; };
    r.send(r.win, "pointerdown", { pointerType: "touch" }); r.hub.setMode("play"); r.hub.capturePointer(); expect(asked).toBe(0); expect(r.hub.device).toBe("touch");
    r.key("KeyW"); r.hub.capturePointer(); expect(asked).toBe(1); expect(r.hub.device).toBe("keyboard");
    // It was captured, and then a finger comes down on the picture.
    r.doc.pointerLockElement = r.surface; r.doc.dispatchEvent(new Event("pointerlockchange")); r.send(r.surface, "pointerdown", { pointerType: "touch" }); expect(r.freed()).toBe(1);
    r.doc.pointerLockElement = null; r.doc.dispatchEvent(new Event("pointerlockchange")); expect(r.events.filter((e) => e.type === "capture")).toEqual([{ type: "capture", captured: true }]);
  });
  it("picks slots with digits and styles with F1 to F4", () => {
    const r = rig(); r.hub.setMode("play");
    r.key("Digit4"); expect(r.hub.sample(0).slot).toBe(3);
    ["F1", "F2", "F3", "F4"].forEach((k) => r.key(k));
    expect(r.events.flatMap((e) => (e.type === "style" ? [e.style] : []))).toEqual(["pixel", "voxel", "toon", "real"]);
  });
  it("leaves Escape to a host and to the browser", () => {
    const hosted = rig(); hosted.hub.setMode("play");
    expect(hosted.key("Escape").defaultPrevented).toBe(false);
    expect(hosted.events.some((e) => e.type === "action")).toBe(false);
  });
});

describe("bindings", () => {
  it("moves a key from one action to another and refuses reserved keys", () => {
    const b = new Bindings();
    b.bind("jump", "KeyW");
    expect(b.actionFor("KeyW")).toBe("jump"); expect(b.codesFor("forward")).not.toContain("KeyW");
    expect(b.bind("jump", "Escape")).toMatchObject({ ok: false });
    const again = new Bindings(b.save()); expect(again.actionFor("KeyW")).toBe("jump");
    again.reset(); expect(again.actionFor("KeyW")).toBe("forward");
  });
  it("keeps F5 after another action takes N and cannot assign reload to unrelated actions", () => {
    const keys = new Bindings();
    keys.bind("book", "KeyN");
    const again = new Bindings(keys.save());
    expect(again.actionFor("F5")).toBe("camera");
    expect(again.actionFor("KeyN")).toBe("book");
    expect(new Bindings({ jump: ["F5"] }).codesFor("jump")).not.toContain("F5");
  });
  it("survives damaged saves", () => { expect(() => new Bindings({ jump: "x", bogus: ["KeyA"] } as never)).not.toThrow(); });
});

describe("gestures", () => {
  it("tells a tap, a hold and a look apart", () => {
    const tap = new LookGesture(10, 10, 0, true); expect(tap.end(120)).toBe(true);
    const hold = new LookGesture(10, 10, 0, true); expect(hold.charge(600)).toBeGreaterThanOrEqual(1);
    const look = new LookGesture(10, 10, 0, true); look.move(60, 10); expect(look.charge(900)).toBe(0); expect(look.takeLook()[0]).toBeCloseTo(39); expect(look.end(900)).toBe(false);
  });
  it("shapes a stick: dead centre, smooth, never above one", () => {
    expect(shapeStick(0.05, 0.05, 0.15, 1.5)).toEqual([0, 0]);
    const full = shapeStick(1, 1, 0.15, 1.5); expect(Math.hypot(...full)).toBeLessThanOrEqual(1.0001);
  });
});

describe("controller", () => {
  it("maps sticks, triggers, bumpers and the d-pad", () => {
    const r = rig(); r.hub.setMode("play");
    r.setPad({ axes: [0, -1, 1, 0], buttons: buttons() }); r.pass(16); r.pass(16);
    expect(r.hub.sample(0).moveZ).toBeCloseTo(1, 2); expect(r.hub.yaw).toBeLessThan(0); expect(r.hub.device).toBe("pad");
    r.setPad({ buttons: buttons(7) }); r.pass(16); expect(r.hub.sample(1).primary).toBe(true);
    r.setPad({ buttons: buttons(5) }); r.pass(16); expect(r.hub.slot).toBe(1);
    r.setPad({ buttons: buttons() }); r.pass(16); r.setPad({ buttons: buttons(4) }); r.pass(16); expect(r.hub.slot).toBe(0);
    r.events.length = 0;
    const tap = (n: number) => { r.setPad({ buttons: buttons(n) }); r.pass(16); r.setPad({ buttons: buttons() }); r.pass(16); return r.events.splice(0).filter((e) => e.type !== "device" && e.type !== "slot"); };
    // Down drops one item. Menu navigation uses the same D-pad without dropping.
    expect(tap(12)).toMatchObject([{ type: "action", action: "looks" }]); expect(tap(13)).toMatchObject([{ type: "action", action: "drop" }]);
    expect(tap(14)).toMatchObject([{ type: "action", action: "match" }]); expect(tap(15)).toMatchObject([{ type: "action", action: "goal" }]);
  });
  it.each([
    ["Xbox", 0, 1, 2, 3, "X", "Y"],
    ["DualSense", 0, 1, 2, 3, "□", "△"],
    ["Nintendo Switch Pro Controller", 1, 0, 3, 2, "X", "Y"],
  ] as const)("keeps %s face buttons and prompts consistent in play and in menus", (id, jump, crouch, craft, pack, bookLabel, packLabel) => {
    const r = rig(); r.hub.setMode("play");
    const poll = (...down: number[]) => { r.setPad({ id, buttons: buttons(...down) }); r.pass(16); };
    poll(jump); expect(r.hub.sample(1).jump).toBe(true);
    poll(crouch); expect(r.hub.sample(2).crouch).toBe(true);
    expect(r.hub.prompt("book")).toBe(bookLabel); expect(r.hub.prompt("pack")).toBe(packLabel);
    poll(); poll(craft); poll(); poll(pack); poll(); poll(13); poll(13); poll();
    expect(r.events.filter(e => e.type === "action")).toMatchObject([{ action: "book" }, { action: "pack" }, { action: "drop" }]);
    r.hub.setMode("menu"); poll(); poll(jump); poll(); poll(crouch); poll(); poll(13); poll();
    expect(r.events.filter(e => e.type === "nav")).toMatchObject([{ nav: "accept" }, { nav: "back" }, { nav: "down" }]);
    expect(r.events.filter(e => e.type === "action" && e.action === "drop")).toHaveLength(1);
    r.hub.destroy();
  });
  it("waits for release before steering a new confirmation with the stick or D-pad", () => {
    for (const controls of [{ axes: [-1, 0, 0, 0] }, { axes: [0, -1, 0, 0] }, { buttons: buttons(14) }]) {
      const r = rig(); r.hub.setMode("play");
      r.setPad(controls); r.pass(16);
      r.hub.setMode("menu"); r.hub.pad.waitForNeutral(); r.events.length = 0;
      for (let i = 0; i < 60; i++) r.pass(16);
      expect(r.events.filter(e => e.type === "nav")).toEqual([]);
      r.setPad({}); r.pass(16);
      r.setPad(controls); r.pass(16);
      expect(r.events.filter(e => e.type === "nav")).toHaveLength(1);
      r.hub.destroy();
    }
  });
  it("moves focus in menus and repeats while held", () => {
    const r = rig(); r.setPad({}); r.pass(16);
    r.setPad({ buttons: buttons(13) }); for (let i = 0; i < 60; i++) r.pass(16);
    expect(r.events.filter((e) => e.type === "nav" && e.nav === "down").length).toBeGreaterThan(2);
  });
  it("does not carry the button that closed a menu into the game", () => {
    const r = rig(); r.setPad({ buttons: buttons(0) }); r.pass(16);
    r.hub.setMode("play"); r.pass(16);
    expect(r.hub.sample(0).jump).toBe(false);
  });
  it("lets go when the controller is unplugged", () => {
    const r = rig(); r.hub.setMode("play");
    r.setPad({ axes: [0, -1, 0, 0] }); r.pass(16); r.setPad(null); r.pass(16);
    expect(r.hub.sample(0).moveZ).toBe(0);
  });
});

describe("a controller that vanishes", () => {
  it("does not leave the view turning when only the right stick was pushed", () => {
    const r = rig(); r.hub.setMode("play");
    r.setPad({ axes: [0, 0, 1, 0] }); for (let i = 0; i < 20; i++) r.pass(16);
    const seen = r.hub.yaw; expect(seen).toBeLessThan(-0.2);
    r.setPad(null); r.pass(16); const at = r.hub.yaw;
    for (let i = 0; i < 60; i++) r.pass(16);
    expect(r.hub.yaw).toBe(at); expect(Math.abs(at - seen)).toBeLessThan(0.1);
  });
});

describe("touch", () => {
  const layer = () => { const r = rig(), area = r.node(), jump = r.node(); r.hub.attachTouch({ area, stick: r.node(), knob: r.node(), ring: r.node(), buttons: [{ el: jump, action: "jump", kind: "hold" }] } as never); r.hub.setMode("play"); return { ...r, area, jump }; };
  const at = (pointerId: number, clientX: number, clientY: number) => ({ pointerId, clientX, clientY, pointerType: "touch", button: 0, isPrimary: pointerId === 1 });
  it("taps sprint before walking, stops on release and clears the toggle when opening a menu", () => {
    const r = rig(), area = r.node(), sprint = Object.assign(r.node(), { setAttribute() {} });
    r.hub.attachTouch({ area, stick: r.node(), knob: r.node(), ring: r.node(), buttons: [{ el: sprint, action: "sprint" }] });
    r.hub.setMode("play");
    const walk = () => { r.send(area, "pointerdown", at(1, 100, 280)); r.send(area, "pointermove", at(1, 100, 240)); r.pass(16); };
    const toggle = () => { r.send(sprint, "pointerdown", at(2, 700, 200)); r.send(sprint, "pointerup", at(2, 700, 200)); };
    toggle(); walk(); expect(r.hub.sample(0).sprint).toBe(true);
    r.send(area, "pointerup", at(1, 100, 240)); walk(); expect(r.hub.sample(1).sprint).toBe(false);
    toggle(); expect(r.hub.sample(2).sprint).toBe(true);
    r.hub.setMode("menu"); r.hub.setMode("play"); walk(); expect(r.hub.sample(3).sprint).toBe(false);
    r.hub.destroy();
  });
  it("walks with one thumb and looks with the other at the same time", () => {
    const r = layer();
    r.send(r.area, "pointerdown", at(1, 120, 280)); r.send(r.area, "pointerdown", at(2, 600, 200));
    r.send(r.area, "pointermove", at(1, 120, 225)); r.send(r.area, "pointermove", at(2, 660, 200)); r.pass(16);
    const i = r.hub.sample(0);
    expect(i.moveZ).toBeGreaterThan(0.8); expect(i.yaw).toBeLessThan(-0.1);
    r.send(r.area, "pointerup", at(1, 120, 225)); r.pass(16);
    expect(r.hub.sample(1).moveZ).toBe(0);
  });
  it("places on a tap, digs on a hold, lights on a hold when asked", () => {
    const r = layer();
    r.send(r.area, "pointerdown", at(3, 600, 200)); r.pass(80); r.send(r.area, "pointerup", at(3, 600, 200));
    expect(r.hub.sample(0)).toMatchObject({ secondary: true, primary: false });
    for (let t = 1; t < 5; t++) r.hub.sample(t);
    r.send(r.area, "pointerdown", at(4, 600, 200)); for (let i = 0; i < 40; i++) r.pass(16);
    expect(r.hub.sample(6)).toMatchObject({ primary: true, secondary: false });
    r.send(r.area, "pointerup", at(4, 600, 200)); expect(r.hub.sample(7).primary).toBe(false);
    r.hub.holdAction = "place";
    r.send(r.area, "pointerdown", at(5, 600, 200)); for (let i = 0; i < 40; i++) r.pass(16);
    r.hub.holdAction = "dig"; // the aim may change while the thumb is still down
    expect(r.hub.sample(8)).toMatchObject({ primary: false, secondary: true });
    r.send(r.area, "pointercancel", at(5, 600, 200)); expect(r.hub.sample(9).secondary).toBe(false);
  });
});

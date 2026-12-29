import { describe, expect, it } from "vitest";
import { DAY_TICKS, type CreatureKind } from "../src/contract";
import { CREATURES } from "../src/content/creatures";
import { InputHub, surroundings, type HubEvent, type PadState } from "../src/input";
import { SmoothLook, StickTurn, helpAim, landStrike, pickAim, stepAhead, thumbGain } from "../src/input/feel";
import { LookGesture } from "../src/input/gestures";
import { Haptics } from "../src/input/haptics";
import { slotUnder } from "../src/ui/hud/bar";
import { FLOOR, FakeWorld, newSim } from "./sim-fake-world";

const G = FLOOR + 1;
/** A hub with a phone in front of it. Fingers and buttons go in, the real simulation reads what comes out. */
function phone() {
  let time = 0, pad: PadState | null = null;
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null, hidden: false, exitPointerLock() {} });
  const win = Object.assign(new EventTarget(), { document: doc, setTimeout, clearTimeout }) as unknown as Window;
  const node = () => Object.assign(new EventTarget(), {
    style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} }, ownerDocument: doc, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844 }),
  }) as unknown as HTMLElement;
  const hub = new InputHub({ surface: node(), win, pads: () => pad, now: () => time }), area = node(), jump = node(), events: HubEvent[] = [];
  hub.attachTouch({ area, stick: node(), knob: node(), ring: node(), buttons: [{ el: jump, action: "jump" }] });
  hub.on((e) => events.push(e)); hub.setMode("play");
  const finger = (type: string, id: number, x: number, y: number, to = area) => { to.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, pointerType: "touch" })); };
  return { hub, area, jump, events, finger, pass: (ms = 1000 / 60) => { time += ms; hub.update(ms / 1000); }, setPad: (axes: number[], ...down: number[]) => { pad = { id: "pad", axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), value: down.includes(i) ? 1 : 0 })) }; } };
}

describe("a thumb that looks around", () => {
  it("turns finely when slow, further when fast, and loses nothing on the way", () => {
    expect(thumbGain(40)).toBeLessThan(0.8); expect(thumbGain(600)).toBeGreaterThan(0.9); expect(thumbGain(1600)).toBeCloseTo(1.75, 2);
    for (let v = 0; v < 2000; v += 50) expect(thumbGain(v + 50)).toBeGreaterThanOrEqual(thumbGain(v));
    const s = new SmoothLook(); let out = 0, given = 0;
    s.add(30, 0); given = 30; for (let i = 0; i < 30; i++) out += s.take(0, 0, 1 / 60)[0];
    expect(out).toBeCloseTo(given, 3);
  });
  it("keeps the view still while a digging thumb rolls, follows a sweep, and settles again", () => {
    const g = new LookGesture(200, 400, 0); g.charge(300); expect(g.charge(316)).toBe(1);
    g.move(208, 405); g.move(194, 392); g.move(203, 408); expect(g.takeLook()).toEqual([0, 0]);
    g.move(240, 400); expect(g.takeLook()[0]).toBeGreaterThan(20); g.charge(400);
    g.move(250, 400); expect(g.takeLook()[0]).toBeCloseTo(10); g.charge(420);
    for (let t = 440; t < 800; t += 16) g.charge(t);
    g.move(258, 404); expect(g.takeLook()).toEqual([0, 0]);
  });
  it("turns the view with the thumb that jumps", () => {
    const p = phone(); p.finger("pointerdown", 4, 330, 780, p.jump); p.pass(); expect(p.hub.sample(1).jump).toBe(true);
    for (let i = 1; i <= 8; i++) { p.finger("pointermove", 4, 330 - i * 12, 780, p.jump); p.pass(); }
    expect(p.hub.yaw).toBeGreaterThan(0.25); expect(p.hub.sample(2).jump).toBe(true);
    p.finger("pointerup", 4, 234, 780, p.jump); p.hub.sample(3); expect(p.hub.sample(4).jump).toBe(false);
  });
  it("lets a hurried tap slide when it strikes, but not when it builds", () => {
    const hasty = () => { const g = new LookGesture(100, 100, 0); g.move(114, 108); return g; };
    expect(hasty().end(120, 0)).toBe(false); expect(hasty().end(120, 26)).toBe(true); expect(hasty().end(500, 26)).toBe(false);
  });
});

describe("hopping up by itself", () => {
  const climb = (walk: (p: ReturnType<typeof phone>) => void, set?: (p: ReturnType<typeof phone>) => void) => {
    const w = new FakeWorld(); for (let k = 1; k <= 4; k++) for (let z = -3 * k - 40; z < -3 * k; z++) for (let x = -2; x < 3; x++) w.put(x, FLOOR + k, z, "dirt");
    const sim = newSim(w), p = phone(); set?.(p); walk(p);
    let slow = 0; for (let i = 0; i < 260; i++) { p.pass(); const z = sim.player.z; sim.step(p.hub.sample(sim.tick + 1)); p.hub.guide(surroundings(sim.player, sim.view(1), w)); if (i > 20 && sim.player.z > -12 && z - sim.player.z < 0.02) slow++; }
    return { y: sim.player.y, slow };
  };
  const thumb = (p: ReturnType<typeof phone>) => { p.finger("pointerdown", 1, 80, 600); p.finger("pointermove", 1, 80, 540); };
  it("climbs a terrace with the walking thumb alone and never stops at an edge", () => { const r = climb(thumb); expect(r.y).toBeGreaterThan(G + 3.9); expect(r.slow).toBeLessThan(3); });
  it("does the same for a controller", () => { expect(climb((p) => p.setPad([0, -1, 0, 0])).y).toBeGreaterThan(G + 3.9); });
  it("leaves the keyboard and those who switched it off alone", () => {
    expect(climb((p) => p.hub.mouse && Object.assign(p.hub, { device: "keyboard", stick: { x: 0, z: 1, sprint: false, from: "keyboard" } })).y).toBeLessThan(G + 0.1);
    expect(climb(thumb, (p) => { p.hub.feel.autoHop = false; }).y).toBeLessThan(G + 0.1);
  });
  it("knows a wall, a low ceiling and level ground", () => {
    const at = (cells: Record<string, number>) => (x: number, y: number, z: number) => cells[`${x},${y},${z}`] ?? (y < 10 ? 1 : 0), me = { x: 0.5, y: 10, z: 0.3 };
    expect(stepAhead(at({}), me, 0, 0, 1)).toBe(false); expect(stepAhead(at({ "0,10,-1": 1 }), me, 0, 0, 1)).toBe(true); expect(stepAhead(at({ "0,10,-1": 1 }), me, 0, 0, -1)).toBe(false);
    expect(stepAhead(at({ "0,10,-1": 1, "0,11,-1": 1 }), me, 0, 0, 1)).toBe(false); expect(stepAhead(at({ "0,10,-1": 1, "0,12,0": 1 }), me, 0, 0, 1)).toBe(false);
    expect(stepAhead(at({ "0,10,-1": 0.5 }), me, 0, 0, 1)).toBe(false); expect(stepAhead(at({ "0,10,-1": 2 }), me, 0, 0, 1)).toBe(false);
  });
});

describe("aim help", () => {
  const spot = { yaw: 0.05, pitch: 0, size: 0.1, halfYaw: 0.1, halfPitch: 0.1, far: 2, foe: true };
  it("slows down on a body, never pushes past it, and does nothing by itself", () => {
    expect(helpAim(0, 0, 0, 0, spot)).toEqual([0, 0]);
    expect(Math.abs(helpAim(-0.02, 0, 0.05, 0, spot)[0])).toBeLessThan(0.02);
    expect(helpAim(-0.02, 0, 0.8, 0, spot)).toEqual([-0.02, 0]);
    const leave = Math.abs(helpAim(0.02, 0, 0.05, 0, { ...spot, yaw: 0.06 })[0]); expect(leave).toBeGreaterThan(0.014);
  });
  it("lands a near miss on a foe in reach, and only that", () => {
    const off = landStrike(0, 0, { ...spot, yaw: 0.17 })!; expect(off[0]).toBeGreaterThan(0.1); expect(Math.abs(0.17 - off[0])).toBeLessThan(0.1);
    expect(landStrike(0, 0, { ...spot, yaw: 0.3 })).toBeNull(); expect(landStrike(0, 0, { ...spot, far: 5 })).toBeNull(); expect(landStrike(0, 0, { ...spot, foe: false })).toBeNull();
    expect(landStrike(0.05, 0, spot)).toEqual([0, 0]);
  });
  it.each(["zombie", "skeleton"] as const)("lands a small lateral miss on a narrow %s", kind => {
    const { half, height } = CREATURES[kind];
    const target = { x: 0, y: 0, z: -2, tall: height, wide: half * 2, foe: true };
    const eye = { x: 0, y: 1.62, z: 0 }, yaw = 13 * Math.PI / 180;
    const spot = pickAim(eye, yaw, 0, [target], 4);
    expect(Math.tan(yaw) * 2).toBeGreaterThan(half);
    for (const tolerance of [.1, .2]) {
      const [dx, dy] = landStrike(yaw, 0, spot, tolerance)!;
      expect(Math.abs(Math.tan(yaw + dx)) * 2).toBeLessThan(half);
      const y = eye.y + Math.tan(dy) * 2 / Math.cos(yaw + dx);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(height);
    }
  });
  it("picks the body nearest to the aim", () => {
    const eye = { x: 0, y: 1.58, z: 0 }, b = (x: number, z: number) => ({ x, y: 0, z, wide: 0.7, tall: 0.5, foe: true });
    expect(pickAim(eye, 0, -0.3, [b(-1, -3), b(0, -3)], 7)!.yaw).toBeCloseTo(0, 5); expect(pickAim(eye, 0, 0, [b(0, 3)], 7)).toBeNull(); expect(pickAim(eye, 0, -0.1, [b(0, -20)], 7)).toBeNull();
  });
  let drag = [0, 0];
  /** A thumb with a slow eye and a rough hand, against the real creatures. Returns what it struck. */
  function duel(kind: CreatureKind, help: boolean, seed: number): number {
    let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const w = new FakeWorld(seed), sim = newSim(w), p = phone(); sim.dayTick = Math.round(DAY_TICKS * 0.7); p.hub.feel.aimHelp = help;
    // Wisps live underground. An open, roofless plane lets the ranged
    // enemy kite a sword forever. Chase it to a real, solid chamber wall.
    if (kind === "emberwisp") for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) {
      w.put(x, G + 3, z, "stone");
      if (Math.abs(x) === 5 || Math.abs(z) === 5) for (let y = G; y < G + 3; y++) w.put(x, y, z, "stone");
    }
    sim.player.slots[0] = { item: "iron_sword", count: 1 }; let struck = 0, seen = { yaw: 0, pitch: 0, far: 9 }; const past: (typeof seen)[] = [];
    for (let i = 0; i < 60 * 20; i++) {
      if (!sim.creatures.some((c) => c.kind === kind)) sim.addCreature(kind, sim.player.x + 1.5 * rnd(), G, sim.player.z - 3.5);
      const c = sim.creatures.filter((x) => x.kind === kind).sort((a, b) => Math.hypot(a.x - sim.player.x, a.z - sim.player.z) - Math.hypot(b.x - sim.player.x, b.z - sim.player.z))[0], dx = c.x - sim.player.x, dz = c.z - sim.player.z, far = Math.hypot(dx, dz);
      past.push({ yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(c.y + 0.25 - sim.player.y - 1.58, far), far }); seen = past[Math.max(0, past.length - 9)];
      const beat = i % 22;
      if (beat === 0) { const wrap = Math.atan2(Math.sin(seen.yaw - p.hub.yaw), Math.cos(seen.yaw - p.hub.yaw)), ex = -wrap / 0.0062 * (1 + rnd() * 0.25) + rnd() * 9, ey = -(seen.pitch - p.hub.pitch) / 0.005 * (1 + rnd() * 0.25) + rnd() * 9, want = Math.hypot(ex, ey) || 1; let len = 0; while (len < 300 && len * thumbGain(len / 0.133) < want) len += 2; const k = (len + 11) / want; drag = [ex * k, ey * k]; p.finger("pointerdown", 2, 280, 460); }
      if (beat >= 1 && beat <= 8) p.finger("pointermove", 2, 280 + (drag[0] * beat) / 8, 460 + (drag[1] * beat) / 8);
      if (beat === 9) p.finger("pointerup", 2, 280 + drag[0], 460 + drag[1]);
      if (beat === 13 && seen.far < 2.15) p.finger("pointerdown", 3, 285, 470);
      if (beat === 16) p.finger("pointerup", 3, 290, 474);
      // Close to the sword's working distance. A fleeing wisp flies at
      // walking speed, so chase it by pushing the stick past the sprint ring.
      if (i % 30 === 0) p.finger(seen.far > 1.25 ? "pointerdown" : "pointerup", 1, 80, 600);
      if (i % 30 === 1) p.finger("pointermove", 1, 80, kind === "emberwisp" ? 496 : 545);
      p.pass();
      sim.step(p.hub.sample(sim.tick + 1)); sim.player.health = sim.player.food = 20;
      for (const e of sim.drain()) if (e.type === "hit" && e.target > 0 && e.amount > 0) struck++;
      p.hub.guide(surroundings(sim.player, sim.view(1), w));
      // Mirror the HUD's actual foe ray rather than giving every species a 0.45 m body.
      p.hub.tapAction = sim.meleeAim?.hostile ? "dig" : "place";
    }
    return struck;
  }
  it("gives a rough thumb clearly more strikes on small foes", () => {
    for (const [kind, least] of [["spider", 1.15], ["emberwisp", 1.25], ["hushling", 1], ["zombie", 1], ["skeleton", 1]] as const) {
      let on = 0, off = 0; for (let seed = 1; seed < 9; seed++) { on += duel(kind, true, seed * 7 + 1); off += duel(kind, false, seed * 7 + 1); }
      expect(on, `${kind}: ${on} strikes with help, ${off} without`).toBeGreaterThan(off * least);
    }
  }, 300_000);
});

describe("a controller in the hands", () => {
  it("starts gently, stops at once, and turns faster when the stick rests on its rim", () => {
    const t = new StickTurn(); const first = t.update(1, 0, 1 / 60)[0]; expect(first).toBeLessThan(0.5);
    let full = 0; for (let i = 0; i < 10; i++) full = t.update(1, 0, 1 / 60)[0]; expect(full).toBeGreaterThan(0.9); expect(full).toBeLessThan(1.1);
    for (let i = 0; i < 60; i++) full = t.update(1, 0, 1 / 60)[0]; expect(full).toBeGreaterThan(1.6);
    expect(t.update(0, 0, 1 / 60)).toEqual([0, 0]); expect(t.update(0.6, 0.05, 1 / 60)[1]).toBe(0);
  });
  it("gives four buttons a second job when held", () => {
    for (const [button, short, long] of [[2, "book", "eat"], [3, "pack", "offhand"], [8, "map", "help"], [11, "camera", "rest"]] as const) {
      const p = phone(), did = () => p.events.flatMap((e) => (e.type === "action" ? [e.action] : []));
      p.setPad([0, 0, 0, 0], button); for (let i = 0; i < 6; i++) p.pass(); expect(did()).toEqual([]); p.setPad([0, 0, 0, 0]); p.pass(); expect(did()).toEqual([short]);
      p.setPad([0, 0, 0, 0], button); for (let i = 0; i < 60; i++) p.pass(); p.setPad([0, 0, 0, 0]); p.pass(); expect(did()).toEqual([short, long]);
    }
  });
  it("walks along the bar while a bumper is held", () => { const p = phone(); p.setPad([0, 0, 0, 0], 5); for (let i = 0; i < 50; i++) p.pass(); expect(p.hub.slot).toBeGreaterThan(3); expect(p.hub.slot).toBeLessThan(6); });
  it("names a held button", () => { const p = phone(); p.setPad([0, 0, 0, 0], 0); p.pass(); expect(p.hub.prompt("eat")).toBe("Hold X"); expect(p.hub.prompt("pack")).toBe("Y"); expect(p.hub.prompt("book")).toBe("X"); expect(p.hub.prompt("drop")).toBe("D-pad ↓"); });
});

describe("the bar under a thumb", () => {
  const boxes = Array.from({ length: 9 }, (_, i) => ({ left: (i % 5) * 49, right: (i % 5) * 49 + 46, top: i < 5 ? 0 : 62, bottom: i < 5 ? 49 : 111 }));
  it("finds the slot under it, the nearest one beside it, and does not flicker on a seam", () => {
    expect(slotUnder(boxes, 20, 20)).toBe(0); expect(slotUnder(boxes, 160, 90)).toBe(8); expect(slotUnder(boxes, 60, -30)).toBe(1); expect(slotUnder(boxes, 47.8, 20)).toBe(1);
    expect(slotUnder(boxes, 48, 20, 0)).toBe(0); expect(slotUnder(boxes, 51, 20, 0)).toBe(0); expect(slotUnder(boxes, 60, 20, 0)).toBe(1);
  });
});

describe("haptics", () => {
  const kit = () => { let now = 0; const felt: unknown[] = [], h = new Haptics({ vibrate: (p) => { felt.push(p); return true; } }, () => now); h.device = "touch"; return { h, felt, wait: (ms: number) => { now += ms; } }; };
  it("shakes the phone, not the mouse, and only when wanted", () => {
    const { h, felt, wait } = kit(); h.play("hold"); wait(500); h.device = "keyboard"; h.play("hold"); h.device = "touch"; h.on = false; h.play("hold"); expect(felt).toEqual([14]);
  });
  it("never hums: ticks in a row are thinned out, being hurt always comes through", () => {
    const { h, felt, wait } = kit(); for (let i = 0; i < 20; i++) { h.play("tick"); wait(5); } expect(felt.length).toBeLessThan(5); h.play("break"); h.play("hurt"); expect(felt.at(-1)).toEqual([34, 40, 46]);
  });
  it("gives each great moment a pulse of its own, and none of them is lost behind a tick", () => {
    const { h, felt, wait } = kit(), all: unknown[] = [];
    for (const m of ["wake", "lost", "land", "spark"] as const) { h.play("tick"); wait(1); const before = felt.length; h.play(m); expect(felt.length, m).toBe(before + 1); all.push(JSON.stringify(felt.at(-1))); wait(2000); }
    expect(new Set(all).size).toBe(4);
    const did: number[] = []; h.device = "pad"; h.rumble(() => ({ playEffect: async (_kind, o) => { did.push(o.duration); } })); for (const m of ["wake", "lost", "land", "spark"] as const) { h.play(m); wait(2000); } expect(new Set(did).size).toBe(4);
  });
  it("is still with less motion and with the switch off, for the great moments too", () => {
    const { h, felt } = kit(); h.still = true; h.play("wake"); h.still = false; h.on = false; h.play("wake"); expect(felt).toEqual([]); h.on = true; h.play("wake"); expect(felt).toHaveLength(1);
  });
  it("asks nothing of a browser that nobody has touched yet", () => {
    const felt: unknown[] = [], nav = { vibrate: (p: number | number[]) => { felt.push(p); return true; }, userActivation: { hasBeenActive: false } }, h = new Haptics(nav, () => 0); h.device = "touch";
    h.play("wake"); expect(felt).toEqual([]); nav.userActivation.hasBeenActive = true; h.play("wake"); expect(felt).toHaveLength(1);
  });
  it("prefers the host's motor and gives a controller its own", () => {
    const { h, felt, wait } = kit(), did: string[] = []; h.use({ supported: true, selection: () => did.push("selection"), impact: (s) => did.push(`impact ${s}`), notification: (s) => did.push(s) });
    h.play("tick"); wait(200); h.play("break"); expect(did).toEqual(["selection", "impact medium"]); expect(felt).toEqual([]);
    wait(200); h.device = "pad"; h.rumble(() => ({ playEffect: async (kind) => { did.push(kind); } })); h.play("break"); expect(did.at(-1)).toBe("dual-rumble");
  });
});

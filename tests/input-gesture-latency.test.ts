/** A touch up arrives after a long task. Both events have a precise event time. */
import { expect, it } from "vitest";
import { InputHub } from "../src/input";

for (const [duration, lag] of [[80, 0], [80, 300], [500, 0], [500, 300]])
  it("handles a " + duration + " ms gesture delivered " + lag + " ms late", () => {
    let now = 1000;
    const doc = Object.assign(new EventTarget(), {
      pointerLockElement: null,
      hidden: false,
      exitPointerLock() {},
    });
    const win = Object.assign(new EventTarget(), {
      document: doc,
      setTimeout,
      clearTimeout,
    }) as unknown as Window;
    const node = () =>
      Object.assign(new EventTarget(), {
        style: { setProperty() {} },
        classList: { toggle() {}, add() {}, remove() {} },
        ownerDocument: doc,
        setPointerCapture() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844 }),
      }) as unknown as HTMLElement;
    const hub = new InputHub({ surface: node(), win, pads: () => null, now: () => now }),
      area = node();
    hub.attachTouch({ area, stick: node(), knob: node(), ring: node(), buttons: [] });
    hub.setMode("play");
    function finger(type: string, stamp: number) {
      const e = Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1,
        clientX: 280,
        clientY: 330,
        pointerType: "touch",
      });
      Object.defineProperty(e, "timeStamp", { value: stamp });
      area.dispatchEvent(e);
    }
    finger("pointerdown", 1000);
    now = 1000 + duration + lag;
    finger("pointerup", 1000 + duration);
    const { secondary, primary } = hub.sample(0);
    hub.destroy();
    expect({ secondary, primary }).toEqual({ secondary: duration === 80, primary: false });
  });

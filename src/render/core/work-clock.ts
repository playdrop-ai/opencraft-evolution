/** How long a picture really takes, graphics card included. The gaps between pictures cannot tell: the screen rounds them up. */
import type * as THREE from "three/webgpu";

/** Milliseconds after which an answer is no longer waited for. A lost device never gives one. */
const FORGET = 2000;

/** Times one picture in ten, because asking costs a little itself. */
export class WorkClock {
  private asked = -Infinity; private frames = 0;
  /** `finished` resolves when everything handed to the graphics card so far is done. */
  constructor(private readonly finished: () => Promise<unknown>, private readonly report: (ms: number) => void) {}
  /** Call right after a picture was handed over, with the time it was begun. */
  drawn(begun: number): void {
    if (++this.frames % 10 || performance.now() - this.asked < FORGET) return;
    const asked = (this.asked = performance.now());
    this.finished().then(() => {
      if (this.asked !== asked) return;
      this.asked = -Infinity; this.report(performance.now() - begun);
    }, () => undefined);
  }
}

/** Resolves when the graphics card has done all it was given. WebGL has no message for that, so there a fence is looked at. */
export function workDone(renderer: THREE.WebGPURenderer): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { device, gl } = renderer.backend as any as { device?: any; gl?: WebGL2RenderingContext };
  if (device) return device.queue.onSubmittedWorkDone();
  const sync = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  // A lost context hands out no fence. Whoever waits has to hear that, or a warm-up would wait for ever.
  if (!gl || !sync) return Promise.reject(new Error("The graphics context is gone"));
  gl.flush();
  return new Promise((done, lost) => {
    const look = (): void => {
      if (gl.isContextLost()) lost(new Error("The graphics context is gone"));
      else if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) { gl.deleteSync(sync); done(null); }
      else setTimeout(look, 2);
    };
    setTimeout(look, 2);
  });
}

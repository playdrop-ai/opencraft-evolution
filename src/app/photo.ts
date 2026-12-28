/** Grab only the just-presented game canvas. Names, join codes, chat,
 * touch controls and other DOM overlays never enter a picture. */
import type { StyleId } from "../contract";

interface Exposure {
  look: StyleId;
  frames: number;
  timeout?: ReturnType<typeof setTimeout>;
  finish: (image: ImageBitmap | null) => void;
}

export class CameraRoll {
  private exposure: Exposure | null = null;

  take(look: StyleId, signal: AbortSignal): Promise<ImageBitmap | null> {
    this.exposure?.finish(null);
    if (signal.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      const cancel = () => shot.finish(null);
      const shot: Exposure = { look, frames: 0, finish: (image) => {
        if (this.exposure !== shot) { image?.close(); return; }
        this.exposure = null;
        clearTimeout(shot.timeout);
        signal.removeEventListener("abort", cancel);
        resolve(image);
      } };
      this.exposure = shot;
      signal.addEventListener("abort", cancel, { once: true });
    });
  }

  /** Called immediately after the display pass, before the browser clears it.
   * Let the transition finish and settle anti-aliasing for a few frames. */
  expose(canvas: HTMLCanvasElement, active: StyleId | null, moving: boolean): void {
    const shot = this.exposure;
    if (!shot || shot.frames < 0) return;
    if (active !== shot.look || moving) { shot.frames = 0; return; }
    if (++shot.frames < 5) return;
    shot.frames = -1;
    try {
      const { width, height } = canvas;
      if (!width || !height) return shot.finish(null);
      const scale = Math.min(1, 1600 / Math.max(width, height));
      const copy = document.createElement("canvas");
      copy.width = Math.max(1, Math.round(width * scale)); copy.height = Math.max(1, Math.round(height * scale));
      const brush = copy.getContext("2d", { alpha: false });
      if (!brush) return shot.finish(null);
      brush.imageSmoothingEnabled = scale < 1;
      brush.drawImage(canvas, 0, 0, copy.width, copy.height);
      // No deadline on a download, a hidden tab or a system overlay.
      // Once the pixels are local, protect against a stalled bitmap copy.
      shot.timeout = setTimeout(() => shot.finish(null), 15000);
      void createImageBitmap(copy).then(shot.finish, () => shot.finish(null));
    } catch { shot.finish(null); }
  }
}

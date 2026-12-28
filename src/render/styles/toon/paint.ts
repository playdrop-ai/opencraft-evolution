/** The shader compiler needs texture formats up front. Only the first draw
 * needs actual pixels, so paint the marks and illustrations during compilation. */
import * as THREE from "three/webgpu";
import { MARK_LAYERS } from "./marks";
import { PICTURES } from "./palette";
import { paintLayer, type PaintLayer } from "./paint-layer";

function sheet(size: number, layers: number, marks: boolean): THREE.DataArrayTexture {
  const data = new Uint8Array(size * size * 4 * layers);
  const tex = new THREE.DataArrayTexture(data, size, size, layers);
  tex.name = marks ? "toon-marks" : "toon-pictures";
  tex.colorSpace = marks ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (marks) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  return tex;
}

type Take = (job: PaintLayer, data: Uint8Array) => void;

/** A failed, blocked or stalled lane returns its unfinished layer to the
 * common queue. Completed layers remain valid, even if every worker fails. */
function lane(queue: PaintLayer[], take: Take): Promise<void> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./paint-worker.ts", import.meta.url), { type: "module", name: "toon-paint" });
    let current: PaintLayer | undefined, timer: ReturnType<typeof setTimeout>;
    const stop = () => {
      clearTimeout(timer);
      if (current) queue.push(current);
      current = undefined;
      worker.terminate(); resolve();
    };
    const next = () => {
      current = queue.shift();
      if (!current) return stop();
      timer = setTimeout(stop, 5000);
      try { worker.postMessage(current); } catch { stop(); }
    };
    worker.onerror = (e) => { e.preventDefault(); stop(); };
    worker.onmessageerror = stop;
    worker.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
      if (!current) return;
      if (!(data instanceof Uint8Array) || data.length !== current.size ** 2 * 4) return stop();
      clearTimeout(timer);
      take(current, data);
      next();
    };
    next();
  });
}

export function paintSheets(lean: boolean) {
  const markSize = lean ? 128 : 256, pictureSize = lean ? 64 : 128;
  const marks = sheet(markSize, MARK_LAYERS, true), pictures = sheet(pictureSize, PICTURES.length, false);
  const take: Take = (job, data) => {
    const tex = job.picture === undefined ? marks : pictures;
    (tex.image.data as Uint8Array).set(data, job.layer * data.length);
  };

  async function load(breathe: () => Promise<void>): Promise<void> {
    const jobs: PaintLayer[] = [];
    for (let layer = 0; layer < MARK_LAYERS; layer++) jobs.push({ size: markSize, layer });
    PICTURES.forEach((picture, layer) => jobs.push({ size: pictureSize, layer, picture }));
    if (typeof Worker !== "undefined") {
      const cores = typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency || 2;
      const lanes = Math.min(4, Math.max(1, cores - 2));
      await Promise.allSettled(Array.from({ length: lanes }, () => lane(jobs, take)));
    }
    // Local fallback for a page without workers. Leave time to play between layers.
    let start = performance.now();
    for (const job of jobs) {
      take(job, paintLayer(job));
      if (performance.now() - start > 6) { await breathe(); start = performance.now(); }
    }
    marks.needsUpdate = pictures.needsUpdate = true;
  }
  return { marks, pictures, load };
}

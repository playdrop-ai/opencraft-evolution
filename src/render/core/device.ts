/**
 * Opens the graphics device: WebGPU first, WebGL 2 when that is missing, refused or too slow to answer. The host
 * page gives a game 15 seconds to start, so a hung request must fall back long before that.
 */
import * as THREE from "three/webgpu";
import type { RenderCaps } from "../types";
import { Ledger } from "./ledger";
import { isMobile } from "./quality";
import { careForWebGL, type GLBackend } from "./webgl-care";
import { fitWebKitShaders } from "./wgsl-locals";

export interface DeviceOptions {
  canvas: HTMLCanvasElement;
  forceWebGL?: boolean;
  /** Ask for extended-range output when the display has it. */
  hdr?: boolean;
  timeoutMs?: number;
  /** WebGPU or an error. A canvas that has shown WebGPU can never show WebGL, so a lost device only comes back as itself. */
  webgpuOnly?: boolean;
  onLost?: (message: string) => void;
}
export interface Device {
  renderer: THREE.WebGPURenderer; caps: RenderCaps;
  /** Pipelines built so far. Must stand still during play. */
  pipelines(): number;
  /** Textures and buffers alive on the graphics card. */
  memory: Ledger;
  /** `again`: a new device follows on the same canvas. WebGL then keeps its context, which every device there shares. */
  dispose(again?: boolean): void;
}

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([work, new Promise<null>((done) => setTimeout(done, ms, null))]);

async function requestWebGPU(ms: number): Promise<GPUDevice | null> {
  const gpu = (navigator as Navigator & { gpu?: GPU }).gpu;
  if (!gpu) return null;
  try {
    const adapter = await within(gpu.requestAdapter({ powerPreference: "high-performance" }), ms);
    if (!adapter) return null;
    // Take what the adapter offers for textures and buffers; the 3D light volumes of the Real style need headroom.
    const requiredLimits: Record<string, number> = {};
    for (const k of ["maxBufferSize", "maxStorageBufferBindingSize", "maxTextureDimension3D"] as const) requiredLimits[k] = adapter.limits[k];
    return await within(adapter.requestDevice({ requiredFeatures: [...adapter.features] as GPUFeatureName[], requiredLimits }), ms);
  } catch {
    return null;
  }
}

/** macOS Safari reports extended range and still shows SDR, so it stays on the standard path. */
function displayRange(): MediaQueryList | undefined {
  const macSafari = /Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent) && !/Chrome|Chromium/.test(navigator.userAgent);
  return macSafari ? undefined : window.matchMedia?.("(dynamic-range: high)");
}

/** A display can have headroom while the browser silently ignores extended
 * tone mapping. Check the actual canvas before selecting a swap format. The
 * first real configure follows during renderer init, also after recovery. */
export async function acceptsHDR(canvas: HTMLCanvasElement, device: GPUDevice): Promise<boolean> {
  try {
    const context = canvas.getContext("webgpu");
    if (!context?.getConfiguration) return false;
    device.pushErrorScope("validation");
    let extended = false;
    try {
      context.configure({ device, format: "rgba16float", alphaMode: "opaque", toneMapping: { mode: "extended" },
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
      const actual = context.getConfiguration();
      extended = actual?.format === "rgba16float" && actual.toneMapping?.mode === "extended";
    } finally {
      const accepted = device.popErrorScope().then((error) => !error, () => false);
      context.unconfigure();
      extended = extended && await within(accepted, 250) === true;
    }
    return extended;
  } catch { return false; }
}

/**
 * three forgets a pipeline and its shader when the last mesh that used it goes. A model that takes the place of its
 * stand-in, or a creature that leaves, would then cost a long frame when its kind is next drawn, most of all right after
 * a style switch. The number of looks is fixed, so everything built once stays until the renderer closes.
 */
function keepPipelines(renderer: THREE.WebGPURenderer): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { _pipelines: pipelines, _nodes: nodes } = renderer as any, keep = () => undefined;
  if (typeof pipelines?._releasePipeline === "function") pipelines._releasePipeline = keep;
  if (typeof pipelines?._releaseProgram === "function") pipelines._releaseProgram = keep;
  if (nodes?.nodeBuilderCache instanceof Map) nodes.nodeBuilderCache.delete = () => false;
}

/**
 * three gives every shadow map a colour picture beside its depth, for light that falls through tinted things. Nothing
 * here asks for that, so one byte a texel is enough and not four: 12.6 MB less for a map of 2048 by 2048.
 */
interface ShadowTargets { setupRenderTarget(shadow: THREE.LightShadow, builder: { renderer: THREE.WebGPURenderer }): { shadowMap: THREE.RenderTarget; depthTexture: THREE.DepthTexture } }
const shadows = THREE.ShadowNode.prototype as unknown as ShadowTargets, fullTarget = shadows.setupRenderTarget;
shadows.setupRenderTarget = function (this: ShadowTargets, shadow, builder) {
  const made = fullTarget.call(this, shadow, builder);
  if (!(builder.renderer.shadowMap as { transmitted?: boolean }).transmitted) made.shadowMap.texture.format = THREE.RedFormat;
  return made;
};

/**
 * A browser gives a lost WebGL context back only if somebody asked for that while it was going. three asks, but only as
 * long as its renderer stands: a second loss between two devices would take the context away for good.
 */
const askBack = (event: Event): void => event.preventDefault();

/** Match Three's framebuffer settings. A refused context is null, which Three would pass to its extension checks. */
function webGLContext(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false });
  if (!gl || gl.isContextLost()) throw new DOMException("WebGL 2 is unavailable", "NotSupportedError");
  return gl;
}

export async function openDevice(options: DeviceOptions): Promise<Device> {
  const mobile = isMobile();
  const device = options.forceWebGL ? null : await requestWebGPU(options.timeoutMs ?? 4000);
  if (!device && options.webgpuOnly) throw new Error("The graphics device does not answer");
  const display = device && options.hdr ? displayRange() : undefined;
  const hdr = Boolean(device && display?.matches && await acceptsHDR(options.canvas, device));
  let memory = device && Ledger.ofWebGPU(device);
  const renderer = new THREE.WebGPURenderer({
    canvas: options.canvas, antialias: false, alpha: false, depth: false, powerPreference: "high-performance",
    ...(device ? { device } : { forceWebGL: true, context: webGLContext(options.canvas) }),
    ...(hdr ? { outputType: THREE.HalfFloatType } : {}),
  } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);

  // Core encodes to sRGB itself in the last pass. Anything else here makes three add a hidden full-size target.
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.setPixelRatio(1);

  let closed = false;
  // three marks the renderer dead when this fires; keep that behaviour and tell core.
  const markDead = renderer.onDeviceLost.bind(renderer);
  renderer.onDeviceLost = (info) => { markDead(info); if (!closed) options.onLost?.(`${info.api}: ${info.message}`); };

  // The WebGPU backend acquires the canvas lazily. Do that inside the startup error boundary,
  // before a world or input is committed to this renderer, rather than on its first visible frame.
  let initialized = false;
  try {
    await renderer.init();
    initialized = true;
    if (!renderer.getContext()) throw new DOMException("Missing graphics context", "NotSupportedError");
  } catch (error) {
    closed = true;
    try { if (initialized) renderer.dispose(); } finally { device?.destroy(); }
    throw error;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const backend = renderer.backend as any;
  const webgpu = backend.isWebGPUBackend === true;
  keepPipelines(renderer);
  if (webgpu && navigator.vendor === "Apple Computer, Inc.") fitWebKitShaders(backend);
  if (!webgpu) { options.canvas.addEventListener("webglcontextlost", askBack); memory = Ledger.ofWebGL(backend.gl); memory.vertexArrays = careForWebGL(backend as GLBackend); }
  let pipelines = 0;
  const count = (owner: Record<string, (...a: unknown[]) => unknown>, name: string) => {
    const make = owner[name].bind(owner);
    owner[name] = (...a) => { pipelines++; return make(...a); };
  };
  if (webgpu) for (const n of ["createRenderPipeline", "createRenderPipelineAsync"]) count(backend.device, n);
  else count(backend.gl, "linkProgram");
  return {
    renderer,
    pipelines: () => pipelines, memory: memory ?? new Ledger(),
    caps: {
      backend: webgpu ? "webgpu" : "webgl2", compute: webgpu, hdr, hdrDisplay: hdr ? display : undefined, mobile,
      actorPacking: !webgpu || mobile ? undefined : backend.device.features.has("texture-compression-bc") ? "bc7" : backend.device.features.has("texture-compression-astc") ? "astc" : undefined,
      maxTextureSize: webgpu ? backend.device.limits.maxTextureDimension2D : backend.gl.getParameter(backend.gl.MAX_TEXTURE_SIZE),
    },
    dispose(again = false) {
      closed = true;
      // three throws the context away for good when it closes. It looks the extension up here first.
      if (!webgpu && again) backend.extensions.extensions.WEBGL_lose_context = null;
      if (!again) options.canvas.removeEventListener("webglcontextlost", askBack);
      renderer.dispose();
      // A look that was being built still wants to put its pictures in place. On WebGL the next device has the same context,
      // and textures bound there behind its back would be mistaken for its own.
      renderer.initTexture = renderer.copyTextureToTexture = () => undefined;
      device?.destroy();
    },
  };
}

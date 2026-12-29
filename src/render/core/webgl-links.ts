/** The two parts of starting a program in the WebGL fallback in three r183. */
interface Linker {
  parallel?: unknown;
  createRenderPipeline(object: unknown, promises: Promise<void>[] | null): void;
  _completeCompile(object: unknown, pipeline: unknown): void;
}

/**
 * Without KHR_parallel_shader_compile, three immediately reads LINK_STATUS
 * after every linkProgram, stopping the main thread until the GPU process is
 * through. Give the driver other programs to work on before asking, and only
 * finish one at a time, between frames. Use the same promises that compileAsync
 * waits for with KHR. A real draw must always be ready synchronously.
 */
export function paceLinks(backend: unknown, breathe: () => Promise<void>, stale: () => boolean): void {
  const target = backend as Linker;
  if (target?.parallel || typeof target?.createRenderPipeline !== "function" || typeof target._completeCompile !== "function") return;
  const create = target.createRenderPipeline.bind(target), finish = target._completeCompile.bind(target);
  let waiting: Promise<void>[] | null = null, last = Promise.resolve();
  target.createRenderPipeline = (object, promises) => {
    const before = waiting;
    waiting = promises;
    try { create(object, promises); } finally { waiting = before; }
  };
  target._completeCompile = (object, pipeline) => {
    if (!waiting) return finish(object, pipeline);
    const link = last.then(breathe).then(() => {
      if (stale()) throw new Error("The graphics device changed during shader compilation");
      finish(object, pipeline);
    });
    waiting.push(link);
    last = link.catch(() => undefined);
  };
}

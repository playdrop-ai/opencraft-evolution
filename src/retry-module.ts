import type { StyleId } from "./contract";

/** WebKit remembers failed module requests for the lifetime of a document. Warm
 * the hashed files in its HTTP cache before the first import, where a failed
 * response can still be retried. All consumers must use the same module URL,
 * including optional styles and the avatar kit which also import the renderer. */
const failed = new Set<string>();
const downloads = new Map<string, Promise<void>>();

function warm(file: string): Promise<void> {
  const existing = downloads.get(file);
  if (existing) return existing;
  const done = fetch(file, { cache: failed.has(file) ? "reload" : "default" }).then(async (response) => {
    if (!response.ok) throw new TypeError("Module download failed");
    await response.arrayBuffer();
    failed.delete(file);
  }).catch((error) => {
    // A proxy may have cached the failure itself during deployment.
    failed.add(file);
    downloads.delete(file);
    throw error;
  });
  downloads.set(file, done);
  return done;
}

export async function importModule<T>(id: "graphics" | "icons-paint" | "avatar-kit" | "fit" | StyleId, load: () => Promise<T>): Promise<T> {
  if (typeof document !== "undefined" && typeof navigator !== "undefined" && navigator.vendor === "Apple Computer, Inc."
      && /^https?:$/.test(location.protocol)) {
    const files = document.querySelector<HTMLMetaElement>(`meta[name="oc-${id}"]`)?.content;
    if (files) await Promise.all(files.split(" ").map(warm));
  }
  return load();
}

/** The body and motions download alongside these modules. A dropped script
 * should get one more chance before the wardrobe discards those files. */
export async function importAvatar<T>(id: "avatar-kit" | "fit", load: () => Promise<T>): Promise<T> {
  try { return await importModule(id, load); }
  catch (error) { if (!(error instanceof TypeError)) throw error; }
  await new Promise((done) => setTimeout(done, 500));
  return importModule(id, load);
}

/** Pixel is also the fallback. Ship it with the renderer to avoid another network round trip on first play. */
import { STYLES, type StyleId } from "../../contract";
import { importModule } from "../../retry-module";
import type { StyleFactory, StyleLoader } from "../types";
import { createPixelStyle } from "../styles/pixel";

const modules = import.meta.glob<Record<string, unknown>>(["../styles/*/index.ts", "!../styles/pixel/index.ts"]);

/** A style folder exports `create<Name>Style`, for example `createPixelStyle`. */
export function styleLoaders(): Partial<Record<StyleId, StyleLoader>> {
  const out: Partial<Record<StyleId, StyleLoader>> = { pixel: async () => createPixelStyle };
  for (const id of STYLES) {
    const load = modules[`../styles/${id}/index.ts`];
    if (!load) continue;
    const name = `create${id[0].toUpperCase()}${id.slice(1)}Style`;
    out[id] = async () => {
      const make = (await importModule(id, load))[name];
      if (typeof make !== "function") throw new Error(`styles/${id}/index.ts must export ${name}`);
      return make as StyleFactory;
    };
  }
  return out;
}

/** Finds the style folders that exist and loads each one on demand, so the first style does not pay for the rest. */
import { STYLES, type StyleId } from "../../contract";
import type { StyleFactory, StyleLoader } from "../types";

const modules = import.meta.glob<Record<string, unknown>>("../styles/*/index.ts");

/** A style folder exports `create<Name>Style`, for example `createPixelStyle`. */
export function styleLoaders(): Partial<Record<StyleId, StyleLoader>> {
  const out: Partial<Record<StyleId, StyleLoader>> = {};
  for (const id of STYLES) {
    const load = modules[`../styles/${id}/index.ts`];
    if (!load) continue;
    const name = `create${id[0].toUpperCase()}${id.slice(1)}Style`;
    out[id] = async () => {
      const make = (await load())[name];
      if (typeof make !== "function") throw new Error(`styles/${id}/index.ts must export ${name}`);
      return make as StyleFactory;
    };
  }
  return out;
}

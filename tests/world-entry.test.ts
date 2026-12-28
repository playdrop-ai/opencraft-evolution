/** The parts of the land import each other in a ring. Whichever a page loads first, all of them have to be there. */
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";
import { describe, expect, it } from "vitest";

const gen = fileURLToPath(new URL("../src/world/gen/", import.meta.url));

describe("loading the land", () => {
  // Vitest hands out nothing for a number that is not there yet, where a browser stops. So the real thing is loaded.
  it.each(readdirSync(gen).filter((f) => f.endsWith(".ts")))("starts from %s as in a browser", async (file) => {
    const made = await build({ configFile: false, logLevel: "error", build: { write: false, minify: false, target: "esnext", rollupOptions: { treeshake: false }, lib: { entry: gen + file, formats: ["es"], fileName: "land" } } });
    const { output } = (Array.isArray(made) ? made[0] : made) as Rollup.RollupOutput;
    expect(output).toHaveLength(1);
    await expect(import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(output[0].code).toString("base64")}`)).resolves.toBeDefined();
  });
});

/** Capture the README comparison from the same actions and cameras as the PlayDrop listing.
 *  node tools/listing/gallery.mjs [--out <folder>]
 */
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FrameWriter } from "../film/lib/ff.mjs";
import { printOf, REPO } from "../film/lib/print.mjs";
import { patient, still } from "./lib.mjs";
import { SCREENS } from "./screens.mjs";

const { values: { out } } = parseArgs({ options: { out: { type: "string" } } });
const folder = resolve(process.env.OC_FILM_DIR ?? join(tmpdir(), "opencraft-film"), "gallery");
const destination = resolve(out ?? join(REPO, "docs/looks"));
await mkdir(folder, { recursive: true });
await mkdir(destination, { recursive: true });
const print = await printOf(folder, { renew: true, source: REPO });
try {
  const size = [960, 540];
  for (const scene of ["farm", "mine"]) {
    const { shot, frame } = SCREENS[scene + "-landscape"];
    for (const look of ["pixel", "voxel", "toon", "real"]) {
      const name = scene + "-" + look;
      const pixels = await patient(() => still(print, name, shot, { frame, look, size, folder, fine: look === "pixel" ? 1 : 2 }), name, console.log);
      const file = join(destination, name + ".jpg");
      const writer = new FrameWriter({ size, fps: 1, outputs: ["-frames:v", "1", "-pix_fmt", "yuvj444p", "-q:v", "3", "-update", "1", file] });
      await writer.write(pixels);
      await writer.end();
      console.log(file);
    }
  }
} finally { await print.close(); }

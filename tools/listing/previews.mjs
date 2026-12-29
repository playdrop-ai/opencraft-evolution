/** Render the four graphics choices once at full size and encode the two
 * menu sizes. Run from the repo with cwebp installed, using a local Chrome.
 * node tools/listing/previews.mjs [--out <folder>]
 */
import { execFileSync } from "node:child_process";
import { mkdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { greeting } from "../film/films/closeups.mjs";
import { printOf, REPO } from "../film/lib/print.mjs";
import { patient, still } from "./lib.mjs";

const { values: { out } } = parseArgs({ options: { out: { type: "string" } } });
const folder = resolve(process.env.OC_FILM_DIR ?? join(tmpdir(), "opencraft-film"), "previews");
const destination = resolve(out ?? join(REPO, "src/ui/previews"));
const size = [672, 378];
const header = Buffer.from(`P7\nWIDTH ${size[0]}\nHEIGHT ${size[1]}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`);

execFileSync("cwebp", ["-version"]);
await mkdir(folder, { recursive: true });
await mkdir(join(destination, "title"), { recursive: true });
const print = await printOf(folder, { renew: true, source: REPO });
try {
  const shot = greeting();
  let titleBytes = 0;
  for (const look of ["pixel", "voxel", "toon", "real"]) {
    const name = "greeting-" + look;
    const raw = await patient(() => still(print, name, shot, { frame: 12, look, size, folder, fine: 2 }), name, console.log);
    const input = Buffer.concat([header, raw]);
    for (const [dir, width, quality] of [["", 672, 84], ["title", 336, 80]]) {
      const path = join(destination, dir, look + ".webp");
      execFileSync("cwebp", ["-quiet", "-q", String(quality), "-m", "6", "-noalpha", "-resize", String(width), "0", "-o", path, "--", "-"], { input });
      const bytes = (await stat(path)).size;
      if (dir === "title") titleBytes += bytes;
      console.log(path, bytes);
    }
  }
  console.log("Title strip", titleBytes, "bytes before inlining");
} finally { await print.close(); }

/** Serve the recording operator's licensed kit only to the local tool.
 * Paths and MIME types match the Avatar Kit layout. No directory listing. */
import { readFile, realpath } from "node:fs/promises";
import { join, sep } from "node:path";

export async function avatarFile(source, name, res) {
  try {
    if (!/^\/(?:kit\.mjs|assets\/(?:[\w-]+\/)+[\w.-]+\.(?:glb|png|json))$/.test(name)) throw Error();
    const root = await realpath(source), file = await realpath(join(root, name));
    if (!file.startsWith(root + sep)) throw Error();
    const content = await readFile(file);
    res.setHeader("Content-Type", name === "/kit.mjs" ? "text/javascript" : name.endsWith(".png") ? "image/png" :
      name.endsWith(".json") ? "application/json" : "application/octet-stream");
    res.end(content);
  } catch { res.statusCode = 404; res.end(); }
}

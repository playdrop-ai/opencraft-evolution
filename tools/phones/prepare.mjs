// Put an observer in the test app only. No changes to dist or the release package.
import { cp, readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
const dir = process.argv[2];
if (!["ios", "android"].includes(dir)) throw new Error("Specify ios or android");
const root = resolve("tools/phones", dir === "ios" ? "ios/Web" : "android/app/src/main/assets");
await mkdir(root, { recursive: true });
await cp("dist", root, { recursive: true, filter: path => path !== "dist/package" });
const html = await readFile("dist/index.html", "utf8");
if (!html.includes("</body>")) throw new Error("No insertion point for the observer");
await writeFile(root + "/index.html", html.replace("</body>", '<script src="./observer.js"></script></body>'));
await cp("tools/phones/observer.js", root + "/observer.js");

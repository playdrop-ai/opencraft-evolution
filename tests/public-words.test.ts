/** What a visitor of the public repository reads first. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const readme = read("README.md"), pkg = JSON.parse(read("package.json")) as { engines: { node: string }; scripts: Record<string, string> };

describe("the public words", () => {
  it("say how to run, test and pack the game, with commands and files that exist", () => {
    const runs = [...readme.matchAll(/npm run ([\w-]+)/g)].map((m) => m[1]);
    for (const name of ["dev", "typecheck", "build", "package"]) expect(runs).toContain(name);
    for (const name of runs) expect(pkg.scripts, name).toHaveProperty(name);
    expect(readme).toContain("npm ci"); expect(readme).toContain("npm test"); expect(pkg.scripts).toHaveProperty("test");
    expect(readme, "the Node version of package.json").toContain(pkg.engines.node.replace(/^\D+/, ""));
    expect(readme, "the address of the dev server").toContain(`127.0.0.1:${/--port (\d+)/.exec(pkg.scripts.dev)![1]}/`);
    const paths = [...readme.matchAll(/\]\(([\w/.-]+)\)|`node ([\w/.-]+)`|5199\/(tools\/[\w.-]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    expect(paths.length).toBeGreaterThan(4); for (const path of paths) expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(true);
    expect(readme).not.toMatch(/in development/i);
  });
});

/** Every file that a commit would hold, new ones included. Empty in a copy without git, where there is nothing to publish. */
const files = (() => {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return [...new Set(out.split("\0"))].filter((f) => f && existsSync(new URL(`../${f}`, import.meta.url)));
  } catch { return []; }
})();
/** All places where `what` stands, in the texts and in the names of the files. A picture is searched too, for what a program wrote into it. */
const found = (what: RegExp, fine: (hit: string, file: string) => boolean = () => false): string[] => files.flatMap((file) =>
  [...`${file}\n${readFileSync(new URL(`../${file}`, import.meta.url), "latin1")}`.matchAll(what)].filter((m) => !fine(m[0], file)).map((m) => `${file}: ${m[0].slice(0, 80)}`));

// The brackets keep each pattern from finding itself in this file.
describe.skipIf(!files.length)("every file of the repository", () => {
  it("names no folder of somebody's computer", () => {
    expect(found(/\/U[s]ers\/\w+|\/h[o]me\/\w+|\/priv[a]te\/(?:tmp|var)\b|[A-Z]:\\+U[s]ers\\+\w+/g)).toEqual([]);
  });
  it("holds no e-mail address", () => {
    const text = /\.(?:ts|mjs|js|json|md|html|css|ya?ml)$|^[^.]+$|ignore$/;
    expect(found(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, (hit, file) => !text.test(file) || /^git@github\.com$|\bexample\.(?:com|net|org)$/.test(hit))).toEqual([]);
  });
  it("holds no key, no token and no password", () => {
    expect(found(/-----BE[G]IN [A-Z ]*PRIVATE KEY|\bgh[pousr]_\w{30,}|\bgithub_p[a]t_\w{20,}|\bnpm_[A-Za-z0-9]{36}\b|\bsk-[\w-]{24,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}\b|\bxox[abprs]-[\w-]{10,}|\beyJ[\w-]{16,}\.eyJ[\w-]{16,}/g)).toEqual([]);
    expect(found(/\b[a-z+]{3,12}:\/\/[^\s:@\/"'`]+:[^\s@\/"'`]+@[\w.-]+/g, (hit) => /@db\.example\.net$/.test(hit))).toEqual([]);
  });
  it("speaks of the game and not of how the work on it was shared out", () => {
    // The post-mortem is the one place that is about the work.
    expect(found(/\bsub-?age[n]ts?\b|\b(?:the|an|another|each|every) age[n]t\b|\b(?:the|other|several) age[n]ts\b|\brev[i]ewers?\b|\bcr[i]tics?\b|\bscr[a]tchpad\b|\bbl[i]nd review|\bvisual ro[u]nd|\b(?:this|last|next) ro[u]nd of (?:work|review)|\bout o[f] 10\b|\bfix[e]r-|\bwork ord[e]rs?\b|\bwf_[0-9a-f]{6,}/gi, (_, file) => file === "package-lock.json" || file === "docs/POST-MORTEM.md")).toEqual([]);
    expect(found(/captures\/|\bbr[i]ef\b|weak[e]st|private pl[a]ydrop|revi[e]w of/gi, (_, file) => !/^docs\/.*\.md$/.test(file))).toEqual([]);
  });
  it("names the game that made the genre popular once, with the note that belongs to it, and no other game", () => {
    // Each store description has a localized comparison checked by tests/platform-package.test.ts.
    expect(found(/mine[c]raft/gi, (_, file) => file === "catalogue.json")).toEqual([expect.stringMatching(/^README\.md: /)]);
    expect(readme).toMatch(/inspired by the genre that Mine[c]raft made popular\. OpenCraft Evolution is not affiliated with or endorsed by Mojang or Microsoft/);
    expect(found(/\bmine[t]est\b|\bluan[t]i\b|\bterr[a]ria\b|\brobl[o]x\b|\bhyt[a]le\b|\bvalh[e]im\b|\bstard[e]w\b/gi)).toEqual([]);
  });
});

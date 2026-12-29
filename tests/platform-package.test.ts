/** The draft listing and the tool that packs the game. Nothing here talks to PlayDrop. */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { RECIPES } from "../src/content/recipes";
import { GOALS } from "../src/platform";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOOL = new URL("../tools/package.mjs", import.meta.url).href;
interface FileEntry { path: string; bytes: Buffer }
interface Report { errors: string[]; notes: string[]; dropped: string[]; archive: string | null; files: FileEntry[]; entries: number }
/* eslint-disable @typescript-eslint/no-explicit-any */
const { checkCatalogue, checkFiles, makePackage, plan } = (await import(/* @vite-ignore */ TOOL)) as {
  checkCatalogue(c: any): { errors: string[]; notes: string[] };
  checkFiles(f: FileEntry[], app: any): Report;
  makePackage(o: { root: string; dist: string; out: string; draft?: boolean; publicRelease?: boolean; trailer?: string; trailerPortrait?: string }): Report;
  plan(f: FileEntry[], app: string): { path: string; contentType: string; sizeBytes: number; sha256: string; md5Base64: string; role?: string; app?: string }[];
};
const catalogue = () => JSON.parse(readFileSync(join(ROOT, "catalogue.json"), "utf8")) as { apps: [any] };
const app = () => catalogue().apps[0];

const MARKER = ".made-by-package-tool";
const made: string[] = [];
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }); });
const PNG = (w = 512, h = 512) => { const b = Buffer.alloc(64); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
/** The start of a film, with its table of contents before the pictures, as a film for the web has it. */
const MP4 = Buffer.from("\0\0\0\x10ftypisom\0\0\0\0\0\0\0\x08moov\0\0\0\x08mdat", "latin1");
const LISTS = ["screenshotsLandscape", "screenshotsPortrait", "videosLandscape", "videosPortrait"];
/** Shared icon, cover and social images, plus eight localized screenshot references per language. */
const LOCALES = "en fr de ja ko es pt-BR id zh-Hant zh-Hans it pl nl sv nb fi tr th vi ar".split(" ");
const MEDIA = 4 + 12 * LOCALES.length;
/** A project folder with a tiny finished build. */
function project(edit: (root: string) => void = () => undefined): { root: string; dist: string; out: string } {
  const root = mkdtempSync(join(tmpdir(), "oce-package-"));
  made.push(root);
  for (const f of ["catalogue.json", "package.json"]) cpSync(join(ROOT, f), join(root, f));
  mkdirSync(join(root, "dist/assets"), { recursive: true }); mkdirSync(join(root, "server/dist"), { recursive: true });
  writeFileSync(join(root, "dist/index.html"), `<!doctype html><script type="module" src="./assets/main-1.js"></script>`);
  writeFileSync(join(root, "dist/assets/main-1.js"), "console.log('hello');".repeat(50));
  writeFileSync(join(root, "server/dist/index.mjs"), "const rooms={world:1};export{rooms};");
  edit(root);
  return { root, dist: join(root, "dist"), out: join(root, "dist/package") };
}
const art = (root: string) => {
  const a = app(), l = a.listing, put = (p: string, b: Buffer) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), b); };
  put(l.icon, PNG()); put(l.heroLandscape, PNG(1920, 1080)); put(l.heroPortrait, PNG(1080, 1920));
  put(l.socialLandscape, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  for (const { screenshotsLandscape, screenshotsPortrait, videosLandscape, videosPortrait } of [l, a.listingLocalizations.fr.listing]) {
    for (const s of screenshotsLandscape) put(s.path, PNG(1920, 1080));
    for (const s of screenshotsPortrait) put(s.path, PNG(1080, 1920));
    for (const v of [...(videosLandscape ?? []), ...(videosPortrait ?? [])]) put(v.path, MP4);
  }
  for (const g of a.achievements) put(g.icon, PNG());
};

describe("catalogue.json", () => {
  it("passes every check of the public reference", () => { expect(checkCatalogue(catalogue()).errors).toEqual([]); });
  it("stays private in the repository, asks for no money, and has the version of package.json", () => {
    expect(app()).toMatchObject({
      name: "opencraft-evolution", version: expect.stringMatching(/^\d+\.\d+\.\d+$/), visibility: "PRIVATE", file: "index.html", authMode: "OPTIONAL", license: "MIT", types: expect.arrayContaining(["solo", "online"]),
      controller: { support: "optional" }, surfaceTargets: { desktop: true, mobileLandscape: true, mobilePortrait: true },
    });
    // The release itself makes the tested version public, so nothing has to change here for it.
    expect(app().version).toBe((JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version);
    expect(readFileSync(join(ROOT, "catalogue.json"), "utf8")).not.toMatch(/price|purchase|"tips?"|\bshop\b/i);
  });
  it("limits the comparison to body copy with a localized collection and independence notice", () => {
    const a = app();
    for (const [lang, v] of Object.entries<any>({ [a.sourceLocale]: a, ...a.listingLocalizations })) {
      const { description, listingLocalizations: _other, ...rest } = v;
      expect(JSON.stringify(rest), lang).not.toMatch(/mine[c]raft|mojang|microsoft/i);
      expect(description.match(/Mine[c]raft/g), lang).toHaveLength(1);
      expect(description, lang).toMatch(/Mojang[^\n]+Microsoft/);
      const prefix = lang === "en" ? "" : "/" + lang.toLowerCase();
      expect(description, lang).toContain("](" + prefix + "/games-like/mine" + "craft)");
    }
  });
  it("localizes search, controls, credits and every screenshot in all store languages", () => {
    const a = app(), variants = { [a.sourceLocale]: a, ...a.listingLocalizations };
    expect(new Set(Object.keys(variants))).toEqual(new Set(LOCALES));
    const all = (l: any): any[] => LISTS.flatMap((k) => l[k] ?? []);
    const paths = (l: any): string[] => all(l).map((m) => m.path);
    expect(new Set(paths(a.listing)).size).toBe(12);
    for (const [lang, v] of Object.entries<any>(variants)) {
      for (const k of ["subtitle", "searchTitle", "searchDescription", "controls", "description", "releaseNotes"]) {
        expect(v[k]?.trim().length, lang + "." + k).toBeGreaterThan(5);
        if (lang !== a.sourceLocale) expect(v[k], lang + "." + k).not.toBe(a[k]);
      }
      expect(v.searchTitle).toContain("OpenCraft Evolution");
      expect(v.description).toContain("MIT");
      expect(paths(v.listing), lang).toEqual(paths(a.listing));
      for (const m of all(v.listing)) {
        expect(m.title.trim().length, m.path).toBeGreaterThanOrEqual(4);
        expect(m.alt.trim().length, m.path).toBeGreaterThanOrEqual(24);
      }
    }
  });
  it("keeps the words beside pictures and films as short as an upload takes them, and names the one that is too long", () => {
    const c = catalogue(), a = c.apps[0], fr = a.listingLocalizations.fr.listing;
    a.listing.screenshotsLandscape[1].alt = "a".repeat(201); fr.videosPortrait = [{ path: "a.mp4", title: "t".repeat(121) }]; fr.videosLandscape = [{ path: "b.mp4", alt: " " }];
    expect(checkCatalogue(c).errors).toEqual([
      "listing.screenshotsLandscape[1].alt: 201 characters, the limit is 200", "listingLocalizations.fr.listing.videosLandscape[0].alt: must be text",
      "listingLocalizations.fr.listing.videosPortrait[0].title: 121 characters, the limit is 120",
    ]);
  });
  it("puts a hard space before the high marks of French, so that no line of the store page begins with one", () => {
    const words: string[] = [], collect = (v: any): void => { if (typeof v === "string") words.push(v); else if (v && typeof v === "object") Object.values(v).forEach(collect); };
    collect(app().listingLocalizations.fr); expect(words.length).toBeGreaterThan(20);
    expect(words.filter((w) => /[^\u00a0\u202f][:;!?](\s|$)/.test(w))).toEqual([]);
  });
  it("greets no player with the words of a private test, in any language, and says so when it would", () => {
    const c = catalogue(), a = c.apps[0], about = () => checkCatalogue(c).notes.filter((n) => n.includes("private test"));
    a.visibility = "PUBLIC"; expect(about()).toEqual([]);
    a.releaseNotes = "First private test version."; a.listingLocalizations.fr.releaseNotes = "Première version de test privée.";
    expect(about().map((n) => n.split(":")[0])).toEqual(["releaseNotes", "listingLocalizations.fr.releaseNotes"]);
    a.visibility = "PRIVATE"; expect(about(), "a release takes the private version as it is").toHaveLength(2);
  });
  it("lists exactly the goals of the game", () => {
    expect(app().achievements.map((g: any) => [g.key, g.displayName, g.description, g.kind === "STANDARD" ? 1 : g.maxProgress])).toEqual(GOALS.map((g) => [g.key, g.name, g.text, g.total]));
    expect(app().achievements.filter((g: any) => g.hidden).map((g: any) => g.key), "the end of the story is not told in the list").toEqual(["deep_lamp"]);
    for (const g of app().achievements) expect(existsSync(join(ROOT, g.icon)), g.icon).toBe(true);
    expect(RECIPES.length).toBeGreaterThanOrEqual(GOALS.find((g) => g.key === "cards_40")!.total);
  });
  it.each<[string, (a: any) => void]>([
    ["unknown field", (a) => { a.tips = true; }], ["long subtitle", (a) => { a.subtitle = "x".repeat(121); }], ["long description", (a) => { a.description = "x".repeat(3001); }],
    ["heading", (a) => { a.description = "# Big"; }], ["picture", (a) => { a.description = "![a](b.png)"; }], ["table", (a) => { a.description = "| a | b |"; }],
    ["two lines", (a) => { a.releaseNotes = "a\nb"; }], ["bad name", (a) => { a.name = "open craft"; }], ["bad version", (a) => { a.version = "1"; }], ["a version that cannot be released", (a) => { a.version = "1.0.0-beta.1"; }], ["bad license", (a) => { a.license = "GPL"; }],
    ["free tag", (a) => { a.tags.push("voxel"); }], ["unknown tag", (a) => { a.tags.push("game-genre/voxel"); }], ["wrong aspect", (a) => { a.design.feel = "visual-style/stylized"; }],
    ["no genre", (a) => { a.tags = ["game-subgenre/sandbox"]; delete a.design; }], ["no types", (a) => { a.types = []; }], ["party without type", (a) => { a.types = ["solo", "online"]; a.party = { online: [2] }; }],
    ["controller", (a) => { a.controller = { support: "optional" }; }], ["no surface", (a) => { a.surfaceTargets = { desktop: false }; }], ["primary surface", (a) => { a.surfaceTargets.desktop = false; }],
    ["translation of the source", (a) => { a.listingLocalizations.en = { displayName: "x" }; }], ["translation without a name", (a) => { delete a.listingLocalizations.fr.displayName; }],
    ["key", (a) => { a.achievements[0].key = "First"; }], ["same key", (a) => { a.achievements[1].key = a.achievements[0].key; }], ["progress", (a) => { a.achievements[5].maxProgress = 0; }],
    ["icon type", (a) => { a.listing.icon = "listing/icon.webp"; }], ["path upwards", (a) => { a.listing.icon = "../icon.png"; }], ["three rooms", (a) => { a.server.rooms = ["a", "b", "c"]; }],
  ])("finds a mistake: %s", (_name, edit) => {
    const c = catalogue(); edit(c.apps[0]);
    expect(checkCatalogue(c).errors.length).toBeGreaterThan(0);
  });
});

describe("the packager", () => {
  it("refuses while pictures are missing, and writes nothing", () => {
    const p = project(), r = makePackage(p);
    expect(r.errors).toHaveLength(MEDIA + GOALS.length);
    expect(r.errors[0]).toContain("listing/icon.png: missing");
    expect(existsSync(p.out)).toBe(false);
  });
  it("makes a draft without them and says what it left out", () => {
    const p = project(), r = makePackage({ ...p, draft: true });
    expect(r.errors).toEqual([]);
    expect(r.dropped).toHaveLength(MEDIA + GOALS.length);
    const inside = JSON.parse(readFileSync(join(p.out, "files/catalogue.json"), "utf8")).apps[0];
    expect(inside.achievements).toBeUndefined(); expect(inside.listing).toBeUndefined(); expect(inside.visibility).toBe("PRIVATE");
    expect(r.files.map((f) => f.path)).toEqual(["catalogue.json", "assets/main-1.js", "index.html", "server/index.mjs"]);
  });
  it("ships a single optional trailer with native titles and descriptions without changing the source", () => {
    const p = project(art), trailer = join(p.root, "movie.mp4");
    writeFileSync(trailer, MP4);
    const r = makePackage({ ...p, publicRelease: true, trailer });
    expect(r.errors).toEqual([]);
    const a = JSON.parse(r.files[0].bytes.toString()).apps[0];
    expect(a.visibility).toBe("PUBLIC"); expect(r.archive).toMatch(/-public\.play$/);
    const movies = r.files.filter((f) => f.path.endsWith(".mp4"));
    expect(movies).toEqual([{ path: "listing/videos/opencraft.mp4", bytes: MP4 }]);
    const captions = [a, ...Object.values(a.listingLocalizations)].map((v: any) => v.listing.videosLandscape[0]);
    expect(captions).toHaveLength(LOCALES.length);
    for (const { title, alt, path } of captions) {
      expect(path).toBe(movies[0].path); expect(title.length).toBeGreaterThan(4); expect(alt.length).toBeGreaterThan(20);
    }
    expect(new Set(captions.map((m) => m.alt)).size).toBe(LOCALES.length);
    expect(JSON.parse(readFileSync(join(p.root, "catalogue.json"), "utf8"))).toEqual(catalogue());
    expect(makePackage(p).files.some((f) => f.path.endsWith(".mp4"))).toBe(false);
  });
  it("keeps wide and upright cuts distinct across every locale and supports a phone-only listing", () => {
    const p = project(art), trailer = join(p.root, "wide.mp4"), trailerPortrait = join(p.root, "tall.mp4");
    const upright = Buffer.concat([MP4, Buffer.from([1])]);
    writeFileSync(trailer, MP4); writeFileSync(trailerPortrait, upright);
    const r = makePackage({ ...p, publicRelease: true, trailer, trailerPortrait });
    expect(r.errors).toEqual([]);
    const app = JSON.parse(r.files[0].bytes.toString()).apps[0];
    for (const { listing } of [app, ...Object.values(app.listingLocalizations)] as any[]) {
      const [wide] = listing.videosLandscape, [tall] = listing.videosPortrait;
      expect(tall.path).toBe("listing/videos/opencraft-portrait.mp4");
      expect(tall.title).not.toEqual(wide.title);
      expect(tall.title).not.toMatch(/30|٣٠/);
      expect(tall.alt).not.toEqual(wide.alt);
      expect(tall.alt.length).toBeGreaterThan(20);
      expect(r.files.find((f) => f.path === wide.path)?.bytes).toEqual(MP4);
      expect(r.files.find((f) => f.path === tall.path)?.bytes).toEqual(upright);
    }
    const phone = makePackage({ ...p, trailerPortrait });
    expect(phone.errors).toEqual([]);
    expect(phone.files.filter((f) => f.path.endsWith(".mp4"))).toEqual([{ path: "listing/videos/opencraft-portrait.mp4", bytes: upright }]);
    expect(makePackage({ ...p, trailerPortrait: p.root }).errors.join(" ")).toContain("ordinary file");
    writeFileSync(trailerPortrait, MP4);
    expect(makePackage({ ...p, trailer, trailerPortrait }).errors.join(" ")).toContain("different films");
  });
  it("refuses a public draft and invalid movie arguments", () => {
    const p = project(art);
    expect(makePackage({ ...p, publicRelease: true, draft: true }).errors).toContain("a draft cannot be public");
    expect(makePackage({ ...p, trailer: p.root }).errors.join(" ")).toContain("ordinary file");
    expect(existsSync(p.out)).toBe(false);
  });
  it("packs a complete game into a plain archive with the catalogue first", () => {
    const p = project(art), r = makePackage(p);
    expect(r.errors).toEqual([]); expect(r.dropped).toEqual([]);
    expect(r.notes.filter((n) => !n.startsWith("sourceRepository"))).toEqual([]);
    const z = readFileSync(r.archive!), names: string[] = [];
    let at = z.readUInt32LE(z.length - 6);
    for (let n = z.readUInt16LE(z.length - 12); n > 0; n--) {
      expect(z.readUInt32LE(at)).toBe(0x02014b50);
      const method = z.readUInt16LE(at + 10), packed = z.readUInt32LE(at + 20), size = z.readUInt32LE(at + 24), len = z.readUInt16LE(at + 28), local = z.readUInt32LE(at + 42);
      const name = z.toString("utf8", at + 46, at + 46 + len), body = z.subarray(local + 30 + len, local + 30 + len + packed), bytes = method ? inflateRawSync(body) : body;
      expect(bytes.length).toBe(size); expect(bytes.equals(r.files.find((f) => f.path === name)!.bytes)).toBe(true);
      names.push(name); at += 46 + len;
    }
    expect(names).toEqual(r.files.map((f) => f.path)); expect(names[0]).toBe("catalogue.json");
    makePackage(p);
    expect(readFileSync(r.archive!).equals(z)).toBe(true);               // equal input, equal archive; the last package is not packed again
    expect(readdirSync(p.out).sort()).toEqual([MARKER, "files", `opencraft-evolution-${app().version}.play`]);
    const all = plan(r.files, "opencraft-evolution"), one = all.find((f) => f.path === "index.html")!;
    expect(one).toMatchObject({ sizeBytes: 71, sha256: expect.stringMatching(/^[0-9a-f]{64}$/), md5Base64: expect.stringMatching(/^[A-Za-z0-9+/]{22}==$/) });
    // An upload needs the type of every file, and is told which ones belong to the store page. The catalogue goes on its own.
    expect(one).toMatchObject({ contentType: "text/html" }); expect(one.role).toBeUndefined();
    expect(all.find((f) => f.path === "listing/icon.png")).toMatchObject({ contentType: "image/png", role: "LISTING", app: "opencraft-evolution" });
    expect(all.find((f) => f.path === "listing/social-landscape.jpg")).toMatchObject({ contentType: "image/jpeg", role: "LISTING" });
    expect(all.find((f) => f.path === "server/index.mjs")).toMatchObject({ contentType: "text/javascript" });
    expect(all.filter((f) => f.path === "catalogue.json" || f.contentType === "application/octet-stream")).toEqual([]);
  });
  it.each<[string, (root: string) => void, string]>([
    ["an empty file", (r) => writeFileSync(join(r, "dist/a.bin"), ""), "empty"],
    ["a source map", (r) => writeFileSync(join(r, "dist/a.js.map"), "{}"), "source maps"],
    ["a secret", (r) => writeFileSync(join(r, "dist/.env"), "A=1"), "must not be"],
    ["a link", (r) => symlinkSync(join(r, "package.json"), join(r, "dist/link.json")), "links"],
    ["a second catalogue", (r) => { mkdirSync(join(r, "dist/x")); writeFileSync(join(r, "dist/x/catalogue.json"), "{}"); }, "second catalogue"],
    ["an unclaimed picture", (r) => writeFileSync(join(r, "listing/old.png"), PNG()), "nothing in catalogue.json"],
    ["a picture that is not one", (r) => writeFileSync(join(r, "listing/icon.png"), "hello, not a picture at all"), "not a PNG"],
    ["an address from the site root", (r) => writeFileSync(join(r, "dist/index.html"), `<script src="/assets/main-1.js"></script>`), "must be relative"],
    ["a missing script", (r) => writeFileSync(join(r, "dist/index.html"), `<script src="./assets/other.js"></script>`), "is missing"],
    ["no server bundle", (r) => rmSync(join(r, "server/dist"), { recursive: true }), "server bundle"],
    ["a version that differs", (r) => writeFileSync(join(r, "package.json"), `{"version":"0.2.0"}`), "version"],
  ])("refuses %s", (_name, edit, words) => {
    const p = project((r) => { art(r); edit(r); }), r = makePackage(p);
    expect(r.errors.join("\n")).toContain(words); expect(r.archive).toBeNull();
  });
  it("counts entries, single files and the whole", () => {
    const a = app(), some = (n: number, size: number) => Array.from({ length: n }, (_, i) => ({ path: `d${i}/f.bin`, bytes: { length: size } as Buffer }));
    const errors = (f: FileEntry[]) => checkFiles(f, a).errors.join("\n");
    expect(errors(some(257, 1))).toContain("514 files and folders");
    expect(errors(some(1, 50 * 1024 * 1024 + 1))).toContain("one file is 50 MiB");
    expect(errors(some(5, 41 * 1024 * 1024))).toContain("the limit is 200 MiB");
    expect(errors([...some(1, 1), { path: "D0/F.bin", bytes: { length: 1 } as Buffer }])).toContain("appears twice");
  });
  it("refuses images above the upload limits before an archive can be handed over", () => {
    const a = app();
    for (const [path, max] of [[a.listing.icon, 512], [a.listing.heroLandscape, 2048], [a.listing.screenshotsLandscape[0].path, 2048]] as const) {
      const errors = (over: number) => checkFiles([{ path, bytes: Buffer.concat([PNG(), Buffer.alloc(max * 1024 - 64 + over)]) }], a).errors.join("\n");
      expect(errors(0)).not.toContain("maximum image size");
      expect(errors(1)).toContain("maximum image size");
    }
  });
});

describe("films and the server", () => {
  const box = (kind: string, size = 8) => { const b = Buffer.alloc(size); b.writeUInt32BE(size); b.write(kind, 4, "latin1"); return b; };
  it("says when a film would keep the store page waiting", () => {
    const a = app(), path = "listing/videos/trailer.mp4";
    a.listing.videosLandscape = [{ path, title: "Trailer" }];
    const notes = (...parts: Buffer[]) => checkFiles([{ path, bytes: Buffer.concat(parts) }], a).notes.filter((n) => n.startsWith(path)).join("\n");
    expect(notes(box("ftyp", 24), box("moov", 40), box("mdat", 80))).toBe("");
    expect(notes(box("ftyp", 24), box("mdat", 80), box("moov", 40))).toContain("faststart");
    expect(notes(box("ftyp", 24), box("moov", 40), box("mdat", 31 * 1024 * 1024))).toContain("heavier");
  });
  it("holds the server to the 2 MiB of the guide", () => {
    const a = app(), errors = (size: number) => checkFiles([{ path: a.server.entry, bytes: Buffer.concat([Buffer.from("rooms={world:1}"), Buffer.alloc(size)]) }], a).errors.join("\n");
    expect(errors(1.5 * 1024 * 1024)).not.toContain("the limit is 2 MiB"); expect(errors(2 * 1024 * 1024)).toContain("the limit is 2 MiB");
  });
});

describe("the folder the package goes to", () => {
  /** A folder of somebody's own work next to the project, and everything in it. */
  const work = (root: string, name = "work") => {
    const dir = join(root, name);
    mkdirSync(join(dir, "deep"), { recursive: true }); writeFileSync(join(dir, "novel.txt"), "years of work"); writeFileSync(join(dir, "deep/more.txt"), "more");
    return { dir, whole: () => existsSync(join(dir, "deep/more.txt")) && readFileSync(join(dir, "novel.txt"), "utf8") === "years of work" && readdirSync(dir).length === 2 };
  };
  it("is never one that holds something else", () => {
    const p = project(), w = work(p.root), r = makePackage({ ...p, out: w.dir, draft: true });
    expect(w.whole()).toBe(true);
    expect(r.errors.join()).toContain("not made by this tool"); expect(r.archive).toBeNull();
  });
  it("is never a file, a link, or a folder with the project or the build in it", () => {
    // The project lies one folder deeper than usual. Should this ever fail, the folder above is still one of ours.
    const outer = project().root, p = { root: join(outer, "game"), dist: join(outer, "game/dist") };
    for (const f of ["catalogue.json", "package.json", "dist", "server"]) cpSync(join(outer, f), join(p.root, f), { recursive: true });
    const w = work(outer), link = join(outer, "link"), file = join(outer, "notes.txt");
    symlinkSync(w.dir, link); writeFileSync(file, "notes");
    for (const out of [link, file, p.root, p.dist, outer]) expect(makePackage({ ...p, out, draft: true })).toMatchObject({ archive: null, errors: [expect.stringContaining("--out")] });
    expect(w.whole()).toBe(true); expect(readFileSync(file, "utf8")).toBe("notes"); expect(existsSync(join(p.dist, "index.html"))).toBe(true);
  });
  it("may be new or empty, and only what the tool made is cleared the next time", () => {
    const p = project(), out = join(p.root, "empty");
    mkdirSync(out);
    expect(makePackage({ ...p, out, draft: true }).errors).toEqual([]);
    writeFileSync(join(out, "my notes.txt"), "mine"); writeFileSync(join(out, "files/stale.js"), "old");
    expect(makePackage({ ...p, out, draft: true }).errors).toEqual([]);
    expect(readFileSync(join(out, "my notes.txt"), "utf8")).toBe("mine");
    expect(existsSync(join(out, "files/stale.js"))).toBe(false);
  });
  it("does not take a file of the same name for its own mark", () => {
    const p = project(), w = work(p.root);
    for (const text of ["", "{}", `{"made":["../work"]}`, `{"tool":"opencraft-evolution package","made":["../dist","deep/more.txt","/etc",".",""]}`]) {
      writeFileSync(join(w.dir, MARKER), text);
      expect(makePackage({ ...p, out: w.dir, draft: true }).archive).toBeNull();
      expect(existsSync(join(p.dist, "index.html"))).toBe(true); expect(existsSync(join(w.dir, "deep/more.txt"))).toBe(true);
    }
  });
  it("keeps the last package when the next one has an error", () => {
    const p = project();
    const first = makePackage({ ...p, draft: true });
    writeFileSync(join(p.dist, "a.bin"), "");
    expect(makePackage({ ...p, draft: true }).archive).toBeNull();
    expect(existsSync(first.archive!)).toBe(true);
  });
  it("is refused when the server is older than its sources", () => {
    const p = project((root) => writeFileSync(join(root, "server/index.ts"), "export const rooms = {};"));
    const r = makePackage({ ...p, draft: true });
    expect(r.errors.join("\n")).toMatch(/server\/dist\/index\.mjs.*node server\/build\.mjs/); expect(r.archive).toBeNull();
  });
  it("must be named when --out is given", () => {
    const p = project(), root = realpathSync(p.root), w = work(root);
    mkdirSync(join(root, "tools")); cpSync(fileURLToPath(TOOL), join(root, "tools/package.mjs"));
    mkdirSync(join(root, "server"), { recursive: true }); cpSync(fileURLToPath(new URL("../server/fresh.mjs", import.meta.url)), join(root, "server/fresh.mjs"));
    const run = (...args: string[]) => spawnSync(process.execPath, [join(root, "tools/package.mjs"), ...args], { cwd: w.dir, encoding: "utf8" });
    for (const args of [["--draft", "--out"], ["--out", "--draft"], ["--draft", "--out", ""], ["--draft", "--dist"], ["--draft", "--out", "."], ["--draft", "--uot", "x"]]) {
      const r = run(...args);
      expect(w.whole(), args.join(" ")).toBe(true); expect(r.status, args.join(" ")).toBe(1); expect(r.stderr).toMatch(/--\w+/);
    }
    expect(run("--draft", "--out", "../new")).toMatchObject({ status: 0 });
    expect(readdirSync(join(root, "new")).sort()).toEqual([MARKER, "files", `opencraft-evolution-${app().version}.play`]);
    expect(run("--draft")).toMatchObject({ status: 0 }); expect(existsSync(join(root, "dist/package/files/index.html"))).toBe(true);
    // With --plan the standard output is the upload call's own data and nothing else.
    const planned = JSON.parse(run("--draft", "--plan").stdout) as { catalogue: { apps: { name: string }[] }; files: { path: string }[] };
    expect(planned.catalogue.apps[0]!.name).toBe("opencraft-evolution"); expect(planned.files.map((f) => f.path)).toEqual(["assets/main-1.js", "index.html", "server/index.mjs"]);
  });
});

/**
 * Puts the finished game together for PlayDrop and checks every documented limit. It never uploads or publishes anything.
 *
 *   node tools/package.mjs             full check; fails while listing art or achievement icons are missing
 *   node tools/package.mjs --draft     leaves missing art out of the copy, for a private test build
 *   node tools/package.mjs --public    sets PUBLIC in the output copy only. Incompatible with --draft.
 *   node tools/package.mjs --trailer <file.mp4>    includes the optional game trailer with local titles and descriptions
 *   node tools/package.mjs --trailer-portrait <file.mp4>    includes the optional upright cut for phones
 *   node tools/package.mjs --plan      also prints the catalogue and every file with type, size and checksums, in the shape the
 *                                      upload call takes. That alone goes to the standard output: --plan > upload.json
 *
 * Options: --dist <folder> (default dist), --out <folder> (default dist/package). Run the two builds first:
 *   npm run build && node server/build.mjs
 *
 * The output folder must be new, empty, or made by this tool. A note in it lists what the tool wrote, and only that is
 * cleared by the next run. Any other folder is refused, so a slip on the command line cannot delete anybody's work.
 *
 * Limits are those of the public PlayDrop guides "packaging", "catalogue-json", "listing-assets", "tags", "publishing" and
 * "game-servers", read on 2026-12-24. PlayDrop has the last word; an upload may still be refused for a reason that is not checked here.
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateRawSync } from "node:zlib";
import { staleServer } from "../server/fresh.mjs";

const MIB = 1024 * 1024;
export const LIMITS = { entries: 512, file: 50 * MIB, total: 200 * MIB, catalogue: MIB, server: 2 * MIB, chat: 20 * MIB };
/** Our own weights, not PlayDrop's: a store page should open quickly on a phone. */
const WEIGHTS = { icon: MIB / 2, picture: 2 * MIB, film: 30 * MIB };

const TAGS = Object.fromEntries(Object.entries({
  "game-genre": "family action adventure arcade board card casino casual educational fps idle music platformer puzzle rpg racing role-playing shooter simulation sports strategy tower-defense trivia word",
  "game-subgenre": "brawler fighting obby endless-runner battle-royale open-world sandbox survival roguelike action-rpg escape-room real-time-strategy turn-based-strategy deckbuilder tycoon city-builder life-sim farming clicker match-3 merge bubble-shooter block-puzzle sorting jigsaw hidden-object 2048 sudoku solitaire mahjong chess checkers word-search crossword driving drifting soccer basketball golf rhythm flying dress-up decorating cleaning-organizing incremental collecting minesweeper snake",
  "game-play-mode": "single-player 2-player multiplayer online-multiplayer local-multiplayer co-op couch-co-op 1v1 party-games challenge-a-friend daily-challenges instant-games mobile-games controller-games social turn-based-multiplayer",
  "game-theme": "fantasy sci-fi space horror zombies animals dinosaurs cars pirates superheroes memes cooking fashion robots numbers pets",
  "game-mood": "funny cute challenging story-driven asmr",
  "core-gameplay": "aim build collect defend dodge explore fly manage match merge platform race rhythm shoot solve sort survive",
  perspective: "2d-fixed-screen 2d-side-view 2d-top-down 2d-isometric 3d-first-person 3d-third-person 3d-top-down 3d-isometric",
  "game-controls": "drag gamepad keyboard pointer swipe tap",
  "visual-style": "hand-drawn low-poly pixel-art realistic stylized",
  "game-progression": "endless levels rounds score-chase story waves",
  "game-feel": "chaotic cozy fast-paced playful relaxed snappy strategic tense weighty",
}).map(([group, tags]) => [group, new Set(tags.split(" "))]));
const DESIGN = { genre: ["game-genre", "game-subgenre"], coreGameplay: ["core-gameplay"], perspective: ["perspective"], controls: ["game-controls"], visualStyle: ["visual-style"], progression: ["game-progression"], feel: ["game-feel"] };
const LANGUAGES = new Set("en fr de es pt-BR it nl sv nb fi pl tr ar th vi id ja ko zh-Hans zh-Hant".split(" "));

/** Fields of an app entry in the public reference that this game may use. A field PlayDrop does not know refuses the upload. */
const APP_FIELDS = new Set(`name file version visibility releaseNotes license sourceRepository displayName subtitle description controls inspirationPrompt
  searchTitle searchDescription makingOf emoji color tags design types party async controller roomVoice surfaceTargets primarySurface authMode instant prefetch
  offlineSupported previewable editorSupported tweaks listing sourceLocale listingLocalizations leaderboards achievements server`.split(/\s+/));
/** Longest words beside a picture or film of the store page. */
const MEDIA_WORDS = { title: 120, alt: 200, caption: 300 };
const TEXT_FIELDS = "displayName subtitle description searchTitle searchDescription inspirationPrompt controls makingOf releaseNotes".split(" ");
const ONE = { icon: ["png"], heroLandscape: ["png"], heroPortrait: ["png"], socialLandscape: ["png", "jpg", "jpeg"] };
const MANY = { screenshotsLandscape: ["png"], screenshotsPortrait: ["png"], videosLandscape: ["mp4"], videosPortrait: ["mp4"] };

const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const pathOf = (entry) => (typeof entry === "string" ? entry : entry?.path);

/** Every file the catalogue names, with where it is named. The game itself is claimed by `file`. */
export function claims(app) {
  const out = [];
  const listing = (l, at) => {
    for (const k of Object.keys(ONE)) if (l?.[k]) out.push({ path: l[k], at: `${at}.${k}`, types: ONE[k] });
    for (const k of Object.keys(MANY)) for (const [i, e] of (l?.[k] ?? []).entries()) out.push({ path: pathOf(e), at: `${at}.${k}[${i}]`, types: MANY[k] });
  };
  listing(app.listing, "listing");
  for (const [lang, l] of Object.entries(app.listingLocalizations ?? {})) listing(l.listing, `listingLocalizations.${lang}.listing`);
  for (const a of app.achievements ?? []) out.push({ path: a.icon, at: `achievements.${a.key}.icon`, types: ["png"] });
  return out;
}

/** Checks the text of the catalogue alone. Returns what an upload would refuse, and what a person should look at. */
export function checkCatalogue(catalogue) {
  const errors = [], notes = [], bad = (m) => errors.push(m);
  const apps = catalogue?.apps;
  if (!isObject(catalogue) || !Array.isArray(apps) || apps.length !== 1) return { errors: ["catalogue.json must hold exactly one entry in apps"], notes };
  for (const k of Object.keys(catalogue)) if (k !== "apps") bad(`catalogue.json: "${k}" is not used by this game`);
  if (Buffer.byteLength(JSON.stringify(catalogue, null, 2)) > LIMITS.catalogue) bad("catalogue.json is larger than 1 MiB");
  const a = apps[0];
  for (const k of Object.keys(a)) if (!APP_FIELDS.has(k)) bad(`${k}: not a field of the public reference`);

  const text = (o, at) => {
    const rule = (k, max, line) => {
      const v = o[k];
      if (v === undefined) return;
      if (typeof v !== "string" || !v.trim()) bad(`${at}${k}: must be text`);
      else if (v.length > max) bad(`${at}${k}: ${v.length} characters, the limit is ${max}`);
      else if (line && /[\r\n]/.test(v)) bad(`${at}${k}: must be a single line`);
    };
    if (typeof o.displayName !== "string" || !o.displayName.trim()) bad(`${at}displayName: required`);
    rule("subtitle", 120, true); rule("description", 3000, false); rule("inspirationPrompt", 400, true);
    rule("searchTitle", 120, true); rule("searchDescription", 320, true); rule("releaseNotes", 240, true); rule("controls", 1000, false);
    if (typeof o.subtitle === "string" && o.subtitle.length > 60) notes.push(`${at}subtitle: ${o.subtitle.length} characters, about 60 reads best`);
    const d = o.description ?? "";
    if (/^#\s|^=+\s*$/m.test(d)) bad(`${at}description: no H1 headings`);
    if (/!\[|<(img|video|iframe|audio)\b/i.test(d)) bad(`${at}description: no embedded media`);
    if (/^\s*\|.*\|\s*$/m.test(d)) bad(`${at}description: no tables`);
  };
  // The guides do not name these limits; the upload refuses more with "invalid_listing_media" and does not say which picture it means.
  const words = (l, at) => {
    for (const k of Object.keys(MANY)) for (const [i, e] of (l?.[k] ?? []).entries()) for (const [w, max] of Object.entries(MEDIA_WORDS)) {
      if (!isObject(e) || e[w] === undefined) continue;
      if (typeof e[w] !== "string" || !e[w].trim()) bad(`${at}.${k}[${i}].${w}: must be text`); else if (e[w].trim().length > max) bad(`${at}.${k}[${i}].${w}: ${e[w].trim().length} characters, the limit is ${max}`);
    }
  };
  text(a, ""); words(a.listing, "listing");
  for (const [lang, l] of Object.entries(isObject(a.listingLocalizations) ? a.listingLocalizations : {})) words(l?.listing, `listingLocalizations.${lang}.listing`);

  if (!/^[A-Za-z0-9._-]{1,128}$/.test(a.name ?? "")) bad("name: 1 to 128 letters, digits, dots, underscores or hyphens");
  // An upload may carry "1.0.0-beta", but the call that releases a tested version takes nothing except three plain numbers.
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(a.version ?? "")) bad("version: three plain numbers such as 1.0.0, or it could never be released");
  if (!["PUBLIC", "UNLISTED", "PRIVATE"].includes(a.visibility)) bad("visibility: PUBLIC, UNLISTED or PRIVATE");
  else if (a.visibility !== "PRIVATE") notes.push(`visibility is ${a.visibility}: other people will be able to open this version`);
  // A release takes the tested private version as it is, with its texts. These words would then greet every player.
  for (const [at, l] of [["", a], ...Object.entries(a.listingLocalizations ?? {}).map(([lang, l]) => [`listingLocalizations.${lang}.`, l])])
    if (/\bpriv(ate\b|é)|\btest\b/i.test(l?.releaseNotes ?? "")) notes.push(`${at}releaseNotes: "${l.releaseNotes}" speaks of a private test, and a release takes these words along`);
  if (a.license !== undefined && !["CLOSED", "PLAYDROP", "MIT"].includes(a.license)) bad("license: CLOSED, PLAYDROP or MIT");
  if (a.sourceRepository !== undefined) {
    if (!/^https:\/\/[^\s]+$/.test(a.sourceRepository)) bad("sourceRepository: must be an https address");
    else notes.push(`sourceRepository: check by hand that ${a.sourceRepository} is public`);
  }
  if (a.color !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(a.color)) bad("color: must be #RRGGBB");
  if (a.authMode !== undefined && !["REQUIRED", "OPTIONAL", "NONE"].includes(a.authMode)) bad("authMode: REQUIRED, OPTIONAL or NONE");

  const tags = a.tags ?? [], known = (t) => TAGS[String(t).split("/")[0]]?.has(String(t).split("/")[1]);
  if (tags.length > 20) bad(`tags: ${tags.length}, the limit is 20`);
  if (new Set(tags).size !== tags.length) bad("tags: each may appear once");
  for (const t of tags) if (!known(t)) bad(`tags: ${t} is not in the public list`);
  for (const [k, t] of Object.entries(a.design ?? {})) if (!DESIGN[k]) bad(`design.${k}: unknown aspect`); else if (!DESIGN[k].includes(String(t).split("/")[0]) || !known(t)) bad(`design.${k}: ${t} is not allowed here`);
  if (!tags.some((t) => t.startsWith("game-genre/")) && !a.design?.genre) bad("tags: a genre is required");
  if (tags.some((t) => t.startsWith("game-subgenre/")) && !tags.some((t) => t.startsWith("game-genre/"))) bad("tags: a subgenre needs its broad genre too");

  const types = a.types ?? [];
  if (!types.length || types.some((t) => !["solo", "online", "party"].includes(t)) || new Set(types).size !== types.length) bad("types: any of solo, online, party");
  if (a.party && !types.includes("party")) bad("party: needs the party type");
  if (a.party?.online && (!types.includes("online") || a.party.online.some((n) => !(n >= 1 && n <= 4)))) bad("party.online: needs online, and sizes up to 4");
  if ((a.roomVoice || a.async?.friend) && !types.includes("online")) bad("roomVoice and async.friend need online");
  if (types.includes("online") && !a.server) notes.push("types holds online but no server is declared");
  if (!["off", "optional", "required"].includes(a.controller?.support)) bad("controller.support: off, optional or required");
  if (a.controller?.support !== "off" && !["any", "simpler", "standard"].includes(a.controller?.type)) bad("controller.type: any, simpler or standard");
  const surfaces = a.surfaceTargets, key = { DESKTOP: "desktop", MOBILE_LANDSCAPE: "mobileLandscape", MOBILE_PORTRAIT: "mobilePortrait" };
  if (!isObject(surfaces) || Object.keys(surfaces).some((k) => !Object.values(key).includes(k)) || !Object.values(surfaces).includes(true)) bad("surfaceTargets: desktop, mobileLandscape and mobilePortrait, at least one true");
  else if (a.primarySurface !== undefined && surfaces[key[a.primarySurface]] !== true) bad("primarySurface: must be one of the supported surfaces");

  if (a.sourceLocale !== undefined && !LANGUAGES.has(a.sourceLocale)) bad(`sourceLocale: ${a.sourceLocale} is not a PlayDrop language`);
  if (a.listingLocalizations !== undefined && !isObject(a.listingLocalizations)) bad("listingLocalizations: an object with one entry for each language");
  for (const [lang, l] of Object.entries(a.listingLocalizations ?? {})) {
    if (!LANGUAGES.has(lang) || lang === a.sourceLocale) bad(`listingLocalizations.${lang}: not a translation language`);
    for (const k of Object.keys(l)) if (!TEXT_FIELDS.includes(k) && k !== "listing") bad(`listingLocalizations.${lang}.${k}: unknown field`);
    text(l, `listingLocalizations.${lang}.`);
  }
  const keys = [];
  for (const [i, g] of (a.achievements ?? []).entries()) {
    const at = `achievements[${i}] ${g.key}`;
    if (!/^[a-z][a-z0-9_.-]{2,63}$/.test(g.key ?? "")) bad(`${at}: key must be 3 to 64 lowercase characters`);
    keys.push(g.key);
    for (const k of Object.keys(g)) if (!["key", "displayName", "description", "kind", "maxProgress", "icon", "hidden", "status"].includes(k)) bad(`${at}: unknown field ${k}`);
    if (!g.displayName || !g.description) bad(`${at}: needs a name and a description`);
    if (g.kind === "INCREMENTAL" ? !(Number.isInteger(g.maxProgress) && g.maxProgress > 0) : g.kind !== "STANDARD" || g.maxProgress !== undefined) bad(`${at}: STANDARD, or INCREMENTAL with a whole maxProgress`);
    if (!g.icon) bad(`${at}: needs an icon`);
  }
  if (new Set(keys).size !== keys.length) bad("achievements: each key may appear once");
  for (const c of claims(a)) {
    if (!safePath(c.path)) bad(`${c.at}: ${c.path} is not a plain relative path`);
    else if (!c.types.includes(extname(c.path).slice(1).toLowerCase())) bad(`${c.at}: must be ${c.types.join(" or ")}`);
  }
  if (a.server) {
    const rooms = a.server.rooms;
    if (!safePath(a.server.entry) || !/\.m?js$/.test(a.server.entry)) bad("server.entry: must be a plain relative path to the built .mjs or .js file");
    if (!Array.isArray(rooms) || rooms.length < 1 || rooms.length > 2 || rooms.some((r) => !/^[a-z][a-z0-9_-]*$/.test(r))) bad("server.rooms: one or two lowercase names");
  }
  if (!safePath(a.file)) bad("file: must name the start page, such as index.html");
  return { errors, notes };
}
export const safePath = (p) => typeof p === "string" && p !== "" && !p.startsWith("/") && !/[\\:\0]/.test(p) && p.split("/").every((s) => s !== "" && s !== "." && s !== "..");

/** Every file below a folder, as { path, full }. Links are reported and never followed. */
function walk(root, errors, skip = () => false) {
  const out = [];
  const go = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name), path = relative(root, full).split(sep).join("/"), stat = lstatSync(full);
      if (skip(full) || name === ".DS_Store") continue;
      if (stat.isSymbolicLink()) errors.push(`${path}: links are refused`);
      else if (stat.isDirectory()) go(full);
      else out.push({ path, full });
    }
  };
  if (existsSync(root)) go(root);
  return out;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Checks the content behind an extension: a renamed file is refused later, when it is more work to find out. */
function looksWrong(path, bytes) {
  const type = extname(path).toLowerCase();
  if (type === ".png") return bytes.subarray(0, 8).equals(PNG) ? null : "is not a PNG";
  if (type === ".jpg" || type === ".jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 ? null : "is not a JPEG";
  if (type === ".mp4") return bytes.subarray(4, 8).toString("latin1") === "ftyp" ? null : "is not an MP4";
  return null;
}
/** False when the index of a film lies behind its pictures: a browser then loads all of it before the first one is seen. */
function startsAtOnce(b) {
  for (let at = 0; at + 8 <= b.length;) {
    const kind = b.toString("latin1", at + 4, at + 8), size = b.readUInt32BE(at);
    if (kind === "moov") return true;
    if (kind === "mdat" || size < 8) return false;
    at += size;
  }
  return false;
}
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];

/** Checks the finished list of files, given as { path, bytes }. */
export function checkFiles(files, app) {
  const errors = [], notes = [], bad = (m) => errors.push(m), seen = new Set(), folders = new Set();
  let total = 0;
  for (const { path, bytes } of files) {
    if (!safePath(path)) bad(`${path}: not a plain relative path`);
    if (seen.has(path.toLowerCase())) bad(`${path}: appears twice`);
    seen.add(path.toLowerCase());
    for (let d = dirname(path); d !== "."; d = dirname(d)) folders.add(d);
    total += bytes.length;
    if (!bytes.length) bad(`${path}: empty files are refused`);
    if (bytes.length > LIMITS.file) bad(`${path}: ${mib(bytes.length)}, the limit for one file is 50 MiB`);
    if (path !== "catalogue.json" && path.endsWith("catalogue.json")) bad(`${path}: a second catalogue.json is refused`);
    if (/(^|\/)node_modules\//.test(path) || /(^|\/)\.env/.test(path)) bad(`${path}: must not be in a package`);
    if (path.endsWith(".map")) bad(`${path}: source maps stay out`);
    if (/(^|\/)\.[^/]+$/.test(path)) bad(`${path}: hidden file`);
    const wrong = looksWrong(path, bytes);
    if (wrong) bad(`${path}: ${wrong}`);
  }
  const entries = files.length + folders.size;
  if (entries > LIMITS.entries) bad(`${entries} files and folders, the limit is ${LIMITS.entries}`);
  if (total > LIMITS.total) bad(`${mib(total)} unpacked, the limit is 200 MiB`);

  const has = new Map(files.map((f) => [f.path, f.bytes])), claimed = new Set(claims(app).map((c) => c.path));
  if (!has.has(app.file)) bad(`${app.file}: the start page is missing`);
  for (const c of claims(app)) if (!has.has(c.path)) bad(`${c.path}: missing, named by ${c.at}`);
  for (const f of files) if (/^(listing|achievements)\//.test(f.path) && !claimed.has(f.path)) bad(`${f.path}: nothing in catalogue.json names it`);
  for (const c of claims(app)) {
    const b = has.get(c.path);
    if (b && c.path.endsWith(".mp4") && !looksWrong(c.path, b)) {
      if (!startsAtOnce(b)) notes.push(`${c.path}: plays only after all of it is loaded; ffmpeg -c copy -movflags +faststart repairs that`);
      if (b.length > WEIGHTS.film) notes.push(`${c.path}: ${mib(b.length)}, heavier than our ${mib(WEIGHTS.film)}`);
    }
    if (!b || !c.path.endsWith(".png") || looksWrong(c.path, b) || b.length < 24) continue;
    const [w, h] = pngSize(b), square = /icon$/.test(c.at), tall = /Portrait/.test(c.at);
    if (square ? w !== h : tall ? h <= w : w <= h) notes.push(`${c.path}: ${w} x ${h} does not suit ${c.at}`);
    const most = square ? WEIGHTS.icon : WEIGHTS.picture;
    if (b.length > most) bad(`${c.path}: ${mib(b.length)}, the maximum image size is ${mib(most)}`);
  }
  if (app.server) {
    const code = has.get(app.server.entry);
    if (!code) bad(`${app.server.entry}: the server bundle is missing, run node server/build.mjs`);
    else {
      if (code.length > LIMITS.server) bad(`${app.server.entry}: ${mib(code.length)}, the limit is 2 MiB`);
      const text = code.toString("utf8");
      for (const room of app.server.rooms) if (!new RegExp(`rooms\\s*=\\s*\\{[^}]*\\b${room}\\b`).test(text)) notes.push(`server room "${room}" was not found in the bundle, check the name`);
    }
  }
  const page = has.get(app.file)?.toString("utf8") ?? "";
  for (const [, url] of page.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^(data:|#)/.test(url)) continue;
    if (/^(https?:)?\/\//.test(url)) notes.push(`${app.file} loads ${url} from another server`);
    else if (url.startsWith("/")) bad(`${app.file}: ${url} must be relative, the game does not run at the root of a site`);
    else if (!has.has(url.replace(/^\.\//, "").split(/[?#]/)[0])) bad(`${app.file}: ${url} is missing`);
  }
  return { errors, notes, entries, total };
}
const mib = (n) => `${(n / MIB).toFixed(2)} MiB`;

/** Drops art that does not exist yet. An achievement without an icon cannot be declared at all. */
export function withoutMissing(app, exists) {
  const a = structuredClone(app), dropped = [];
  const keep = (path, at) => { const ok = exists(path); if (!ok) dropped.push(`${at} (${path})`); return ok; };
  const listing = (l, at) => {
    for (const k of Object.keys(ONE)) if (l[k] && !keep(l[k], `${at}.${k}`)) delete l[k];
    for (const k of Object.keys(MANY)) if (l[k]) { l[k] = l[k].filter((e) => keep(pathOf(e), `${at}.${k}`)); if (!l[k].length) delete l[k]; }
  };
  if (a.listing) { listing(a.listing, "listing"); if (!Object.keys(a.listing).length) delete a.listing; }
  for (const [lang, l] of Object.entries(a.listingLocalizations ?? {})) if (l.listing) { listing(l.listing, `${lang}.listing`); if (!Object.keys(l.listing).length) delete l.listing; }
  if (a.achievements) { a.achievements = a.achievements.filter((g) => keep(g.icon, `achievement ${g.key}`)); if (!a.achievements.length) delete a.achievements; }
  return { app: a, dropped };
}

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** An ordinary ZIP: one volume, no encryption, no ZIP64, fixed dates, so equal input gives an equal archive. */
export function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const { path, bytes } of files) {
    const name = Buffer.from(path, "utf8"), small = deflateRawSync(bytes, { level: 9 }), packed = small.length < bytes.length, body = packed ? small : bytes;
    const head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(packed ? 8 : 0, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x5c21, 12); head.writeUInt32LE(crc32(bytes), 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(bytes.length, 22); head.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42);
    parts.push(head, name, body); index.push(entry, name);
    at += head.length + name.length + body.length;
  }
  const size = index.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}

const MARKER = ".made-by-package-tool", TOOL = "opencraft-evolution package";
/** What an earlier run wrote to `out` and the next one may clear, or the reason why this folder must not be used. */
function clearable(out, names, homes) {
  const no = (why) => ({ error: `--out ${out}: ${why}. Nothing in it was touched` });
  if (homes.some((d) => d === out || d.startsWith(out.endsWith(sep) ? out : out + sep))) return no("the project or its build is in there, choose a folder of its own");
  const stat = lstatSync(out, { throwIfNoEntry: false });
  if (!stat) return { made: [] };
  if (!stat.isDirectory()) return no("this is a file or a link, not a folder");
  const there = readdirSync(out).filter((n) => n !== ".DS_Store");
  if (!there.length) return { made: [] };
  let mark = null;
  try { if (lstatSync(join(out, MARKER)).isFile()) mark = JSON.parse(readFileSync(join(out, MARKER), "utf8")); } catch { /* no mark, or not ours */ }
  if (mark?.tool !== TOOL || !Array.isArray(mark.made) || !mark.made.every((n) => typeof n === "string" && /^(files|[\w.+-]+\.play)$/.test(n))) return no("not empty, and not made by this tool. Choose another folder, or empty this one yourself");
  const foreign = names.find((n) => there.includes(n) && !mark.made.includes(n));
  return foreign ? no(`"${foreign}" in it was not made by this tool`) : { made: mark.made };
}

/** Each cut has its own action, running time and translated description. */
function includeTrailers(app, errors, wide, tall) {
  const captions = JSON.parse(readFileSync(new URL("./listing/trailer.json", import.meta.url), "utf8"));
  const short = JSON.parse(readFileSync(new URL("./listing/trailer-portrait.json", import.meta.url), "utf8"));
  const source = app.sourceLocale ?? "en";
  const path = captions[source]?.path;
  if (!safePath(path) || !/^listing\/videos\/[\w-]+\.mp4$/.test(path)) {
    errors.push("trailer: expected an mp4 in listing/videos");
    return [];
  }
  const portrait = path.replace(/\.mp4$/, "-portrait.mp4");
  for (const [lang, info] of Object.entries({ ...app.listingLocalizations, [source]: app })) {
    const record = captions[lang];
    if (!info.listing || record?.path !== path || !record.title?.trim() || !record.alt?.trim()) {
      errors.push(`trailer: missing or inconsistent listing for ${lang}`);
      continue;
    }
    if (wide) info.listing.videosLandscape = [record];
    if (tall) {
      const { title, alt } = short[lang] ?? {};
      if (!title?.trim() || !alt?.trim()) errors.push(`portrait trailer: missing listing for ${lang}`);
      else info.listing.videosPortrait = [{ path: portrait, title, alt }];
    }
  }
  return [[path, wide], [portrait, tall]].filter(([, file]) => file);
}

/** Collects, checks and writes the package. Writes nothing when there is an error. */
export function makePackage({ root, dist, out, draft = false, publicRelease = false, trailer, trailerPortrait }) {
  const errors = [], notes = [];
  const catalogue = JSON.parse(readFileSync(join(root, "catalogue.json"), "utf8"));
  if (draft && publicRelease) errors.push("a draft cannot be public");
  const source = catalogue.apps?.[0];
  if (source && publicRelease) source.visibility = "PUBLIC";
  else if (source && source.visibility !== "PRIVATE") errors.push("the source catalogue must be private until --public is requested");
  const movies = source && (trailer || trailerPortrait) ? includeTrailers(source, errors, trailer, trailerPortrait) : [];
  const first = checkCatalogue(catalogue);
  errors.push(...first.errors); notes.push(...first.notes);
  let app = catalogue.apps?.[0] ?? {};
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (pkg.version !== app.version) errors.push(`version: catalogue.json says ${app.version}, package.json says ${pkg.version}`);

  const files = new Map(), add = (path, full) => { if (files.has(path)) errors.push(`${path}: comes from two places`); files.set(path, readFileSync(full)); };
  if (!existsSync(join(dist, "index.html"))) errors.push(`${dist}: no build found, run npm run build first`);
  for (const f of walk(dist, errors, (full) => resolve(full) === resolve(out))) add(f.path, f.full);
  const ignored = new Set([resolve(out), resolve(root, "listing/videos")]);
  for (const folder of ["listing", "achievements"]) for (const f of walk(join(root, folder), errors, (full) => ignored.has(resolve(full)))) add(`${folder}/${f.path}`, f.full);
  for (const [movie, file] of movies) {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > LIMITS.file) errors.push(`${movie}: supply an ordinary file of at most 50 MiB`);
    else add(movie, file);
  }
  if (movies.length === 2) {
    const [wide, tall] = movies.map(([name]) => files.get(name));
    if (wide && tall && wide.equals(tall)) errors.push("trailer: use different films for the landscape and portrait slots");
  }
  if (app.server) {
    const built = join(root, "server/dist/index.mjs");
    if (existsSync(built)) add(app.server.entry, built);
    // A server older than its sources would run other rules than the page.
    const old = existsSync(built) && existsSync(join(root, "server/index.ts")) ? staleServer(root) : null;
    if (old) errors.push(old);
  }

  let dropped = [];
  if (draft) {
    ({ app, dropped } = withoutMissing(app, (p) => files.has(p)));
    for (const d of dropped) notes.push(`left out, no file yet: ${d}`);
  }
  files.set("catalogue.json", Buffer.from(`${JSON.stringify({ apps: [app] }, null, 2)}\n`));
  const list = [...files].map(([path, bytes]) => ({ path, bytes })).sort((a, b) => (b.path === "catalogue.json") - (a.path === "catalogue.json") || (a.path < b.path ? -1 : 1));
  const second = checkFiles(list, app);
  errors.push(...second.errors); notes.push(...second.notes);

  const name = `${app.name}-${app.version}${app.visibility === "PUBLIC" ? "-public" : ""}`, report = { errors, notes, dropped, entries: second.entries, total: second.total, name, archive: null, files: list };
  const names = ["files", `${name}.play`], { made, error } = clearable(resolve(out), names, [resolve(root), resolve(dist)]);
  if (error) errors.push(error);
  if (errors.length) return report;
  mkdirSync(out, { recursive: true });
  // First the note, so that a run that is cut short can be cleared as well.
  writeFileSync(join(out, MARKER), `${JSON.stringify({ tool: TOOL, made: [...new Set([...made, ...names])] })}\n`);
  for (const n of made) rmSync(join(out, n), { recursive: true, force: true });
  for (const f of list) { const to = join(out, "files", f.path); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, f.bytes); }
  const packed = zip(list), archive = join(out, `${name}.play`);
  writeFileSync(archive, packed);
  if (packed.length > LIMITS.chat) notes.push(`${mib(packed.length)} packed: above the 20 MiB that a chat app may hand over as one archive`);
  return { ...report, archive, packed: packed.length };
}
const CONTENT = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", txt: "text/plain", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", glb: "model/gltf-binary", mp4: "video/mp4", wasm: "application/wasm" };
/** What an upload call needs to know about each file. Computed here so that nobody has to do it by hand. `app` is the name of the game. */
export const plan = (files, app) => files.filter((f) => f.path !== "catalogue.json").map(({ path, bytes }) => ({
  path, contentType: CONTENT[extname(path).slice(1).toLowerCase()] ?? "application/octet-stream", sizeBytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"), md5Base64: createHash("md5").update(bytes).digest("base64"),
  ...(path.startsWith("listing/") ? { role: "LISTING", app } : {}),
}));

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), args = process.argv.slice(2);
  const stop = (why) => { console.error(`${why}\nNothing was written.`); process.exit(1); };
  const folders = {};
  for (let i = 0; i < args.length; i++) {
    if (["--draft", "--public", "--plan"].includes(args[i])) continue;
    if (!["--dist", "--out", "--trailer", "--trailer-portrait"].includes(args[i])) stop(`${args[i]}: not known. There are --draft, --public, --trailer <file>, --trailer-portrait <file>, --plan, --dist <folder> and --out <folder>`);
    const folder = args[i + 1];
    if (!folder || folder.startsWith("-")) stop(`${args[i]}: the name of a ${args[i].startsWith("--trailer") ? "file" : "folder"} is missing`);
    folders[args[i++]] = resolve(folder);
  }
  const dist = folders["--dist"] ?? join(root, "dist"), out = folders["--out"] ?? join(dist, "package");
  const r = makePackage({ root, dist, out, draft: args.includes("--draft"), publicRelease: args.includes("--public"), trailer: folders["--trailer"], trailerPortrait: folders["--trailer-portrait"] }), planned = args.includes("--plan"), say = planned ? console.error : console.log;
  for (const n of r.notes) say(`note   ${n}`);
  for (const e of r.errors) console.error(`error  ${e}`);
  say(`${r.files.length} files, ${r.entries} entries of ${LIMITS.entries}, ${mib(r.total)} of 200 MiB`);
  if (r.errors.length) { console.error(`Nothing was written: ${r.errors.length} problem(s).`); process.exitCode = 1; }
  else {
    if (planned) {
      const catalogue = JSON.parse(r.files.find((f) => f.path === "catalogue.json").bytes.toString("utf8"));
      console.log(JSON.stringify({ catalogue, files: plan(r.files, catalogue.apps[0].name) }, null, 2));
    }
    say(`${r.archive}  ${mib(r.packed)}${r.dropped.length ? `  DRAFT without ${r.dropped.length} pictures` : ""}\nNothing was uploaded.`);
  }
}

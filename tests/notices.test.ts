import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import CREDITS from "../src/content/credits.json";
// @ts-expect-error a plain script without types
import { libraryOf, notices, noticesFor, plain } from "../tools/notices.mjs";

describe("notices of the libraries in the game", () => {
  it("knows a library from our own code", () => {
    expect(libraryOf("/a/node_modules/three/build/three.tsl.js")).toBe("/a/node_modules/three");
    expect(libraryOf("\0/a/node_modules/@colyseus/sdk/build/index.mjs?commonjs")).toBe("/a/node_modules/@colyseus/sdk");
    expect(libraryOf("/a/node_modules/x/node_modules/y/i.js")).toBe("/a/node_modules/x/node_modules/y");
    expect(libraryOf("/a/src/main.ts")).toBeNull();
    expect(libraryOf("/a/vendor/avatar-kit/index.mjs")).toBe("/a/vendor/avatar-kit");
  });
  it("carries the copyright line of three.js", () => {
    const text = noticesFor([resolve("node_modules/three")]);
    expect(text).toContain("three 0.183.2 (MIT)");
    expect(text).toMatch(/Copyright © 2010-\d{4} three\.js authors/);
    expect(text).toContain("Permission is hereby granted");
  });
  it("ships the MIT text and scope of the animation subset", () => {
    const text = noticesFor([resolve("vendor/avatar-kit")]);
    expect(text).toContain("@playdrop/avatar-kit 0.4.0 (MIT)");
    expect(text).toContain("Copyright (c) 2026 PlayDrop");
    expect(text).toContain("Permission is hereby granted");
    expect(text).toContain("limited to the bundled subset");
  });
  it("carries the license of what lies borrowed in a folder of ours", () => {
    const folder = libraryOf(resolve("src/actors/beasts/kit/rig.ts?used")); expect(folder).toBe(resolve("src/actors/beasts/kit"));
    expect(libraryOf(resolve("src/actors/beasts/beast.ts"))).toBeNull();
    const text = noticesFor([folder]);
    expect(text).toContain("PlayDrop, for src/actors/beasts/kit (MIT)"); expect(text).toContain("Copyright (c) 2026 PlayDrop"); expect(text).toContain("Permission is hereby granted");
  });
});

describe("credits of what is no library", () => {
  /** What the build really writes, from a bundle with nothing of others in it. */
  const file = (() => { let source = ""; notices().main.generateBundle.call({ emitFile: (f: { fileName: string; source: string }) => { expect(f.fileName).toBe("third-party-notices.txt"); source = f.source; } }, {}, {}); return source; })();
  const list = readFileSync("docs/CREDITS.md", "utf8"), rows = list.split("\n").filter((l) => /^\|(?! ---)/.test(l)), links = (text: string) => [...text.matchAll(/https?:\/\/[^\s)]+/g)].map((m) => m[0]);
  it("carry every row of docs/CREDITS.md into the package, with its addresses", () => {
    expect(rows.length).toBeGreaterThan(25);
    for (const row of rows) for (const cell of plain(`| x |\n| --- |\n| ${row.split("|").slice(1, -1).join(" ")} |`).replace(/^\* x: /, "").split(/\s{2,}/)) expect(file, cell).toContain(cell);
    for (const url of links(list)) expect(file).toContain(url);
  });
  it("name every maker whose license asks for it, and give the Apache license in full", () => {
    for (const maker of ["Elvaerwyn", "Mindfront", "HUTUBS", "Fabian Brinkmann", "MakeHuman", "SOMA-X", "NVIDIA CORPORATION", "GNM v3", "Google LLC", "Dan Ulrich", "PlayDrop"]) expect(file).toContain(maker);
    expect(file).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION"); expect(file).toContain("END OF TERMS AND CONDITIONS");
  });
  it("stand on the page of the game as well: whoever asks to be named is named there, with work, license and what was changed", () => {
    const page = JSON.stringify(CREDITS), asks = rows.filter((r) => /CC-BY|Apache/.test(r) && !r.includes("MongoDB")); expect(asks.length).toBeGreaterThan(3);
    for (const url of asks.flatMap(links)) expect(page, url).toContain(url);
    for (const c of CREDITS) {
      expect(c.what.en && c.what.fr && c.by, c.from).toBeTruthy();
      if (/CC-BY|Apache/.test(c.license)) { expect(c.terms).toMatch(/^https:/); expect(c.changed?.en && c.changed.fr, c.from).toBeTruthy(); }
    }
  });
  it("are named in the store, where the MIT license is promised for our own code only", () => {
    const app = JSON.parse(readFileSync("catalogue.json", "utf8")).apps[0];
    for (const text of [app.description, app.listingLocalizations.fr.description]) for (const maker of ["Elvaerwyn", "Mindfront", "HUTUBS", "SOMA-X", "GNM", "CC-BY", "Apache 2.0"]) expect(text).toContain(maker);
    expect(app.description).toContain("Our own code is open under the MIT license"); expect(app.listingLocalizations.fr.description).toContain("Notre code est ouvert, sous licence MIT");
  });
});

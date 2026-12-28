/** The brightness targets of tools/views/measure.mjs: snow may be white, a clear night with a lit Waylamp has a range of its own. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tool = resolve(__dirname, "../../tools/views/measure.mjs");
let dir = "";

/** A small even picture of one grey. */
function png(grey: number): Buffer {
  const chunk = (type: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(4), tail = Buffer.alloc(4), data = Buffer.concat([Buffer.from(type, "latin1"), body]);
    head.writeUInt32BE(body.length); tail.writeUInt32BE(crc32(data) >>> 0);
    return Buffer.concat([head, data, tail]);
  };
  const size = Buffer.alloc(13); size.writeUInt32BE(4, 0); size.writeUInt32BE(4, 4); size.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(12, grey)]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", size), chunk("IDAT", deflateSync(Buffer.concat([row, row, row, row]))), chunk("IEND", Buffer.alloc(0))]);
}

/** Writes one picture per grey into a view's folder and returns what the tool says about it. */
function measured(view: string, time: string, greys: readonly number[], query = ""): { target: number[] | null; wrong: string[] } {
  const folder = join(dir, `${view}-${time}-${greys.join("-")}`, view), styles = ["pixel", "voxel", "toon", "real"];
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "report.json"), JSON.stringify(greys.map((_, i) => ({ file: `${styles[i]}-t${time}.png`, time: Number(time), url: `http://127.0.0.1/?a=1${query}` }))));
  greys.forEach((g, i) => writeFileSync(join(folder, `${styles[i]}-t${time}.png`), png(g)));
  const env = { ...process.env }; delete env.NODE_USE_SYSTEM_CA;
  return JSON.parse(execFileSync(process.execPath, [tool, resolve(folder, ".."), "--json"], { env, encoding: "utf8" }))[0];
}

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "oce-measure-")); });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

describe("brightness targets", () => {
  it("lets snow at noon reach 180, and no other land", () => {
    expect(measured("snowy_peaks", "0.25", [178, 172, 168, 150]).wrong).toEqual([]);
    expect(measured("snowy_peaks", "0.25", [186, 172]).wrong).toEqual(["pixel too bright"]);
    expect(measured("swamp", "0.25", [178, 160]).wrong).toEqual(["pixel too bright"]);
  });
  it("wants 45 to 58 of a clear night around a lit Waylamp", () => {
    const night = measured("waylamp_lit", "0.75", [50, 58, 45, 78]);
    expect(night.target).toEqual([45, 58]);
    expect(night.wrong).toContain("real too bright");
    expect(measured("waylamp_lit", "0.75", [44, 50]).wrong).toEqual(["pixel too dark"]);
    // No lamp in it, no target.
    expect(measured("plains", "0.75", [30, 32]).target).toBeNull();
  });
  it("keeps the other targets", () => {
    expect(measured("camp_lit", "0.75", [30, 32], "&play=journey").target).toEqual([25, 45]);
    expect(measured("caves", "0.25", [30, 32]).target).toEqual([28, 60]);
    expect(measured("plains", "0.25", [120, 60]).wrong).toEqual(["voxel too dark", "styles too far apart"]);
  });
});

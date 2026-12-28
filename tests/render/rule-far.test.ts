/** Far land on a clear day: one rule for how much of a tower or a giant tree is left before the land ends, on phones and desktops, in every style. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { HAZE_MOST, airShareAt, landEndAt } from "../../src/render/core/hush";
import { profileFor } from "../../src/render/core/quality";

const styles = resolve(__dirname, "../../src/render/styles"), read = (file: string): string => readFileSync(resolve(styles, file), "utf8").replace(/\/\/.*$/gm, "");
const TIERS = (["low", "medium", "high"] as const).flatMap((t) => [profileFor(t, true), profileFor(t, false)]);

describe("landmarks at the end of sight", () => {
  it("keep more than half of themselves until the land ends, however thick a style lays its haze", () => {
    expect(HAZE_MOST).toBeLessThan(0.5);
    for (const { viewDistance: reach } of TIERS) for (let d = 0; d <= reach * 0.8; d += 2) for (const own of [0, 0.5, 1]) expect(airShareAt(d, own, 0, reach), `${d} of ${reach} m, own ${own}`).toBeLessThanOrEqual(HAZE_MOST + 1e-9);
  });
  it("go as one piece: as far as the crown stands over the root, both are equally faded", () => {
    // A tree of 26 blocks, 60 m away: its crown is 5 m further from the eye than its root, but not over the ground.
    const reach = 72, root = airShareAt(60, 0.8, 0, reach, 0, 60), crown = airShareAt(Math.hypot(60, 26), 0.8, 0, reach, 0, 60);
    expect(crown).toBeCloseTo(root, 10);
    expect(airShareAt(Math.hypot(60, 26), 0.8, 0, reach), "measured to the eye it would be thinner").toBeGreaterThan(root + 0.2);
  });
  it("are gone before land is taken away or comes in", () => {
    // Land is drawn while its nearest edge is closer than four metres to the view distance, see core/terrain.ts.
    for (const { viewDistance: reach } of TIERS) { expect(landEndAt(reach - 4, reach), `${reach} m`).toBeGreaterThan(0.94); for (const own of [0, 1]) expect(airShareAt(reach * 0.95, own, 0, reach)).toBeCloseTo(1, 10); }
  });
  it("grow fainter with every step away and never clearer", () => {
    for (const { viewDistance: reach } of TIERS) { let last = 0; for (let d = 0; d <= reach; d += 1) { const now = airShareAt(d, d / reach, 0, reach); expect(now).toBeGreaterThanOrEqual(last - 1e-9); last = now; } }
  });
  it("show no cloud through them before that end, in any style", () => {
    // The finished sky with its clouds stands in the air by `skyShows`: not at all while haze is all there is.
    // Pixel lays its haze in the bare tone of the sky, which has no clouds in it at all.
    expect(read("pixel/light.ts")).toMatch(/air = mix\(caveAir\(n\)[^,]*, skyTone\(n, dir\), skyBehind\(sky\)\)/);
    expect(read("voxel/shade.ts")).toMatch(/texture\(behind, screenUV\)\.level\(0\)\.rgb, skyShows\(n, air, ground\)\)/);
    expect(read("toon/light.ts")).toMatch(/this\.backdrop\(dir, true\), shows\)/);
    // Toon darkens the sky behind far things a little, so that they stand out. Under the Hush that has to end, or ghosts of towers stay.
    expect(read("toon/light.ts")).toMatch(/deeper = mix\(float\(0\.86\), float\(1\), smoothstep\(0\.55, 0\.98, share\)\)/);
    expect(read("real/air.ts")).toMatch(/seen = end\.mul\(clearSky\(nodes\)\)/);
    for (const f of ["voxel/shade.ts", "toon/light.ts"]) expect(read(f), f).toMatch(/airShare\(n, d, own, lamp, ground, sky\)/);
    expect(read("pixel/light.ts")).toMatch(/airShare\(n, metres, ownHaze\(n, metres\), lampPeak\(block\), overGround\(n, world\), sky\)/);
  });
});

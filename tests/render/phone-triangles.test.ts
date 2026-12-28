/** What keeps a phone under 350 thousand triangles. Counted in play in the woods of Snowy Peaks; here the parts that decide it. */
import { describe, expect, it } from "vitest";
import { STYLES } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { DRIFTS } from "../../src/render/moments/air-life";
import { shapeGeometry } from "../../src/render/moments/shapes";

describe("a phone", () => {
  it("draws land no further than Real can pay for", () => {
    // Real at 68 blocks: up to 360k at medium and 379k at 72 blocks. At these: 344k and 348k; at 66 blocks 357k.
    expect(profileFor("medium", true).viewDistance).toBeLessThanOrEqual(64); expect(profileFor("high", true).viewDistance).toBeLessThanOrEqual(65);
  });
  it("spends little on what floats in the air, in every style", () => {
    for (const style of STYLES) {
      const parts = shapeGeometry(style).userData.parts as Record<number, { count: number }>;
      for (const [name, d] of Object.entries(DRIFTS)) {
        const triangles = ((parts[d.shape] ?? parts[0]).count / 3) * d.count * 0.4;      // phones thin the air to four tenths
        expect(triangles, `${name} in ${style}`).toBeLessThan(10000);
      }
    }
  });
});

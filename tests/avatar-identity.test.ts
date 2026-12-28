import { expect, it } from "vitest";
import { profileSkin, SKINS } from "../src/content/avatars";
import { avatarOf } from "../src/sim/maker";

it("uses only public PlayDrop skin ids and a small bounded cache for the two fallback builders", () => {
  for (const id of SKINS) {
    const skin = profileSkin(`asset:playdrop/${id}@r8`);
    expect(skin).toBe(id);
    expect(avatarOf(1, skin)).toEqual({ body: "builder", playdrop: id });
    expect(avatarOf(2, skin)).toEqual({ body: "second", playdrop: id });
    expect(avatarOf(3, skin)).toBe(avatarOf(1, skin));
  }
  for (const value of [null, "", 1, "asset:visitor/astro@r1", "https://example.org/rob", "asset:playdrop/unknown",
    "asset:playdrop/astro/../secret", "asset:playdrop/astro@r1?private", "asset:playdrop/__proto__", "asset:playdrop/astro@r" + "1".repeat(70)]) {
    expect(profileSkin(value)).toBeUndefined();
    expect(avatarOf(1, value as never)).toEqual({ body: "builder" });
  }
});

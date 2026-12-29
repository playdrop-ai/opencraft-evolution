import { expect, it } from "vitest";
import { accountSkin, profileSkin, SKINS } from "../src/content/avatars";
import { avatarOf, MAKER_ID } from "../src/sim/maker";

it("keeps a visitor’s identity across the local and remote views of a seat", () => {
  expect(avatarOf(MAKER_ID)).toEqual({ body: "builder", playdrop: "josh" });
  expect(avatarOf(2)).toEqual({ body: "second", playdrop: "nat" });
  expect(avatarOf(3)).toBe(avatarOf(1));
  expect(avatarOf(1, "nat").playdrop).toBe("nat");
  expect(avatarOf(2, "josh").playdrop).toBe("josh");
});

it("uses the selected PlayDrop skin ahead of either seat default", () => {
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
    expect(avatarOf(1, value as never)).toBe(avatarOf(1, "josh"));
    expect(avatarOf(2, value as never)).toBe(avatarOf(2, "nat"));
  }
});

it("keeps a default with its signed-in player on a change of seat", () => {
  for (const account of [53, 54]) {
    const chosen = accountSkin(undefined, account);
    expect(chosen).toBe(account === 53 ? "josh" : "nat");
    for (const seat of [1, 2, 11, 12]) expect(avatarOf(seat, chosen).playdrop).toBe(chosen);
    expect(accountSkin("astro", account)).toBe("astro");
  }
  expect(accountSkin(undefined, null)).toBe("josh");
});

/** Fit the selected PlayDrop characters through the game's real profile converter.
 * Load before freezing the clock. Nothing here replaces a model in the game or ships with it. */
import { LEVEL } from "../../../src/actors/people/cast.ts";
import { isSkin } from "../../../src/content/avatars.ts";
import { avatarOf } from "../../../src/sim/maker.ts";

export async function prepareProfiles(app, selection, looks) {
  if (!selection || !looks.length) return;
  const ids = [...new Set(Object.values(selection))];
  if (!ids.length || !ids.every(isSkin)) throw new Error("Each performer needs a supported PlayDrop skin");
  const url = new URL("/film-avatars/kit.mjs", location.href);
  const { createAvatarKit } = await import(/* @vite-ignore */ url.href);
  const assets = new URL("assets/", url).href;
  const kit = await createAvatarKit({ renderer: "webgl", assetBaseUrl: assets, packagedAssetBaseUrl: assets });
  await app.actors.ready(app.core.styles.active);
  const wardrobe = app.actors.people.wardrobe, { profiles, moves } = wardrobe;
  if (!moves) throw new Error("No animation rig for the cast");
  profiles.library = { load: async () => ({ createAvatarKit: async () => kit }) };
  const levels = looks.map((look) => LEVEL[look]);
  const need = levels.flatMap((level) => ids.map((id) => ({ id, level })));
  // Shared takes freeze the game clock before preparing each player.
  const { real } = window.__clock;
  const until = real.now() + 45_000;
  for (;;) {
    const missing = need.filter(({ id, level }) => !profiles.show(id, level, moves));
    if (!missing.length) break;
    if (real.now() > until) throw new Error("Could not fit the cast: " + missing.map(({ id, level }) => id + "/" + level).join(", "));
    await new Promise((done) => real.set(done, 20));
  }
  return {
    // The recorder changes from browser time to scene time after the load.
    retain() { for (const { id, level } of need) profiles.keep(id, level); },
    dress(actor, name) {
      if (actor.kind !== "maker") return actor;
      const skin = selection[name];
      if (!isSkin(skin)) throw new Error("Missing PlayDrop skin for " + name);
      for (const level of levels) if (!profiles.get(skin, level)) throw new Error("Lost " + skin + " at level " + level);
      return { ...actor, avatar: avatarOf(actor.id, skin) };
    },
  };
}

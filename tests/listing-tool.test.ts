/** The pictures of the store page are data in tools/listing. This looks at the data alone and opens no browser. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { readShot } from "../tools/film/lib/shot.mjs";
// @ts-expect-error a plain script without types
import { HEROES } from "../tools/listing/hero.mjs";
// @ts-expect-error a plain script without types
import { SCREENS, texts } from "../tools/listing/screens.mjs";

type Point = [number, number | null, number];
interface Person { at: Point; name?: string; unseen?: boolean; camera?: "eyes" | { path: Point[]; look: Point[] } }
interface Shot { seed: number; time: number; maker?: Person; players?: Person[]; camera?: "eyes" | { path: Point[]; look: Point[] }; ui?: boolean; creatures?: { kind: string; times?: number[]; route?: Point[] }[] }
interface Scene { file: string; size: [number, number]; look: string | string[]; eye?: string; frame: number; shot: Shot; why: string; text?: Record<"en" | "fr", { title: string; alt: string }>; tried: Record<string, Partial<Scene>> }
interface Listed { path: string; title: string; alt: string }
interface Listing { heroLandscape: string; heroPortrait: string; screenshotsLandscape: Listed[]; screenshotsPortrait: Listed[] }

const LOOKS = ["pixel", "voxel", "toon", "real"], SIZES = { landscape: [1920, 1080], portrait: [1080, 1920] };
const heroes = Object.entries(HEROES as Record<string, Scene>), screens = Object.entries(SCREENS as Record<string, Scene>), scenes = [...heroes, ...screens];
const app = JSON.parse(readFileSync(new URL("../catalogue.json", import.meta.url), "utf8")).apps[0] as { listing: Listing; listingLocalizations: { fr: { listing: Listing } } }, listing = app.listing;
const point = (p: Point | undefined) => { expect(p).toHaveLength(3); p!.forEach((v, i) => expect(i === 1 && v === null ? 0 : v).toSatisfy(Number.isFinite)); };
/** Everything that is drawn for a scene: the one that was chosen, and those that lost against it. */
const drawn = (scene: Scene): Scene[] => [scene, ...Object.values(scene.tried).map((other) => ({ ...scene, ...other }))];

describe("the pictures of the store page", () => {
  it.each(scenes)("%s names a place, a look, a size and a file", (name, scene) => {
    for (const { shot, look, eye, frame, why } of drawn(scene)) {
      expect(shot.seed).toSatisfy(Number.isInteger); expect(shot.time).toBeGreaterThanOrEqual(0); expect(shot.time).toBeLessThan(1);
      const people = shot.players ?? [shot.maker!], seen = people.filter((p) => !p.unseen), lens = shot.camera ?? people.find((p) => p.name === eye)?.camera;
      expect(seen.length).toBeGreaterThan(0); for (const p of people) point(p.at);
      // Through the maker's own eyes only with the interface on it, as one plays.
      if (typeof lens === "object") { point(lens.path[0]); point(lens.look[0]); } else expect([lens, shot.ui]).toEqual(["eyes", true]);
      for (const l of [look].flat()) expect(LOOKS).toContain(l);
      expect(frame).toSatisfy(Number.isInteger); expect(why.length).toBeGreaterThan(20);
      // The rig knows every word of it.
      expect(() => readShot(name, { frames: frame + 1, ...shot })).not.toThrow();
    }
    const way = name.split("-")[1] as keyof typeof SIZES;
    expect(scene.size).toEqual(SIZES[way]); expect(scene.file).toBe(`${name.startsWith("hero-") ? "" : "screenshots/"}${name}.png`);
  });
  it("are exactly the ones the catalogue lists, in the same order and with the same titles and alternative texts in both languages", () => {
    expect(heroes.map(([, s]) => `listing/${s.file}`)).toEqual([listing.heroLandscape, listing.heroPortrait]);
    const said = texts() as Record<"en" | "fr", Listing>;
    for (const [shown, language] of [[listing, "en"], [app.listingLocalizations.fr.listing, "fr"]] as const) for (const list of ["screenshotsLandscape", "screenshotsPortrait"] as const) expect(shown[list], language).toEqual(said[language][list]);
  });
  it("show all four looks: the large ones at once, the small ones in turn, each at another place", () => {
    for (const [, s] of heroes) expect(s.look).toEqual(LOOKS);
    expect(new Set(screens.map(([, s]) => s.look))).toEqual(new Set(LOOKS));
    expect(new Set(screens.map(([, s]) => JSON.stringify([s.shot.seed, (s.shot.maker ?? s.shot.players![0]).at.map((v) => Math.round((v ?? 0) / 16))]))).size).toBe(screens.length);
  });
  it.each(screens)("%s is described in both languages", (_name, { text }) => {
    for (const language of ["en", "fr"] as const) { const { title, alt } = text![language]; expect(title.length).toBeGreaterThan(8); expect(title.length).toBeLessThanOrEqual(60); expect(alt.length).toBeGreaterThan(60); expect(alt.length).toBeLessThanOrEqual(200); }
    expect(text!.fr.title).not.toBe(text!.en.title);
  });
  it("lets no Hushling fly faster than in the game", () => {
    for (const [, scene] of screens) for (const { shot } of drawn(scene)) for (const { kind, times, route } of shot.creatures ?? []) if (kind === "hushling") for (let i = 1; i < route!.length; i++) {
      expect(Math.hypot(...route![i].map((v, k) => v! - route![i - 1][k]!)) / (times![i] - times![i - 1])).toBeLessThanOrEqual(2.75);
    }
  });
});

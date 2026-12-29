/** The pictures of the store page are data in tools/listing. This looks at the data alone and opens no browser. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { readShot } from "../tools/film/lib/shot.mjs";
// @ts-expect-error a plain script without types
import { greeting } from "../tools/film/films/closeups.mjs";
// @ts-expect-error a plain script without types
import { HEROES } from "../tools/listing/hero.mjs";
// @ts-expect-error a plain script without types
import { SCREENS, texts } from "../tools/listing/screens.mjs";

type Point = [number, number | null, number];
interface Person { at: Point; name?: string; unseen?: boolean; camera?: "eyes" | { path: Point[]; look: Point[] } }
interface Shot { seed: number; time: number; hands?: string; maker?: Person; players?: Person[]; camera?: "eyes" | { path: Point[]; look: Point[] }; ui?: boolean; creatures?: { kind: string; times?: number[]; route?: Point[] }[] }
interface Scene { file: string; size: [number, number]; look: string | string[]; eye?: string; frame: number; shot: Shot; why: string; text?: Record<string, { title: string; alt: string }>; tried: Record<string, Partial<Scene>> }
interface Listed { path: string; title: string; alt: string }
interface Listing { heroLandscape: string; heroPortrait: string; screenshotsLandscape: Listed[]; screenshotsPortrait: Listed[] }

const LOOKS = ["pixel", "voxel", "toon", "real"], SIZES = { landscape: [1920, 1080], portrait: [1080, 1920] };
const heroes = Object.entries(HEROES as Record<string, Scene>), screens = Object.entries(SCREENS as Record<string, Scene>), scenes = [...heroes, ...screens];
const app = JSON.parse(readFileSync(new URL("../catalogue.json", import.meta.url), "utf8")).apps[0] as { listing: Listing; listingLocalizations: Record<string, { listing: Listing }> }, listing = app.listing;
it("frames the same pig in all four style previews and keeps the title pictures small", () => {
  const shot = greeting();
  expect(shot.creatures.filter((a: { kind: string }) => a.kind === "pig")).toHaveLength(1);
  let titleBytes = 0;
  for (const look of LOOKS) {
    expect(() => readShot("greeting-" + look, { ...shot, styles: [look], frames: 13 })).not.toThrow();
    const picture = (path: string) => readFileSync(new URL("../src/ui/previews/" + path + ".webp", import.meta.url));
    const full = picture(look), mini = picture("title/" + look);
    expect(mini.length).toBeLessThan(full.length);
    titleBytes += mini.length;
  }
  // These four pictures ship inline in the menu bundle.
  expect(titleBytes).toBeLessThan(64 * 1024);
});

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
  it("lists the same pictures, in the same order, with the right captions for every language", () => {
    expect(heroes.map(([, s]) => `listing/${s.file}`)).toEqual([listing.heroLandscape, listing.heroPortrait]);
    const said = texts() as Record<string, Listing>;
    for (const [language, edition] of Object.entries({ en: app, ...app.listingLocalizations })) {
      for (const list of ["screenshotsLandscape", "screenshotsPortrait"] as const) expect(edition.listing[list], language).toEqual(said[language][list]);
    }
  });
  it("shows the four looks, multiplayer and a range of locations in each orientation", () => {
    for (const [, s] of heroes) expect(s.look).toEqual(LOOKS);
    for (const way of ["landscape", "portrait"]) {
      const group = screens.filter(([name]) => name.endsWith(way)).map(([, s]) => s);
      expect(new Set(group.map((s) => s.look))).toEqual(new Set(LOOKS));
      expect(group.some((s) => (s.shot.players?.length ?? 0) >= 3)).toBe(true);
      expect(group.some((s) => s.shot.ui && s.shot.hands === (way === "portrait" ? "touch" : "keyboard"))).toBe(true);
      const sites = group.map(({ shot }) => [shot.seed, (shot.maker ?? shot.players![0]).at.map((v) => Math.round((v ?? 0) / 16))]);
      expect(new Set(sites.map((p) => JSON.stringify(p))).size).toBe(group.length);
    }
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

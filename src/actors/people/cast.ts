/** Who there is, and which file shows them in which look. */
import { isSkin, type Skin } from "../../content/avatars";
import { Profiles } from "./profile/profiles";
import type { StyleId } from "../../contract";
import { readBody } from "./file";
import { modelOf, type PersonModel } from "./model";
import { theKit, type Moves } from "./kit";

export const BODIES = ["player", "second", "zombie", "skeleton"] as const;
export type BodyId = (typeof BODIES)[number];
export type RenderBody = BodyId | Skin;
/** The character level of PlayDrop that belongs to each look. */
export const LEVEL: Record<StyleId, 1 | 3 | 4 | 5> = { pixel: 1, voxel: 3, toon: 4, real: 5 };
/**
 * Who everybody is, in every look. A change of look changes how a person is drawn and never who it is: skin, hair, upper
 * cloth and trousers keep these colours on all four levels. Colours as one sees them; tests/people-same.test.ts measures the
 * pictures of the files against them. Whoever makes a new body picks or paints one that fits its row.
 */
export const PEOPLE: Record<BodyId, { skin: string; hair: string | null; top: string | null; legs: string | null }> = {
  /** Dark skin, short black hair, an ochre jacket and dark grey trousers. */
  player: { skin: "#8a5236", hair: "#241d1c", top: "#c07f28", legs: "#46464c" },
  /** Fair skin, long auburn hair, a crimson top and trousers of the colour of sand. */
  second: { skin: "#e2ae8c", hair: "#74391f", top: "#7e2440", legs: "#7d6e52" },
  /** Skin green grey like lichen, a pale shirt in rags and brown trousers. No blood and no wound in any look: the game is for everyone. */
  zombie: { skin: "#6f8064", hair: null, top: "#8c7f64", legs: "#4a3829" },
  skeleton: { skin: "#c9bb97", hair: null, top: null, legs: null },
};
/** What stands beside the game: the plain file, and a lighter one for phones where the plain one is heavy. */
const FILES = import.meta.glob<string>("./bodies/*.glb", { query: "?url", import: "default", eager: true });
export const fileOf = (body: BodyId, level: number, small: boolean, files: Record<string, string> = FILES): string | null =>
  (small ? files[`./bodies/${body}${level}.phone.glb`] : undefined) ?? files[`./bodies/${body}${level}.glb`] ?? null;

/** The names a player can choose from. "builder" is what a profile says that never chose. */
export const bodyOf = (kind: string, avatar?: { body: string }): BodyId => (kind === "zombie" || kind === "skeleton" ? kind : avatar?.body === "second" ? "second" : "player");

/** Bodies that are loaded or on their way, each of them once, however many looks and people want it. */
export class Wardrobe {
  private readonly held = new Map<string, { model: PersonModel | null; job: Promise<PersonModel>; users: number }>();
  moves: Moves | null = null;
  /** Bodies whose file did not come when it was asked for. The simple ones of the Pixel look stand in for them, where they are there. */
  private readonly missing = new Set<string>();
  /** `whole` is for sheets: there every picture lies on the card as large as it is, from the first moment on. */
  readonly profiles: Profiles;
  constructor(private readonly small: () => boolean, readonly whole = false) { this.profiles = new Profiles(small, whole); }
  /** Asks for a body and counts as one that uses it until `drop`. */
  want(body: BodyId, level: number): Promise<PersonModel> {
    const key = `${body}${level}`, there = this.held.get(key);
    if (there) { there.users++; return there.job; }
    const entry = { model: null as PersonModel | null, users: 1, job: this.load(body, level) };
    this.held.set(key, entry);
    entry.job.then((m) => { if (this.held.get(key) !== entry) { m.dispose(); return; } entry.model = m; this.missing.delete(key); }, () => { if (this.held.get(key) !== entry) return; this.held.delete(key); this.missing.add(key); });
    return entry.job;
  }
  drop(body: BodyId, level: number): void {
    const key = `${body}${level}`, e = this.held.get(key);
    if (!e || --e.users > 0) return;
    this.held.delete(key); e.model?.dispose();
  }
  /** All bodies that are there, and who they are. */
  *all(): Iterable<[RenderBody, PersonModel]> {
    for (const [key, { model }] of this.held) if (model) yield [key.slice(0, -1) as BodyId, model];
    yield* this.profiles.all();
  }
  forLook(kind: string, avatar: { body: string; playdrop?: string | null } | undefined, level: number): RenderBody {
    const local = bodyOf(kind, avatar);
    return kind === "maker" ? this.profiles.show(avatar?.playdrop, level, this.moves) ?? local : local;
  }
  /** The body of this level, or else any other one that is there: whoever changes the look is never without a body. */
  best(body: RenderBody, level: number): PersonModel | null {
    if (isSkin(body)) return this.profiles.get(body, level);
    const own = this.held.get(`${body}${level}`)?.model;
    if (own) return own;
    for (const l of this.missing.has(`${body}${level}`) ? [1, 3, 4, 5] : [3, 4, 5, 1]) { const m = this.held.get(`${body}${l}`)?.model; if (m) return m; }
    return null;
  }
  private async load(body: BodyId, level: number): Promise<PersonModel> {
    const small = this.small(), url = fileOf(body, level, small);
    if (!url) throw new Error(`no body ${body} of level ${level}`);
    const [moves, bytes] = await Promise.all([theKit(), fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); })]);
    this.moves = moves;
    return modelOf(await readBody(bytes), moves, small, this.whole);
  }
}

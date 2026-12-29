/**
 * Everybody with a human shape, in every look that is on screen: players, the dead and the bones. The rules say where they are and what
 * they do; here they get a pose for the body of each look, room in the pose texture and a place in a draw. `ActorLayer` calls this
 * and draws what they hold, because items of all kinds lie on its shelves.
 */
import * as THREE from "three/webgpu";
import type { ActorView, FrameView, StyleId } from "../../contract";
import type { RenderContext } from "../../render/types";
import type { MaterialFactory } from "../draw/materials";
import type { Header, PosePalette } from "../draw/palette";
import type { HandFeel } from "../draw/stage";
import { Again } from "../again";
import { Closeness, type Pictures, type Packing } from "../pictures";
import { bodyOf, LEVEL, Wardrobe, type BodyId, type RenderBody } from "./cast";
import type { PersonModel } from "./model";
import { Mover } from "./motion";
import { OwnArms } from "./own";
import { bodyBoxes, type SetBack } from "./own-shade";
import { SOCKET, STOUT, worldOf, writeSkin, type Hand, type Stand } from "./skin";
export type { Hand } from "./skin";
import { MAIL, Troupe } from "./troupe";
import { keepStep } from "./rider";
import type { Pace } from "../beasts/pace";
import { wornCode } from "../armor";

const BODIES_BY_NEED = ["player", "zombie", "skeleton", "second"] as const satisfies readonly BodyId[];
/** Hips of a rider above the saddle: the width of a thigh. */
const SEATED = 0.09;
interface Shape { mover: Mover; last: { m: Float32Array; ready: boolean }; seen: number }
type Pair = { R: Hand | null; L: Hand | null };
type Hands = { R: Hand; L: Hand; mover: Mover; stand: Stand };
type Place = { x: number; y: number; z: number; yaw: number };
interface How { seat?: Place; gallop?: Pace; /** How far it still is from its place, on the way into a saddle or out of it. */ off?: Place | null; /** How far a rider looks aside from the way they ride. */ look?: number; zoom?: number; near?: boolean }
interface Person { body: BodyId; shapes: Map<PersonModel, Shape>; seen: number; /** Was there a frame ago. */ fresh: boolean; time: number }
/** What one person does in this frame, and where the first look has them in the texture. */
interface Turn { a: ActorView; p: Person; away: number; near: boolean; fresh: boolean; dt: number; how: How; code: number; row: number }

export class People {
  readonly wardrobe: Wardrobe;
  private readonly troupes = new Map<StyleId, Troupe>();
  private readonly persons = new Map<number, Person>();
  private readonly arms = new Map<PersonModel, { arms: OwnArms; last: { m: Float32Array; ready: boolean }; seen: number }>();
  private turns: Turn[] = [];
  /** Whose pictures lie whole on the card. */
  private readonly closeness = new Closeness();
  private readonly dressing = new Map<StyleId, Promise<unknown>>();
  /** Bodies that did not come, and the looks that hold a simple one instead, as "body|look". */
  private readonly again = new Again(); private readonly lent = new Set<string>();
  private tick = 0;
  /** How many were drawn close by, how many far off, in the last frame. */
  readonly stats = { near: 0, far: 0, ms: 0 };
  constructor(private readonly palette: PosePalette, private readonly small: () => boolean, private readonly reach?: number) { this.wardrobe = new Wardrobe(small, reach !== undefined); }

  attach(style: StyleId, factory: MaterialFactory, root: THREE.Object3D, nodes: RenderContext["nodes"]): void {
    const troupe = new Troupe(style, factory, root, this.palette, nodes); this.troupes.set(style, troupe);
    // The player first: it is what one sees first. The others follow one by one, so that no two pictures are unpacked in one frame.
    const jobs = BODIES_BY_NEED.reduce<Promise<unknown>>((before, body) => before.then(() => this.clothe(style, troupe, body)), Promise.resolve());
    this.dressing.set(style, jobs);
  }
  /** Gets one body for one look. If its file, or that of the movements, does not come, the simple body of the Pixel look stands in until a later try brings it. */
  private async clothe(style: StyleId, troupe: Troupe, body: BodyId): Promise<void> {
    const id = `${body}|${style}`, level = LEVEL[style], here = (): boolean => this.troupes.get(style) === troupe;
    if (!here() || troupe.wears(body)?.level === level) return;
    try {
      const model = await this.wardrobe.want(body, level);
      if (here()) { troupe.dress(body, model); this.again.came(id); } else this.wardrobe.drop(body, level);
      this.lend(id, false);
    } catch (e) {
      console.error(`people: ${body} is missing in ${style}`, e);
      if (!here()) return;
      if (level !== LEVEL.pixel) this.lend(id, true);
      // A lost motion bank can hide the entire party. Keep a slow retry alive for
      // missing players until this look holds its own Pixel fallback. Other
      // looks may release their models as soon as the switch finishes.
      this.again.failed(id, style, () => void this.clothe(style, troupe, body), this.wardrobe.best(body, level)?.level !== LEVEL.pixel);
    }
  }
  /** Holds the simple body on to a look that waits for its own, and lets go of it. */
  private lend(id: string, on: boolean): void {
    if (this.lent.has(id) === on) return;
    const body = id.split("|")[0] as BodyId;
    if (on) { this.lent.add(id); this.wardrobe.want(body, LEVEL.pixel).catch(() => { this.lent.delete(id); }); } else { this.lent.delete(id); this.wardrobe.drop(body, LEVEL.pixel); }
  }
  ready(style: StyleId): Promise<unknown> { return this.dressing.get(style) ?? Promise.resolve(); }
  detach(style: StyleId): void {
    const t = this.troupes.get(style); if (!t) return;
    const own = BODIES_BY_NEED.filter((body) => t.wears(body)?.level === LEVEL[style]);
    t.dispose(); this.troupes.delete(style); this.dressing.delete(style); this.again.forget(style);
    for (const body of BODIES_BY_NEED) this.lend(`${body}|${style}`, false);
    // The next look may still show these bodies until its own have come. Then they go, which on a phone frees some ten megabytes.
    void Promise.all(this.dressing.values()).then(() => { for (const body of own) this.wardrobe.drop(body, LEVEL[style]); });
  }
  prepareSkin(style: StyleId, skin: unknown): void {
    this.wardrobe.profiles.show(skin, LEVEL[style], this.wardrobe.moves);
  }

  /** Begin loading the party's new outfits alongside terrain and shaders. */
  prepare(style: StyleId, actors: readonly ActorView[]): void {
    if (!this.wardrobe.profiles.library) return;
    for (const a of actors) if (a.kind === "maker") this.prepareSkin(style, a.avatar?.playdrop);
  }

  begin(actors: readonly ActorView[] = [], packing?: Packing): void {
    if (this.front && this.tick % 60 === 0) {
      for (const a of actors) if (a.kind === "maker") this.wardrobe.profiles.keep(a.avatar?.playdrop, LEVEL[this.front]);
    }
    this.tick++; this.stats.near = this.stats.far = this.stats.ms = 0; this.turns = []; for (const t of this.troupes.values()) t.begin();
    if (this.tick % 120 === 0) this.wardrobe.profiles.trim((skin, model) => {
      for (const t of this.troupes.values()) if (t.wears(skin) === model) t.undress(skin);
      this.arms.delete(model);
    });
    if (this.wardrobe.whole) return;
    const all = new Map<Pictures, [RenderBody, PersonModel]>(); for (const one of this.wardrobe.all()) all.set(one[1].pictures, one);
    this.closeness.tend(all.keys(), (p) => { const [body, model] = all.get(p)!; for (const t of this.troupes.values()) if (t.wears(body) === model) t.dress(body, model); }, packing);
  }
  show(style: StyleId): void { this.troupes.get(style)?.show(); }

  /** The look on screen. All others stand ready beside it, and their fists are elsewhere. */
  front: StyleId | null = null;
  /** The player sees this look from now on: bodies it still lacks are asked for once more. */
  chosen(style: StyleId): void { this.again.chosen(style); }
  /**
   * Poses and draws one person in the look on screen. Returns their hands, for what they hold; null when nobody could be drawn. The looks that
   * only stand ready cost nothing: four poses of everybody filled the texture with two dozen people, and one's own hand was among those missing.
   */
  add(a: ActorView, away: number, dt: number, head: Header, how: How = {}): Hands | null {
    const began = performance.now(), p = this.meet(a);
    const near = how.near ?? (away < this.close() && this.stats.near < (this.small() ? 3 : 8)), turn: Turn = { a, p, away, near, fresh: p.fresh, dt, how, code: wornCode(a.worn), row: -1 };
    const hands = this.front ? this.pose(this.front, turn, head) : null;
    if (hands) { this.turns.push(turn); if (near) this.stats.near++; else this.stats.far++; }
    this.shed(p);
    this.stats.ms += performance.now() - began;
    return hands;
  }
  /**
   * One's own body in the maps of the sun and nowhere else, while one looks out of its eyes: the pose that friends see, stepped by the same
   * mover that goes on when the view moves behind it. `back` keeps it off one's own hands. Returns its true hands, for what they hold.
   */
  shade(style: StyleId, a: ActorView, dt: number, head: Header, how: How, back: SetBack): Hands | null {
    const began = performance.now(), p = this.meet(a), hands = this.pose(style, { a, p, away: 0, near: false, fresh: p.fresh, dt, how, code: 0, row: -1 }, head, back);
    this.shed(p);
    this.stats.ms += performance.now() - began;
    return hands;
  }
  private meet(a: ActorView): Person {
    const body = bodyOf(a.kind, a.avatar);
    let p = this.persons.get(a.id);
    if (!p || p.body !== body) this.persons.set(a.id, (p = { body, shapes: new Map(), seen: -1, fresh: false, time: 0 }));
    p.fresh = p.seen === this.tick - 1; p.seen = this.tick;
    return p;
  }
  /** The body of an old look is let go once nobody shows it any more. In the frame a wipe begins its turn is still to come. */
  private shed(p: Person): void { for (const [m, s] of p.shapes) if (s.seen < this.tick - 1) p.shapes.delete(m); }
  /** Everybody of this frame once more, for the other look of a wipe. */
  also(style: StyleId, carry?: (a: ActorView, hands: Hands) => void): void {
    for (const turn of this.turns) {
      const hands = this.pose(style, turn, null);
      if (hands && (turn.how.zoom ?? 1) === 1) carry?.(turn.a, hands);
    }
  }
  /** Whoever is closer than this has their full shape. */
  private close(): number { return this.reach ?? (this.small() ? 6 : 10); }
  /** What a body that nobody sees was like a frame ago is asked by nobody. */
  private readonly unseen = { m: new Float32Array(0), ready: false };
  /** Without a head the entry gets that of the first look. With `back` it is only cast. */
  private pose(style: StyleId, turn: Turn, head: Header | null, back: SetBack | null = null): Hands | null {
    const { a, p, how, near } = turn, troupe = this.troupes.get(style);
    const body = this.wardrobe.forLook(a.kind, a.avatar, LEVEL[style]), model = this.wardrobe.best(body, LEVEL[style]), { moves } = this.wardrobe;
    if (!troupe || !model || !moves) return null;
    troupe.dress(body, model);
    if (turn.away < this.close() * (model.pictures.whole ? 1.6 : 1.1)) this.closeness.near(model.pictures);
    let s = p.shapes.get(model);
    if (!s) {
      s = { mover: new Mover(moves, model, a.kind === "zombie" || a.kind === "skeleton" ? a.kind : null, a.id), last: { m: new Float32Array(model.bones.length * 12), ready: false }, seen: -1 };
      const before = [...p.shapes.values()].at(-1); if (before) s.mover.follow(before.mover);
      p.shapes.set(model, s);
    }
    const stand: Stand = { x: a.x, y: a.y, z: a.z, yaw: a.yaw + Math.PI, zoom: how.zoom ?? 1 };
    // In the saddle the hips count, not the feet.
    if (how.seat) { stand.x = how.seat.x; stand.y = how.seat.y - model.skeleton.hipHeight + SEATED; stand.z = how.seat.z; stand.yaw = how.seat.yaw; }
    if (how.off) { stand.x += how.off.x; stand.y += how.off.y; stand.z += how.off.z; stand.yaw += how.off.yaw; }
    // Two looks may show the same stand-in body: one step a frame is enough for it.
    if (s.seen !== this.tick) {
      s.mover.aside = how.look ?? 0;
      s.mover.real = style === "real";
      s.mover.stand = stand;
      s.mover.mounted = !!how.gallop;
      if (how.gallop) keepStep(s.mover, how.gallop);
      s.mover.step(a, turn.fresh ? turn.dt : 1);
      s.seen = this.tick;
    }
    const row = this.palette.take(model.bones.length);
    if (row < 0) return null;
    if (!turn.fresh) s.last.ready = false;
    if (head) { this.palette.header(row, head); this.palette.wear(row, turn.code); turn.row = row; } else this.palette.copy(turn.row, row);
    let { last } = s;
    if (back) {
      // Whoever comes to see it next has not seen it move.
      last.ready = false; last = this.unseen; last.ready = false;
      if (last.m.length < model.bones.length * 12) last.m = new Float32Array(model.bones.length * 12);
    }
    this.palette.skin(row, model.bones.length, last, (out, from) => writeSkin(out, from, model, s.mover, stand));
    if (back) {
      back.lay(this.palette.data, row, bodyBoxes(model));
      troupe.sun(body, row);
    } else {
      troupe.add(body, near ? "near" : "far", row);
      troupe.add(body, "shade", row);
    }
    if (turn.code) troupe.add(body, MAIL[near ? "near" : "far"], row);
    return { R: this.hand("R", s.mover, stand), L: this.hand("L", s.mover, stand), mover: s.mover, stand };
  }
  private hand(side: "R" | "L", mover: Mover, stand: Stand): Hand {
    const { J } = mover.moves.module, place = new THREE.Vector3(), spin = new THREE.Quaternion();
    worldOf(mover, stand, side === "R" ? J.handR : J.handL, side === "R" ? mover.model.sockets.handR : mover.model.sockets.handL, place, spin);
    return { place, spin: spin.multiply(SOCKET[side]), zoom: stand.zoom, bodyLevel: mover.model.level, stout: STOUT[mover.model.level] };
  }
  /** One's own arms before one's own eyes, in one look. Returns the hands that show. */
  own(style: StyleId, a: ActorView, c: FrameView["camera"], held: string | null, head: Header, feel: HandFeel["now"], view: Parameters<OwnArms["pose"]>[4]): Pair | null {
    const body = this.wardrobe.forLook(a.kind, a.avatar, LEVEL[style]), code = wornCode([null, a.worn?.[1] ?? null]), troupe = this.troupes.get(style), model = this.wardrobe.best(body, LEVEL[style]), { moves } = this.wardrobe;
    for (const [m, o] of this.arms) if (this.tick - o.seen > 240) this.arms.delete(m);
    if (!troupe || !model || !moves) return null;
    troupe.dress(body, model); this.closeness.near(model.pictures);
    let o = this.arms.get(model); if (!o) this.arms.set(model, (o = { arms: new OwnArms(model, moves, true, 3), last: { m: new Float32Array(model.bones.length * 12), ready: false }, seen: -1 }));
    if (o.seen < this.tick - 1) o.arms.fresh();
    const { arms, last } = o, hands = arms.pose(a, c, held, feel, view), row = hands.R || hands.L ? this.palette.take(model.bones.length) : -1;
    if (row < 0) { last.ready = false; return hands; }
    if (o.seen < this.tick - 1) last.ready = false; o.seen = this.tick;
    this.palette.header(row, head); this.palette.wear(row, code); this.palette.skin(row, model.bones.length, last, (out, from) => arms.write(out, from));
    troupe.holds(body, arms.haft()); troupe.add(body, "arm", row, !hands.L ? "R" : !hands.R ? "L" : undefined);
    if (code) troupe.add(body, MAIL.arm, row);
    return hands;
  }
  has(id: number): boolean { return this.persons.has(id); }
  forget(): void { for (const [id, p] of this.persons) if (this.tick - p.seen > 240) this.persons.delete(id); }
  dispose(): void { for (const s of [...this.troupes.keys()]) this.detach(s); this.wardrobe.profiles.dispose(); this.persons.clear(); }
}

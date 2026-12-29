/**
 * Everything alive, held or lying on the ground, in every style. Register it once:
 *
 *   const actors = new ActorLayer({ localId: 1 });
 *   core.setDropLayer(actors);          // replaces the plain drops and draws the actors too
 *
 * Poses are worked out once a frame and shared, so two styles on screen during a switch always agree.
 */
import * as THREE from "three/webgpu";
import { Collars } from "./collars";
import { inMouth } from "./fetch";
import { Angling } from "./angling";
import type { ActorView, FrameView, StyleId } from "../../contract";
import { BLOCK, BLOCKS } from "../../content/blocks";
import { SHADOW_LAYER, type RenderContext, type SceneLayer, type StyleRenderer } from "../../render/types";
import { Again } from "../again";
import { beastMesh, coatPictures, forgetFile } from "../beasts/load";
import { beastNodes, CoatPictures, shellsOf } from "../beasts/nodes";
import { isBeast, WOLF_JAW } from "../beasts";
import type { BeastModel } from "../beasts/beast";
import type { Pace } from "../beasts/pace";
import { dangerNodes } from "../dangers/nodes";
import { ACTORS, BODY_KEYS, bodyKey, isBaked, isDanger, isPerson, type ActorModel, type BodyKey } from "../models";
import { cubeOf, type Detail, type LookMesh } from "../mesh/build";
import { Forge } from "../mesh/forge";
import { sculptOf } from "../mesh/make";
import { raycast } from "../../world/raycast";
import { carriedBy, drawBow, idleItem, itemPose, placeIn, showFace, stringHand, wingBetween } from "../people/hold";
import { LEVEL } from "../people/cast";
import { SetBack, thingBoxes, type Boxes } from "../people/own-shade";
import { People, type Hand } from "../people/people";
import { Closeness } from "../pictures";
import { handleOf } from "../people/motion";
import type { Pose, Beat } from "../rig/pose";
import { Blaze } from "./blaze";
import { HEART } from "./blaze-body";
import { Crowd, type CrowdMaterials } from "./crowd";
import { actorMaterial, type MaterialFactory } from "./materials";
import { actorNodes, wearing } from "./nodes";
import { leapOf, mounts, seated, Slide } from "./saddle";
import { PosePalette, type Header } from "./palette";
import { piecesOf } from "./pieces";
import { beatOf, copiesOf, HandFeel, itemModel, modelOf, newBody, newDrop, placeActor, placeDrop, poseBody, regard, shareOf, standOf, type Body, type DropMemory, type Placed, type Stand } from "./stage";

export interface ActorLayerOptions {
  /** Id of the player's own actor, hidden in first person. Without it, the maker standing at the camera is taken. */
  localId?: number;
  /** Build meshes on a worker. Default true. */
  worker?: boolean;
  /** Draws everyone within this many blocks in full detail. For the model sheet; the game leaves it out. */
  reach?: number;
  /** With `reach`: the level of detail to show, 0 to 2. */
  detail?: Detail;
  /** How many different items can be on show at once. Each takes one draw. */
  shelves?: number;
}
type Context = Pick<RenderContext, "nodes" | "lightAt"> & Partial<Pick<RenderContext, "world" | "caps">> & { /** The shape of the picture decides where first-person hands go. */ camera?: { readonly aspect: number }; } & { quality: Pick<RenderContext["quality"], "tier" | "viewDistance" | "mobile" | "shadowDistance"> };
/** The file a mesh comes out of: one for all animals of a look, or its own. */
const lineOf = (id: string): string => (isBaked(id.split("|")[0]) ? `herd|${id.split("|")[2]}` : id);
interface Shelf { key: string; detail: Detail; crowd: Crowd; used: number }

const MAX_EACH = 24, ITEM_SHELVES = 22, MAX_DROPS = 128, DROP_REACH = 36;
const WHITE = [1, 1, 1] as const;
/** Turns the grey fur of a tame wolf's neck into a red collar: a ratio, as all dyes are. */
const COLLAR = [1.9, 0.16, 0.12] as const;
/** Animals in their fullest detail at once. */
const CLOSE = 3;
/** Seconds from the end of a walking dead to the moment nothing is left of it, and when it begins to go. */
const FALLS = 1.5, GOES = 1.1;
/** Height of the hips over the feet, by which the way into a saddle is measured. */
const HIPS = 0.85;
/** One looks out of a body's eyes as long as the view is no further than this from the line through it, and no higher over its feet. */
const AT_EYES = { aside: 0.6, up: 2.2 } as const;
type Own = Record<"R" | "L", Shelf>;
interface Spot { x: number; y: number; z: number; yaw: number }
interface Kept { key: string; last: { m: Float32Array; ready: boolean }; seen: number }

export class ActorLayer implements SceneLayer {
  readonly palette: PosePalette;
  private readonly forge: Forge;
  private readonly crowds = new Map<BodyKey, [near: Shelf, mid: Shelf, far: Shelf]>();
  /** What one holds oneself. Kept apart, so that it is never without a shelf and always in full detail. `boxy` is for the Pixel look, which holds it elsewhere. `cast` is what one's true hands hold, seen by the sun of the Real look alone. */
  private readonly own: Record<"boxy" | "shaped" | "cast", Own>;
  /** Keeps the shadow of one's own body off the hands before the eye. */
  private readonly back = new SetBack();
  private readonly items: Shelf[] = [];
  /** Players, zombies and skeletons: bodies of PlayDrop's characters. What they hold lies on the shelves here. */
  readonly people: People;
  private readonly blaze = new Blaze();
  private readonly lines = new Angling();
  private readonly collars = new Collars();
  private readonly styles = new Set<StyleId>();
  private readonly meshes = new Map<string, LookMesh>();
  private readonly orders = new Map<string, Promise<void>>();
  /** Meshes and pictures that did not come, and by look what a stand-in from the Pixel look is made of until they do. */
  private readonly again = new Again(); private readonly lacking = new Map<string, Map<string, () => void>>(); private readonly plain = new Map<StyleId, THREE.Material>();
  private readonly bodies = new Map<number, Body>();
  private readonly drops = new Map<number, DropMemory>();
  private readonly inHands = new Map<number, Kept>();
  /** A second pass shares the animal pose but the jaw's grip differs in Pixel. */
  private readonly fetching: { key: string; actor: ActorView; pose: Pose; at: Placed }[] = [];
  private drawing: StyleId = "pixel";
  /** Zombies and skeletons as they were last seen, and since when they are gone: the picture lets them fall. */
  private readonly fallen = new Map<number, { view: ActorView; since: number; seen: number }>();
  /** Everybody's way into a saddle and out of it. */
  private readonly slides = new Map<number, Slide>();
  private readonly feel = new HandFeel();
  /** Keeps first-person arms from swaying with the view, for players who asked for less motion. */
  calm = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  private ctx: Context | null = null;
  private coats: CoatPictures | null = null; private readonly closeness = new Closeness();
  private stamp = NaN; private tick = 0;
  /** Oneself, while the picture is seen through one's own eyes, and which way of holding things this frame has shown. */
  private self: ActorView | null = null; private arm: "boxy" | "shaped" | null = null;
  /** The look the player sees. */
  private shown: StyleId | null = null;
  private readonly served = new Set<StyleId>();
  private readonly light = new THREE.Vector4(1, 0, 0, 0);
  private readonly head: Header = { tint: 0.5, hurt: 0, cell: 0.03, flutter: 0.04, light: this.light, dye: WHITE, glow: 1, stand: 1, phase: 0, lamp: new THREE.Vector4() };
  /** Torches and lanterns in hands: those of the last frame, and those being collected now. */
  private lamps: THREE.Vector4[] = []; private lit: THREE.Vector4[] = [];
  /** Who sits on whom, by id, and the same the other way round. */
  private seats: ReadonlyMap<number, number> = new Map(); private readonly carried = new Map<number, number>();
  private readonly dyes = new Map<string, readonly [number, number, number]>();
  /** The flame in one's own hand, a frame ago. */
  private flame: THREE.Vector4 | null = null;
  private handLights?: MaterialFactory["carriedLamps"];
  localId: number | undefined;
  /** Shape of the picture and whether thumbs lie on it, where no camera of a style tells: for sheets. */
  view: { aspect: number; touch: boolean } | null = null;
  /** Counts for the bench: bodies and items placed this frame. */
  readonly stats = { actors: 0, items: 0 };

  constructor(private readonly options: ActorLayerOptions = {}) {
    this.localId = options.localId;
    this.palette = new PosePalette(options.reach ? 160 : undefined);
    const each = options.reach ? 128 : MAX_EACH;
    this.people = new People(this.palette, () => this.small(), options.reach);
    this.forge = new Forge(options.worker ?? true);
    for (const key of BODY_KEYS) this.crowds.set(key, [0, 1, 2].map((d) => shelf(key, d as Detail, each, true, isBeast(key) ? shellsOf(key)[d] : 0)) as [Shelf, Shelf, Shelf]);
    const pair = (shadows = false): Own => ({ R: shelf("", 0, 1, shadows), L: shelf("", 0, 1, shadows) });
    this.own = { boxy: pair(), shaped: pair(), cast: pair(true) };
    for (let i = 0; i < (options.shelves ?? ITEM_SHELVES); i++) this.items.push(shelf("", 0, options.reach ? 128 : 48, true));
  }

  private small(): boolean { const q = this.ctx!.quality; return q.tier === "low" || q.mobile; }
  attach(style: Pick<StyleRenderer, "id" | "objectMaterial" | "blockPaint"> & Pick<MaterialFactory, "hands" | "carriedLamps">, root: THREE.Object3D, ctx: Context): void {
    this.ctx = ctx;
    if (style.id === "real") this.handLights = style.carriedLamps;
    this.lines.attach(style.id, root, style);
    this.collars.attach(style.id, root, style);
    this.styles.add(style.id); this.people.attach(style.id, style, root, ctx.nodes); this.blaze.attach(style.id, style, root, ctx.nodes);
    const make = (pass: "solid" | "veil") => actorMaterial(style, actorNodes(style.id, pass, this.palette, ctx.nodes, style.blockPaint && (style.id === "toon" || style.id === "real") ? (at) => style.blockPaint!(at) : undefined), undefined, true);
    const m: CrowdMaterials = { solid: make("solid"), veil: make("veil") }; this.plain.set(style.id, m.solid);
    const coats = style.id === "real" ? this.coatMaterials(style, ctx) : m, ours = style.id === "real" ? this.dangerMaterials(style, ctx) : m;
    for (const [key, set] of this.crowds) for (const s of set) s.crowd.attach(style.id, root, isBeast(key) ? coats : isDanger(key) ? ours : m);
    const mine = Object.values(this.own[style.id === "pixel" ? "boxy" : "shaped"]), before = root.children.length;
    for (const s of [...mine, ...this.items]) s.crowd.attach(style.id, root, m, s === this.items[0]);
    // What one holds and one's own arms shade each other. Glass and water in the hand, which are veils, do not.
    for (const mesh of root.children.slice(before, before + mine.length) as THREE.Mesh[]) style.hands?.cast(mesh, (each) => piecesOf(mesh, this.palette, each));
    if (style.id === "real") for (const s of Object.values(this.own.cast)) {
      s.crowd.attach(style.id, root, m, false);
      const item = root.children.at(-1)!;
      item.layers.set(SHADOW_LAYER); item.userData.sunTail = true;
      mine.push(s);
    }
    // What is in hand first, then small versions of everyone, then the detailed ones. Small screens never ask for the finest
    // level, which is three quarters of all vertex data; should one become large later, `level` orders it.
    const best: Detail = this.small() ? 1 : 0;
    for (const s of [...mine, ...this.items]) if (s.key) this.order(s, style.id, mine.includes(s) ? 0 : 2);
    for (const level of [2, 1, 0] as const) if (level >= best) for (const set of this.crowds.values()) this.order(set[level], style.id, 6 - level);
  }
  /** Animals of the real look have coats of their own: pictures, and fur in shells. */
  private coatMaterials(style: Pick<StyleRenderer, "id" | "objectMaterial" | "blockPaint">, ctx: Context): CrowdMaterials {
    const coats = (this.coats ??= new CoatPictures()), make = (layer: "body" | "fur") => actorMaterial(style, beastNodes(layer, this.palette, ctx.nodes, coats), `actors-coat-${layer}`);
    const id = "coats|0|real", fetch = (): void => {
      if (this.orders.has(id)) return;
      const job: Promise<void> = coatPictures(this.small(), this.people.wardrobe.whole).then((p) => { this.again.came(id); if (this.styles.has("real")) coats.show(p); else p.dispose(); }, (e) => this.lost(id, "real", job, fetch, "the coats", e));
      this.orders.set(id, job);
    };
    fetch();
    return { solid: make("body"), veil: make("fur"), coat: true };
  }
  /** Our own dangers of the real look: torn cloth, bone and coal, and boxes of air with fire or smoke. */
  private dangerMaterials(style: Pick<StyleRenderer, "id" | "objectMaterial" | "blockPaint">, ctx: Context): CrowdMaterials {
    const make = (layer: "body" | "air") => actorMaterial(style, dangerNodes(layer, this.palette, ctx.nodes, this.small()), `actors-danger-${layer}`), air = make("air");
    air.depthWrite = false; air.side = THREE.DoubleSide;
    return { solid: make("body"), veil: air, coat: true, air: true };
  }
  /** Resolves when every actor mesh of a style is built. Play does not need to wait for it. */
  async ready(style: StyleId): Promise<void> {
    await this.people.ready(style);
    await Promise.all([...this.orders].filter(([id]) => id.endsWith(`|${style}`)).map(([, p]) => p));
  }

  update(style: StyleId, frame: FrameView): void {
    this.drawing = style;
    if (style === "real") this.handLights?.begin();
    if (frame.time !== this.stamp || this.served.has(style)) {
      // Pictures nobody sees, drawn to warm a look up, have no time of their own.
      if (frame.dt > 0 && style !== this.shown) { this.shown = style; this.again.chosen(style); this.people.chosen(style); }
      this.stamp = frame.time; this.served.clear(); this.people.front = style; this.fill(frame);
    } else if (!this.served.has(style)) this.also(style, frame);
    this.served.add(style);
    if (style === "real") this.handLights?.finish();
    for (const s of this.shelves()) s.crowd.show(style);
    this.people.show(style); this.blaze.show(style); this.lines.show(style, frame); this.collars.show(style);
  }
  trim(style: StyleId): void {
    for (const s of this.shelves()) s.crowd.trim(style);
  }

  detach(style: StyleId): void {
    if (style === "real") { this.handLights?.clear(); this.handLights = undefined; }
    this.people.detach(style); this.blaze.detach(style); this.lines.detach(style); this.collars.detach(style);
    for (const s of this.shelves()) s.crowd.detach(style);
    for (const id of [...this.meshes.keys()]) if (id.endsWith(`|${style}`)) this.meshes.delete(id);
    for (const id of [...this.orders.keys()]) if (id.endsWith(`|${style}`)) this.orders.delete(id);
    this.styles.delete(style); this.served.delete(style); this.again.forget(style); this.lacking.delete(`herd|${style}`); this.plain.delete(style); forgetFile(style);
    if (style === "real") this.coats?.dispose();
    if (!this.styles.size) this.palette.renew();
  }
  dispose(): void { for (const s of [...this.styles]) this.detach(s); this.people.dispose(); this.forge.dispose(); this.palette.dispose(); this.bodies.clear(); this.drops.clear(); }

  // --- meshes -----------------------------------------------------------------------------------------------------
  private mine(): Shelf[] { const { boxy, shaped, cast } = this.own; return [boxy.R, boxy.L, shaped.R, shaped.L, cast.R, cast.L]; }
  private *shelves(): Iterable<Shelf> { for (const set of this.crowds.values()) yield* set; yield* this.mine(); yield* this.items; }
  /** Puts the shelf's model into its meshes for one style, now if it is built already or as soon as it is. */
  private order(s: Shelf, style: StyleId, rank: number): void {
    const { key, detail } = s, id = `${key}|${detail}|${style}`, done = this.meshes.get(id);
    if (done) { s.crowd.fill(style, done); return; }
    let job = this.orders.get(id);
    if (!job) {
      const mine: Promise<void> = (job = (isBaked(key) ? beastMesh(ACTORS[key as BodyKey] as BeastModel, style, detail) : this.forge.build(key, style, detail, rank)).then((m) => { this.again.came(lineOf(id)); if (this.styles.has(style)) this.meshes.set(id, m); },
        (e) => { this.lost(id, style, mine, () => { if (s.key === key && s.detail === detail) this.order(s, style, rank); }, key, e); if (isBaked(key)) return this.standIn(s, style); }));
      this.orders.set(id, job);
    }
    void job.then(() => { const m = this.meshes.get(id); if (m && s.key === key && s.detail === detail) s.crowd.fill(style, m); });
  }
  /** Something did not come. It is no longer on its way, so that it can be asked for again. */
  private lost(id: string, style: StyleId, job: Promise<void>, ask: () => void, what: string, why: unknown): void {
    console.error(`actors: ${what} failed in ${style}`, why);
    if (this.orders.get(id) === job) this.orders.delete(id);
    if (!this.styles.has(style)) return;
    // All animals of a look lie in one file: it is asked for once, and then all of them look into it.
    const line = lineOf(id); let all = this.lacking.get(line); if (!all) this.lacking.set(line, (all = new Map())); all.set(id, ask);
    this.again.failed(line, style, () => { const those = this.lacking.get(line); this.lacking.delete(line); for (const one of those?.values() ?? []) one(); });
  }
  /** An animal whose file has not come shows the boxes of the Pixel look, which need none. */
  private async standIn({ key, detail, crowd }: Shelf, style: StyleId): Promise<void> {
    if (style === "pixel" || crowd.ready(style)) return;
    const boxes = await beastMesh(ACTORS[key as BodyKey] as BeastModel, "pixel", detail);
    if (!this.meshes.has(`${key}|${detail}|${style}`)) crowd.fill(style, boxes, this.plain.get(style));
  }
  private stock(s: Shelf, key: string, rank: number): void {
    if (s.key === key) return;
    s.key = key;
    // Blocks on the ground come in squares twice as wide on small screens: there may be dozens.
    s.detail = !this.mine().includes(s) && this.small() && sculptOf(key).block ? 1 : 0;
    for (const style of this.styles) { s.crowd.empty(style); this.order(s, style, rank); }
  }
  /** The shelf that shows an item, taking over the one that has been idle longest for a new kind. */
  private shelfFor(key: string): Shelf | null {
    let idle: Shelf | null = null;
    for (const s of this.items) {
      if (s.key === key) { s.used = this.tick; return s; }
      if (s.used < this.tick && (!idle || s.used < idle.used)) idle = s;
    }
    if (!idle) return null;
    this.stock(idle, key, 2); idle.used = this.tick;
    return idle;
  }

  // --- one frame --------------------------------------------------------------------------------------------------
  /** Each skeleton owns its grip. Share simulation, drops and animal poses across the wipe. */
  private also(style: StyleId, frame: FrameView): void {
    // Looks set bodies on their own ground, so each takes the place that its own frame gives.
    const me = this.self && this.ownActor(frame); if (me) this.firstPerson(frame, me, style);
    this.people.also(style, (a, hands) => {
      if (!a.held && !a.offhand && a.action !== "glide") return;
      this.lightAt(a.x, a.y + 1, a.z);
      this.carry(a, a.held, hands, a.id * 4 + 8, frame);
    });
    for (const { key, actor, pose, at } of this.fetching) {
      this.lightAt(actor.x, actor.y + 0.5, actor.z);
      this.show(key, inMouth(key, style === "pixel", pose, at), idleItem(key), actor.id * 4 + 10, null);
    }
    this.palette.end();
  }
  private fill(frame: FrameView): void {
    const ctx = this.ctx!, cam = frame.camera, tick = ++this.tick, small = this.small(), shade = ctx.quality.shadowDistance;
    this.fetching.length = 0;
    this.palette.begin();
    for (const s of this.shelves()) s.crowd.begin();
    this.people.begin(frame.actors, ctx.caps?.actorPacking); this.blaze.begin(); this.lines.begin(); this.collars.begin();
    if (this.coats?.own && !this.people.wardrobe.whole) this.closeness.tend([this.coats.own], (p) => this.coats?.show(p), ctx.caps?.actorPacking);
    // A crowd casts shadows only when one of it stands where the shadow map looks.
    for (const s of this.items) s.crowd.casts = false;
    for (const set of this.crowds.values()) for (const s of set) s.crowd.casts = this.options.reach !== undefined;
    this.stats.actors = this.stats.items = 0;
    const own = (this.self = this.ownActor(frame));
    const fx = -Math.sin(cam.yaw) * Math.cos(cam.pitch), fy = Math.sin(cam.pitch), fz = -Math.cos(cam.yaw) * Math.cos(cam.pitch);
    const near = frame.actors.map((a) => ({ a, d: Math.hypot(a.x - cam.x, a.y - cam.y, a.z - cam.z) })).sort((p, q) => p.d - q.d);
    this.head.glow = 0.85 + 0.4 * (1 - frame.daylight);
    [this.lamps, this.lit] = [this.lit, []];

    this.seats = mounts(frame.actors, modelOf, this.seats);
    this.carried.clear(); for (const [rider, mount] of this.seats) this.carried.set(mount, rider);
    // One's own arms come first: should the texture ever be full, it is the farthest who are missing.
    this.arm = null; if (own) this.firstPerson(frame, own, this.people.front!); else this.flame = null;
    let close = 0;
    for (const { a, d } of near) {
      if (isPerson(a.kind)) { if (a.kind !== "maker") this.remember(a); if (a !== own) this.person(a, d, frame, (a.x - cam.x) * fx + (a.y - cam.y) * fy + (a.z - cam.z) * fz); continue; }
      const model = modelOf(a), size = model.size.height * (model.fit?.zoom ?? 1) * shareOf(a);
      // Ids are used again after a new world is opened, perhaps for another kind.
      let body = this.bodies.get(a.id);
      if (!body || body.pose.bones !== model.bones) this.bodies.set(a.id, (body = newBody(model)));
      const fresh = body.seen === tick - 1; body.seen = tick;
      if (model.folds) body.left = { view: { ...a }, since: -1 };
      // Far away, or well behind the camera where not even a shadow reaches the picture.
      const ahead = (a.x - cam.x) * fx + (a.y - cam.y) * fy + (a.z - cam.z) * fz;
      if (d > (this.options.reach ?? Math.min(ctx.quality.viewDistance, 26 + size * 34)) || ahead < -(14 + size * 2)) { body.last.ready = false; continue; }
      const { beat, pose, at } = this.stand(a, body, frame);
      const first = this.options.reach ? this.options.detail ?? 0 : detailAt(d, size, small);
      // Only the few nearest animals wear their fullest coat, or a herd around the player would cost more than the land.
      const want: Detail = first === 0 && !this.options.reach && ++close > CLOSE ? 1 : first;
      const s = this.level(this.crowds.get(bodyKey(a))!, want);
      if (this.coats?.own && this.people.front === "real" && d < 6 + size * 12 && isBeast(a.kind)) this.closeness.near(this.coats.own);
      if (d < shade + size) s.crowd.casts = true;
      this.lightAt(a.x, a.y + size * 0.55, a.z, model.drinks);
      if (a.kind === "wolf" && a.held) pose.turn(WOLF_JAW, 0.14);
      const collar = a.kind === "wolf" && a.tame && d < 22 && this.collars.add(pose, at, this.light);
      this.put(s, pose, at, body.last, fresh, beat, a.id, collar ? WHITE : this.dye(model, a));
      if (a.kind === "wolf" && a.held) {
        this.fetching.push({ key: a.held, actor: a, pose, at });
        const spot = inMouth(a.held, this.drawing === "pixel", pose, at);
        this.show(a.held, spot, idleItem(a.held), a.id * 4 + 10, null);
      }
      this.stats.actors++;
    }
    for (const [id, body] of this.bodies) if (body.left && body.seen !== tick) { if (frame.actors.length) this.fold(id, body, frame); else body.left = undefined; }
    this.falling(frame);
    this.ground(frame, [fx, fy, fz]);
    this.palette.end();
    if (tick % 240 === 0) { this.forget(tick); this.people.forget(); }
  }
  /** Somebody with hands. They ride on the back of the mount as it is posed now, and slide there from where they stood. */
  private person(a: ActorView, d: number, frame: FrameView, ahead: number, zoom = 1): void {
    if (d > (this.options.reach ?? Math.min(this.ctx!.quality.viewDistance, 90)) || ahead < -18) return;
    const { seat, off, look, gallop } = this.way(a, frame);
    const lamp = a.burning ? new THREE.Vector4(a.x, a.y + HEART, a.z, 0.5 + 0.7 * (1 - frame.daylight)) : null, fire = a.burning ? this.blaze.add(a.x, a.y, a.z, a.id) : 0;
    if (lamp) this.lit.push(lamp);
    this.headOf(a);
    // Whoever burns is lit by their own fire, and the Real look reads from its lamp where on the body a point is: a lamp a frame old would shift that.
    this.head.flutter = fire; if (fire && lamp && this.styles.has("real")) this.head.lamp.copy(lamp);
    const hands = this.people.add(a, d, frame.dt, this.head, { seat, off, look, zoom, gallop });
    if (fire && hands) this.blaze.pose(hands.mover, hands.stand, a.kind === "skeleton", a.kind === "maker");
    this.stats.actors++;
    if (hands && zoom === 1) this.carry(a, a.held, hands, a.id * 4 + 8, frame);
  }
  private headOf(a: ActorView): void {
    this.lightAt(a.x, a.y + 1, a.z);
    this.head.tint = a.tint ?? 0.5;
    // Keep the avatar's face and clothes legible through the initial flinch.
    this.head.hurt = a.kind === "maker" ? 0.68 * a.hurt * a.hurt : a.hurt;
    this.head.dye = WHITE; this.head.phase = (a.id * 2.39996) % 31.4; this.head.flutter = 0;
  }
  /** Where somebody sits, how far they still are from their place, and how far they look aside from the way they ride. */
  private way(a: ActorView, frame: FrameView): { seat?: Spot; off: Spot | null; look: number; gallop?: Pace } {
    const under = this.seats.get(a.id), m = under === undefined ? undefined : frame.actors.find((o) => o.id === under);
    let seat: Spot | undefined, look = 0, off: Spot | null = null, gallop: Pace | undefined;
    if (m) {
      const below = modelOf(m), its = this.stand(m, this.bodyFor(m, below), frame), on = seated(a, its.yaw, its.pose, below, its.at), [x, y, z] = on.at.place;
      seat = { x, y, z, yaw: its.yaw + Math.PI }; look = on.look;
      if (m.kind === "horse") gallop = its.beat.pace;
    }
    if (a.kind === "maker") {
      let s = this.slides.get(a.id); if (!s) this.slides.set(a.id, (s = new Slide()));
      const now = s.step(frame.time, m?.id ?? 0, seat ? [seat.x, seat.y - HIPS, seat.z] : [a.x, a.y, a.z], seat ? seat.yaw - Math.PI : a.yaw, true, leapOf(a, frame.actors, modelOf));
      if (now.k < 1) off = { x: now.off[0], y: now.off[1], z: now.off[2], yaw: now.yaw };
    }
    return { seat, off, look, gallop };
  }
  /** What somebody has in their hands: friends on the shelves everything lies on, oneself on two shelves of one's own. */
  private carry(a: ActorView, held: string | null, hands: { R: Hand | null; L: Hand | null }, seed: number, frame: FrameView, mine: Own | null = null): void {
    if (a.action === "glide" && hands.R && hands.L) { const at = this.show("wing", wingBetween(hands.R, hands.L), itemPose, seed, mine ? mine.R : null); if (mine) this.keepLit(at, mine.R); return; }
    for (const c of carriedBy({ held, offhand: a.offhand, action: a.action })) {
      const hand = hands[c.side]; if (!hand) continue;
      const lies = placeIn(hand, itemModel(c.key), c.side), bow = handleOf(c.key) === "bow", spot = mine === this.own.boxy && handleOf(c.key) === "hang" ? showFace(lies, itemModel(c.key), frame.camera.yaw, c.key.endsWith("bucket") ? 0.3 : 0.08) : lies;
      if (c.key === "fishing_rod") {
        if (a.fishing) this.lines.tip(a.id, spot, this.drawing);
      }
      if (shines(c.key)) {
        if (this.drawing === "real" && this.handLights) {
          const chest = mine ? frame.camera : { x: a.x, y: a.y + (a.action === "sneak" ? 1.07 : 1.35), z: a.z };
          this.handLights.show(seed + (c.side === "L" ? 1 : 0), c.key, spot, this.ctx?.world, chest);
        }
        const flame = new THREE.Vector4(spot.place[0], spot.place[1] + (mine ? 0.06 : 0.25), spot.place[2], 0.05 + 0.75 * (1 - frame.daylight));
        if (mine) this.flame = flame; else if (!this.served.size) this.lit.push(flame);
      }
      const at = this.show(c.key, spot, bow ? drawBow(spot, stringHand(a, hands.R)) : itemPose, seed + (c.side === "L" ? 1 : 0), mine ? mine[c.side] : null);
      if (mine) this.keepLit(at, mine[c.side]);
    }
  }
  /** Nothing that one's own body casts may fall on this thing before the eye. */
  private keepLit(at: number, s: Shelf): void { const b = at < 0 || this.drawing !== "real" ? null : this.boxesOf(s); if (b) this.back.thing(this.palette.data, at, b); }
  /** Returns where it lies in the pose texture, or -1. */
  private show(key: string, spot: Placed, pose: Pose, seed: number, own: Shelf | null): number {
    const name = `item:${key}`, s = own ?? this.shelfFor(name);
    if (!s) return -1;
    if (own) this.stock(own, name, 0); else s.crowd.casts = true;
    // Motion history belongs to one style. Keep the visual seed independent of the camera.
    const track = seed * 8 + LEVEL[this.drawing];
    let kept = this.inHands.get(track); if (!kept || kept.key !== key) this.inHands.set(track, (kept = { key, last: { m: new Float32Array(12 * pose.n), ready: false }, seen: -1 }));
    const fresh = kept.seen === this.tick - 1; kept.seen = this.tick;
    const at = this.put(s, pose, spot, kept.last, fresh, { tint: 0.5, hurt: 0 }, seed, WHITE, this.drawing);
    if (!this.served.size) this.stats.items++;
    return at;
  }
  /** How large a thing on a shelf is as the Real look draws it, or null while that is still being built and nothing of it shows. */
  private boxesOf(s: Shelf): Boxes | null { const mesh = this.meshes.get(`${s.key}|${s.detail}|real`); return mesh ? thingBoxes(mesh) : null; }
  private bodyFor(a: ActorView, model: ActorModel): Body {
    let body = this.bodies.get(a.id);
    if (!body || body.pose.bones !== model.bones) this.bodies.set(a.id, (body = newBody(model)));
    return body;
  }
  private remember(a: ActorView): void {
    const f = this.fallen.get(a.id);
    if (f) { Object.assign(f.view, a); f.since = -1; f.seen = this.tick; } else this.fallen.set(a.id, { view: { ...a }, since: -1, seen: this.tick });
  }
  /** The simulation takes a beaten zombie or skeleton out of the world at once. Here it falls, lies for a moment and is gone. */
  private falling(frame: FrameView): void {
    const c = frame.camera;
    for (const [id, f] of this.fallen) {
      if (f.seen === this.tick) continue;
      if (f.since < 0) f.since = frame.time;
      const a = f.view, t = frame.time - f.since, down = (a.action === "die" ? a.actionTime : 0) + t, d = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z);
      // Too far to matter, or another world with another clock.
      if (t < 0 || down >= FALLS || d > 40 || !frame.actors.length) { this.fallen.delete(id); continue; }
      const gone = Math.max(0, (down - GOES) / (FALLS - GOES));
      this.person({ ...a, action: "die", actionTime: down, vx: 0, vy: 0, vz: 0, held: null, hurt: Math.max(0, 0.8 - t * 1.4) }, d, frame, 0, 1 - gone * gone * 0.98);
    }
  }

  /** How an animal or creature stands in this frame. */
  private stand(a: ActorView, body: Body, frame: FrameView): Stand {
    if (body.posed === this.tick && body.stand) return body.stand;
    const cam = frame.camera, model = modelOf(a), beat = beatOf(a);
    beat.regard = regard(a, cam, frame.time);
    body.posed = this.tick;
    return standOf(body, model, a, beat, frame.time, this.carried.get(a.id) ?? 0, leapOf(a, frame.actors, modelOf));
  }

  /** The wanted level, or the closest one that is already built, so nobody is invisible while meshes are still being made. */
  private level(set: readonly Shelf[], want: Detail): Shelf {
    const built = (s: Shelf) => { for (const style of this.styles) if (!s.crowd.ready(style)) return false; return true; };
    if (built(set[want])) return set[want];
    for (const style of this.styles) if (this.orders.has(`${set[want].key}|${want}|${style}`)) this.forge.hurry(set[want].key, style, want, 2); else if (!this.again.has(lineOf(`${set[want].key}|${want}|${style}`))) this.order(set[want], style, 2);
    return set.find((s) => s.detail > want && built(s)) ?? set.find(built) ?? set[want];
  }
  private ownActor(frame: FrameView): ActorView | null {
    if (!frame.firstPerson) return null;
    if (this.localId !== undefined) return frame.actors.find((a) => a.id === this.localId) ?? null;
    let best: ActorView | null = null, least = 1.4;
    for (const a of frame.actors) if (a.kind === "maker") { const d = Math.hypot(a.x - frame.camera.x, a.z - frame.camera.z); if (d < least) { least = d; best = a; } }
    return best;
  }
  private put(s: Shelf, pose: Pose, at: Placed, last: Body["last"], fresh: boolean, beat: Pick<Beat, "tint" | "hurt">, seed: number, dye: readonly [number, number, number], heldIn?: StyleId): number {
    const slot = this.palette.take(pose.n);
    if (slot < 0 || !s.crowd.add(slot, heldIn)) { last.ready = false; return -1; }
    const sculpt = sculptOf(s.key), h = this.head;
    h.tint = beat.tint; h.hurt = beat.hurt; h.cell = isBaked(s.key) ? sculpt.voxel * (s.detail === 2 ? 2 : 1) : cubeOf(sculpt, s.detail); h.flutter = sculpt.scale * 0.05; h.phase = (seed * 2.39996) % 31.4; h.dye = dye;
    const own = h.stand; if (sculpt.block) h.stand = wearing(BLOCK[sculpt.block], own < 0.5);
    this.palette.header(slot, h); h.stand = own;
    if (!fresh) last.ready = false;
    this.palette.pose(slot, pose, at.place, at.spin, last, at.zoom);
    return slot;
  }
  /** One's own arms and what they hold. They need no help to be seen, so they get no edge light. On the land they cast nothing: that is for the body they belong to. */
  private firstPerson(frame: FrameView, a: ActorView, style: StyleId): void {
    // Sheets and tests may leave the sun out.
    const sun = style === "real" ? frame.sunDir as FrameView["sunDir"] | undefined : undefined; if (sun) this.back.begin(sun, frame.camera);
    const c = frame.camera, how = style === "pixel" ? "boxy" : "shaped", before = this.flame, feel = this.arm ? this.feel.now : this.feel.update(frame.time, c, a.vy, frame.held, this.calm).now;
    this.lightAt(c.x, c.y, c.z);
    if (before) this.head.lamp.copy(before);
    this.head.stand = 0; this.head.tint = a.tint ?? 0.5; this.head.hurt = a.hurt; this.head.dye = WHITE; this.flame = null;
    const hands = this.people.own(style, a, c, frame.held, this.head, feel, { dt: frame.dt, aspect: this.ctx!.camera?.aspect || 16 / 9, touch: this.ctx!.quality.mobile, ...this.view, calm: this.calm, room: this.room(c) });
    if (hands) this.carry(a, frame.held, hands, how === "boxy" ? 2 : 0, frame, this.own[how]);
    if (this.arm) this.flame = before; else this.arm = how;
    this.head.stand = 1;
    if (!sun) return;
    if (hands?.R) this.back.hand(hands.R); if (hands?.L) this.back.hand(hands.L);
    this.back.ahead(); if (sun.y > 0) this.ownShade(frame, a, style);
  }
  /**
   * The body one looks out of, and what it holds, for the shadow it throws on the land: nothing of it shows. Not when the view is still on its
   * way to the eyes, and not where no light of the sky gets to, which is most of a mine.
   */
  private ownShade(frame: FrameView, a: ActorView, style: StyleId): void {
    const c = frame.camera, way = this.way(a, frame), up = c.y - a.y - (way.off?.y ?? 0);
    if (a.action === "die" || !(this.ctx!.quality.shadowDistance > 0) || up > AT_EYES.up || up < 0 || Math.hypot(a.x + (way.off?.x ?? 0) - c.x, a.z + (way.off?.z ?? 0) - c.z) > AT_EYES.aside) return;
    this.headOf(a); if (this.light.x <= 0) return;
    const hands = this.people.shade(style, a, frame.dt, this.head, way, this.back); if (!hands) return;
    if (a.action === "glide") { this.castThing("wing", wingBetween(hands.R, hands.L), itemPose, "R"); return; }
    for (const { key, side } of carriedBy(a)) {
      const spot = placeIn(hands[side], itemModel(key), side);
      // One's own shadow lets go of the string for a punch as well.
      this.castThing(key, spot, handleOf(key) === "bow" ? drawBow(spot, a.action === "strike" ? null : stringHand(a, hands.R)) : itemPose, side);
    }
  }
  private castThing(key: string, spot: Placed, pose: Pose, side: "R" | "L"): void {
    const s = this.own.cast[side]; this.stock(s, `item:${key}`, 0);
    const at = this.put(s, pose, spot, { m: scratch, ready: false }, false, { tint: 0.5, hurt: 0 }, 0, WHITE, "real"), b = at < 0 ? null : this.boxesOf(s);
    if (b) this.back.lay(this.palette.data, at, b);
  }
  /** How far one can reach from the eye before something is in the way. */
  private room({ x, y, z }: FrameView["camera"]): (dx: number, dy: number, dz: number, far: number) => number {
    const world = this.ctx!.world, get = (x: number, y: number, z: number) => world!.get(x, y, z);
    return (dx, dy, dz, far) => (world && raycast(get, x, y, z, dx, dy, dz, far)?.distance) ?? Infinity;
  }
  private ground(frame: FrameView, look: readonly [number, number, number]): void {
    const c = frame.camera;
    let left = MAX_DROPS;
    for (const d of frame.drops) {
      const dx = d.x - c.x, dy = d.y - c.y, dz = d.z - c.z, far = Math.hypot(dx, dy, dz);
      if (far > (this.options.reach ?? DROP_REACH) || dx * look[0] + dy * look[1] + dz * look[2] < -3 && !this.options.reach || left <= 0) continue;
      let m = this.drops.get(d.id);
      const pose = idleItem(d.item);
      if (!m || m.last.m.length !== 12 * pose.n) this.drops.set(d.id, (m = newDrop(d, c, pose.n)));
      const fresh = m.seen === this.tick - 1, s = this.shelfFor(`item:${d.item}`); m.seen = this.tick;
      if (!s) continue;
      this.lightAt(d.x, d.y + 0.3, d.z);
      for (let copy = 0, n = copiesOf(d.count); copy < n && left > 0; copy++, left--) {
        // Only the first copy remembers where it was: the others hang on to it.
        this.put(s, pose, placeDrop(d, m, frame.time, itemModel(d.item), copy), copy ? { m: scratch, ready: false } : m.last, fresh, { tint: 0.5, hurt: 0 }, d.id, WHITE);
      }
      this.stats.items++;
    }
  }

  /** The simulation takes a beaten body out of the world at once. The picture lets it fall and fold up first. */
  private fold(id: number, body: Body, frame: FrameView): void {
    const left = body.left!, a = left.view, model = modelOf(a), c = frame.camera, d = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z), size = model.size.height * (model.fit?.zoom ?? 1);
    if (left.since < 0) left.since = frame.time;
    const t = frame.time - left.since, whole = model.folds!;
    // Too far to matter, or another world with another clock.
    if (t < 0 || t >= whole || d > 60) { body.left = undefined; return; }
    const gone = Math.max(0, (t - whole + 0.9) / 0.9), view: ActorView = { ...a, action: isBaked(a.kind) ? "die" : "rest", actionTime: isBaked(a.kind) && a.action === "die" ? a.actionTime + t : t, vx: 0, vy: 0, vz: 0, hurt: 0, y: isBaked(a.kind) ? a.y : a.y - 0.55 * t * t };
    const beat = beatOf(view), pose = poseBody(body, model, beat), at = placeActor(view, model);
    this.lightAt(view.x, view.y + size * 0.3, view.z, model.drinks);
    this.put(this.level(this.crowds.get(bodyKey(a))!, this.options.reach ? 0 : detailAt(d, size, this.small())), pose, { ...at, zoom: at.zoom * (1 - gone * gone) + 1e-3 }, body.last, t > 0, beat, id, this.dye(model, view));
  }
  /** Light of the place, and the nearest lantern anyone carries. */
  private lightAt(x: number, y: number, z: number, drunk = 0): void {
    const l = this.ctx!.lightAt(x, y, z, this.light);
    if (drunk) { l.y *= 1 - drunk; l.z *= 1 - drunk; l.w *= 1 - drunk; }
    const lamp = this.head.lamp.set(0, 0, 0, 0);
    let best = 7;
    for (const l of this.lit.length ? [...this.lit, ...this.lamps] : this.lamps) { const d = Math.hypot(l.x - x, l.y - y, l.z - z); if (d < best) { best = d; lamp.copy(l); } }
  }
  /**
   * Dyes are stored as a ratio to the colour the sculpt was painted in. Creatures carry a seeded tint.
   */
  private dye(model: ActorModel, { kind, tint = 0, tame }: ActorView): readonly [number, number, number] {
    if (tame && kind === "wolf") return COLLAR;
    const list = model.dyes;
    if (!list || list.length < 2) return WHITE;
    const pick = list[Math.min(list.length - 1, Math.floor(tint * list.length))], id = `${list[0]}${pick}`;
    let r = this.dyes.get(id);
    if (!r) { const a = new THREE.Color(list[0]), b = new THREE.Color(pick); this.dyes.set(id, (r = [b.r / Math.max(a.r, 0.004), b.g / Math.max(a.g, 0.004), b.b / Math.max(a.b, 0.004)])); }
    return r;
  }
  private forget(tick: number): void {
    for (const [id, b] of this.bodies) if (tick - b.seen > 240) this.bodies.delete(id);
    for (const [id, d] of this.drops) if (tick - d.seen > 240) this.drops.delete(id);
    for (const [id, k] of this.inHands) if (tick - k.seen > 240) this.inHands.delete(id);
    for (const id of this.slides.keys()) if (!this.people.has(id)) this.slides.delete(id);
  }
}
/** Mesh detail by distance and size: small screens go one step down. */
export function detailAt(d: number, size: number, small: boolean): Detail {
  const near: Detail = d < 3.5 + size * 3 ? 0 : d < 10 + size * 8 ? 1 : 2;
  return small ? (Math.min(2, near + 1) as Detail) : near;
}
/** Lanterns and other lights that light whoever holds them. */
const shines = (key: string): boolean => { const d = BLOCKS[BLOCK[key]]; return d !== undefined && d.glow[0] + d.glow[1] + d.glow[2] > 6; };
const scratch = new Float32Array(12 * idleItem("bow").n);
function shelf(key: string, detail: Detail, max: number, shadows: boolean, shells = 0): Shelf { return { key, detail, crowd: new Crowd(max, shadows, shells, key === ""), used: -1 }; }

/**
 * The game itself: title, worlds, the frame loop and everything that listens to it. The parts do not know each other;
 * they meet here. One frame reads the devices, runs the ticks that are due, tells everyone what happened and draws.
 */
import { DAY_TICKS, MOST, type FrameView, type SimEvent, type StyleId } from "../contract";
import { accountSkin } from "../content/avatars";
import type { ActorLayer, Mirror, RenderCore } from "./graphics";
import { importModule } from "../retry-module";
import { GraphicsLostError } from "../render/types";
import { AudioDirector } from "../audio";
import { InputHub, haptics, loadKeyLayout, surroundings, type Glass } from "../input";
import { soloBytes, type NewWorld, type PingKind } from "../net";
import type { OpenWorld, Platform, SdkParty, ShareResult, WorldCard, WorldsNews } from "../platform";
import { MAX_WORLDS } from "../platform";
import type { Mode, Preview, SimCue } from "../sim";
import { daylightAt, sunDirection } from "../sim/clock";
import { answers } from "../sim/hands";
import { REACH } from "../sim/tuning";
import { inAir, sets } from "./why";
import { drawFigure, GameUI, emptyState, hudFromSim, itemName, readSettings, t, type HomeView, type NewWorldChoice, type Question, type Settings, type UiHost } from "../ui";
import { shareWords, suggestName } from "../ui/words";
import { EditStore, GENERATOR_VERSION, encodeEdits, seedOf, toBase64 } from "../world";
import { CameraRig, drowned, overlook, type Shot } from "./camera";
import { Course, WorldBroken, type Ask, type Gate, type Hands, type Tell } from "./course";
import { inviteState, PartyWatch } from "./party-watch";
import { Friends, POINTS, SAYS, devDoor, endText, gateText, hostDoor, partyLine } from "./friends";
import { Helper } from "./helper";
import { Discovery } from "./discovery";
import { handsFree, marksOf, letsGo } from "./hold";
import { importLocal } from "./import-local";
import { Land, LandLoader, familyAt, tallAt } from "./land";
import { landOf } from "./land-version";
import { LaySwitch } from "./lay";
import { keepShared, readShared } from "./lessons";
import { Looks } from "./looks";
import { Quilt } from "./quilt";
import { firstSteps, firstView } from "./first-view";
import { CameraRoll } from "./photo";
import { FIRST_BAR, Session } from "./session";
import { frozen, newSeed, readOpening, readSeed, type Opening } from "./start";

/** The look of a first visit: the one everybody knows a game of blocks by, and the lightest to load. */
const FIRST_LOOK: StyleId = "pixel";
/** Blocks around the maker that must stand before the first step. */
const FIRM = 40;
/** Hours on the title: early morning, when a new Journey begins too. */
const TITLE_PHASE = 0.075;
const EYE = 1.58;

type Stage = "title" | "loading" | "play";

/** The title waits this long for the stored worlds before it shows without them. */
const SAVE_PATIENCE = 2_500;
/** What `Course` keeps over a reload of the page. */
const KEPT = "oc-course";
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const editsText = (edits: Uint8Array | null): string | null => (edits ? toBase64(edits) : null);
const overReload = (key: string) => ({ read(): string | null { try { return sessionStorage.getItem(key); } catch { return null; } }, write(text: string | null): void { try { if (text) sessionStorage.setItem(key, text); else sessionStorage.removeItem(key); } catch { /* then a reload starts on the title */ } } });
const kept = overReload(KEPT);
/** The picture was lost before this reload. After two crashes a browser may refuse graphics for two minutes, unless the player reloads the page there. */
const gone = overReload("oc-lost");

class GraphicsDownloadError extends Error {}
class GraphicsInitError extends Error {}
const graphicsUnavailable = (cause: unknown): boolean => cause instanceof DOMException && cause.name === "NotSupportedError";

/** Only fixed PlayDrop categories may leave the game. Keep driver errors in the local console. */
function failureCode(error: unknown): string {
  if (error instanceof GraphicsDownloadError) return "game_asset_download_failed";
  const renderer = error instanceof GraphicsInitError, cause = renderer ? error.cause : error;
  if (cause instanceof GraphicsLostError) return "game_render_failed: device_lost";
  const reason = cause instanceof TypeError ? "type_error" : cause instanceof RangeError ? "range_error"
    : graphicsUnavailable(cause) ? "not_supported"
    : cause instanceof DOMException && cause.name === "OperationError" ? "operation_error"
    : cause instanceof DOMException && cause.name === "InvalidStateError" ? "invalid_state" : "other";
  return `game_boot_failed: ${renderer ? "renderer_init" : "bootstrap"}:${reason}`;
}
/** Retry a failed module fetch once without reloading the page or losing the player's first press. */
async function loadGraphics() {
  const load = () => importModule("graphics", () => import("./graphics"));
  try { return await load(); } catch (error) { if (!(error instanceof TypeError)) throw error; }
  await wait(500);
  try { return await load(); } catch (cause) {
    throw new GraphicsDownloadError("Could not load graphics", { cause });
  }
}

export class App {
  readonly opening: Opening = readOpening();
  /** Captures and tests go straight into a world of their own. They read and write nothing of the player's. */
  private readonly direct = !!this.opening.play;
  readonly hub: InputHub;
  readonly ui: GameUI;
  readonly audio: AudioDirector;
  readonly looks: Looks;
  readonly friends: Friends;
  readonly rig = new CameraRig();
  actors: ActorLayer | null = null;
  core: RenderCore | null = null;
  land: Land | null = null;
  private terrain!: LandLoader;
  session: Session | null = null;
  /** Where the player is and what comes next. */
  readonly course: Course;
  /** Milliseconds since the page began, for reports. */
  readonly marks: Record<string, number> = {};

  private settings: Settings = readSettings(null);
  private quilt = new Quilt();
  /** Looks after the hands of the player in the world that runs. */
  private helper: Helper | null = null;
  private discovery: Discovery | null = null;
  /** Less motion was asked for, here or in the system. */
  private calm = false;
  /** What the player looked at in the last picture: a friendly creature answers a press by itself. */
  private aimed: "creature" | "other" = "other";
  /** Resolves with the renderer. It is there from the first moment on, because a world may be pressed before the renderer has even been asked for. */
  private readonly booted: Promise<RenderCore>; private bootDone!: (core: RenderCore) => void; private bootFailed!: (error: unknown) => void;
  /** The graphics are gone and on their way back. */
  private dark = false;
  /** Seconds the host has covered the game for, without a break. */
  private covered = 0;
  /** The player on the pack page. */
  private mirror: Mirror | null = null;
  private readonly lay: LaySwitch;
  private loadStarted: number | null = null;
  private retryDownload: (() => void) | null = null;
  private restarting: { code: string; loading: number | null } | null = null;
  private lookDone = 0; private directStage: Stage = "loading"; private dead = false;
  private readonly nextSeed = this.opening.seed ?? newSeed();
  private readonly photos = new CameraRoll();
  private clock = 0; private last = 0; private frames = 0; private quiet = 0;
  private shot: Shot = { x: 0, y: 80, z: 0, yaw: 0, pitch: 0, fov: 62 };
  private titleAt = { x: 0, y: 60, z: 0, look: { x: 0, z: -1 } };
  private slowAt = 0;
  private showReady!: () => void;
  /** The solo world that runs. */
  private running: string | null = null;
  private announcedCheckpoint = "";
  private danger = false;
  /** The land on screen belongs to a shared world and is not ours to keep. */
  private borrowed = false;
  /** The gate that is being opened, and whether the land behind it is here already. */
  private gate: Gate | null = null; private through = false;
  /** Where the maker stood and looked when we last asked, and when that changed. */
  private pose = ""; private stirredAt = 0;
  private readonly parties = new PartyWatch((p) => this.onParty(p));
  private invitation?: { owner: number; party: string; visit: number; question?: Question };

  constructor(private canvas: HTMLCanvasElement, root: HTMLElement, readonly platform: Platform) {
    const { host } = platform;
    this.booted = new Promise((done, failed) => { this.bootDone = done; this.bootFailed = failed; });
    this.booted.catch(() => undefined);
    this.hub = new InputHub({ surface: canvas, standalone: !platform.hosted, keys: this.settings.keys, pads: platform.pad });
    this.audio = new AudioDirector((x, y, z) => familyAt(this.land?.world, x, y, z), { tall: (x, y, z) => tallAt(this.land?.world, x, y, z) });
    this.audio.setLevels(this.settings); this.audio.setAllowed(host.audioAllowed);
    this.looks = new Looks(this.opening.style ?? FIRST_LOOK, (id) => { this.settings.look = id; this.keepSettings(); });
    this.friends = new Friends({
      pref: (key) => this.saves.pref(key), setPref: (key, value) => this.saves.setPref(key, value), say: (text) => this.ui.answer(text), announce: (text) => this.ui.announce(text),
      changed: () => this.showFriends(), moved: () => this.course.note(), ended: (why, code) => { console.warn(`[friends] the visit to ${code} ended: ${why ?? "no reason given"}`); this.course.ended(why, code); },
      // The new land is here, and only now the solo world we came from makes room for it.
      makeWorld: (seed, edits) => { this.putSoloAway(); this.session = null; this.dropLand(); this.land = new Land(this.core!, seed, toBase64(edits), this.terrain); this.land.inUse = true; this.borrowed = this.through = true; return this.land.world; },
    });
    this.ui = new GameUI({ root, hub: this.hub, host: this.host(), settings: this.settings, look: this.looks.now, locale: host.language, hosted: platform.hosted, says: SAYS, points: POINTS });
    this.looks.bindUi(this.ui);
    this.lay = new LaySwitch(this.hub, () => this.ui.answer(() => t("lay.on")));
    this.ui.touchLayer.area.parentElement!.append(this.lay.el);
    this.ui.onCalm = (less) => { this.calm = this.rig.calm = less; if (this.core) this.core.calm = less; };
    void loadKeyLayout().then(() => this.ui.keysKnown());
    this.course = new Course(this.hands());
    this.hub.on((e) => {
      if (e.type === "beyond") this.helper?.beyond(performance.now());
      else if (e.type === "walkSide") this.helper?.walkSide(performance.now());
      else if (e.type === "noRun" && !this.toldRun) { this.toldRun = true; this.ui.tell("run"); }
    });
    this.listen();
    if (this.opening.clean) this.ui.el.style.display = "none";
    void this.start().catch((error) => this.failed(error));
    requestAnimationFrame(this.frame);
  }
  private get saves() { return this.platform.saves; }
  /** Once in a visit is enough. */
  private toldRun = false;
  get stage(): Stage {
    if (this.dead) return "loading";
    if (this.direct) return this.directStage;
    const { place } = this.course;
    return place === "starting" || place === "title" ? "title" : place === "solo" || place === "shared" ? "play" : "loading";
  }

  // ---- Start -------------------------------------------------------------------------------------------------------

  private async start(): Promise<void> {
    const { platform, saves } = this;
    if (this.direct) {
      void this.boot();
      void platform.settled.then(() => platform.ready());
      await this.booted;
      if (await this.begin(this.opening.play!, this.nextSeed | 0, null, () => !this.dead)) this.directStage = "play";
      return;
    }
    const saveReady = Promise.race([saves.ready, wait(SAVE_PATIENCE)]);
    // Ordinary language files arrive with the first screen. A stalled request must never block play.
    if (this.ui.languageReady) await Promise.race([this.ui.languageReady, wait(350)]);
    this.showTitle(); this.mark("title");
    this.course.restore(kept.read(), Friends.returnCode());
    // Fetch the renderer alongside cloud saves. Its first look and detail still come from the player's settings.
    const preferences = saveReady.then(() => this.adoptSettings());
    void this.boot(preferences).then(() => this.preview());
    await preferences;
    const recover = async () => {
      await saves.ready;
      if (this.ui.languageReady) await Promise.race([this.ui.languageReady, wait(550)]);
      if (this.dead || platform.host.phase !== "play") return;
      try {
        const old = await importLocal(saves, undefined, { journey: t("worlds.first"), workshop: suggestName([]) },
          () => !this.dead && this.stage === "title", () => this.adoptSettings(),
          () => this.ui.ask({ title: t("save.strays"), text: t("save.legacyClaim"), yes: t("save.strays.yes"), no: t("friends.notNow") }));
        if (old.worlds) this.ui.say(() => t("save.imported"));
        if (old.waiting) this.ui.say(() => t("save.importFull"));
        if (old.unreadable) this.ui.say(() => t("save.legacyUnreadable"));
      } catch (error) { console.warn("[import] device storage is unavailable", error); }
      if (!this.dead) this.showHome();
    };
    platform.host.onPhase.on((phase) => { if (phase === "play") void recover(); });
    void recover();
    await platform.settled;
    this.showHome();
    // The title stands in full now, also while the land behind it is still growing.
    await Promise.race([this.ui.settled(), wait(700)]);
    platform.ready(); this.mark("ready");
    await this.findDoor();
  }
  /** Which gates there are, and what the host brought along. Runs again when the host turns up late. */
  private async findDoor(): Promise<void> {
    const { sdk } = this.platform;
    haptics.use(sdk?.haptics ?? null);
    this.friends.door = hostDoor(sdk) ?? this.friends.door ?? await devDoor(location.search);
    if (!this.dead) this.parties.bind(sdk?.social);
    if (this.platform.launch) this.course.link(this.platform.launch);
    this.course.hostKnown(!!this.friends.door);
    this.showHome();
  }
  onParty(party: SdkParty | null): void {
    // A launch may survive a brief missing snapshot. A choice about starting one must not.
    if (!party) this.forgetInvitation();
    this.course.party(party);
  }

  private async boot(preferences?: Promise<void>): Promise<void> {
    try { this.bootDone(await this.openCore(preferences)); }
    catch (error) {
      const unavailable = error instanceof GraphicsInitError && graphicsUnavailable(error.cause);
      if (!this.dead) this.failed(error, error instanceof GraphicsDownloadError ? "download" : gone.read() ? "lost" : unavailable ? "graphics" : "failed");
      this.bootFailed(error);
    }
  }
  /** Reloading a live PlayDrop frame would open a second SDK session. Leave the first press pending
   * while the player retries the module, even if the download failed before they chose a world. */
  private async graphics() {
    try { return await loadGraphics(); } catch (error) {
      if (this.dead || !this.platform.hosted || !(error instanceof GraphicsDownloadError)) throw error;
    }
    await new Promise<void>((resume) => {
      this.retryDownload = resume;
      this.sew();
    });
    this.loadStarted = performance.now();
    return loadGraphics();
  }
  private readonly retry = (): void => {
    const resume = this.retryDownload;
    if (!resume) return;
    this.retryDownload = null;
    this.ui.loading(0.05, "look");
    resume();
  };
  private async openCore(preferences?: Promise<void>): Promise<RenderCore> {
    if (this.direct) this.ui.loading(0.05, "look");
    this.loadStarted = performance.now();
    const [{ ActorLayer, Mirror, RenderCore, installCapture }] = await Promise.all([this.graphics(), preferences]);
    this.loadStarted = null;
    if (this.dead) throw new Error("Opening cancelled");
    this.terrain = new LandLoader();
    if (this.direct || (this.course.home && this.saves.worlds().length === 0)) {
      const { x, z } = this.opening;
      this.terrain.prepare(this.nextSeed | 0, FIRM + 8, x !== null && z !== null ? { x, z } : undefined);
    }
    const { quality } = this.settings, tier = this.opening.tier ?? (quality === "auto" ? undefined : quality);
    // After a fatal loss the browser can still be restarting its graphics process
    // when the host opens the next frame. Keep the saved look for the next normal start.
    let recovering = !!gone.read();
    const requested = this.looks.initialStyle();
    const first = recovering ? "pixel" : requested, gl = this.opening.backend === "webgl";
    // On a cold Real start, compiling the actors after the first frame leaves
    // the hands and even nearby enemies invisible while play has already begun.
    // Pixel can still overlap this short job with loading the first chunk.
    const early = first === "real" ? new ActorLayer({ localId: 1 }) : undefined;
    const open = (forceWebGL: boolean, style: StyleId) => RenderCore.open({
      dropLayer: early,
      canvas: this.canvas, style, tier, forceWebGL, conservativeStart: true,
      onStatus: (s) => { if (s.state === "ready") this.mark(s.id); this.looks.onStatus(s); this.lookDone = s.progress; this.sew(); },
      onSwitched: (id, ms) => this.looks.onSwitched(id, ms),
      onFatal: (message) => this.failed(new GraphicsLostError(message), "lost"),
      onLost: () => { this.dark = true; this.mirror?.renew(); this.looks.lost(); this.setHands(); },
      // Another look may stand in when the player's own does not start. That is not their choice, so it is not kept as one.
      onShow: (id, forcedPixel) => {
        this.dark = false; this.setHands();
        if (forcedPixel) this.ui.cancelPendingLook();
        this.looks.shown(id);
      },
    });
    // Ordinary failures get a single WebGL fallback. A refused context can be transient.
    // Wait only after an actual refusal and give a recovering browser more time.
    const delays = [450, 2500];
    let core: RenderCore, fallback = false, refusals = 0;
    for (;;) {
      // On the last retry let an automatic device use WebGPU if WebGL is unavailable.
      const forceGL = gl || ((fallback || recovering) && refusals < delays.length);
      try { core = await open(forceGL, fallback ? "pixel" : first); break; }
      catch (cause) {
        if (cause instanceof GraphicsLostError && !this.dead) {
          recovering = true;
          gone.write("yes");
        }
        const pause = graphicsUnavailable(cause) && (recovering || refusals === 0) ? delays[refusals++] : undefined;
        if (this.dead || ((gl || fallback) && !pause)) {
          early?.dispose();
          throw new GraphicsInitError(fallback ? "Graphics retry failed" : "Graphics startup failed", { cause });
        }
        if (pause) {
          await wait(pause);
          if (this.dead) { early?.dispose(); throw new Error("Opening cancelled"); }
        }
        // A WebGPU canvas cannot switch to WebGL. Keep the world, first click and chosen style on the same app.
        console.warn("Retrying graphics on WebGL 2", cause);
        const next = this.canvas.cloneNode(false) as HTMLCanvasElement;
        this.hub.mouse.replaceSurface(next);
        this.canvas.replaceWith(next);
        this.canvas = next;
        this.looks.resetStatus();
        this.lookDone = 0;
        fallback = true;
      }
    }
    if (this.dead) { core.dispose(); early?.dispose(); throw new Error("Opening cancelled"); }
    gone.write(null);
    if (!this.opening.tier && quality !== this.settings.quality) core.setTier(this.settings.quality);
    this.actors = early ?? new ActorLayer({ localId: 1 });
    const { wardrobe } = this.actors.people;
    wardrobe.profiles.library = this.platform.sdk?.libs?.avatarKit;
    this.mirror = new Mirror(wardrobe, (...args) => core.portrait(...args));
    if (!early) core.setDropLayer(this.actors);
    core.calm = this.calm;
    core.hold(frozen(this.opening));
    this.core = core;
    this.looks.bindCore(core);
    this.prepareAvatar();
    installCapture(core, new Promise((done) => { this.showReady = done; }));
    this.mark("renderer");
    return core;
  }

  /** Start fitting the host's choice while terrain loads. A slow or offline
   * library must never hold up entering the world. */
  private prepareAvatar(): void {
    const { actors, core } = this, style = core?.styles.active;
    if (!actors || !style || !actors.people.wardrobe.profiles.library) return;
    const { people } = actors;
    const request = () => {
      if (this.dead || this.actors !== actors || core.styles.active !== style) return;
      const who = this.platform.host.who;
      people.prepareSkin(style, accountSkin(who.skin, who.userId));
    };
    if (people.wardrobe.moves) request();
    else void people.ready(style).then(request);
  }

  /** The world that a press on the title most likely opens, shown behind it and ready to be entered. */
  private async preview(): Promise<void> {
    const { core, saves } = this, { visit } = this.course, latest = saves.worlds().find((w) => !landOf(w.gen));
    if (!core || !this.course.home) return;
    const world = latest ? await saves.load(latest.id).catch(() => null) : null, seed = world?.seed ?? this.nextSeed | 0, edits = editsText(world?.edits ?? null);
    if (!this.course.home || visit !== this.course.visit || this.land?.matches(seed, edits)) return;
    this.dropLand();
    try { this.land = new Land(core, seed, edits, this.terrain); } catch { this.land = new Land(core, this.nextSeed, null, this.terrain); }
    const { spawn, look } = this.land.world;
    this.titleAt = { x: spawn.x, y: spawn.y, z: spawn.z, look };
  }

  private showTitle(): void {
    this.ui.setCrew(null); this.ui.setBanner(null);
    this.showHome();
    this.ui.go("title");
    if (!this.land) void this.preview();
  }
  private dropLand(): void { this.land?.dispose(); this.land = null; this.borrowed = false; this.ui.liveBackdrop(false); }
  private showHome(): void { if (!this.direct) this.ui.setHome(this.home()); }
  private home(): HomeView {
    const { saves, platform, friends, course } = this, { status } = saves, worlds = saves.worlds(), { who } = platform.host;
    const startParty = who.userId != null && inviteState(course.snapshot, who.userId) === "ready";
    return {
      worlds: worlds.map(({ id, name, mode, day, seed, at, held, gen, swap, copies }) => ({ id, name, mode, day, seed, at, held, swap, copies, land: landOf(gen) })), max: MAX_WORLDS, canCreate: saves.canCreate, broken: saves.unreadable(),
      save: { state: status.state, savedAt: status.savedAt, used: status.limit ? status.bytes / status.limit : 0, held: worlds.filter((w) => w.held).map((w) => w.name), unread: !!status.unread },
      player: who.name, canSignIn: platform.canSignIn, running: this.running,
      shared: {
        door: friends.door ? "open" : course.looking ? "looking" : "none", party: this.parties.available, busy: friends.busy, worlds: friends.door ? friends.worlds : [],
        waiting: friends.door ? course.waiting : null, startParty,
        coming: startParty ? t("friends.waiting") : partyLine(course.snapshot, who.userId),
      },
    };
  }
  private showFriends(): void { this.ui.setCrew(this.friends.crew); this.ui.setBanner(this.friends.banner); }

  /** Only the host can replace its running frame. First let the player recover this world on the device. */
  private restart(code: string, loading: number | null = null): void {
    // A fatal error takes priority over a pending retry. They can share the save.
    if (this.restarting) {
      if (loading === null) this.restarting = { code, loading };
      return;
    }
    this.restarting = { code, loading };
    const saved = () => {
      const request = this.restarting!;
      this.restarting = null;
      // A slow import can still finish, fail, be cancelled or start over before the save completes.
      if (request.loading !== null && (this.core || this.retryDownload || this.loadStarted !== request.loading ||
          this.stage !== "loading" || (!this.platform.canReloadPage && !this.platform.sdk))) return;
      this.platform.restart(request.code);
    };
    void this.saves.beforeReload().then(saved, saved);
  }
  private readonly stalled = (): void => {
    if (this.loadStarted !== null) this.restart("game_asset_download_failed", this.loadStarted);
  };
  private failed(error: unknown, how: "failed" | "lost" | "download" | "graphics" = "failed"): void {
    console.error(error);
    if (this.dead) return;
    this.dead = true; this.parties.clear(); this.terrain?.dispose();
    this.audio.destroy();
    if (how === "lost") gone.write("yes");
    this.looks.dispose();                              // nobody looks at pictures any more
    const code = failureCode(error);
    this.course.failed();
    const retry = this.platform.canReloadPage ? () => this.restart(code) : null;
    this.ui.loading(1, how, retry);
    if (retry && this.platform.hosted) {
      const off = this.platform.onInit.on(() => { off(); this.ui.loading(1, how); });
    }
    if (this.platform.sdk) this.restart(code);
    else if (!this.core?.running) this.platform.fail(code);
  }

  // ---- Solo worlds ---------------------------------------------------------------------------------------------------

  private create({ name, seed, mode }: NewWorldChoice): void {
    if (!this.course.home) return;
    if (!this.saves.canCreate) { this.ui.answer(() => t("worlds.full", { max: MAX_WORLDS })); return; }
    const world = this.saves.create({ name: name || (mode === "workshop" ? suggestName(this.saves.worlds().map((w) => w.name)) : t("worlds.first")), seed: seed ? seedOf(readSeed(seed)) : this.saves.worlds().length ? newSeed() : this.nextSeed | 0, gen: GENERATOR_VERSION, mode });
    this.course.open(world.id);
  }
  /** Its houses would stand in the ground or in the air, so it stays closed and as it is. The player says what becomes of it. */
  private async askLand({ id, name, gen }: WorldCard): Promise<void> {
    const kind = landOf(gen) === "newer" ? "worlds.askNewer" : "worlds.askOlder";
    if (await this.ui.ask({ title: t(kind, { name }), text: t(`${kind}.note`), yes: t("worlds.yesDelete"), no: t("worlds.keep"), danger: true })) { this.saves.remove(id); this.showHome(); }
  }
  /** Opened from a page the question comes at once, before anything else goes away. */
  private openWorld(id: string): void {
    const w = this.saves.worlds().find((x) => x.id === id);
    if (w && landOf(w.gen)) void this.askLand(w); else this.course.open(id);
  }
  private async openSolo(id: string, still: () => boolean): Promise<boolean> {
    // A world that is loaded again still stands around the maker. Its old maker stops here.
    this.session = null; this.running = null;
    this.sew();
    const world = await this.saves.load(id);
    // Every other way in ends here too: a reload in the middle of a world, or a newer save from another device.
    if (landOf(world.gen)) { if (still()) await this.askLand(world); return false; }
    await this.booted;
    return still() && await this.begin(world.mode, world.seed, world, still);
  }

  /** Resolves with false when the player stayed out, or when nobody waits for this world any more. */
  private async begin(mode: Mode, seed: number, saved: OpenWorld | null, still: () => boolean): Promise<boolean> {
    const core = this.core!, edits = editsText(saved?.edits ?? null), o = this.opening;
    const near = this.land?.matches(seed, edits) === true;
    if (!near) { this.dropLand(); this.land = new Land(core, seed, edits, this.terrain); }
    const land = this.land!, { world } = land;
    let state = saved?.state ?? null, session: Session;
    try {
      if (saved?.damaged.includes("state")) throw new Error("The stored state cannot be read");
      session = new Session({ world, mode, state, name: "Maker" });
    } catch (error) {
      if (!saved) throw error;
      console.warn("The maker of this world could not be read", error);
      const go = await this.ui.ask({ title: t("save.stateBroken"), text: t("save.stateBroken.note"), yes: t("save.stateBroken.yes"), no: t("friends.notNow") });
      if (!go || !still()) return false;
      if (!saved.damaged.includes("state")) saved.damaged.push("state");       // the original stays in the save
      state = null; session = new Session({ world, mode, name: "Maker" });
    }
    const { sim, sim: { player } } = session;
    this.quilt = new Quilt();
    const mine = state as { quilt?: unknown; learned?: unknown; recent?: unknown } | null;
    this.quilt.load(mine?.quilt);
    this.help(session, mine === null ? [] : Array.isArray(mine.learned) ? mine.learned as string[] : "all", mine?.recent, !!state);
    if (state) { this.hub.yaw = player.yaw; this.hub.pitch = player.pitch; this.hub.selectSlot(player.slot); }
    else { this.hub.yaw = Math.atan2(-world.look.x, -world.look.z); this.hub.pitch = -0.08; this.hub.selectSlot(0); }
    if (o.x !== null && o.y !== null && o.z !== null) {
      Object.assign(player, { x: o.x, y: o.y - EYE, z: o.z, px: o.x, py: o.y - EYE, pz: o.z, peak: o.y, flying: mode === "workshop" });
    }
    if (o.yaw !== null) this.hub.yaw = o.yaw;
    if (o.pitch !== null) this.hub.pitch = o.pitch;
    if (o.time !== null) sim.dayTick = Math.round(o.time * DAY_TICKS) % DAY_TICKS;
    const frameTree = !state && mode === "journey" && o.x === null && o.yaw === null && o.pitch === null;
    if (!await this.arrive(session, land, near, still, frameTree, frameTree && !this.direct && !saved?.edits && !saved?.damaged.length)) return false;
    if (saved) {
      this.running = saved.id;
      this.saves.play(saved, () => this.draft(session, land));
      // A look into a world is not worth a save. A new one is, and so is one that had to be mended.
      if (!saved.state || saved.damaged.length) this.saves.touch();
      this.pose = "";
      if (saved.damaged.some((d) => d !== "state")) this.ui.say(() => t("save.damaged"));
    }
    this.walk();
    return true;
  }
  /** Captures and tests want the bare picture, so nobody is taught there. */
  private help(session: Session, learned: readonly string[] | "all", recent?: unknown, restored = false): void {
    const { ui } = this;
    const existing = this.direct || restored || !!this.saves.pref("shownLooks") || this.saves.worlds().length > (session.shared ? 0 : 1) || learned.length > 0 ||
      Object.keys(readShared(this.saves.pref("lessons"))).length > 0;
    this.discovery = this.direct ? null : new Discovery(session.sim, this.saves, this.platform.milestones,
      session.shared ? "party_join" : restored ? "continue_world" : "new_world", existing);
    this.helper = new Helper({
      sim: session.sim, world: this.land!.world, hub: this.hub, command: (c) => session.command(c), learned: this.direct ? "all" : learned, recent,
      ui: {
        refuse: (why, item) => ui.refuse(why && (() => t(`no.${why}`, { item: item ? itemName(item) : "" }))),
        agree: () => ui.agree(), name: (key, none) => ui.nameIt(key && itemName(key), none),
      },
    });
  }
  /** Every page goes away and the maker may move. */
  private walk(): void {
    this.gate = null; this.slowAt = 0;
    this.lay.reset();
    this.ui.play();
    this.setHands();
  }

  /** The land streams around the maker from the next frame on; the loading page follows it. Then the maker may walk. */
  private async arrive(session: Session, land: Land, near: boolean, still: () => boolean, frameTree = false, fresh = false): Promise<boolean> {
    const { player } = session.sim, from = near && Math.hypot(this.shot.x - player.x, this.shot.z - player.z) < 60 ? { ...this.shot } : null;
    this.session = session;
    // Creative begins with something to build with. An empty bar would leave a newcomer with nothing to press.
    if (session.sim.mode === "workshop" && !this.direct && session.sim.player.slots.every((s) => !s)) FIRST_BAR.forEach((item, to) => session.command({ type: "take", item, count: 64, to }));
    await land.world.ready(player.x, player.z, FIRM);
    if (!still()) return false;
    if (frameTree) {
      const start = fresh && firstSteps(land.world, player, land.world.look);
      if (start) {
        Object.assign(player, start, { px: start.x, py: start.y, pz: start.z, peak: start.y });
        this.hub.yaw = start.yaw; this.hub.pitch = start.pitch;
      } else {
        const eye = { x: player.x, y: player.y + EYE, z: player.z };
        const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
        this.hub.yaw = firstView(land.world, eye, land.world.look, this.lens(), aspect).yaw;
      }
    }
    await this.painted();
    if (!still()) return false;
    land.inUse = true;
    // Give a new Survival player a steady target from the first touch.
    if (from && !fresh) this.rig.glideFrom(from, 1.3);
    this.looks.prime();
    this.mark("play");
    return true;
  }
  /** Two frames on screen: the regions that just arrived are uploaded and the first picture is not a hitch. */
  private painted(): Promise<void> {
    const at = this.frames + 3;
    return new Promise((done) => { const look = () => (this.frames >= at || document.hidden || this.platform.host.paused ? done() : setTimeout(look, 8)); look(); });
  }

  private draft({ sim }: Session, land: Land) {
    return { edits: land.world.exportEdits(), mode: sim.mode, day: sim.days + 1, ticks: sim.tick, state: { ...sim.snapshot(), quilt: this.quilt.save(), ...this.helper?.save() } };
  }
  /** Saves the running solo world and lets go of it. Its land stays for a while: the title shows it. */
  private putSoloAway(): void {
    const { session, land } = this;
    if (!this.running || !session || !land || session.shared) return;
    void this.saves.close();
    const p = session.sim.player;
    land.edits = land.world.exportEditsText(); land.inUse = false;
    this.titleAt = { x: p.x, y: p.y, z: p.z, look: { x: -Math.sin(this.hub.yaw), z: -Math.cos(this.hub.yaw) } };
    this.session = null; this.running = null;
  }
  /** `foreign`: the save has already put that world away for its owner. Nothing of it may reach the next player. */
  private putAway(foreign: boolean): void {
    if (this.friends.play) void this.friends.leave();
    if (!foreign) this.putSoloAway();
    this.session = null; this.running = null; this.gate = null;
    // The land of a shared world is not ours to keep, so the player's own takes its place. Still in use means not saved.
    if (foreign || this.borrowed || this.land?.inUse) this.dropLand();
  }
  private leave(): void { this.course.leave(); }

  /** Something about the player's worlds came from outside: the first list, another device, somebody signing in or out. */
  private onWorlds({ why, added, reload }: WorldsNews): void {
    if (this.direct) return;
    if (why === "switched") this.ui.discardLanguageChoice();
    if (why !== "changed") this.adoptSettings();
    if (why === "switched") this.course.switched();
    if (why === "signed-in" && added.length) this.ui.answer(() => t("save.joined", { n: added.length }));
    if (reload && reload === this.running) this.course.outdated(reload);
    this.showHome();
    if (this.course.home) { void this.preview(); this.course.look(); }
  }
  private takeStrays(mine: boolean): void {
    const n = this.saves.strays().length;
    if (mine) { this.saves.adoptStrays(); this.ui.answer(() => t("save.joined", { n })); } else this.saves.refuseStrays();
    this.showHome();
  }

  // ---- Shared worlds -------------------------------------------------------------------------------------------------

  private async openGate(gate: Gate, still: () => boolean): Promise<void> {
    const { friends } = this;
    this.gate = gate; this.through = false; this.sew();
    let create: NewWorld | undefined, bring: Uint8Array | undefined;
    if (gate.fresh) create = { seed: gate.fresh.seed ? seedOf(readSeed(gate.fresh.seed)) : newSeed(), mode: gate.fresh.mode, name: gate.fresh.name || t("worlds.first") };
    else if (gate.bring) try { ({ create, bring } = await this.pack(gate.bring)); } catch (error) { console.warn("The world could not be packed", error); throw new WorldBroken(); }
    await this.booted;
    if (!still()) return;
    const play = await friends.enter({ ...this.course.way(gate), create, bring });
    if (!still()) return;
    const session = new Session({ world: this.land!.world, mode: play.info.mode, sim: play.sim }), { player } = play.sim;
    play.sim.friendSteps = true;                          // the sound knows whose steps they are
    this.quilt = new Quilt();
    this.quilt.shared(this.land!.world);
    this.help(session, readShared(this.saves.pref("lessons"))[play.code] ?? []);
    // What the room takes back is shown. The guest's own count of it goes on.
    const { ledger } = play.sim, counted = ledger.onRefused;
    ledger.onRefused = (x, y, z) => { counted?.(x, y, z); if (this.friends.play === play) this.helper?.refused(performance.now()); };
    this.hub.yaw = player.yaw; this.hub.pitch = player.pitch; this.hub.selectSlot(player.slot);
    if (!await this.arrive(session, this.land!, false, still)) return;
    if (friends.play !== play) return;                    // the room has ended the visit meanwhile, and `Course` sees that nobody is here
    this.walk(); this.showFriends();
    // Party members already accepted an invite. Show the code only to someone setting up manual sharing.
    if (!gate.party && (gate.fresh || gate.bring)) this.ui.go("friends");
  }
  /** A copy of a solo world, ready for the journey. The world itself stays as it is. */
  private async pack(id: string): Promise<{ create: NewWorld; bring?: Uint8Array }> {
    await this.saves.ready;                               // a gate that was kept over a reload may be here before the list is
    const { session, land } = this, card = this.saves.worlds().find((w) => w.id === id);
    if (!card) throw new Error("world_not_found");
    if (landOf(card.gen)) throw new Error("other_land");
    const create: NewWorld = { seed: card.seed, mode: card.mode, name: card.name };
    if (session && land && id === this.running) return { create, bring: soloBytes(land.world, session.sim.snapshot()) };
    const w = await this.saves.load(id);
    if (!w.state) return { create };
    const { quilt: _seen, learned: _learned, recent: _used, ...state } = w.state as { quilt?: unknown; learned?: unknown; recent?: unknown };
    return { create, bring: soloBytes({ exportEdits: () => w.edits ?? encodeEdits(new EditStore(), w.seed, w.gen) }, state as Parameters<typeof soloBytes>[1]) };
  }
  /** What `Course` moves. All the words are here, and none of the rules. */
  private hands(): Hands {
    const { platform } = this, { host } = platform;
    return {
      showTitle: () => this.showTitle(),
      openSolo: (id, still) => this.openSolo(id, still),
      knock: (gate, still) => this.openGate(gate, still),
      stopKnock: () => this.friends.cancel(),
      stands: () => !!this.session && !this.friends.busy && (this.friends.play ? this.session.sim === this.friends.play.sim : !this.borrowed && this.running !== null),
      goOn: () => this.walk(),
      putAway: (foreign) => this.putAway(foreign),
      ask: (q) => this.askFor(q),
      hush: () => { this.forgetInvitation(); this.ui.withdraw(); },
      tell: (what) => this.tellPlayer(what),
      changed: () => { this.showFriends(); this.showHome(); this.checkInvitation(); },
      reload: () => this.restart("game_boot_failed: level_init:other"),
      letLie: () => this.saves.letLie(),
      keep: (text) => kept.write(text),
      // The plain door for tests lets everybody in, and there PlayDrop has no say.
      who: () => ({ signedIn: host.who.signedIn || (!!this.friends?.door && !platform.sdk), userId: host.who.userId }),
      free: () => this.ui.current === "title",
      running: () => this.running,
      here: () => this.friends.play?.code ?? null,
      roomId: () => this.friends.play?.roomId ?? null,
      lasts: () => this.friends.crew?.saved !== false,
      atLimit: () => this.friends.atLimit,
      chooseShared: () => this.ui.go("friends"),
      offerSeed: (seed, mode) => this.ui.offerWorld(String(seed), mode),
      strays: () => this.saves.strays().length > 0,
      takeStrays: (mine) => this.takeStrays(mine),
    };
  }
  private askFor(q: Ask): Promise<boolean | null> {
    const { ui } = this, no = t("friends.notNow"), { place } = this.course;
    if (q.kind === "reuse") return ui.ask({
      title: t("friends.reuse", { name: q.name || q.code }),
      text: t("friends.reuse.note", { code: q.code }),
      yes: t("friends.reuse.yes"), no: t("friends.reuse.no"), focusDialog: true,
    });
    if (q.kind === "bring") return ui.ask({ title: t("friends.askBring", { name: this.saves.worlds().find((w) => w.id === this.running)?.name ?? "" }), text: t("friends.askBring.party"), yes: t("friends.bringYes"), no: t("friends.openNew"), focusDialog: true });
    if (q.kind === "invite") return ui.ask({ title: t("friends.askInvite"), text: place === "shared" && this.friends.crew?.saved === false ? `${t("friends.askInvite.note")} ${t("friends.unsaved")}` : t(place === "solo" ? "friends.askInvite.solo" : place === "shared" ? "friends.askInvite.shared" : "friends.askInvite.note"), yes: t("friends.goThere"), no, focusDialog: true });
    if (q.kind === "strays") return ui.ask({ title: t("save.strays"), text: t("save.strays.note", { names: this.saves.strays().map((w) => w.name).join(", ") }), yes: t("save.strays.yes"), no: t("save.strays.no") });
    if (q.kind === "elsewhere") return ui.ask({ title: t("save.elsewhere"), text: t(this.saves.worlds().some(w => w.id === this.running && w.swap) ? "save.two" : "save.elsewhere.note"), yes: t("save.elsewhere.yes"), no: t("common.back") });
    const yes = { again: t("gate.retry"), own: t("gate.ownWorld"), reload: t("gate.reload"), ok: t("common.ok") }[q.offer];
    return ui.ask({ title: t(q.inside ? "gate.ended" : "gate.title"), text: q.inside ? endText(q.why) : q.late ? t("gate.partyRoom") : q.follow && q.why === "world_not_found" ? t("gate.partyLate") : gateText(q.why, q.worlds), yes, no: q.offer === "ok" ? null : t("common.back") });
  }
  private tellPlayer(what: Tell): void {
    const words = { closed: "friends.closed", looking: "gate.looking", signIn: "gate.signIn", switched: "save.switched", visitOver: "gate.switched", reload: "save.reload", broken: "save.broken", seedWaits: "worlds.linkLater", partyOver: "friends.partyOver", leaderGone: "friends.leaderGone", withParty: "friends.withParty" } as const;
    const next = what === "reload" && this.saves.worlds().find(w => w.id === this.running)?.recovery;
    const split = next && this.announcedCheckpoint !== next;
    if (split) this.announcedCheckpoint = next;
    this.ui.answer(() => t(split ? "save.two" : words[what]));
  }
  private async readyToInvite(valid = () => true): Promise<boolean> {
    const { play } = this.friends;
    if (!play?.info.locked) return true;
    if (!play.canLock) { this.ui.answer(() => t(play.info.ownerLock ? "friends.ownerLock" : "gate.world_locked")); return false; }
    const open = await this.ui.ask({ title: t("friends.openGate"), text: t("friends.openGate.note"), yes: t("friends.openGate.yes"), no: t("common.back"), focusDialog: true });
    if (!open || play !== this.friends.play || !valid()) return false;
    if (await this.friends.openForInvite(play)) return true;
    this.ui.answer(() => t("signals.wait"));
    return false;
  }
  private forgetInvitation(): void {
    const q = this.invitation?.question;
    delete this.invitation;
    if (q) this.ui.withdraw(q);
  }
  /** Closing PlayDrop's waiting card stops automatic launch. Offer the leader one fresh choice
   * when the first friend actually arrives, only for that same visit, account and party. */
  private checkInvitation(): void {
    const waiting = this.invitation;
    if (!waiting) return;
    const { snapshot, visit } = this.course;
    const state = inviteState(snapshot, waiting.owner);
    if (waiting.visit !== visit || snapshot?.partyId !== waiting.party || this.platform.host.who.userId !== waiting.owner || !state) return this.forgetInvitation();
    if (state !== "ready") {
      const q = waiting.question;
      delete waiting.question;
      if (q) this.ui.withdraw(q);
      return;
    }
    if (waiting.question) return;
    const world = this.friends.crew?.name;
    waiting.question = {
      title: t("friends.waiting"), text: world ? t("friends.reuse", { name: world }) : t("friends.waiting.note"),
      yes: t("title.friends"), no: t("friends.notNow"), focusDialog: true,
    };
    const question = waiting.question;
    void this.ui.ask(question).then((yes) => {
      if (this.invitation !== waiting || waiting.question !== question) return;
      this.forgetInvitation();
      const party = this.course.snapshot;
      if (yes && this.course.visit === waiting.visit && this.platform.host.who.userId === waiting.owner &&
          party?.partyId === waiting.party && inviteState(party, waiting.owner) === "ready") void this.inviteParty(waiting.party);
    });
  }
  private async inviteParty(expectedParty?: string): Promise<void> {
    this.forgetInvitation();
    const owner = this.platform.host.who.userId;
    const own = !this.friends.play && this.friends.atLimit;
    if (own) {
      const yes = await this.askFor({ kind: "reuse", code: own.code, name: own.name });
      if (owner !== this.platform.host.who.userId || this.friends.play) return;
      if (!yes) { if (yes === false) this.ui.go("friends"); return; }
      if (!await this.course.beforeParty(own.code)) return;
    }
    const { visit } = this.course;
    const valid = () => this.course.visit === visit && this.platform.host.who.userId === owner &&
      (!expectedParty || (owner != null && this.course.snapshot?.partyId === expectedParty && inviteState(this.course.snapshot, owner) === "ready"));
    if (this.friends.play?.info.locked && !await this.readyToInvite(valid)) return;
    if (!valid()) return;
    // Reusing a world entered play just before opening the host's picker. Give clicks back to the
    // host even when the browser is still granting that world's request for pointer lock.
    this.hub.mouse.freePointer();
    const closed = await this.parties.open(this.platform.sdk?.social).catch(() => this.ui.answer(() => t("gate.unreachable")));
    const party = this.course.snapshot;
    if (!closed || owner == null || owner !== this.platform.host.who.userId || visit !== this.course.visit || !party?.partyId) return;
    const state = inviteState(party, owner);
    if (state === "alone" || state === "connecting") this.invitation = { owner, party: party.partyId, visit };
  }
  private async invite(): Promise<void> {
    const c = this.friends.crew;
    if (!c || (c.locked && !await this.readyToInvite())) return;
    const done = await this.platform.share.room({ text: t("friends.inviteText", { name: c.name }), room: c.code });
    this.shareSaid(done);
  }
  private shareSaid(done: ShareResult, seed?: number): void {
    if (done !== "cancelled") this.ui.answer(() => shareWords(done, seed));
  }
  private ping(kind: PingKind): void {
    const play = this.friends.play, p = play?.sim.player;
    if (!play || !p) return;
    let at = { x: p.x, y: p.y, z: p.z };
    if (kind !== "here") {
      const { yaw, pitch } = this.hub, flat = Math.cos(pitch), hit = this.land!.world.raycast(p.x, p.y + EYE, p.z, -Math.sin(yaw) * flat, Math.sin(pitch), -Math.cos(yaw) * flat, 60);
      if (!hit) { this.ui.say(() => t("signals.far")); return; }
      at = hit;
    }
    if (!play.ping(kind, at.x, at.y, at.z)) this.ui.say(() => t("signals.wait"));
  }

  // ---- What the interface and the page ask for -----------------------------------------------------------------------

  private host(): UiHost {
    const { platform } = this, together = () => this.friends.play;
    return {
      // What is moved, made or eaten in a page counts at once, also when the maker has not taken a step yet.
      command: (c) => { this.session?.command(c); if (c.type === "take" && c.count > 0) this.helper?.took(c.item); if (this.running && c.type !== "closeContainer") this.saves.touch("later"); },
      postcard: {
        capture: (id, signal) => this.photos.take(id, signal),
        share: async (image) => {
          const { session, land } = this;
          if (!session || !land) return;
          const done = session.shared
            ? await platform.share.picture({ image, text: t("photo.message") })
            : await platform.share.world({ image, seed: land.world.seed, mode: session.sim.mode, text: t("worlds.shareText") });
          if (this.session !== session || done === "cancelled") return;
          if (done === "copied") this.ui.answer(() => t("photo.linkOnly"));
          else if (done === "failed") this.ui.answer(() => t("photo.shareFailed"));
        },
        finish: (ids) => this.core?.styles.retireOnPhone(ids),
      },
      worlds: {
        open: (id) => { this.audio.unlock(); this.openWorld(id); },
        create: (choice) => { this.audio.unlock(); this.create(choice); },
        rename: (id, name) => this.saves.rename(id, name),
        swap: (id, expected) => {
          if (this.saves.swap(id, expected)) this.openWorld(id);
          else this.ui.answer(() => t("save.reload"));
        },
        remove: (id) => this.saves.remove(id),
        share: (id) => { const w = this.saves.worlds().find((x) => x.id === id); if (w) void platform.share.world({ text: t("worlds.shareText"), seed: w.seed, mode: w.mode }).then((done) => this.shareSaid(done, w.seed)); },
      },
      friends: {
        open: (choice) => { this.audio.unlock(); this.course.enter("bring" in choice ? { bring: choice.bring } : { fresh: choice }); },
        join: (code) => { this.audio.unlock(); this.course.enter({ code }); },
        forget: (code) => { this.friends.forget(code); this.showHome(); },
        party: () => { void this.inviteParty(); },
        invite: () => void this.invite(),
        lock: (on) => { if (!together()?.lock(on)) this.ui.answer(() => t("signals.wait")); },
        sendAway: (id) => { if (!together()?.sendAway(id)) this.ui.answer(() => t("signals.wait")); },
        forgive: () => { const done = together()?.forgive(); this.ui.answer(() => t(done ? "friends.forgiven" : "signals.wait")); },
        remove: () => { if (!together()?.removeWorld()) this.ui.answer(() => t("signals.wait")); },
        emote: (id) => { if (!together()?.emote(id)) this.ui.say(() => t("signals.wait")); },
        ping: (kind) => this.ping(kind as PingKind),
      },
      signIn: (reason) => void platform.signIn(reason),
      freeLooks: () => this.discovery?.skip(),
      pickLook: (id) => {
        if (this.session) this.actors?.people.prepare(id, this.session.view().actors);
        this.looks.pick(id);
      },
      figure: (canvas, look) => { if (!this.mirror?.show(canvas, this.looks.now, { ...look, avatar: this.session?.view().actors[0]?.avatar })) drawFigure(canvas, look); },
      settings: (s, changed) => this.change(s, changed),
      resume: () => { this.audio.unlock(); },
      leave: () => this.leave(),
      wake: () => undefined,                              // the maker already stands at home; closing the page goes on
      match: () => this.helper?.match(performance.now()),
      recent: () => this.helper?.recent.list ?? [],
      almanac: () => (this.session?.sim.mode === "journey" ? this.session.sim.almanac() : null),
      cue: (cue) => this.audio?.cue(cue),
      paused: () => platform.host.paused || this.dark,
    };
  }
  private change(s: Settings, changed: keyof Settings): void {
    this.settings = { ...s, look: this.settings.look };
    this.keepSettings();
    if (changed === "master" || changed === "music" || changed === "effects" || changed === "ambience") this.audio.setLevels(s);
    else if (changed === "quality") this.core?.setTier(s.quality);
    else if (changed === "thirdPerson") this.rig.setBehind(s.thirdPerson);
  }
  private keepSettings(): void { if (!this.direct) this.saves.setPref("settings", this.settings); }
  /** Settings travel with the save. They arrive after the first screen, and again with every other player. */
  private adoptSettings(): void {
    const stored = this.saves.pref("settings");
    if (stored === undefined) return;
    const next = readSettings(stored);
    if (JSON.stringify(next) === JSON.stringify(this.settings)) return;
    this.settings = next;
    this.audio.setLevels(next); this.core?.setTier(next.quality);
    this.rig.setBehind(next.thirdPerson);
    this.ui.loadSettings(next);
    const look = this.opening.style ?? next.look;
    // A saved choice supersedes an unfinished request, including a return to the active look.
    if (look) this.looks.restore(look);
  }
  /** Nothing would be interrupted now. PlayDrop's review card waits for such a moment. */
  get atEase(): boolean { return this.stage === "play" && !this.ui.blocking && !this.danger && !this.session?.shared; }

  private listen(): void {
    const { host } = this.platform;
    // Sound may only start inside a gesture, and a phone may take it away again; every press asks once more.
    for (const type of ["pointerdown", "pointerup", "keydown"]) window.addEventListener(type, () => this.audio.unlock(), { capture: true, passive: true });
    // Pinching and the long-press menu belong to the page, not to a game.
    for (const type of ["gesturestart", "contextmenu"]) document.addEventListener(type, (e) => e.preventDefault());
    // The platform parks the save on every pause by itself.
    host.onPause.on(() => {
      if (!this.platform.hosted && this.stage === "play" && !this.ui.blocking && !this.direct && !this.session?.shared) this.ui.go("pause");
      this.hub.setMode("menu");
    });
    // In a shared world the room keeps everything, so it has to hear of the last blocks. One listener for as long as the page lives, whatever visit it is.
    this.platform.onAway.on(() => this.friends.play?.sendRest());
    const listen = () => {
      if (this.dead) return;
      this.parties.bind(this.platform.sdk?.social);
      this.showHome();
    };
    host.onSession.on(listen);
    host.onResume.on(() => { listen(); this.setHands(); });
    host.onAudio.on((on) => this.audio.setAllowed(on));
    host.onLanguage.on((tag) => this.ui.setLocale(tag));
    host.onCorners.on((corners) => this.ui.setCorners(corners));
    this.ui.setCorners(host.corners);
    host.onWho.on(() => { this.prepareAvatar(); this.showHome(); this.course.who(); this.checkInvitation(); });
    this.platform.onSdk.on((sdk) => {
      if (this.actors) this.actors.people.wardrobe.profiles.library = sdk.libs?.avatarKit;
      this.prepareAvatar();
      void this.findDoor();
    });
    let was = this.saves.status.state;
    this.saves.onStatus.on(({ state }) => {
      this.showHome();
      // Trouble is said once, when it begins. The badge on every page keeps saying it.
      if (state !== was && this.running && (state === "none" || state === "full" || state === "newer")) { const names = this.home().save.held.join(", "); this.ui.say(() => t(`save.${state}.note`, { names })); }
      was = state;
    });
    this.saves.onWorlds.on((news) => this.onWorlds(news));
  }

  // ---- One frame ---------------------------------------------------------------------------------------------------

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const { core } = this;
    if (core && !core.due(now)) return;
    const dt = Math.min(0.25, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.setHands();
    if (this.platform.host.paused) {
      this.underCover(dt);
      return;
    }
    this.covered = 0;
    this.clock += Math.min(dt, 0.1);
    this.hub.update(dt);
    const view = this.session ? this.playFrame(this.session, dt) : this.titleFrame(dt);
    if (this.land) { this.land.stream(view.camera.x, view.camera.z, view.camera.yaw); this.land.take(this.stage === "play" ? undefined : 24); }
    if (core?.running && this.land) {
      core.render(view);
      // Ready is the title screen. Only the first controllable, presented world frame counts here.
      if (this.discovery && this.session && !this.session.paused && this.stage === "play" &&
          this.marks.ready && !this.rig.arriving && !this.ui.blocking && !this.dark && !document.hidden && this.platform.host.phase === "play" &&
          !core.styles.switching && core.styles.active) {
        const party = this.friends.play;
        this.discovery.playing(core.styles.active, !!party && party.crew.some(c => c.id !== party.you && !c.away));
      }
      this.photos.expose(this.canvas, core.styles.active, core.styles.switching);
      this.frames++; this.settle();
    }
    this.audio.update(view);
    this.slow(now);
  };

  /**
   * The host covers the game: no steps and no pictures. A shared world goes on. Its maker lets go of everything and is away after that, so the
   * room looks after them as it does for a hidden page: nothing bites them, and they do not run out of breath under water.
   */
  private underCover(dt: number): void {
    this.covered += dt;
    if (this.session?.shared && this.stage === "play" && letsGo(this.covered)) this.run(this.session, dt);
  }

  /** In a world the hands are free or they are not, whatever came and went before. Everywhere else the pages say so. */
  private setHands(): void {
    if (this.stage !== "play") return;
    this.hub.setMode(handsFree({ playing: true, covered: this.platform.host.paused, page: this.ui.blocking, dark: this.dark }) ? "play" : "menu");
  }

  /** Where the next block would stand, for a renderer that draws it. Only a finger needs to see that beforehand. */
  private setMarks({ sim, shared }: Session): void {
    const core = this.core as (RenderCore & { plan?(at: Preview | null, glass: boolean): void }) | null;
    core?.plan?.(marksOf(sim, { hidden: this.ui.blocking || this.dark || this.opening.clean, full: shared && this.friends.worldFull }), this.hub.device === "touch");
  }

  private playFrame(session: Session, dt: number): FrameView {
    const { sim } = session, { world } = this.land!, live = this.stage === "play";
    // A shared world goes on for as long as we wait in it for a party to get its room. Its maker stands still meanwhile.
    if (!live && session.shared && session.sim === this.friends.play?.sim) this.run(session, dt);
    if (live) {
      session.paused = this.ui.waits || this.dark || (this.opening.still && this.quiet > 0);
      this.helper?.look(dt, this.ui.current);
      const { events, cues } = this.run(session, dt);
      this.discovery?.after(events);
      for (const m of this.helper?.after(events, cues, performance.now(), this.aimed) ?? []) haptics.play(m);
      if (!this.direct) { if (session.shared) this.platform.watchShared(events, sim); else this.platform.watch(events, sim, performance.now() - this.stirredAt < 1500); }
    }
    if (!session.shared) {
      const who = this.platform.host.who;
      session.sim.profileSkin = accountSkin(who.skin, who.userId);
    }
    const v = session.view(), camera = this.rig.play(v, this.hub, this.lens(), dt, world, this.session!.sim.player.ride !== 0);
    this.shot = camera;
    const first = this.rig.atEyes;
    if (live) {
      const workshop = sim.mode === "workshop";
      const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight), said = sim.hud(), { helper } = this;
      helper?.goals.take(said.guide, helper.heard(said.notice, performance.now()), sim);
      let guide = helper ? helper.goals.goal : said.guide;
      if (helper && guide?.id === "wood" && !guide.have && this.settings.hints && !this.direct && !this.ui.blocking && !this.danger) {
        const marker = helper.wood.point(world, v.eye, this.hub.yaw, dt);
        if (marker) guide = { ...guide, marker };
      }
      const hud = hudFromSim({ hud: helper ? { ...said, guide } : said, view: v, camera, melee: sim.meleeAim, shoulder: first ? undefined : { eye: v.eye, distance: sim.aim?.distance }, aspect, known: sim.cards, world, brazier: (x, y, z) => sim.brazierAbove(x, y, z), flying: sim.player.flying, online: session.shared });
      if (session.shared) { hud.tags = this.friends.tags(v.actors, camera, aspect); hud.friend = this.friends.way(sim.player, camera, aspect); }
      if (helper) { hud.said = this.dark ? { id: "dark", text: t(session.shared ? "looks.lost.shared" : "looks.lost") } : helper.goals.said; hud.lessons = helper.lessons.open(4, this.hub.laying); hud.later = helper.lessons.waiting(hud.lessons); if (hud.goal) hud.goal.begun = helper.goals.begun; }
      this.aimed = hud.aim === "friend" || hud.aim === "creature" ? "creature" : "other";
      this.danger = hud.hush > 0.15 || hud.health < MOST.health * 0.4;
      if (this.settings.hints && this.discovery) {
        hud.hideDiscovery = this.danger || this.dark || hud.resting;
        const guiding = !this.ui.blocking && !this.ui.preparingLook && !hud.hideDiscovery &&
          !session.paused && !document.hidden && !this.rig.arriving && this.platform.host.phase === "play";
        // Debit only time spent with the earned action on screen. For example,
        // opening the current survival goal temporarily replaces that button.
        hud.discovery = this.discovery.view(guiding ? dt : 0, this.ui.showingOffer);
        if (guiding && hud.discovery?.target === "voxel" && hud.discovery.done > 0) {
          this.looks.prepareFirstLook(navigator as Navigator & { deviceMemory?: number });
        }
      }
      this.ui.update(hud);
      this.lay.update(sim.player.slots[this.hub.slot]?.item);
      const hand = sim.player.slots[this.hub.slot]?.item ?? null, puts = sets(hand);
      const glass: Glass = {
        box: () => this.canvas.getBoundingClientRect(), lens: camera, reach: workshop ? REACH.workshop : REACH.dig,
        aim: sim.aim, foe: sim.meleeAim?.hostile, sets: puts,
        taps: (at) => puts || (!sim.meleeAim?.armed && !inAir(hand)) || answers(sim, at.x, at.y, at.z),
      };
      this.hub.guide(surroundings(sim.player, v, world, glass));  // what a thumb is aiming at, and what the ground does ahead
      this.setMarks(session);
      if (this.ui.current === "map") { const map = this.quilt.view(sim, this.hub.yaw); this.ui.setMap(session.shared ? { ...map, marks: [...map.marks, ...this.friends.marks()] } : map); }
    } else this.sew();
    return {
      time: this.clock, dt: Math.min(dt, 0.1), dayPhase: v.dayPhase, sunDir: v.sunDir, daylight: v.daylight, hush: v.hush, underwater: drowned(camera, world), region: v.region,
      camera, actors: v.actors, drops: v.drops, target: this.ui.blocking || this.opening.clean ? null : v.target, held: v.held, firstPerson: first, grapple: v.grapple,
    };
  }

  private titleFrame(dt: number): FrameView {
    const world = this.land?.world;
    if (world) this.shot = overlook(this.titleAt, this.titleAt.look, this.calm ? 0 : this.clock, world);
    const near = world?.isLoaded(this.shot.x, this.shot.z) && this.land!.regions > 12;
    if (near && this.stage === "title") { this.ui.liveBackdrop(true); if (!this.marks.live) this.mark("live"); if (this.land!.settled) this.looks.prime(); }
    if (this.stage === "loading") this.sew(); else this.ui.update(emptyState());
    return {
      time: this.clock, dt: Math.min(dt, 0.1), dayPhase: TITLE_PHASE, sunDir: sunDirection(TITLE_PHASE), daylight: daylightAt(TITLE_PHASE), hush: 0, underwater: false,
      region: world?.regionAt(this.shot.x, this.shot.z) ?? "plains", camera: this.shot, actors: [], drops: [], target: null, held: null, firstPerson: true,
    };
  }

  /** Vertical angle. A tall phone would otherwise look through a slit. */
  private lens(): number {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    return this.opening.fov ?? this.settings.fov + (aspect < 1 ? (1 - aspect) * 26 : 0);
  }

  /** The only hand that writes on the loading page: the look first, then the gate, then the land that has really arrived. */
  private sew(): void {
    if (this.dead) return;
    if (this.stage !== "loading") return;
    const { gate } = this, back = this.course.place === "knocking" ? this.giveUp : null;
    if (this.retryDownload) { this.ui.loading(1, "download", this.retry, back); return; }
    if (!this.core) {
      // A stalled request might never reject. A slow download can still complete while the button is visible.
      const stalled = this.loadStarted != null && performance.now() - this.loadStarted >= 20_000;
      const retry = stalled && !this.restarting && (this.platform.canReloadPage || this.platform.sdk);
      this.ui.loading(0.05 + this.lookDone * 0.35, stalled ? "slow" : "look", retry ? this.stalled : null, back);
      return;
    }
    if (gate && !this.through) { this.ui.loading(0.4, gate.follow ? "party" : gate.back ? "back" : "gate", null, back); return; }
    if (!this.land) { this.ui.loading(0.4, "world", null, back); return; }
    const { done, total } = this.land.world.progress;
    // Play begins long before the last hill stands, so the seam runs on what is needed first.
    this.ui.loading(0.4 + 0.6 * Math.min(1, done / Math.max(1, Math.min(total, 16))), "world", null, back);
  }
  private readonly giveUp = (): void => this.course.giveUp();

  /** The ticks of one frame. Everybody who wants the small signs gets the same ones. */
  private run(session: Session, dt: number): { events: SimEvent[]; cues: SimCue[] } {
    const core = this.core as (RenderCore & { sign?(c: SimCue): void }) | null;
    return session.frame(dt, (tick) => { const i = this.hub.sample(tick); return this.helper?.saw(i) ?? i; }, (c) => { this.audio.sign(c); core?.sign?.(c); }, (e) => this.tell(e));
  }
  private tell(e: SimEvent): void {
    this.core?.handle(e); this.audio.event(e);
    if (e.type === "hit") {
      if (e.striker !== undefined && e.striker === this.session?.sim.player.id) this.ui.event(e);
    } else if (e.type !== "hurt" || e.target === this.session?.sim.player.id) this.ui.event(e);
    if (e.type === "blockChanged") this.quilt.blockChanged(e.edit.x, e.edit.y, e.edit.z, e.edit.state);
  }

  /** Work that would be wasted sixty times a second. */
  private slow(now: number): void {
    if (now < this.slowAt) return;
    this.slowAt = now + 200;
    const { session } = this;
    if (!session || this.stage !== "play") { if (this.stage === "title" && this.core) this.looks.warmIcons([]); return; }
    const { sim } = session;
    if (this.helper?.slow(0.2)) this.keepHelp();
    this.quilt.visit(this.land!.world, sim.player.x, sim.player.z);
    // Walking is worth a save now and then. A maker who only stands there is not: with the same world open elsewhere, every save here is news there.
    const { x, y, z, yaw, pitch, slot } = sim.player, pose = [x, y, z, yaw, pitch, slot].join();
    if (pose !== this.pose) { if (this.pose) { this.stirredAt = now; if (this.running) this.saves.touch("later"); } this.pose = pose; }
    this.looks.warmIcons(sim.player.slots.flatMap((s) => (s ? [s.item] : [])));
  }

  /** What was learned and used last travels with the world. A shared world is not ours, so there the lessons go with the player. */
  private keepHelp(): void {
    if (this.running) { this.saves.touch("later"); return; }
    const { play } = this.friends, kept = this.helper!.save();
    if (play && !this.direct) this.saves.setPref("lessons", keepShared(readShared(this.saves.pref("lessons")), play.code, kept.learned));
  }

  /** Captures wait until the whole view stands and the actors have their bodies. */
  private settle(): void {
    if (this.quiet > 0 || !this.actors || !this.land?.settled || (this.direct && this.stage !== "play")) return;
    this.quiet = 1;
    const at = this.frames + 12, style = this.core!.styles.active!;
    const wait = () => { if (this.frames >= at) { this.mark("settled"); this.showReady(); } else requestAnimationFrame(wait); };
    void Promise.race([this.actors.ready(style), new Promise((done) => setTimeout(done, 8000))]).then(wait);
  }

  private mark(name: string): void { this.marks[name] ??= Math.round(performance.now()); }
}

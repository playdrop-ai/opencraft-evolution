import { SLOT, type SimEvent, type StyleId } from "../contract";
import { itemDef } from "../content/items";
import { RECIPE } from "../content/recipes";
import type { HubEvent, Nav } from "../input/actions";
import type { InputHub } from "../input/hub";
import { haptics } from "../input/haptics";
import { keyLabel, setHoldWords, setKeyWords } from "../input/prompts";
import type { TouchLayer } from "../input/touch";
import { data, flag, h, svg } from "./dom";
import { focusFirst, moveFocus, trapTab } from "./focus";
import { Hotbar } from "./hud/bar";
import { DiscoveryCard } from "./hud/discovery";
import { Hands } from "./hud/hands";
import { Line, untilMorning } from "./hud/line";
import { Notes, read, type Words } from "./hud/notes";
import { signVars } from "./hud/signs";
import { Sleep } from "./hud/sleep";
import { Blows } from "./hud/blows";
import { Crosshair, Goal, Pin, type Box } from "./hud/status";
import { Banner, Tags } from "./hud/tags";
import { Vitals } from "./hud/vitals";
import { icon } from "./icons";
import { standInIcon } from "./item-art";
import { showFrom, type ShowIcon } from "./pictures";
import { DEFAULT_SETTINGS, EMPTY_HOME, type BannerView, type CrewView, type HomeView, type HudState, type LookStatus, type MapView, packCalls, type Question, type Settings, type UiHost } from "./model";
import { Later, Questions } from "./questions";
import { AlmanacPage } from "./screens/almanac";
import { AskSheet } from "./screens/ask";
import { PackPage } from "./pack/page";
import { FaintPage, LoadingPage, PausePage, TitlePage } from "./screens/full";
import { FriendsPage, SignalsPage, type SignalChoice } from "./screens/friends";
import { HelpPage } from "./screens/help";
import { guidedLook, LooksPage } from "./screens/looks";
import { MapPage } from "./screens/map";
import type { JournalTab, Page, ScreenId, UiContext } from "./screens/screen";
import { SettingsPage } from "./screens/settings";
import { WorldsPage } from "./screens/worlds";
import { lettersOfOurOwn } from "./letters/font";
import { barUnit, countDot, layoutOf, letterSizes, packSizes, type Layout, type PackPlace } from "./sizes";
import { saveWords } from "./words";
import { language, onLanguage, pickLanguage, setLanguage, t, type TextKey } from "./text";
import "./css/index.css";

export interface UiOptions {
  root: HTMLElement;
  hub: InputHub;
  host: UiHost;
  /** URL of an item picture. Defaults to simple built-in drawings. */
  iconFor?: (item: string) => string;
  settings?: Settings;
  look?: StyleId;
  /** BCP 47 tag from the host or browser, used while the language setting is "auto". */
  locale?: string;
  /** On PlayDrop the host owns Escape and pausing, so our own pause button and screen stay away. */
  hosted?: boolean;
  /** False when a live world is drawn behind the title. */
  titleBackdrop?: boolean;
  /** What can be said and pointed at in a shared world. */
  says?: readonly SignalChoice[]; points?: readonly SignalChoice[];
}

const ICONS: Record<JournalTab, string> = { worlds: "cube", friends: "friends", map: "map", almanac: "almanac", looks: "looks", settings: "gear", help: "help" };
/** What the journal holds on the title, and what it holds in a world. The pack has a page of its own. */
const AT_HOME: readonly JournalTab[] = ["worlds", "friends", "looks", "settings", "help"];
const OUT_THERE: readonly JournalTab[] = ["map", "almanac", "friends", "looks", "settings", "help"];
const HEADS: Record<JournalTab, TextKey> = { worlds: "worlds.title", friends: "friends.title", map: "map.title", almanac: "almanac.title", looks: "looks.title", settings: "set.title", help: "help.title" };
/** The lamps of the ring come first. The one after them is the lamp far below. */
const RING = 4;
const isTab = (s: ScreenId): s is JournalTab => s in ICONS;
/** Opens the signals in a shared world. Free among the default keys; a player who binds it to something else keeps that. */
const SIGNAL_KEY = "KeyJ";
/** Milliseconds in which a double press ends. On the title the next thing under the finger may be a new world. */
const DEAF = 400;
/** Pixels between the two halves of a double press. Whoever presses somewhere else on the new page means it. */
const SAME_SPOT = 48;

export const emptyState = (): HudState => ({
  mode: "journey", health: 20, food: 20, air: 1, armor: 0, resting: false, hush: 0, flying: false, day: 1, dayPhase: 0.1, region: "",
  slots: new Array(41).fill(null), grid: new Array(9).fill(null), slot: 0, known: new Set(), open: null, dig: 0, aim: "none", goal: null, boosts: [], waylampsLit: 0, online: false,
});

/** The whole interface. The game pushes state in with update() and events in with event(); intents leave through UiHost. */
export class GameUI {
  readonly el: HTMLElement;
  /** Fingers land here. Pass to hub.attachTouch(); done for you in the constructor. */
  readonly touchLayer: TouchLayer;
  /** The name on the button of the pack. It shows only while the next step lies in there. */
  private readonly packWord: HTMLElement;
  private readonly ctx: UiContext;
  private screen: ScreenId = "";
  private brushUntil = 0;
  private sawLooks = false;
  /** Where Back leads from a journal page opened off the title or pause screen. */
  private parent: ScreenId = "";
  private readonly pages: Record<Exclude<ScreenId, "">, Page>;
  private readonly stage = h("div", { class: "oc-stage" });
  private page: Page | null = null;
  private readonly discovery = new DiscoveryCard(() => {
    const d = this.ctx.state.discovery;
    if (this.blocking || !d || this.ctx.queued) return;
    if (d.ready) this.pickLook(d.target);
    else if (d.hint === "craft" || d.hint === "timber") { this.go("pack"); (this.pages.pack as PackPage).toggleBook(true); }
    else this.go("looks");
  }, () => this.ctx.cue("make"));
  private readonly vitals = new Vitals(); private readonly bar: Hotbar; private readonly goal = new Goal(() => { this.goal.toggle(this.el.classList.contains("is-crowded")); this.ctx.cue("move"); });
  /** The way back to things that a faint has cost. */
  private readonly lost = new Pin("pack", " is-lost", 52);
  /** The way to a friend, for two who have just come together. */
  private readonly friend = new Pin("friends", " is-friend", 52);
  private readonly dock: HTMLElement; private readonly cross = new Crosshair(); private readonly notes: Notes; private readonly sleep = new Sleep(() => this.host.command({ type: "rest" }));
  private readonly rail = h("div", { class: "oc-rail" });
  private readonly tags = new Tags(); private readonly banner = new Banner();
  private readonly hands: Hands; private readonly line = new Line();
  /** Words that a marker in the world must not lie under, and whether they have to be measured again. */
  private boxes: Box[] = []; private moved = true; private noted = -1; private dockHigh = 0;
  /** The answer that is up on an open page. */
  private answered: Words = "";
  /** Tabs beside the open page. None on pages that stand alone. */
  private hung = 0;
  private readonly signalThumb = h("button", { class: "oc-thumb signal", type: "button", tabindex: "-1", on: { click: () => this.go("signals") } }, icon("signal", 26));
  private asking: AskSheet | null = null;
  private readonly questions = new Questions((q) => this.showQuestion(q));
  /** What had the focus and what the keys did before the first of the open questions. */
  private before: { focus: HTMLElement | null; mode: ReturnType<InputHub["getMode"]> } | null = null;
  private readonly later = new Later(() => this.typing);
  /** The words around the page have to be drawn again as well. */
  private wholly = false;
  /** A world is running. */
  private inWorld = false;
  private badge: HTMLElement | null = null;
  private readonly hush = h("div", { class: "oc-hush" }); private readonly hurt = h("div", { class: "oc-hurt" }); private readonly blows = new Blows();
  private readonly probe = h("div", { class: "oc-probe" });
  private safe = { t: 60, r: 60, b: 60, l: 60 };
  private width = 0; private height = 0;
  private lastHealth = Infinity; private hurtLeft = 0; private hushShown = -1; private lastTime = 0;
  /** The station whose page was just closed. The sim needs a tick to agree, and must not open it again meanwhile. */
  private shutBox: string | null = null;
  private lastFocus: HTMLElement | null = null;
  /** Presses on the title that were made before this moment are the second half of a double press on the page before it. */
  private deafUntil = 0;
  private pressedAt = { x: -1e6, y: -1e6 };
  private readonly offs: (() => void)[] = [];
  private readonly hub: InputHub; private readonly host: UiHost;

  constructor(private readonly options: UiOptions) {
    const { hub, host } = options;
    this.hub = hub; this.host = host;
    const showIcon: ShowIcon = (img, item, soon) => this.ctx.showIcon(img, item, soon);
    const waiting = (): LookStatus => ({ state: "waiting", progress: 0 });
    const self = this;
    this.ctx = {
      host, hub, showIcon: showFrom(options.iconFor ?? standInIcon), state: emptyState(), settings: structuredClone(options.settings ?? DEFAULT_SETTINGS), look: options.look ?? "pixel", queued: null,
      looks: { pixel: waiting(), voxel: waiting(), toon: waiting(), real: waiting() }, map: null, home: EMPTY_HOME, crew: null, layout: "wide", hosted: options.hosted ?? false,
      get playing() { return self.inWorld; }, ask: (q) => this.ask(q),
      set(key, value) { self.applySetting(key, value); }, go: (s) => this.go(s), close: () => this.close(), cue: (name) => host.cue?.(name), sizeFor: (place, book) => this.sizeFor(place, book),
    };
    this.ctx.looks[this.ctx.look] = { state: "ready", progress: 1 };
    const pick = (id: StyleId) => this.pickLook(id);
    this.pages = {
      title: new TitlePage(this.ctx, pick, options.titleBackdrop ?? true), pause: new PausePage(this.ctx), faint: new FaintPage(this.ctx), loading: new LoadingPage(),
      pack: new PackPage(this.ctx), map: new MapPage(this.ctx), almanac: new AlmanacPage(this.ctx), looks: new LooksPage(this.ctx, pick), settings: new SettingsPage(this.ctx), help: new HelpPage(this.ctx),
      worlds: new WorldsPage(this.ctx), friends: new FriendsPage(this.ctx), signals: new SignalsPage(this.ctx, options.says ?? [], options.points ?? []),
    };
    this.bar = new Hotbar(showIcon, (slot) => hub.selectSlot(slot), () => { if (hub.device !== "pad") host.match?.(); }, (slot) => {
      if (!this.screen && !this.asking && hub.getMode() === "play" && hub.slot === slot) host.command({ type: "dropStack", slot, count: 1 });
    });
    this.hands = new Hands(hub);
    this.notes = new Notes(showIcon);
    this.dock = h("div", { class: "oc-dock" }, this.bar.held, this.vitals.el, this.bar.el);

    const { layer, el: touchEl, word } = buildTouchLayer();
    this.touchLayer = layer; this.packWord = word;
    this.el = h("div", { class: "oc-ui", "data-screen": "", "data-style": this.ctx.look, "data-device": hub.device, "data-mode": "journey", "data-layout": "wide" },
      this.hush, this.hurt, this.blows.el, this.tags.el, touchEl, this.goal.marker, this.lost.el, this.friend.el,
      h("div", { class: "oc-hud" }, this.cross.el as unknown as Node, this.goal.el, this.discovery.el, this.dock, this.rail),
      this.hands.el, this.line.el, this.sleep.el, this.banner.el, this.notes.el, this.notes.call, this.probe, this.stage);
    touchEl.append(this.signalThumb);
    options.root.append(this.el);
    const cancelHud = () => this.bar.cancelTouch();
    layer.cancelHud = cancelHud;
    window.addEventListener("blur", cancelHud);
    document.addEventListener("visibilitychange", cancelHud);
    this.offs.push(() => window.removeEventListener("blur", cancelHud), () => document.removeEventListener("visibilitychange", cancelHud));
    hub.attachTouch(layer);

    this.offs.push(hub.on((e) => this.onHub(e)), onLanguage(() => this.relabel()));
    const watch = new ResizeObserver(() => this.layout());
    watch.observe(this.el);
    this.offs.push(() => watch.disconnect());
    const calm = matchMedia("(prefers-reduced-motion: reduce)"), onCalm = () => this.applyMotion();
    calm.addEventListener("change", onCalm); this.offs.push(() => calm.removeEventListener("change", onCalm));
    this.el.addEventListener("keydown", (e) => { if (this.screen || this.asking) trapTab(this.asking?.el ?? this.stage, e); this.fieldKey(e); });
    // No page is drawn again under a finger, a mouse button or a key that is down on it, or while somebody types there.
    const pressKey = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") this.later.press(); }, letGo = () => this.later.release();
    this.stage.addEventListener("pointerdown", () => this.later.press(), true); this.stage.addEventListener("keydown", pressKey, true);
    this.stage.addEventListener("click", (e) => {
      // Keys and controllers press what has the focus, and that has moved on by itself: for them there is no other spot.
      const again = e.detail === 0 || Math.hypot(e.clientX - this.pressedAt.x, e.clientY - this.pressedAt.y) < SAME_SPOT;
      if (again && e.timeStamp < this.deafUntil) { e.stopImmediatePropagation(); e.preventDefault(); } else if (e.detail) this.pressedAt = { x: e.clientX, y: e.clientY };
    }, true);
    this.stage.addEventListener("focusout", () => setTimeout(() => this.later.go(), 0));
    for (const type of ["pointerup", "pointercancel", "keyup", "blur"]) { window.addEventListener(type, letGo, true); this.offs.push(() => window.removeEventListener(type, letGo, true)); }
    const onKey = (e: KeyboardEvent) => this.signalKey(e);
    window.addEventListener("keydown", onKey); this.offs.push(() => window.removeEventListener("keydown", onKey));
    // The open page hears a key before anybody else, or the browser would press a button with the one that splits a stack.
    const pageKey = (e: KeyboardEvent) => { if (this.screen && !this.asking && this.page?.key?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); this.hub.keyed(); } };
    window.addEventListener("keydown", pageKey, true); this.offs.push(() => window.removeEventListener("keydown", pageKey, true));
    for (const key of Object.keys(this.ctx.settings) as (keyof Settings)[]) this.applySetting(key, this.ctx.settings[key], true);
    const online = () => {
      if ((this.pages.settings as SettingsPage).failedLanguage) {
        this.chooseLanguage(this.manualLanguage ?? this.ctx.settings.language, !this.manualLanguage);
      }
    };
    window.addEventListener("online", online);
    this.offs.push(() => window.removeEventListener("online", online));
    this.dress(); this.relabel();
    this.layout();
  }

  // ---- state coming in ----

  /** Once a frame. `now` in milliseconds. */
  update(state: HudState, now = performance.now()): void {
    const ctx = this.ctx;
    ctx.state = state;
    if (this.brushUntil && (now >= this.brushUntil || this.blocking || ctx.queued || state.health <= 0)) this.endOffer();
    // A page may be open before the first word about the world, and in Creative the journal has other tabs.
    if (this.screen && this.hung && this.tabsNow.length !== this.hung) this.again(true);
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000)); this.lastTime = now;
    data(this.el, "mode", state.mode); data(this.el, "online", state.online ? "yes" : "no");
    flag(this.el, "is-asleep", state.resting);
    const signs = `${state.mode} ${state.online}`;
    if (signs !== this.signs) { this.signs = signs; this.moved = true; }
    this.tags.update(this.screen ? undefined : state.tags, this.width, this.height, this.safe);
    this.syncOpen(state.open?.station ?? null);
    this.hub.tapAction = state.aim === "creature" || (state.swing && state.aim !== "kindle") ? "dig" : "place";
    this.hub.holdAction = state.aim === "kindle" ? "place" : "dig";
    if (this.screen) this.page?.update?.();
    else {
      if (this.vitals.update(state, now)) this.moved = true;
      this.bar.update(state, now); this.cross.update(state); this.sleep.update(state);
      const said = this.line.update(state.resting ? null : state.said, now, untilMorning(state.dayPhase)); // the page of the bed says it already
      // Words and lessons share one place. While the game speaks the lessons wait, and so they do under a question or in bed.
      const learn = this.ctx.settings.hints && !this.line.up && !this.asking && !state.resting, stood = this.goal.up;
      if (this.hands.update(learn ? state.lessons : undefined, learn ? this.room : 0, now, state.aim !== "none", state.later)) this.moved = true;
      flag(this.el, "calls-pack", this.hub.device === "touch" && this.ctx.settings.hints && packCalls(state));
      if (this.goal.update(state.goal, this.width, this.height, this.safe, now, this.boxes) || said || stood !== this.goal.up) this.moved = true;
      const task = this.ctx.settings.hints && !state.hideDiscovery && !this.asking && !this.ctx.queued && !this.goal.requested ? state.discovery : undefined;
      const guided = this.discovery.up;
      if (this.discovery.update(task, this.hub, this.ctx.look)) this.moved = true;
      // Make a clean handoff to the survival goal, even if its first hint expired behind the guide.
      if (guided && !state.discovery && this.ctx.settings.hints && !state.resting && !state.hideDiscovery) this.goal.ask(now);
      flag(this.goal.el, "is-covered", this.discovery.up);
      // Labels come and go while a hand digs, so they are measured only when a marker could lie under them.
      if (this.moved || ((state.goal?.marker || state.lost || state.friend || this.ctx.layout === "tall") && this.notes.moves !== this.noted)) { if (said && this.line.up) this.line.fit(); this.measure(); }
      if (this.askNews !== !!state.goal) { this.askNews = !!state.goal; this.hints(); }
      const { lost, friend } = state, pins = this.goal.at ? [...this.boxes, this.goal.at] : this.boxes, at = this.lost.update(lost?.marker ?? null, this.width, this.height, this.safe, pins, lost?.minutes ? t("hud.stays", { n: lost.minutes }) : "");
      // In the picture a friend's name says how far it is. The arrow is for a friend somewhere else.
      const away = friend && (friend.marker.behind || Math.abs(friend.marker.x) > 1 || Math.abs(friend.marker.y) > 1);
      this.friend.update(away ? friend.marker : null, this.width, this.height, this.safe, at ? [...pins, at] : pins, friend?.name);
    }
    for (const pin of [this.goal.marker, this.lost.el, this.friend.el]) pin.style.visibility = this.screen || state.resting ? "hidden" : "";
    if (this.dawned && state.dayPhase < 0.5) { this.dawned = false; this.notes.announce(() => t("hud.day", { n: this.ctx.state.day }), now, 2600); }
    const queued = this.ctx.queued;
    this.notes.preparing(queued, queued ? this.ctx.looks[queued].progress : 0);
    this.notes.update(now);
    if (state.health < this.lastHealth - 0.01) this.hurtLeft = 1;
    this.lastHealth = state.health;
    if (state.eye) this.blows.update(state.eye, this.width, this.height, dt);
    // With two hearts left a little red stays at the rim.
    const low = state.mode === "journey" && state.health > 0 && state.health <= 4 ? 0.3 : 0;
    if (this.hurtLeft > 0 || low !== this.lowShown) { this.hurtLeft = Math.max(0, this.hurtLeft - dt * 2.4); this.lowShown = low; this.hurt.style.opacity = Math.max(low, this.hurtLeft).toFixed(2); }
    const hush = Math.round(state.hush * 90) / 100;
    if (hush !== this.hushShown) { this.hushShown = hush; this.hush.style.opacity = String(hush); }
  }
  private lowShown = 0; private askNews = false; private dawned = false;

  private askGoal(): void { this.goal.ask(); this.ctx.cue("move"); }
  /** Tags of lessons that fit without standing in the view. */
  private get room(): number { return this.width <= 350 ? 1 : this.ctx.layout === "wide" && this.hub.device !== "touch" && this.width > 900 ? 4 : 2; }
  private signs = "";
  /** Reads where the words ended up. Only when they changed, because it makes the browser lay the page out at once. */
  private measure(): void {
    this.moved = false;
    // Words and lessons stand above the bar and its signs, and there are more of those with armor on or under water.
    const dock = this.height - this.dock.offsetTop;
    if (dock !== this.dockHigh) { this.dockHigh = dock; this.el.style.setProperty("--dock-t", `${dock}px`); }
    const root = this.el.getBoundingClientRect(), box = (el: Element, more = 0): Box => { const b = el.getBoundingClientRect(); return { left: b.left - root.left, top: b.top - root.top, right: b.right - root.left, bottom: b.bottom - root.top + more }; };
    const hung = this.hands.el.classList.contains("is-on") ? box(this.hands.el) : null, spoken = this.line.up ? box(this.line.el) : null, tall = this.ctx.layout === "tall", goal = this.discovery.up ? this.discovery.el : this.goal.el;
    const put = (name: string, v: number) => this.el.style.setProperty(name, `${Math.max(0, Math.round(v))}px`), high = (b: Box | null) => (tall && b ? b.bottom - b.top + 8 : 0);
    put("--said-h", high(spoken)); put("--hands-h", high(hung));
    // Beside the buttons at the top the goal is as wide as they leave it.
    if (!tall && !goal.hidden) put("--goal-w", box(this.rail).left - box(goal).left - 8);
    // Advice shows where it leaves the plus, the lessons and the bar alone. Without that room it waits until somebody asks.
    flag(this.el, "is-crowded", false);
    const x = this.width / 2, y = this.height / 2, aim: Box = { left: x - 13, top: y - 13, right: x + 13, bottom: y + 13 }, card = box(goal);
    const over = (o: Box | null): boolean => !!o && card.left < o.right && card.right > o.left && card.top < o.bottom && card.bottom > o.top;
    flag(this.el, "is-crowded", goal.classList.contains("is-open") && !goal.hidden && [aim, hung, spoken, box(this.bar.el), ...(this.vitals.el.hidden ? [] : [box(this.vitals.el)])].some(over));
    // On the smallest phones even its name has no room under a long word of the game. It is back when that is said.
    const name = goal.hidden ? null : box(goal);
    flag(this.el, "is-spoken", tall && !!spoken && !!name && name.bottom > aim.top);
    put("--goal-h", high(name) + high(spoken));
    this.noted = this.notes.moves;
    const labels = this.notes.el.childElementCount ? [box(this.notes.el)] : [];
    // All that is drawn over the marker counts: the bar with its signs, the lessons, and the buttons around the view.
    const around = [this.bar.el, ...(this.vitals.el.hidden ? [] : [this.vitals.el]), ...this.rail.children, ...this.el.querySelectorAll(".oc-thumb"), ...(hung ? [this.hands.el] : [])]
      .filter((el) => getComputedStyle(el).visibility !== "hidden").map((el) => box(el)).filter((b) => b.right > b.left);
    this.boxes = [...around, ...(goal.hidden ? [] : [box(goal)]), ...(spoken ? [box(this.line.el)] : []), ...labels];
  }

  // ---- answers to what the hands try ----
  /** It did not work: the plus shakes once. `why` follows only when it happens again. */
  refuse(why: Words | null = null): void {
    if (this.screen) return;
    this.cross.shake(); haptics.play("deny"); this.ctx.cue("deny");
    if (why) this.line.tell(why, performance.now());
  }
  /** A word that helps, with nothing gone wrong. */
  tell(what: "run"): void { const full = this.ctx.hosted ? "" : ".full"; if (!this.screen) this.line.tell(() => t(`no.${what}${full}` as TextKey, { key: this.hub.prompt("sprint") }), performance.now(), 6000); }
  /** It worked after all, so there is nothing left to explain. */
  agree(): void { this.line.hush(); }
  /** The name of something, where the name of the held thing stands. `none`: the player has none of it. */
  nameIt(text: string | null, none = false): void { const now = performance.now(); if (text === null) this.bar.name(now); else this.bar.say(text, now, none); }

  event(e: SimEvent): void {
    const now = performance.now();
    if (e.type === "hit" && e.amount > 0 && e.striker !== undefined) {
      this.cross.contact(now);
      haptics.play("break");
    }
    else if (e.type === "pickup") this.notes.pickup(e.item, e.count, now);
    else if (e.type === "crafted") { this.notes.crafted(e.item, e.count, now); (this.pages.pack as PackPage).crafted(e.item, e.count); }
    else if (e.type === "cardFound") { const made = RECIPE[e.recipe]?.gives.item; if (made) this.notes.recipe(made, now); }
    else if (e.type === "toolBroke") this.notes.broke(e.item, now);
    // Only the first evening is announced. Later on everybody sees the sun go down.
    else if (e.type === "dusk") { if (e.step === 1 && this.ctx.state.day === 1 && this.ctx.state.mode === "journey") this.notes.announce(() => t("hud.dusk"), now, 5000); }
    // The day is counted a moment later, so its number is read once the clock has begun it.
    else if (e.type === "dawn") this.dawned = true;
    else if (e.type === "waylampLit") this.notes.announce(() => (e.index < RING ? t("hud.waylamp", { n: e.index + 1 }) : t("hud.deepLamp")), now, 5000);
    // Only the blows that hit this player come this far.
    else if (e.type === "hurt") { if (e.from) this.blows.add(e.from.x, e.from.z, this.ctx.state.eye ?? null); }
    else if (e.type === "fainted") { this.blows.clear(); Object.assign(this.pages.faint as FaintPage, { by: e.by ?? null, who: e.who ?? null, lost: !!e.lost }); this.go("faint"); }
  }

  /** The painted hills of the title fade away once a live world stands behind them. */
  liveBackdrop(on: boolean): void { data(this.el, "backdrop", on ? "live" : "painted"); }

  /** From here on item pictures come from there, painted away from the page. `iconFor` serves whoever has only addresses. */
  useIcons(show: ShowIcon): void { this.ctx.showIcon = show; }
  /** The look on screen changed. Item pictures are asked for again here, so whoever paints them has to know it first. */
  setLook(id: StyleId): void {
    const changed = this.ctx.look !== id;
    this.ctx.look = id;
    if (this.ctx.queued === id) this.ctx.queued = null;
    data(this.el, "style", id); this.dress();
    if (changed) { this.bar.repaint(); this.notes.repaint(); if (this.page?.repaint) this.page.repaint(); else if (this.screen === "title") this.again(); }
    requestAnimationFrame(() => this.layout());
  }
  setLookStatus(id: StyleId, status: LookStatus): void {
    this.ctx.looks[id] = status;
    if (status.state === "ready" && this.ctx.queued === id) { this.ctx.queued = null; this.host.pickLook(id); this.host.cue?.("look"); }
    if (status.state === "failed" && this.ctx.queued === id) {
      // Somebody waits for it. It may be a network that dropped for a moment, so the look can be asked for again.
      this.ctx.queued = null; this.ctx.cue("deny");
      this.answer(() => `${t(`looks.${id}`)}: ${t("looks.failed")}`);
    }
  }
  setMap(map: MapView): void { this.ctx.map = map; }
  /** The player's worlds, save or friends' doors changed. A page that somebody is typing on is left alone. */
  setHome(home: HomeView): void {
    const was = this.ctx.home;
    this.ctx.home = home;
    const list = (x: HomeView) => JSON.stringify([x.worlds, x.broken, x.canCreate, x.shared, x.canSignIn, x.running]), news = list(was) !== list(home), save = JSON.stringify(was.save) !== JSON.stringify(home.save);
    if (this.badge) this.paintBadge();
    if (this.screen === "title" ? news || save : this.screen === "worlds" ? news || save : this.screen === "friends" && news) this.again();
  }
  /** Null outside a shared world. */
  setCrew(crew: CrewView | null): void {
    const news = JSON.stringify(crew) !== JSON.stringify(this.ctx.crew), moved = !crew !== !this.ctx.crew;
    this.ctx.crew = crew;
    if (moved) this.hints();
    if (news && this.screen === "friends") this.again();
  }
  setBanner(banner: BannerView | null): void { this.banner.show(banner); data(this.el, "banner", banner ? "on" : ""); }
  /** A friend's link: the world list opens with a new world on that seed. */
  offerWorld(seed: string, mode: "journey" | "workshop"): void { (this.pages.worlds as WorldsPage).offer(seed, mode); this.go("worlds"); }
  /** Settings that arrived with the save. The game knows them already, so it is not told. */
  loadSettings(settings: Settings): void {
    if (settings.look) this.ctx.queued = null;
    for (const key of Object.keys(settings) as (keyof Settings)[]) {
      // A late cloud read may update the stored fallback, never cancel the player's download.
      if (key === "language" && this.manualLanguage) this.ctx.settings.language = settings.language;
      else this.applySetting(key, settings[key] as never, true);
    }
    if (this.screen) this.again();
  }
  /** The host's language. It counts while the player has chosen none. */
  setLocale(tag: string): void {
    this.options.locale = tag;
    if ((this.manualLanguage ?? this.ctx.settings.language) === "auto") this.chooseLanguage("auto", !this.manualLanguage);
  }
  /** Never apply a previous player's unfinished selection to another player's save. */
  discardLanguageChoice(): void {
    if (this.manualLanguage) this.chooseLanguage(this.ctx.settings.language, true);
  }
  /** The second question. One at a time: a newer one waits until this one is answered. Null when it was taken away. */
  ask(q: Question): Promise<boolean | null> { return this.questions.ask(q); }
  /** Dismiss one obsolete question, or all of them, without answering. */
  withdraw(q?: Question): void { this.questions.withdraw(q); }
  private showQuestion(q: Question | null): void {
    this.asking?.el.remove(); this.asking = null;
    if (!q) {
      const { before } = this;
      this.before = null;
      // What is open now decides, and not what the keys did when the question came: that may have been in a pause that is over.
      if (!this.screen && (this.inWorld || before?.mode === "play") && !this.host.paused?.()) this.hub.setMode("play");
      const target = before?.focus;
      if (target?.isConnected) target.focus({ preventScroll: true });
      else if (target && this.page instanceof FriendsPage) this.page.restoreCommand(target);
      return;
    }
    this.before ??= { focus: document.activeElement as HTMLElement | null, mode: this.hub.getMode() };
    const sheet = this.asking = new AskSheet(q, (yes) => { this.ctx.cue(yes ? "pick" : "close"); this.questions.answer(yes); });
    // A confirmation keeps its original words and reading order until the player answers.
    sheet.el.lang = language();
    sheet.el.dir = this.stage.dir;
    this.el.append(sheet.el);
    this.hub.setMode("menu"); this.ctx.cue("open");
    if (q.focusDialog) {
      this.hub.pad.waitForNeutral();
      sheet.el.tabIndex = -1;
      sheet.el.focus({ preventScroll: true });
    }
    else sheet.el.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
  }
  /** Sizes of the host's own corner buttons, in CSS px. */
  setCorners(corners: { topLeft: { width: number; height: number }; topRight: { width: number; height: number } } | null): void {
    const put = (name: string, v: number | undefined) => this.el.style.setProperty(name, `${v ?? 0}px`);
    put("--pd-tl-w", corners?.topLeft.width); put("--pd-tl-h", corners?.topLeft.height); put("--pd-tr-w", corners?.topRight.width); put("--pd-tr-h", corners?.topRight.height);
    this.layout();
  }
  /** Loading a party and recovering graphics can both be in progress. Keep their actions separate. */
  loading(progress: number, stage: LoadingPage["stage"] = "building", press: (() => void) | null = null, back: (() => void) | null = null): void {
    const page = this.pages.loading as LoadingPage, news = page.stage !== stage || !page.press !== !press || !page.back !== !back;
    page.progress = progress; page.stage = stage; page.press = press; page.back = back;
    if (this.screen !== "loading") this.go("loading"); else if (news) this.again(); else page.update();
  }
  say(text: Words): void { this.notes.say(text, performance.now()); }
  /** Resolves when the page that just opened has stopped fading in. */
  async settled(): Promise<void> {
    await new Promise((done) => requestAnimationFrame(done));
    await Promise.allSettled(this.stage.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished));
  }
  /** An answer to a press on an open page, or news from friends: where a page is open, notes would stay unseen. */
  answer(text: Words): void {
    if (!this.screen) { this.say(text); return; }
    this.stage.querySelector(".oc-answer")?.remove();
    const el = h("p", { class: "oc-answer", role: "status" }, read(text));
    this.answered = text; this.stage.append(el);
    setTimeout(() => el.remove(), 4200);
  }
  announce(text: Words): void { this.notes.announce(text, performance.now()); }

  // ---- screens ----

  get current(): ScreenId { return this.screen; }
  /** Device recovery can deliberately stop retrying an expensive look. */
  cancelPendingLook(): void { this.ctx.queued = null; }
  get preparingLook(): boolean { return this.ctx.queued !== null; }
  get showingOffer(): boolean { return this.discovery.up && !!this.ctx.state.discovery?.ready && !this.goal.requested; }
  /** True while a screen is open. Solo worlds should pause then. */
  get blocking(): boolean { return this.screen !== "" || this.asking !== null; }
  /** Whether a world of one's own should wait. It goes on behind the pack: a furnace burns on while one looks at it, and the night does not wait either. */
  get waits(): boolean { return this.asking !== null || (this.screen !== "" && this.screen !== "pack"); }
  get settings(): Settings { return structuredClone(this.ctx.settings); }

  go(screen: ScreenId): void {
    if (screen === "looks") this.sawLooks = true;
    if (this.brushUntil) this.endOffer();
    if (screen === "") { this.close(); return; }
    const from = this.screen;
    if (from === screen) { this.page?.render(); return; }
    this.deafUntil = 0;
    if (screen === "title" && (this.inWorld || isTab(from))) this.deafen();
    if (screen === "title") this.inWorld = false;
    if (isTab(screen)) { if (from === "title" || from === "pause") this.parent = from; else if (!isTab(from)) this.parent = ""; } else this.parent = "";
    if (!from) this.lastFocus = document.activeElement as HTMLElement | null;
    this.leavePage(screen); this.fresh();
    this.screen = screen;
    this.page = this.pages[screen];
    data(this.el, "screen", screen);
    this.hub.setMode("menu");
    if (screen !== "loading") this.ctx.cue(from ? "move" : "open");
    this.mount(screen);
  }

  /** The time runs from the first picture of the title, and what counts is when a press was made: a busy page hears it later. */
  private deafen(): void {
    this.deafUntil = Infinity;
    requestAnimationFrame(() => requestAnimationFrame((now) => { if (this.deafUntil === Infinity) this.deafUntil = now + DEAF; }));
  }

  /** Leave every screen and play. */
  close(): void {
    if (!this.screen) return;
    const parent = this.parent;
    this.parent = "";
    this.leavePage("");
    if (parent) { this.screen = ""; this.go(parent); if (parent === "title") this.deafen(); return; }
    this.screen = ""; this.page = null;
    this.stage.replaceChildren();
    data(this.el, "screen", "");
    this.lastFocus?.focus?.({ preventScroll: true });
    this.hub.setMode("play"); this.hub.capturePointer();
    this.ctx.cue("close"); this.host.resume();
    requestAnimationFrame(() => this.layout());
  }

  /** Leave title or loading without asking the host to resume; used when a world starts. */
  play(): void {
    const said = this.stage.querySelector(":scope > .oc-answer") && this.answered;
    this.parent = ""; this.inWorld = true; this.close();
    if (said) this.say(said);
  }

  /** Point to the existing brush once, without covering the new block. */
  firstBuild(): boolean {
    if (this.blocking || this.sawLooks || this.ctx.queued || !this.ctx.settings.hints) return false;
    this.sawLooks = true;
    this.brushUntil = performance.now() + 8000;
    flag(this.el, "calls-looks", true); this.moved = true;
    return true;
  }

  private endOffer(): void {
    this.brushUntil = 0;
    flag(this.el, "calls-looks", false); this.moved = true;
  }

  pickLook(id: StyleId): void {
    if (guidedLook(this.ctx, id)) {
      if (!this.screen) this.go("looks");
      this.answer(() => t("discover.free"));
      return;
    }
    this.sawLooks = true;
    if (this.brushUntil) this.endOffer();
    const { looks, look } = this.ctx;
    if (this.screen === "looks") (this.pages.looks as LooksPage).follow(id);
    // Back to the look that is on: the one that was waited for is called off.
    if (id === look) { this.ctx.queued = null; this.host.pickLook(id); return; }
    if (looks[id].state === "ready") { this.ctx.queued = null; this.host.pickLook(id); this.ctx.cue("look"); return; }
    this.ctx.queued = id; this.ctx.cue("pick");
    // The host may want to warm this look first.
    this.host.pickLook(id);
  }

  /** The next look from the one that is on its way. One that did not load is passed by: whoever steps wants the next picture and not a wait. It can be pressed on its page. */
  destroy(): void { for (const off of this.offs) off(); this.el.remove(); }

  private leavePage(next: ScreenId): void {
    this.page?.hide?.();
    const { open } = this.ctx.state;
    // Closing brings what lies in the grid back into the pack, so it is told in every case.
    if (this.screen === "pack" && next !== "pack") { this.shutBox = open?.station ?? null; this.host.command({ type: "closeContainer" }); }
  }

  /** A table, a furnace or a chest was opened in the world, or closed again because the player was moved away from it. */
  private syncOpen(station: string | null): void {
    if (!station) this.shutBox = null;
    else if (station === this.shutBox) return;
    const was = this.opened;
    this.opened = station;
    if (station && !was && this.screen !== "pack") this.go("pack"); else if (!station && was && this.screen === "pack") this.close();
  }
  private opened: string | null = null;

  private mount(screen: Exclude<ScreenId, "">): void {
    const page = this.pages[screen];
    const active = document.activeElement as HTMLElement | null;
    const controls = (root: Element) => [...root.querySelectorAll<HTMLElement>("button, input, summary")];
    const previous = active && this.stage.contains(active) && page.el.isConnected ? controls(this.stage).indexOf(active) : -1;
    this.hung = isTab(screen) ? this.tabsNow.length : 0;
    page.render();
    const box = isTab(screen) ? this.journal(screen, page) : h("div", { class: `oc-screen is-${screen}`, role: "dialog", "aria-modal": "true", "aria-label": screen === "title" ? "OpenCraft Evolution" : t(({ pause: "pause.title", faint: "faint.title", loading: "load.building", signals: "signals.title", pack: "pack.title" } as Record<string, TextKey>)[screen]) }, page.el);
    // Words that were just said stay readable when the page under them changes.
    this.stage.replaceChildren(box, ...this.stage.querySelectorAll(":scope > .oc-answer"));
    page.update?.();
    // Fingers do not need a focus ring; keys and controllers do.
    if (this.asking) return;
    if (previous >= 0 && active && page instanceof FriendsPage && page.restoreCommand(active)) return;
    const target = previous < 0 ? null : controls(box)[previous];
    if (target && active && target.className === active.className && target.tagName === active.tagName && !target.matches(":disabled")) target.focus();
    else if (this.hub.device !== "touch") focusFirst(isTab(screen) ? page.el : box); else box.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
  }

  /** Nobody counts in Creative, so there the almanac has nothing to tell. */
  private get tabsNow(): readonly JournalTab[] {
    if (!this.inWorld) return AT_HOME;
    return this.ctx.state.mode === "workshop" || !this.host.almanac ? OUT_THERE.filter((x) => x !== "almanac") : OUT_THERE;
  }
  private journal(tab: JournalTab, page: Page): HTMLElement {
    const list = this.tabsNow, tabs = h("div", { class: "oc-tabs", role: "tablist", "aria-label": t("common.menu"), style: `--tabs:${list.length}` }, list.map((x) => h("button", {
      type: "button", class: "oc-tab", role: "tab", "aria-label": t(`tab.${x}`), "aria-selected": String(x === tab), on: { click: () => this.go(x) },
    }, icon(ICONS[x], 24), h("span", null, t(`tab.${x}`)))));
    const known = tab === "worlds" || tab === "friends" || tab === "settings" || tab === "almanac", back = this.hub.device === "pad" ? this.hub.prompt("crouch") : known ? null : this.hub.prompt(tab as "map");
    this.badge = h("button", { class: "oc-badge", type: "button", tabindex: "-1", on: { click: () => this.go(this.inWorld ? "settings" : "worlds") } });
    this.paintBadge();
    return h("div", { class: "oc-screen is-journal", role: "dialog", "aria-modal": "true", "aria-label": t(`tab.${tab}`) },
      h("div", { class: "oc-journal", "data-tab": tab }, tabs,
        h("header", null, h("h2", null, t(HEADS[tab])), this.badge,
          h("button", { class: "oc-close", type: "button", "aria-label": this.parent ? t("common.back") : t("common.close"), on: { click: () => this.close() } }, back ? h("span", { class: "oc-cap" }, back) : null, icon(this.parent ? "back" : "close", 24))),
        h("div", { class: "oc-page" }, page.el)));
  }
  /** The state of the save, on every page of the journal. In a shared world the room keeps it, so there is none. */
  private paintBadge(): void {
    if (!this.badge) return;
    const { home, crew } = this.ctx, w = saveWords(home.save);
    this.badge.hidden = !!crew || home.save.state === "loading";
    this.badge.className = `oc-badge is-${w.tone}`;
    this.badge.setAttribute("aria-label", w.note);
    this.badge.replaceChildren(icon(w.icon, 18), h("span", null, w.short));
  }
  private get typing(): boolean { const at = document.activeElement; return at instanceof HTMLInputElement && (at.type === "text" || at.type === "search") && this.stage.contains(at); }
  /** Draws the open page again as soon as nobody is in the middle of a press or a word. `wholly`: with its tabs and its frame. */
  private again(wholly = false): void {
    this.wholly ||= wholly;
    this.later.run(() => { const all = this.wholly; this.wholly = false; if (!this.screen) return; if (all) this.mount(this.screen); else this.refresh(); });
  }
  /** Another page is about to be drawn, so whatever waited for the old one is done with. */
  private fresh(): void { this.later.drop(); this.wholly = false; }
  /** Puts the focus back on the same button. */
  private refresh(): void {
    const box = this.stage, active = box.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    if (!this.page) return;
    const buttons = () => [...box.querySelectorAll<HTMLElement>(".oc-page button, .oc-title button, .oc-pack button, .oc-page summary, .oc-loading button")], at = active ? buttons().indexOf(active) : -1, words = active?.textContent;
    const scroller = box.querySelector(".oc-page .oc-scroll"), top = scroller?.scrollTop ?? 0;
    this.page.render(); this.page.update?.();
    const again = box.querySelector(".oc-page .oc-scroll");
    if (again) again.scrollTop = top;
    if (at >= 0 && active && !active.isConnected) {
      if (this.page instanceof FriendsPage && this.page.restoreCommand(active)) return;
      (buttons().find((b) => b.textContent === words) ?? buttons()[Math.min(at, buttons().length - 1)])?.focus({ preventScroll: true });
    } else if (this.screen === "loading" && !this.asking && this.hub.device !== "touch" && document.activeElement === document.body) buttons()[0]?.focus({ preventScroll: true });
  }

  // ---- input ----

  private onHub(e: HubEvent): void {
    if (e.type === "device") { data(this.el, "device", e.device); this.hints(); requestAnimationFrame(() => this.layout()); if (isTab(this.screen) && this.screen === "help") this.page?.render(); }
    else if (e.type === "style") this.pickLook(e.style);
    else if (e.type === "slot") this.ctx.cue("slot");
    else if (e.type === "nav") this.onNav(e.nav);
    else if (e.type === "capture") { if (!e.captured && !this.screen && !this.ctx.hosted && this.hub.getMode() === "play") this.go("pause"); }
    else if (e.type === "action") {
      const s = this.ctx.state, a = e.action;
      if (this.asking) return;
      if (this.screen === "signals" && a === "pause") { this.close(); return; }
      if (!this.inWorld && this.screen !== "title" && (a === "pack" || a === "book" || a === "map")) return;
      if (this.screen === "title" || this.screen === "loading" || this.screen === "faint") return;
      if (a === "looks" && !this.screen && this.discovery.up && s.discovery?.ready) { this.pickLook(s.discovery.target); return; }
      if (a === "book") { const pack = this.pages.pack as PackPage; if (this.screen === "pack") pack.toggleBook(); else { this.go("pack"); pack.toggleBook(true); } }
      else if (a === "pack" || a === "map" || a === "looks" || a === "help") { if (this.screen === a) this.close(); else this.go(a); }
      else if (a === "pause") { if (this.screen) this.close(); else this.go(this.ctx.hosted ? "settings" : "pause"); }
      else if (this.screen) return;
      else if (a === "camera" && this.inWorld) this.ctx.set("thirdPerson", !this.ctx.settings.thirdPerson);
      else if (a === "match") this.host.match?.();
      else if (this.ctx.crew && ((a === "goal" && e.device === "pad") ||
        (a === "rest" && e.code === "KeyT" && !s.resting))) this.go("signals");
      else if (a === "goal") this.askGoal();
      else if (a === "rest") this.host.command({ type: "rest" });
      else if (a === "drop") { if (s.slots[s.slot]) this.host.command({ type: "dropStack", slot: s.slot, count: 1 }); }
      else if (a === "offhand") {
        const mine = s.slots[s.slot], other = s.slots[SLOT.offhand];
        if (mine) this.host.command({ type: "moveStack", from: s.slot, to: SLOT.offhand, count: mine.count }); else if (other) this.host.command({ type: "moveStack", from: SLOT.offhand, to: s.slot, count: other.count });
      }
      else if (a === "eat") {
        // The meal in hand first, else the first one in the pack, so eating never needs a page.
        const isMeal = (i: number) => !!itemDef(s.slots[i]?.item ?? "")?.meal;
        const slot = isMeal(s.slot) ? s.slot : s.slots.findIndex((_, i) => i < SLOT.armor && isMeal(i));
        if (slot >= 0) this.host.command({ type: "eat", slot }); else this.ctx.cue("deny");
      }
    }
  }

  /** Enter in a text field sends its form. The arrow keys leave it, which src/input takes care of. */
  private fieldKey(e: KeyboardEvent): void {
    const field = e.target as HTMLElement;
    if (e.key !== "Enter" || !(field instanceof HTMLInputElement) || !field.form || e.isComposing) return;
    e.preventDefault(); e.stopPropagation();
    field.form.requestSubmit();
  }
  private signalKey(e: KeyboardEvent): void {
    if (!this.ctx.crew || e.repeat || e.ctrlKey || e.metaKey || e.altKey || this.asking) return;
    if (this.screen === "signals") {
      const digit = /^Digit([1-8])$/.exec(e.code);
      if (digit) { e.preventDefault(); (this.pages.signals as SignalsPage).digit(Number(digit[1])); } else if (e.code === SIGNAL_KEY) this.close();
    } else if (!this.screen && e.code === SIGNAL_KEY && !this.hub.keys.actionFor(SIGNAL_KEY)) this.go("signals");
  }

  private onNav(nav: Nav): void {
    if (this.asking) { if (nav === "back") { this.ctx.cue("close"); this.questions.answer(false); } else if (moveFocus(this.asking.el, nav) && nav !== "accept") this.ctx.cue("move"); return; }
    if (!this.screen || !this.page) return;
    if (this.page.nav?.(nav)) return;
    if (nav === "back") { if (this.screen !== "title" && this.screen !== "loading" && this.screen !== "faint") this.close(); return; }
    if ((nav === "tabPrev" || nav === "tabNext") && isTab(this.screen)) {
      const list = this.tabsNow, i = list.indexOf(this.screen), n = list.length;
      this.go(list[(i + (nav === "tabNext" ? 1 : n - 1)) % n]);
      return;
    }
    if (moveFocus(this.stage, nav) && nav !== "accept") this.ctx.cue("move");
  }

  // ---- words, sizes and settings ----

  private manualLanguage?: Settings["language"];
  private languageChange?: ReturnType<typeof setLanguage>;
  /** The title and save importer can give a local translation a short head start. */
  get languageReady(): Promise<unknown> | undefined { return this.languageChange; }

  private chooseLanguage(choice: Settings["language"], fromSave: boolean): void {
    const settings = this.pages.settings as SettingsPage;
    const current = this.ctx.settings;
    const target = choice === "auto" ? pickLanguage(this.options.locale ?? navigator.language) : choice;
    // A manual choice is committed only after it loads. An existing preference survives offline startup.
    this.manualLanguage = fromSave ? undefined : choice;
    if (fromSave) current.language = choice;
    settings.failedLanguage = null;
    const change = this.languageChange = setLanguage(target);
    void change.then((status) => {
      if (change !== this.languageChange) return;
      this.languageChange = undefined;
      if (status === "superseded" || !this.el.isConnected) return;
      if (status === "failed") settings.failedLanguage = target;
      else if (!fromSave) {
        this.manualLanguage = undefined;
        current.language = choice;
        this.host.settings(structuredClone(current), "language");
      }
      if (this.screen === "settings") this.again(true);
    });
  }

  private applySetting<K extends keyof Settings>(key: K, value: Settings[K], quiet = false): void {
    if (key === "language") {
      this.chooseLanguage(value as Settings["language"], quiet);
      return;
    }
    const s = this.ctx.settings;
    s[key] = value;
    const feel = this.hub.feel;
    if (key === "hudScale") { this.el.style.setProperty("--hud-scale", String(s.hudScale)); requestAnimationFrame(() => this.layout()); }
    else if (key === "motion") this.applyMotion();
    else if (key === "hints") { data(this.el, "hints", s.hints ? "on" : "off"); this.moved = true; }
    else if (key === "leftHanded") { feel.leftHanded = s.leftHanded; data(this.el, "hand", s.leftHanded ? "left" : "right"); this.hands.clear(); this.moved = true; }
    else if (key === "mouse") feel.mouse = s.mouse;
    else if (key === "touch") feel.touch = s.touch;
    else if (key === "stick") feel.stick = s.stick;
    else if (key === "invertY") feel.invertY = s.invertY;
    else if (key === "sprintToggle") feel.sprintToggle = s.sprintToggle;
    else if (key === "haptics") { haptics.on = s.haptics; if (!quiet && s.haptics) haptics.play("wake"); }
    else if (key === "keys") { if (quiet) this.hub.keys.load(s.keys); this.hints(); }
    if (!quiet) this.host.settings(structuredClone(s), key);
  }
  /** Told at once and again whenever the wish for less motion changes, here or in the system. */
  set onCalm(fn: (less: boolean) => void) { this.calmed = fn; fn(this.el.dataset.motion === "less"); }
  private calmed: ((less: boolean) => void) | null = null;
  private applyMotion(): void {
    const less = this.ctx.settings.motion === "less" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    data(this.el, "motion", less ? "less" : "full");
    haptics.still = less;
    this.calmed?.(less);
  }

  /** The browser has told what is printed on the keys, which differs from country to country. */
  keysKnown(): void { this.hints(); if (this.screen) this.again(true); }
  private hints(): void {
    const partyPad = !!this.ctx.crew && this.hub.device === "pad";
    this.hands.clear(); this.goal.label(partyPad ? "" : this.hub.prompt("goal")); this.moved = true;
    const { device } = this.hub, touch = device === "touch";
    // Few and small. A finger has the pack at the end of the bar; whoever has keys reads them here.
    const items: ["goal" | "pack" | "map" | "looks" | "pause", string][] = [];
    if (this.ctx.state.goal && !partyPad) items.push(["goal", "help"]);
    if (!touch) items.push(["pack", "pack"]);
    items.push(["map", "map"], ["looks", "looks"]);
    if (!this.ctx.hosted) items.push(["pause", "pause"]);
    const signalKey = partyPad ? this.hub.prompt("goal") : this.hub.keys.actionFor("KeyT") === "rest" && !this.ctx.state.resting ? keyLabel("KeyT") : this.hub.keys.actionFor(SIGNAL_KEY) ? "" : keyLabel(SIGNAL_KEY);
    const signals = this.ctx.crew && !touch ? h("button", { type: "button", tabindex: "-1", "aria-label": t("friends.signals"), title: t("friends.signals"), on: { click: () => this.go("signals") } }, signalKey ? h("span", { class: "oc-cap" }, signalKey) : null, icon("signal")) : null;
    this.signalThumb.setAttribute("aria-label", t("friends.signals"));
    this.rail.replaceChildren(...(signals ? [signals] : []), ...items.map(([action, pic]) => {
      const label = t(`act.${action}`), key = this.hub.prompt(action);
      return h("button", { type: "button", tabindex: "-1", class: action === "looks" ? "oc-brush" : "", "aria-label": label, title: label, on: { click: () => (action === "goal" ? this.askGoal() : this.go(action)) } }, key ? h("span", { class: "oc-cap" }, key) : null, icon(pic),
        action === "looks" ? h("span", { class: "word" }, t("looks.offer")) : null);
    }));
  }

  private relabel(): void {
    this.el.lang = language();
    // Mirror reading order without swapping the gamepad, touch controls or the hotbar.
    this.stage.dir = language() === "ar" ? "rtl" : "ltr";
    setKeyWords({ Space: t("key.space"), ShiftLeft: t("key.shift"), ShiftRight: t("key.shiftRight"), Enter: t("key.enter"), Mouse0: t("key.click"), Mouse1: t("key.click3"), Mouse2: t("key.click2") });
    setHoldWords(t("key.hold"));
    this.hints(); this.bar.relabel(); this.notes.relabel(); this.sleep.relabel();
    const said = this.stage.querySelector(":scope > .oc-answer");
    if (said) said.textContent = read(this.answered);
    for (const { el, action } of this.touchLayer.buttons) el.setAttribute("aria-label", t(`act.${action}` as TextKey));
    this.packWord.textContent = t("act.pack");
    if (this.screen) this.again(true);
  }

  private layout(): void {
    const w = this.el.clientWidth, H = this.el.clientHeight;
    if (!w || !H) return;
    this.width = w; this.height = H;
    const layout: Layout = layoutOf(w, H);
    const changed = this.ctx.layout !== layout;
    this.ctx.layout = layout; this.notes.tall = layout === "tall";
    if (this.screen && this.hung && this.tabsNow.length !== this.hung) this.again(true);
    data(this.el, "layout", layout);
    this.size();
    const box = this.probe.getBoundingClientRect(), pad = layout === "wide" ? 56 : 40;
    this.safe = { t: box.top + pad, l: box.left + pad, r: w - box.right + pad, b: H - box.bottom + (layout === "tall" ? 150 : layout === "short" ? 86 : 110) };
    this.moved = true;
    if (changed && this.screen === "pack") this.page?.update?.();
  }
  /** The pack page says what stands beside the pack before it draws it, for on a phone the squares follow from that. */
  private sizeFor(place: PackPlace, book: boolean): void { this.packed = [place, book]; this.size(); }
  private packed: [place: PackPlace, book: boolean] = ["hands", false];
  /** Squares and signs in whole dots of this screen: see sizes.ts. */
  private size(): void {
    const { width: w, height: H } = this, { look, settings } = this.ctx, probe = this.probe, style = this.el.style;
    const view = { w: probe.offsetWidth || w, h: H, free: probe.offsetHeight || undefined, dpr: window.devicePixelRatio || 1, scale: settings.hudScale, pixel: look === "pixel", touch: this.hub.device === "touch" };
    const u = barUnit({ ...view, w }), pack = packSizes(view, ...this.packed);
    style.setProperty("--u", `${u}px`); style.setProperty("--sq", `${pack.slot}px`); style.setProperty("--sq-i", `${pack.icon}px`); style.setProperty("--dot", `${pack.dot}px`);
    style.setProperty("--px", `${look === "pixel" ? Math.min(pack.dot, 3) : 2}px`);
    // Letters of the Pixel look stand on whole dots too, so there they know four sizes and no more.
    if (look === "pixel") { style.setProperty("--nd", `${countDot(pack.dot, view.dpr)}px`); style.setProperty("--nu", `${countDot(u, view.dpr)}px`); }
    if (look === "pixel") letterSizes(view).forEach((v, i) => style.setProperty(`--f${i + 1}`, `${v}px`));
  }
  /** The hearts and loaves of this look. */
  private dress(): void {
    const kind = this.ctx.look === "pixel" ? "pixel" : "round";
    if (kind === "pixel") void lettersOfOurOwn();
    if (this.dressed === kind) return;
    this.dressed = kind;
    for (const [name, value] of Object.entries(signVars(kind === "pixel"))) this.el.style.setProperty(name, value);
  }
  private dressed = "";
}

function buildTouchLayer(): { layer: TouchLayer; el: HTMLElement; word: HTMLElement } {
  const thumb = (cls: string, name: string) => h("button", { class: `oc-thumb ${cls}`, type: "button", tabindex: "-1" }, icon(name, 28));
  const area = h("div", { class: "oc-touch-area" }), knob = h("div", { class: "knob" });
  const stick = h("div", { class: "oc-stick", "aria-hidden": "true" }, h("div", { class: "well" }), knob);
  const circle = (cls: string) => svg("circle", { cx: 46, cy: 46, r: 36, class: cls, pathLength: 100 });
  const ring = h("div", { class: "oc-ring", "aria-hidden": "true" }, svg("svg", { viewBox: "0 0 92 92" }, circle("back"), circle("go")) as unknown as Node);
  const sprint = thumb("sprint", "sprint");
  sprint.setAttribute("aria-pressed", "false");
  const jump = thumb("jump", "jump"), crouch = thumb("crouch", "crouch"), pack = thumb("pack", "dots"), word = h("span", { class: "word", "aria-hidden": "true" });
  pack.append(word);
  const el = h("div", { class: "oc-touch" }, area, stick, ring, jump, crouch, sprint, pack);
  return { el, word, layer: { area, stick, knob, ring, buttons: [{ el: jump, action: "jump" }, { el: crouch, action: "crouch" }, { el: sprint, action: "sprint" }, { el: pack, action: "pack" }] } };
}

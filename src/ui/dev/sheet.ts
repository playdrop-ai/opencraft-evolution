/** Script behind tools/ui-sheet.html. Never imported by the game. */
import { SLOT, STYLES, type SimEvent, type StyleId } from "../../contract";
import { itemDef } from "../../content/items";
import { RECIPES } from "../../content/recipes";
import { InputHub, loadKeyLayout, type Device } from "../../input";
import { DEFAULT_SETTINGS, EMPTY_HOME, GameUI, emptyState, projectGoal, type CrewView, type HomeView, type HudState, type MapView, type ScreenId } from "..";
import { EMOTES, PINGS } from "../../net/emotes";
import type { OpenStation } from "../model";
import { LANGUAGES, pickLanguage } from "../text";
import { PretendBag } from "./rules";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT, type GoalText } from "../../content/story";

const q = new URLSearchParams(location.search);
/**
 * ?letters=wide: the game brings no font, so on another device every word is wider or narrower than here. Verdana is as wide as DejaVu Sans, the
 * widest one meets (Linux), Arial as wide as Roboto (Android) and Liberation Sans. Pixel keeps its letters: those of one width are equally wide everywhere.
 */
const LETTERS: Record<string, string> = { wide: `Verdana, "DejaVu Sans", sans-serif`, plain: `Arial, Roboto, "Liberation Sans", sans-serif` }, letters = document.head.appendChild(document.createElement("style"));
const write = (kind: string) => { const f = LETTERS[kind]; letters.textContent = f ? `.oc-ui:not([data-style="pixel"]) { --font: ${f} !important; --display: ${f} !important; }` : ""; };
write(q.get("letters") ?? "");
const SCREENS = ["hud", "pack", "table", "furnace", "chest", "title", "worlds", "newworld", "map", "almanac", "looks", "settings", "help", "pause", "faint", "sleep", "loading", "friends", "newshared", "crew", "signals", "ask", "online"];
if (q.has("solo")) solo(); else sheet();

function sheet(): void {
  const form = document.createElement("form"), frames = document.createElement("div");
  frames.className = "frames";
  const options: [string, string[]][] = [["screen", SCREENS], ["look", [...STYLES]], ["lang", LANGUAGES.map((l) => l.id)], ["mode", ["journey", "workshop"]], ["corners", ["0", "1"]], ["night", ["0", "1"]]];
  const picks = options.map(([name, values]) => {
    const label = document.createElement("label"), select = document.createElement("select");
    select.name = name; for (const v of values) select.add(new Option(v, v, false, q.get(name) === v));
    label.append(`${name} `, select); form.append(label);
    select.addEventListener("change", fill);
    return select;
  });
  function fill(): void {
    frames.replaceChildren(...([[1920, 1080, "keyboard"], [844, 390, "touch"], [390, 844, "touch"]] as const).map(([w, h, device]) => {
      const box = document.createElement("div"), frame = document.createElement("iframe");
      const query = new URLSearchParams({ solo: "", device, ...Object.fromEntries(picks.map((p) => [p.name, p.value])) });
      frame.width = String(w); frame.height = String(h); frame.src = `?${query}`; frame.title = `${w} by ${h}`;
      box.append(`${w} x ${h}, ${device}`, frame);
      return box;
    }));
  }
  document.body.append(form, frames);
  fill();
}

function solo(): void {
  document.body.classList.add("solo");
  const canvas = document.createElement("canvas"); canvas.id = "game";
  const root = document.createElement("div"); root.id = "ui";
  document.body.append(canvas, root);

  const hub = new InputHub({ surface: canvas, standalone: !q.has("hosted") });
  if (q.get("device")) hub.device = q.get("device") as Device;
  void loadKeyLayout();
  // What lies in the pack from the start is no news.
  let told = false;
  const state = fake(), bag = fakeBag((e) => { if (told) emit(e); }), log: string[] = [], cues: string[] = [], look = (q.get("look") as StyleId) ?? "voxel";
  let shown = look;
  const emit = (e: SimEvent) => ui.event(e);
  const ui: GameUI = new GameUI({
    root, hub, look, hosted: q.has("hosted"),
    says: EMOTES, points: PINGS.map((p, i) => ({ ...p, icon: ["friends", "eye", "leaf", "warn"][i] ?? "place" })),
    settings: { ...structuredClone(DEFAULT_SETTINGS), language: pickLanguage(q.get("lang")), hudScale: Number(q.get("scale") ?? DEFAULT_SETTINGS.hudScale) },
    host: {
      command: (c) => {
        log.push(JSON.stringify(c)); bag.run(c, state.slot);
        if (c.type === "rest") state.resting = !state.resting;
        else if (c.type === "eat") { const meal = itemDef(bag.at(c.slot)?.item ?? "")?.meal; if (meal && state.food < 20) { bag.run({ type: "dropStack", slot: c.slot, count: 1 }); state.food = Math.min(20, state.food + meal.food); emit({ type: "eat", item: "bread" } as SimEvent); } }
        bag.show(state);
      },
      worlds: {
        open: (id) => { log.push(`open ${id}`); ui.play(); }, create: (c) => { log.push(`create ${JSON.stringify(c)}`); state.mode = c.mode; bag.creative = c.mode === "workshop"; ui.play(); },
        rename: (id, name) => { home = { ...home, worlds: home.worlds.map((w) => (w.id === id ? { ...w, name } : w)) }; ui.setHome(home); }, remove: (id) => { home = { ...home, canCreate: true, worlds: home.worlds.filter((w) => w.id !== id), broken: home.broken.filter((w) => w.id !== id) }; ui.setHome(home); },
        share: (id) => { log.push(`share ${id}`); ui.answer("The link is copied. Paste it to a friend."); },
      },
      friends: {
        open: (c) => log.push(`gate ${JSON.stringify(c)}`), join: (code) => log.push(`join ${code}`), forget: (code) => { home = { ...home, shared: { ...home.shared, worlds: home.shared.worlds.filter((w) => w.code !== code) } }; ui.setHome(home); },
        party: () => log.push("party"), invite: () => log.push("invite"), lock: (on) => { crew = { ...crew, locked: on }; ui.setCrew(crew); }, sendAway: (id) => { crew = { ...crew, members: crew.members.filter((m) => m.id !== id) }; ui.setCrew(crew); },
        forgive: () => log.push("forgive"), remove: () => log.push("remove"), emote: (id) => log.push(`emote ${id}`), ping: (kind) => log.push(`ping ${kind}`),
      },
      signIn: (why) => log.push(`sign in ${why}`),
      pickLook: (id) => { log.push(`look ${id}`); if (warm[id] >= 1) { shown = id; ui.setLook(id); } },
      settings: (s, k) => { log.push(`set ${k}=${JSON.stringify(s[k])}`); },
      match: () => { log.push("match"); ui.nameIt("Coal Ore", true); }, recent: () => (q.has("fresh") ? [] : ["stone_bricks", "oak_planks", "glass", "torch", "oak_stairs", "bricks", "lantern"]),
      almanac: () => (state.mode === "workshop" ? null : (Object.entries(ALMANAC_TEXT) as [string, GoalText][]).map(([id, g], i) => { const need = [5, 1, 1, 5, 20, 4, 1, 300][i % 8], have = Math.min(need, i % 3 === 0 ? need : i % 3 === 1 ? Math.floor(need / 2) : 0); return { id, title: g.title.en, hint: g.hint.en, have, need, done: have >= need }; })),
      resume: () => log.push("resume"), leave: () => ui.go("title"), wake: () => { log.push("wake"); state.health = state.food = 20; }, cue: (c) => cues.push(c),
    },
  });
  // ?studio: the pictures that the game renders from its own models. Without it the drawings of src/ui/item-art.ts stand in.
  if (q.has("studio")) void Promise.all([import("../../art/icons-studio"), import("../../app/looks")]).then(([a, b]) => ui.useIcons(b.showing(new a.IconStudio(), () => shown)));

  bag.show(state);
  const warm: Record<StyleId, number> = { pixel: 1, voxel: 1, toon: 0.62, real: 0 };
  warm[look] = 1;
  for (const id of STYLES) ui.setLookStatus(id, { state: warm[id] >= 1 ? "ready" : warm[id] > 0 ? "warming" : "waiting", progress: warm[id] });
  // ?failed=toon: a look that could not be built.
  if (q.has("failed")) { const id = q.get("failed") as StyleId; warm[id] = 0; ui.setLookStatus(id, { state: "failed", progress: 0 }); }
  ui.setMap(fakeMap(state));
  const hour = 3_600_000, now0 = Date.now(), some = q.has("saved") || q.has("full") || q.has("older") || !["title"].includes(q.get("screen") ?? "hud");
  const names: [string, "journey" | "workshop", number, number][] = [["Lantern Terrace", "journey", 4, 0.01], ["Paper Hill", "workshop", 1, 3], ["The Long Seam", "journey", 12, 30], ["Bellcap Row", "journey", 2, 80], ["Slate Harbor", "workshop", 1, 200], ["Juniper Ledge", "journey", 7, 300], ["Low Cloud", "journey", 1, 400], ["Second Dawn", "workshop", 1, 500]];
  let home: HomeView = {
    ...EMPTY_HOME, canCreate: !q.has("full"), worlds: some ? names.slice(0, q.has("full") ? 8 : 3).map(([name, mode, day, ago], i) => ({ id: `w${i}`, name, mode, day, seed: 100 + i, at: now0 - ago * hour, held: q.has("full") && i === 0, land: q.has("older") && i > 0 ? "older" as const : null })) : [], broken: q.has("full") ? [{ id: "x", bytes: 91_000 }] : [],
    save: { state: (q.get("save") as HomeView["save"]["state"] | null) ?? "device", savedAt: now0 - 120_000, used: 0.4, held: ["Lantern Terrace"], unread: q.has("unread") }, canSignIn: q.has("guest"), running: q.has("solorun") ? "w0" : null,
    shared: { door: q.has("closed") ? "none" : "open", party: !q.has("noparty"), busy: false, worlds: [{ code: "KMPR4T7W", name: "Copper Brook", mode: "journey" }, { code: "BHWQ29XN", name: "Quiet Loom", mode: "workshop" }] },
  };
  let crew: CrewView = { name: "Copper Brook", code: "KMPR4T7W", mode: "journey", locked: false, saved: !q.has("unsaved"), keeper: !q.has("visitor"), owner: !q.has("visitor"), members: [{ id: 11, name: "Oriane", you: true, keeper: true, owner: true, away: false }, { id: 12, name: "Teo Marchetti", you: false, keeper: false, owner: false, away: false }, { id: 13, name: "Ishikawa", you: false, keeper: false, owner: false, away: true }] };
  ui.setHome(home);
  if (q.get("corners") === "1") ui.setCorners({ topLeft: { width: 64, height: 52 }, topRight: { width: 108, height: 52 } });

  const screen = q.get("screen") ?? "hud";
  ui.update(state);
  if (q.has("inworld")) ui.play();
  const station = ({ table: "crafting_table", furnace: "furnace", chest: "chest" } as Record<string, OpenStation | undefined>)[screen];
  if (screen === "hud" || screen === "sleep") { hub.setMode("play"); state.resting = screen === "sleep"; }
  else if (screen === "loading") ui.loading(0.64, "world");
  else if (screen === "pack" || station) {
    hub.setMode("play");
    if (station) bag.station = station;
    if (station === "chest") ["cobblestone:64", "cobblestone:23", "oak_planks:48", "string:7", "white_wool:4", "", "", "raw_iron:12", "", "", "torch:30", "apple:5"].forEach((s, i) => { const [k, n] = s.split(":"); if (k) bag.put(SLOT.box + i, k, Number(n)); });
    if (station === "furnace") { bag.put(SLOT.box, "raw_iron", 8); bag.put(SLOT.box + 1, "coal", 5); bag.put(SLOT.box + 2, "iron_ingot", 3); bag.light(0.7, 0.45); }
    if (station) { bag.show(state); ui.update(state); } else ui.go("pack");
    // ?pick=stone_pickaxe opens the book on that recipe, ?hold=9 takes the stack of that slot in hand.
    const pick = q.get("pick"); if (pick) (root.querySelector<HTMLElement>(`.oc-entry[data-item="${pick}"]`) ?? null)?.click();
    if (q.has("book")) root.querySelector<HTMLElement>(".oc-booktoggle")?.click();
    if (q.has("hold")) root.querySelector<HTMLElement>(`.oc-packwrap [data-slot="${q.get("hold")}"]`)?.click();
  }
  else if (screen === "online") { hub.setMode("play"); state.online = true; ui.setCrew(crew); if (q.has("banner")) ui.setBanner({ icon: "signal", text: "The line dropped. Finding the way back.", busy: true }); }
  else if (screen === "crew" || screen === "signals") { state.online = true; ui.setCrew(crew); ui.play(); ui.go(screen === "crew" ? "friends" : "signals"); }
  else if (screen === "worlds" || screen === "newworld" || screen === "friends" || screen === "newshared") {
    if (q.has("solorun")) ui.play(); else ui.go("title");
    ui.go(screen === "worlds" || screen === "newworld" ? "worlds" : "friends");
    if (screen === "newworld") root.querySelector<HTMLElement>(".oc-world.is-new")?.click(); else if (screen === "newshared") root.querySelector<HTMLElement>(".oc-door.is-open > .oc-btn")?.click();
  } else if (screen === "ask") { ui.go("title"); ui.go("worlds"); void ui.ask({ title: "Delete The Long Seam?", text: "Everything built there goes too. Nothing brings it back.", yes: "Delete for good", no: "Keep it", danger: true }); }
  else if (screen !== "faint") ui.go(screen as ScreenId);
  if (screen === "faint") { emit({ type: "fainted", by: "hit", who: "zombie", x: 0, y: 0, z: 0 }); }
  if (screen === "hud" && q.has("news")) { emit({ type: "pickup", item: "cobblestone", count: 3 }); emit({ type: "cardFound", recipe: RECIPES.find((r) => r.gives.item === "furnace")!.id }); }

  const goal = { x: 40, y: 52, z: -60 }, pos = { x: 0, y: 52, z: 0 };
  let last = performance.now(), tick = 0, spare = 0;
  const g = canvas.getContext("2d")!;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    hub.update(dt);
    for (spare += dt; spare >= 1 / 60; spare -= 1 / 60) {
      const i = hub.sample(tick++), v = (i.sprint ? 7 : 4.5) / 60;
      state.slot = i.slot;
      if (i.flyToggle) state.flying = !state.flying;
      pos.x += (Math.cos(i.yaw) * i.moveX - Math.sin(i.yaw) * i.moveZ) * v; pos.z += (-Math.sin(i.yaw) * i.moveX - Math.cos(i.yaw) * i.moveZ) * v;
      state.dig = i.primary ? state.dig + 1 / 70 : 0;
      if (i.primary && tick % 14 === 0) emit({ type: "digProgress", x: 0, y: 0, z: 0, amount: Math.max(0.01, Math.min(1, state.dig)) });
      if (state.dig >= 1) { state.dig = 0; emit({ type: "blockChanged", edit: { x: 0, y: 0, z: 0, state: 0, before: 9 }, by: 0 }); emit({ type: "pickup", item: "cobblestone", count: 1 }); bag.gain("cobblestone", 1); }
    }
    if (!q.has("still")) bag.tick(dt);
    bag.show(state);
    if (!q.has("still") && warm.toon < 1) { warm.toon = Math.min(1, warm.toon + dt * 0.05); ui.setLookStatus("toon", { state: warm.toon >= 1 ? "ready" : "warming", progress: warm.toon }); }
    const cam = { ...pos, yaw: hub.yaw, pitch: hub.pitch, fov: 72 };
    if (state.goal && q.has("marker")) (state.goal as { marker: unknown }).marker = projectGoal(goal, cam, innerWidth / innerHeight);
    if (state.online) {
      const at = (x: number, y: number, z: number) => projectGoal({ x, y, z }, cam, innerWidth / innerHeight);
      state.tags = [{ id: "f12", kind: "friend", text: "Teo Marchetti", marker: at(-3, 53, -12), emote: { icon: "check", text: "Well made" } }, { id: "f13", kind: "friend", text: "Ishikawa", marker: at(9, 53.5, -30), away: true }, { id: "p1", kind: "ping", text: "Gather this", icon: "leaf", color: "#8bbf6a", marker: at(4, 51, -16) }, { id: "p2", kind: "ping", text: "Careful", icon: "warn", color: "#e8705a", marker: at(80, 51, 10) }];
    }
    map(state, pos, hub.yaw);
    backdrop(g, canvas, hub.yaw, hub.pitch, pos.x + pos.z, q.get("night") === "1");
    ui.update(state, now);
    requestAnimationFrame(frame);
  };
  told = true; requestAnimationFrame(frame);
  const map = (_s: HudState, p: { x: number; z: number }, yaw: number) => { view.player = { x: p.x, z: p.z, yaw }; };
  const view = fakeMap(state); ui.setMap(view);
  // Handles for automated checks of this page.
  Object.assign(window, { sheet: { ui, bag, letters: write, hub, state, log, cues, emit, pos, warm } });
}

/** A pack in the middle of the second day, in another order than a tidy mind would keep. */
function fakeBag(emit: (e: SimEvent) => void): PretendBag {
  const bag = new PretendBag(q.get("mode") === "workshop", emit), put = (from: number, list: string) => list.split(" ").forEach((s, i) => { const [k, n, w] = s.split(":"); if (k !== "-") bag.put(from + i, k, Number(n ?? 1), Number(w ?? 0)); });
  for (const k of (q.get("known") ?? "oak_log stick cobblestone coal raw_iron iron_ingot leather string white_wool sand wheat").split(/[ +]/)) bag.meet(k);
  if (q.has("fresh")) return bag;
  put(SLOT.bar, "stone_pickaxe:1:41 stone_axe:1:12 stone_sword cobblestone:42 oak_planks:37 torch:14 cooked_beef:5 - crafting_table");
  put(SLOT.pack, "oak_log:18 dirt:64 dirt:11 coal:9 raw_iron:7 - - - oak_sapling:3 stick:6 white_wool:2 sand:31 gravel:5 flint:2 - - leather:4 bread:2 iron_ingot:5 string:4 - - - - - - glass:12");
  put(SLOT.armor, "leather_helmet:1:12 iron_chestplate - leather_boots:1:30");
  if (q.has("shield")) bag.put(SLOT.offhand, "shield");
  return bag;
}
function fake(): HudState {
  const mode = q.get("mode") === "workshop" ? "workshop" : "journey", night = q.get("night") === "1", id = q.get("goal") ?? "stone";
  return {
    ...emptyState(), mode, title: "trailkeeper",
    // ?lessons=walk,look shows those tags, ?say=<notice> a notice, ?goal=torches another goal, ?begun its folded advice, ?low two hearts, ?water the bubbles.
    lessons: (q.get("lessons") ?? "").split(",").filter(Boolean) as HudState["lessons"], said: q.has("say") ? { id: `say.${q.get("say")}`, text: NOTICE_TEXT[q.get("say") as keyof typeof NOTICE_TEXT]?.en ?? "" } : null,
    health: q.has("low") ? 3 : 17, food: q.has("low") ? 5 : 15, air: q.has("water") ? 0.55 : 1, armor: mode === "workshop" || q.has("bare") ? 0 : 9, hush: 0, day: 2, dayPhase: night ? 0.62 : 0.3, region: "forest",
    slot: 3, aim: "block", goal: q.has("nogoal") ? null : { id, title: id, hint: GOAL_TEXT[id as keyof typeof GOAL_TEXT]?.hint.en, done: 1, need: q.has("many") ? 4 : 1, begun: q.has("begun"), marker: q.has("marker") ? undefined : null }, waylampsLit: 2,
  };
}

function fakeMap(state: HudState): MapView {
  const names = ["taiga", "snowy_peaks", "forest", "birch_forest", "plains", "swamp", "river", "lake", "beach", "desert", "red_canyon"];
  const wave = (x: number, z: number) => Math.sin(x * 0.55 + 1) + Math.cos(z * 0.5) + Math.sin((x + z) * 0.31);
  const seen = (x: number, z: number) => Math.hypot(x * 0.8, z) + Math.sin(x * 1.7) * 1.3 + Math.cos(z * 2.1) < 7.2;
  let found = 0;
  for (let x = -14; x < 14; x++) for (let z = -14; z < 14; z++) if (seen(x, z)) found++;
  return {
    cell: 32, found, player: { x: 0, z: 0, yaw: 0 }, region: (x, z) => (seen(x, z) ? names[Math.min(10, Math.max(0, Math.floor((wave(x, z) + 3) / 6 * 11)))] : null),
    marks: [{ kind: "waylampLit", x: 90, z: -70 }, { kind: "waylampDark", x: -420, z: 130 }, { kind: "camp", x: -40, z: 60 }, { kind: "flag", x: 130, z: 90 }, ...(state.online ? [] : [{ kind: "friend" as const, x: -90, z: -80, name: "Oriane" }])],
  };
}

/** A plain painted view that turns with the camera, so controls can be judged without the renderer. */
function backdrop(g: CanvasRenderingContext2D, canvas: HTMLCanvasElement, yaw: number, pitch: number, walk: number, night: boolean): void {
  const w = innerWidth, h = innerHeight;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const horizon = h * 0.46 + Math.tan(pitch) * h * 0.7, sky = g.createLinearGradient(0, horizon - h * 0.7, 0, horizon);
  sky.addColorStop(0, night ? "#141a38" : "#79b9c9"); sky.addColorStop(1, night ? "#343a68" : "#f3dfb4");
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const layers: [string, number, number, number][] = night ? [["#2b3560", 60, 0.9, 0], ["#20294c", 34, 1.4, 20], ["#151d38", 20, 2.2, 60]] : [["#8fb5a6", 60, 0.9, 0], ["#4f9684", 34, 1.4, 20], ["#2f7465", 20, 2.2, 60]];
  for (const [color, amp, f, drop] of layers) {
    g.fillStyle = color; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) { const a = (x / w - 0.5) * 1.6 - yaw + walk * 0.002 * f; g.lineTo(x, horizon + drop - Math.round((Math.sin(a * 3.1 * f + f * 5) + Math.sin(a * 7.3 * f)) * 0.5 * amp / 10) * 10); }
    g.lineTo(w, h); g.fill();
  }
}

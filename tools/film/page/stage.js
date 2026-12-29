/**
 * The director inside the page. It takes the running game over, puts everything on its mark and then lets it move one
 * film frame at a time: some scene time passes, the simulation makes its ticks, and the same instant is drawn in every
 * style the shot wants. The finished pictures are read back from the graphics card and sent to the recorder.
 *
 * It uses the game as it is, through window.__game (debug=1). Many members it touches are private in TypeScript; all of
 * them are listed in lib/touched.mjs.
 */
import * as THREE from "three/webgpu";
import { Fn, floor, log, perspectiveDepthToViewZ, screenUV, select, texture, uniform, vec4 } from "three/tsl";
import { DAY_TICKS, HEIGHT } from "../../../src/contract.ts";
import { BODY } from "../../../src/sim/tuning.ts";
import { Follower, cameraMove, track } from "../lib/path.mjs";
import { FPS, SHOT_DEFAULTS, stow } from "../lib/shot.mjs";
import { gone } from "../lib/touched.mjs";
import { Hands, Performer, blockCues, settle } from "./actors.js";
import { SCENES } from "./scenes.js";
import { Title } from "./title.js";
import { Shutter } from "./shutter.js";

const EYE = BODY.eye, NEAR = 0.05;
/** Blocks around the camera that the sound can reach, see REACH in src/audio/space.ts. */
const EARSHOT = 45;
const clock = window.__clock, film = window.__film;

export class Stage {
  constructor(shot, options) {
    this.app = window.__game; this.shot = { ...SHOT_DEFAULTS, ...shot };
    /** styles to draw, whether to keep the depth of the scene, size of the film */
    this.options = options;
    // No frame yet: while the scene is made ready nothing may count as the first one.
    this.frame = -Infinity; this.events = []; this.said = [];
    this.shutter = shot.shutter === 3 ? new Shutter() : null;
    /** Milliseconds spent on each kind of work, for the report of a take. */
    this.cost = { draw: 0, read: 0, send: 0 };
    /** How much of the title is to be seen in every frame in which it is on, and who hides the rest. */
    this.sights = [];
  }
  async spend(kind, work) { const from = clock.real.now(); try { return await work(); } finally { this.cost[kind] += clock.real.now() - from; } }
  get core() { return this.app.core; }
  get sim() { return this.app.session.sim; }
  get world() { return this.app.land.world; }

  // ---- Getting ready -----------------------------------------------------------------------------------------------

  /**
   * Stops the clocks, dresses the scene, waits for all land in view and only then builds the styles, one after the other.
   * Each is drawn twice as soon as it is built, as the game itself does it, so nothing is built during the shot. After
   * open(), step() makes the first frame of the pre-roll.
   */
  async open() {
    const { app, core, options } = this, { styles } = core, first = styles.active, lost = gone("App", app);
    if (lost.length) throw new Error(`The game has changed and no longer has what the rig needs of it: ${lost.join(", ")}. See tools/film/lib/touched.mjs`);
    if (this.shot.profiles && options.draw.length) {
      const { prepareProfiles } = await import("./profiles.js");
      this.profiles = await prepareProfiles(app, this.shot.profiles, options.draw);
    }
    clock.hold(this.shot.seedOfChance ?? 1);
    this.profiles?.retain();
    app.clock = 0; app.last = clock.now; app.slowAt = 0;
    core.due = () => true; core.resolution.sample = () => false; core.autoTier = false;
    // In play, styles are built in the time that frames leave over. Here no frame comes until they are built.
    core.breather.breathe = () => new Promise((done) => clock.real.set(done, 0));
    // Until this moment the game ran by itself, and on a busy machine it draws smaller pictures to keep up. A film has time.
    core.resolution.scale = 1; core.resized = true;
    // A phone draws at most 1280 pixels across. Its film keeps everything else of a phone's quality at the size of the film.
    const wide = core.quality.mobile ? { maxWidth: Math.max(...options.size), maxHeight: Math.min(...options.size) } : null;
    if (wide || this.shot.quality) { Object.assign(core.quality, wide, this.shot.quality); styles.qualityChanged(); }
    this.present();
    let looks = [];
    /** Whether frames are drawn at all. A scout runs through a shot with closed eyes and opens them for its stills. */
    this.show = (on) => { looks = on ? options.draw : []; this.drawing = on; };
    styles.render = (frame) => { styles.lastFrame = frame; this.view = frame; for (const id of looks) styles.draw(styles.slots[id], frame, null); };
    this.dress();
    await this.landed();
    core.around.reset();
    // A style that is built behind the active one is rehearsed and then put to sleep. Without an active one it is not.
    styles.active = null;
    for (const id of [first, ...options.draw.filter((id) => id !== first)]) {
      // Real streams surfaces between frames. With the simulation frozen,
      // wait for all of them before exposing the shot. The game frame that
      // was queued before this load stays on the film clock.
      if (id === "real") {
        const raf = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
        window.requestAnimationFrame = clock.real.raf;
        window.cancelAnimationFrame = clock.real.caf;
        try {
          await styles.prepare(id);
          const missing = await styles.get(id).ground.stuff.load();
          if (missing.length) throw new Error("Missing Real materials: " + missing.join(", "));
        } finally {
          window.requestAnimationFrame = raf;
          window.cancelAnimationFrame = cancel;
        }
      } else await styles.prepare(id);
      // The avatar wardrobe loads independently of the creature and item orders.
      // Start the first pose only once the arm and hand mesh for this style is present.
      await app.actors.ready(id);
      await this.dressed();
      looks = [id];
      for (let i = 0; i < 2; i++) clock.pass(0);
      // Models are ordered when they are first needed.
      await this.dressed();
    }
    styles.active = first; looks = options.draw;
    if (options.depth) this.packer = depthPacker(core);
    core.around.reset();
    // What counts is the size of the pictures that the styles really paint, not that of the canvas they are shown on.
    const sizes = [core.size, ...options.draw.map((id) => styles.slots[id].target)];
    return { styles: options.draw, width: Math.min(...sizes.map((t) => t.width)), height: Math.min(...sizes.map((t) => t.height)), backend: core.caps.backend, tier: core.quality.tier, hdr: core.caps.hdr, regions: app.land.regions, far: core.camera.far, distance: this.move?.distance ?? 0,
      waylamps: (this.app.session.shared ? [] : this.sim.waylamps).map(({ index, x, y, z, raised, braziers }) => ({ index, at: [x, y, z], raised, braziers })) };
  }

  /** Bodies and items are modelled on worker threads. Nobody may pop up in the middle of a shot, so they are waited for. */
  async dressed() {
    const { actors } = this.app;
    for (let n = -1; n !== actors.orders.size;) { n = actors.orders.size; await Promise.all(actors.orders.values()); }
    // The meshes are handed over in a task of their own after the promise.
    await new Promise((done) => clock.real.set(done, 0));
  }
  /** All land in view stands: with the clock stopped the builder works until nothing is left to do. */
  async landed() {
    const { app, world } = this, c = this.eye();
    for (let round = 0; round < 400; round++) {
      app.land.stream(c.x, c.z, c.yaw);
      world.work(1); app.land.take(1);
      if (app.land.settled) return;
      await new Promise((done) => clock.real.set(done, 0));
    }
    throw new Error(`The land does not finish: ${JSON.stringify(world.progress)}`);
  }

  dress() {
    const { app, shot, sim, world } = this, { session } = app, seconds = shot.frames / FPS;
    this.eyes = shot.camera === "eyes";
    // Shared worlds are placed by the server, see server/clock.mjs.
    if (session.shared) this.meet(shot.start.tick, shot.start.dayTick);
    else {
      const m = shot.maker, start = m?.at ?? shot.camera.path[0], [x, y, z] = settle(world, start), p = sim.player;
      Object.assign(p, { x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, peak: y, flying: m ? !!m.fly : true });
      stow(p, m);
      if (m?.health !== undefined) p.health = m.health;
      if (m?.food !== undefined) p.food = m.food;
    }
    this.hands = new Hands({ do: [], ...shot.maker }, sim);
    app.hub.yaw = this.hands.yaw; app.hub.pitch = this.hands.pitch; app.hub.slot = this.hands.slot;
    if (!shot.ui) app.ui.el.style.display = "none";
    // Whose hands the interface thinks it is in decides between keys, buttons of a controller and thumbs on glass.
    if (shot.hands) app.hub.use(shot.hands);
    this.screens = [...(shot.screens ?? [])].sort((a, b) => a.at - b.at);
    if (shot.css) document.head.append(Object.assign(document.createElement("style"), { textContent: shot.css }));
    // Clicks of the interface are not events of the simulation. They are noted for the sound step.
    app.audio.cue = (cue) => { this.said.push(cue); };
    if (session.shared) {
      app.ui.play();
      // To their own page every maker is number 1 and wears the first coat, while friends see the coat of their real
      // number. Side by side that would be two people, so here everybody wears the coat that the others see.
      const { you } = app.friends.play, dye = app.actors.dye.bind(app.actors);
      app.actors.dye = (model, a) => dye(model, a.id === 1 ? { ...a, id: you } : a);
    }
    app.hub.sample = (tick) => {
      const input = this.hands.input(tick, this.scene);
      for (const word of this.hands.words.splice(0)) app.friends.play?.emote(word);
      for (const [kind, x, y, z] of this.hands.pings.splice(0)) app.friends.play?.ping(kind, x, y, z);
      app.hub.yaw = input.yaw; app.hub.pitch = input.pitch; app.hub.slot = input.slot;
      for (const c of this.hands.commands.splice(0)) app.session.command(c);
      return input;
    };
    this.phase = shot.time === undefined ? null : typeof shot.time === "number" ? null : track(shot.time, "linear");
    if (!session.shared) this.setPhase(this.phase ? this.phase(0) : shot.time ?? 0.12);
    this.speed = track(shot.speed ?? 1); this.scene = -shot.lead; this.due = 0; this.ticked = 0; this.alpha = 1; this.time = 0; this.made = 0;
    this.cast = session.shared ? [] : (shot.creatures ?? []).map((c) => new Performer(c, sim));
    this.own = new Set(this.cast.map((c) => c.body.id));
    this.cues = session.shared ? [] : blockCues(shot.blocks, world);
    while (this.cues.length && this.cues[0].at === -Infinity) { const c = this.cues.shift(); world.setBlock(c.x, c.y, c.z, c.state); }
    const { name, ...words } = typeof shot.scene === "string" ? { name: shot.scene } : shot.scene ?? {};
    if (name && !SCENES[name]) throw new Error(`Unknown scene "${name}". Known: ${Object.keys(SCENES).join(", ")}`);
    this.scenery = name ? SCENES[name](words, this) : null;
    this.scenery?.prepare?.(this);
    if (shot.title) { this.title = new Title(shot.title, { world, sim, core: this.core }); this.title.play(-1); this.core.addLayer(this.title); }
    sim.drain();

    // The picture between two ticks: after n whole ticks it shows tick n exactly, never one before.
    const stage = this;
    session.pace = { advance: () => stage.due, get alpha() { return stage.alpha; } };
    delete session.advance; film.rolling = true;
    const advance = session.advance.bind(session);
    session.advance = (dt, sample) => { const events = advance(dt, sample); this.events = events; return events; };
    if (!session.shared) {
      const step = sim.step.bind(sim);
      sim.step = (input, commands) => { this.before(); step(input, commands); this.after(); };
      const view = sim.view.bind(sim);
      sim.view = (alpha) => { for (const p of this.cast) p.drawn(alpha); return view(alpha); };
    }
    const look = session.view.bind(session), hidden = new Set(shot.hidden);
    session.view = () => {
      const v = look();
      if (!shot.maker && !session.shared && !this.eyes) return { ...v, actors: v.actors.slice(1), held: null };
      if (!hidden.size && !this.profiles) return v;
      const nameOf = (a) => a.id === 1 ? (session.shared ? shot.maker.name : "maker") : a.name;
      const visible = hidden.size ? v.actors.filter((a) => !hidden.has(nameOf(a))) : v.actors;
      return { ...v, actors: this.profiles ? visible.map((a) => this.profiles.dress(a, nameOf(a))) : visible };
    };

    if (this.eyes) { app.rig.firstPerson = true; this.fov = track(shot.fov ?? 70); app.lens = () => this.fov(this.t()); app.rig.calm = true; return; }
    this.move = cameraMove({ fov: shot.fov, ...shot.camera }, seconds);
    // A tracked lens replaces the follow camera. It cannot be pushed into
    // the player's eyes by a wall and must never draw the hand over the shot.
    app.rig.setBehind(true);
    app.rig.tucked = false;
    app.rig.play = () => this.eye();
  }
  setPhase(phase) { this.sim.dayTick = Math.round((((phase % 1) + 1) % 1) * DAY_TICKS); }

  /** Film seconds of the current frame. During the pre-roll the camera waits at its first place. */
  t() { return Math.max(0, this.frame) / FPS; }
  eye() {
    if (this.eyes) { const p = this.sim.player; return { x: p.x, y: p.y + EYE, z: p.z, yaw: this.app.hub.yaw, pitch: this.app.hub.pitch, fov: 70 }; }
    return this.move(this.t(), this.shot.camera.follow ? this.following() : null);
  }
  following() { const { follow } = this.shot.camera; return (this.follower ??= new Follower(follow)).to(this.frame, this.positionOf(follow.who ?? "maker")); }
  positionOf(who) {
    const v = this.app.session.view().actors, a = who === "maker" ? v.find((x) => x.kind === "maker") : typeof who === "number" ? v.find((x) => x.id === this.cast[who].body.id) : v.find((x) => x.name === who);
    return a ? [a.x, a.y, a.z] : null;
  }

  // ---- One frame ---------------------------------------------------------------------------------------------------

  before() {
    // The scene has moved on by one tick: what is due now happens in it.
    this.ticked++;
    this.scene = this.ticked / 60 - this.shot.lead;
    if (this.phase) this.setPhase(this.phase(this.t()));
    while (this.cues.length && this.cues[0].at <= this.scene + 1e-9) { const c = this.cues.shift(); this.sim.setBlock(c.x, c.y, c.z, c.state, c.by); }
    for (const p of this.cast) p.before();
    this.scenery?.before?.(this);
  }
  after() {
    const { sim } = this;
    for (const p of this.cast) p.after(this.scene);
    if (sim.tick % 3 === 0) {
      if (!this.shot.wild && sim.creatures.some((c) => !this.own.has(c.id))) sim.creatures = sim.creatures.filter((c) => this.own.has(c.id));
    }
    this.scenery?.after?.(this);
  }

  /**
   * One film frame. `frame` counts from -(pre-roll); 0 is the first one that is kept. During the pre-roll the scene stands
   * still until its lead begins, while the styles gather light and shadows for the first camera place.
   */
  async step(frame) {
    const { app, shot, world } = this;
    await this.dressed();
    // What a scene or a title changes in this frame has to be in the land before it is built and drawn.
    this.scenery?.frame?.(this, frame);
    this.title?.play(frame);
    world.work(1);
    const samples = this.shutter && frame > 0 ? 3 : 1;
    let events;
    for (let i = 1; i <= samples; i++) {
      this.frame = frame - 1 + i / samples;
      await this.expose(frame, samples);
      if (samples > 1) {
        (events ??= []).push(...this.events);
        if (i < samples && this.drawing !== false) {
          for (const key of this.options.keep) this.shutter.expose(key, await this.spend("read", () => this.picture(key)), i);
        }
      }
    }
    if (events) this.events = events;
    return this.log();
  }

  async expose(frame, samples) {
    const { app, shot } = this;
    const lead = Math.round(shot.lead * FPS), runs = frame > -lead || app.session.shared, speed = frame > 0 ? this.speed(frame / FPS) / samples : 1;
    // Scene time in ticks. A tick is due as soon as the picture needs anything after the last one.
    const now = this.time += runs ? speed * (60 / FPS) : 0, need = Math.ceil(now - 1e-6);
    this.due = Math.max(0, need - this.made); this.made += this.due;
    this.alpha = Math.min(1, Math.max(0, 1 - (need - now)));
    this.view = null; this.events = [];
    if (shot.freshSky) this.renewSky();
    // In a shared world the room keeps its own scene time. It is the time of the film.
    if (app.session.shared) this.scene = frame / FPS;
    this.turnPages();
    await this.spend("draw", () => clock.pass((runs ? speed : 1) * 1000 / FPS));
    if (!this.view) throw new Error("The game did not draw this frame");
    if (this.title && frame >= this.title.on) this.sights.push({ frame, ...this.title.seen(this.view.camera, this.options.size[0] / this.options.size[1], this.view.actors) });
    if (frame >= 0) {
      const { x, z } = this.view.camera, near = [Math.floor(x) - EARSHOT, Math.floor(z) - EARSHOT, Math.floor(x) + EARSHOT, Math.floor(z) + EARSHOT];
      this.beenTo = this.beenTo ? this.beenTo.map((v, i) => (i < 2 ? Math.min(v, near[i]) : Math.max(v, near[i]))) : near;
    }
  }
  /**
   * The Real style solves its sky a few rows a frame. A clock that a film turns a hundred times as fast as life outruns that: the style
   * then takes every such lag for a jump in time and puts the whole new sky up at once, a dozen frames apart, and the light that bounces and the
   * glow of the lamps begin anew. Told that it knows no sky at all, it solves a whole one for this very frame, and light flows with the clock.
   */
  renewSky() { const real = this.core.styles.get("real"); if (real) real.sky.solving = Infinity; }
  /**
   * Opens and closes screens of the interface, and presses what is on them. This goes by film time and not by scene time:
   * a world of one's own stands still while a screen is open.
   */
  turnPages() {
    while (this.screens.length && this.screens[0].at <= this.t() + 1e-9 && this.frame >= 0) {
      const { go, press } = this.screens.shift(), { ui } = this.app;
      // The title paints a backdrop of its own unless it is told that a world runs behind it.
      if (go === "title") ui.liveBackdrop(true);
      if (go !== undefined) ui.go(go);
      if (press) { const el = ui.el.querySelector(press); if (!el) throw new Error(`There is nothing to press at "${press}" in frame ${this.frame}`); el.click(); }
    }
  }
  /** Shared worlds: waits until this page has read `count` messages of the room. */
  async heard(count) {
    for (const end = clock.real.now() + 20_000; clock.net.got < count;) {
      if (clock.real.now() > end) throw new Error(`Only ${clock.net.got} of ${count} messages have come`);
      await new Promise((done) => clock.real.set(done, 0));
    }
  }
  /** Shared worlds: the first moment of the shot on this side, the counterpart of `begin` in server/clock.mjs. */
  meet(tick, dayTick) {
    const { sim } = this, p = sim.player;
    Object.assign(sim, { tick, dayTick, outgoing: [], past: [] });
    sim.playout.reset(); sim.tracks.clear(); sim.shown.clear(); sim.ghosts.clear();
    const m = this.shot.maker, [x, y, z] = settle(this.world, m.at);
    Object.assign(p, { x, y, z, px: x, py: y, pz: z, vx: 0, vy: 0, vz: 0, peak: y, flying: !!m.fly, action: "idle", actionTick: tick, stride: 0, gesture: null, gestureEnd: 0 });
    Object.assign(sim.corrections, { count: 0, largest: 0, refused: 0 });
  }
  /** How a shared shot ended for this player: corrections by the room would show as small slips of the own maker. */
  ending() { const { sim } = this; return { corrections: { ...sim.corrections }, world: this.world.hash(), tick: sim.tick }; }
  /** Everything that decides the picture and the sound of this frame, as plain data. */
  log() {
    const { view, events, sim } = this;
    return { f: this.frame, tick: sim.tick, scene: Math.round(this.scene * 1e6) / 1e6, view: JSON.parse(JSON.stringify(view)), events: JSON.parse(JSON.stringify(events)), ...(this.scenery?.facts ? { stage: this.scenery.facts() } : {}), ...(this.said.length ? { cues: this.said.splice(0) } : {}) };
  }
  /** A map of the land around the start of the shot, with the ways of camera and look on it. */
  async map(reach, zoom) {
    const { drawMap } = await import("./map.js"), { camera: c, frames } = this.shot, way = (color, pick) => ({ color, every: 60, points: Array.from({ length: Math.floor(frames / 6) + 1 }, (_, i) => pick(this.move((i * 6) / FPS))).map((p, i) => (i % 10 ? p : p)) });
    const at = this.move ? this.move(0) : this.sim.player, marks = this.move ? [{ ...way("#ffffff", (v) => [v.x, v.y, v.z]), every: 10 }, ...(c.look ? [{ color: "#ff5fa2", every: 1, points: c.look }] : [])] : [];
    return drawMap(this.world, Math.round(at.x), Math.round(at.z), reach, zoom, marks);
  }
  /**
   * The land in earshot of every place the camera has been to, for the sound step: what stands between a sound and the
   * camera, and what is dug, decides how it sounds. It is the land after the last frame; the changes on the way are in the
   * log. Numbers of blocks, two bytes each, x fastest, then z, then y.
   */
  async surroundings(url, who = "") {
    const [x0, z0, x1, z1] = this.beenTo, nx = x1 - x0 + 1, nz = z1 - z0 + 1, cells = new Uint16Array(nx * nz * HEIGHT);
    let i = 0;
    for (let y = 0; y < HEIGHT; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) cells[i++] = this.world.get(x, y, z);
    const answer = await fetch(`${url}?who=${who}`, { method: "POST", body: new Blob([cells]) });
    if (!answer.ok) throw new Error(`The recorder refused the land: ${await answer.text()}`);
    return { from: [x0, 0, z0], size: [nx, HEIGHT, nz] };
  }
  hashes() { const { sim, world } = this; return { sim: sim.hash?.() ?? null, world: world.hash() }; }

  // ---- Pictures ----------------------------------------------------------------------------------------------------

  /** A target with the exact size of the film, and the quads that fill it. */
  present() {
    const [w, h] = this.options.size;
    this.pages = new Map(); this.reads = new Map();
    this.page = (key) => {
      if (!this.pages.has(key)) this.pages.set(key, new THREE.RenderTarget(w, h, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace, generateMipmaps: false }));
      return this.pages.get(key);
    };
  }
  /** Draws a finished style with the game's own last pass, at rest, or the packed depth, into a page and reads it. */
  async picture(key) {
    const { core } = this, { renderer } = core.device, [w, h] = this.options.size, page = this.page(key), before = renderer.getRenderTarget();
    if (key === "depth") this.packer.draw(renderer, page);
    else {
      core.compositor.set(core.styles.slots[key].target.texture, null, 1);
      renderer.setRenderTarget(page);
      core.compositor.quad.render(renderer);
    }
    renderer.setRenderTarget(before);
    // Rows come padded to 256 bytes.
    const row = w * 4, wide = Math.ceil(row / 256) * 256, { backend } = renderer, texture = backend.device ? backend.get(page.texture).texture : null;
    const pack = (raw, out) => { if (wide === row) out.set(raw.subarray(0, row * h)); else for (let y = 0; y < h; y++) out.set(raw.subarray(y * wide, y * wide + row), y * row); return out; };
    if (!texture) { const raw = await renderer.readRenderTargetPixelsAsync(page, 0, 0, w, h); return raw.byteLength === row * h ? raw : pack(raw, new Uint8Array(row * h)); }
    // three.js makes a new buffer for each picture it reads and never gives one back: at 1920x1080 in five streams the page dies of it after 730
    // frames, with 60 GB in use. Here each stream has one buffer and one array, which hold until its next picture.
    if (!this.reads.has(key)) this.reads.set(key, { buffer: backend.device.createBuffer({ size: wide * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), out: new Uint8Array(row * h) });
    const { buffer, out } = this.reads.get(key), encoder = backend.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: wide }, { width: w, height: h });
    backend.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    try { return pack(new Uint8Array(buffer.getMappedRange()), out); } finally { buffer.unmap(); }
  }
  /**
   * Sends the pictures of this frame to the recorder and waits until it has them. They travel as blobs: a plain array would
   * be copied to the debugger as text on its way, at a third of a second for each picture. Chrome keeps a blob until the
   * garbage collector finds it, and gives up at about two gigabytes of them, so the collector is called now and then.
   */
  async send(url, frame) {
    await Promise.all(this.options.keep.map(async (key) => {
      const body = await this.spend("read", () => this.picture(key));
      if (this.shutter && this.frame > 0) this.shutter.expose(key, body, 3);
      const answer = await this.spend("send", () => fetch(`${url}?stream=${this.options.keys?.[key] ?? key}&frame=${frame}`, { method: "POST", body: new Blob([body]) }));
      if (!answer.ok) throw new Error(`The recorder refused ${key} ${frame}: ${await answer.text()}`);
    }));
    if (frame % 8 === 7) window.gc?.();
  }

  // ---- Interface ---------------------------------------------------------------------------------------------------

  /** Puts one style's picture under the interface, so that a screenshot of the page holds both. */
  async plate(key) {
    const [w, h] = this.options.size, pixels = await this.picture(key);
    if (!this.under) {
      this.under = Object.assign(document.createElement("canvas"), { width: w, height: h });
      this.under.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none";
      this.app.canvas.after(this.under);
      this.ink = this.under.getContext("2d", { alpha: false });
    }
    this.ink.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), w, h), 0, 0);
    this.app.looks.now = key; this.app.ui.setLook(key);
    // The picker of the looks moves its mark once a frame, and here one frame is shown in several looks.
    if (this.app.ui.screen === "looks") this.app.ui.pages.looks.update();
    await new Promise((done) => clock.real.raf(() => clock.real.raf(done)));
  }
}

/**
 * Depth of the scene as a picture: how far the first solid surface is from the camera plane, on a logarithmic scale from
 * 0.05 blocks to the end of the view, 16 bits in red and green. 65535 means sky. It comes from the Voxel style, whose
 * solid pass holds land, bodies and particles at full size. Water is not in it: there it gives the ground below.
 */
function depthPacker(core) {
  const solid = core.styles.get("voxel").solid, far = uniform(300), material = new THREE.NodeMaterial();
  material.name = "film-depth"; material.depthTest = material.depthWrite = false;
  material.fragmentNode = Fn(() => {
    const d = texture(solid.depthTexture, screenUV).level(0).r.toVar(), z = perspectiveDepthToViewZ(d, NEAR, far).negate().max(NEAR);
    const code = select(d.greaterThanEqual(1), 65535, floor(log(z.div(NEAR)).div(log(far.div(NEAR))).mul(65534).add(0.5)).min(65534)).toVar();
    const high = floor(code.div(256));
    return vec4(high.div(255), code.sub(high.mul(256)).div(255), 0, 1);
  })();
  const quad = new THREE.QuadMesh(material);
  return { draw(renderer, target) { far.value = core.camera.far; renderer.setRenderTarget(target); quad.render(renderer); } };
}

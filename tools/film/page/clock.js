/**
 * Runs in the page before any script of the game. It puts the game's clocks, timers and animation frames in our hands:
 * after hold() no time passes at all until pass() says how much. A frame may then take as long as the machine likes, the
 * game never notices, and the same shot always sees the same times.
 *
 * Until hold() everything runs as usual, so loading is as fast as always.
 */
(() => {
  const real = {
    now: performance.now.bind(performance), date: Date.now, raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window),
    set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window), every: window.setInterval.bind(window), stop: window.clearInterval.bind(window),
  };
  /** Far beyond any real page time, so that nothing planned while loading lies in the future of the film. */
  const START = 1e7, DATE = Date.UTC(2026, 11, 24, 12);
  /** Shorter timers are only ways to let the browser breathe between two pieces of work. They stay real. */
  const YIELD = 5;
  let held = false, now = START, ids = 1e6, frames = new Map(), timers = new Map();

  performance.now = () => (held ? now : real.now());
  Date.now = () => (held ? DATE + (now - START) : real.date());
  window.requestAnimationFrame = (f) => { const id = ++ids; frames.set(id, f); if (!held) real.raf((t) => { if (!held && frames.delete(id)) f(t); }); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  const plan = (f, ms, args, again) => { const id = ++ids; timers.set(id, { at: now + Math.max(0, ms), order: id, run: () => (typeof f === "function" ? f(...args) : undefined), again }); return id; };
  window.setTimeout = (f, ms = 0, ...args) => (held && ms > YIELD ? plan(f, ms, args, 0) : real.set(f, ms, ...args));
  window.setInterval = (f, ms = 0, ...args) => (held ? plan(f, Math.max(1, ms), args, Math.max(1, ms)) : real.every(f, ms, ...args));
  window.clearTimeout = (id) => { if (!timers.delete(id)) real.clear(id); };
  window.clearInterval = (id) => { if (!timers.delete(id)) real.stop(id); };

  // Once the clock stands, everybody who asks for chance gets one row of numbers, the same in every take. Not before: three
  // names its materials by chance, and a row that starts twice would give two of them the same name.
  let dice = 1;
  const chance = Math.random.bind(Math);
  Math.random = () => { if (!held) return chance(); dice = (dice + 0x6d2b79f5) >>> 0; let t = Math.imul(dice ^ (dice >>> 15), dice | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // The world thread answers whenever it is done. Refused here, the game builds its land on this thread instead, which the
  // stage can finish before every single frame.
  const Native = window.Worker;
  window.Worker = class extends Native { constructor(url, options) { if (/world\.worker/.test(String(url))) throw new Error("film: the land is built on the main thread"); super(url, options); } };

  // The film is made for ordinary screens: colours above white would be cut off later, so they are never asked for.
  const media = window.matchMedia.bind(window);
  window.matchMedia = (q) => (/dynamic-range/.test(q) ? media("not all") : media(q));

  // Messages that left and arrived, so that a shared world can be walked in step with its server.
  const Socket = window.WebSocket, net = { sent: 0, got: 0 };
  window.WebSocket = class extends Socket {
    constructor(...a) { super(...a); if (!/^ws:\/\/127/.test(a[0]) || String(a[1]).startsWith("vite")) return; this.counts = true; super.addEventListener("message", () => real.set(() => { net.got++; }, 0)); }
    send(data) { if (this.counts) net.sent++; super.send(data); }
  };

  /** Pictures of the interface move with CSS. Each animation is stopped and set to the film's time by hand. */
  const born = new WeakMap();
  const pose = () => {
    for (const a of document.getAnimations()) {
      let from = born.get(a);
      if (from === undefined) born.set(a, (from = now - (Number(a.currentTime) || 0)));
      const end = a.effect?.getComputedTiming().endTime ?? Infinity, at = now - from;
      if (at >= end) { try { a.finish(); } catch { a.cancel(); } } else { a.pause(); a.currentTime = at; }
    }
  };

  window.__clock = {
    real, net,
    get held() { return held; },
    get now() { return now; },
    hold(seed = 1) { if (held) return; held = true; now = START; dice = seed >>> 0; },
    seed(n) { dice = n >>> 0; },
    /** Lets `ms` go by: timers that fall due run in their order, then one animation frame. */
    pass(ms) {
      const until = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= until && (!next || t.at < next[1].at || (t.at === next[1].at && t.order < next[1].order))) next = [id, t];
        if (!next) break;
        const [id, t] = next;
        now = Math.max(now, t.at);
        if (t.again) t.at += t.again; else timers.delete(id);
        t.run();
      }
      now = until;
      const due = [...frames.values()];
      frames = new Map();
      for (const f of due) f(now);
      pose();
    },
  };

  // The game hands out its renderer once, on window.__oce. This is the first moment to reach it, before its first frame.
  let hook;
  window.__film = { rolling: false };
  Object.defineProperty(window, "__oce", { configurable: true, get: () => hook, set: (v) => { hook = v; window.__filmOpen?.(v); } });
  /**
   * While the game loads, nothing is drawn. Styles gather light over many frames, and how many frames loading takes differs
   * from run to run; so every take would start with another past.
   */
  window.__filmOpen = (oce) => {
    const { core } = oce;
    core.styles.render = (frame) => { core.styles.lastFrame = frame; };
    core.warmOthers = () => Promise.resolve();
  };
  /**
   * A world of its own starts to tick the moment it opens, long before the camera rolls, and how many ticks that are
   * depends on the machine. It is held at tick 0 here until the stage lets it go. A shared world keeps going: its server
   * would throw a silent guest out.
   */
  let game;
  Object.defineProperty(window, "__game", {
    configurable: true, get: () => game,
    set: (app) => {
      game = app;
      let session = app.session;
      Object.defineProperty(app, "session", {
        configurable: true, get: () => session,
        set: (s) => { session = s; if (s && !s.shared && !window.__film.rolling) s.advance = () => []; },
      });
    },
  });
})();

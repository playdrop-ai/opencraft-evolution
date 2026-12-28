// Read only. Coordinates of real controls in the current visual viewport, for
// XCTest / Android Instrumentation. Only the native test ever touches the screen.
(() => {
  const mark = key => Math.round(performance.getEntriesByName("opencraft." + key)[0]?.startTime || 0);
  let stage = 0, tapAt = 0, shownAt = 0, progress = 0, frames = 0, start = 0, lowScale = 1;
  document.addEventListener("pointerdown", e => {
    if (tapAt || !e.target.closest?.(".oc-pane[data-look=voxel]")) return;
    tapAt = performance.now();
    progress = Math.round(window.__game.core.styles.status("voxel").progress * 100);
  }, true);
  function point(step, target) {
    const box = document.querySelector(target)?.getBoundingClientRect();
    if (!box?.width || !box.height) return;
    const x = (box.x + box.width / 2) / innerWidth, y = (box.y + box.height / 2) / innerHeight;
    if (x > 0 && y > 0 && x < 1 && y < 1) document.title = [step, x.toFixed(5), y.toFixed(5)].join(" ");
  }
  setInterval(() => {
    const g = window.__game;
    if (!g || !g.marks?.ready) return;
    if (mark("first_break") && !tapAt) {
      if (!start) { start = performance.now(); frames = g.frames; }
      lowScale = Math.min(lowScale, window.__oce?.stats()?.scale ?? 1);
    }
    if (!stage && g.ui.current === "title") point("start", ".oc-way.is-main");
    if (!stage && g.stage === "play" && g.session?.sim?.aim && mark("playable") && document.querySelector(".oc-discover:not([hidden])")) {
      document.title = "mine 0.5 0.5";
      stage = 1;
    }
    if (stage === 1 && mark("first_break") && g.hub.device === "touch") {
      point("looks", ".oc-rail .oc-brush");
      if (g.ui.current === "looks") stage = 2;
    }
    if (stage === 2) {
      if (document.querySelector(".oc-all-looks")) point("free", ".oc-all-looks");
      else if (document.querySelector(".oc-pane:not(.is-guided)[data-look=voxel]")) stage = 3;
    }
    if (stage === 3) {
      point("voxel", ".oc-pane[data-look=voxel]");
      if (g.looks.now === "voxel") { shownAt = performance.now(); stage = 4; }
    }
    if (stage === 4) {
      point("back", ".oc-close");
      if (mark("style_1") && !g.ui.current && g.stage === "play") {
        const fps = Math.round((g.frames - frames) * 1000 / (performance.now() - start));
        document.title = ["pass", mark("playable"), mark("first_break"), mark("style_1"),
          "fromTap", Math.round(shownAt - tapAt), "prepared", progress,
          "fps", fps, "minScale", lowScale.toFixed(2)].join(" ");
        stage = 5;
      }
    }
  }, 125);
})();

/**
 * The app icon, a lantern on the edge of the land, and another direction that was drawn beside it. Shapes follow the things of the game.
 */
(() => {
  const poly = (p) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
  const curve = (p, close = false) => { const m = p.length, at = (i) => (close ? p[(i + m) % m] : p[Math.max(0, Math.min(m - 1, i))]); let d = `M${p[0][0]} ${p[0][1]}`; for (let i = 0; i < (close ? m : m - 1); i++) { const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2); d += `C${b[0] + (c[0] - a[0]) / 6} ${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6} ${c[1] - (e[1] - b[1]) / 6} ${c[0]} ${c[1]}`; } return d + (close ? "Z" : ""); };
  const smooth = (a, b, v) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
  const disc = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z`;
  const FULL = "M0 0H1024V1024H0Z";
  const MATERIALS = {
    night: { ramp: ["#0d1533", "#16234f", "#23397a", "#3a5cab", "#6a8fd6"] },
    brass: { ramp: ["#5d4319", "#94702e", "#c79a4b", "#f0d38f", "#fff0c4"], metal: 1, rough: 44, grain: [0.03, 0.09, 0.7], bump: [0.12, 0.3, 0.5] },
    flame: { ramp: ["#ee8a34", "#ffab48", "#ffcb6c", "#ffe7a6", "#fffbea"], glow: 1 },
    evening: { ramp: ["#141a3c", "#232a5c", "#4b3d78", "#a2587a", "#f0a064"] },
    iron: { ramp: ["#1b2130", "#333c4c", "#566273", "#8d99a8", "#d5dde4"], metal: 1, rough: 40, shine: 0.5, grain: [0.05, 0.05, 0.7], bump: [0.12, 0.12, 0.8] },
    glass: { ramp: ["#d9702c", "#f79a3e", "#ffc05e", "#ffe098", "#fff6d2"], glow: 1 },
    grass: { ramp: ["#1f4a22", "#33752f", "#57a43f", "#8fd05c", "#d2f090"], grain: [0.05, 0.05, 1.4], bump: [0.1, 0.1, 2.4], rough: 8, shine: 0.04 },
    earth: { ramp: ["#2c1c14", "#4c3322", "#765238", "#a27a54", "#d0a97e"], grain: [0.03, 0.05, 1.5], bump: [0.06, 0.1, 3], rough: 10, shine: 0.05 },
  };
  /** Sky with the light of the subject in it, and one or two terraces below. */
  const scene = (cx, cy, r) => [
    { d: FULL, mat: "night", back: true, sky: true, h: 0, lift: 0, t: (x, y) => { const d = Math.hypot(x - cx, y - cy) / r; return -1.9 + 3.6 * smooth(1.15, 0.2, d); } },
  ];

  /** 1. A Wayspark cut in quarters: the same flame, seen four times. */
  function wayspark() {
    const k = 2.42, X = (x) => 512 + (x - 256) * k, Y = (y) => 512 + (y - 268) * k, at = (p) => p.map(([x, y]) => [X(x), Y(y)]);
    const A = [256, 88], B = [316, 188], C = [330, 262], D = [294, 334], E = [256, 366], F = [218, 334], G = [182, 262], H = [196, 188];
    const a = [256, 158], b = [288, 220], c = [286, 280], d = [256, 326], e = [226, 280], f = [224, 220];
    const hot = (x, y) => 4.2 - 3.1 * Math.min(1, Math.hypot((x - 512) / 210, (y - Y(236)) / 380)) ** 1.5;
    const facet = (pts, tilt, t) => ({ real: (x, y) => hot(x, y) + t * 0.5, d: poly(at(pts)), mat: "flame", h: 52, lift: 5, bevel: 10, tilt, t: () => t + 0.55 });
    const arm = (s) => ({ stroke: curve(at([[256, 396], [256 + s * 70, 372], [256 + s * 116, 304], [256 + s * 114, 222], [256 + s * 88, 160]])), w: 33 * k, weight: 1.7, mat: "brass", h: 18, lift: 34, bevel: 15.5 * k });
    return {
      materials: MATERIALS, pixel: 1024 / 20, voxel: 1024 / 28, bloom: "#ffb055", divider: "#1a1328", gap: 7, outline: "#121426",
      split: (x, y) => [y < 512 ? (x < 512 ? 0 : 1) : x < 512 ? 2 : 3, Math.min(Math.abs(x - 512), Math.abs(y - 512))],
      parts: [...scene(512, 480, 600),
        { d: poly([[-20, 1100], [-20, 984], [102, 984], [102, 938], [205, 938], [205, 896], [819, 896], [819, 938], [922, 938], [922, 984], [1044, 984], [1044, 1100]]), mat: "grass", back: true, rim: true, h: 4, lift: 6, bevel: 16, t: (x, y) => 0.2 - 1.6 * smooth(900, 1010, y) },
        arm(-1), arm(1), { d: poly(at([[182, 424], [214, 380], [298, 380], [330, 424]])), mat: "brass", h: 24, lift: 30, bevel: 40 },
        facet([A, H, f, a], [-0.6, -0.5], 0.4), facet([A, B, b, a], [0.5, -0.5], -0.2), facet([B, C, c, b], [0.9, 0.1], -0.9), facet([C, D, E, d, c], [0.6, 0.7], -1.2), facet([E, F, G, e, d], [-0.5, 0.8], -0.7), facet([G, H, f, e], [-0.9, 0], 0.2),
        { d: poly(at([a, b, c, d, e, f])), mat: "flame", h: 62, lift: 6, bevel: 12, t: () => 2, real: () => 4 }],
    };
  }
  /**
   * The app icon: the lantern of the game on the edge of the land, at dusk. From left to right it is Pixel, Voxel, Toon and Real, and below it lie
   * grass, earth and stone in the same four looks. The light in it is the brightest thing in the picture, as in the game.
   */
  function lantern() {
    const lean = 0.16, cuts = [338, 512, 686], across = 1 / Math.hypot(1, lean), X = 512, L = [512, 470, 330, 330], EDGE = 812;
    const near = (x, y) => Math.min(1.25, Math.hypot((x - L[0]) / L[2], (y - L[1]) / L[3])) ** 1.5, far = (x, y) => Math.hypot((x - X) / 700, (y - 470) / 640);
    const bar = (x, y, w, h, more = {}) => ({ d: poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), mat: "iron", h: 80, lift: 30, bevel: Math.min(w, h) * 0.34, ...more });
    const lit = (x, y) => 1.5 * smooth(560, 60, Math.hypot(x - X, (y - EDGE) * 1.6)), o = { bare: true, h: 10, seamless: true };
    /** The fringe of the turf over the earth, in steps. */
    const fringe = [44, 96, 60, 118, 76, 52, 104, 66, 92, 48], S = 1024 / fringe.length, hem = [[-9, EDGE + 40], [1033, EDGE + 40], ...fringe.flatMap((d, i) => [[1024 - i * S + (i ? 0 : 9), EDGE + d], [1024 - (i + 1) * S - (i === 9 ? 9 : 0), EDGE + d]])];
    return {
      materials: MATERIALS, pixel: 1024 / 22, voxel: 1024 / 32, bloom: "#ffb055", divider: "#fff6df", gap: 1.5, dividerAlpha: 0.55, outline: "#141a30",
      split: (x, y) => { const b = cuts.map((k) => k + (y - 512) * lean); return [b.filter((k) => x > k).length, Math.min(...b.map((k) => Math.abs(x - k))) * across]; },
      parts: [
        { d: FULL, mat: "evening", back: true, sky: true, h: 0, lift: 0, t: (x, y) => -1.7 + 2.9 * smooth(1.15, 0.1, far(x, y)) },
        { ...o, d: poly([[-9, EDGE + 40], [1033, EDGE + 40], [1033, 1100], [-9, 1100]]), mat: "earth", lift: 14, bevel: 18, t: (x, y) => -0.3 + lit(x, y) * 0.5 },
        { ...o, d: poly(hem), mat: "grass", h: 22, lift: 12, bevel: 12, t: (x, y) => -0.6 + lit(x, y) * 0.6 },
        { ...o, d: poly([[-9, EDGE - 30], [1033, EDGE - 30], [1033, EDGE + 48], [-9, EDGE + 48]]), mat: "grass", lift: 8, bevel: 12, t: (x, y) => 0.5 + lit(x, y) },
        { stroke: disc(X, 104, 58), w: 44, mat: "iron", h: 40, lift: 20, bevel: 20, weight: 1.6 },
        bar(X - 140, 146, 280, 86, { h: 70 }), bar(X - 310, 216, 620, 104, { h: 96, lift: 34 }),
        { d: poly([[X - 260, 306], [X + 260, 306], [X + 260, 710], [X - 260, 710]]), mat: "glass", h: 40, lift: 20, bevel: 60, t: (x, y) => 1.5 - 2.7 * near(x, y), real: (x, y) => 3 - 3.2 * near(x, y) },
        { d: `M${X + 6} 326C${X + 40} 420 ${X + 150} 470 ${X + 150} 584C${X + 150} 652 ${X + 84} 700 ${X} 700C${X - 84} 700 ${X - 150} 652 ${X - 150} 584C${X - 150} 480 ${X - 40} 430 ${X + 6} 326Z`, mat: "flame", h: 60, lift: 20, bevel: 60, weight: 0.12, t: (x, y) => 1.1 - 1.1 * near(x, y - 40), real: (x, y) => 3.4 - 1.6 * near(x, y - 40) },
        { d: `M${X + 2} 480C${X + 20} 540 ${X + 70} 566 ${X + 70} 620C${X + 70} 658 ${X + 38} 684 ${X} 684C${X - 38} 684 ${X - 70} 658 ${X - 70} 620C${X - 70} 566 ${X - 20} 540 ${X + 2} 480Z`, mat: "flame", h: 74, lift: 8, bevel: 30, weight: 0.12, t: () => 2.4, real: () => 4.4 },
        bar(X - 290, 300, 58, 420, { h: 92 }), bar(X + 232, 300, 58, 420, { h: 92 }), bar(X - 320, 700, 640, 112, { h: 104, lift: 34 }),
      ],
    };
  }

  /** `icon` goes into the package. The other one is written only on request. */
  window.ICONS = { icon: lantern, "icon-a-wayspark": wayspark };
})();

/**
 * The 14 achievements, drawn after the things of the game: tools, torch, furnace, ingot, recipe book, lantern, bed, blocks and Waylamps.
 * Their keys are older than the things: once published, a key stays (see src/platform/goals.ts).
 */
import { box, C, curve, fill, group, INK, inside, light, line, object, oval, poly, turned } from "./kit.mjs";
import { badge, field } from "./frame.mjs";

/** Places local tool units so that the tool's own extent fills `size` around a center. */
function fitted(angle, extent, size, cx, cy) {
  const f = turned(angle, 1, 0, 0), p = f.all(extent), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = size / Math.max(x1 - x0, y1 - y0);
  return turned(angle, k, cx - ((x0 + x1) / 2) * k, cy - ((y0 + y1) / 2) * k);
}
/** A long pointed drop of light, used for flames. */
const flame = (x, y, w, h, tones = C.glow) => {
  const at = (sx, sy) => [x + sx * w, y - sy * h], out = curve([at(0, 1), at(0.42, 0.5), at(0.36, 0.12), at(0, 0), at(-0.36, 0.12), at(-0.42, 0.5)], true);
  const inn = curve([at(0.02, 0.7), at(0.2, 0.34), at(0.16, 0.12), at(0, 0.05), at(-0.16, 0.12), at(-0.2, 0.34)], true);
  return fill(out, tones[1]) + fill(inn, tones[3]);
};

/** A pickaxe, y up along the haft. The head is one bow from tip to tip, thick over the haft, with its light on the upper edge. */
function pickaxe(f, tone, wood = C.haft) {
  const P = (p, close = true) => (close ? curve(f.all(p), true) : curve(f.all(p))), k = f.k;
  const shaft = fill(poly(f.all([[-0.036, -0.02], [0.036, -0.02], [0.036, 0.52], [-0.036, 0.52]])), wood[1]) + fill(poly(f.all([[-0.036, -0.02], [-0.006, -0.02], [-0.006, 0.52], [-0.036, 0.52]])), wood[3])
    + light([0.06, 0.13].map((y) => line(poly(f.all([[-0.03, y], [0.03, y + 0.02]]), false), wood[0], 0.02 * k)).join(""));
  const bow = [[-0.36, 0.27], [-0.31, 0.4], [-0.2, 0.52], [-0.06, 0.585], [0.06, 0.585], [0.2, 0.52], [0.31, 0.4], [0.36, 0.27], [0.27, 0.35], [0.16, 0.415], [0, 0.44], [-0.16, 0.415], [-0.27, 0.35]], d = P(bow);
  const head = fill(d, tone[2]) + inside(d, fill(P([[-0.42, 0.25], [-0.33, 0.35], [-0.2, 0.455], [0, 0.5], [0.2, 0.455], [0.33, 0.35], [0.42, 0.25], [0.3, 0.2], [0, 0.3], [-0.3, 0.2]]), tone[1])
    + line(P([[-0.35, 0.3], [-0.29, 0.41], [-0.18, 0.52], [-0.05, 0.572], [0.06, 0.572]], false), tone[4], 0.034 * k));
  const eye = fill(poly(f.all([[-0.07, 0.42], [0.07, 0.42], [0.07, 0.6], [-0.07, 0.6]])), tone[1]) + fill(poly(f.all([[-0.07, 0.56], [0.07, 0.56], [0.07, 0.6], [-0.07, 0.6]])), tone[3]);
  return object(shaft) + object(head) + object(eye);
}
const PICK = [[0, -0.02], [-0.36, 0.27], [0.36, 0.27], [0, 0.6]];
const woodenPick = () => pickaxe(fitted(0.62, PICK, 290, 258, 256), ["#4f331b", "#8a5c31", "#b98548", "#dcae72", "#f7dcae"]);

function torch() {
  const stick = (x, w, c) => fill(box(x, 246, w, 178, 6), c), shaft = stick(226, 60, C.haft[1]) + stick(226, 24, C.haft[3]) + light(fill(box(236, 296, 14, 26, 4), C.haft[1]) + fill(box(258, 352, 16, 30, 4), C.haft[0]));
  const wrap = fill(box(214, 214, 84, 54, 10), C.haft[0]) + fill(box(214, 214, 84, 18, 8), "#ff9a3c");
  return group("translate(0 -8) translate(256 256) scale(0.9) translate(-256 -256)", object(shaft + wrap) + object(flame(256, 226, 150, 148)));
}

/** The edge of the land in steps, large enough to carry a whole picture. */
const ledges = (land, y = 0) => {
  const top = [[40, 520], [40, 330 + y], [126, 330 + y], [126, 362 + y], [196, 362 + y], [196, 392 + y], [316, 392 + y], [316, 362 + y], [386, 362 + y], [386, 330 + y], [472, 330 + y], [472, 520]];
  const low = top.map(([a, b]) => [a, b === 520 ? 520 : b + 38]);
  return object(fill(poly(top), land[2]) + inside(poly(top), fill(poly(low), land[1]) + line(poly(low.slice(1, -1), false), land[0], 6)), 9);
};
function sun(cx, cy, r, rays, reach, from = 0, spread = Math.PI * 2, half = 0.13) {
  let s = "";
  for (let i = 0; i < rays; i++) {
    const a = from + (spread * i) / (spread > 6 ? rays : rays - 1), p = (d, q) => [cx + Math.cos(a) * d - Math.sin(a) * q, cy + Math.sin(a) * d + Math.cos(a) * q], w = r * half * 1.5;
    s += fill(poly([p(r + 20, -w), p(r + reach, -w * 0.35), p(r + reach, w * 0.35), p(r + 20, w)]), i % 2 ? C.dawn[3] : C.dawn[4]);
  }
  return s + fill(oval(cx, cy, r), "#ffc24a") + inside(oval(cx, cy, r), fill(oval(cx - r * 0.12, cy - r * 0.14, r * 0.86), "#ffdc7a") + fill(oval(cx - r * 0.22, cy - r * 0.26, r * 0.5), "#fff2b8"));
}
function firstDawn() {
  // The Hush is lifted off the land like a veil: its hem hangs from the top of the picture.
  const hem = "M40 40H472V170C450 206 424 206 404 168C384 128 350 120 326 148C300 176 268 174 250 140C230 108 196 112 176 146C156 184 122 206 94 178C74 158 56 170 40 196Z";
  return fill(hem, C.violet[1]) + inside(hem, fill("M40 40H472V120C440 150 420 150 396 118C370 84 340 92 320 112C294 136 268 130 250 104C230 80 196 82 172 108C150 134 116 150 94 130C74 116 56 124 40 140Z", C.violet[2]))
    + object(sun(256, 322, 92, 7, 78, Math.PI * 1.06, Math.PI * 0.88), 11) + ledges(C.moss);
}

function furnace() {
  const d = box(116, 112, 280, 300, 14), M = (g) => `M${168 + g} 372V${306 + g * 0.5}C${168 + g} ${254 + g} ${344 - g} ${254 + g} ${344 - g} ${306 + g * 0.5}V372Z`;
  const stones = [[116, 112, 120], [240, 112, 156], [116, 164, 70], [190, 164, 132], [326, 164, 70], [116, 216, 46], [350, 216, 46], [116, 268, 46], [350, 268, 46], [116, 320, 46], [350, 320, 46]].map(([x, y, w], i) => fill(box(x + 3, y + 3, w - 6, 46, 9), C.stone[i % 3 === 1 ? 3 : 2])).join("");
  const body = fill(d, C.stone[1]) + inside(d, stones + fill(box(116, 372, 280, 40), C.stone[1]) + fill(box(346, 112, 50, 300), C.stone[0], { opacity: 0.3 }))
    + fill(M(-18), C.stone[0]) + fill(M(0), "#24121a") + inside(M(0), fill(oval(256, 384, 88, 84), "#d9502f") + fill(oval(256, 390, 64, 66), "#ff8a3c") + fill(oval(256, 396, 40, 46), "#ffe3a6"))
    + light([206, 256, 306].map((x) => line(`M${x} 292V372`, "#3a2026", 11)).join(""));
  return group("translate(256 262) scale(0.88) translate(-256 -262)", object(body));
}

/** An ingot from above its corner: a bar with slanted sides, still red at one end. */
function ingot() {
  const top = [[196, 196], [404, 244], [352, 292], [140, 240]], low = [[108, 286], [128, 318], [344, 374], [420, 300], [404, 244], [352, 292], [140, 240]];
  const side = fill(poly(low), C.iron[1]) + fill(poly([[352, 292], [404, 244], [420, 300], [344, 374]]), C.iron[0]) + fill(poly([[140, 240], [352, 292], [344, 374], [108, 312]]), C.iron[2]);
  const hot = inside(poly([[352, 292], [404, 244], [420, 300], [344, 374], [108, 312], [140, 240]]), fill(oval(404, 330, 120, 100), "#ff8a3c", { opacity: 0.85 }) + fill(oval(420, 330, 78, 72), "#ffd98a"));
  const face = fill(poly(top), C.iron[3]) + inside(poly(top), fill(poly([[196, 196], [300, 220], [240, 266], [140, 240]]), C.iron[4]) + fill(oval(410, 262, 96, 50), "#ffb15a", { opacity: 0.9 }));
  const heat = [[196, 150], [262, 138], [328, 158]].map(([x, y]) => line(`M${x} ${y}C${x - 22} ${y - 20} ${x + 20} ${y - 36} ${x} ${y - 58}`, "#ffb15a", 13, { opacity: 0.85 })).join("");
  return light(heat) + group("translate(-6 14)", object(side + hot + face));
}

/** The lantern of the game: an iron cage around a light, with a ring to hang it by. */
const lantern = () => {
  const glass = box(190, 178, 132, 168, 8);
  return line(oval(256, 104, 24), C.iron[1], 15) + fill(box(222, 122, 68, 34, 7), C.stone[1]) + fill(box(222, 122, 68, 12, 6), C.stone[3])
    + fill(glass, C.glow[2]) + inside(glass, fill(oval(256, 262, 58, 78), C.glow[3]) + fill(oval(256, 262, 30, 48), "#ffffff")) + light([190, 322].map((x) => line(`M${x} 180V344`, C.stone[1], 16)).join("") + line("M256 178V206M256 318V346", C.stone[1], 13))
    + fill(box(166, 150, 180, 38, 9), C.stone[1]) + fill(box(166, 150, 180, 14, 7), C.stone[3]) + fill(box(166, 336, 180, 42, 9), C.stone[1]) + fill(box(166, 336, 180, 14, 7), C.stone[3]);
};
function lampsWoken() {
  // Ten points of light in a ring that the veil cannot close.
  let ring = "";
  for (let i = 0; i < 10; i++) { const a = Math.PI * (0.88 + (1.24 * i) / 9), x = 256 + Math.cos(a) * 152, y = 264 + Math.sin(a) * 152; ring += fill(oval(x, y, 21), INK) + fill(oval(x, y, 15), C.glow[1]) + fill(oval(x - 1, y - 1, 9), C.glow[3]); }
  const veil = (s) => group(`translate(256 0) scale(${s} 1)`, object(fill("M-200 470C-196 380 -206 330 -160 316C-120 306 -110 344 -128 360C-96 350 -72 372 -86 398C-60 398 -52 424 -64 470Z", C.violet[2]) + fill("M-200 470C-192 400 -190 356 -160 344C-150 372 -160 384 -140 392C-116 396 -110 420 -114 470Z", C.violet[3]), 7));
  return veil(1) + veil(-1) + light(ring) + object(group("translate(256 276) scale(0.94) translate(-256 -242)", lantern()));
}

/** The recipe book, open: nine squares and what comes of them on one page, a list on the other. */
function recipeBook() {
  const page = (s) => `M256 168C${256 + s * 40} 138 ${256 + s * 118} 134 ${256 + s * 164} 154V356C${256 + s * 118} 338 ${256 + s * 40} 342 256 372Z`;
  const cover = fill("M76 172C140 150 210 158 256 186C302 158 372 150 436 172V382C372 362 302 370 256 398C210 370 140 362 76 382Z", C.coral[0]) + fill("M76 372C140 352 210 360 256 388C302 360 372 352 436 372V390C372 370 302 378 256 404C210 378 140 370 76 390Z", C.coral[1]);
  const cell = (i) => { const x = 116 + (i % 3) * 40, y = 190 + Math.floor(i / 3) * 40, wood = [0, 1, 2].includes(i), stick = [4, 7].includes(i); return fill(box(x, y, 34, 34, 5), C.cream[1]) + (wood ? fill(box(x + 5, y + 5, 24, 24, 4), C.haft[2]) : stick ? fill(box(x + 13, y + 3, 9, 28, 3), C.haft[1]) : ""); };
  const row = (y, c) => fill(box(286, y, 30, 30, 5), c) + line(`M332 ${y + 15}H388`, C.cream[0], 11);
  const pages = fill(page(-1), C.cream[3]) + fill(page(1), C.cream[2]) + light(Array.from({ length: 9 }, (_, i) => cell(i)).join("") + row(188, C.gem[2]) + row(232, C.glow[1]) + row(276, C.stone[2]) + line("M256 176V364", C.cream[0], 8));
  return object(cover + pages);
}

function wayspark() {
  const crystal = [[262, 96], [318, 190], [326, 262], [292, 336], [254, 366], [216, 336], [184, 262], [204, 196]];
  const arm = (s) => line(curve([[256, 392], [256 + s * 74, 366], [256 + s * 118, 296], [256 + s * 112, 214], [256 + s * 86, 164]]), C.brass[2], 30) + light(line(curve([[256 + s * 74 - 6, 358], [256 + s * 118 - 6, 292], [256 + s * 112 - 6, 214], [256 + s * 86 - 4, 168]]), C.brass[3], 9));
  const d = poly(crystal), body = fill(poly([[186, 420], [220, 382], [292, 382], [326, 420]]), C.brass[2]) + fill(poly([[220, 382], [292, 382], [300, 392], [212, 392]]), C.brass[3]) + arm(-1) + arm(1)
    + fill(d, C.glow[2]) + inside(d, fill(poly([[262, 96], [318, 190], [326, 262], [292, 336], [254, 366], [286, 262]]), C.glow[1]) + fill(poly([[254, 366], [216, 336], [184, 262], [232, 290]]), C.glow[1]))
    + light(fill(poly([[258, 158], [288, 222], [284, 280], [254, 326], [226, 276], [226, 220]]), "#ffffff"));
  return object(body);
}

/** Three-quarter view of block shapes: x runs to the lower right, y to the lower left, z up. One unit is `u` pixels. */
const oblique = (ox, oy, u, tip) => ([x, y, z]) => [ox + (x - y) * 0.866 * u, oy + (x + y) * tip * u - z * u];
/** Slab with a square footprint of half width `r` between two heights. Colors: top, left side, right side. */
const slab = (at, r, z0, z1, [top, left, right], cx = 0, cy = 0) => {
  const p = (x, y, z) => at([cx + x * r, cy + y * r, z]);
  return fill(poly([p(-1, 1, z1), p(1, 1, z1), p(1, 1, z0), p(-1, 1, z0)]), left) + fill(poly([p(1, 1, z1), p(1, -1, z1), p(1, -1, z0), p(1, 1, z0)]), right)
    + fill(poly([p(-1, -1, z1), p(1, -1, z1), p(1, 1, z1), p(-1, 1, z1)]), top);
};
/**
 * A lit Waylamp, built like the block in src/world/shapes.ts: plinth, neck, dish, glowing block, a post at every corner.
 * The block is larger than in the world and the posts are shorter, so that light and not metal makes the shape.
 */
function waylamp(ox, oy, u, { r = 3.8, h = 7.6, foot = 3.9, neck = 1.2, posts = [5.4, 1.4], tip = 0.46, metal = [C.gold[3], C.gold[1], C.gold[0]] } = {}) {
  const at = oblique(ox, oy, u, tip), dish = r + 1.7, q = dish - 0.75, base = foot ? 1.3 + neck : 0, top = base + 1.5, post = (height, x, y) => slab(at, 0.75, top, top + height, metal, x, y);
  const pane = (a, b, c, d) => poly([a, b, c, d].map(([x, y, z]) => at([x, y, top + h * z])));
  const stand = foot ? slab(at, foot, 0, 1.3, metal) + slab(at, foot * 0.62, 1.3, base, [metal[1], metal[1], metal[2]]) : "";
  return stand + slab(at, dish, base, top, metal) + post(posts[0] + 2.2, -q, -q) + slab(at, r, top, top + h, ["#ffffff", "#fff0b8", "#ffcb70"])
    + light(fill(pane([-r * 0.55, r, 0.8], [r * 0.6, r, 0.8], [r * 0.6, r, 0.25], [-r * 0.55, r, 0.25]), "#fffbe6") + fill(pane([r, r * 0.6, 0.8], [r, -r * 0.55, 0.8], [r, -r * 0.55, 0.25], [r, r * 0.6, 0.25]), "#ffe2a0"))
    + post(posts[0], -q, q) + post(posts[0], q, -q) + post(posts[1], q, q);
}
function firstWaylamp() {
  // The Hush shrinks back to both sides; light passes the posts and reaches the edge of the picture.
  const cx = 256, cy = 260, tones = ["#f3a24a", "#c97a48"];
  const veil = (s) => group(`translate(256 0) scale(${s} 1)`, object(fill("M-230 490C-226 330 -234 210 -196 120C-176 96 -150 104 -158 132C-164 150 -184 152 -184 176C-182 214 -160 250 -166 300C-170 350 -140 384 -134 490Z", C.violet[2]) + fill("M-230 490C-224 340 -226 240 -200 190C-194 240 -184 280 -192 330C-196 380 -172 410 -168 490Z", C.violet[3]), 7));
  const rays = Array.from({ length: 12 }, (_, i) => group(`rotate(${15 + i * 30} ${cx} ${cy})`, fill(poly([[cx - 8, cy - 60], [cx - 29, cy - 330], [cx + 29, cy - 330], [cx + 8, cy - 60]]), tones[i % 2]))).join("");
  return light(rays + fill(oval(cx, cy, 168), "#f0a04e") + fill(oval(cx, cy, 142), "#ffc56c") + fill(oval(cx, cy, 114), "#ffe19a")) + veil(1) + veil(-1) + light(fill(oval(256, 380, 150, 52), "#ffcf86", { opacity: 0.75 })) + object(waylamp(256, 372, 14));
}
/** Folds of the Hush that hang in from the edge of the picture. */
const hem = () => light(Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6 + 0.26; return fill(oval(256 + Math.cos(a) * 226, 256 + Math.sin(a) * 226, 54), C.violet[2]); }).join(""));
function allWaylamps() {
  // The ring is whole: one unbroken band of light runs from lamp to lamp, and the land inside it lies bright.
  // Dark holders keep the four blocks apart from the band and from the gold frame at small size.
  const cx = 256, cy = 282, rx = 150, ry = 110, land = oval(cx, cy, rx, ry), corner = [[0.4, 1], [0.4, 0.72], [0.75, 0.72], [0.75, 0.38], [1, 0.38]];
  const steps = [[1, 1], [1, -1], [-1, -1], [-1, 1]].flatMap(([a, b], i) => (i % 2 ? [...corner].reverse() : corner).map(([x, y]) => [x * a, y * b]));
  const terrace = (k, color) => fill(poly(steps.map(([x, y]) => [cx + x * rx * k, cy + y * ry * k])), color);
  const band = [[50, "#e8772c"], [36, "#ffb347"], [20, "#ffffff"]].map(([w, color]) => line(land, color, w)).join("");
  return hem() + light(fill(land, C.moss[2]) + terrace(0.74, "#6cc04e") + terrace(0.5, "#b9e88a") + band)
    + [[0, -1], [1, 0], [-1, 0], [0, 1]].map(([x, y]) => object(waylamp(cx + x * rx, cy + y * ry + 14, 6.3, { r: 3.5, h: 6.3, foot: 0, posts: [4.2, 1.2], tip: 0.5, metal: ["#8a5f22", "#6b4616", "#4a2f10"] }), 9)).join("");
}

function diamondPick() {
  const star = (x, y, r) => fill(poly([[x, y - r], [x + r * 0.26, y - r * 0.26], [x + r, y], [x + r * 0.26, y + r * 0.26], [x, y + r], [x - r * 0.26, y + r * 0.26], [x - r, y], [x - r * 0.26, y - r * 0.26]]), C.gem[4]);
  return light(star(126, 160, 24) + star(396, 330, 22) + star(180, 104, 12) + star(362, 392, 12)) + pickaxe(fitted(-0.62, PICK, 298, 254, 258), C.gem);
}

/** The ground cut open below the camp, a shaft of light, and the fifth lamp on its island in the glowspring. */
function deepLamp() {
  const edge = [[-240, 20], [-56, 20], [-56, 112], [-78, 112], [-78, 184], [-104, 184], [-104, 250], [-150, 250], [-150, 356], [-128, 356], [-128, 520], [-240, 520]];
  const beds = [[20, 90, C.moss[2]], [20, 46, C.moss[3]], [112, 34, C.rust[1]], [184, 330, "#3a2b52"], [216, 26, "#56407a"], [300, 220, "#2f2246"], [340, 24, "#4a3568"]];
  const wall = (s) => group(`translate(256 0) scale(${s} 1)`, object(fill(poly(edge), C.loam[1]) + inside(poly(edge), beds.map(([y, h, c]) => fill(box(-240, y, 200, h), c)).join("")), 9));
  const beam = [[52, 160, "#b5663c"], [38, 118, "#f5a24a"], [24, 76, "#ffdc8e"]].map(([a, b, c]) => fill(poly([[256 - a, 20], [256 + a, 20], [256 + b, 420], [256 - b, 420]]), c)).join("");
  const spring = fill(oval(256, 404, 190, 50), INK) + fill(oval(256, 402, 182, 44), "#1c8f96") + fill(oval(256, 399, 150, 34), "#4fd6c8") + fill(oval(256, 396, 112, 22), "#c9fff0");
  return light(fill(box(0, 0, 512, 512), "#1b1232") + beam) + wall(1) + wall(-1) + light(spring) + object(flame(134, 372, 58, 92) + flame(378, 372, 58, 92), 9) + object(waylamp(256, 388, 9.6), 11);
}

/** An arch of the player's own blocks. The last one is on its way. */
function arch() {
  const S = 88, G = 4, brick = C.rust, rock = C.stone, plank = C.haft, pane = ["#4f93b8", "#7fbfdc", "#b4e2f2", "#e4f8ff", "#ffffff"];
  const block = (cx, cy, m, kind) => {
    const x = cx - S / 2, y = cy - S / 2, d = box(x, y, S, S, 8), seams = (path) => light(line(path, m[0], 6));
    let s = fill(d, m[2]) + inside(d, fill(box(x, y, S, 15), m[3]) + fill(box(x, y + S - 13, S, 13), m[1]) + fill(box(x + S - 13, y, 13, S), m[1]));
    if (kind === "brick") s += seams(`M${x + 6} ${cy}h${S - 12}M${cx - 10} ${y + 8}V${cy}M${cx + 14} ${cy}V${y + S - 8}`);
    if (kind === "rock") s += seams(`M${x + 6} ${cy - 14}h${S - 12}M${x + 6} ${cy + 18}h${S - 12}M${cx + 10} ${y + 8}V${cy - 14}M${cx - 16} ${cy - 14}V${cy + 18}M${cx + 6} ${cy + 18}V${y + S - 8}`);
    if (kind === "plank") s += seams(`M${x + 6} ${cy - 16}h${S - 12}M${x + 6} ${cy + 14}h${S - 12}M${cx + 16} ${y + 8}V${cy - 16}M${cx - 14} ${cy + 14}V${y + S - 8}`);
    if (kind === "pane") s += light(fill(poly([[x + 14, y + 52], [x + 48, y + 18], [x + 62, y + 18], [x + 14, y + 66]]), m[4], { opacity: 0.9 }));
    return s;
  };
  const step = S + G, L = 256 - step, R = 256 + step, y0 = 382, y1 = y0 - step, y2 = y1 - step;
  const wall = [[L, y0, rock, "rock"], [L, y1, plank, "plank"], [L, y2, brick, "brick"], [R, y0, rock, "rock"], [R, y1, brick, "brick"], [R, y2, plank, "plank"]];
  return object(wall.map((b) => block(...b)).join(""), 12) + object(group(`translate(256 ${y2 - 30}) rotate(-10)`, block(0, 0, pane, "pane")), 12);
}

function tenDawns() {
  // A bed from its side, and the sun over it.
  const wool = "M108 312C108 292 118 284 138 284H374C394 284 404 292 404 312V356H108Z", pillow = box(120, 256, 96, 52, 20);
  const bed = fill(box(96, 344, 320, 38, 8), C.haft[1]) + fill(box(96, 344, 320, 13, 6), C.haft[3]) + [104, 372].map((x) => fill(box(x, 372, 36, 44, 6), C.haft[1])).join("")
    + fill(pillow, C.cream[3]) + inside(pillow, fill(box(120, 288, 96, 20), C.cream[1])) + fill(wool, C.coral[1]) + inside(wool, fill(box(108, 284, 296, 22), C.coral[2]) + fill(box(108, 284, 104, 80), C.cream[2]) + fill(box(108, 338, 296, 18), C.coral[0]));
  return object(sun(256, 210, 74, 10, 62, -Math.PI / 2, Math.PI * 2, 0.17), 10) + object(bed);
}

const land = { moss: [C.moss[0], C.moss[1]], loam: [C.loam[0], C.loam[1]], night: ["#141f3d", "#1c2c55"], violet: ["#1f1230", "#2f1c44"], water: ["#0b3947", "#125363"], rust: [C.rust[0], C.rust[1]], day: [C.moss[1], C.moss[2]] };
/** Common to rare. `tier` is the step of the shared frame. */
export const BADGES = [
  { key: "first_pick", tier: 0, back: { sky: ["#8c5a78", "#7a4d70", "#694465"], land: land.loam, glow: ["#a86f86", "#b98292"], r: 128 }, draw: woodenPick },
  { key: "camp_light", tier: 0, back: { sky: ["#1b2c55", "#223a68", "#2b467c"], land: land.night, glow: ["#7a4a5c", "#c46a48"], at: [256, 270], r: 136 }, draw: torch },
  { key: "first_dawn", tier: 0, back: { sky: ["#d8654d", "#e87f55", "#f39a63"], steps: false }, draw: firstDawn },
  { key: "clay_kiln", tier: 0, back: { sky: ["#2a7f7d", "#216c6d", "#1a5b60"], land: ["#0c3a40", "#114a50"], glow: ["#3f9a90", "#57ab9b"], at: [256, 230], r: 130 }, draw: furnace },
  { key: "pond_resin", tier: 1, back: { sky: ["#4a2430", "#5c2c34", "#6e3636"], land: land.loam, glow: ["#8a4a3c", "#b06a44"], at: [270, 250], r: 132 }, draw: ingot },
  { key: "cards_40", tier: 1, back: { sky: ["#8c332e", "#7a2b2c", "#66242a"], steps: false, glow: ["#a8453a", "#bd5645"], at: [256, 250], r: 140 }, draw: recipeBook },
  { key: "lamps_woken_10", tier: 1, back: { sky: ["#38234f", "#442b5e", "#54386e"], land: land.violet, glow: ["#7a5a6e", "#c08a5a"], at: [256, 250], r: 96 }, draw: lampsWoken },
  { key: "wayspark", tier: 1, back: { sky: ["#23438f", "#1f3b80", "#1a326e"], land: ["#14275c", "#1a326e"], glow: ["#3f64b0", "#6286d8"], at: [256, 236], r: 128 }, draw: wayspark },
  { key: "blocks_1000", tier: 2, back: { sky: ["#5d98bd", "#76aecb", "#9cc6db"], land: ["#1a4a5e", "#24607a"], glow: ["#b9dbe6", "#d6ecee"], at: [256, 150], r: 92 }, draw: arch },
  { key: "skysteel_tool", tier: 2, back: { sky: ["#1f2a5c", "#2a2f66", "#38346e"], land: ["#1a1840", "#25234f"] }, draw: diamondPick },
  { key: "first_waylamp", tier: 2, back: { sky: ["#2a1a40", "#38234f", "#38234f"], land: land.violet, glow: ["#7a5a4e", "#d08a48"], at: [256, 204], r: 104 }, draw: firstWaylamp },
  { key: "dawns_10", tier: 2, back: { sky: ["#f7b394", "#f9c6a0", "#fcdcb0"], land: land.day, at: [256, 220] }, draw: tenDawns },
  { key: "all_waylamps", tier: 3, back: { sky: ["#1c1030", "#221539", "#2a1a44"], steps: false }, draw: allWaylamps },
  { key: "deep_lamp", tier: 4, back: { sky: ["#1b1232", "#1b1232", "#1b1232"], steps: false }, draw: deepLamp },
];
/** Drawn, but not in catalogue.json. `build.mjs --drafts` writes them outside the package. */
export const PROPOSALS = [];
export const drawBadge = (b) => badge({ tier: b.tier, field: field(b.back), subject: b.draw() });

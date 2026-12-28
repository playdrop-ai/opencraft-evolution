/** The Voxel look: colours for the builder's boxy bodies, and boxes of our own for the dead and the bones. All colours are what one sees, 0 to 255. */
import { chance, hex, shade } from "./classic.mjs";

const bright = ([r, g, b]) => (r * 0.299 + g * 0.587 + b * 0.114) / 255;
/** Another colour with the light and dark of the old one. `mid` is how bright the old one is on average. */
const dye = (c, to, mid) => shade(to, Math.min(1.35, 0.35 + 0.65 * bright(c) / mid));
const isBlue = ([r, g, b]) => b > r * 1.25 && b > 60, isRed = ([r, g, b]) => r > g * 2 && r > b * 2 && r > 60, isGold = ([r, g, b]) => r > 150 && g > r * 0.55 && b < g * 0.62, isGrey = (c) => Math.max(...c) - Math.min(...c) < 26, isPale = (c) => bright(c) > 0.62;
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
/** Lumps of about `size` metres, 0 to 1. */
const lump = (p, size, s) => { const f = p.map((x) => x / size), i = f.map(Math.floor), u = f.map((x, k) => { const t = x - i[k]; return t * t * (3 - 2 * t); }); let sum = 0; for (let c = 0; c < 8; c++) { const o = [c & 1, (c >> 1) & 1, c >> 2]; sum += chance(i[0] + o[0], i[1] + o[1], i[2] + o[2], s) * o.reduce((w, k, n) => w * (k ? u[n] : 1 - u[n]), 1); } return sum; };

const boots = (c, p, to) => (p[1] < 0.045 ? shade(to, 0.5) : dye(c, to, 0.27));
/** The builder paints fingers half as bright as the hand, and before one's own eyes that is a black comb. They keep a little shade, so that one still counts them. */
const finger = (c, skin) => (bright(c) < bright(skin) * 0.86 ? shade(skin, bright(c) < bright(skin) * 0.55 ? 0.9 : 0.78) : c), HAND = /^(hand|Starter)/;
/** Of the dead: skin green grey like lichen, dimmer spots, moss. Nothing on them is red. */
const FLESH = [140, 156, 118], LIVID = [112, 128, 102], MOSS = [92, 114, 68], DARK = [32, 38, 28], BONE = [206, 194, 158], CLOTH = [164, 150, 118], WOOL = [84, 64, 45];

export const COLORS = {
  player: (c, bone, p) => {
    if (HAND.test(bone)) return finger(c, [191, 116, 73]);
    if (/^(leg|foot)/.test(bone) && p[1] < 0.2) return boots(c, p, [120, 78, 48]);
    if (bone === "head") return isBlue(c) ? c : c;
    if (isGold(c)) return dye(c, [108, 66, 34], 0.72);
    if (isBlue(c) || (isPale(c) && c[2] > c[0])) return isPale(c) ? [222, 206, 172] : dye(c, [198, 132, 46], 0.37);
    return c;
  },
  playerFace: (c) => (isBlue(c) ? mix(shade([104, 62, 34], 0.45 + bright(c) * 1.4), [20, 10, 6], 0.1) : c),
  second: (c, bone, p) => {
    if (HAND.test(bone)) return finger(c, [229, 190, 160]);
    if (/^(leg|foot)/.test(bone) && p[1] < 0.2) return boots(c, p, [104, 68, 42]);
    if (/^(hips|upLeg|leg)/.test(bone) && isGrey(c)) return dye(c, [150, 131, 98], 0.24);
    if (isRed(c)) return bright(c) < 0.2 ? dye(c, [226, 206, 170], 0.15) : dye(c, [150, 44, 74], 0.4);
    return c;
  },
  secondFace: (c) => (c[0] > c[1] * 1.7 && c[0] > 60 && c[2] > c[1] ? shade([72, 140, 108], 0.4 + bright(c) * 1.5) : c),
  zombie: (c, bone, p, x, y) => {
    const n = lump(p, 0.07, 1) * 0.65 + lump(p, 0.03, 2) * 0.35, skin = (k = 1) => shade(n > 0.68 ? MOSS : n > 0.55 ? LIVID : FLESH, k * (0.86 + 0.22 * chance(x, y, 1)) * (0.6 + 0.62 * Math.min(1, bright(c) / 0.75)));
    const d = (at, r) => Math.hypot(...p.map((q, k) => (q - at[k]) / r[k])) + (chance(x, y, 5) - 0.5) * 0.35;
    if (/^hand/.test(bone)) return shade(skin(), Math.abs(p[0]) > 0.78 ? 0.55 : 0.85);
    const top = /^(spine|spine1|spine2|shoulder|arm|forearm|neck|head)/.test(bone), low = /^(hips|upLeg|leg|foot)/.test(bone);
    if (top && !isGrey(c)) return skin();                                    // bare arms and neck
    if (top) {
      const hole = Math.min(d([-0.09, 1.17, 0.12], [0.075, 0.1, 0.12]), d([0.07, 1.3, -0.12], [0.08, 0.09, 0.12]));
      if (hole < 0.8) return skin(0.86); if (hole < 1.1) return shade(CLOTH, 0.42);                                                                  // a rent, and its frayed rim
      const sewn = p[2] > 0 ? Math.max(Math.abs(p[0] - 0.075) / 0.055, Math.abs(p[1] - 1.24) / 0.06) : 9; if (sewn < 1) return shade([128, 104, 84], (sewn > 0.72 && (x + y) % 2 ? 0.6 : 0.9) + 0.12 * chance(x, y, 3));   // a patch, sewn on
      return shade(dye(c, n > 0.6 ? [112, 97, 70] : CLOTH, 0.36), 0.94 + 0.12 * chance(x, y, 4));
    }
    if (low && p[1] > 0.12) {
      const hole = Math.min(d([0.1, 0.52, 0.08], [0.07, 0.09, 0.12]), d([-0.1, 0.27, 0.0], [0.09, 0.12, 0.14]));
      if (hole < 1) return skin(0.9); return shade(dye(isGrey(c) || bright(c) < 0.7 ? c : shade(c, 0.5), WOOL, 0.26), n > 0.62 ? 0.62 : 1);
    }
    return shade(dye(c, [58, 46, 36], 0.3), 0.9);
  },
};

/** What of a builder's body stays away. */
export const LEAVE = {
  crown: (bone, p, c) => bone === "head" && (isGold(c) || p[1] > 1.795),
  dead: (bone) => bone === "head",
};

const bony = (s = 0, k = 1) => (p, side, x, y) => { const n = lump(p, 0.05, 3 + s); return shade(n > 0.7 ? mix(BONE, [116, 104, 74], 0.7) : n < 0.28 ? mix(BONE, [236, 228, 200], 0.6) : BONE, k * (0.88 + 0.16 * chance(x, y, side, s))); };
const flat = (c, by = 0.14) => (p, side, x, y) => shade(c, 1 - by / 2 + by * chance(x + side * 7, y));

/** A sleeper's head: hollow eyes that glow a little, moss on the skull, the jaw hanging. `at` is where the neck ends. */
function deadHead([X, Y, Z]) {
  const at = (x, y, z) => [X + x, Y + y, Z + z], list = [], add = (o) => list.push({ on: "head", texel: 0.02, ...o });
  const hide = (p, side, x, y) => { const q = [p[0] - X, p[1] - Y, p[2] - Z], n = lump(p, 0.075, 11) * 0.7 + lump(p, 0.03, 12) * 0.3, crown = Math.hypot((q[0] + 0.09) / 0.1, (q[1] - 0.3) / 0.08, (q[2] - 0.02) / 0.12); return shade(crown < 1.05 || n > 0.7 ? MOSS : n > 0.56 ? LIVID : FLESH, (0.88 + 0.2 * chance(x, y, side)) * (q[1] < 0.06 ? 0.8 : 1)); };
  const face = [
    "fffffffffffffff",
    "fLfffffffLfffff",
    "LLffffffffffmmf",
    "fbbbbLfffbbbbmm",
    "bDDDDbLfbDDDDbf",
    "DDyyDDbfDDyYDDf",
    "DDyyDDffDDyyDDf",
    "LDDDDLfffDDDDLf",
    "fLLLffoofffLLLf",
    "ffffLfoobfffLff",
  ], ink = { f: FLESH, L: LIVID, D: DARK, y: [226, 204, 112], Y: [255, 242, 184], b: shade(FLESH, 0.72), o: shade(FLESH, 0.58), m: MOSS };
  add({ at: at(0, 0.205, 0), size: [0.3, 0.2, 0.28], paint: (p, side, x, y, w, h) => (side === 4 ? shade(ink[face[Math.min(9, y)][Math.min(14, x)]], 0.94 + 0.1 * chance(x, y, 2)) : hide(p, side, x, y)) });
  add({ at: at(0, 0.318, -0.012), size: [0.24, 0.03, 0.22], paint: hide });
  add({ at: at(-0.075, 0.248, 0.146), size: [0.11, 0.026, 0.03], turn: [0, 0, -0.16], paint: flat(shade(FLESH, 0.72)) }); add({ at: at(0.075, 0.248, 0.146), size: [0.11, 0.026, 0.03], turn: [0, 0, 0.16], paint: flat(shade(LIVID, 0.8)) });
  add({ at: at(0, 0.09, 0.075), size: [0.22, 0.034, 0.12], paint: (p, side, x, y, w) => (side === 4 || side < 2 ? (y > 0 && (x % 2 || (x * 7) % 5 === 0) ? DARK : y > 0 ? BONE : shade(FLESH, 0.7)) : DARK) });   // upper teeth
  add({ at: at(0, 0.09, -0.02), size: [0.17, 0.09, 0.15], paint: flat(DARK) });                                                                       // the throat behind them
  add({ at: at(0.012, 0.018, 0.06), size: [0.225, 0.05, 0.17], turn: [0.3, 0, 0.09], paint: (p, side, x, y) => (side === 2 ? DARK : side === 4 && y === 0 ? (x % 3 === 1 ? DARK : BONE) : hide(p, side, x, y)) });   // the jaw, open and askew
  add({ at: at(0.156, 0.18, -0.01), size: [0.022, 0.07, 0.05], paint: flat(shade(FLESH, 0.85)) }); add({ at: at(-0.153, 0.19, -0.01), size: [0.014, 0.05, 0.045], paint: flat(shade(LIVID, 0.9)) });
  for (const [x, z, h, t] of [[0.1, -0.06, 0.11, 0.2], [0.05, -0.12, 0.13, -0.1], [-0.02, -0.135, 0.12, 0.1], [0.13, -0.11, 0.14, 0.15], [-0.1, -0.12, 0.1, -0.2], [0.08, 0.03, 0.05, 0.3]]) add({ at: at(x * 1.12, 0.29 - h * 0.3, z * 1.12), size: [0.05, h, 0.03], turn: [0.1, 0, t], paint: flat([62, 54, 42], 0.4) });
  return list;
}

export const BUILDS = {
  /** Hair where the crown was. */
  hair: (at) => { const [X, , Z] = at.get("head"), ink = flat([42, 34, 34], 0.45); return { boxes: [[0, 1.795, 0, 0.3, 0.035, 0.27, 0], [-0.05, 1.812, 0.03, 0.16, 0.035, 0.2, 0.08], [0.07, 1.812, -0.03, 0.15, 0.03, 0.18, -0.1], [0.02, 1.8, 0.13, 0.17, 0.04, 0.05, 0.05]].map(([x, y, z, a, b, c, t]) => ({ on: "head", at: [X + x, y, Z + z], size: [a, b, c], turn: [0, t, t], paint: ink })) }; },
  zombie: (at) => ({ boxes: deadHead(at.get("head")) }),
  skeleton: () => {
    const joints = {}, side = (k, p) => { joints[`${k}L`] = p; joints[`${k}R`] = [-p[0], p[1], p[2]]; };
    Object.assign(joints, { hips: [0, 0.9, 0], spine: [0, 0.98, -0.02], spine1: [0, 1.09, -0.025], spine2: [0, 1.2, -0.025], neck: [0, 1.42, -0.02], head: [0, 1.49, -0.01] });
    side("shoulder", [0.045, 1.385, -0.01]); side("arm", [0.175, 1.375, -0.01]); side("forearm", [0.45, 1.375, -0.01]); side("hand", [0.7, 1.375, -0.01]); side("upLeg", [0.09, 0.87, 0]); side("leg", [0.09, 0.47, 0.005]); side("foot", [0.09, 0.085, -0.01]);
    const list = [], add = (on, at, size, paint = bony(), turn, more) => list.push({ on, at, size, paint, turn, ...more }), H = { texel: 0.02 };
    // Skull: real holes for the eyes and the nose, dark behind them.
    const teeth = (row) => (p, s, x, y) => (s === 2 || s === 3 ? shade(BONE, 0.7) : y === row ? (x % 2 ? shade(DARK, 1.2) : shade(BONE, 1.08)) : bony(4)(p, s, x, y));
    add("head", [0, 1.735, -0.025], [0.28, 0.15, 0.28], bony(5), undefined, H); add("head", [0, 1.815, -0.03], [0.22, 0.03, 0.22], bony(6), undefined, H); add("head", [0, 1.63, -0.075], [0.25, 0.09, 0.16], bony(7, 0.85), undefined, H);
    add("head", [0, 1.62, 0.05], [0.22, 0.1, 0.05], flat([22, 14, 14]), undefined, H);
    add("head", [0, 1.675, 0.105], [0.27, 0.036, 0.04], bony(8), undefined, H); for (const s of [1, -1]) { add("head", [s * 0.122, 1.615, 0.075], [0.03, 0.1, 0.09], bony(9), undefined, H); add("head", [s * 0.085, 1.572, 0.1], [0.095, 0.03, 0.045], bony(10), undefined, H); add("head", [s * 0.066, 1.622, 0.072], [0.024, 0.024, 0.012], flat([196, 60, 34], 0), undefined, H); }
    add("head", [0, 1.637, 0.1], [0.036, 0.05, 0.036], bony(11), undefined, H); add("head", [0, 1.54, 0.085], [0.17, 0.05, 0.08], teeth(1), undefined, H);
    add("head", [0, 1.488, 0.085], [0.165, 0.036, 0.07], teeth(0), [0.12, 0, 0], H); for (const s of [1, -1]) add("head", [s * 0.098, 1.515, 0.015], [0.026, 0.08, 0.13], bony(12, 0.9), [0.2, 0, 0], H);
    // Spine, from the hips to the skull.
    for (let i = 0; i < 11; i++) { const y = 0.945 + i * 0.049, on = y < 1.04 ? "spine" : y < 1.15 ? "spine1" : y < 1.4 ? "spine2" : "neck", w = i < 5 ? 0.075 : i > 8 ? 0.055 : 0.066; add(on, [0, y, -0.035], [w, 0.034, 0.06], bony(i)); add(on, [0, y - 0.008, -0.082], [0.022, 0.026, 0.045], bony(i, 0.85)); }
    // Six pairs of ribs, each round the chest in three straight pieces, and the breastbone.
    for (let i = 0; i < 6; i++) { const y = 1.355 - i * 0.048, w = [0.1, 0.132, 0.148, 0.152, 0.146, 0.128][i], d = [0.07, 0.09, 0.1, 0.104, 0.1, 0.08][i]; for (const s of [1, -1]) { add("spine2", [s * w * 0.55, y + 0.008, -0.07], [w * 0.95, 0.022, 0.026], bony(i + 2, 0.9), [0, s * 0.22, s * -0.1]); add("spine2", [s * w, y - 0.012, 0.005], [0.022, 0.024, d * 1.4], bony(i + 3), [0.22, 0, 0]); if (i < 5) add("spine2", [s * w * 0.56, y - 0.034, d * 0.84], [w * 0.86, 0.022, 0.024], bony(i + 4), [0, s * 0.3, s * 0.18]); } }
    add("spine2", [0, 1.245, 0.088], [0.042, 0.2, 0.022], bony(20)); for (const s of [1, -1]) { add("spine2", [s * 0.095, 1.395, 0.045], [0.16, 0.024, 0.026], bony(21), [0, s * 0.35, s * -0.06]); add("spine2", [s * 0.115, 1.3, -0.1], [0.1, 0.13, 0.02], bony(22), [0.1, 0, s * 0.2]); }
    // Pelvis.
    add("hips", [0, 0.905, -0.045], [0.085, 0.11, 0.05], bony(23)); for (const s of [1, -1]) { add("hips", [s * 0.1, 0.925, -0.01], [0.13, 0.1, 0.035], bony(24), [0, s * 0.6, s * 0.28]); add("hips", [s * 0.055, 0.845, 0.035], [0.1, 0.03, 0.035], bony(25), [0, 0, s * 0.35]); }
    const part = (on, a, b, thick, s) => { const mid = a.map((x, k) => (x + b[k]) / 2), d = b.map((x, k) => Math.abs(x - a[k])), long = d.indexOf(Math.max(...d)), size = [thick, thick, thick]; size[long] = d[long]; add(on, mid, size, bony(s)); };
    for (const [k, s] of [["L", 1], ["R", -1]]) {
      const J = (n) => joints[`${n}${k}`], knob = (on, at, r, n) => add(on, at, [r, r, r], bony(n, 1.04));
      part(`arm${k}`, J("arm"), J("forearm"), 0.04, 30); knob(`arm${k}`, J("arm"), 0.068, 31); knob(`forearm${k}`, J("forearm"), 0.058, 32);
      const [fx, fy, fz] = J("forearm"), [hx] = J("hand"), m = (fx + hx) / 2, l = Math.abs(hx - fx) * 0.94; add(`forearm${k}`, [m, fy, fz + 0.021], [l, 0.026, 0.024], bony(33)); add(`forearm${k}`, [m, fy, fz - 0.021], [l, 0.026, 0.024], bony(34));
      add(`hand${k}`, [hx + s * 0.012, fy, fz], [0.035, 0.036, 0.062], bony(35)); add(`hand${k}`, [hx + s * 0.055, fy, fz], [0.055, 0.018, 0.075], bony(36, 0.9));
      for (let i = 0; i < 4; i++) { const z = fz + 0.036 - i * 0.024; add(`hand${k}`, [hx + s * 0.105, fy - 0.004, z], [0.046, 0.017, 0.016], bony(37 + i), [0, 0, s * -0.3]); add(`hand${k}`, [hx + s * 0.12, fy - 0.036, z], [0.017, 0.045, 0.015], bony(41 + i)); add(`hand${k}`, [hx + s * 0.1, fy - 0.058, z], [0.036, 0.014, 0.014], bony(44 + i)); }
      add(`hand${k}`, [hx + s * 0.05, fy - 0.018, fz + 0.055], [0.05, 0.018, 0.018], bony(48), [0, s * -0.7, 0]);
      part(`upLeg${k}`, J("upLeg"), J("leg"), 0.05, 50); knob(`upLeg${k}`, J("upLeg"), 0.074, 51); const knee = J("leg"); knob(`leg${k}`, [knee[0], knee[1], knee[2] + 0.004], 0.076, 52);
      const ankle = J("foot"), ym = (knee[1] + ankle[1]) / 2, len = knee[1] - ankle[1]; add(`leg${k}`, [knee[0] - s * 0.012, ym, 0.005], [0.04, len, 0.042], bony(53)); add(`leg${k}`, [knee[0] + s * 0.03, ym - 0.01, -0.01], [0.018, len * 0.92, 0.02], bony(54, 0.9));
      knob(`foot${k}`, [ankle[0], ankle[1] - 0.012, -0.01], 0.058, 55); add(`foot${k}`, [ankle[0], 0.028, -0.045], [0.05, 0.055, 0.055], bony(56)); add(`foot${k}`, [ankle[0], 0.045, 0.05], [0.07, 0.03, 0.1], bony(57), [0.2, 0, 0]); for (let i = 0; i < 3; i++) add(`foot${k}`, [ankle[0] - 0.026 + i * 0.026, 0.014, 0.125], [0.02, 0.022, 0.07], bony(58 + i));
    }
    return { boxes: list, joints, tall: 1.83, palm: [0.078, -0.03, 0] };
  },
};

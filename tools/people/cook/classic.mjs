/** The four skins of the Pixel look, 64 x 64 texels, painted here by rule and by hand, and the six boxes that wear them. */

/** A number between 0 and 1 that is always the same for the same place. */
export const chance = (x, y, z = 0, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647 - 1274126177) ^ Math.imul(s | 0, 1103515245); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
export const shade = (c, k) => c.map((x) => Math.max(0, Math.min(255, Math.round(x * k))));

/** Where the parts lie on the picture: corner, width, height, depth. The second line of each is the loose layer over it. */
export const PARTS = {
  head: { at: [0, 0], over: [32, 0], size: [8, 8, 8] }, body: { at: [16, 16], over: [16, 32], size: [8, 12, 4] },
  armR: { at: [40, 16], over: [40, 32], size: [4, 12, 4] }, armL: { at: [32, 48], over: [48, 48], size: [4, 12, 4] },
  legR: { at: [0, 16], over: [0, 32], size: [4, 12, 4] }, legL: { at: [16, 48], over: [0, 48], size: [4, 12, 4] },
};
/** The six sides of a box on the picture. `right` is the right of whoever wears it. */
export const sides = ([u, v], [w, h, d]) => ({ top: [u + d, v, w, d], bottom: [u + d + w, v, w, d], right: [u, v + d, d, h], front: [u + d, v + d, w, h], left: [u + d + w, v + d, d, h], back: [u + 2 * d + w, v + d, w, h] });

/** Fills a skin: `paint(part, side, x, y, w, h, seed)` gives [r, g, b] or null for nothing. */
export function skin(paint) {
  const px = new Uint8ClampedArray(64 * 64 * 4);
  for (const [name, p] of Object.entries(PARTS)) for (const layer of ["at", "over"]) for (const [side, [X, Y, w, h]] of Object.entries(sides(p[layer], p.size))) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = paint(layer === "at" ? name : `${name}+`, side, x, y, w, h); if (c) px.set([...c, 255], ((Y + y) * 64 + X + x) * 4);
  }
  return px;
}
/** A drawing in letters. `.` is nothing. */
const drawn = (rows, ink) => (x, y) => { const k = rows[y]?.[x]; return k && k !== "." ? ink[k] : null; };
const grain = (c, x, y, s, by = 0.1) => shade(c, 1 - by / 2 + by * chance(x, y, 0, s));

/** A mouth is two texels, only a little darker than the skin around it: anything redder or wider is a beard or a wound from five metres off. */
function human({ face, ink, hair, loose, skinTone, top, trim, trousers, boots, sleeves = 9, back, chest }) {
  const front = drawn(face, ink);
  return skin((part, side, x, y, w, h) => {
    const s = side.charCodeAt(0) + part.charCodeAt(0) * 7;
    if (part === "head") {
      if (side === "front") return front(x, y) && grain(front(x, y), x, y, s, 0.05);
      if (side === "bottom") return grain(shade(skinTone, 0.8), x, y, s);
      const ear = side === "left" ? w - 1 - x : x;   // counted from the back of the head
      if (side === "top" || side === "back") return grain(side === "back" && y > hair.nape ? shade(skinTone, 0.9) : hair.tone, x, y >> 1, s, 0.32);
      return y < hair.side || ear < hair.behind && y < hair.nape + 1 ? grain(hair.tone, x, y >> 1, s, 0.32) : ear === 4 && (y === 4 || y === 5) ? shade(skinTone, 0.8) : grain(shade(skinTone, 0.94), x, y, s, 0.06);
    }
    if (part === "head+" || part === "body+") return loose(part, side, x, y, w, h, s);
    if (part.endsWith("+")) return null;
    if (part === "body") {
      const c = side === "front" && chest?.(x, y); if (c) return grain(c, x, y, s, 0.08);
      if (side === "bottom") return trousers;
      if (y === 11) return trim[1]; if (y === 0 && side === "front" && x > 2 && x < 5) return shade(skinTone, 0.92);
      return grain(shade(top, side === "back" ? 0.92 : 1), x, y, s, 0.14);
    }
    if (part.startsWith("arm")) {
      if (side === "top") return grain(top, x, y, s, 0.12);
      if (y < sleeves && side !== "bottom") return y === sleeves - 1 ? trim[0] : grain(top, x, y, s, 0.14);
      // A hand is four texels wide: a finger each on its back and over its end, light knuckles behind them, and the thumb on the side that looks ahead.
      const finger = x % 2 ? 0.8 : 1; if (side === "bottom") return shade(skinTone, 0.9 * finger);
      if (side === (part === "armR" ? "right" : "left")) return shade(skinTone, y === 11 ? finger : y === 10 ? 1.12 : 0.97);
      if (side === "front") return shade(skinTone, x === 1 || x === 2 ? (y === 11 ? 0.74 : 1.06) : 0.86);
      return grain(shade(skinTone, 0.92), x, y, s, 0.06);
    }
    if (side === "bottom") return shade(boots, 0.6); if (side === "top") return trousers;
    return y > 8 ? y === 9 ? shade(boots, 1.25) : y === 11 ? shade(boots, 0.62) : grain(boots, x, y, s, 0.16) : y === 5 && side === "front" ? shade(trousers, 1.16) : grain(trousers, x, y, s, 0.14);
  });
}

const brown = hex("#8a5a3c"), black = hex("#241c1a"), ochre = hex("#c0822e"), light = hex("#e9bd9b"), chestnut = hex("#6e3b22"), berry = hex("#8f2a48");
export const SKINS = {
  player: () => human({ skinTone: brown, hair: { tone: black, side: 3, behind: 3, nape: 5 }, top: ochre, trim: [hex("#6b4220"), hex("#4a2e18")], trousers: hex("#45474f"), boots: hex("#6b4527"),
    face: ["HHHHHHHH", "HHhHHHhH", "HSSSSSSH", "SWESSEWS", "SSSNNSSS", "dSSNNSSd", "dSSmmSSd", "ddSSSSdd"],
    ink: { H: black, h: hex("#372b27"), S: brown, W: hex("#ece6dc"), E: hex("#3a2114"), N: hex("#7b4e33"), d: hex("#744a30"), m: shade(brown, 0.8) },
    chest: (x, y) => (x === 3 || x === 4) && y > 0 && y < 11 ? (x === 3 ? hex("#e3d6ba") : hex("#cdbd9c")) : (x === 2 || x === 5) && y < 11 ? hex("#8f5c20") : (y === 7 || y === 8) && (x === 1 || x === 6) ? hex("#a56d25") : null,
    loose: (part, side, x, y) => part === "head+" && (side === "top" ? chance(x, y, 3) > 0.35 : side === "front" ? y === 0 && x !== 3 || y === 1 && (x === 6 || x === 1) : side !== "bottom" && (y < 1 || y === 1 && chance(x, side.length, 9) > 0.4)) ? grain(shade(black, 1.2), x, y, 5, 0.4) : null }),
  second: () => human({ skinTone: light, hair: { tone: chestnut, side: 8, behind: 8, nape: 8 }, top: berry, trim: [hex("#e2cfae"), hex("#5b3a22")], trousers: hex("#8a7857"), boots: hex("#5f3f28"), sleeves: 10,
    face: ["HHHHHHHH", "HhHHHHhH", "HHSSSSHH", "HWESSEWH", "HSSSSSSH", "HfSNNSfH", "hSSmmSSh", "hdSSSSdh"],
    ink: { H: chestnut, h: hex("#83492c"), S: light, W: hex("#f5efe6"), E: hex("#3f7a5e"), N: hex("#dba788"), d: hex("#dcac8c"), f: hex("#dca186"), m: shade(light, 0.84) },
    chest: (x, y) => y === 1 && x > 1 && x < 6 ? hex("#e2cfae") : y > 2 && y < 10 && (x === 2 || x === 5) ? hex("#a3375a") : null,
    loose: (part, side, x, y) => part === "head+" ? (side === "top" && chance(x, y, 4) > 0.5 || side === "back" || (side === "left" || side === "right") && (side === "left" ? x > 1 : x < 6) && y < 8 || side === "front" && ((x === 0 || x === 7) && y < 8 || y === 0 && x < 5) ? grain(chestnut, x, y >> 1, side.length, 0.36) : null)
      : side === "back" && y < 4 - Math.abs(x - 3.5) * 0.4 && x > 0 && x < 7 ? grain(chestnut, x, y >> 1, 3, 0.36) : null }),
  /** Someone who has lain in wet woods for a season: skin the green grey of lichen, moss on it, a shirt in rags with a patch, bare feet. No blood and no wound, in any look. */
  zombie: () => {
    const flesh = hex("#8a9a76"), moss = hex("#647a4c"), dim = hex("#6f7f66"), dark = hex("#23291f"), cloth = hex("#9c8f72"), dirt = hex("#6d6148"), patch = hex("#7d6a58"), wool = hex("#4c3a2a"), hair = hex("#3b3a2c");
    const face = drawn(["hfhhfhhf", "ffdffffh", "ffffffdf", "bbbffbbb", "DYDffDYD", "dDdmmdDd", "fffdffff", "fDDDDTDf"], { h: hair, f: flesh, d: dim, m: moss, b: shade(flesh, 0.66), D: dark, Y: hex("#f0dc84"), T: hex("#c9c19a") });
    const hide = (x, y, s) => { const n = chance(x >> 1, y >> 1, 1, s) * 0.6 + chance(x, y, 2, s) * 0.4; return n > 0.8 ? grain(moss, x, y, s) : n > 0.62 ? grain(dim, x, y, s) : grain(flesh, x, y, s, 0.14); };
    return skin((part, side, x, y, w, h) => {
      const s = side.charCodeAt(1) + part.charCodeAt(3) * 5;
      if (part === "head") return side === "front" ? grain(face(x, y), x, y, s, 0.08) : side === "top" && chance(x, y, 7) > 0.4 || (side === "back" || side === "left" || side === "right") && y < (side === "back" ? 5 : 2) && chance(x, y >> 1, 8) > 0.35 ? grain(hair, x, y, s, 0.24) : hide(x, y, s);
      if (part === "head+") return (side === "back" || side === "left" || side === "right") && y > 1 && y < 6 && chance(x, 0, side.length) > 0.72 ? hair : null;
      if (part.endsWith("+")) return null;
      if (part === "body") {
        // Two rents in the shirt with frayed dark rims, skin behind them, and a patch that somebody once sewed on.
        const rent = side === "front" ? Math.abs(x - 5) + Math.abs(y - 7.5) * 0.8 : side === "back" ? Math.abs(x - 2) + Math.abs(y - 4) * 0.8 : 9; if (rent < 1.3) return hide(x, y, s); if (rent < 2.3) return grain(shade(dirt, 0.62), x, y, s);
        if (side === "front" && x > 0 && x < 4 && y > 2 && y < 6) return (x + y) % 2 && (x === 1 || x === 3 || y === 3 || y === 5) ? shade(patch, 0.66) : grain(patch, x, y, s);
        if (y === 11 && chance(x, 3, s) > 0.45) return wool; if (y === 0 && side === "front" && x > 2 && x < 5) return hide(x, y, s);
        return grain(chance(x >> 1, y >> 1, 3, s) > 0.66 ? dirt : cloth, x, y, s, 0.14);
      }
      if (part.startsWith("arm")) return side === "bottom" ? shade(dim, 0.66) : side === "top" ? cloth : y < 4 + chance(x, 1, s) * 2.6 && part === "armR" || y < 7 + chance(x, 1, s) * 2 && part === "armL" ? grain(chance(x, y >> 1, 3, s) > 0.7 ? dirt : cloth, x, y, s, 0.14) : y > 10 ? shade(dim, 0.7) : hide(x, y, s);
      if (side === "bottom") return shade(dim, 0.5);
      const torn = part === "legR" ? 6.4 : 9.4; return y < torn + chance(x, 2, s) * 1.8 && !(part === "legL" && side === "front" && y > 4 && y < 7 && x > 0 && x < 3) ? grain(wool, x, y, s, 0.2) : y > 10 ? shade(dim, 0.6) : hide(x, y, s);
    });
  },
  /** Holes between the bones stay empty: `null`. */
  skeleton: () => {
    const bone = hex("#d3c8a9"), old = hex("#a4977a"), dark = hex("#1b1614"), face = drawn(["bbbbbbbo", "bbbbbbbb", "bDDbbDDb", "bDDbbDDb", "bDDooDDb", "ooDDDDoo", "bTDTDTDb", "oTbTbTbo"], { b: bone, o: old, D: dark, T: hex("#e3dabf") });
    return skin((part, side, x, y, w, h) => {
      const s = side.charCodeAt(1) + part.charCodeAt(2) * 5, plain = grain(chance(x, y, 4, s) > 0.8 ? old : bone, x, y, s, 0.14);
      if (part.endsWith("+")) return null;
      if (part === "head") return side === "front" ? grain(face(x, y), x, y, s, 0.06) : (side === "left" || side === "right") && y > 4 && (side === "left" ? w - 1 - x : x) < 4 ? (y > 5 ? null : old) : side === "bottom" ? (y < 4 ? null : dark) : side === "back" && y > 6 ? null : plain;
      if (part === "body") {
        const spine = (side === "front" || side === "back") && (x === 3 || x === 4);
        if (side === "top") return x > 2 && x < 5 ? old : y === 1 || y === 2 ? plain : null; if (side === "bottom") return plain;
        if (y > 9) return y === 10 && (x === 0 || x === w - 1) ? null : plain;                       // hips
        if (spine) return side === "back" || y < 6 ? shade(bone, y % 2 ? 0.72 : 0.95) : y % 2 ? shade(old, 0.7) : old;
        if (y > 7) return null; if (y % 2) return null;
        return side === "front" && y === 6 && (x === 2 || x === 5) ? null : shade(plain, 1 - 0.05 * y);
      }
      return y === 0 || y === h - 1 || y === 5 || y === 6 ? shade(plain, 1.05) : shade(plain, 0.9);
    });
  },
};

const PX = 1.8 / 32;
/** Joints of a body of six boxes, in texels. Arms point straight out, as the kit wants them at rest. */
export const FRAME = (arm = 6, leg = 2) => ({ hips: [0, 12, 0], spine: [0, 14, 0], spine1: [0, 17, 0], spine2: [0, 20, 0], neck: [0, 23.5, 0], head: [0, 24, 0], shoulder: [2.4, 22.5, 0], arm: [arm, 22, 0], forearm: [arm + 4.4, 22, 0], hand: [arm + 8.6, 22, 0], upLeg: [leg, 12, 0], leg: [leg, 6.4, 0.1], foot: [leg, 1.4, 0] });
/** All corners of the six boxes, or of thin ones for bones. */
export function classicBody(thin = false) {
  const out = { index: [], spot: [], look: [], at: [], bone: [] }, limb = thin ? 2 : 4, arm = thin ? 5 : 6;
  const add = (part, bone, [cx, cy, cz], [w, h, d], turn = 0, over = 0) => {
    const map = sides(over ? PARTS[part].over : PARTS[part].at, PARTS[part].size), x = w / 2 + over, y = h / 2 + over, z = d / 2 + over;
    const faces = { front: [[-x, y, z], [x, y, z], [x, -y, z], [-x, -y, z], [0, 0, 1]], back: [[x, y, -z], [-x, y, -z], [-x, -y, -z], [x, -y, -z], [0, 0, -1]], left: [[x, y, z], [x, y, -z], [x, -y, -z], [x, -y, z], [1, 0, 0]], right: [[-x, y, -z], [-x, y, z], [-x, -y, z], [-x, -y, -z], [-1, 0, 0]], top: [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z], [0, 1, 0]], bottom: [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z], [0, -1, 0]] };
    // `turn` lifts an arm that hangs into the line of the shoulders, about its joint.
    const c = Math.cos(turn), s = Math.sin(turn), lay = ([a, b, e], [px, py, pz]) => { const X = a + cx - px, Y = b + cy - py; return [X * c - Y * s + px, X * s + Y * c + py, e + cz + pz * 0]; };
    const pivot = part.startsWith("arm") ? [Math.sign(cx) * arm, 22, 0] : [0, 0, 0];
    for (const [side, f] of Object.entries(faces)) {
      let [U, V, W, H] = map[side]; const b = out.spot.length / 3, n = f[4];
      // Thin limbs use the middle of their part of the picture.
      if (thin && part !== "head" && part !== "body") { if (side === "top" || side === "bottom") { U++; V++; W = H = 2; } else { U++; W = 2; } }
      for (let k = 0; k < 4; k++) { out.spot.push(...(turn ? lay(f[k], pivot) : [f[k][0] + cx, f[k][1] + cy, f[k][2] + cz]).map((q) => q * PX)); out.look.push(n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]); out.at.push((U + (k === 1 || k === 2 ? W : 0)) / 64, (V + (k > 1 ? H : 0)) / 64); out.bone.push(bone); }
      out.index.push(...(side === "bottom" ? [b, b + 1, b + 2, b, b + 2, b + 3] : [b, b + 2, b + 1, b, b + 3, b + 2]));
    }
  };
  add("head", "head", [0, 28, 0], [8, 8, 8]); add("body", "spine2", [0, 18, 0], [8, 12, 4]);
  for (const [k, s] of [["L", 1], ["R", -1]]) { add(`arm${k}`, `arm${k}`, [s * arm, 18, 0], [limb, 12, limb], s * Math.PI / 2); add(`leg${k}`, `upLeg${k}`, [s * 2, 6, 0], [limb, 12, limb]); }
  if (!thin) { add("head", "head", [0, 28, 0], [8, 8, 8], 0, 0.45); add("body", "spine2", [0, 18, 0], [8, 12, 4], 0, 0.3); }
  return out;
}
export const joints = (frame, px = PX) => { const all = {}; for (const [k, [x, y, z]] of Object.entries(frame)) { const p = [x * px, y * px, z * px]; if (/^(shoulder|arm|forearm|hand|upLeg|leg|foot)$/.test(k)) { all[`${k}L`] = p; all[`${k}R`] = [-p[0], p[1], p[2]]; } else all[k] = p; } return all; };

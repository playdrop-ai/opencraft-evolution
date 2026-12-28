/**
 * What the cook makes of each raw body. `tris` triangles close by on a desktop; `fine` texels a metre, against each other;
 * `kind` what the thing is, for the paint in cook/dress.mjs.
 */
const DESKTOP = { share: 1, far: 3600, sheet: 2048, surface: 1024, hair: { rows: 7, keep: 1, wide: 1.25 }, hairFar: { rows: 3, keep: 0.4, wide: 2.2 } };
const PHONE = { share: 0.5, far: 1800, sheet: 1024, surface: 512, hair: { rows: 4, keep: 0.6, wide: 1.7 }, hairFar: { rows: 2, keep: 0.35, wide: 2.2 } };
const skin = { kind: "skin" }, REAL = {
  Head: { ...skin, tris: 3600, fine: 1500 }, Body: { ...skin, tris: 3400, fine: 820 }, Eyes: { kind: "eye", tris: 320, fine: 1500 }, Mouth: { kind: "mouth", tris: 420, fine: 300 },
  Lashes: { kind: "leather", tris: 300, even: true }, Shoes: { kind: "leather", tris: 1500, fine: 0 },
};
const TOON = { Head: { kind: "skin", tris: 4200, fine: 900, boxed: true }, Eyes: { kind: "eye", tris: 400, fine: 900 }, Body_Cashmere: { kind: "top", tris: 520, fine: 420 }, Body: { kind: "bottom", tris: 7100, fine: 420 }, Body_Brass: { kind: "leather", tris: 100 }, Hair: { kind: "hair", tris: 3600, fine: 420 } };
const TOON_OUT = { desktop: { share: 1, far: 2800, sheet: 1024, surface: 512 }, phone: { share: 0.5, far: 1300, sheet: 512, surface: 256 } };
/** Factors on the picture of a skin, and a hair colour, both linear. */
const PALE = [1.52, 1.74, 1.9], AUBURN = [0.5, 0.135, 0.046];
export const JOBS = {
  "player5": { level: 5, raw: [{ url: "/raw/a5.glb" }], eye: 1.62, sheet: 2048, dress: "worn",
    parts: { ...REAL, Top: { kind: "top", tris: 3600, fine: 700 }, Hood: { kind: "top", tris: 1000, fine: 600 }, Inner: { kind: "top", tris: 700, fine: 420 }, Bottom: { kind: "bottom", tris: 1700, fine: 560, grey: 0.75, tint: [0.95, 0.86, 0.76] }, Cord: { kind: "top", tris: 260 }, "TopFacing|BottomFacing": { kind: "top", tris: 260 } },
    paint: { Hairline: { alpha: 0.35 }, Beard: { alpha: 0.35 }, Brows: { alpha: 0.4 }, Hair: { alpha: 0.4, scalp: 7, dark: 0.8 } }, hair: { from: ["Hair"] }, out: { desktop: DESKTOP, phone: PHONE } },
  "second5": { level: 5, raw: [{ url: "/raw/b5.glb" }], eye: 1.62, sheet: 2048, dress: "worn",
    // The builder's palest skin comes out tan and its red hair nearly black. Both are brought to the person whom the other three looks show.
    parts: { ...REAL, Head: { ...REAL.Head, tint: PALE }, Body: { ...REAL.Body, tint: PALE }, Top: { kind: "top", tris: 3600, fine: 700, grey: 0.2, tint: [0.84, 0.72, 0.78] }, Bottom: { kind: "bottom", tris: 1888, fine: 520, tint: [1.42, 1.4, 1.36] }, "TopFacing|BottomFacing": { kind: "top", tris: 300 } },
    paint: { Hairline: { alpha: 0.35, tone: AUBURN }, Brows: { alpha: 0.4, tone: AUBURN, dark: 0.6 }, Hair: { alpha: 0.4, scalp: 7, dark: 0.8, tone: AUBURN } }, hair: { from: ["Hair"], tone: AUBURN }, out: { desktop: DESKTOP, phone: PHONE } },
  "zombie5": { level: 5, raw: [{ url: "/raw/z5bare.glb", call: { Bottom: "Shorts" } }, { url: "/raw/z5.glb", take: ["Top", "Bottom"] }], eye: 1.62, sheet: 2048, dress: "rot",
    parts: { ...REAL, Top: { kind: "top", tris: 3000, fine: 620 }, Bottom: { kind: "bottom", tris: 1700, fine: 520 }, Shorts: { kind: "leather", tris: 700, fine: 200 } },
    paint: { Brows: { alpha: 0.3 } }, hair: { from: ["Hair"], tone: [0.075, 0.066, 0.05] }, out: { desktop: DESKTOP, phone: PHONE } },
  "player4": { level: 4, raw: [{ url: "/raw/a4.glb", morph: { MouthSmile: 0.25 } }], eye: 1.62, sheet: 2048, dress: "none", mould: "man4", drop: { Hair: "bun" }, parts: TOON, out: TOON_OUT },
  "second4": { level: 4, raw: [{ url: "/raw/b4.glb", morph: { MouthSmile: 0.2 } }], eye: 1.62, sheet: 2048, dress: "none", parts: TOON, out: TOON_OUT },
  // Neck, arms and shins of the builder's body are one plain colour in the middle of its clothes. Here they are bare skin with a picture of their own.
  "zombie4": { level: 4, raw: [{ url: "/raw/z4.glb", leave: ["Hair"], morph: { MouthGasp: 1.5, BrowKnit: 1, BrowPain: 0.5 } }], eye: 1.62, sheet: 2048, dress: "rot4", mould: "dead4", drop: { Hair: "bun" }, parts: { ...TOON, Body: { ...TOON.Body, flat: "skin" } }, out: TOON_OUT },
  "skeleton5": { level: 5, sculpt: {}, eye: 1.62, sheet: 2048, dress: "bones", parts: { Skull: { kind: "skin", tris: 4200, fine: 1200, boxed: true }, Bones: { kind: "skin", tris: 12800, fine: 900, boxed: true }, Teeth: { kind: "mouth", tris: 1000, fine: 1200, boxed: true } }, out: { desktop: { share: 1, far: 4200, sheet: 1536, surface: 768, quality: 0.82 }, phone: { share: 0.5, far: 2200, sheet: 1024, surface: 512 } } },
  "skeleton4": { level: 4, sculpt: { thick: 1.5, head: 1.38, fine: 1.35, jaw: 0.16 }, eye: 1.62, sheet: 2048, dress: "bones4", parts: { Skull: { kind: "skin", tris: 2400, fine: 800, boxed: true }, Bones: { kind: "skin", tris: 7000, fine: 650, boxed: true }, Teeth: { kind: "mouth", tris: 700, fine: 700, boxed: true } }, out: { desktop: { share: 1, far: 3000, sheet: 1024, surface: 256 }, phone: { share: 0.5, far: 1500, sheet: 512, surface: 256 } } },
  "player3": { level: 3, raw: [{ url: "/raw/a3.glb" }], colors: "player", faceColors: "playerFace", leave: "crown", build: "hair" },
  "second3": { level: 3, raw: [{ url: "/raw/b3.glb" }], colors: "second", faceColors: "secondFace" },
  "zombie3": { level: 3, raw: [{ url: "/raw/z3.glb" }], colors: "zombie", leave: "dead", noFace: true, build: "zombie" },
  "skeleton3": { level: 3, build: "skeleton" },
  "player1": { level: 1, skin: "player", palm: [0.05, -0.02, 0.1] }, "second1": { level: 1, skin: "second", palm: [0.05, -0.02, 0.1] },
  "zombie1": { level: 1, skin: "zombie", palm: [0.05, -0.02, 0.1] }, "skeleton1": { level: 1, skin: "skeleton", thin: true, palm: [0.05, -0.02, 0.055] },
};

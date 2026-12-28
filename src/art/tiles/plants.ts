/** Plants, all drawn by hand: each has one silhouette that is known from ten steps away. */
import { rnd } from "../noise";
import { blank, draw, each, grain, ink, put, shade, type Legend, type Tile } from "./tile";

const BLADE: Legend = { a: "#44692a~", b: "#558034~", c: "#69973f~", d: "#80ae50~" };
/** Tufts of seven blades that lean apart. */
export const shortGrass = (): Tile => draw(`
  ................
  ................
  ................
  ..........c.....
  ....c.....c.....
  ....c....cb....c
  c...cc...c....cb
  .c...b..cb.c..c.
  .cb..bc.c.cb.cb.
  ..b.a.b.b.b..b..
  ..bb.ab.bcb.bb..
  .c.b.ab.bb.ab.c.
  .b.bb.bab.ab.cb.
  ..bab.bab.a.bb..
  ..abaaaab.aaba..
  ...aa.aa.aaaa...`, BLADE);
export const fern = (): Tile => draw(`
  ................
  .......d........
  ......dcc.......
  ...d...c...d....
  ..dcc.dbc.dcb...
  .d.bc..b.dcb.c..
  ...dbc.bcbc.....
  c.dcbb.bbb.cd..d
  bccb.bcbba.bbcdc
  .bb.dcbbabcb.bb.
  .c.dcbababbcc.c.
  ...cb.bbab.bb...
  ..dc..abb...bc..
  ..b...aba....b..
  ......ab........
  .......b........`, { a: "#335424~", b: "#44692c~", c: "#578037~", d: "#6e9947~" });

const STEM: Legend = { s: "#4c7a30", t: "#6a9a40" };
export const dandelion = (): Tile => draw(`
  ................ ................ ................ ................ ................
  ......yYy....... .....yYwYy...... .....YwYwy...... .....oYwYo...... ......oyo.......
  .......s........ .......s..t..... ...t...s.ts..... ...st..s.s...... ....st.sts...... .....sts........`, { ...STEM, y: "#f2c229", Y: "#fbdc4a", w: "#fff08c", o: "#d99a1a" });
export const poppy = (): Tile => draw(`
  ................ ................ ................ .....rR.R....... ....rRRrRR......
  ....RRrkrRr..... ....rRkkkRr..... ....qrRkrrq..... .....qrrrq...... .......s........
  .......s........ .......s...t.... ...t...s..t..... ...ts..s.st..... ....ts.sst...... .....sts........`, { ...STEM, r: "#c5281e", R: "#e04a34", q: "#93180f", k: "#2a1a16" });
export const cornflower = (): Tile => draw(`
  ................ ................ ......B..b...... ....b.bBBb.b.... .....bBbbBb.....
  ....bbkBkbBb.... .....BbkkbB..... ....b.qbbq.b.... ......q.sq...... .......s........
  .......s........ ..t....s........ ..t....s..t..... ...s...s.t...... ....ts.ss....... .....sts........`, { ...STEM, b: "#4664cf", B: "#6f8cec", q: "#2f479e", k: "#33236e" });

export const redMushroom = (): Tile => draw(`
  ................ ................ ................ ................ ................ ................
  .....rRRr....... ...rRwRRRwr..... ..rRRRRRRRRr.... ..RwRRRwRRRq.... ..qrRRRRRwrq.... ...qqqqqqqq.....
  .....uvvu....... .....uvvw....... .....uvvu....... .....uuvu.......`, { r: "#c5342a", R: "#d94c3c", q: "#8f1f1a", w: "#f4e9df", u: "#c9b89c", v: "#e7dac2" });
export const brownMushroom = (): Tile => draw(`
  ................ ................ ................ ................ ................ ................ ................
  .....bBBb....... ...bBBCBBBb..... ..bBBCBBBBBb.... ..qbbBBBBbbq.... ...qqqqqqqq.....
  ......uv........ ......uv........ .....uuvv....... .....uuvu.......`, { b: "#8a6647", B: "#a17c5a", C: "#b9956f", q: "#5f4330", u: "#bba98d", v: "#ddcfb6" });

/** Three canes with joints at heights of their own. Tiles upward without a break. */
export const sugarCane = (): Tile => draw(`
  ..bc....bcd..bc.
  ..bc....bcd..bc.
  ..ee....bcd.lbc.
  .lbcl...bcdl.bc.
  l.bc.l..eee..bc.
  ..bc...lbcd..ee.
  ..bc..l.bcdl.bcl
  ..bc....bcd.lbc.
  ..bc....bcd..bc.
  ..ee....bcd..bc.
  ..bcl...eee..bc.
  .lbc.l..bcdl.ee.
  l.bc....bcd.lbc.
  ..bc...lbcd..bc.
  ..bc..l.bcd..bc.
  ..bc....bcd..bc.`, { b: "#6d9a4a", c: "#94c06a", d: "#7fae58", e: "#4d7434", l: "#5f9440" });
export const deadBush = (): Tile => draw(`
  ................
  ..b........b....
  ...b..b...b...b.
  .b.bb..b..b..b..
  ..b.b..b.bb.bb..
  ...bab.b.b.bb...
  b...ab..ab.b..b.
  .bb..ab.ab.a.bb.
  ...b.aab.aab.b..
  ....baaa.aa.bb..
  .....baa.a.aa...
  ......aaaaaa....
  .......cac......
  .......ca.......
  .......ca.......
  ......cca.......`, { a: "#7a5530", b: "#9a7244", c: "#5c3f22" });

/** Cactus: ribs with pairs of thorns. The side has a hollow margin, as the body is a texel thinner than its cell. */
export const cactusSide = (): Tile => draw(`
  bcdcbabcdcbabcdc
  bcdcbabcdcbabcdc
  bcdwbabcdcbabwdc
  bcdcbabcdcbabcdc
  bcdcbabwdcbabcdc
  bcdcbabcdcbabcdc
  bwdcbabcdcbabcdw
  bcdcbabcdcbwbcdc
  bcdcbabcdcbabcdc
  bcdcwabcdcbabcdc
  bcdcbabcdwbabcdc
  bcdcbabcdcbabcdc
  bcdwbabcdcbabwdc
  bcdcbabcdcbabcdc
  bcdcbabwdcbabcdc
  bcdcbabcdcbabcdc`.split("\n").map((r) => r.trim()).filter(Boolean), { a: "#2f5a26^2", b: "#3f7030^5", c: "#4f8439^7", d: "#639a47^8", w: "#e6e4c4^9" });
export const cactusTop = (): Tile => draw(`
  bbbbbbbbbbbbbbbb
  bccccccccccccccb
  bcddcddddddcddcb
  bcdcddcddcddcdcb
  bccddcddddcddccb
  bcddcddeeddcddcb
  bcdcddeddeddcdcb
  bcdddeddddedddcb
  bcdddeddddedddcb
  bcdcddeddeddcdcb
  bcddcddeeddcddcb
  bccddcddddcddccb
  bcdcddcddcddcdcb
  bcddcddddddcddcb
  bccccccccccccccb
  bbbbbbbbbbbbbbbb`, { b: "#3f7030", c: "#4f8439", d: "#649b49", e: "#86b866" });

/** Wheat from the first shoots to the ripe ear. `stage` 0 to 7. Tall stalks in front, short dark ones behind, so that a field closes. */
const HEIGHT = [3, 5, 7, 9, 11, 12, 13, 14], STALKS = [[1, 0], [4, 0], [6, 0], [9, 0], [12, 0], [14, 0], [0, 1], [3, 1], [7, 1], [11, 1], [15, 1]] as const;
export function wheat(stage: number): Tile {
  const ripe = [0, 0, 0, 0.05, 0.2, 0.5, 0.8, 1][stage], t = blank(), young = ["#33691f", "#478529", "#5f9c36", "#7cb84c"], old = ["#83632a", "#a98232", "#cda447", "#e6c96e"];
  const tone = (k: number, w: number): string => { const a = ink(young[k]), b = ink(old[k]), m = (p: number, q: number) => Math.round(p + (q - p) * w).toString(16).padStart(2, "0"); return `#${m(a.r, b.r)}${m(a.g, b.g)}${m(a.b, b.b)}`; };
  const dot = (x: number, y: number, k: number, w: number): void => { if (x >= 0 && x < 16 && y >= 0 && y < 16) put(t, y * 16 + x, ink(tone(k, w))); };
  for (const back of [1, 0] as const) STALKS.forEach(([x, b], n) => {
    if (b !== back) return;
    const tall = Math.max(2, Math.round(HEIGHT[stage] * (back ? 0.72 : 1)) - Math.floor(rnd(n, 1, 503) * 3)), side = n % 2 ? 1 : -1, up = back ? 0 : 1;
    for (let h = 0; h < tall; h++) dot(x, 15 - h, h > tall * 0.55 ? 1 + up : up, ripe * (0.55 + 0.45 * (h / tall)));
    // Blades lean out of the straw while it is green; the ear comes later: grains to both sides in turn, with gaps between them.
    if (!back && stage < 7) for (const [h, s] of [[1, side], [3, -side], [6, side], [8, -side]] as const) if (h < tall - 1) { dot(x + s, 15 - h, 2, ripe * 0.5); if (stage > 1) dot(x + s, 14 - h, 3, ripe * 0.5); }
    if (!back && stage > 4) for (let h = 0; h < stage; h++) { const y = 16 - tall + h; dot(x, y, h % 2 ? 2 : 3, ripe); if (h && h % 2 === 0) dot(x + side, y, 2, ripe); if (h % 2) dot(x - side, y, h > 3 ? 1 : 2, ripe); }
  });
  return t;
}

/** Two crowns in each row. Sprouts grow a divided fan of leaves before
 * ripe orange shoulders become visible just above the furrow. */
export function carrots(stage: number): Tile {
  const t = blank();
  const dot = (x: number, h: number, c: string) => put(t, (15 - h) * 16 + x, ink(c));
  for (const x of [4, 11]) {
    const lift = stage === 3 ? 2 : 0;
    const a = stage + 2 + Number(x === 4 && stage > 0);
    for (let i = 0; i <= a; i++) dot(x, i + lift, i < 2 ? "#32602b" : "#91bc34");
    for (const side of [-1, 1]) {
      const h = lift + Number(side > 0);
      dot(x + side, h + 1, "#41762b");
      dot(x + 2 * side, h + 2, "#81bc33");
      if (stage > 0) {
        dot(x + side, h + 2, "#65a328");
        dot(x + 3 * side, h + 2, "#8cbc36");
        dot(x + side, a + lift - 1, "#5a9129");
      }
      if (stage > 1) {
        dot(x + 2 * side, h + 3, "#a6ce46");
        dot(x + 2 * side, a + lift, "#88c330");
        dot(x + side, a + lift, "#74ad34");
      }
    }
    if (lift) {
      for (let i = -2; i <= 2; i++) dot(x + i, 0, i < 0 ? "#d75e15" : "#ab3d19");
      for (let i = -1; i <= 1; i++) dot(x + i, 1, i < 0 ? "#ffac31" : "#fb7618");
      dot(x, 2, "#6c9926");
    }
  }
  return t;
}

/** A pumpkin with ribs, and the stalk on top. */
const RIBS = "bcddcbabcddcbabc";
export const pumpkinSide = (): Tile => { const t = draw(Array.from({ length: 16 }, () => RIBS), { a: "#a9581a^2", b: "#c46c20^5", c: "#d67d2a^7", d: "#e48f3a^8" }), r = grain(511, 1, 2, 0.4); return each(t, (_x, y, i, out) => shade(out, i, (y === 0 ? 0.9 : y === 15 ? 0.78 : y > 12 ? 0.92 : 1) * (0.95 + r[i] * 0.1))); };
/** A lantern cut from a pumpkin: drooping eyes that laugh, and a grin from ear to ear with a tooth left standing on each side. */
export const jackFace = (): Tile => draw(`
  ................ ................
  ...oyy....yyo...
  ..oyywy..ywyyo..
  ..yywwy..ywwyy..
  ..yy..y..y..yy..
  ..k..........k..
  .......yy.......
  .y....kyyk....y.
  .yy...........yy
  ..yyy.oyyo..yyy.
  ..kywyyywwyyywk.
  ...kyywwywwwyk..
  ....kkyyyyykk...
  ................ ................`, { y: "#ffc445*9^0", w: "#fff0a4*9^0", o: "#e98a22*8^1", k: "#8a4414^3" }, pumpkinSide());
export const pumpkinTop = (): Tile => draw(`
  bbbbabbbbbbabbbb
  bccdacddddcadccb
  bcddacddddcaddcb
  bcddcaddddacddcb
  abcddacddcaddcba
  caacddaddaddcaac
  dddaacdaadcaaddd
  ddddddagggaddddd
  dddddaggGgaddddd
  dddaaacgggcaaadd
  caacddaccaddcaac
  accddacddcaddcca
  bcddcaddddacddcb
  bcddacddddcaddcb
  bccdacddddcadccb
  bbbbabbbbbbabbbb`, { a: "#a9581a^3", b: "#c46c20^5", c: "#d67d2a^6", d: "#e48f3a^7", g: "#5f7a34^9", G: "#7d9a48^9" });

/** Berry bush in four stages; the last two carry fruit. */
const BUSH = [`
  ................ ................ ................ ................ ................ ................ ................ ................
  ................ .......c........ .....c.bc....... ....cb.b..cb.... ....abcba.ba.... .....ababab..... .....tabba...... .......t........`, `
  ................
  ................
  ................
  ......c.........
  .....cbc..c.....
  ...c.bab.cbc....
  ..cbc.abcbab.c..
  ..bab.bab.a.cbc.
  ...abcab.cb.bab.
  .c..bab.cbabca..
  cbc.cabcbab.bbc.
  bab.bab.ab.cbab.
  .abcab.ba.cbab..
  ..babatbabbaba..
  ...ababtabab....
  ......atta......`];
export const berryBush = (stage: number): Tile => {
  const t = draw(BUSH[stage > 0 ? 1 : 0], { a: "#315527~", b: "#437034~", c: "#5b8d44~", t: "#5e4630" });
  return stage < 2 ? t : draw(stage === 2 ? `
    ................ ................ ................ ................ ................ ......p......... ................ ...p.....p......
    ................ ............p... .p......p....... ................ ....p.....p..... ................ ................ ................` : `
    ................ ................ ................ ................ .......R........ ....R.Rr.R...... ....r..q..r.R... ..R..q..q....rR.
    ..rR....R....q.. ...q...Rr...R... .R...R..q..Rr... .rR.Rr.....q..R. ..q..q..R...R.q. ........rR..q... .........q...... ................`, { p: "#d7c7a0", R: "#e4465a", r: "#bf2440", q: "#8a1530" }, t);
};
export const lilyPad = (): Tile => draw(`
  ................ ................ .....bbbbb...... ...bbccccbb..... ..bcccccacb..c.. ..bccacccc....b. .bcccca.c...ccb. .bccaccca..cccb.
  .bcaccccaccaccb. .bccccaaaccacbb. ..bccacccacccb.. ..bbacccaccbb... ...bbcccccbb.... .....bbbbb...... ................ ................`, { a: "#2f6a2b", b: "#397a33", c: "#4c9140" });
/** Vines hang flat on a wall. They wrap upward and to the sides. */
export const vines = (): Tile => draw(`
  ..bc...bb..cb...
  .cbb..cbab.bba..
  .bab..bba...ab..
  ..ba...b.b..b..c
  ...b..cb.cb.bc.b
  .c.bb.ba.ba.ab..
  cb..bc.b..b..b..
  bab.ba.bc.bb.bc.
  ..b..b.bab.b.cb.
  ..bc.bb.a..bcbab
  .cbb..b....b..a.
  .bab.cb.cb.ab...
  ..a..bab.bab.c..
  ..b...a..ba.cb..
  .cb..cb...b.bab.
  .bab.bab..bc.a..`, { a: "#2f5425~", b: "#3f6b2f~", c: "#54863d~" });

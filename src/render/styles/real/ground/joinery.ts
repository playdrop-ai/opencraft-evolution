/**
 * Furniture put together as a joiner would do it: the chest, the bench with its tools and the bookshelf, cut in relief (`relief.ts`).
 *
 * Each has timbers that carry it, set flush with the sides of its block, and thinner boards let into them. What hangs, holds or turns is there as a body of its own: straps
 * that go round the lid, a hasp over a lock with a keyway, a saw on its board, books of all sizes. A board is always one board of the photo, laid along its own grain.
 * All measures are sixteenths of a block from the middle of the side.
 */
import { Fn, If, abs, clamp, dot, float, floor, fract, length, max, min, mix, normalize, select, sign, smoothstep, step, vec2, vec3, vec4, type N } from "../tsl";
import { BACK, FLANK, TOP, arris, board, brass, cover, handled, iron, joint, pieceOf, plate, raised, reach, relief, rounded, steel, stock, without, workpiece } from "./relief";
import { hills } from "./shape";

/** What is not there at all. */
const NONE = 99;

// ---- chest

/** Where the lid meets the box, how far the straps are from the middle, half the width of a panel. */
const SEAM = 64 / 7 - 7, STRAP = 3.35, PANEL = 5.4;
/** The keyway: a round hole and a slot under it that gets a little wider. */
const keyway = (q: N): N => min(length(q.sub(vec2(0, 1.9))).sub(0.25), max(abs(q.x).sub(float(1.9).sub(q.y).mul(0.09).add(0.1)), abs(q.y.sub(1.52)).sub(0.42)));

export const chestBox = relief("chestBox", (p, s) => {
  const z = p.z.toVar(), a = abs(p.xy).toVar(), wall = s.x.lessThan(FLANK + 0.5).toVar(), flank = wall.and(s.x.greaterThan(FLANK - 0.5)).toVar(), lid = p.y.greaterThan(SEAM).toVar(), off = abs(p.y.sub(SEAM)).toVar();
  // Timbers all round, and a gap between lid and box that goes in deeper than any board.
  const panel = select(wall, select(lid, plate(p.xy.sub(vec2(0, 4.55)), PANEL, 1.15, 0.2), plate(p.xy.sub(vec2(0, -2.35)), PANEL, 3.25, 0.2)), plate(p.xy, PANEL, PANEL, 0.2)).toVar();
  const slot = select(wall, max(off.sub(0.1), float(-1.2).sub(z)), float(NONE)).toVar(), timber = without(raised(panel.negate(), z, -0.2, 0.14), slot);
  const across = select(wall, select(lid, joint(p.y.sub(3.4), 2.3), joint(p.y.add(5.6), 6.5 / 3)), joint(p.y.add(PANEL), 2.7)), planks = without(min(raised(float(0.06).sub(across), z, -0.72, 0.16), z.add(1.06)), slot);
  // Iron: a cap on every corner, and either straps with a few rivets or a ring to carry it by.
  const metal = min(raised(plate(a.sub(7), 1.55, 1.55, 0.5), z, -0.07, 0.09), length(vec3(a.sub(6.2), z.add(0.46))).sub(0.46)).toVar(), latch = float(NONE).toVar();
  If(flank, () => {
    const q = p.xy.sub(vec2(0, -1.25)).toVar(), x = abs(q.x).sub(1.75).toVar(), ring = select(q.y.greaterThan(0), length(vec2(x, q.y)), abs(length(q).sub(1.75)));
    metal.assign(min(metal, min(length(vec2(ring, z.add(0.34))).sub(0.25), raised(plate(vec2(x, q.y.sub(0.1)), 0.52, 0.66, 0.24), z, -0.5, 0.1))));
  }).Else(() => {
    const x = abs(a.x.sub(STRAP)).toVar(), row = select(wall, min(abs(off.sub(1.2)), min(abs(abs(p.y.add(4)).sub(1.9)), abs(p.y.sub(5.95)))), abs(abs(a.y.sub(3.55)).sub(2.35)));
    metal.assign(min(metal, min(raised(x.sub(0.68), z, -0.07, 0.09), length(vec3(a.x.sub(STRAP), row, z.add(0.46))).sub(0.46))));
  });
  metal.assign(without(metal, slot));
  // Behind, the straps end in hinges.
  If(s.x.greaterThan(BACK - 0.5).and(s.x.lessThan(BACK + 0.5)), () => { metal.assign(min(metal, max(length(vec2(off, z.add(0.34))).sub(0.34), abs(a.x.sub(STRAP)).sub(0.66)))); });
  // Before the front: a plate on the box, the hasp of the lid over it on its own hinge, and the round lock with its keyway.
  If(s.x.lessThan(0.5), () => {
    const q = p.xy.toVar(), body = min(raised(plate(q.sub(vec2(0, 2)), 0.96, 1.96, 0.4), z, 0.36, 0.1), raised(plate(q.sub(vec2(0, 2.1)), 0.66, 1.5, 0.5), z, 0.78, 0.14)), round = min(max(length(vec2(q.y.sub(3.45), z.sub(0.44))).sub(0.46), a.x.sub(0.9)), raised(length(q.sub(vec2(0, 1.7))).sub(0.6), z, 0.98, 0.16));
    latch.assign(without(min(body, round), max(keyway(q), float(0.12).sub(z))));
  });
  return vec4(timber, planks, metal, latch);
}, 24);

export const chest: N = workpiece("craftChest", 7, [1, 0, 4], (v, o) => {
  const front = v.kind.lessThan(0.5).toVar(), wall = v.kind.lessThan(FLANK + 0.5).toVar(), { p, d, least } = reach(chestBox, v, o, vec4(v.kind, select(front, float(1), float(0)), 0, v.px)), a = abs(p.xy).toVar();
  If(v.at.z.lessThan(0.01), () => { rounded(o, v.at, 7, 0.32); });
  const worn = arris(o.out).mul(v.near).toVar();
  If(d.w.lessThanEqual(least), () => {
    brass(v, o, p, worn); const deep = smoothstep(0.05, -0.02, keyway(p.xy)).mul(smoothstep(0.92, 0.45, p.z)).toVar(); cover(o, vec3(0.012, 0.009, 0.007), deep.mul(0.95)); o.metal.mulAssign(deep.oneMinus()); o.rough.assign(mix(o.rough, float(0.8), deep));
  }).ElseIf(d.z.lessThanEqual(least), () => { iron(v, o, p, worn.mul(0.85)); }).ElseIf(d.x.lessThanEqual(least), () => {
    // Posts run through and rails stand between them. On the lid the two long rails run through.
    const post = select(wall, a.x.greaterThan(PANEL), a.y.lessThan(PANEL)).toVar(), lid = p.y.greaterThan(SEAM).toVar();
    const low = select(wall, select(p.y.lessThan(-5), float(-7), select(lid.not(), float(0.7), select(p.y.lessThan(4.5), float(2.1), float(5.6)))), select(p.y.lessThan(0), float(-7), float(PANEL))).toVar();
    const r = pieceOf(v.one, select(post, step(0, p.x).add(select(lid.and(wall), float(2), float(0))), low.add(11)).add(v.kind.mul(17))).toVar();
    board(v, o, "walnut", select(post, p.y, p.x), select(post, a.x.sub(PANEL).div(1.6), p.y.sub(low).div(1.6)), select(post, float(1), float(0)), r); handled(v, o, p, 0.42);
    // The joint where one timber ends at the other.
    const butt = smoothstep(v.px.mul(0.6).add(0.1), 0.02, select(wall, abs(a.x.sub(PANEL)), abs(a.y.sub(PANEL)))).mul(select(wall, float(post.not()), float(post))).mul(v.near); o.tone.mulAssign(butt.mul(-0.55).add(1));
  }).Else(() => {
    const lid = wall.and(p.y.greaterThan(SEAM)).toVar(), k = select(wall, select(lid, p.y.sub(3.4).div(2.3), p.y.add(5.6).div(6.5 / 3)), p.y.add(PANEL).div(2.7)).toVar();
    board(v, o, "plank", p.x, fract(k), float(0), pieceOf(v.one, floor(k).add(select(lid, float(5), float(0))).add(v.kind.mul(13)).add(40))); handled(v, o, p, 0.3);
  });
});

// ---- bench

/** Half the width between the legs, and how deep the boards behind the tools are. */
const LEGS = 5.7, HUNG = -2.1;
/** The saw: its blade with teeth below, and its handle with room for a hand. `fine`: 1 while its teeth can be seen. */
const blade = (q: N, fine: N): N => max(max(float(-1.5).sub(q.y).add(abs(fract(q.x.mul(1.55)).sub(0.5)).mul(0.4).mul(fine)), q.y.sub(q.x.add(5.2).mul(0.28)).sub(0.35).mul(0.963)), abs(q.x.add(1.4)).sub(3.85));
const grip = (q: N): N => without(plate(q.sub(vec2(3.5, 0.55)), 1.72, 2, 0.9), plate(q.sub(vec2(3.62, 0.5)), 0.66, 1.05, 0.6));

export const benchBox = relief("benchBox", (p, s) => {
  const z = p.z.toVar(), q = p.xy.toVar(), a = abs(q).toVar(), timber = float(NONE).toVar(), boards = float(NONE).toVar(), blades = float(NONE).toVar(), handles = float(NONE).toVar();
  If(s.x.greaterThan(TOP - 0.5), () => {
    // Nine fields to lay things out on, let into a frame.
    timber.assign(raised(plate(q, 6.5, 6.5, 0.12).negate(), z, 0, 0.14)); const g = joint(q.add(6.5), 13 / 3); boards.assign(min(raised(float(0.1).sub(min(g.x, g.y)), z, -0.14, 0.16), z.add(0.7)));
  }).Else(() => {
    // A thick top, two legs, an apron under the top and a rail near the floor. Below that rail one looks in under the bench, as far as the floor it stands on.
    timber.assign(min(min(raised(float(5.5).sub(p.y), z, 0, 0.18), raised(float(LEGS).sub(a.x), z, -0.3, 0.2)), min(raised(float(4.2).sub(p.y), z, -0.8, 0.12), raised(abs(p.y.add(5.45)).sub(0.85), z, -0.62, 0.16))));
    boards.assign(min(min(raised(float(0.05).sub(joint(p.x.add(LEGS), 1.9)), z, HUNG, 0.14), z.add(2.5)).max(float(-5.5).sub(p.y)), min(z.add(4.6), p.y.add(8))));
    If(s.x.greaterThan(FLANK - 0.5), () => {
      blades.assign(raised(blade(q, smoothstep(0.4, 0.15, s.w)), z, HUNG + 0.26, 0.04)); handles.assign(raised(grip(q), z, HUNG + 1.1, 0.32));
    }).Else(() => {
      // A square with its two arms, and a hammer: a round shaft through a head with one blunt and one thin end.
      const h = q.sub(vec2(2.9, 2.35)).toVar(), arms = min(plate(q.sub(vec2(-4.2, -0.35)), 0.62, 3.85, 0.05), plate(q.sub(vec2(-2.3, 2.88)), 2.5, 0.62, 0.05)), head = max(abs(h.x).sub(2), abs(h.y).sub(float(0.8).sub(max(h.x.negate().sub(0.4), 0).mul(0.34)))).mul(0.94);
      blades.assign(min(raised(arms, z, HUNG + 0.26, 0.04), raised(head, z, HUNG + 1.4, 0.14)));
      handles.assign(max(length(vec2(h.x, z.sub(HUNG + 0.6))).sub(smoothstep(1, -3.5, p.y).mul(0.12).add(0.4)), abs(p.y.add(0.8)).sub(3.35)));
    });
  });
  return vec4(timber, boards, blades, handles);
}, 24);

export const bench: N = workpiece("craftBench", 8, null, (v, o) => {
  const level = v.kind.greaterThan(TOP - 0.5).toVar(), flank = v.kind.greaterThan(FLANK - 0.5).toVar(), { p, d, least } = reach(benchBox, v, o, vec4(v.kind, 0, 0, v.px)), a = abs(p.xy).toVar(), worn = arris(o.out).mul(v.near).toVar();
  If(d.z.lessThanEqual(least), () => {
    const head = flank.not().and(p.x.greaterThan(0.5)).toVar(), upright = p.x.lessThan(-3.58).and(p.y.lessThan(2.26)).toVar(); steel(v, o, p, select(flank.or(upright.not()), p.xy, p.yx), worn);
    // The hammer was forged, and only its two faces are ground.
    If(head, () => { const face = smoothstep(1.35, 1.6, abs(p.x.sub(2.9))).toVar(); o.over.xyz.mulAssign(mix(vec3(0.4, 0.39, 0.4), vec3(1), max(face, worn.mul(0.7)))); o.rough.addAssign(face.oneMinus().mul(0.14)); });
    // Inches along the outer edges of the square: every other line is a short one.
    const run = select(upright, p.y, p.x).toVar(), rim = select(upright, p.x.add(4.82), float(3.5).sub(p.y)), mark = smoothstep(0.09, 0.04, abs(fract(run.mul(2)).sub(0.5)).mul(0.5)).mul(smoothstep(select(fract(run).lessThan(0.5), float(0.7), float(0.4)), 0.3, rim)).mul(smoothstep(0.28, 0.12, v.px));
    cover(o, vec3(0.03, 0.026, 0.022), mark.mul(select(flank.or(head), float(0), float(0.8)))); If(flank, () => { o.over.xyz.mulAssign(smoothstep(-1.45, -0.9, p.y).mul(0.25).add(0.8)); });
  }).ElseIf(d.w.lessThanEqual(least), () => {
    // Handles: oiled wood, worn pale where the hand is. Brass nuts hold the blade of the saw.
    board(v, o, "plank", p.y, fract(p.x.mul(0.3).add(0.4)), float(1), pieceOf(v.one, v.kind.add(70))); handled(v, o, p, 0.5); cover(o, vec3(0.3, 0.105, 0.04), 0.45); o.rough.assign(0.4);
    const nut = min(length(p.xy.sub(vec2(2.28, 1.6))), length(p.xy.sub(vec2(2.28, -0.4)))), bolt = smoothstep(0.28, 0.2, nut).mul(select(flank, float(1), float(0))).toVar(); cover(o, vec3(0.74, 0.45, 0.15), bolt); o.metal.assign(bolt.mul(0.9)); o.rough.assign(mix(o.rough, float(0.28), bolt));
  }).ElseIf(level, () => {
    const frame = d.x.lessThanEqual(least).toVar(), wide = a.x.greaterThan(a.y).toVar(), cell = floor(p.xy.add(6.5).div(13 / 3)).toVar(), k = fract(p.xy.add(6.5).div(13 / 3)).toVar(), turn = select(frame, float(wide), fract(cell.x.add(cell.y).mul(0.5)).mul(2).add(0.01).floor()).toVar();
    const r = pieceOf(v.one, select(frame, select(wide, step(0, p.x), step(0, p.y).add(2)), cell.x.mul(3).add(cell.y).add(5)).add(v.kind.mul(19)));
    board(v, o, "maple", select(turn.greaterThan(0.5), p.y, p.x), select(frame, max(a.x, a.y).sub(6.5).div(1.5), select(turn.greaterThan(0.5), k.x, k.y)), turn, r); handled(v, o, p, 0.4);
    // The frame is darker and mitred. The middle of the bench is where all the work is done: pale, and scored by knives.
    const mitre = smoothstep(v.px.mul(0.7).add(0.1), 0.02, abs(a.x.sub(a.y)).mul(0.707)).mul(v.near), used = smoothstep(6.5, 1.5, length(p.xy)).toVar();
    const one = hills(vec3(dot(p.xy, vec2(0.81, 0.59)).mul(0.5), dot(p.xy, vec2(-0.59, 0.81)).mul(7), 5.3).add(v.one.mul(31)).add(4096)).w, two = hills(vec3(dot(p.xy, vec2(0.36, -0.93)).mul(0.6), dot(p.xy, vec2(0.93, 0.36)).mul(8), 9.7).add(v.one.mul(47)).add(4096)).w;
    const cuts = smoothstep(0.76, 0.86, max(one, two)).mul(used).mul(smoothstep(0.35, 0.12, v.px)).toVar(); o.tone.mulAssign(select(frame, mitre.mul(-0.5).add(0.62), used.mul(0.16).add(0.92).mul(cuts.mul(-0.38).add(1)))); o.rough.subAssign(select(frame, float(0), used.mul(0.14)));
  }).ElseIf(d.x.lessThanEqual(least), () => {
    const top = p.y.greaterThan(5.4).toVar(), leg = top.not().and(a.x.greaterThan(LEGS - 0.04)).toVar(), low = select(top, float(5.4), select(p.y.greaterThan(0), float(3.9), float(-6.35))).toVar(), r = pieceOf(v.one, select(leg, step(0, p.x), low.add(9)).add(v.kind.mul(7)).add(30)).toVar();
    board(v, o, "plank", select(leg, p.y, p.x), select(leg, a.x.sub(LEGS).div(2.3), p.y.sub(low).div(select(top, float(2.6), float(1.8)))), select(leg, float(1), float(0)), r); handled(v, o, p, 0.42); o.tone.mulAssign(select(top, float(1.12), select(leg, float(0.9), float(0.74))));
    // Rail and apron go through the legs, and a peg holds each of them.
    const peg = length(vec2(a.x.sub(6.85), min(abs(p.y.add(5.45)), abs(p.y.sub(4.55))))).toVar(), there = float(leg).mul(smoothstep(0.4, 0.15, v.px)).toVar(); o.tone.mulAssign(smoothstep(0.1, 0.03, abs(peg.sub(0.34))).mul(there).mul(-0.6).add(1)); cover(o, vec3(0.33, 0.2, 0.105), smoothstep(0.32, 0.26, peg).mul(there).mul(0.6));
  }).Else(() => {
    const k = p.x.add(LEGS).div(1.9).toVar(); board(v, o, "walnut", p.y.sub(p.z), fract(k), float(1), pieceOf(v.one, floor(k).add(v.kind.mul(11)).add(50))); handled(v, o, p, 0.25); o.tone.mulAssign(select(p.y.lessThan(-6.25), float(0.45), float(1.35)));
  });
});

// ---- bookshelf

/** Half the room between the stiles, how thick a book is on average, how many stand in a row, and the floor of each row from the middle of the block. */
const ROOM = 7.15, THICK = 1.43, BOOKS = 10, FLOORS = [-6.85, 0.55] as const;
/** Three numbers of a book. */
const traits = (i: N, s: N): N => fract(vec3(0.618034, 0.754878, 0.56984).mul(i.add(1)).add(vec3(3.7, 5.3, 9.1).mul(s)));
/** Book number `i` of the row `s`: its middle, half its thickness, how high it is, and where its back stands. Here and there one is missing. */
const bookAt: N = Fn(([i, s]: [N, N]) => {
  const edge = (k: N): N => k.mul(THICK).sub(ROOM).add(fract(k.mul(0.754878).add(s.mul(7.31))).sub(0.5).mul(0.64).mul(select(k.greaterThan(0.5).and(k.lessThan(BOOKS - 0.5)), float(1), float(0))));
  const from = edge(i).toVar(), to = edge(i.add(1)).toVar(), r = traits(i, s).toVar(); return vec4(from.add(to).mul(0.5), to.sub(from).mul(0.5), select(r.z.lessThan(0.07), float(-1), r.x.mul(1.4).add(4.4)), r.y.mul(-1.2).sub(0.7));
}).setLayout({ name: "shelfBook", type: "vec4", inputs: [{ name: "i", type: "float" }, { name: "s", type: "float" }] });
const bookOff = (b: N, x: N, up: N, z: N): N => raised(max(abs(x.sub(b.x)).sub(b.y).add(0.04), up.sub(b.z)), z, b.w, min(b.y.mul(0.7), 0.36));
/** The book at a place and the one nearest to it. */
function twoBooks(x: N, s: N): { i: N; j: N; a: N; b: N } { const i = clamp(floor(x.add(ROOM).div(THICK)), 0, BOOKS - 1).toVar(), a = bookAt(i, s).toVar(), j = clamp(i.add(select(x.greaterThan(a.x), float(1), float(-1))), 0, BOOKS - 1).toVar(); return { i, j, a, b: bookAt(j, s).toVar() }; }
const rowOf = (y: N, seed: N): { up: N; s: N } => { const high = y.greaterThan(0).toVar(); return { up: y.sub(select(high, float(FLOORS[1]), float(FLOORS[0]))).toVar(), s: seed.add(select(high, float(0.37), float(0))).toVar() }; };

export const shelfBox = relief("shelfBox", (p, s) => {
  const { up, s: seed } = rowOf(p.y, s.z), { a, b } = twoBooks(p.x, seed);
  // Of all other books one only knows that they stand beyond these two, no nearer to the eye than any book and no higher.
  const others = max(max(p.z.add(0.7), up.sub(5.8)), min(abs(p.x.sub(a.x)).add(a.y), b.y.mul(2).sub(0.35)));
  return vec4(raised(plate(vec2(p.x, abs(p.y).sub(3.7)), ROOM, 3.15, 0.06).negate(), p.z, 0, 0.14), min(min(bookOff(a, p.x, up, p.z), bookOff(b, p.x, up, p.z)), others), NONE, p.z.add(5));
}, 26);

/** Its sides only. Above and below it is a plain box of boards. */
export const bookshelf: N = workpiece("craftShelf", 8, null, (v, o) => {
  const seed = fract(v.one.x.add(v.kind.mul(0.29)).add(v.hand.mul(0.17))).toVar(), { p, d, least } = reach(shelfBox, v, o, vec4(v.kind, 0, seed, v.px));
  If(d.x.lessThanEqual(least), () => {
    const stile = abs(p.x).greaterThan(ROOM - 0.02).toVar(), low = select(p.y.lessThan(-4), float(-8), select(p.y.lessThan(4), float(-0.55), float(6.85))).toVar(), r = pieceOf(v.one, select(stile, step(0, p.x), low.add(12)).add(v.kind.mul(7)));
    board(v, o, "plank", select(stile, p.y, p.x), select(stile, abs(p.x).sub(ROOM).div(0.85), p.y.sub(low).div(1.12)), select(stile, float(1), float(0)), r); handled(v, o, p, 0.42); o.tone.mulAssign(0.86);
  }).ElseIf(d.w.lessThanEqual(least), () => { board(v, o, "walnut", p.x, fract(p.y.mul(0.41)), float(0), pieceOf(v.one, floor(p.y.mul(0.41)).add(20))); handled(v, o, p, 0); o.tone.mulAssign(0.5); }).Else(() => {
    const { up, s } = rowOf(p.y, seed), { i, j, a, b } = twoBooks(p.x, s), first = bookOff(a, p.x, up, p.z).lessThanEqual(bookOff(b, p.x, up, p.z)).toVar(), book = select(first, a, b).toVar(), r = traits(select(first, i, j), s).toVar(), k = p.x.sub(book.x).div(book.y).toVar(), h = up.div(book.z).toVar();
    const c = fract(r.x.mul(5.3).add(r.y.mul(3.1))).toVar(), dye = select(c.lessThan(0.22), vec3(0.17, 0.022, 0.018), select(c.lessThan(0.4), vec3(0.028, 0.062, 0.036), select(c.lessThan(0.58), vec3(0.028, 0.044, 0.1), select(c.lessThan(0.76), vec3(0.155, 0.084, 0.038), select(c.lessThan(0.88), vec3(0.055, 0.036, 0.026), vec3(0.34, 0.27, 0.165)))))).toVar();
    const fine = smoothstep(0.35, 0.14, v.px).toVar(), rubbed = arris(o.out).mul(fine), hide = hills(p.mul(2.3).add(r.mul(61)).add(4096)).w;
    o.matter.assign(stock("leather")); o.lay.assign(p.xy.mul(v.ways).div(16).add(r.xy)); o.tone.assign(1); o.over.assign(vec4(mix(dye, dye.mul(1.6).add(vec3(0.05, 0.035, 0.02)), rubbed.mul(0.5)).mul(hide.mul(0.5).add(0.76)), 0.82)); o.rough.assign(hide.mul(0.14).add(0.4));
    // Cords under the leather stand out as four bands. Dear books have lines of gold beside them and a title between the upper two.
    const band = min(min(abs(h.sub(0.17)), abs(h.sub(0.36))), min(abs(h.sub(0.62)), abs(h.sub(0.82)))).mul(book.z).toVar(), side = sign(h.sub(select(h.lessThan(0.265), float(0.17), select(h.lessThan(0.49), float(0.36), select(h.lessThan(0.72), float(0.62), float(0.82)))))), back = smoothstep(0.75, 0.95, o.out.z.add(abs(o.out.x))).mul(fine).toVar();
    o.out.assign(normalize(o.out.add(vec3(0, side.mul(smoothstep(0.03, 0.1, band)).mul(smoothstep(0.24, 0.13, band)).mul(back).mul(0.75), 0))));
    const dear = step(0.4, r.z).mul(back).toVar(), title = smoothstep(0.02, 0.035, h.sub(0.655)).mul(smoothstep(0.02, 0.035, float(0.785).sub(h))).mul(step(0.62, r.z)).mul(back).toVar(), line = smoothstep(0.42, 0.3, abs(fract(h.sub(0.655).mul(15.4)).sub(0.5)).mul(2)).mul(smoothstep(0.62, 0.5, abs(k).add(fract(floor(h.mul(15.4)).mul(0.618)).mul(0.25)))).mul(title);
    cover(o, mix(vec3(0.09, 0.014, 0.012), vec3(0.016, 0.015, 0.014), step(0.8, r.y)), title.mul(0.8)); const gold = max(smoothstep(0.075, 0.03, abs(band.sub(0.3))).mul(dear), line).toVar(); cover(o, vec3(0.62, 0.42, 0.14), gold.mul(0.85)); o.metal.assign(gold.mul(0.85)); o.rough.assign(mix(o.rough, float(0.32), gold));
    // From above one sees the edges of the pages between the two covers.
    const paper = smoothstep(0.55, 0.8, o.out.y).mul(smoothstep(-0.12, -0.24, p.z.sub(book.w))).mul(smoothstep(0.86, 0.76, abs(k))).toVar(); cover(o, vec3(0.5, 0.42, 0.29).mul(fract(k.mul(6.5)).mul(0.3).add(0.72)), paper.mul(0.95)); o.rough.assign(mix(o.rough, float(0.9), paper));
  });
});

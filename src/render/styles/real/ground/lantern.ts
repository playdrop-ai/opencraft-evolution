/**
 * The lantern: a case of folded bronze with four panes set back into it, and behind them a room with a burner and a flame. The model only has three plain boxes.
 * Within them stand a foot and a brim with rounded edges and the posts between them a little further in, a vented collar under a hipped cap, and a ring, or a chain where
 * it hangs (`carve.ts`). The ray of the eye goes on through a pane until it meets the far frame, the floor, the lid or the burner. The flame stands free in the middle
 * of that room. Walk around it and it moves before the bars behind it, as things in a room do.
 */
import { If, abs, clamp, dot, float, fract, length, max, min, mix, mod, normalize, select, sign, sin, smoothstep, sqrt, vec2, vec3, vec4, type N } from "../tsl";
import { MISSED, housed, slab, square, tracer } from "./carve";
import type { Dress, Where } from "./motifs";
import { hills } from "./shape";
import { OWN, ask, fixture } from "./sheet";

/** All in sixteenths of a block from the middle of the glass body. `WIDE`, `HIGH`: half the opening of a pane. `POST`: how far the posts stand from the middle. `SET`: how deep the glass lies behind them. `ROOM`: half the room. */
const WIDE = 2.3, HIGH = 2.72, POST = 2.76, SET = 0.4, ROOM = 2.5, FLOOR = -3.05, LID = 2.95;
/** Two wires guard each pane this far above and below its middle. */
const WIRE = 0.98, THICK = 0.105;
/** The burner: a brass cup and the foot and height of the flame on it. */
const CUP = 0.95, CUP_TOP = -2.15, FOOT = -1.75, TALL = 2.9;
/** Slots of the collar: how high they are. */
const VENT = 3.83;
const BRONZE = [0.3, 0.145, 0.045] as const, BRASS = [0.72, 0.43, 0.16] as const, WARM = [1, 0.36, 0.06] as const;

/** The case from the middle of its body. `s.x`: 1 when it hangs. */
const frame: N = tracer("lanternCase", (p, s) => {
  const y = p.y.toVar(), across = (half: N | number, round: number): N => square(p.xz, half, round), widest = max(abs(p.x), abs(p.z));
  const body = min(slab(across(POST, 0.3), y, -3.4, 3.4, 0.1), min(slab(across(2.98, 0.42), y, -3.49, -2.98, 0.17), slab(across(2.98, 0.42), y, 2.94, 3.44, 0.19)));
  // A hipped cap: four flat sides that lean to a small knob, with a wide eave over the collar.
  const collar = slab(across(1.55, 0.3), y, 3.3, 4.3, 0.06), cap = max(max(widest.sub(float(1.96).sub(y.sub(4.16).mul(1.05))).mul(0.69), float(4.12).sub(y)), y.sub(5.3)), knob = length(vec3(p.x, y.sub(5.28).mul(1.5), p.z)).sub(0.62).mul(0.7);
  // Standing it has a ring to carry it by. Hanging, links go up to what it hangs from, every other one turned.
  const loop = length(vec2(length(vec2(p.x, y.sub(6.38))).sub(0.72), p.z)).sub(0.19);
  const link = (q: N, from: number): N => { const v = mod(y.sub(from), 2.5).sub(1.25); return length(vec2(length(vec2(q.x, max(abs(v).sub(0.36), 0))).sub(0.42), q.z)).sub(0.15); };
  // The ceiling is 10.5 above the middle, and no link is drawn beyond it.
  const chain = max(min(link(p.xyz, 5.45), link(p.zyx, 6.7)), max(float(5.45).sub(y), y.sub(10.5)));
  return min(min(body, min(collar, cap)), min(knob, select(s.x.greaterThan(0.5), chain, loop)));
}, 14, 0.9);

/** The last four numbers it returns: how much of a metal the place is, how rough, and how dark the photo under it. */
const lamp: N = fixture("lanternLamp", ({ part: part0, face, own: own0, look: go, f, k }, d) => {
  const { part, own } = housed(part0, face, own0), lit = k.z, burning = k.w, time = k.y, from = part.mul(16).sub(vec3(8, float(3.5).add(float(f).mul(2)), 8)).toVar();
  const met = frame(from, go, vec4(float(f), 0, 0, 0)).toVar(), p = from.add(go.mul(min(met.w, 20))).toVar(), N0 = met.xyz.toVar(), wall = abs(N0.y).lessThan(0.6).toVar(), east = abs(N0.x).greaterThan(abs(N0.z)).toVar(), side = select(east, p.z, p.x).toVar();
  const feather = clamp(k.x.mul(0.56), 0.03, 0.3).toVar(), stroke = (signed: N): N => smoothstep(feather, feather.negate(), signed);
  const body = wall.and(abs(p.y).lessThan(2.93)).toVar(), edge = max(abs(side).sub(WIDE), abs(p.y).sub(HIGH)).toVar(), pane = stroke(edge).mul(float(body)).toVar();
  // The case: a bead about each opening, rivets in its corners, and slots under the cap that let the heat out.
  const lip = stroke(abs(edge.sub(0.12)).sub(0.1)).mul(float(body)).toVar(), rivet = stroke(length(vec2(abs(side).sub(2.55), abs(p.y).sub(2.5))).sub(0.12)).mul(float(body)).toVar();
  const slots = stroke(max(abs(fract(side.mul(1.21)).sub(0.5)).sub(0.24), abs(p.y.sub(VENT)).sub(0.22))).mul(float(wall)).toVar(), beat = hills(p.mul(1.7).add(own.mul(3.7)).add(4096)).toVar();
  // Hands have rubbed the outer edges bright. What lies deeper has gone brown, and soot darkens the cap above its slots.
  const rubbed = smoothstep(0.75, 0.5, max(max(abs(N0.x), abs(N0.y)), abs(N0.z)).sub(0.25)).mul(beat.w.mul(0.7).add(0.35)), ringed = smoothstep(5.5, 5.75, p.y), worn = clamp(max(max(lip.mul(0.75), rivet), max(rubbed, ringed.mul(beat.w.mul(0.5).add(0.15)))), 0, 1).toVar(), sooty = smoothstep(3.9, 4.5, p.y).mul(smoothstep(5.5, 4.7, p.y)).mul(0.35), deep0 = float(body).mul(lip.oneMinus()).mul(rivet.oneMinus()).mul(0.3);
  d.under.assign(OWN); d.over.assign(vec4(mix(vec3(...BRONZE).mul(beat.w.mul(0.4).add(0.36)).mul(sooty.add(deep0).oneMinus()), vec3(...BRASS), worn).mul(slots.mul(-0.9).add(1)), 0.8)); d.more.assign(vec4(mix(float(0.62), float(0.88), worn), mix(float(0.52), float(0.3), worn), slots.mul(-0.9).add(1), 0));
  // Under the brim, over the foot and beneath the eave the case is in its own shade.
  d.open.assign(slots.mul(-0.65).add(1).mul(smoothstep(3.05, 2.4, abs(p.y)).mul(0.35).add(0.65).max(float(body.not()))).mul(smoothstep(4.2, 3.5, p.y).add(smoothstep(4.05, 4.25, p.y)).min(1).mul(0.4).add(0.6)));
  const bead = vec2(sign(side).mul(smoothstep(0.02, 0.2, abs(side).sub(WIDE + 0.05))), sign(p.y).mul(smoothstep(0.02, 0.2, abs(p.y).sub(HIGH + 0.05)))).mul(lip).mul(0.45).toVar(), along0 = select(east, vec3(0, 0, 1), vec3(1, 0, 0)).toVar(), look = N0.add(along0.mul(bead.x)).add(vec3(0, bead.y, 0)).sub(beat.xyz.mul(0.1)).toVar();
  // A little of the light spills over the bead and out onto the foot, and the slots show the heat within.
  const sill = smoothstep(-2.94, -3.0, p.y).mul(smoothstep(0.5, 0.9, N0.y)).mul(0.16);
  d.glow.assign(vec3(...WARM).mul(slots.mul(0.42).add(smoothstep(0.26, 0, edge).mul(float(body)).mul(0.09)).add(sill)).mul(lit).mul(burning));
  If(pane.greaterThan(0.001), () => {
    const safe = (v: N): N => select(abs(v).lessThan(1e-3), float(1e-3), v), into = max(abs(select(east, go.x, go.z)), 0.06).toVar(), along = select(east, go.z, go.x).toVar();
    const phase = time.mul(5.3).add(own.x.mul(4.12)).add(own.z.mul(8.3)).toVar(), draft = vec2(sin(phase).add(sin(phase.mul(2.31)).mul(0.6)), sin(phase.mul(0.83).add(2)).add(sin(phase.mul(1.79)).mul(0.6))).mul(0.13).toVar();
    const breath = sin(phase.mul(1.37)).mul(0.05).add(sin(phase.mul(3.1)).mul(0.035)).add(1).toVar();
    // The inner side of the opening, before the glass.
    const deep = float(SET).div(into).toVar(), set = max(abs(side.add(along.mul(deep))).sub(WIDE), abs(p.y.add(go.y.mul(deep))).sub(HIGH)).toVar(), reveal = smoothstep(-0.04, 0.04, set).toVar();
    // Through the room to its far side.
    const tx = select(go.x.greaterThan(0), float(ROOM), float(-ROOM)).sub(p.x).div(safe(go.x)).toVar(), tz = select(go.z.greaterThan(0), float(ROOM), float(-ROOM)).sub(p.z).div(safe(go.z)).toVar(), ty = select(go.y.greaterThan(0), float(LID), float(FLOOR)).sub(p.y).div(safe(go.y)).toVar();
    const tw = min(select(tx.greaterThan(0), tx, float(99)), select(tz.greaterThan(0), tz, float(99))).toVar(), end = min(tw, ty).toVar(), hit = p.add(go.mul(end)).toVar(), upright = tw.lessThan(ty).toVar();
    const a = max(dot(go.xz, go.xz), 0.05).toVar(), b = dot(p.xz, go.xz).toVar(), under = b.mul(b).sub(a.mul(dot(p.xz, p.xz).sub(CUP * CUP))).toVar(), round = b.negate().sub(sqrt(max(under, 0))).div(a).toVar(), top = float(CUP_TOP).sub(p.y).div(safe(go.y)).toVar();
    const cup = select(p.y.greaterThan(CUP_TOP), max(round, top), round).toVar(), at = p.add(go.mul(cup)).toVar(), onCup = under.greaterThan(0).and(cup.greaterThan(0)).and(length(at.xz).lessThan(CUP + 0.01)).and(at.y.lessThan(CUP_TOP + 0.01)).and(cup.lessThan(end)).toVar();
    end.assign(select(onCup, cup, end)); hit.assign(select(onCup, at, hit));
    // On the far walls there are posts, rails and wires with dark panes between them.
    const nearer = tx.lessThan(tz).and(tx.greaterThan(0)).toVar(), across = select(nearer, hit.z, hit.x).toVar(), bars = max(smoothstep(2, 2.12, abs(across)), max(smoothstep(2.36, 2.5, abs(hit.y)), smoothstep(THICK + 0.05, THICK - 0.03, abs(abs(hit.y).sub(WIRE))))).toVar();
    // All that metal is lit by the flame, and only where it looks at it: the top of the cup and not its sides, the middle of the floor more than its corners.
    const onTop = p.y.greaterThan(CUP_TOP).and(top.greaterThan(round)), out = select(onCup, select(onTop, vec3(0, 1, 0), vec3(at.x, 0, at.z).div(CUP)), select(upright, select(nearer, vec3(sign(go.x).negate(), 0, 0), vec3(0, 0, sign(go.z).negate())), vec3(0, sign(go.y).negate(), 0)));
    const metal = select(onCup.or(upright.not()), float(1), bars).toVar(), flameAt = vec3(0, FOOT + 1.1, 0), way = flameAt.sub(hit).toVar(), faces = max(dot(normalize(way), out).mul(0.85).add(0.15), 0.05), near = float(2.1).div(dot(way, way).mul(0.42).add(1)).mul(faces).toVar();
    const inner = select(onCup, vec3(0.62, 0.34, 0.1), vec3(...BRONZE)).toVar(), light = vec3(...WARM).mul(inner).mul(near).mul(metal).mul(1.9).toVar();
    // The flame by the nearest the ray comes to its middle: how thick the gas is there, and how far up.
    const t = b.negate().div(a).toVar(), h = p.y.add(go.y.mul(t)).sub(FOOT).div(breath.mul(TALL)).toVar(), up = clamp(h, 0, 1).toVar(), off = length(p.xz.add(go.xz.mul(t)).sub(draft.mul(up.mul(up)).mul(3))).toVar();
    const wide = sqrt(smoothstep(-0.05, 0.3, h)).mul(up.oneMinus().max(0).pow(0.85)).mul(0.86).add(0.012).toVar(), thick = sqrt(max(off.div(wide).pow2().oneMinus(), 0)).toVar(), seen = smoothstep(feather.mul(0.5).add(0.1), -0.06, off.sub(wide)).mul(smoothstep(-0.02, 0.06, h)).mul(smoothstep(1, 0.93, h)).mul(select(t.lessThan(end), float(1), float(0))).toVar();
    // It shines through its own thin side. About the wick, where the oil has not caught yet, it is dark and a little blue.
    const heart = thick.mul(smoothstep(0.14, 0.42, h)).mul(up.mul(-0.4).add(1)), wick = smoothstep(0.42, 0.1, length(vec2(off.mul(1.5), h.sub(0.1).mul(1.7)))).mul(0.6), gas = mix(vec3(1.25, 0.3, 0.018), vec3(3, 1.38, 0.23), heart).mul(smoothstep(-0.02, 0.26, h).mul(0.86).add(0.14)).mul(wick.oneMinus()).add(vec3(0.015, 0.05, 0.2).mul(smoothstep(0.24, 0.05, h))).mul(seen).toVar();
    // Its mirror image in the far pane, and the light that hangs in the soot on the glass before it.
    const back = select(nearer, vec2(sign(go.x).mul(ROOM * 2), 0), vec2(0, sign(go.z).mul(ROOM * 2))).toVar(), ghost = dot(back, go.xz).div(a).add(t).toVar(), twin = smoothstep(0.75, 0.1, length(p.xz.add(go.xz.mul(ghost)).sub(back))).mul(smoothstep(1.3, 0.2, abs(p.y.add(go.y.mul(ghost)).sub(FOOT + 1.2)))).mul(metal.oneMinus());
    const nearest = dot(flameAt.sub(p), go), miss = p.add(go.mul(nearest)).sub(flameAt).toVar(), haze = float(1).div(dot(miss, miss).mul(0.9).add(1)).toVar(), soot = hills(vec3(side.mul(0.9), p.y.mul(0.35), float(east).mul(7)).add(own.mul(3.7)).add(4096)).w.mul(smoothstep(-1, 2.6, p.y).mul(0.8).add(0.35)).toVar();
    const inside = light.add(gas).add(vec3(1.4, 0.55, 0.07).mul(twin).mul(0.13)).add(vec3(...WARM).mul(haze).mul(soot.mul(0.3).add(0.07))).toVar();
    inside.assign(mix(inside, vec3(...WARM).mul(vec3(...BRONZE)).mul(0.75), reveal));
    // Wires before the glass: dark against the light, with a thin bright line where they catch it.
    const wireAt = abs(p.y.add(go.y.mul(float(0.2).div(into)))).sub(WIRE).toVar(), wire = stroke(abs(wireAt).sub(THICK)).mul(reveal.oneMinus()).toVar(), solid = max(reveal, wire).toVar();
    inside.mulAssign(wire.mul(-0.93).add(1));
    // By day one sees into it as well: bronze where there is bronze, and dark air behind smoked glass.
    const seenBy = mix(mix(vec3(0.014, 0.012, 0.01), inner.mul(0.42), metal), vec3(0.32, 0.3, 0.27), soot.mul(0.1));
    d.over.assign(mix(d.over, vec4(mix(seenBy, vec3(0.5, 0.29, 0.1), solid), 1), pane)); d.more.assign(mix(d.more, vec4(solid.mul(0.8), mix(soot.mul(0.16).add(0.07), float(0.36), solid), 1, 0), pane));
    d.open.assign(mix(d.open, mix(float(0.4), float(0.75), solid), pane)); d.glow.assign(mix(d.glow, inside.mul(lit).mul(burning), pane));
    look.assign(mix(look, N0.sub(along0.mul(sign(side).mul(reveal).mul(0.35))).add(vec3(0, wireAt.mul(sign(p.y)).mul(wire).mul(5), 0)), pane));
  });
  d.lean.assign(normalize(look).sub(face.mul(0.96)));
  If(met.w.greaterThan(MISSED).or(face.dot(go).greaterThanEqual(0)), () => { d.hole.assign(1); d.glow.assign(vec3(0)); });
});

/** `hangs`: 1 under a ceiling. `lit`: 1 while it burns. */
export function lantern(w: Where, d: Dress, hangs: N, lit: N): void {
  const more = ask(lamp, w, d, lit, hangs); d.metal.assign(vec2(more.x, 1)); d.rough.assign(vec2(more.y, 1)); d.tint.mulAssign(more.z);
}

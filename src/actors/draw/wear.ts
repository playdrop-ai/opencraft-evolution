/**
 * Real look: what a held thing is made of and what it has been through. Steel is beaten, brushed along each part and scored, and wears from the dark oxide of the forge
 * to bare metal without a border. Ash has rings, pores and the dirt of hands. Hide has a grain that breaks into creases. Everything is laid out in the rest pose of
 * the thing, in metres, so it goes where the thing goes, and each grain fades by its own size on the screen.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { hash33 } from "../../render/styles/real/tsl";
import { BOARD, FOOD } from "../items/grown";
import { eaten } from "./food";
import { drawable, grain, line, lineRise } from "./grain";

const { cross, dot, float, floor, Fn, fract, If, int, mat3, max, min, mix, positionView, smoothstep, step, vec2, vec3 } = TSL as unknown as Record<string, N>;

/** The factory takes this share of every paint, as for matter that is no metal (`styles/real/objects.ts`). It is not told which matter is one. */
const FACTORY = 0.72;
/**
 * How dull steel is that a stone has been over, bare iron as it left the hammer, and the oxide of the forge. The noon sun is nearly five times what a white card needs to be white, and
 * the brush draws its light out (`brushed`). So a flat side of 0.4 to 0.5 is white paper over some twenty-five degrees each way. Below that it would flash as a whole whenever the hand
 * turns. From 0.56 on the light has a middle, and rolls off to grey on both sides of it.
 */
const DULL = { ground: 0.56, bare: 0.58, oxide: 0.63 } as const;
/** Middle line of a pick by the way out from its eye, and that of a guard: how far they bend for each metre squared. */
const PICK_BOW = 1.52, GUARD_BOW = -1.19;
/** Marks of a hammer that has planed its work: how far they lie apart across the brush and along it, in metres, the share of places that have none, and how far the walls of one lean at the most. */
const MARK = { across: 0.02, along: 0.027, none: 0.4, lean: 0.03 } as const;

export interface Held {
  /** Place in the rest pose, and how it runs over the screen. Slopes may not be asked for inside a branch. */
  at: N; dx: N; dy: N;
  /** How round the skin is there, for each metre of the thing: above 0 on an edge. */
  bow: N;
  /** 1 or 0 each. */
  iron: N; timber: N; leather: N;
  /** Which food it is, by `FOOD` in items/grown.ts. 0 is none. `kind`: which one it has the shape of. A golden apple is steel and no food, and no tool either. Wood that is a `BOARD` is no haft. */
  food?: N; kind?: N;
  color: N; rough: N; metal: N; open: N;
}
/** `slope`: how the relief rises from one point of the screen to the next, right and down, in metres of the rest pose. `along`: how the way of the brush does. 0 where nothing is brushed. */
export interface Worn { color: N; rough: N; metal: N; slope: N; along: N }
type Given = Record<"at" | "dx" | "dy" | "open" | "color" | "rough" | "slope", N>;

/** Only what is iron, wood, leather or food pays for any of this. */
export function wear(h: Held): Worn {
  const all = Fn(() => {
    const at = h.at.toVar() as N, dx = h.dx.toVar() as N, dy = h.dy.toVar() as N, bow = h.bow.toVar() as N, open = h.open.toVar() as N, iron = h.iron.toVar() as N, timber = h.timber.toVar() as N, leather = h.leather.toVar() as N;
    const color = h.color.toVar() as N, rough = h.rough.toVar() as N, metal = h.metal.toVar() as N, slope = vec2(0).toVar() as N, along = vec2(0).toVar() as N, pale = dot(color, vec3(0.3, 0.55, 0.15)).toVar() as N;
    const food = h.food?.toVar() as N | undefined, kind = h.kind?.toVar() as N | undefined, other = If(iron.greaterThan(0.5), () => { steel({ at, dx, dy, open, pale, color, rough, metal, slope, along, kind }); })
      .ElseIf(timber.greaterThan(0.5), () => { ash({ at, dx, dy, open, bow, color, rough, slope, kind }); })
      .ElseIf(leather.greaterThan(0.5), () => { hide({ at, dx, dy, open, pale, color, rough, slope }); });
    if (food) other.ElseIf(food.greaterThan(int(0)), () => { eaten(food, { at, dx, dy, color, rough, slope }); });
    return mat3(color, vec3(rough, metal, along.x), vec3(slope, along.y));
  })().toVar() as N, matter = all.element(int(1)) as N, lean = all.element(int(2)) as N;
  return { color: all.element(int(0)), rough: matter.x, metal: matter.y, slope: lean.xy, along: vec2(matter.z, lean.z) };
}

function steel({ at, dx, dy, open, pale, color, rough, metal, slope, along, kind }: Given & { pale: N; metal: N; along: N; kind?: N }): void {
  // Steel is brushed along a part. That is up the thing for a blade, a spade and all that is turned, and outward for the arms of a pick, an axe and a guard, which bend on
  // their way. Those lie close to the middle, an arm high up and a guard at its own height: the walls of a bucket do not. The plate of a hoe looks outward itself and is
  // brushed downward. A golden apple has its shoulders where a sword has its guard, and no arms. `q`: twice across the brush, then along it.
  // No side of an arm looks the way the arm runs, and all of a plate does, both down the bend and straight out: by a fifth at the most and by more than two thirds. Straight out alone the ridge
  // of a hoe, whose flanks lean 25 degrees, was half an arm.
  const out = cross(dx, dy).toVar() as N, hilt = step(0.078, at.y).mul(step(at.y, 0.125)).toVar() as N, wide = at.z.abs().toVar() as N, bend = mix(float(PICK_BOW), float(GUARD_BOW), hilt).toVar() as N, lean = bend.mul(2).mul(at.z).toVar() as N, ahead = out.z.sub(lean.mul(out.y)).toVar() as N;
  const plate = min(out.z.mul(out.z), ahead.mul(ahead).div(lean.mul(lean).add(1))).greaterThan(dot(out, out).mul(0.5)) as N, blade = hilt.greaterThan(0.5).and(wide.lessThan(0.0415)).and(at.y.greaterThan(0.1015)) as N;
  const arm = wide.greaterThan(mix(float(0.0545), float(0.0235), hilt)).and(at.x.abs().lessThan(0.03)).and(hilt.greaterThan(0.5).or(at.y.greaterThan(0.3))).and(blade.not()).and(plate.not()).select(kind ? kind.greaterThan(int(FOOD.root)).select(float(1), float(0)) : float(1), float(0)).toVar() as N;
  const laid = (p: N, up: N): N => vec3(p.x, mix(p.z, up, arm), mix(p.y, p.z, arm)).toVar() as N;
  const q = laid(at, at.y.add(bend.mul(at.z).mul(at.z))), qx = laid(dx, dx.y.add(lean.mul(dx.z))), qy = laid(dy, dy.y.add(lean.mul(dy.z)));
  // Paint says what has been in the stone: a ground blade, a worn edge. Gold and brass have a strong colour and never turn black in the fire.
  const most = max(max(color.x, color.y), color.z).toVar() as N, plain = smoothstep(0.2, 0.42, most.sub(min(min(color.x, color.y), color.z)).div(most.max(0.01))).oneMinus().toVar() as N, ground = smoothstep(0.54, 0.68, pale).toVar() as N, forged = ground.oneMinus().toVar() as N, scaled = forged.mul(plain).toVar() as N;
  // Where an arm leaves its eye the brush turns from up to outward, all at once, and all that is laid out along it turns too. A light that is drawn out one way there and the other way beside
  // it has a hard line in it, and so have grooves and marks that meet others across theirs. So there is less and less of a brush toward that place, none on it, and the light is round. `arm`
  // stays as sharp as it is: half way between two ways lies a third one, that nobody has brushed.
  const root = at.x.abs().lessThan(0.03).and(at.y.greaterThan(0.3)).and(plate.not()).select(smoothstep(0.042, 0.0545, wide).oneMinus().add(smoothstep(0.0545, 0.09, wide)), float(1)).toVar() as N;

  // Three noises: a slow unevenness, the waves that hammer, stone and hand leave along a part, and the brush. Grooves of a brush are finer than the picture. On ground steel those that can
  // be drawn are a hint of it and no more: bands of two millimetres in light and dark made planed wood of a blade.
  const wavy = vec3(62, 62, 17), fine = vec3(860, 860, 30), seeHair = drawable(qx, qy, fine).toVar() as N, seeBlow = drawable(dx, dy, vec3(68)).toVar() as N, shut = open.oneMinus().toVar() as N;
  const slow = grain(at.mul(68).add(4.7)).mul(seeBlow).toVar() as N, wave = grain(q.mul(wavy).add(3.7)).mul(drawable(qx, qy, wavy).mul(root)).toVar() as N, hair = grain(q.mul(fine).add(11.3)).mul(seeHair.mul(root)).toVar() as N;
  // The sheet as it is laid out flat: across the brush, then along it, and how both run over the screen.
  const sheet = vec2(q.y.add(q.x.mul(0.9)).add(q.z.mul(0.05)), q.z).toVar() as N, over = vec2(dot(vec3(0.9, 1, 0.05), qx), dot(vec3(0.9, 1, 0.05), qy)).toVar() as N, onward = vec2(qx.z, qy.z).toVar() as N;

  // A smith planes a head with many light blows, and what can still be seen of them are a few shallow ovals, each by itself on smooth steel. They were the bowls between the zeros of a
  // noise, all over the iron. Zeros run in swirls, and so did the light. `u`: from the middle of a mark to its rim, 0 to 1. `dish`: how far down in it.
  const m = sheet.div(vec2(MARK.across, MARK.along)).toVar() as N, column = floor(m.x).toVar() as N; m.y.addAssign(column.mul(0.38));
  const luck = hash33(vec3(column.add(4096), floor(m.y).add(4096), 19)).toVar() as N, size = luck.y.mul(0.14).add(0.3).toVar() as N, u = fract(m).sub(0.5).sub(luck.xz.sub(0.5).mul(2).mul(float(0.5).sub(size))).div(size).toVar() as N;
  const well = dot(u, u).oneMinus().max(0).toVar() as N, blow = smoothstep(MARK.none, 1, fract(luck.x.mul(7.3).add(luck.z.mul(3.1)))).mul(drawable(dx, dy, vec3(150))).mul(forged).mul(root).toVar() as N, dish = well.mul(well).mul(blow).toVar() as N;

  // Single cuts, each a straight line that begins and ends somewhere. One thinner than a point of the screen is drawn as wide as one and as much weaker.
  const W = 0.0125, LONG = 0.044, s = sheet.div(vec2(W, LONG)).toVar() as N, r = hash33(vec3(floor(s).add(4096), 7)).toVar() as N, f = fract(s).sub(0.5).mul(vec2(W, LONG)).toVar() as N;
  const slant = r.x.sub(0.5).mul(0.46).toVar() as N, l = f.y.sub(r.z.sub(0.5).mul(0.3 * LONG)).toVar() as N, rise = over.sub(onward.mul(slant)).toVar() as N;
  const d = f.x.sub(fract(r.x.mul(17.3)).sub(0.5).mul(0.3 * W)).sub(l.mul(slant)).toVar() as N, thick = fract(r.y.mul(9.7)).mul(0.00016).add(0.00015).toVar() as N, drawn = max(thick, rise.length().mul(0.62)).toVar() as N;
  const cut = smoothstep(0.25, 1, d.abs().div(drawn)).oneMinus().mul(smoothstep(0.55, 1, l.abs().div(r.y.mul(0.2).add(0.12).mul(LONG))).oneMinus()).mul(smoothstep(0.2, 0.4, fract(r.z.mul(5.1)))).mul(thick.div(drawn)).mul(root).toVar() as N;

  // Iron comes out of the fire under a dark skin of oxide. That is no paint and no soot: it mirrors as well, about half as much as bare iron, so a tool is darker there and never
  // black. It wears off slowly, so it has no border: it is whole round the eye and in corners, stays a little longer down in a mark, runs out in long tongues along an arm, and is gone where
  // stone and earth have been. Knocked edges, which hands and sacks rub first, say so by their paint: how round they are on the screen changes with every turn of the hand.
  const off = at.xz.length().toVar() as N, eye = smoothstep(0.03, 0.062, off).oneMinus().mul(0.24).add(smoothstep(0.06, 0.22, off).oneMinus().mul(0.25)).mul(smoothstep(0.34, 0.42, at.y)) as N;
  const skin = smoothstep(0, 1, eye.mul(1.1).add(shut.mul(0.6)).add(dish.mul(0.12)).add(wave.x.mul(0.24)).sub(cut.mul(0.35)).add(0.3)).mul(scaled).toVar() as N;
  // Oil and dirt stay where parts meet, on ground steel and on brass as well. A hollow is no such place, and no noise may decide where one begins: that made islands of it.
  const grime = smoothstep(0.25, 0.62, shut).mul(slow.x.mul(0.2).add(1)).mul(skin.mul(-0.5).add(0.66)).toVar() as N;

  // The brush leans the steel across its way and hardly along it. That alone draws out every light, of a torch as well as of the sun. A mark leans it every way about its middle, by less
  // than two degrees, so a light that rolls along an arm bends there and does not break. A stone leaves none, only a trace of its own. A pommel is worn smooth by the hand and has no brush at all.
  const palm = smoothstep(0.079, 0.087, at.y.negate()).mul(step(dot(at.xz, at.xz), 0.001)).toVar() as N, tilt = hair.yzw.mul(vec3(1, 1, 0.035)).mul(0.034).mul(palm.oneMinus()).add(wave.yzw.mul(vec3(1, 1, 0.27)).mul(0.017)).mul(skin.mul(-0.5).add(1)).toVar() as N;
  const uneven = slow.yzw.mul(ground.mul(0.006)).toVar() as N, beaten = u.mul(vec2(1, MARK.across / MARK.along)).mul(well.mul(blow).mul(MARK.lean / 0.385)).toVar() as N;
  slope.addAssign(vec2(dot(tilt, qx).add(dot(uneven, dx)), dot(tilt, qy).add(dot(uneven, dy))).add(over.mul(beaten.x)).add(onward.mul(beaten.y)).add(rise.mul(d.div(drawn).clamp(-1, 1).mul(cut).mul(0.2))));
  // The brush follows the bend of an arm, as its grooves do. Straight outward the light was drawn out up to forty degrees off them near the ends.
  along.assign(onward.sub(vec2(dx.y, dy.y).mul(lean.mul(arm))).mul(skin.mul(-0.9).add(1)).mul(palm.oneMinus()).mul(root));

  // The paint of a tool is brighter than any steel, and white steel has no form left. What the factory takes off for matter that is no metal is given back here.
  // No iron mirrors less than its own oxide does, however dark its paint.
  // Hardened steel is a cool grey. Where the fire drew it back a little further, a breath of straw is left in it: a few parts in a hundred, and no lighter or darker for it.
  const temper = mix(vec3(0.965, 1.003, 1.045), vec3(1.005, 1, 0.985), smoothstep(-0.3, 0.5, slow.x.add(wave.x.mul(0.6)))) as N;
  const mirror = pale.mul(0.86).div(pale.mul(0.5).add(1)).max(0.15).toVar() as N, clean = mix(color.mul(0.94), temper.mul(mirror), plain.mul(0.9)) as N;
  // The skin of the forge is a blue grey with a little brown in it, and both run along the arm. Blue ridges round brown bowls were a pattern of their own, in the shade as well.
  const oxide = mix(vec3(0.95, 1, 1.07), vec3(1.05, 1, 0.94), smoothstep(-0.5, 0.6, wave.x)).mul(mirror.mul(0.47).clamp(0.12, 0.185)) as N;
  // What the brush has not reached of it is left at the floor of its grooves. That is most of what one sees on forged iron from near by: fine lines, all of them along the arm. Gold and
  // copper have no such skin.
  const back = mix(clean, oxide, skin).mul(hair.x.mul(scaled.mul(0.22).add(0.05)).add(cut.mul(0.1)).add(1)).mul(shut.mul(-0.45).add(1)).mul(mix(vec3(1), vec3(0.42, 0.37, 0.32), grime)).toVar() as N;
  // What is too bright gets darker as a whole. With its red cut off alone, gold was lemon.
  color.assign(back.mul(float(0.8).div(max(max(back.x, back.y), back.z).max(0.8))).div(FACTORY));
  metal.assign(mix(metal, float(1), 0.9).mul(grime.mul(-0.4).add(1)).mul(skin.mul(-0.05).add(1)));
  // Steel that is handled is clear in one place and hazy in the next, which shows in its light and not in its colour. On a forged arm that runs in long bands. What is too fine to be
  // drawn still scatters light. The ends of an arm come fresh from the stone, and are clearer than all else on it.
  const haze = dish.mul(0.03).add(wave.x.mul(forged.mul(0.06).add(0.07))).sub(hair.x.mul(scaled.mul(0.17).sub(0.05))).add(slow.x.mul(ground).mul(0.05)) as N;
  rough.assign(mix(mix(float(DULL.bare), float(DULL.ground), ground), float(DULL.oxide), skin).add(haze).add(seeHair.mul(-0.02).add(0.02)).sub(ground.mul(arm).mul(0.05)).sub(cut.mul(0.05)).add(grime.mul(0.2)).clamp(0.4, 0.88));
}

function ash({ at, dx, dy, open, bow, color, rough, slope, kind }: Given & { bow: N; kind?: N }): void {
  const long = vec3(250, 7, 250), pore = vec3(720, 34, 720), blow = vec3(105, 62, 105), warp = grain(at.mul(vec3(15, 3.4, 15)).add(5.1)).toVar() as N, fibre = grain(at.mul(long).add(2.3)).toVar() as N, pores = grain(at.mul(pore).add(9.7)).toVar() as N, knock = grain(at.mul(blow).add(1.9)).toVar() as N;
  const seeLong = drawable(dx, dy, long).toVar() as N, seePore = drawable(dx, dy, pore).toVar() as N, seeBlow = drawable(dx, dy, blow).toVar() as N;
  // A handle is split out of a trunk, off its middle: the rings of the years run along it and, as the tree was never straight, close into arches.
  const RING = 0.0042, from = at.xz.add(vec2(0.023, -0.036)).add(warp.yw.mul(0.0011)).toVar() as N, far = from.length().max(1e-4).toVar() as N, t = fract(far.div(RING).add(warp.x.mul(1.15))).toVar() as N;
  const way = vec3(from.x, 0, from.y).div(far).toVar() as N, seeRing = drawable(vec3(dot(way, dx), 0, 0), vec3(dot(way, dy), 0, 0), vec3(1.5 / RING)).toVar() as N;
  // Spring wood is pale and full of pores, summer wood hard and dark, and the next spring begins at once.
  const summer = smoothstep(0.3, 0.86, t).mul(smoothstep(0.9, 1, t).oneMinus()) as N, late = mix(float(0.36), summer, seeRing).toVar() as N, pit = smoothstep(0.16, 0.5, pores.x).mul(late.mul(-0.75).add(1)).mul(seePore).toVar() as N;
  // Hands leave grey dirt and a shine near the grip. The foot of a tool stands on the ground: bruised, dirty, and its rim worn down to raw wood. A shield hangs as low and stands on nothing:
  // its boards had the mud of a haft on them, in spots.
  const stands = kind ? kind.equal(int(BOARD)).select(float(0), float(1)) as N : float(1) as N;
  const held =warp.x.mul(0.35).add(fibre.x.mul(0.14).mul(seeLong)).add(smoothstep(0.05, 0.27, at.y.add(0.03).abs()).oneMinus().mul(0.62)).add(0.1).clamp(0, 1).toVar() as N, foot = smoothstep(0.128, 0.176, at.y.negate()).mul(stands).toVar() as N;
  const bruise = smoothstep(0.1, 0.5, knock.x).mul(foot.mul(0.75).add(0.25)).mul(seeBlow).toVar() as N, rim = smoothstep(130, 300, bow.add(knock.x.mul(90).mul(seeBlow)).add(fibre.x.mul(60).mul(seeLong))).mul(foot).toVar() as N;

  const rise = fibre.yzw.mul(vec3(1, 0.028, 1)).mul(seeLong.mul(-0.045)).sub(pores.yzw.mul(vec3(1, 0.047, 1)).mul(pit.mul(0.075))).sub(knock.yzw.mul(bruise.mul(0.11))).add(way.mul(seeRing.mul(0.03).mul(late.sub(smoothstep(0.84, 1, t).mul(2))))).toVar() as N;
  slope.addAssign(vec2(dot(rise, dx), dot(rise, dy)));
  // The drawn looks give their ash the orange of a toy. Under a real sky it is grey-gold. Darker woods keep their hue.
  const light = dot(color, vec3(0.3, 0.55, 0.15)).toVar() as N, orange = smoothstep(0.7, 0.86, color.x.sub(color.z).div(color.x.max(0.01))).mul(smoothstep(0.1, 0.17, light)) as N;
  const wood = mix(color, light.mul(vec3(1.2, 0.98, 0.66)), orange.mul(0.46)).toVar() as N;
  wood.mulAssign(mix(vec3(1.07, 1.075, 1.08), vec3(0.79, 0.7, 0.6), late).mul(fibre.x.mul(0.2).mul(seeLong).add(warp.z.mul(0.05)).add(1)));
  wood.mulAssign(mix(vec3(1), vec3(0.44, 0.39, 0.34), pit.add(seePore.oneMinus().mul(0.11))).mul(mix(vec3(1), vec3(0.6, 0.55, 0.49), held)).mul(mix(vec3(1), vec3(0.56, 0.52, 0.47), max(bruise, foot.mul(0.25)).mul(rim.oneMinus()))));
  // Dirt gathers where a haft goes into leather and iron. Its upper end is cut across, and cut fibres drink oil.
  const face = cross(dx, dy).toVar() as N, end = smoothstep(0.55, 0.9, face.y.mul(face.y).div(dot(face, face).max(1e-20))).mul(step(0.5, at.y)).mul(step(dot(at.xz, at.xz), 0.0007)).toVar() as N;
  color.assign(mix(wood, light.mul(vec3(1.62, 1.38, 1.02)), rim.mul(0.62)).mul(open.mul(0.34).add(0.66)).mul(mix(vec3(1), vec3(0.6, 0.56, 0.52), end)));
  rough.assign(rough.add(end.mul(0.1)).sub(0.09).sub(late.mul(0.07)).sub(held.mul(0.17)).add(pit.mul(0.16)).add(fibre.x.mul(0.06).mul(seeLong)).add(bruise.mul(0.12)).add(rim.mul(0.2)).clamp(0.42, 0.95));
}

function hide({ at, dx, dy, open, pale, color, rough, slope }: Given & { pale: N }): void {
  const skin = vec3(400, 520, 400), small = vec3(860), creased = grain(at.mul(skin).add(2.2)).toVar() as N, pebble = grain(at.mul(small).add(6.1)).toVar() as N, slow = grain(at.mul(vec3(64, 46, 64)).add(8.3)).mul(drawable(dx, dy, vec3(64))).toVar() as N;
  const see = drawable(dx, dy, skin).toVar() as N, seeSmall = drawable(dx, dy, small).toVar() as N, crease = line(creased.x, 44).toVar() as N, deep = crease.sub(0.43).mul(see).toVar() as N;
  // The paint of a strip knows where it stands out and where the next turn covers it (`items/forged.ts`). Its lip is scuffed to the raw hide, and what the fist rubs shines.
  // Grease from the hand goes into it there: that part is deeper in colour and warm. Hide that is only dark takes the blue of the sky for its own.
  const held = smoothstep(0.05, 0.14, at.y.abs()).oneMinus().toVar() as N, lip = smoothstep(0.05, 0.092, pale) as N, scuff = lip.mul(smoothstep(-0.12, 0.42, slow.x.add(pebble.x.mul(0.3).mul(seeSmall)))).mul(crease.mul(see).mul(-0.7).add(1)).mul(held.mul(-0.5).add(1)).toVar() as N;
  const rise = creased.yzw.mul(vec3(0.8, 1, 0.8)).mul(lineRise(creased.x, crease, 44).mul(see).mul(-0.032)).add(pebble.yzw.mul(seeSmall.mul(0.035))).toVar() as N; slope.addAssign(vec2(dot(rise, dx), dot(rise, dy)));
  const tone = deep.mul(-0.42).add(pebble.x.mul(0.13).mul(seeSmall)).add(slow.y.mul(0.07)).add(1) as N, dyed = color.mul(tone).mul(mix(vec3(1.05, 1.06, 1.07), vec3(0.94, 0.92, 0.9), slow.z.mul(0.5).add(0.5).clamp(0, 1))).mul(mix(vec3(1), vec3(1.1, 0.97, 0.85), held)) as N;
  color.assign(mix(dyed, vec3(pale).mul(vec3(1.75, 1.36, 1.02)), scuff.mul(0.3)).max(0));
  rough.assign(float(0.6).add(deep.mul(0.24)).sub(held.mul(0.06)).add(scuff.mul(0.1)).add(slow.x.mul(0.07)).add(open.oneMinus().mul(0.2)).add(see.oneMinus().mul(0.03)).clamp(0.4, 0.92));
}

/** How far a light is drawn out across the brush: a share of the way from the skin to where it would mirror the light. */
const DRAWN = 0.45;
/**
 * Leans a normal across the brush toward the place between eye and light. A round spot of light becomes a band that crosses the brush, as on steel full of grooves
 * too fine to be seen, and stays where it was. `ways`: how the view runs over the screen. `lit`: how much is left of the sun, which now falls on more of the steel.
 */
export function brushed(n: N, along: N, ways: { across: N; down: N; det: N }, zoom: N, toLight: N, much: N): { normal: N; lit: N; side: N; sound: N } {
  const run = ways.across.mul(along.x).add(ways.down.mul(along.y)).toVar() as N, long = run.length().max(1e-12).toVar() as N, side = cross(run.div(long), n).toVar() as N;
  // Where the brush runs straight into the skin, at the end of a bar, there is no way along.
  const sound = smoothstep(0.15, 0.4, long.div(ways.det.abs().max(1e-12)).mul(zoom)).mul(much).toVar() as N, half = positionView.negate().normalize().add(toLight).toVar() as N;
  const off = dot(half, side).div(dot(half, n).max(half.length().mul(0.15)).max(1e-4)) as N;
  return { normal: n.add(side.mul(off.mul(DRAWN).clamp(-0.3, 0.3).mul(sound))).normalize() as N, lit: sound.mul(-0.8 * DRAWN).add(1) as N, side, sound };
}

/**
 * The sun on steel. Worn steel is two mirrors in one: the scratches throw the sun far and wide, and the flats between them throw it one way. With all of it in the wide one a side of
 * steel sends as much light everywhere as white paper does, and that is what it looked like. So the wide one keeps `haze` of the sun, and the flats have their own share: `ground`
 * where a stone has been, `oxide` under the skin of the forge, `forged` on all that is as the hammer left it. What is left over dies in the grooves. No two of them add up to more than 1, so nothing here makes light.
 */
export const SUN = { haze: 0.2, ground: 0.2, oxide: 0.12, forged: 0.12 } as const;
/**
 * How far the flats lean about, as the alpha of GGX, ground and under oxide. The brush makes that wider across its way and narrower along it, by `drawn` each. What a hammer has left and
 * no stone has touched is `forged`, and a brush draws it out by `rolled`: scale has pitted it finer than the picture shows, so it is satin. With the narrow light of ground steel, some two
 * degrees wide along the brush, every mark of a hammer would be all light on one side and all dark on the other.
 */
const FLAT = { ground: 0.075, oxide: 0.16, forged: 0.19, drawn: 1.7, rolled: 1.25 } as const;
/** What turns within one point of the screen throws light wider: how much of that counts, and the most of it. This is what keeps a turning blade from sparkling. */
const TURNS = { share: 0.5, most: 0.09 } as const;
/** The most that one point sends to the eye, for each unit of sun. White paper sends 0.32. */
export const GLINT = 1.6;
/** By how much steel in the open is smoother for what it mirrors than what `wear` says of all of it, ground and under oxide. */
const CLEARER = { ground: 0.1, oxide: 0.05 } as const;
/**
 * How dull hammered iron is there, and how much of the way each point of it goes to that. The middle of a light falls with the fourth power of this, so from one band
 * of the brush to the next the sun would be more than twice as bright. Half of the way is left: with none of it iron is one even grey, and that is plastic.
 */
const EVEN = { rough: 0.54, share: 0.48 } as const;

export interface Sunned {
  /** The skin in the space of the eye, before `brushed` leans it, and how it turns from one point of the screen to the next. */
  normal: N; turnX: N; turnY: N;
  /** From `brushed`. */
  side: N; sound: N;
  /** `color`: as `wear` left it. `paint`: as the thing brought it along. */
  toLight: N; color: N; paint: N; rough: N; metal: N;
  /** 1 by day, 0 at night, when lamps are what one sees steel by and it stays as dull for them as it is in a cave. */
  day: N;
  /** 1 on steel in one's own hand under the open sky, 0 in a cave and on all else: there nothing changes, to the last digit. */
  much: N;
}
/** `keep`: share of the sun left to the matt of the material. `glint`: what the flats send to the eye for each unit of sun. `rough`: for what the steel mirrors of land and sky. */
export function sunned(s: Sunned): { keep: N; glint: N; rough: N } {
  // The style takes this light without a colour. Gold and brass would get white spots, and keep the one matt they have. Their paint says so, as in `steel`: what is brown by oxide alone is iron.
  const c = s.color, p = s.paint, most = max(max(p.x, p.y), p.z) as N, hue = most.sub(min(min(p.x, p.y), p.z)).div(most.max(0.01)) as N;
  const much = s.much.mul(smoothstep(0.2, 0.42, hue).oneMinus()).toVar() as N, dull = smoothstep(0.54, 0.68, s.rough).toVar() as N;
  // What a stone has been over says so by its paint, as in `steel`, and here the first of it counts: where an arm begins to be bright, and on knocked edges that hands and sacks have
  // rubbed, the light is as sharp as on a blade. That is where a pick still flashes.
  const hewn = smoothstep(0.53, 0.62, dot(p, vec3(0.3, 0.55, 0.15))).oneMinus().toVar() as N;
  const glint = Fn(() => {
    // All of it is asked for before the choice. What is first asked for inside is there for that choice only, and whoever reads it afterwards in a cave would read nothing.
    const out = float(0).toVar() as N, n = s.normal.toVar() as N, L = s.toLight.toVar() as N, eye = positionView.negate().normalize().toVar() as N, turnX = s.turnX.toVar() as N, turnY = s.turnY.toVar() as N, beside = s.side.toVar() as N, sound = s.sound.toVar() as N, paint = c.toVar() as N, metal = s.metal.toVar() as N, rusty = dull.toVar() as N, raw = hewn.toVar() as N, on = much.toVar() as N;
    If(on.greaterThan(0), () => {
      const h = eye.add(L).normalize().toVar() as N, nl = dot(n, L).max(0).toVar() as N, nv = dot(n, eye).max(0.03).toVar() as N, nh = dot(n, h).toVar() as N;
      // Across the brush and along it. Without a brush there is no side, both are the same and the light is round.
      const side = beside.div(beside.length().max(1e-6)).toVar() as N, flat = mix(mix(float(FLAT.ground), float(FLAT.oxide), rusty), float(FLAT.forged), raw).toVar() as N, drawn = mix(float(1), mix(float(FLAT.drawn), float(FLAT.rolled), raw), sound).toVar() as N;
      // Then half of a turn counts for each, or the light would be widened one way and measured as if it were narrow in the other.
      const a = dot(turnX, side) as N, b = dot(turnY, side) as N, all = dot(turnX, turnX).add(dot(turnY, turnY)).toVar() as N, over = dot(side, side).greaterThan(0.5).select(a.mul(a).add(b.mul(b)), all.mul(0.5)).toVar() as N;
      const wide = (alpha: N, turns: N): N => alpha.mul(alpha).add(turns.mul(TURNS.share).clamp(0, TURNS.most)).toVar() as N, across = wide(flat.mul(drawn), over), along = wide(flat.div(drawn), all.sub(over));
      /** Of a way: its share on the normal, across and along, each by how far the flats lean there. */
      const stretched = (way: N, up: N): N => { const x = dot(way, side).toVar() as N, xx = x.mul(x).toVar() as N; return xx.mul(across).add(up.mul(up).add(xx).oneMinus().max(0).mul(along)).add(up.mul(up)).sqrt() as N; };
      const x = dot(h, side).toVar() as N, xx = x.mul(x).toVar() as N, d = xx.div(across).add(nh.mul(nh).add(xx).oneMinus().max(0).div(along)).add(nh.mul(nh)).toVar() as N;
      const lobe = float(1 / Math.PI).div(across.mul(along).sqrt().mul(d).mul(d)) as N, open = float(0.5).div(nl.mul(stretched(eye, nv)).add(nv.mul(stretched(L, nl))).max(1e-4)) as N;
      const f0 = dot(paint, vec3(0.2126, 0.7152, 0.0722)).mul(FACTORY).mul(metal).clamp(0, 1) as N, slant = dot(eye, h).oneMinus().clamp(0, 1).pow(5) as N;
      out.assign(lobe.mul(open).mul(nl).mul(mix(f0, float(1), slant)).mul(mix(mix(float(SUN.ground), float(SUN.oxide), rusty), float(SUN.forged), raw)).min(GLINT).mul(on));
    });
    return out;
  })().toVar() as N;
  const here = much.mul(s.day).toVar() as N, clear = s.rough.sub(mix(float(CLEARER.ground), float(CLEARER.oxide), dull).mul(here)) as N;
  return { keep: mix(float(1), float(SUN.haze), much) as N, glint, rough: mix(clear, float(EVEN.rough), hewn.mul(EVEN.share).mul(here)) as N };
}

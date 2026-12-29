/**
 * How clear matter mirrors, bends and swallows light: the sums that water, glass and ice share. Nothing here reads a picture by itself, so each of them can be
 * asked in a test (tests/render/real-water.test.ts, real-glass.test.ts).
 */
import { Break, If, Loop, abs, clamp, exp, exp2, float, floor, fract, hash33, int, ivec3, log2, max, min, mix, pow, select, smoothstep, sqrt, step, vec2, vec4, type N } from "./tsl";

/** How much slower light is inside. */
export const WATER = 1.33, ICE = 1.31, PANE = 1.52;

/** Share of light that a smooth face throws back, by the cosine of the angle to it. `bare`: the share of one who looks straight at it. */
export const mirrors = (cos: N, bare: number): N => pow(clamp(float(1).sub(cos), 0, 1), 5).mul(1 - bare).add(bare);
/**
 * The same for water whose waves a pixel can no longer hold. `wide`: twice the spread of their slopes, squared. They lean every way, so at a flat angle they
 * mirror far less than a sheet would (the fit is that of Bruneton and others for the open sea).
 */
export const mirrorsRough = (cos: N, wide: N): N => {
  const s = sqrt(max(wide, 0).mul(0.5));
  return pow(clamp(float(1).sub(cos), 0, 1), exp(s.mul(-2.69)).mul(5)).mul(0.98).div(pow(s, 1.5).mul(22.7).add(1)).add(0.02);
};
/** Seen from inside the water, without a guess: all of it beyond 48.8 degrees, for there no light gets out. */
export const mirrorsFromBelow = (cos: N): N => {
  const c = max(cos, 1e-3), out = sqrt(max(float(1).sub(c.mul(c).oneMinus().mul(WATER * WATER)), 0)), a = c.mul(WATER).sub(out).div(c.mul(WATER).add(out)), b = c.sub(out.mul(WATER)).div(c.add(out.mul(WATER)));
  return a.mul(a).add(b.mul(b)).mul(0.5);
};
/**
 * The same for waves that a pixel cannot hold, `wide` as above. Beyond the angle at which light gets out the change is so sudden that a smooth sheet would show it as a cut line. Real water has a
 * soft rim there, for its small waves stand on both sides of that angle at once: those past it (`shut`) throw all back, and the others what they do at the mean of their own angles.
 */
export const mirrorsFromBelowRough = (cos: N, wide: N): N => {
  // `room`: the squared cosine of the ray outside, below 0 where there is none. `s`: how far the waves spread it.
  const c = clamp(cos, 1e-3, 1).toVar(), flat = c.mul(c).oneMinus().toVar(), room = flat.mul(WATER * WATER).oneMinus().toVar(), s = max(sqrt(max(wide, 0).mul(0.5).mul(flat)).mul(c).mul(2 * WATER * WATER), 1e-4).toVar();
  const out = sqrt(max(room.add(sqrt(room.mul(room).add(s.mul(s).mul(2.56)))).mul(0.5), 0)).toVar(), a = c.mul(WATER).sub(out).div(c.mul(WATER).add(out)).toVar(), b = c.sub(out.mul(WATER)).div(c.add(out.mul(WATER))).toVar();
  const shut = smoothstep(s.mul(1.7), s.mul(-1.7), room);
  return mix(a.mul(a).add(b.mul(b)).mul(0.5), float(1), shut);
};
/** A pane has two faces, and light goes to and fro between them. */
export const bothFaces = (one: N): N => one.mul(2).div(one.add(1));
/** The cosine of the same ray inside. The way through a slab is its thickness over this, and never endless. */
export const inside = (cos: N, slower: number): N => sqrt(float(1).sub(cos.mul(cos).oneMinus().div(slower * slower)));

/**
 * The image of a small light in a face of fine slopes, times the cosine to the light: multiply by the light that arrives and by `mirrors`. `wide` as above.
 * No more comes back than fell in, however flat the light and the look.
 */
export const lobe = (nh: N, nv: N, nl: N, wide: N): N => {
  const c = clamp(nh.mul(nh), 1e-3, 1), light = max(nl, 1e-4), slopes = exp(c.oneMinus().div(c.mul(wide)).negate()).div(c.mul(c).mul(wide).mul(Math.PI));
  const behind = light.mul(sqrt(nv.mul(nv).mul(wide.oneMinus()).add(wide))).add(nv.mul(sqrt(light.mul(light).mul(wide.oneMinus()).add(wide))));
  return slopes.mul(0.5).div(behind).mul(light).mul(step(0, nl));
};

/**
 * The sun on water that is too far off to show its waves is no even glow. In each moment a few small faces throw it at the eye and all the others do not, and the next moment it is others: it
 * glitters. By this share of its light a place shines now: 1 in the mean over time and over the water, `most` at the top of a flash and nothing for the longest part. `foot`: metres of water that a
 * flake covers; it should be a pixel or two. Flakes stay where they are on the water, and as one comes closer the large ones go over into smaller ones without a jump.
 */
export const glitter = (at: N, time: N, foot: N, most: number): N => {
  const size = log2(max(foot, 1e-3)).toVar(), level = floor(size).toVar();
  const flakes = (up: number): N => {
    const l = level.add(up), cell = floor(at.div(exp2(l))).toVar(), dice = hash33(ivec3(int(cell.x), int(cell.y), int(l).add(64))).toVar(), turn = fract(dice.x.add(time.mul(dice.y.mul(0.8).add(0.5))));
    return pow(max(abs(turn.mul(2).sub(1)).oneMinus(), 1e-4), most - 1).mul(most);
  };
  return mix(flakes(0), flakes(1), size.sub(level));
};

/** How much of a pixel a strip covers. `off`: from its middle, `half`: half its width, `pixel`: what a pixel is wide there. One finer than a pixel gives its share and no more. */
export const strip = (off: N, half: number, pixel: N): N => { const soft = max(pixel, 1e-4); return max(min(off.add(soft.mul(0.5)), half).sub(max(off.sub(soft.mul(0.5)), -half)), 0).div(soft); };

/** Where a point that went through the camera lies in the picture. */
export const place = (clip: N): N => vec2(clip.x.div(clip.w).mul(0.5).add(0.5), clip.y.div(clip.w).mul(-0.5).add(0.5));

export interface Found {
  /** Where in the picture that which is mirrored stands, and how many metres the ray went to it. */
  at: N; far: N;
  /** 0 where the picture does not hold it, 1 where there is no doubt. */
  sure: N;
  /** 1 where the ray was followed all the way, nothing hid it, and it ended before the open sky. One that leaves the picture sooner may meet a roof a step further on. */
  open: N;
}
/** Metres a mirrored ray is followed: well past the last land that is drawn. The looks are spread over the picture, so a long way costs no more of them. */
export const SIGHT = 1000;
/** Looks along the ray, and how far behind the front of a thing the ray may be to have met it. Things are thin until something shows that they are not. */
const LOOKS = 18, BODY = 0.35;
/**
 * Follows a ray across the picture. `from`, `way`: a point and a direction that went through the camera. `metres`: how deep the picture is at a place, `end` for the sky.
 * The looks are spread evenly over the picture and not over the land, so they are close together where the ray is close, and none is spent outside of it.
 */
export function follow(from: N, way: N, reach: N, chance: N, end: N, metres: (at: N) => N): Found {
  const at = vec2(0).toVar(), far = float(0).toVar(), sure = float(0).toVar(), open = float(0).toVar();
  // Where it leaves the picture: the first of four sides, or the eye itself when it comes toward us.
  const room = max(vec4(from.w.sub(from.x), from.w.add(from.x), from.w.sub(from.y), from.w.add(from.y)), 0), turn = vec4(way.w.sub(way.x), way.w.add(way.x), way.w.sub(way.y), way.w.add(way.y)).toVar();
  const sides = mix(vec4(1e4), room.div(max(turn.negate(), 1e-6)), step(turn, vec4(-1e-6))).toVar(), eye = select(way.w.lessThan(-1e-4), max(from.w.sub(0.08), 0).div(max(way.w.negate(), 1e-4)), float(1e4));
  const leaves = min(min(min(sides.x, sides.y), min(sides.z, sides.w)), eye).toVar(), long = min(leaves, reach).toVar(), last = from.w.add(way.w.mul(long)).toVar();
  // The projection is a line. Interpolate screen coordinates and reciprocal
  // depth along it. Recover metres travelled only for the accepted crossing.
  const origin = place(from).toVar(), along = place(from.add(way.mul(long))).sub(origin).toVar();
  const uv = (s: N): N => origin.add(along.mul(s));
  const Z = from.w.mul(last).toVar(), dw = from.w.sub(last).toVar(), bottom = (s: N): N => max(last.add(dw.mul(s)), 1e-4);
  const depthAt = (s: N): N => Z.div(bottom(s));
  // The sky is behind everything, however far the ray goes.
  const ENDLESS = 1e6, sky = end.mul(0.97).toVar(), deep = (q: N): N => { const m = metres(q).toVar(); return select(m.greaterThan(sky), float(ENDLESS), m); };
  const before = float(0).toVar(), depthBefore = float(from.w).toVar(), hidden = float(0).toVar();
  If(long.greaterThan(0.02), () => {
    Loop({ start: int(0), end: int(LOOKS), name: "ray" }, ({ ray }: { ray: N }) => {
      // The last look is always at the very end, or what stands far off would be met in one picture and missed in the next.
      const s = min(float(ray).add(chance.mul(0.98)).add(0.02).div(LOOKS - 1), 1).toVar(), p = depthAt(s).toVar(), seen = deep(uv(s)).toVar();
      If(seen.lessThan(p), () => {
        If(seen.greaterThan(min(depthBefore, p).sub(BODY)), () => {
          const a = before.toVar(), b = s.toVar(), back = seen.toVar();
          // Five halvings: with three an eighth of the way between two looks was left, and the foot of a wall stood in the water in steps.
          for (let i = 0; i < 5; i++) { const m = a.add(b).mul(0.5).toVar(), q = deep(uv(m)).toVar(), past = depthAt(m).greaterThan(q).toVar(); back.assign(select(past, q, back)); b.assign(select(past, m, b)); a.assign(select(past, a, m)); }
          const hit = depthAt(b).toVar(), slack = abs(p.sub(depthBefore)).mul(0.08).add(hit.mul(0.008)).add(0.12).toVar();
          at.assign(uv(b)); far.assign(long.mul(b).mul(from.w).div(bottom(b)));
          // It went from before a thing to behind it, but at an edge that can also be the air beside it.
          sure.assign(smoothstep(slack.mul(2), slack, abs(hit.sub(back)))); open.assign(0); Break();
        }).Else(() => { hidden.assign(1); });
      });
      open.assign(step(ENDLESS * 0.5, seen)); before.assign(s); depthBefore.assign(p);
    });
    // Sky behind the last look alone says little: from inside a cave its mouth stands at the rim of the picture, and the ray would still have met the ceiling.
    open.mulAssign(hidden.oneMinus().mul(step(reach, leaves)));
    // Nothing in its way as far as it was followed: it goes on to the point where all that runs this way vanishes. If the sky stands there the picture has it, clouds and all.
    If(open.greaterThan(0.5).and(way.w.greaterThan(0.05)), () => {
      const there = place(way).toVar(); If(metres(there).greaterThan(sky), () => { at.assign(there); far.assign(1e4); sure.assign(1); });
    });
  });
  // What stands at the rim of the picture goes with the next turn of the head, and of what a ray meets on its way toward us we only see the wrong side.
  const rim = min(at, at.oneMinus());
  sure.mulAssign(smoothstep(0, 0.1, rim.x).mul(smoothstep(0, 0.1, rim.y)).mul(smoothstep(-0.15, 0.1, way.w)));
  return { at, far, sure, open };
}

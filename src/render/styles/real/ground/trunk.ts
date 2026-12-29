/**
 * Wood that has grown round and stands here hewn square.
 *
 * No point of a log moves for this: its sides, its arris and its place in the grid stay what they are. Only the way a side looks to the light turns, by 30 degrees at the most, as on
 * a trunk that was squared with an axe and not with a plane. Toward an edge in the open it turns away, and where the next log goes on it stays level, so four trunks side by side are
 * one thick one. A log that lies turns up and down instead, and always a little: such logs were laid on each other and have not grown together.
 *
 * Over that run ribs, some hands wide and several times as long, with clefts between them that light finds its way into less. They hang on the place in the world alone and go on
 * from log to log and round every edge, so no two logs of a trunk are lit alike. Where a trunk leaves the earth it flares out and is dark with damp.
 *
 * A sawn end has none of this. It is level and shows how thick the bark is.
 *
 * It costs two reads of a small picture on bark and nothing at all on other ground.
 */
import type { Texture } from "three/webgpu";
import { MATTERS } from "../../../../world/matter";
import { Fn, If, abs, clamp, dot, float, int, log2, max, min, mix, select, sign, smoothstep, texture, uint, vec2, vec3, vec4, type N } from "../tsl";
import { bits } from "./shape";
import type { SheetPixel } from "./sheets";

/** The most that a side turns toward an open edge, and that ribs, turn and the bend of the net come to together, along the side: 27 and 30 degrees. Two sides that meet there still part by a third of a right angle. */
export const TURN = 0.5, MOST = 0.54;
/** What is left of the turn of a lying log where it touches the next one or the ground. */
const LAID = 0.55;
/** Repeats of the noise a metre across the grain, and what share of that along it. Two numbers, for the ribs are a slice through a room of noise: so they pass round an edge and are not mirrored there. */
const RIBS = 0.31, LONG = [0.17, -0.13] as const;
/** Metres between the two places at which a rib is asked for its height, and how high the highest would stand if it were really there. */
const APART = 0.045, HIGH = 0.055;
/** Metres from pixel to pixel at which ribs begin to fade and are gone. */
const FINE = [0.03, 0.07] as const;
/** How far up the trunk its flare reaches, as a slope at the ground and in metres, and how far the damp of the earth does. */
const FLARE = 0.26, FLARES = 0.32, DAMP = 0.44;
/** How thick bark is on a sawn end, metres. */
const RIND = 0.022;
const BIRCH = MATTERS.indexOf("birch_bark");

/**
 * `at`: where a place lies across the grain (x, -1 to 1), how far the two edges there are open (y, z), and how far the net itself looks that way already (w). `rib`: the height of the ribs
 * there and a little farther on (x, y), a slow change (z), and how much of ribs can be seen (w). `foot`: metres above the earth the trunk stands on, and an uneven number.
 * Returns how far the side turns across the grain and up it, how deep the place lies between ribs, and how damp it is.
 */
export const roundWood: N = Fn(([at, rib, foot]: N[]) => {
  // The ridge that looks straight out of a side wanders, or it would be a line drawn down the middle of every block.
  const x = clamp(at.x.add(rib.z.sub(0.5).mul(0.4)), -1, 1).toVar(), far = abs(x).toVar(), way = sign(x).toVar(), open = select(x.lessThan(0), at.y, at.z);
  const turn = far.mul(far.mul(0.55).add(0.45)).mul(open).mul(rib.z.mul(0.4).add(0.8)).mul(TURN);
  // Close to an edge the net bends by itself. It gets the rest and not both.
  const round = way.mul(max(turn.sub(max(at.w.mul(way), 0)), 0)), ribs = clamp(rib.x.sub(rib.y).mul(HIGH / APART), -0.26, 0.26).mul(rib.w), most = max(abs(at.w), MOST).toVar();
  const across = clamp(at.w.add(round).add(ribs), most.negate(), most).sub(at.w), cleft = smoothstep(0.52, 0.24, rib.x).mul(rib.w);
  const damp = smoothstep(DAMP, 0.02, foot.x.add(foot.y.sub(0.5).mul(0.34)).add(rib.x.sub(0.5).mul(rib.w).mul(0.2)));
  return vec4(across, smoothstep(FLARES, 0.04, foot.x).mul(FLARE), cleft, damp);
}).setLayout({ name: "groundRoundWood", type: "vec4", inputs: [["at", "vec4"], ["rib", "vec4"], ["foot", "vec2"]].map(([name, type]) => ({ name, type })) });

/** What `shade.ts` has found out and this changes. `lit`: what relief leaves of the light from `sun`. */
interface Look { color: N; rough: N; open: N; lit: N; lean: N }
/** `out`: the way the net looks, `lies`: 0 for a trunk that stands, 1 and 2 for one that lies along x and z. `ends`: 1 for each border (-u, +u, -v, +v) in the open. `bark`: its mean colour. */
interface Place { wp: N; out: N; share: N; lies: N; sawn: N; ends: N; fine: N; pixel: N; sun: N; bark: N }

/** To be called for bark alone, inside of a branch. */
export function growRound(noise: Texture, p: SheetPixel, { color, rough, open, lit, lean }: Look, { wp, out, share, lies, sawn, ends, fine, pixel, sun, bark }: Place): void {
  const axis = p.face.shiftRight(int(1)), stands = lies.equal(int(0)).toVar(), grain = select(stands, int(1), select(lies.equal(int(1)), int(0), int(2))).toVar();
  If(axis.notEqual(grain), () => {
    // Either u or v runs along the grain, the other across it.
    const turned = grain.equal(select(axis.equal(int(0)), int(2), int(0))).toVar(), across = select(turned, p.bitangent, p.tangent).toVar(), edges = max(select(turned, ends.zw, ends.xy), select(stands, float(0), float(LAID)));
    const rib = vec4(0.5, 0.5, 0.5, 0).toVar(), seen = smoothstep(FINE[1], FINE[0], pixel).toVar();
    If(seen.greaterThan(0), () => {
      // Two ways across the grain and then the way along it.
      const thrown = (v: N): N => { const q = select(stands, v.xzy, select(lies.equal(int(1)), v.yzx, v.xyz)); return q.xy.add(q.z.mul(vec2(...LONG))).mul(RIBS); };
      const size = max(log2(max(pixel.mul(RIBS * 256), 1)), 0).toVar(), uv = thrown(wp).toVar(), here: N = texture(noise, uv).level(size), next: N = texture(noise, uv.add(thrown(across.mul(APART)))).level(size);
      // The slow change bends the whole side, so it has to be gone by the time the ribs are, or the light would jump there.
      rib.assign(vec4(here.g, next.g, mix(float(0.5), here.a, seen), seen));
    });
    const earth = stands.and(bits(p.words.z, 30, 1).equal(uint(1))), w = roundWood(vec4(select(turned, share.y, share.x).mul(2).sub(1), edges, dot(out, across)), rib, vec2(select(earth, share.y, float(9)), fine.r)).toVar();
    lean.addAssign(across.mul(w.x)); lean.y.addAssign(w.y);
    // What lies between ribs is dusty and sees less of the sky, and none of a sun that comes from the side. Birch has a foot of its own.
    const damp = w.w.mul(select(p.matter.equal(int(BIRCH)), float(0.3), float(1))).toVar();
    color.mulAssign(rib.x.sub(0.5).mul(rib.w).mul(0.16).add(1).mul(mix(vec3(1), vec3(0.8, 0.77, 0.74), w.z)).mul(mix(vec3(1), vec3(0.56, 0.53, 0.48), damp)));
    open.mulAssign(w.z.mul(0.3).oneMinus().mul(w.w.mul(0.34).oneMinus())); lit.mulAssign(w.z.mul(smoothstep(0.25, 0.85, abs(dot(sun, across)))).mul(0.5).oneMinus());
  }).ElseIf(sawn, () => {
    // Where the next block goes on there is no rind to be seen.
    const gaps = vec4(share.x, share.x.oneMinus(), share.y, share.y.oneMinus()).add(ends.oneMinus().mul(9)).toVar(), blur = max(pixel, 0.004), rim = min(min(gaps.x, gaps.y), min(gaps.z, gaps.w)).sub(fine.b.sub(0.5).mul(0.02)).sub(RIND);
    const rind = smoothstep(blur, blur.negate(), rim).toVar();
    color.assign(mix(color, bark.mul(0.72), rind.mul(0.88))); rough.assign(mix(rough, max(rough, 0.92), rind)); open.mulAssign(rind.mul(rind.oneMinus()).mul(1.2).oneMinus());
  });
}

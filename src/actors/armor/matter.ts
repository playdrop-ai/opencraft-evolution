/** Shader graph of the armor: which pieces show, and what leather, iron, gold and diamond look like in each look. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { StyleId } from "../../contract";
import type { FrameNodes, N } from "../../render/types";
import type { ActorNodes } from "../draw/nodes";
import type { PosePalette } from "../draw/palette";
import { finishNodes, skinned } from "../people/surface";
import { classicSheet } from "./classic";
import { MADE, type Made } from "./worn";

const { attribute, cameraViewMatrix, cross, dFdx, dFdy, dot, float, floor, Fn, fwidth, int, mix, mx_noise_float, normalLocal, positionGeometry, positionView, smoothstep, step, texture, transformDirection, uniformArray, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** Colour, roughness and metal of a sheet, its edge, its straps and its rivets. */
type Matter = readonly [color: string, rough: number, metal: number];
const STRAP: Matter = ["#4d3222", 0.72, 0];
/** Painted looks: quieter than the drawing of the item, because whole sheets of it stand in full light. */
const PAINT: Record<Made, readonly [sheet: string, edge: string, stud: string]> = { leather: ["#855735", "#5b3822", "#c79a55"], iron: ["#9298a3", "#c3c8d0", "#7c828d"], gold: ["#e0a62e", "#f7d65a", "#b97a1c"], diamond: ["#35b9ba", "#8fe9e4", "#1f9196"] };
const painted = (made: Made): readonly Matter[] => { const [sheet, edge, stud] = PAINT[made], [rough, metal] = made === "leather" ? [0.62, 0] : made === "diamond" ? [0.2, 0.15] : [0.34, 0.7]; return [[sheet, rough, metal], [edge, rough, metal], made === "leather" ? ["#3a2114", 0.7, 0] : STRAP, [stud, rough, metal]]; };
/** Under a real sun: polished but used iron, thin gold over bronze, a stone as pale as ice, tanned hide. */
const TRUE: Record<Made, readonly Matter[]> = {
  leather: [["#4d3423", 0.52, 0], ["#33221a", 0.56, 0], ["#241812", 0.6, 0], ["#8d7444", 0.36, 1]], iron: [["#b9bbbd", 0.36, 1], ["#c9cacc", 0.27, 1], STRAP, ["#a9a7a2", 0.32, 1]],
  gold: [["#e9b956", 0.31, 1], ["#f6cf78", 0.22, 1], STRAP, ["#c99a3e", 0.3, 1]], diamond: [["#6f97a0", 0.13, 0.72], ["#a9c8cd", 0.12, 0.8], ["#22333b", 0.5, 0], ["#c6dcdf", 0.1, 0.8]],
};
const table = (look: StyleId): readonly Matter[] => MADE.flatMap((made) => (look === "real" ? TRUE[made] : painted(made)));

let sheet: THREE.DataTexture | null = null;
function drawing(): THREE.DataTexture {
  if (sheet) return sheet;
  const { data, width, height } = classicSheet(); sheet = new THREE.DataTexture(data, width, height); sheet.colorSpace = THREE.SRGBColorSpace; sheet.needsUpdate = true;
  return sheet;
}

export function mailNodes(look: StyleId, palette: PosePalette, frame: Partial<Pick<FrameNodes, "daylight">>): ActorNodes {
  const s = skinned(palette), kind = attribute("kind", "vec4") as N, piece = int(kind.x.add(0.5)) as N, sub = int(kind.y.add(0.5)) as N;
  const share = uniformArray([1, 5, 25, 125], "float") as N;
  // One digit for each piece; 0 folds all its corners into one point, so nothing of it is drawn.
  const digit = Fn(() => { const code = floor(s.read(s.base).z.add(0.5)).toVar(); return floor(code.div(share.element(piece)).add(0.001)).mod(5); })() as N;
  const worn = step(0.5, digit) as N, position = s.position.mul(worn) as N, before = s.before.mul(worn) as N;
  const print = step(3.5, kind.y) as N;
  const row = digit.sub(1).max(0) as N, slot = int(row.mul(4).add(0.5)).add(print.greaterThan(0.5).select(int(0), sub)) as N, all = table(look);
  const paint = uniformArray(all.map(([c, r]) => { const k = new THREE.Color(c); return new THREE.Vector4(k.r, k.g, k.b, r); }), "vec4") as N, more = uniformArray(all.map(([, , m]) => m), "float") as N;
  let normal = varying(transformDirection(cameraViewMatrix, normalLocal), "vActorNormal").normalize() as N;
  const flat = normal, eye = positionView.negate().normalize() as N, inside = step(dot(flat, eye), 0) as N;
  if (look === "pixel") {
    const uv = varying(vec4(kind.z.div(64), kind.w.add(row.mul(64)).div(256), print, float(0)), "vMailUv") as N, c = texture(drawing()).sample(uv.xy) as N, plain = varying(paint.element(slot), "vMailPaint") as N;
    normal = normal.add(eye.mul(dot(flat, eye).negate().max(0).mul(2))).normalize();
    return finishNodes(look, frame, { ...s, position, before, normal, color: mix(plain.rgb, c.rgb, uv.z).mul(inside.mul(-0.45).add(1)), rough: float(0.6), metal: float(0), open: float(1), clear: mix(float(1), step(0.5, c.a), uv.z) });
  }
  const a = varying(paint.element(slot), "vMailPaint") as N, b = varying(vec4(more.element(slot), row, kind.z.min(1), kind.w.min(1)), "vMailMatter") as N, rest = varying(vec4(positionGeometry, float(sub)), "vMailRest") as N;
  const at = rest.xyz as N, hide = step(b.y, 0.5) as N, stone = step(2.5, b.y) as N; let color = a.rgb as N, rough = a.w as N, metal = b.x as N, open = b.z as N;
  if (look === "voxel") {
    color = color.mul(b.w.mul(0.2).add(0.9)); open = float(1);
  } else if (look === "toon") {
    open = open.mul(0.5).add(0.5) as N;
  } else {
    // Hammer marks in the sheet, fine scratches, and grime where little light falls. Hide has pores, stone is cut in facets.
    const n1 = mx_noise_float(at.mul(26)) as N, n2 = mx_noise_float(at.mul(vec3(310, 90, 310))) as N, n3 = mx_noise_float(at.mul(420)) as N, near = smoothstep(0.012, 0.002, fwidth(at).length()) as N;
    const height = mix(n1.mul(0.0007).add(n2.mul(0.00006).mul(near)), n1.mul(0.0008).add(n3.mul(0.00028).mul(near)), hide) as N;
    normal = bump(normal, height.mul(stone.oneMinus()));
    color = color.mul(mix(n2.mul(0.05).add(n1.mul(0.05)).add(0.97), n3.mul(0.2).add(n1.mul(0.22)).add(0.95), hide)).mul(smoothstep(0.2, 0.9, open).mul(0.35).add(0.65)) as N;
    rough = rough.add(n1.mul(0.1)).add(n2.mul(0.05)).clamp(0.06, 0.95) as N;
  }
  if (look !== "voxel") {
    // Flat pieces of a cut stone instead of a smooth sheet.
    const facet = cross(dFdx(positionView), dFdy(positionView)).normalize() as N, face = facet.mul(dot(facet, flat).sign()) as N;
    normal = mix(normal, face, stone.mul(0.92)).normalize();
  }
  normal = normal.add(eye.mul(dot(flat, eye).negate().add(0.03).max(0).mul(1.8))).normalize();
  const deep = inside.mul(0.65).oneMinus() as N;
  return finishNodes(look, frame, { ...s, position, before, normal, color: color.mul(deep), rough: mix(rough, float(0.85), inside), metal: metal.mul(inside.oneMinus()), open: open.mul(deep), shine: undefined });
}
function bump(n: N, height: N): N {
  const px = dFdx(positionView) as N, py = dFdy(positionView) as N, r1 = cross(py, n) as N, r2 = cross(n, px) as N, det = dot(px, r1) as N, grad = r1.mul(dFdx(height)).add(r2.mul(dFdy(height))).mul(det.sign()) as N;
  return det.abs().max(1e-9).mul(n).sub(grad).normalize();
}

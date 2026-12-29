/** Materials for creatures, held things, drops and particles. They fill the same light cell as the ground. */
import * as THREE from "three/webgpu";
import type { FrameNodes, ObjectLook } from "../../types";
import { cell } from "./cell";
import { useCell } from "./surface";
import { Fn, cameraViewMatrix, clamp, faceDirection, fract, max, mix, normalize, normalLocal, positionWorld, transformNormalToView, uniform, vec3, vec4, vertexColor, linear, type N } from "./tsl";

const OPEN = new THREE.Vector4(1, 0, 0, 0);
type Frame = { object: THREE.Object3D };
const perObject = (start: unknown, read: (o: THREE.Object3D) => unknown): N => (uniform(start) as N).onObjectUpdate((f: Frame) => read(f.object));

export function objectMaterial(look: ObjectLook, nodes: FrameNodes): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial(), solid = look.opacity === undefined || look.opacity >= 1;
  m.name = `real-object${solid ? "" : "-veil"}`;
  if (look.diffuseOnly) m.userData.diffuseOnly = true;
  m.userData.loose = true; // No face of a block: light.ts asks for its light where it stands.
  const light: N = look.lightNode ?? perObject(OPEN.clone(), (o) => (o.userData.light as THREE.Vector4 | undefined) ?? OPEN);
  const hurt: N = perObject(0, (o) => (o.userData.hurt as number | undefined) ?? 0);
  const hex = typeof look.color === "number" ? `#${look.color.toString(16).padStart(6, "0")}` : look.color;
  const base = hex ? vec3(...linear(hex)) : vec3(1), glow = look.glow ?? 0, metal = look.metal ?? 0;
  if (look.positionNode) (m as unknown as Record<string, N>).positionNode = look.positionNode;
  m.colorNode = Fn(() => {
    let paint: N = look.colorNode ? vec4(look.colorNode).mul(vec4(base, 1)) : vec4(base, 1);
    if (look.vertexColors) paint = paint.mul(vec4(vertexColor().rgb, 1));
    paint = paint.toVar();
    // The same step from paint to matter as the ground takes, plus a trace of unevenness so skin and cloth are not plastic.
    // It stands still in the world, so on one's own hands, which bring a grain of their own, it would crawl over the skin at every step.
    const mine = (look as { actor?: { own?: N } }).actor?.own, grain = fract(positionWorld.dot(vec3(12.9, 78.2, 37.7)).sin().mul(43758.5)).sub(0.5).mul(mine ? mine.oneMinus().mul(0.03) : 0.03);
    const matter = mix(paint.rgb.mul(metal > 0.4 ? 1 : 0.72), vec3(0.5, 0.03, 0.02), hurt.mul(0.6));
    const view = normalize(transformNormalToView(normalLocal)).mul(look.doubleSided ? faceDirection : 1), n = normalize(view.x.mul(row(0)).add(view.y.mul(row(1))).add(view.z.mul(row(2)))).toVar();
    cell.sky.assign(light.x); cell.lamp.assign(light.yzw); cell.open.assign(1); cell.thin.assign(solid ? (look.doubleSided ? 0.18 : 0.04) : 0.5); cell.relief.assign(1);
    cell.normal.assign(n); cell.face.assign(n); cell.rough.assign(clamp((look.rough ?? 0.8), 0.08, 1)); cell.metal.assign(metal);
    cell.glow.assign(paint.rgb.mul(glow * 2.2).add(vec3(0.5, 0.02, 0.01).mul(hurt).mul(0.4)));
    return vec4(max(matter.add(grain.mul(matter)), vec3(0.003)), paint.a);
  })();
  useCell(m, nodes, solid, look.wasNode);
  if (look.doubleSided) m.side = THREE.DoubleSide;
  if (!solid) { m.transparent = m.forceSinglePass = true; m.depthWrite = false; m.opacity = look.opacity!; } else m.fog = false;
  return m;
}
/** Rows of the inverse view rotation: view space back to world space. */
const row = (i: number): N => vec3(cameraViewMatrix.element(0).element(i), cameraViewMatrix.element(1).element(i), cameraViewMatrix.element(2).element(i));

/**
 * One sun shadow map around the player. The style owns it, rather than using three's light, so that its pipelines can
 * be built ahead of time and so that it is drawn only when something in it has changed: see core/shadow-beat.ts.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import type { N, QualityProfile, TerrainView } from "../../types";
import { SHADOW_LAYER } from "../../types";
import { ShadowBeat, landStamp } from "../../core/shadow-beat";
import { clamp, float, smoothstep, texture, uniform, vec2, vec4 } from "../../core/tsl";

/** Blocks between the shadow camera and the middle of the map; covers the tallest cliff seen at a low sun. */
const BACK = 150;
/**
 * Height of the sun, as in `sunDir.y`, under which its light on the land does not sink. The disc goes on down, but light
 * from the very horizon would leave every valley in one shadow. This way evening shadows are a good twice as long as
 * things are high, and gold lies between them.
 */
export const LOW_SUN = 0.44;

/** Radians the eye may turn, and how much wider it may see, before the map is drawn again: it holds no casters far outside the view. */
const TURN = 0.17, WIDER = 1.06;
const view = new THREE.Frustum(), clip = new THREE.Matrix4(), ball = new THREE.Vector3();

/**
 * True when nothing in a ball of land can throw a shadow into the picture: the ball, and the way its shadow takes, lie
 * outside one and the same side of the view. The room around it covers what the eye may turn and walk until the next map.
 */
export function shadowUnseen(frustum: THREE.Frustum, eye: THREE.Vector3, middle: THREE.Vector3, radius: number, light: THREE.Vector3): boolean {
  const room = radius + 3 + middle.distanceTo(eye) * 0.2, way = BACK * 2;
  return frustum.planes.some((p) => { const at = p.distanceToPoint(middle); return Math.max(at, at - p.normal.dot(light) * way) < -room; });
}

export class SunShadow {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, BACK * 2);
  readonly target: THREE.RenderTarget;
  /** Casters of terrain live in their own scene; movable objects come from the main scene by layer. */
  readonly scene = new THREE.Scene();
  /** Blocks from the middle of the view to the last shadow. The map itself is a little wider. */
  radius = 48;
  private readonly matrix = uniform(new THREE.Matrix4());
  private readonly texel = uniform(1 / 2048);
  private readonly reach = uniform(48);
  private readonly beat = new ShadowBeat();
  private readonly light = new THREE.Vector3(); private readonly want = new THREE.Vector3();
  /** Which way the eye looked when the map was drawn, and how wide. */
  private yaw = 0; private pitch = 0; private wide = 0;
  private on = true; private size = 16; private asleep = false;
  /** Switched off, and the map has not been written since it got its size. */
  private blank = true;

  constructor(q: QualityProfile, compares: boolean) {
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    // three compares in the shader on Android, where the driver's own compare is unreliable. That path must not filter.
    depth.minFilter = depth.magFilter = compares ? THREE.LinearFilter : THREE.NearestFilter;
    depth.name = "voxel-shadow";
    this.target = new THREE.RenderTarget(1, 1, { depthTexture: depth, depthBuffer: true, generateMipmaps: false, format: THREE.RedFormat, type: THREE.UnsignedByteType });
    this.target.texture.name = "voxel-shadow-unused";
    this.camera.layers.set(SHADOW_LAYER);
    this.scene.name = "voxel-shadow";
    this.configure(q);
  }

  configure(q: QualityProfile): void {
    this.on = q.shadowMapSize > 0;
    const size = (this.size = Math.max(16, q.shadowMapSize));
    if (!this.asleep) this.target.setSize(size, size);
    this.texel.value = 1 / size;
    this.radius = Math.max(8, Math.min(q.shadowDistance, 36));
    this.beat.fit(this.radius);
    this.blank = true;
    const wide = this.beat.radius;
    this.reach.value = this.on ? wide : 0;
    Object.assign(this.camera, { left: -wide, right: wide, top: wide, bottom: -wide });
    this.camera.updateProjectionMatrix();
  }

  /** Gives the map back while another style is on screen. The next render() makes a new one. */
  sleep(): void { this.asleep = true; this.target.setSize(1, 1); }

  /** Draws the map again when it is due. `objects` is the main scene, `solid` the plain material its objects use here. */
  render(renderer: THREE.WebGPURenderer, frame: FrameView, terrain: TerrainView, eye: THREE.PerspectiveCamera, objects: THREE.Scene, solid: THREE.Material): void {
    if (this.asleep) { this.asleep = false; this.target.setSize(this.size, this.size); this.beat.renew(); this.blank = true; }
    if (!this.on) {
      // The shaders keep the map bound, and a resized one does not exist until something is written to it.
      if (this.blank) { renderer.setRenderTarget(this.target); renderer.clear(); this.blank = false; }
      return;
    }
    if (!this.place(frame, 1 / eye.projectionMatrix.elements[0])) return;
    terrain.cull(eye, { center: this.beat.center, radius: this.beat.radius * 0.95, direction: this.beat.light, castersOnly: true });
    this.thin(eye);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    if (!this.beat.bodies) return;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    objects.overrideMaterial = solid;
    renderer.render(objects, this.camera);
    objects.overrideMaterial = null;
    renderer.autoClear = clear;
  }

  /** Leaves out land whose shadow falls beside or behind the view. At dusk that saves a few draws in a frame. */
  private thin(eye: THREE.PerspectiveCamera): void {
    view.setFromProjectionMatrix(clip.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse), eye.coordinateSystem);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh, sphere = mesh.isMesh && mesh.visible && !(mesh.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry ? mesh.geometry.boundingSphere : null;
      if (sphere && shadowUnseen(view, eye.position, ball.copy(sphere.center).add(mesh.position), sphere.radius, this.beat.light)) mesh.visible = false;
    });
  }

  /** Asks for a middle ahead of the player. False while the picture at hand will do. */
  private place(frame: FrameView, wide: number): boolean {
    const { camera, want, light, beat } = this, R = this.radius, cam = frame.camera;
    // The sun creeps on; following it in small steps keeps shadows still between them.
    const steps = 1 / 640;
    light.set(Math.round(frame.sunDir.x / steps) * steps, Math.max(LOW_SUN, Math.round(frame.sunDir.y / steps) * steps), Math.round(frame.sunDir.z / steps) * steps).normalize();
    const flat = Math.cos(cam.pitch) * R * 0.62;
    want.set(cam.x - Math.sin(cam.yaw) * flat, cam.y + Math.sin(cam.pitch) * R * 0.4, cam.z - Math.cos(cam.yaw) * flat);
    if (Math.abs(Math.sin((cam.yaw - this.yaw) / 2)) * 2 > TURN || Math.abs(cam.pitch - this.pitch) > TURN || wide > this.wide * WIDER) beat.renew();
    if (!beat.due(frame, want, light, this.size, R, landStamp(this.scene))) return false;
    this.yaw = cam.yaw; this.pitch = cam.pitch; this.wide = wide;
    camera.position.copy(beat.center).addScaledVector(beat.light, BACK);
    camera.up.set(0, 1, 0);
    camera.lookAt(beat.center);
    camera.updateMatrixWorld();
    this.matrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    return true;
  }
  /** After the first projection the renderer has set the camera's depth convention; three does the same for its lights. */
  adopt(system: THREE.CoordinateSystem): void { this.camera.coordinateSystem = system; this.camera.updateProjectionMatrix(); }

  /**
   * Sunlight at a point: 1 lit, 0 in shadow. `open` stands in beyond the map. Must be called outside If blocks, because
   * the compare sample needs every pixel of a quad.
   */
  lit(world: N, normal: N, open: N, webgpu: boolean): N {
    const texelSize = this.reach.mul(2).mul(this.texel);
    const p = this.matrix.mul(vec4(world.add(normal.mul(texelSize.mul(1.4).add(0.012))), 1)).xyz;
    const at = vec2(p.x.mul(0.5).add(0.5), float(0.5).sub(p.y.mul(0.5))), z = (webgpu ? p.z : p.z.mul(0.5).add(0.5)).sub(0.0004);
    const o = this.texel.mul(0.75), tap = (x: number, y: number) => texture(this.target.depthTexture!, at.add(vec2(o.mul(x), o.mul(y)))).compare(z);
    const sum = tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1)).mul(0.25);
    const edge = smoothstep(0.98, 0.8, this.beat.rim(p.xy)).mul(clamp(this.reach, 0, 1));
    return sum.mul(edge).add(open.mul(edge.oneMinus()));
  }
  get active(): boolean { return this.on; }

  dispose(): void { this.target.depthTexture?.dispose(); this.target.dispose(); }
}

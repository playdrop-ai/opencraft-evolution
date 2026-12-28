/** The uniforms every style reads, refreshed once a frame. */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../contract";
import type { FrameNodes } from "../types";
import { waveLight } from "../moments/wave";
import { sunAtOf, sunSideAt } from "./evening";
import { uniform } from "./tsl";

export class FrameUniforms {
  readonly nodes: FrameNodes = {
    time: uniform(0), dayPhase: uniform(0.25), daylight: uniform(1), hush: uniform(0), underwater: uniform(0),
    sunDir: uniform(new THREE.Vector3(0.4, 0.8, 0.45)), sunSide: uniform(1), sunAt: uniform(new THREE.Vector3(0.4, 0.8, 0.45)), cameraPos: uniform(new THREE.Vector3()), viewDistance: uniform(128),
    resolution: uniform(new THREE.Vector2(1280, 720)), pulse: waveLight, dig: uniform(new THREE.Vector4(0, -1e4, 0, 0)), aim: uniform(new THREE.Vector4(0, -1e4, 0, 0)),
  };

  update(frame: FrameView, viewDistance: number): void {
    const n = this.nodes, c = frame.camera, s = frame.sunDir;
    n.time.value = frame.time; n.dayPhase.value = frame.dayPhase; n.daylight.value = frame.daylight;
    n.hush.value = frame.hush; n.underwater.value = frame.underwater ? 1 : 0;
    n.sunDir.value.set(s.x, s.y, s.z).normalize(); n.sunSide.value = sunSideAt(frame.dayPhase); n.sunAt.value.copy(sunAtOf(frame.dayPhase));
    n.cameraPos.value.set(c.x, c.y, c.z);
    n.viewDistance.value = viewDistance;
    const t = frame.target;
    if (t) n.aim.value.set(t.x, t.y, t.z, 1); else n.aim.value.w = 0;
    if (t && t.dig > 0) n.dig.value.set(t.x, t.y, t.z, t.dig); else n.dig.value.w = 0;
  }
}

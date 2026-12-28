/** Only the portions of the hosted Avatar Kit used to fit a profile into the game's renderer.
 * No dependency on its renderer or material implementation survives fitting. */
import type * as THREE from "three/webgpu";
import type { Skin } from "../../../content/avatars";
import type { BodySockets, Pose, RestSkeleton } from "../kit-types";

export interface EquippedCharacter {
  readonly object: THREE.Object3D;
  readonly height: number;
  readonly level: number;
  readonly motion: { readonly skeleton: RestSkeleton; readonly sockets: BodySockets };
  teleport(x: number, y: number, z: number, yaw: number): void;
  presentPose(pose: Pose, expression: null, dt: number): void;
  dispose(): void;
}
export interface HostedKit {
  createCharacter(request: { kind: "skin"; skin: Skin; level: number; fallback: false; remoteTimeoutMs: number }): Promise<EquippedCharacter>;
  dispose(): void;
}
export interface KitLibrary { load(): Promise<{ createAvatarKit(options: { renderer: "webgl" }): Promise<HostedKit> }> }

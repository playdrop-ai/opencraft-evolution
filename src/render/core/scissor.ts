import type * as THREE from "three/webgpu";

/** Limits a target to a column range, or opens it fully. */
export function scissor(target: THREE.RenderTarget, part: { x: number; width: number } | null): void {
  target.scissorTest = part !== null;
  if (part) target.scissor.set(part.x, 0, Math.min(part.width, target.width - part.x), target.height);
  else target.scissor.set(0, 0, target.width, target.height);
}

/** Writes the shaders of a material as three would for a graphics card, without one. For tests that read shader text. */
import * as THREE from "three/webgpu";

const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };

export function shaderText(material: THREE.Material, webgl = false, land: boolean | THREE.BufferGeometry = true): { vertex: string; fragment: string; /** Whether either stage reads this uniform. */ reads(node: unknown): boolean } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: webgl } as any) as any;
  // Match the live renderer. A disabled shadow map generates a constant in place
  // of the whole shadow node, hiding errors in both the filter and its coordinates.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.hasFeature = () => true;
  if (webgl) { renderer.backend.gl = {}; renderer.backend.extensions = { has: () => true, get: () => null }; }
  const geometry = typeof land === "boolean" ? land ? new THREE.BufferGeometry() : new THREE.PlaneGeometry() : land;
  const mesh = new THREE.Mesh(geometry, material);
  // The land packs a vertex into four whole numbers.
  if (land === true) mesh.geometry.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4));
  const b = renderer.backend.createNodeBuilder(mesh, renderer);
  b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera();
  b.build();
  const uniforms = Object.values(b.uniforms as Record<string, { node: unknown }[]>).flat().map((u) => u.node);
  return { vertex: b.vertexShader, fragment: b.fragmentShader, reads: (node) => uniforms.includes(node) };
}

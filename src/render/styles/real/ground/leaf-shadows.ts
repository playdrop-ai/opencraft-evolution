/** Far sunlight needs the exposed faces of each crown, but none of its colour, light or plant quads. */
import * as THREE from "three/webgpu";
import { LEAF_WORDS } from "../../../../world/skin";
import { SHADOW_LAYER } from "../../../types";
import { attribute, float, positionGeometry, uint, vec3, vec4, type N } from "../tsl";
import { bits } from "./shape";

/** One word per exposed face. The low eighteen bits already hold region-local x, z and y. */
export function leafFaces(leaves: Uint32Array): Uint32Array {
  let count = 0;
  for (let i = 0; i < leaves.length; i += LEAF_WORDS) {
    for (let open = (leaves[i] >>> 20) & 63; open; open &= open - 1) count++;
  }
  const result = new Uint32Array(count);
  for (let i = 0, j = 0; i < leaves.length; i += LEAF_WORDS) {
    const open = (leaves[i] >>> 20) & 63, origin = leaves[i] & 0x3ffff;
    for (let f = 0; f < 6; f++) if (open & (1 << f)) result[j++] = origin | (f << 18);
  }
  return result;
}

export function leafShadowMaterial(keep: N): THREE.NodeMaterial {
  const material = new THREE.NodeMaterial();
  material.name = "real-shadow-leaves";
  material.lights = material.fog = material.colorWrite = false;
  material.side = THREE.DoubleSide;
  const w = attribute("leafFace", "uint"), face = bits(w, 18, 7), axis = face.shiftRight(uint(1));
  const x = float(axis.equal(uint(0))), y = float(axis.equal(uint(1))), z = float(axis.equal(uint(2)));
  const edge = float(bits(face, 0, 1)).oneMinus(), u = positionGeometry.x, v = positionGeometry.y;
  material.positionNode = vec3(float(bits(w, 0, 31)), float(bits(w, 10, 255)), float(bits(w, 5, 31)))
    .add(vec3(x, y, z).mul(edge)).add(vec3(y.add(z), 0, x).mul(u)).add(vec3(0, x.add(z), y).mul(v));
  material.colorNode = vec4(0, 0, 0, 1);
  material.maskNode = keep;
  return material;
}

function faces(words: Uint32Array): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  geometry.setAttribute("leafFace", new THREE.InstancedBufferAttribute(words.length ? words : new Uint32Array(1), 1));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = words.length;
  return geometry;
}

export class LeafShadows extends THREE.Mesh<THREE.InstancedBufferGeometry> {
  private words: Uint32Array = new Uint32Array(0);

  constructor(material: THREE.Material) {
    super(faces(new Uint32Array(0)), material);
    this.name = "terrain-cutout";
    this.layers.set(SHADOW_LAYER);
    this.matrixAutoUpdate = this.matrixWorldAutoUpdate = this.frustumCulled = this.visible = false;
  }
  setLeaves(leaves: Uint32Array): void {
    if (!leaves.length && !this.words.length) return;
    const next = leafFaces(leaves);
    if (next.length === this.words.length && next.every((v, i) => this.words[i] === v)) return;
    this.words = next;
    this.rest();
  }
  rest(): void { this.geometry.dispose(); this.geometry = faces(this.words); }
  get bytes(): number { return this.words.byteLength; }
}

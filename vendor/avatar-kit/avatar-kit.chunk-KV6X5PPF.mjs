// src/lab/src/core/joints.ts
import { Quaternion, Vector3 } from "three";
var JOINTS = [
  "hips",
  "spine",
  "spine1",
  "spine2",
  "neck",
  "head",
  "shoulderL",
  "armL",
  "forearmL",
  "handL",
  "shoulderR",
  "armR",
  "forearmR",
  "handR",
  "upLegL",
  "legL",
  "footL",
  "upLegR",
  "legR",
  "footR"
];
var NJ = JOINTS.length;
var J = Object.fromEntries(JOINTS.map((name, index) => [name, index]));
var PARENT = [
  -1,
  0,
  1,
  2,
  3,
  4,
  3,
  6,
  7,
  8,
  3,
  10,
  11,
  12,
  0,
  14,
  15,
  0,
  17,
  18
];
var MIXAMO = {
  hips: "mixamorig:Hips",
  spine: "mixamorig:Spine",
  spine1: "mixamorig:Spine1",
  spine2: "mixamorig:Spine2",
  neck: "mixamorig:Neck",
  head: "mixamorig:Head",
  shoulderL: "mixamorig:LeftShoulder",
  armL: "mixamorig:LeftArm",
  forearmL: "mixamorig:LeftForeArm",
  handL: "mixamorig:LeftHand",
  shoulderR: "mixamorig:RightShoulder",
  armR: "mixamorig:RightArm",
  forearmR: "mixamorig:RightForeArm",
  handR: "mixamorig:RightHand",
  upLegL: "mixamorig:LeftUpLeg",
  legL: "mixamorig:LeftLeg",
  footL: "mixamorig:LeftFoot",
  upLegR: "mixamorig:RightUpLeg",
  legR: "mixamorig:RightLeg",
  footR: "mixamorig:RightFoot"
};
var RestSkeleton = class {
  offset;
  restPos = [];
  armLen;
  legLen;
  hipHeight;
  ankleHeight;
  height;
  /**
   * The ground one cycle of the walk and of the run covers on this body, against the lab's standard for its leg
   * length. 1 unless a body says otherwise: one whose planted feet slip forward (too high) or back (too low) sets
   * them, and the cadence of the shared gait follows (a longer stride turns over more slowly at the same speed).
   */
  stride = { walk: 1, run: 1 };
  constructor(offsets, height) {
    this.offset = offsets.map((o) => o.clone());
    for (let i = 0; i < NJ; i += 1) {
      const p = PARENT[i];
      this.restPos.push(p < 0 ? this.offset[i].clone() : this.restPos[p].clone().add(this.offset[i]));
    }
    this.armLen = this.offset[J.forearmL].length() + this.offset[J.handL].length();
    this.legLen = this.offset[J.legL].length() + this.offset[J.footL].length();
    this.hipHeight = this.restPos[J.hips].y;
    this.ankleHeight = this.restPos[J.footL].y;
    this.height = height;
  }
};
var Pose = class {
  rot = [];
  /** Hips offset from the rest position, model space, metres. */
  root = new Vector3();
  constructor() {
    for (let i = 0; i < NJ; i += 1) this.rot.push(new Quaternion());
  }
  identity() {
    for (const q of this.rot) q.identity();
    this.root.set(0, 0, 0);
    return this;
  }
  copy(other) {
    for (let i = 0; i < NJ; i += 1) this.rot[i].copy(other.rot[i]);
    this.root.copy(other.root);
    return this;
  }
  /** Blend towards `other` by `weight`, optionally per joint through `mask` (0..1 each). */
  blend(other, weight, mask2, rootWeight = 1) {
    if (weight <= 0) return this;
    for (let i = 0; i < NJ; i += 1) {
      const w = mask2 ? weight * mask2[i] : weight;
      if (w > 0) this.rot[i].slerp(other.rot[i], Math.min(1, w));
    }
    const rw = (mask2 ? mask2[J.hips] : 1) * weight * rootWeight;
    if (rw > 0) this.root.lerp(other.root, Math.min(1, rw));
    return this;
  }
};
function mask(names, value = 1) {
  const out = new Float32Array(NJ);
  for (const name of names) out[J[name]] = value;
  return out;
}
var ARM_L = ["shoulderL", "armL", "forearmL", "handL"];
var ARM_R = ["shoulderR", "armR", "forearmR", "handR"];
var MASK = {
  full: new Float32Array(NJ).fill(1),
  upper: (() => {
    const m = mask(["spine1", "spine2", "neck", "head", ...ARM_L, ...ARM_R]);
    m[J.spine] = 0.5;
    return m;
  })(),
  arms: mask([...ARM_L, ...ARM_R]),
  armR: mask(ARM_R),
  armL: mask(ARM_L),
  lower: mask(["hips", "upLegL", "legL", "footL", "upLegR", "legR", "footR"])
};
var FK = class {
  pos = [];
  rot = [];
  constructor() {
    for (let i = 0; i < NJ; i += 1) {
      this.pos.push(new Vector3());
      this.rot.push(new Quaternion());
    }
  }
  compute(skel, pose) {
    for (let i = 0; i < NJ; i += 1) {
      const p = PARENT[i];
      if (p < 0) {
        this.rot[i].copy(pose.rot[i]);
        this.pos[i].copy(skel.offset[i]).add(pose.root);
      } else {
        this.rot[i].multiplyQuaternions(this.rot[p], pose.rot[i]);
        this.pos[i].copy(skel.offset[i]).applyQuaternion(this.rot[p]).add(this.pos[p]);
      }
    }
    return this;
  }
};
var _a = new Vector3();
var _dir = new Vector3();
var _pole = new Vector3();
var _newMid = new Vector3();
var _newEnd = new Vector3();
var _cur = new Vector3();
var _want = new Vector3();
var _q = new Quaternion();
var _nUpper = new Quaternion();
var _nMid = new Quaternion();
var _inv = new Quaternion();
var _target = new Vector3();
function solveLimb(skel, pose, fk, upper, target, poleHint, weight = 1) {
  if (weight <= 0) return;
  const mid = upper + 1;
  const end = upper + 2;
  const parent = PARENT[upper];
  const l1 = skel.offset[mid].length();
  const l2 = skel.offset[end].length();
  _a.copy(fk.pos[upper]);
  _target.copy(fk.pos[end]).lerp(target, Math.min(1, weight));
  _dir.copy(_target).sub(_a);
  let d = _dir.length();
  if (d < 1e-5) return;
  _dir.multiplyScalar(1 / d);
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9995);
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _pole.copy(poleHint).addScaledVector(_dir, -poleHint.dot(_dir));
  if (_pole.lengthSq() < 1e-8) {
    _pole.copy(fk.pos[mid]).sub(_a);
    _pole.addScaledVector(_dir, -_pole.dot(_dir));
    if (_pole.lengthSq() < 1e-8) _pole.set(0, 0, 1).addScaledVector(_dir, -_dir.z);
  }
  _pole.normalize();
  _newMid.copy(_a).addScaledVector(_dir, cosA * l1).addScaledVector(_pole, sinA * l1);
  _newEnd.copy(_a).addScaledVector(_dir, d);
  _cur.copy(fk.pos[mid]).sub(_a).normalize();
  _want.copy(_newMid).sub(_a).normalize();
  _q.setFromUnitVectors(_cur, _want);
  _nUpper.multiplyQuaternions(_q, fk.rot[upper]);
  _nMid.multiplyQuaternions(_nUpper, pose.rot[mid]);
  _cur.copy(skel.offset[end]).normalize().applyQuaternion(_nMid);
  _want.copy(_newEnd).sub(_newMid).normalize();
  _q.setFromUnitVectors(_cur, _want);
  _nMid.premultiply(_q);
  const endWorld = fk.rot[end];
  if (parent >= 0) _inv.copy(fk.rot[parent]).invert();
  else _inv.identity();
  pose.rot[upper].multiplyQuaternions(_inv, _nUpper);
  _inv.copy(_nUpper).invert();
  pose.rot[mid].multiplyQuaternions(_inv, _nMid);
  _inv.copy(_nMid).invert();
  pose.rot[end].multiplyQuaternions(_inv, endWorld);
}
var _ex = new Quaternion();
var _ey = new Quaternion();
var _ez = new Quaternion();
var AX = new Vector3(1, 0, 0);
var AY = new Vector3(0, 1, 0);
var AZ = new Vector3(0, 0, 1);
var DEG = Math.PI / 180;
function eulerDeg(pitch, yaw, roll, out = new Quaternion()) {
  _ex.setFromAxisAngle(AX, pitch * DEG);
  _ey.setFromAxisAngle(AY, yaw * DEG);
  _ez.setFromAxisAngle(AZ, roll * DEG);
  return out.copy(_ey).multiply(_ex).multiply(_ez);
}
var _bx = new Vector3();
var _by = new Vector3();
var _bz = new Vector3();
function lookRotation(forward, up, out = new Quaternion()) {
  _bz.copy(forward).normalize();
  _bx.crossVectors(up, _bz);
  if (_bx.lengthSq() < 1e-8) _bx.set(1, 0, 0);
  _bx.normalize();
  _by.crossVectors(_bz, _bx);
  const m00 = _bx.x, m01 = _by.x, m02 = _bz.x;
  const m10 = _bx.y, m11 = _by.y, m12 = _bz.y;
  const m20 = _bx.z, m21 = _by.z, m22 = _bz.z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    out.set((m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s);
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    out.set(0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s);
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    out.set((m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s);
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    out.set((m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s);
  }
  return out.normalize();
}
function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}
function damp(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

// src/lab/src/body/voxel.ts
import * as THREE from "three";
var VOXEL = 1 / 64;
var FILLER = 65535;
var TONES = 3;
var TONE_SCALE = [0.9, 1, 1.07];
var FILL_SCALE = 1.9 / 0.4;
var Palette = class {
  materials = [];
  ids = /* @__PURE__ */ new Map();
  /**
   * Get or add: a name already in the palette returns its id when the colour and options are the same (so a builder
   * can ask for a material wherever it needs it, no caching by hand), and throws `palette_material_clash` when they
   * differ (two different materials under one name is a bug).
   */
  add(name, color, options = {}) {
    const def = { name, color, rough: options.rough ?? 0.85, metal: options.metal ?? 0, emissive: options.emissive ?? 0, fill: options.fill ?? 0, receiveShadow: options.receiveShadow ?? true, flat: options.flat ?? false };
    const existing = this.ids.get(name);
    if (existing) {
      const old = this.materials[existing - 1];
      const same = old.color.toLowerCase() === color.toLowerCase() && old.rough === def.rough && old.metal === def.metal && old.emissive === def.emissive && old.fill === def.fill && old.receiveShadow === def.receiveShadow && old.flat === def.flat;
      if (same) return existing;
      throw new Error(`palette_material_clash:${name} (${old.color} rough ${old.rough} metal ${old.metal} glow ${old.emissive} fill ${old.fill} flat ${old.flat}; asked ${color} rough ${def.rough} metal ${def.metal} glow ${def.emissive} fill ${def.fill} flat ${def.flat})`);
    }
    this.materials.push(def);
    this.ids.set(name, this.materials.length);
    return this.materials.length;
  }
  /** The id of a material by name, or undefined. */
  find(name) {
    return this.ids.get(name);
  }
  id(name) {
    const id = this.ids.get(name);
    if (!id) throw new Error(`palette_material_unknown:${name}`);
    return id;
  }
  get width() {
    return this.materials.length * TONES;
  }
  /** RGBA colour (sRGB bytes), roughness, metalness, glow and sky fill (0..1 as bytes) of one palette entry. */
  entryColors(recolor = {}, surface) {
    const count = this.width;
    const rgb = new Uint8Array(count * 3);
    const rough = new Uint8Array(count);
    const metal = new Uint8Array(count);
    const glow = new Uint8Array(count);
    const fill = new Uint8Array(count);
    const c = new THREE.Color();
    const hsl = { h: 0, s: 0, l: 0 };
    this.materials.forEach((material, index) => {
      const own = surface?.(material) ?? material;
      for (let tone = 0; tone < TONES; tone += 1) {
        c.set(recolor[material.name] ?? material.color);
        if (!material.flat) {
          c.getHSL(hsl);
          const shift = tone === 0 ? -0.012 : tone === 2 ? 8e-3 : 0;
          c.setHSL((hsl.h + shift + 1) % 1, Math.min(1, hsl.s * (tone === 0 ? 1.08 : 1)), Math.min(1, hsl.l * TONE_SCALE[tone]));
        }
        c.convertLinearToSRGB();
        const o = index * TONES + tone;
        rgb[o * 3] = Math.round(c.r * 255);
        rgb[o * 3 + 1] = Math.round(c.g * 255);
        rgb[o * 3 + 2] = Math.round(c.b * 255);
        rough[o] = Math.round(own.rough * 255);
        metal[o] = Math.round(own.metal * 255);
        glow[o] = Math.round(Math.min(1, material.emissive) * 255);
        fill[o] = Math.round(Math.pow(Math.min(1, material.fill), 2.2) * 255);
      }
    });
    return { rgb, rough, metal, glow, fill };
  }
};
function dataTexture(data, width, height, space) {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = space;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
var GLOW_INTENSITY = 1.9;
var METAL_ENV_BOOST = 3;
function createAtlasMaterial(palette, atlas, recolor = {}, surface) {
  const { rgb, rough, metal, glow, fill } = palette.entryColors(recolor, surface);
  const count = atlas.width * atlas.height;
  const color = new Uint8Array(count * 4);
  const surfaces = /* @__PURE__ */ new Map();
  const surfaceOf = new Uint8Array(palette.materials.length);
  const strip = [];
  const paintedShadows = [];
  for (let m = 0; m < palette.materials.length; m += 1) {
    const o = m * TONES;
    const surfaceBits = glow[o] << 24 | rough[o] << 16 | metal[o] << 8 | fill[o];
    const painted = palette.materials[m].receiveShadow === false;
    const key = surfaceBits * 2 + Number(painted);
    let surface2 = surfaces.get(key);
    if (surface2 === void 0) {
      surface2 = surfaces.size;
      if (surface2 > 255) throw new Error(`atlas_surfaces_too_many:${surface2 + 1} (glow, roughness, metalness and fill combinations; at most 256)`);
      surfaces.set(key, surface2);
      if (painted) paintedShadows.push(surface2);
      strip.push(glow[o], rough[o], metal[o], fill[o]);
    }
    surfaceOf[m] = surface2;
  }
  const count4 = Math.max(1, surfaces.size);
  let hasFill = false;
  let hasGlow = false;
  for (let i = 0; i < count; i += 1) {
    const e = atlas.entry[i];
    if (e === 0) continue;
    const o = e - 1;
    const shade = atlas.shade[i] / 255;
    const k = glow[o] > 0 || fill[o] > 0 ? 1 : shade;
    if (fill[o] > 0) hasFill = true;
    if (glow[o] > 0) hasGlow = true;
    color[i * 4] = Math.round(rgb[o * 3] * k);
    color[i * 4 + 1] = Math.round(rgb[o * 3 + 1] * k);
    color[i * 4 + 2] = Math.round(rgb[o * 3 + 2] * k);
    color[i * 4 + 3] = surfaceOf[Math.floor(o / TONES)];
  }
  const stripRows = paintedShadows.length ? 2 : 1;
  const stripData = new Uint8Array(count4 * 4 * stripRows);
  stripData.set(strip);
  for (const index of paintedShadows) stripData[(count4 + index) * 4] = 255;
  const voxelMaterials = dataTexture(stripData, count4, stripRows, THREE.NoColorSpace);
  const material = new THREE.MeshStandardMaterial({
    map: dataTexture(color, atlas.width, atlas.height, THREE.SRGBColorSpace),
    roughness: 1,
    metalness: 1
  });
  material.voxelMaterials = voxelMaterials;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.voxelMaterials = { value: voxelMaterials };
    const centroid = (chunk) => chunk.replace(/varying vec2 (v\w*Uv);/g, "centroid varying vec2 $1;");
    shader.vertexShader = shader.vertexShader.replace("#include <uv_pars_vertex>", centroid(THREE.ShaderChunk.uv_pars_vertex));
    let fragment = shader.fragmentShader.replace("#include <uv_pars_fragment>", `${centroid(THREE.ShaderChunk.uv_pars_fragment)}
uniform sampler2D voxelMaterials;`);
    fragment = fragment.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      int surfaceIndex = int( diffuseColor.a * 255.0 + 0.5 );
      vec4 voxelMaterial = texelFetch( voxelMaterials, ivec2( surfaceIndex, 0 ), 0 );
      diffuseColor.a = 1.0;`
    );
    fragment = fragment.replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness * voxelMaterial.g;");
    fragment = fragment.replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * voxelMaterial.b;");
    fragment = fragment.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
reflectedLight.indirectSpecular *= 1.0 + ${METAL_ENV_BOOST.toFixed(1)} * metalnessFactor;`);
    if (paintedShadows.length) {
      fragment = fragment.replace("#include <lights_fragment_begin>", `
        bool surfaceReceivesShadow = receiveShadow && texelFetch(voxelMaterials, ivec2(surfaceIndex, 1), 0).r < 0.5;
        #define receiveShadow surfaceReceivesShadow
        #include <lights_fragment_begin>
        #undef receiveShadow`);
    }
    if (hasGlow) {
      fragment = fragment.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if ( voxelMaterial.r > 0.0 ) {
          vec3 glowByte = floor( floor( sRGBTransferOETF( vec4( diffuseColor.rgb, 1.0 ) ).rgb * 255.0 + 0.5 ) * voxelMaterial.r + 0.5 );
          totalEmissiveRadiance += sRGBTransferEOTF( vec4( glowByte / 255.0, 1.0 ) ).rgb * ${GLOW_INTENSITY.toFixed(3)};
        }`
      );
    }
    if (hasFill) {
      fragment = fragment.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        totalEmissiveRadiance += diffuseColor.rgb * voxelMaterial.a * ${FILL_SCALE.toFixed(3)} * dot( irradiance, vec3( 0.2126, 0.7152, 0.0722 ) );`
      );
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `voxel-atlas-strip${hasGlow ? "-glow" : ""}${hasFill ? "-fill" : ""}${paintedShadows.length ? "-painted-shadow" : ""}`;
  return material;
}
function turnAbout(pivot, x, y, z) {
  const d = Math.PI / 180;
  const rotation = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x * d, y * d, z * d, "XYZ"));
  return new THREE.Matrix4().makeTranslation(pivot[0], pivot[1], pivot[2]).multiply(rotation).multiply(new THREE.Matrix4().makeTranslation(-pivot[0], -pivot[1], -pivot[2]));
}
function sq(x, y, z, cx, cy, cz, hx, hy, hz, e = 4) {
  const dx = Math.abs((x - cx) / hx);
  const dy = Math.abs((y - cy) / hy);
  const dz = Math.abs((z - cz) / hz);
  if (dx > 1 || dy > 1 || dz > 1) return false;
  return dx ** e + dy ** e + dz ** e <= 1;
}
function hash3(x, y, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
var Sculpt = class {
  constructor(voxel = VOXEL) {
    this.voxel = voxel;
  }
  volumes = [];
  /**
   * Fill one part. `fn` is called at every voxel centre inside the box
   * (model space, T-pose, metres) and returns a material id, or 0 for empty.
   */
  part(bone, min, max, fn, voxel = this.voxel) {
    const ix0 = Math.floor(min[0] / voxel);
    const iy0 = Math.floor(min[1] / voxel);
    const iz0 = Math.floor(min[2] / voxel);
    const nx = Math.max(1, Math.ceil(max[0] / voxel) - ix0);
    const ny = Math.max(1, Math.ceil(max[1] / voxel) - iy0);
    const nz = Math.max(1, Math.ceil(max[2] / voxel) - iz0);
    const data = new Uint16Array(nx * ny * nz);
    let any = false;
    for (let k = 0; k < nz; k += 1) {
      const z = (iz0 + k + 0.5) * voxel;
      for (let j = 0; j < ny; j += 1) {
        const y = (iy0 + j + 0.5) * voxel;
        for (let i = 0; i < nx; i += 1) {
          const id = fn((ix0 + i + 0.5) * voxel, y, z);
          if (id > 0) {
            data[i + nx * (j + ny * k)] = id;
            any = true;
          }
        }
      }
    }
    const volume = { bone, voxel, ox: ix0 * voxel, oy: iy0 * voxel, oz: iz0 * voxel, nx, ny, nz, data };
    if (any) this.volumes.push(volume);
    return volume;
  }
};
var FACES = [
  { n: [1, 0, 0], c: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], c: [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]] },
  { n: [0, 1, 0], c: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], c: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], c: [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]] },
  { n: [0, 0, -1], c: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] }
];
var AO_SHADE = [0.56, 0.72, 0.87, 1];
var BORDER = 1;
var MAX_RECT = 48;
function packDetailSlots(width, originalHeight, established, additions, live) {
  let height = originalHeight;
  let occupied = new Uint8Array(width * height);
  function mark(slot) {
    for (let y = slot.ay - BORDER; y < slot.ay + slot.dv + BORDER; y++) {
      occupied.fill(1, y * width + slot.ax - BORDER, y * width + slot.ax + slot.du + BORDER);
    }
  }
  for (const slot of established) if (live.has(slot)) mark(slot);
  for (const slot of additions.sort((a, b) => b.dv - a.dv || b.du - a.du)) {
    const w = slot.du + 2 * BORDER, h = slot.dv + 2 * BORDER;
    search: for (let y = 0; ; y++) {
      while (y + h > height) {
        if (height * 2 > 2048) throw new Error("detail islands exceed atlas height");
        height *= 2;
        const grown = new Uint8Array(width * height);
        grown.set(occupied);
        occupied = grown;
      }
      candidate: for (let x = 0; x + w <= width; x++) {
        for (let row = y; row < y + h; row++) {
          for (let col = x; col < x + w; col++) {
            if (occupied[row * width + col]) {
              x = col;
              continue candidate;
            }
          }
        }
        slot.ax = x + BORDER;
        slot.ay = y + BORDER;
        mark(slot);
        break search;
      }
    }
  }
  return height;
}
function meshVolumes(volumes, palette, skinned) {
  let rects = [];
  const cell = [0, 0, 0];
  let hasGlow = false;
  for (const volume of volumes) {
    const { data, voxel } = volume;
    const n = [volume.nx, volume.ny, volume.nz];
    const nx = volume.nx;
    const ny = volume.ny;
    const occupied = (i, j, k) => i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? 0 : data[i + nx * (j + ny * k)] > 0 ? 1 : 0;
    const seedX = Math.round(volume.ox / voxel);
    const seedY = Math.round(volume.oy / voxel);
    const seedZ = Math.round(volume.oz / voxel);
    const entry = new Uint16Array(data.length);
    for (let k = 0; k < n[2]; k += 1) {
      for (let j = 0; j < n[1]; j += 1) {
        for (let i = 0; i < n[0]; i += 1) {
          const index = i + nx * (j + ny * k);
          const id = data[index];
          if (id === 0 || id === FILLER) continue;
          const material = palette.materials[id - 1];
          let tone = 1;
          if (!material.flat) {
            const r = hash3(seedX + i, seedY + j, seedZ + k);
            tone = r < 0.13 ? 0 : r > 0.88 ? 2 : 1;
          }
          if (material.emissive > 0) hasGlow = true;
          entry[index] = (id - 1) * TONES + tone + 1;
        }
      }
    }
    for (let f = 0; f < FACES.length; f += 1) {
      const face = FACES[f];
      const a = face.n[0] !== 0 ? 0 : face.n[1] !== 0 ? 1 : 2;
      const u = (a + 1) % 3;
      const v = (a + 2) % 3;
      const sign = face.n[a];
      const nu = n[u];
      const nv = n[v];
      const maskEntry = new Uint16Array(nu * nv);
      const maskShade = new Uint8Array(nu * nv);
      for (let w = 0; w < n[a]; w += 1) {
        let any = false;
        for (let iv = 0; iv < nv; iv += 1) {
          for (let iu = 0; iu < nu; iu += 1) {
            cell[a] = w;
            cell[u] = iu;
            cell[v] = iv;
            let e = entry[cell[0] + nx * (cell[1] + ny * cell[2])];
            let value = 0;
            if (e !== 0) {
              if (volume.facePaint) {
                const id = volume.facePaint(f, cell[0], cell[1], cell[2]);
                if (id > 0) e = (id - 1) * TONES + 2;
              }
              cell[a] = w + sign;
              if (!occupied(cell[0], cell[1], cell[2])) {
                let total = 0;
                for (let c = 0; c < 4; c += 1) {
                  const su = c === 0 || c === 3 ? -1 : 1;
                  const sv = c < 2 ? -1 : 1;
                  cell[u] = iu + su;
                  cell[v] = iv;
                  const side1 = occupied(cell[0], cell[1], cell[2]);
                  cell[u] = iu;
                  cell[v] = iv + sv;
                  const side2 = occupied(cell[0], cell[1], cell[2]);
                  cell[u] = iu + su;
                  const diagonal = occupied(cell[0], cell[1], cell[2]);
                  total += AO_SHADE[side1 && side2 ? 0 : 3 - (side1 + side2 + diagonal)];
                }
                cell[u] = iu;
                cell[v] = iv;
                cell[a] = w;
                value = e;
                const contact = volume.faceShade?.(f, cell[0], cell[1], cell[2]) ?? 1;
                maskShade[iu + nu * iv] = Math.round(total / 4 * Math.min(1, Math.max(0, contact)) * 255);
                any = true;
              }
            }
            maskEntry[iu + nu * iv] = value;
          }
        }
        if (!any) continue;
        for (let iv = 0; iv < nv; iv += 1) {
          for (let iu = 0; iu < nu; ) {
            if (maskEntry[iu + nu * iv] === 0) {
              iu += 1;
              continue;
            }
            let du = 1;
            while (iu + du < nu && du < MAX_RECT && maskEntry[iu + du + nu * iv] !== 0) du += 1;
            let dv = 1;
            grow: while (iv + dv < nv && dv < MAX_RECT) {
              for (let k = 0; k < du; k += 1) {
                if (maskEntry[iu + k + nu * (iv + dv)] === 0) break grow;
              }
              dv += 1;
            }
            const rectEntry = new Uint16Array(du * dv);
            const rectShade = new Uint8Array(du * dv);
            for (let j = 0; j < dv; j += 1) {
              for (let k = 0; k < du; k += 1) {
                const m = iu + k + nu * (iv + j);
                rectEntry[k + du * j] = maskEntry[m];
                rectShade[k + du * j] = maskShade[m];
                maskEntry[m] = 0;
              }
            }
            rects.push({ volume, face: f, w, iu, iv, du, dv, entry: rectEntry, shade: rectShade });
            iu += du;
          }
        }
      }
    }
  }
  const slots = [];
  const slotOf = /* @__PURE__ */ new Map();
  const additions = rects.filter((rect) => rect.volume.atlasLayer === "detail");
  const packingRects = additions.length ? [...rects.filter((rect) => rect.volume.atlasLayer !== "detail"), ...additions] : rects;
  let established = 0;
  for (const rect of packingRects) {
    const { entry: re, shade: rs } = rect;
    let uniform = true;
    for (let t = 1; t < re.length && uniform; t += 1) if (re[t] !== re[0] || rs[t] !== rs[0]) uniform = false;
    const key = uniform ? `u${re[0]}/${rs[0]}` : `${rect.du}x${rect.dv}:${re.join(",")}/${rs.join(",")}`;
    let slot = slotOf.get(key);
    if (!slot) {
      slot = uniform ? { du: 1, dv: 1, entry: re.subarray(0, 1), shade: rs.subarray(0, 1), ax: 0, ay: 0 } : { du: rect.du, dv: rect.dv, entry: re, shade: rs, ax: 0, ay: 0 };
      slotOf.set(key, slot);
      slots.push(slot);
    }
    rect.slot = slot;
    if (rect.volume.atlasLayer !== "detail") established = slots.length;
  }
  const B = BORDER;
  const order = slots.slice(0, established).sort((p, q) => q.dv - p.dv || q.du - p.du);
  const widest = order.reduce((w, slot) => Math.max(w, slot.du + 2 * B), 1);
  const pack = (width2, place) => {
    let x = 0;
    let y = 0;
    let shelf = 0;
    for (const slot of order) {
      if (x + slot.du + 2 * B > width2) {
        x = 0;
        y += shelf;
        shelf = 0;
      }
      if (place) {
        slot.ax = x + B;
        slot.ay = y + B;
      }
      x += slot.du + 2 * B;
      shelf = Math.max(shelf, slot.dv + 2 * B);
    }
    return Math.max(16, Math.ceil((y + shelf) / 16) * 16);
  };
  let width = 64;
  let best = Infinity;
  for (let w = 64; w <= 2048; w *= 2) {
    if (w < widest) continue;
    const h = pack(w, false);
    if (h > 2048) continue;
    if (w * h < best) {
      best = w * h;
      width = w;
    }
  }
  const originalHeight = pack(width, true);
  let height = originalHeight;
  if (volumes.some((volume) => volume.atlasLayer === "layout")) {
    rects = rects.filter((rect) => rect.volume.atlasLayer !== "layout");
  }
  if (additions.length) {
    const live = new Set(rects.map((rect) => rect.slot));
    height = packDetailSlots(width, originalHeight, order, slots.slice(established), live);
  }
  const atlas = { width, height, entry: new Uint16Array(width * height), shade: new Uint8Array(width * height), hasGlow };
  for (const slot of slots) {
    const { du, dv } = slot;
    for (let j = 0; j < dv; j += 1) {
      const row = (slot.ay + j) * width + slot.ax;
      atlas.entry.set(slot.entry.subarray(j * du, (j + 1) * du), row);
      atlas.shade.set(slot.shade.subarray(j * du, (j + 1) * du), row);
    }
    for (let j = -B; j < dv + B; j += 1) {
      for (let i = -B; i < du + B; i += 1) {
        if (i >= 0 && i < du && j >= 0 && j < dv) continue;
        const src = Math.min(du - 1, Math.max(0, i)) + du * Math.min(dv - 1, Math.max(0, j));
        const o = (slot.ay + j) * width + slot.ax + i;
        atlas.entry[o] = slot.entry[src];
        atlas.shade[o] = slot.shade[src];
      }
    }
  }
  const count = rects.length * 4;
  const positions = new Float32Array(count * 3);
  const normals = new Int8Array(count * 3);
  const expanded = height !== originalHeight;
  const uvs = expanded ? new Float32Array(count * 2) : new Uint16Array(count * 2);
  const skinIndex = skinned ? new Uint8Array(count * 4) : null;
  const skinWeight = skinned ? new Uint8Array(count * 4) : null;
  const indices = count > 65535 ? new Uint32Array(rects.length * 6) : new Uint16Array(rects.length * 6);
  const corner = [0, 0, 0];
  const INSET = 0.02;
  const turned = new THREE.Vector3();
  const turnedNormal = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const normalMatrices = /* @__PURE__ */ new Map();
  rects.forEach((rect, r) => {
    const { volume, du, dv } = rect;
    let normalMatrix;
    if (volume.matrix) {
      normalMatrix = normalMatrices.get(volume);
      if (!normalMatrix) {
        normalMatrix = new THREE.Matrix3().getNormalMatrix(volume.matrix);
        normalMatrices.set(volume, normalMatrix);
      }
    }
    const face = FACES[rect.face];
    const a = face.n[0] !== 0 ? 0 : face.n[1] !== 0 ? 1 : 2;
    const u = (a + 1) % 3;
    const v = (a + 2) % 3;
    const slot = rect.slot;
    const origin = [volume.ox, volume.oy, volume.oz];
    for (let c = 0; c < 4; c += 1) {
      const bits = face.c[c];
      corner[a] = rect.w + bits[a];
      corner[u] = rect.iu + bits[u] * du;
      corner[v] = rect.iv + bits[v] * dv;
      const o = r * 4 + c;
      positions[o * 3] = origin[0] + corner[0] * volume.voxel;
      positions[o * 3 + 1] = origin[1] + corner[1] * volume.voxel;
      positions[o * 3 + 2] = origin[2] + corner[2] * volume.voxel;
      normals[o * 3] = face.n[0] * 127;
      normals[o * 3 + 1] = face.n[1] * 127;
      normals[o * 3 + 2] = face.n[2] * 127;
      const tx = slot.ax + (bits[u] ? slot.du - INSET : INSET);
      const ty = slot.ay + (bits[v] ? slot.dv - INSET : INSET);
      const qu = Math.round(tx / width * 65535);
      const qv = Math.round(ty / originalHeight * 65535);
      uvs[o * 2] = expanded ? qu / 65535 : qu;
      uvs[o * 2 + 1] = expanded ? qv / 65535 * (originalHeight / height) : qv;
      if (skinIndex && skinWeight) {
        skinIndex[o * 4] = volume.bone;
        const blend = volume.blend;
        if (blend) {
          const t = Math.min(1, Math.max(0, (positions[o * 3 + blend.axis] - blend.from) / (blend.to - blend.from)));
          const second = Math.round(t * 255);
          skinIndex[o * 4 + 1] = blend.bone2;
          skinWeight[o * 4] = 255 - second;
          skinWeight[o * 4 + 1] = second;
        } else {
          skinWeight[o * 4] = 255;
        }
      }
      if (volume.matrix && normalMatrix) {
        turned.set(positions[o * 3], positions[o * 3 + 1], positions[o * 3 + 2]).applyMatrix4(volume.matrix);
        positions[o * 3] = turned.x;
        positions[o * 3 + 1] = turned.y;
        positions[o * 3 + 2] = turned.z;
        turnedNormal.set(face.n[0], face.n[1], face.n[2]).applyMatrix3(normalMatrix).normalize();
        normals[o * 3] = Math.round(turnedNormal.x * 127);
        normals[o * 3 + 1] = Math.round(turnedNormal.y * 127);
        normals[o * 3 + 2] = Math.round(turnedNormal.z * 127);
      }
      if (volume.fitPoint) {
        turned.fromArray(positions, o * 3);
        volume.fitPoint(turned);
        turned.toArray(positions, o * 3);
      }
    }
    const base = r * 4;
    if (volume.fitPoint) {
      turned.fromArray(positions, base * 3);
      edge.fromArray(positions, (base + 1) * 3).sub(turned);
      turnedNormal.fromArray(positions, (base + 2) * 3).sub(turned);
      edge.cross(turnedNormal);
      if (edge.lengthSq() < 1e-16) {
        edge.fromArray(positions, (base + 2) * 3).sub(turned);
        turnedNormal.fromArray(positions, (base + 3) * 3).sub(turned);
        edge.cross(turnedNormal);
      }
      edge.normalize().multiplyScalar(127).round();
      for (let c = 0; c < 4; c++) edge.toArray(normals, (base + c) * 3);
    }
    indices.set([base, base + 1, base + 2, base, base + 2, base + 3], r * 6);
  });
  let drawn = indices;
  if (volumes.some((volume) => volume.fitPoint)) {
    const keep = [];
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
    for (let t = 0; t < indices.length; t += 3) {
      p0.fromArray(positions, indices[t] * 3);
      p1.fromArray(positions, indices[t + 1] * 3).sub(p0);
      p2.fromArray(positions, indices[t + 2] * 3).sub(p0);
      if (p1.cross(p2).lengthSq() >= 1e-16) keep.push(indices[t], indices[t + 1], indices[t + 2]);
    }
    if (keep.length !== indices.length) drawn = indices instanceof Uint32Array ? Uint32Array.from(keep) : Uint16Array.from(keep);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3, true));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2, !expanded));
  if (skinIndex && skinWeight) {
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4, true));
  }
  geometry.setIndex(new THREE.BufferAttribute(drawn, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, triangles: drawn.length / 3, atlas };
}
var _origin = new THREE.Vector3();
var _parentQ = new THREE.Quaternion();
var _restDir = new THREE.Vector3();
var _dir2 = new THREE.Vector3();
var _vel = new THREE.Vector3();
var _swing = new THREE.Quaternion();
var _up = new THREE.Vector3(0, 1, 0);
var _scale = new THREE.Vector3();
var _pos = new THREE.Vector3();
var VoxelBody = class {
  /** `material` is shared between copies of the same colour variant (see characters.ts). */
  constructor(built, material) {
    this.built = built;
    this.skel = built.skel;
    this.face = built.face;
    this.faceLook = built.faceLook;
    this.sockets = built.sockets;
    this.swordR = built.swordR;
    this.gripScale = built.gripScale;
    this.stats = { triangles: built.triangles, draws: 1 };
    for (let i = 0; i < NJ; i += 1) {
      const bone = new THREE.Bone();
      bone.name = JOINTS[i];
      bone.position.copy(built.skel.offset[i]);
      this.bones.push(bone);
      if (PARENT[i] >= 0) this.bones[PARENT[i]].add(bone);
    }
    const restOf = (index) => index < NJ ? built.skel.restPos[index] : built.extras[index - NJ].pos;
    for (const extra of built.extras) {
      const bone = new THREE.Bone();
      bone.name = extra.name;
      bone.position.copy(extra.pos).sub(restOf(extra.parent));
      this.bones[extra.parent].add(bone);
      this.bones.push(bone);
      if (extra.collar) this.collar = { bone, rest: bone.position.clone(), ...extra.collar };
      if (extra.spring) {
        const restDir = extra.spring.tip.clone().sub(extra.pos);
        const length = restDir.length();
        this.springs.push({
          bone,
          restDir: restDir.normalize(),
          length,
          tip: new THREE.Vector3(),
          previous: new THREE.Vector3(),
          ready: false,
          stiffness: extra.spring.stiffness,
          damping: extra.spring.damping,
          gravity: extra.spring.gravity
        });
      }
    }
    this.restHips = built.skel.offset[J.hips].clone();
    this.object.add(this.bones[0]);
    this.object.updateMatrixWorld(true);
    const mesh = new THREE.SkinnedMesh(built.geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.object.add(mesh);
    mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh = mesh;
  }
  kind = "voxel";
  object = new THREE.Group();
  skel;
  face;
  faceLook;
  sockets;
  swordR;
  gripScale;
  stats;
  mesh;
  bones = [];
  restHips;
  springs = [];
  collar;
  apply(pose, _fk) {
    for (let i = 0; i < NJ; i += 1) this.bones[i].quaternion.copy(pose.rot[i]);
    this.bones[J.hips].position.copy(this.restHips).add(pose.root);
    if (this.collar) {
      const { bone, rest, jawHalfWidth, jawHalfDepth, maxDrop } = this.collar;
      _swing.multiplyQuaternions(pose.rot[J.neck], pose.rot[J.head]);
      _dir2.copy(_up).applyQuaternion(_swing);
      _parentQ.setFromUnitVectors(_up, _dir2);
      bone.quaternion.identity().slerp(_parentQ, 0.24);
      _dir2.copy(_up).applyQuaternion(_swing.conjugate());
      const cornerDrop = Math.abs(_dir2.x) * jawHalfWidth + Math.abs(_dir2.z) * jawHalfDepth;
      bone.position.copy(rest);
      bone.position.y -= Math.min(maxDrop, Math.max(0, 0.72 * cornerDrop - 0.08 * maxDrop));
    }
  }
  setHeadVisible(visible) {
    this.bones[J.head].scale.setScalar(visible ? 1 : 1e-3);
  }
  update(dt) {
    if (this.springs.length === 0) return;
    this.object.updateWorldMatrix(true, true);
    const step = Math.min(dt, 1 / 30);
    for (const spring of this.springs) {
      const bone = spring.bone;
      const parent = bone.parent;
      parent.matrixWorld.decompose(_pos, _parentQ, _scale);
      _origin.setFromMatrixPosition(bone.matrixWorld);
      const length = spring.length * _scale.x;
      _restDir.copy(spring.restDir).applyQuaternion(_parentQ);
      if (!spring.ready) {
        spring.tip.copy(_origin).addScaledVector(_restDir, length);
        spring.previous.copy(spring.tip);
        spring.ready = true;
      }
      _vel.copy(spring.tip).sub(spring.previous).multiplyScalar(Math.max(0, 1 - spring.damping * step * 60));
      if (_vel.lengthSq() > length * length * 4) _vel.set(0, 0, 0);
      spring.previous.copy(spring.tip);
      spring.tip.add(_vel);
      spring.tip.y -= spring.gravity * step * step * _scale.x;
      _dir2.copy(_origin).addScaledVector(_restDir, length).sub(spring.tip);
      spring.tip.addScaledVector(_dir2, Math.min(1, spring.stiffness * step * 60));
      _dir2.copy(spring.tip).sub(_origin);
      if (_dir2.lengthSq() < 1e-10) _dir2.copy(_restDir);
      _dir2.normalize();
      if (_dir2.dot(_restDir) < 0.26) _dir2.lerp(_restDir, 0.5).normalize();
      spring.tip.copy(_origin).addScaledVector(_dir2, length);
      _swing.setFromUnitVectors(_restDir, _dir2);
      bone.quaternion.copy(_parentQ).invert().multiply(_swing).multiply(_parentQ);
      bone.updateMatrixWorld(true);
    }
  }
  dispose() {
    this.mesh.skeleton.dispose();
    this.object.clear();
  }
};

export {
  JOINTS,
  NJ,
  J,
  PARENT,
  MIXAMO,
  RestSkeleton,
  Pose,
  MASK,
  FK,
  solveLimb,
  eulerDeg,
  lookRotation,
  smoothstep,
  damp,
  clamp,
  VOXEL,
  FILLER,
  Palette,
  createAtlasMaterial,
  turnAbout,
  sq,
  hash3,
  Sculpt,
  meshVolumes,
  VoxelBody
};

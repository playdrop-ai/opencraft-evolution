/**
 * Runs the vertex and the pixel stage of a material on the processor. three writes the WGSL of both exactly as it does for the graphics card; here the entry
 * point is turned into a compute shader that reads its inputs from buffers and writes what it hands on into others, and `wgsl-run.ts` runs that.
 * So a test can ask where a blade or a leaf really stands, and what colour a pixel of it really has, instead of trusting a second copy of the sum.
 *
 * Left out on this road: the slopes from pixel to pixel (they are 0, and pictures are read at the level named in `lod`) and the lights of a scene.
 */
import * as THREE from "three/webgpu";
import { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Numbers = Float32Array | Uint32Array;
interface Slot { name: string; size: number; whole: boolean }
const PARAM = /@location\(\s*\d+\s*\)\s*(?:@interpolate\([^)]*\)\s*)?(\w+)\s*:\s*(vec([234])<(f32|u32|i32)>|f32|u32|i32)/g, BUILTIN = /@builtin\(\s*(\w+)\s*\)\s*(\w+)\s*:\s*[\w<>]+/g;
const slots = (text: string): Slot[] => [...text.matchAll(PARAM)].map((m) => ({ name: m[1], size: Number(m[3] ?? 1), whole: (m[4] ?? m[2]) !== "f32" }));
const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };
let renderer: any = null;

/** Both stages of a material on a geometry. `camera` is the one the uniforms of the camera are taken from. */
export class Stages {
  readonly vertex: Stage; readonly pixel: Stage; readonly mesh: THREE.Mesh;
  constructor(material: THREE.Material, geometry: THREE.BufferGeometry, readonly camera = new THREE.PerspectiveCamera(), properties: readonly string[] = []) {
    renderer ??= Object.assign(new THREE.WebGPURenderer({ canvas } as any), { hasFeature: () => true });
    this.mesh = new THREE.Mesh(geometry, material);
    const b = renderer.backend.createNodeBuilder(this.mesh, renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = camera; b.build();
    this.vertex = new Stage(b, "vertex", this, []); this.pixel = new Stage(b, "fragment", this, properties);
  }
}

export class Stage {
  readonly inputs: Slot[]; readonly outputs: Slot[]; readonly text: string;
  /** Uniforms are read afresh at every run. */
  private readonly cpu = new CpuCompute() as any;
  private readonly node: any; private readonly bound: { name: string; value: { array: Numbers; itemSize: number; count: number } }[] = [];
  private room = 0; private readonly each: Slot[];

  /** `properties`: names of values of the pixel stage (`realNormal`) that come out beside its colour. */
  constructor(builder: any, stage: "vertex" | "fragment", of: Stages, properties: readonly string[]) {
    let text = (stage === "vertex" ? builder.vertexShader : builder.fragmentShader) as string; const at = text.indexOf(`@${stage}`), head = text.slice(0, at), open = text.indexOf("{", at), sign = text.slice(at, open), body = text.slice(open + 1);
    this.inputs = slots(sign); const front = [...sign.matchAll(BUILTIN)].find((m) => m[1] === "front_facing")?.[2], place = [...sign.matchAll(BUILTIN)].find((m) => m[1] === "position")?.[2];
    this.each = stage === "vertex" ? this.inputs.filter((s) => (of.mesh.geometry.getAttribute(s.name) as any)?.isInstancedBufferAttribute) : [];
    if (stage === "fragment") this.inputs.push({ name: "lod", size: 1, whole: false }, ...(front ? [{ name: front, size: 1, whole: true }] : []), ...(place ? [{ name: place, size: 4, whole: false }] : []));
    const typeOf = (name: string): number => { const m = new RegExp(`var ${name} : (vec([234])<f32>|f32);`).exec(body); if (!m) throw new Error(`The pixel stage has no ${name}`); return Number(m[2] ?? 1); };
    const varyings = /struct VaryingsStruct \{([^}]*)\}/.exec(head);
    this.outputs = stage === "vertex" ? [...slots(varyings![1]), { name: "clip", size: 4, whole: false }] : [{ name: "color", size: 4, whole: false }, ...properties.map((name) => ({ name, size: typeOf(name), whole: false })), { name: "kept", size: 1, whole: false }];
    const letters = "xyzw", fetch = (s: Slot): string => { const from = this.each.includes(s) ? "at_ / count_" : stage === "vertex" ? "at_ % count_" : "at_", one = s.whole ? "u32" : "f32", parts = Array.from({ length: s.size }, (_, i) => `in_${s.name}[(${from}) * ${s.size}u + ${i}u]`); return s.name === front ? `let ${front} : bool = ${parts[0]} > 0u;` : `let ${s.name} : ${s.size > 1 ? `vec${s.size}<${one}>` : one} = ${s.size > 1 ? `vec${s.size}<${one}>( ${parts.join(", ")} )` : parts[0]};`; };
    const give = (s: Slot, value: string): string => Array.from({ length: s.size }, (_, i) => `out_${s.name}[at_ * ${s.size}u + ${i}u] = f32( ${value}${s.size > 1 ? `.${letters[i]}` : ""} );`).join(" ");
    const value = (s: Slot): string => (stage === "vertex" ? (s.name === "clip" ? "varyings.builtinClipSpace" : `varyings.${s.name}`) : s.name === "color" ? "DiffuseColor" : s.name === "kept" ? "1.0" : s.name);
    let main = body.replace(new RegExp(`return ${stage === "vertex" ? "varyings" : "output"};`), this.outputs.map((s) => give(s, value(s))).join("\n"));
    if (stage === "fragment") {
      main = main.replace(/discard;/g, "out_kept[at_] = 0.0; return;").replace(/\bdpdx\(|\bdpdy\(|\bfwidth\(/g, "0.0 * (");
      // A picture read with slopes is read at the level that the caller names.
      for (let i = main.indexOf("textureSampleGrad"); i >= 0; i = main.indexOf("textureSampleGrad", i)) {
        const from = main.indexOf("(", i); let depth = 0, end = from; const commas: number[] = [];
        for (;; end++) { const c = main[end]; if (c === "(" || c === "<") depth++; else if (c === ")" || (c === ">" && main[end - 1] !== "-")) { if (!--depth) break; } else if (c === "," && depth === 1) commas.push(end); }
        const cut = commas[commas.length - 2]; main = `${main.slice(0, i)}textureSampleLevel${main.slice(from, cut)}, lod ${main.slice(end)}`;
      }
    }
    const buffers = [...this.inputs.map((s) => `@group( 9 ) @binding( 0 ) var<storage, read> in_${s.name} : array< ${s.whole ? "u32" : "f32"} >;`), ...this.outputs.map((s) => `@group( 9 ) @binding( 0 ) var<storage, read_write> out_${s.name} : array< f32 >;`)];
    // A count that changes with the geometry has to be asked for, everything else is known here.
    this.text = `${head}\n${buffers.join("\n")}\n@group( 9 ) @binding( 0 ) var<storage, read> in_count_ : array< u32 >;\n@compute @workgroup_size( 1, 1, 1 )\nfn main( @builtin( global_invocation_id ) id_ : vec3<u32>, @builtin( num_workgroups ) all_ : vec3<u32> ) {\nlet at_ : u32 = id_.y * all_.x + id_.x; let count_ : u32 = in_count_[0]; if ( at_ >= in_count_[1] ) { return; }\n${this.inputs.map(fetch).join("\n")}\n${main}`;
    this.node = { isComputeNode: true, workgroupSize: [1, 1, 1], count: 1, addEventListener: () => undefined, removeEventListener: () => undefined };
    const uniforms = { compute: [...builder.uniforms[stage], ...this.bound] };
    this.cpu.builders = { backend: { createNodeBuilder: () => ({ build: () => undefined, computeShader: this.text, uniforms, uniformGroups: builder.uniformGroups, updateNodes: builder.updateNodes }) } };
    Object.assign(this.cpu.clock, { camera: of.camera, object: of.mesh, material: of.mesh.material, scene: builder.scene, renderer });
    this.put = (name, array) => { let b = this.bound.find((x) => x.name === name); if (!b) { b = { name, value: { array, itemSize: 1, count: array.length } }; this.bound.push(b); uniforms.compute.push(b); } b.value.array = array; b.value.count = array.length; };
  }
  private readonly put: (name: string, array: Numbers) => void;
  private readonly out = new Map<string, Float32Array>();

  /** `count` vertices of each instance, or pixels when `instances` is 1. What comes back is overwritten by the next run. */
  run(given: Record<string, Numbers>, count: number, instances = 1): Record<string, Float32Array> {
    const all = count * instances;
    if (all > this.room) { this.room = Math.ceil(all * 1.2); for (const s of this.outputs) this.out.set(s.name, new Float32Array(this.room * s.size)); }
    for (const s of this.inputs) { const array = given[s.name]; if (!array) throw new Error(`No numbers for ${s.name}`); this.put(`in_${s.name}`, array); }
    for (const s of this.outputs) this.put(`out_${s.name}`, this.out.get(s.name)!); this.put("in_count_", Uint32Array.of(count, all));
    this.cpu.compute(this.node, all); return Object.fromEntries(this.out);
  }
  /** Every vertex of every instance of a geometry. */
  geometry(g: THREE.BufferGeometry, instances = (g as THREE.InstancedBufferGeometry).instanceCount): Record<string, Float32Array> {
    return this.run(Object.fromEntries(this.inputs.map((s) => [s.name, g.getAttribute(s.name).array as Numbers])), g.getAttribute("position").count, instances);
  }
}

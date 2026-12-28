/**
 * No pixel of the land may read a value that nobody has worked out. three keeps a value that the vertex stage has used
 * in one place for the whole shader and then writes it into the first branch of the pixel shader only; after that
 * branch it is zero. Real's bricks turned into smears that way, and Voxel's far faces lost their relief.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { decodeTerrain, swayPosition } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { profileFor } from "../../src/render/core/quality";
import { Fn, If, float, uniform, vec3, vec4 } from "../../src/render/core/tsl";
import type { N, RenderContext, TerrainVertex } from "../../src/render/types";
import { SurfaceShader } from "../../src/render/styles/real/surface";
import { terrainMaterials } from "../../src/render/styles/voxel/materials";
import { SunShadow } from "../../src/render/styles/voxel/shadow";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

/** As in the game. Without it one more nested term in a look can take this file from seconds to many minutes. */
rememberNodeTypes();

/** Smooth like the pictures of the styles: hard ones are read in another way, which no material of the land uses. */
const smooth = <T extends THREE.Texture>(t: T): T => { t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
const nodes = new FrameUniforms().nodes, flat = (): THREE.DataTexture => smooth(new THREE.DataTexture(new Uint8Array(4), 1, 1)), layers = (): THREE.DataArrayTexture => smooth(new THREE.DataArrayTexture(new Uint8Array(8), 1, 1, 2));
const backends = [["WebGPU", false], ["WebGL 2", true]] as const;

function real(swap: boolean): THREE.Material[] {
  const noise = flat(), surface = new SurfaceShader({ vertex: decodeTerrain(), nodes, atlas: { detail: layers(), relief: layers() } as never, looks: { numbers: flat(), ramp: flat() } as never, drawn: { color: layers(), relief: layers() }, sky: skyOn(noise), noise }, 9);
  surface.swap = swap;
  return [surface.terrain("opaque"), surface.terrain("cutout")];
}
function voxel(webgl: boolean, mobile: boolean): THREE.Material[] {
  const ctx = { nodes, caps: { backend: webgl ? "webgl2" : "webgpu", mobile }, terrain: { vertex: decodeTerrain() } } as unknown as RenderContext;
  return Object.values(terrainMaterials(ctx, { color: layers(), relief: layers(), steps: layers() } as never, { shadow: new SunShadow(profileFor("high", mobile), true), field: flat(), behind: flat(), cracks: flat() }, uniform(12), uniform(new THREE.Vector4(0, 0, 0, 484))));
}

describe("values that are read and never set", () => {
  it("are found in both languages, and only there", () => {
    const wgsl = (body: string): string => `var<private> output : f32;\nfn main( @location( 0 ) a : f32 ) -> f32 {\n\tvar x : f32;\n\tvar y : vec2<f32>;\n${body}\n}`;
    expect(readUnset(wgsl("x = a; if ( a > 1.0 ) { y = vec2<f32>( x ); } else { y = vec2<f32>( 0.0 ); } output = y.x;"))).toEqual([]);
    expect(readUnset(wgsl("if ( a > 1.0 ) { x = a; output = x; } output = x;"))).toEqual(["x"]);
    expect(readUnset(wgsl("if ( a > 1.0 ) { x = a; } else if ( a > 2.0 ) { x = 1.0; } output = x;"))).toEqual(["x"]);
    expect(readUnset(wgsl("y = vec2<f32>( a ); for ( var i : i32 = 0; i < 3; i ++ ) { x = y.x; output = x; }"))).toEqual([]);
    const glsl = (body: string): string => `layout( std140 ) uniform object { float nodeUniform0; vec3 nodeUniform1; };\nfloat x;\nint y;\nout vec4 fragColor;\nvoid main() {\n${body}\n}`;
    expect(readUnset(glsl("x = nodeUniform0; y = 1; fragColor = vec4( x, nodeUniform1 );"))).toEqual([]);
    expect(readUnset(glsl("if ( nodeUniform0 > 1.0 ) { y = 1; } fragColor = vec4( float( y ) );"))).toEqual(["y"]);
  });
});

describe.each(backends)("the land on %s", (_, webgl) => {
  /** A pixel that needs the axes of its face near the camera first and then everywhere, as relief does. */
  const twice = (read: (v: TerrainVertex) => N, move: (v: TerrainVertex) => N): THREE.Material => {
    const v = decodeTerrain(), m = new THREE.NodeMaterial();
    m.positionNode = move(v);
    m.fragmentNode = Fn(() => { const c = vec3(v.uv, 0).toVar(); If(v.sky.greaterThan(0.5), () => { c.addAssign(read(v)); }); return vec4(c.add(read(v).mul(0.5)), 1); })();
    return m;
  };
  it.each(["normal", "tangent", "bitangent", "block", "variant", "face", "ao", "sky", "blockLight", "edges", "seams", "uv", "worldPosition"] as const)("knows its %s after a branch as well as in it", (name) => {
    const read = (v: TerrainVertex): N => { const x = v[name]; return name === "edges" || name === "seams" ? x.xyz : name === "uv" ? vec3(x, 0) : ["block", "variant", "face", "ao", "sky"].includes(name) ? vec3(float(x)) : x; };
    for (const move of [(v: TerrainVertex): N => v.position, (v: TerrainVertex): N => swayPosition(v, nodes.time)]) {
      const { vertex, fragment } = shaderText(twice(read, move), webgl);
      expect(readUnset(fragment)).toEqual([]); expect(readUnset(vertex)).toEqual([]);
    }
  });
  it("has every value it reads in Real, with and without the shaped sheets", () => {
    for (const m of [...real(false), ...real(true)]) expect(readUnset(shaderText(m, webgl).fragment), m.name).toEqual([]);
  });
  it("has every value it reads in Voxel, on a desktop and on a phone", () => {
    for (const m of [...voxel(webgl, false), ...voxel(webgl, true)]) expect(readUnset(shaderText(m, webgl).fragment), m.name).toEqual([]);
  });
});

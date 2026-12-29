import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { HEIGHT, makeState, type WorldView } from "../../src/contract";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";
import { CpuCompute } from "./wgsl-run";

/** The numbers below were worked out by hand or with BigInt, never with the code that is tested. */
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  Break, Continue, Fn, If, Loop, Return, all, any, atomicAdd, atomicLoad, atomicMax, atomicMin, atomicOr, countOneBits, float, floatBitsToUint, globalId, instanceIndex, int, invocationLocalIndex, ivec2, ivec3, localId, numWorkgroups, packHalf2x16,
  select, storage, texture, texture3D, textureStore, uint, uniform, uniformArray, unpackHalf2x16, uvec4, vec2, vec3, vec4, wgsl, wgslFn, workgroupArray, workgroupId,
} = TSL as unknown as Record<string, N>;

/** A buffer for the shader over an array the test keeps in its hand. */
const buffer = (array: Float32Array | Int32Array | Uint32Array, type: string, size = 1): N => storage(new THREE.StorageBufferAttribute(array, size), type, array.length / size);
const kernel = (count: number, body: () => void, group = [64]): THREE.ComputeNode => Fn(body)().compute(count, group);
/** Runs a kernel once, strictly, and gives back what it wrote. */
function ask<A extends Float32Array | Int32Array | Uint32Array>(out: A, type: string, body: (out: N) => void, count = 1): A { const cpu = new CpuCompute(), to = buffer(out, type); cpu.strict = true; cpu.compute(kernel(count, () => body(to), [1])); return out; }

describe("the numbers of a shader", () => {
  it("wraps whole numbers at 32 bits and divides as WGSL says, by zero as well", () => {
    const a = [2147483647, -2147483648, 123456789, -7, -2147483648, 5], b = [1, 1, 987654321, 3, -1, 0], A = buffer(Int32Array.from(a), "int"), B = buffer(Int32Array.from(b), "int");
    const out = ask(new Int32Array(30), "int", (to) => { const x = A.element(instanceIndex), y = B.element(instanceIndex); [x.add(y), x.sub(y), x.mul(y), x.div(y), x.mod(y)].forEach((v, k) => to.element(instanceIndex.mul(5).add(k)).assign(v)); }, 6);
    const wrap = (v: bigint): number => Number(BigInt.asIntN(32, v));
    a.forEach((x, i) => { const p = BigInt(x), q = BigInt(b[i]); expect([...out.subarray(i * 5, i * 5 + 5)], `${x} and ${b[i]}`).toEqual([wrap(p + q), wrap(p - q), wrap(p * q), q ? wrap(p / q) : x, q ? wrap(p % q) : 0]); });
  });
  it("keeps u32 above zero", () => {
    const A = buffer(Uint32Array.from([4294967295]), "uint"), out = ask(new Uint32Array(6), "uint", (to) => { const x = A.element(0); [x.add(2), uint(3).sub(x), x.mul(x), x.div(7), x.mod(1000), x.bitXor(uint(1))].forEach((v, k) => to.element(k).assign(v)); });
    expect([...out]).toEqual([1, 4, 1, 613566756, 295, 4294967294]);
  });
  it("shifts, masks and counts bits", () => {
    const U = buffer(Uint32Array.from([0x80000001, 5]), "uint"), I = buffer(Int32Array.from([-100]), "int");
    const bits = wgslFn("fn bits( x : u32, y : i32 ) -> vec4<u32> { return vec4<u32>( reverseBits( x ), firstTrailingBit( x << 3u ), firstLeadingBit( x >> 4u ), u32( firstLeadingBit( y ) ) ); }");
    const out = ask(new Uint32Array(13), "uint", (to) => {
      const x = U.element(0), n = U.element(1), more = bits({ x, y: I.element(0) }).toVar();
      [x.shiftLeft(1), x.shiftRight(n), x.shiftRight(31), uint(I.element(0).shiftRight(2)), x.bitAnd(0xffff), x.bitOr(6), x.bitNot(), countOneBits(x), more.x, more.y, more.z, more.w, uint(int(1).shiftLeft(n))].forEach((v, k) => to.element(k).assign(v));
    });
    expect([...out]).toEqual([2, 0x04000000, 1, -25 >>> 0, 1, 0x80000007, 0x7ffffffe, 2, 0x80000001, 3, 27, 6, 32]);
  });
  it("cuts off when it makes whole numbers, stops at the ends of their range, and moves bits unchanged", () => {
    const F = buffer(Float32Array.from([-2.7, 3e9, -5, 1]), "float"), I = buffer(Int32Array.from([16777217]), "int"), out = ask(new Int32Array(6), "int", (to) => { [int(F.element(0)), int(F.element(1)), int(uint(F.element(2))), int(uint(F.element(1))), int(floatBitsToUint(F.element(3))), int(float(I.element(0)))].forEach((v, k) => to.element(k).assign(v)); });
    expect([...out]).toEqual([-2, 2147483647, 0, 3e9 | 0, 0x3f800000, 16777216]);
  });
  it("rounds to the nearest half float and takes two of them out of one word", () => {
    const values = [1, -2, 65504, 0.1, 1 / 3, 2049, 2051, 5.960464477539063e-8, 100000, 0], V = buffer(Float32Array.from(values), "vec2", 2), words = new Uint32Array(5), to = buffer(words, "uint"), back = new Float32Array(10), B = buffer(back, "vec2", 2), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(kernel(5, () => { const w = packHalf2x16(V.element(instanceIndex)).toVar(); to.element(instanceIndex).assign(w); B.element(instanceIndex).assign(unpackHalf2x16(w)); }, [1]));
    expect([...words].flatMap((w) => [w & 65535, w >>> 16])).toEqual([0x3c00, 0xc000, 0x7bff, 0x2e66, 0x3555, 0x6800, 0x6802, 1, 0x7c00, 0]);
    expect([...back]).toEqual([1, -2, 65504, 0.0999755859375, 0.333251953125, 2048, 2052, 5.960464477539063e-8, Infinity, 0]);
  });
  it("answers the everyday functions", () => {
    const F = buffer(Float32Array.from([0.5, 2, -3, 2.5]), "float"), out = ask(new Float32Array(15), "float", (to) => {
      const [h, two, m, tie] = [0, 1, 2, 3].map((i) => F.element(i)), v = vec3(h, two, m).toVar();
      [v.length(), v.normalize().y, v.dot(vec3(1, 2, 3)), v.cross(vec3(1, 0, 0)).y, TSL.mix(h, two, 0.25), TSL.smoothstep(0, 1, h.mul(0.5)), TSL.step(h, two), TSL.fract(m.add(0.25)), TSL.clamp(m, -1, 1), TSL.round(tie), TSL.sign(m), TSL.exp2(two), TSL.inverseSqrt(two.mul(2)), TSL.atan(two, m), TSL.pow(two, 0.5)].forEach((x: N, k) => to.element(k).assign(x));
    });
    const l = Math.sqrt(0.25 + 4 + 9); [l, 2 / l, 0.5 + 4 - 9, -3, 0.875, 0.15625, 1, 0.25, -1, 2, -1, 4, 0.5, Math.atan2(2, -3), Math.SQRT2].forEach((x, i) => expect(out[i], `number ${i}`).toBeCloseTo(x, 5));
  });
});

describe("vectors, choices and loops", () => {
  it("writes to parts of a vector, also when they trade places", () => {
    const from = buffer(Float32Array.from([1, 2, 3, 4]), "vec4", 4), out = new Float32Array(8), to = buffer(out, "vec4", 4), cpu = new CpuCompute();
    cpu.compute(kernel(1, () => {
      const v = from.element(0).toVar(); v.y.assign(9); v.xz.assign(vec2(7, 8)); v.w.mulAssign(3); v.assign(v.wzyx); v.xy.assign(v.yx); to.element(0).assign(v);
      to.element(1).assign(vec4(0)); to.element(1).y.assign(v.x); to.element(1).w.addAssign(5);
    }, [1]));
    expect([...out]).toEqual([8, 12, 9, 7, 0, 8, 0, 5]);
  });
  it("asks all and any of a comparison, and chooses by one or by each part", () => {
    const each = wgslFn("fn each( a : vec3<f32>, b : vec3<f32> ) -> vec3<f32> { return select( a, b, b > a ); }"), P = buffer(Float32Array.from([1, 5, 3, 0, 2, 4, 6, 0]), "vec4", 4);
    const out = ask(new Float32Array(8), "float", (to) => {
      const a = P.element(0).xyz.toVar(), b = P.element(1).xyz.toVar(), best = each({ a, b }).toVar(), one = (c: N): N => select(c, float(1), float(0));
      [one(all(a.lessThan(b))), one(any(a.lessThan(b))), one(all(a.lessThan(vec3(6)))), one(a.x.equal(1).and(b.y.equal(5).not())), one(a.x.greaterThan(1).or(b.y.equal(5))), best.x, best.y, best.z].forEach((v, k) => to.element(k).assign(v));
    });
    expect([...out]).toEqual([0, 1, 1, 1, 0, 2, 5, 6]);
  });
  it("leaves loops early and skips turns, in loops within loops as well", () => {
    const out = ask(new Int32Array(24), "int", (to) => {
      const sum = int(0).toVar(), pairs = int(0).toVar(), me = int(instanceIndex).toVar();
      Loop({ start: int(0), end: int(1000), name: "i" }, ({ i }: N) => { If(i.mod(2).equal(0), () => { Continue(); }); If(i.greaterThan(me), () => { Break(); }); sum.addAssign(i); });
      Loop({ start: int(0), end: me, name: "a" }, { start: int(0), end: int(9), name: "b" }, ({ a, b }: N) => { If(b.greaterThan(a), () => { Break(); }); pairs.addAssign(1); });
      to.element(instanceIndex.mul(2)).assign(sum); to.element(instanceIndex.mul(2).add(1)).assign(pairs);
    }, 12);
    for (let me = 0; me < 12; me++) { const odd = Math.ceil(me / 2); let pairs = 0; for (let a = 0; a < me; a++) pairs += Math.min(a + 1, 9); expect([out[me * 2], out[me * 2 + 1]], `invocation ${me}`).toEqual([odd * odd, pairs]); }
  });
  it("ends an invocation early and goes on with the next", () => {
    const out = ask(new Int32Array(8).fill(-1), "int", (to) => { If(instanceIndex.equal(2).or(instanceIndex.greaterThan(5)), () => { Return(); }); to.element(instanceIndex).assign(int(instanceIndex)); }, 8);
    expect([...out]).toEqual([0, 1, -1, 3, 4, 5, -1, -1]);
  });
  it("stays right when a kernel is so long that its loops become functions of their own", () => {
    const out = new Uint32Array(256), to = buffer(out, "uint"), cpu = new CpuCompute(); cpu.strict = true;
    const node = kernel(256, () => {
      const x = instanceIndex.add(1).toVar(), s = uint(0).toVar(), wild = select(instanceIndex.bitAnd(1).equal(1), int(1), int(0)).equal(1).toVar();
      Loop({ start: int(0), end: int(20), name: "i" }, ({ i }: N) => {
        for (let k = 0; k < 160; k++) { x.assign(x.mul(1664525).add(1013904223)); s.assign(s.bitXor(x.shiftRight(k % 13))); if (k % 10 === 9) If(wild.and(x.shiftRight(20).lessThan(8)), () => { Return(); }); }
        Loop({ start: int(0), end: int(5), name: "j" }, ({ j }: N) => { If(s.bitAnd(7).equal(uint(j)), () => { Break(); }); x.addAssign(s.mul(uint(j))); });
        to.element(instanceIndex).assign(s.add(uint(i)));
        If(s.bitAnd(63).equal(9), () => { Break(); });
      });
      to.element(instanceIndex).addAssign(7);
    }); cpu.compute(node);
    const want = Array.from({ length: 256 }, (_, n) => {
      let x = n + 1, s = 0, kept = 0;
      for (let i = 0; i < 20; i++) {
        for (let k = 0; k < 160; k++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; s = (s ^ (x >>> k % 13)) >>> 0; if (k % 10 === 9 && n & 1 && x >>> 20 < 8) return kept; }
        for (let j = 0; j < 5 && (s & 7) !== j; j++) x = (x + Math.imul(s, j)) >>> 0;
        kept = (s + i) >>> 0; if ((s & 63) === 9) break;
      }
      return (kept + 7) >>> 0;
    });
    expect(cpu.source(node)).toMatch(/function loop_\d+\(/); expect([...out]).toEqual(want);
  });
  it("runs functions written by hand: pointers, structs, arrays, matrices, switch, while and continuing", () => {
    const parts = wgsl("struct Pair { near : vec3<f32>, count : u32, turned : mat3x3<f32> };\nfn swap( a : ptr<function, u32>, b : ptr<function, u32> ) { let c = *a; *a = *b; *b = c; }");
    const work = wgslFn(`fn work( n : u32 ) -> vec4<u32> {
      var a = n; var b = 100u; swap( &a, &b );
      var steps = array<u32, 4>( 7u, 11u, 13u, 17u ); steps[ n % 4u ] += 1000u;
      var p : Pair; p.near = vec3<f32>( 1.0, 2.0, 3.0 ); p.near.y *= 2.0; p.count++; p.turned = mat3x3<f32>( 0.0, 1.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 1.0 );
      let q = p.turned * p.near; let r = p.near * p.turned;
      var kind = 0u; switch n { case 0u: { kind = 5u; } case 1u, 2u: { kind = 6u; if ( n == 2u ) { break; } kind = 7u; } default: { kind = 8u; } }
      var i = 0u; var odd = 0u; loop { if ( i > n ) { break; } if ( ( i & 1u ) == 0u ) { continue; } odd += i; continuing { i++; } }
      var h = n * 8u; var halves = 0u; while ( h > 1u ) { h /= 2u; halves++; }
      return vec4<u32>( a * 1000u + b, steps[ 0 ] + steps[ 3 ], u32( q.x + 10.0 ) * 100u + u32( r.x ) * 10u + p.count, kind * 100u + odd * 10u + halves );
    }`, [parts]);
    const out = new Uint32Array(16), to = buffer(out, "uvec4", 4), cpu = new CpuCompute(); cpu.strict = true; cpu.compute(kernel(4, () => { to.element(instanceIndex).assign(work({ n: instanceIndex })); }, [1]));
    // Turned by a quarter, (1, 4, 3) is (-4, 1, 3). From the other side it is turned back: (4, -1, 3).
    expect([...out]).toEqual([100000, 1024, 641, 500, 100001, 24, 641, 713, 100002, 24, 641, 614, 100003, 1024, 641, 844]);
  });
});

describe("memory", () => {
  it("counts with atomics, so that each invocation gets a place of its own", () => {
    const counters = Uint32Array.from([0, 0, 1000, 0]), order = new Uint32Array(64), C = storage(new THREE.StorageBufferAttribute(counters, 1), "uint", 4).toAtomic(), O = buffer(order, "uint"), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(kernel(64, () => {
      const place = atomicAdd(C.element(0), 1).toVar(); O.element(place).assign(instanceIndex.add(1)); atomicMax(C.element(1), instanceIndex.mul(3)); atomicMin(C.element(2), instanceIndex.add(20)); atomicOr(C.element(3), uint(1).shiftLeft(instanceIndex.bitAnd(31)));
    }));
    expect([...counters]).toEqual([64, 189, 20, 4294967295]); expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => i + 1));
    const seen = new Uint32Array(1), S = buffer(seen, "uint"); cpu.compute(kernel(1, () => { S.element(0).assign(atomicLoad(C.element(1))); }, [1])); expect(seen[0]).toBe(189);
  });
  it("numbers the invocations of a group, and runs whole groups", () => {
    const out = new Uint32Array(16 * 4), O = buffer(out, "uvec4", 4), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(kernel(9, () => { O.element(instanceIndex).assign(uvec4(globalId.x.add(globalId.y.mul(100)), workgroupId.x.mul(100).add(localId.x.mul(10)).add(localId.y), invocationLocalIndex.add(numWorkgroups.x.mul(100)), 0)); }, [4, 2, 1]));
    for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) expect([...out.subarray((y * 8 + x) * 4, (y * 8 + x) * 4 + 3)]).toEqual([x + y * 100, (x >> 2) * 100 + (x & 3) * 10 + y, 200 + (x & 3) + y * 4]);
  });
  it("clears the memory of a group before each group", () => {
    const heap = workgroupArray("uint", 2), own = heap.element(uint(1)), out = ask(new Uint32Array(3), "uint", (to) => { own.assign(own.add(instanceIndex).add(5)); to.element(instanceIndex).assign(own); }, 3); expect([...out]).toEqual([5, 6, 7]);
  });
  it("refuses a buffer that is bound twice and written to", () => {
    const attribute = new THREE.StorageBufferAttribute(new Float32Array(4), 1), from = storage(attribute, "float", 4).toReadOnly(), to = storage(attribute, "float", 4); expect(() => new CpuCompute().compute(kernel(1, () => { to.element(0).assign(from.element(1)); }, [1]))).toThrow(/same memory.*WebGPU refuses/);
  });
  it("reads uniforms anew for each run", () => {
    const out = new Float32Array(4), to = buffer(out, "vec4", 4), one = uniform(2), place = uniform(new THREE.Vector3(1, 2, 3)), color = uniform(new THREE.Color(0.5, 0.25, 1)), turn = uniform(new THREE.Matrix4()), rows = [new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(0, 0, 0, 7)], list = uniformArray(rows, "vec4"), at = uniform(0, "int");
    const node = kernel(1, () => { to.element(0).assign(vec4(turn.mul(vec4(place, 1)).xyz.mul(one).add(color), list.element(at).w)); }, [1]), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(node); expect([...out]).toEqual([2.5, 4.25, 7, 0]);
    one.value = -1; place.value.set(0, 4, 0); turn.value.makeTranslation(10, 0, 0); color.value.set(0, 0, 0); at.value = 1; rows[1].w = 9; cpu.compute(node); expect([...out]).toEqual([-10, -4, 0, 9]);
  });
  it("takes the last one outside of a buffer, and throws there when it is strict", () => {
    const from = buffer(Float32Array.from([1, 2, 3]), "float").setName("stones"), out = new Float32Array(3), to = buffer(out, "float"), far = uniform(2, "int"), node = kernel(3, () => { to.element(instanceIndex).assign(from.element(int(instanceIndex).add(far))); }, [1]), cpu = new CpuCompute();
    cpu.compute(node); expect([...out]).toEqual([3, 3, 3]); far.value = -9; cpu.compute(node); expect([...out].every((v) => v >= 1 && v <= 3)).toBe(true);
    cpu.strict = true; expect(() => cpu.compute(node)).toThrow(/Index -9 is outside of stones .*array<f32>.*it has 3.*Invocation 0/); far.value = 1; expect(() => cpu.compute(node)).toThrow(/Index 3 .*Invocation 2/); far.value = 0; cpu.compute(node); expect([...out]).toEqual([1, 2, 3]);
  });
});

describe("textures", () => {
  it("stores a picture in one shader and reads it between its texels in the next, round one axis and up to the edge of the others", () => {
    const grid = new THREE.Storage3DTexture(4, 2, 2); grid.name = "grid"; grid.type = THREE.HalfFloatType; grid.format = THREE.RGBAFormat; grid.minFilter = grid.magFilter = THREE.LinearFilter; grid.generateMipmaps = false; grid.wrapS = THREE.RepeatWrapping; grid.wrapT = grid.wrapR = THREE.ClampToEdgeWrapping;
    const cpu = new CpuCompute(); cpu.strict = true;
    const cell = (): N => ivec3(int(instanceIndex.mod(4)), int(instanceIndex.div(4).mod(2)), int(instanceIndex.div(8))).toVar(); cpu.compute(kernel(16, () => { const p = cell(); textureStore(grid, p, vec4(vec3(p).mul(vec3(1, 10, 100)), 1 / 3)); }));
    expect(cpu.textureNamed("grid")).toBe(grid); expect(() => cpu.textureNamed("grind")).toThrow(/"grid"/);
    const all = cpu.texels(grid); expect(all.length).toBe(64); for (let i = 0; i < 16; i++) expect([...all.subarray(i * 4, i * 4 + 4)]).toEqual([i & 3, (i >> 2 & 1) * 10, (i >> 3) * 100, 0.333251953125]);
    const places = [[0.125, 0.25, 0.25], [0.25, 0.25, 0.25], [0, 0.25, 0.25], [1.125, 0.5, 0.25], [-0.125, -1, 2], [0.625, 0.375, 0.5]], P = buffer(Float32Array.from(places.flatMap((p) => [...p, 0])), "vec4", 4), out = new Float32Array(24), to = buffer(out, "vec4", 4);
    cpu.compute(kernel(6, () => { to.element(instanceIndex).assign(texture3D(grid, P.element(instanceIndex).xyz).level(0)); }, [1]));
    // Half way between the last texel of a row and the first of it again lies their mean.
    [[0, 0, 0], [0.5, 0, 0], [1.5, 0, 0], [0, 5, 0], [3, 0, 100], [2, 2.5, 50]].forEach((want, i) => want.forEach((v, c) => expect(out[i * 4 + c], `place ${i}, number ${c}`).toBeCloseTo(v, 5)));
    // In one and the same shader three binds it for writing only, and reads it with a sampler it never declares.
    const both = kernel(1, () => { textureStore(grid, ivec3(0), texture3D(grid, vec3(0.5)).level(0)); }, [1]); expect(() => cpu.compute(both)).toThrow(/_sampler', which nothing declares/);
  });
  it("reads a data texture by its bytes, its smaller copies too, and sees new ones", () => {
    const bytes = new Uint8Array(4 * 4 * 4).map((_, i) => (i % 4 === 0 ? ((i >> 2) % 4) * 80 : i % 4 === 1 ? (i >> 4) * 20 : i % 4 === 2 ? 255 : 0)), image = new THREE.DataTexture(bytes, 4, 4); image.magFilter = THREE.LinearFilter; image.minFilter = THREE.LinearMipmapLinearFilter; image.wrapS = image.wrapT = THREE.RepeatWrapping; image.generateMipmaps = true; image.needsUpdate = true;
    const out = new Float32Array(16), to = buffer(out, "vec4", 4), cpu = new CpuCompute(); cpu.strict = true;
    const look = kernel(1, () => { [texture(image, vec2(0.375, 0.125)).level(0), texture(image, vec2(0.5, 0.5)).level(0), texture(image, vec2(0.25, 0.75)).level(1), texture(image, vec2(0.25, 0.75)).level(1.5)].forEach((v, i) => to.element(i).assign(v.mul(255))); }, [1]);
    const see = (): number[] => { cpu.compute(look); return [...out].map((v) => Math.round(v * 100) / 100); };
    // Of the last copy there is one texel, the mean of all: 120 and 30. Half way there from the mean of four, 40 and 50, are 80 and 40.
    expect(see()).toEqual([80, 0, 255, 0, 120, 30, 255, 0, 40, 50, 255, 0, 80, 40, 255, 0]);
    bytes.fill(51); expect(see()[0]).toBe(80); image.needsUpdate = true; expect(see()).toEqual(new Array(16).fill(51));
  });
  it("reads single texels of a picture that is not smoothed", () => {
    const image = new THREE.DataTexture(Float32Array.from({ length: 24 }, (_, i) => i), 3, 2, THREE.RGBAFormat, THREE.FloatType), out = new Float32Array(8), to = buffer(out, "vec4", 4), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(kernel(1, () => { to.element(0).assign(texture(image, vec2(0.99, 0.6)).level(0)); to.element(1).assign(texture(image).load(ivec2(1, 0))); }, [1])); expect([...out]).toEqual([20, 21, 22, 23, 4, 5, 6, 7]);
    const beside = kernel(1, () => { to.element(0).assign(texture(image).load(ivec2(3, int(instanceIndex)))); }, [1]); expect(() => cpu.compute(beside)).toThrow(/textureLoad outside/); cpu.strict = false; cpu.compute(beside); expect([...out.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  });
});

describe("what it does not take", () => {
  const of = (text: string): (() => void) => () => { ask(new Float32Array(1), "float", (to) => { to.element(0).assign(wgslFn(text)({ x: float(instanceIndex) })); }); };
  it("names the construct and the line", () => {
    expect(of("fn f( x : f32 ) -> f32 { return dpdx( x ); }")).toThrow(/dpdx\( \).*line \d+: .*return dpdx\( x \)/); expect(of("fn f( x : f32 ) -> f32 { let v = vec3<f16>( 1.0 ); return x; }")).toThrow(/f16.*line \d+/);
  });
  it("refuses what a graphics card would refuse", () => {
    expect(of("fn f( x : f32 ) -> f32 { return x + 1u; }")).toThrow(/between f32 and u32.*line \d+/); expect(of("fn f( x : f32 ) -> f32 { let v = vec2<u32>( 1u ) << 2u; return x; }")).toThrow(/'<<' between vec2<u32> and u32/);
    expect(of("fn f( x : f32 ) -> f32 { let y = x; y = 2.0; return y; }")).toThrow(/store to y/); expect(of("fn f( x : f32 ) -> f32 { return z; }")).toThrow(/'z'/);
  });
  it("gives up on a loop that never ends", () => { expect(of("fn f( x : f32 ) -> f32 { var i = 0u; loop { i = i ^ 1u; if ( i > 1u ) { break; } } return x; }")).toThrow(/does not end/); });
});

describe("the light of Real", () => {
  const noise = buildNoiseTexture(), { mean } = buildLooks(), stone = makeState(BLOCK.stone), lamp = makeState(BLOCK.lantern);
  /** Runs the volume in a room of 7 x 5 x 7 deep in the rock until its light is shown. How many numbers in its picture hold light, and how many hold what is no light at all. */
  function lit(hole: boolean, lantern: boolean): { light: number; wrong: number } {
    const open = (x: number, y: number, z: number): boolean => y >= 90 || (x >= 0 && x < 7 && z >= 0 && z < 7 && y >= 50 && y < 55) || (hole && y >= 55 && x >= 2 && x < 5 && z >= 2 && z < 5), get = (x: number, y: number, z: number): number => (lantern && x === 1 && y === 50 && z === 1 ? lamp : open(x, y, z) ? 0 : stone);
    const world = { get, top: () => 89, light: () => 0xf000, isLoaded: () => true, HEIGHT } as unknown as WorldView, sky = skyOn(noise), cpu = new CpuCompute(); cpu.strict = true;
    sky.lightColor.value.set(3, 3, 3); sky.lightDir.value.set(0, 1, 0); sky.up.value.set(0.3, 0.5, 0.9);
    const volume = new BounceVolume({ world, renderer: cpu } as unknown as RenderContext, sky, mean, false), eye = new THREE.Vector3(3.5, 52, 3.5); for (let i = 0; i < 80 && (volume.share.value as number) < 1; i++) volume.update(eye, 1 / 60);
    expect(volume.occupancy.settled).toBe(true); expect(volume.share.value).toBe(1);
    let light = 0, wrong = 0; cpu.texels(cpu.textureNamed("real-bounce")).forEach((v, i) => { if (!(v >= 0 && v < 65504)) wrong++; if (i % 4 < 3 && v > 1e-3) light++; }); return { light, wrong };
  }
  // The walls, floor and roof of the room are 238 faces, with three numbers each.
  it("comes in through a hole in the roof", () => { const { light, wrong } = lit(true, false); expect(wrong).toBe(0); expect(light).toBeGreaterThan(600); }, 60000);
  it("comes from a lamp", () => { const { light, wrong } = lit(false, true); expect(wrong).toBe(0); expect(light).toBeGreaterThan(600); }, 60000);
  it("comes from nowhere else", () => { expect(lit(false, false)).toEqual({ light: 0, wrong: 0 }); }, 60000);
});

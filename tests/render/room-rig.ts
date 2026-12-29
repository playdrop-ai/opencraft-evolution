/**
 * The room of tools/light-room.mjs, in the same place of the same world and lit by the flood fill of the game, and the whole light of the style on what is in it. The volume, its shaders and the
 * light of a pixel are those of the game, run on the processor. For tests of what happens to that light while the quality is changed in play.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import type { BounceVolume } from "../../src/render/styles/real/bounce";
import { cell } from "../../src/render/styles/real/cell";
import { RealLight, registerLight, type LightDeps } from "../../src/render/styles/real/light";
import { RoomLight } from "../../src/render/styles/real/room-light";
import { useCell } from "../../src/render/styles/real/surface";
import { Fn, float, output, property, uniform, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { cameraFor, luma, type V3 } from "./fire-rig";
import { NOON, Rig, colours } from "./light-rig";
import { Stages } from "./stage-run";
import type { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const HOME: V3 = [328, 83, 108], at = (x: number, y: number, z: number): V3 => [HOME[0] + x, HOME[1] + y, HOME[2] + z];
/** Where the camera of the measurement stands, and what it looks at. */
export const EYE: V3 = [328.5, 84.62, 108.5], AHEAD: V3 = at(0.5, 1.6, -9), eye = { x: EYE[0], y: EYE[1], z: EYE[2] };

/** The room as it was measured: all of it shut, and the hole in its roof filled with this. */
export class Site {
  readonly world = new World(7); readonly view = this.world as unknown as WorldView;
  constructor(roof: string | 0) {
    this.world.load(EYE[0], EYE[2], 5);
    for (let x = -4; x <= 4; x++) for (let y = 0; y <= 6; y++) for (let z = -9; z <= 2; z++) {
      const shell = !y || y === 6 || z === -9 || z === 2, pillar = (x === -2 && z === -5 && y <= 2) || (x === 1 && z === -6 && y <= 3), side = Math.abs(x) === 4;
      this.put(x, y, z, shell || (side && z > 0) ? "limestone" : side ? (x < 0 ? "blue_wool" : "red_wool") : pillar ? "white_wool" : 0);
    }
    for (let z = -6; z <= -4; z++) for (let x = -1; x <= 1; x++) this.put(x, 6, z, roof);
  }
  put(x: number, y: number, z: number, block: string | 0): void { this.world.setBlock(HOME[0] + x, HOME[1] + y, HOME[2] + z, block === 0 ? 0 : makeState(BLOCK[block], 0)); }
  /** The word of the flood fill for daylight, 0 to 1. */
  level([x, y, z]: V3): number { return (this.world.light(Math.floor(x), Math.floor(y), Math.floor(z)) >> 12) / 15; }
}

/** A place, and the way it looks. */
export type Spot = readonly [V3, V3];
/** The patches that were measured, both pillars and the floor before them, and then the far wall, a side wall and the roof. */
export const MEASURED: readonly Spot[] = [[at(-1.5, 1.9, -4), [0, 0, 1]], [at(1.5, 2.4, -5), [0, 0, 1]], [at(0.5, 1, -0.8), [0, 1, 0]]];
export const ROOM: readonly Spot[] = [...MEASURED, [at(-2.5, 3.5, -8), [0, 0, 1]], [at(-3, 2.5, -2.5), [1, 0, 0]], [at(2.5, 6, -1.5), [0, -1, 0]]];
export const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length, most = (a: readonly number[]): number => Math.max(...a);
export const what = (o: Record<string, readonly number[]>): string => Object.entries(o).map(([k, v]) => `${k} ${v.map((n) => n.toPrecision(3)).join(" ")}`).join(", ");

/** The whole light of the style on plain white matter or on metal. No sun gets there. */
export class Eyes {
  private readonly given = { n: uniform(new THREE.Vector3(0, 1, 0)), sky: uniform(1), metal: uniform(0), lamp: uniform(new THREE.Vector3()) } as Record<string, any>; private readonly stages: Stages;
  constructor(private readonly site: Site, deps: LightDeps, gpu?: CpuCompute) {
    const { given } = this, m = new THREE.MeshStandardNodeMaterial(), nodes = new FrameUniforms().nodes, told = property("vec4", "toldOut"), light = new RealLight({ ...deps, shadows: { visible: () => float(0) } as never }); Object.assign(deps.sky, { cloudShade: () => float(1) });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    // Lamps that are lit one by one ask the builder for the lights of the scene. There is no scene here.
    const own = (m as any).setupLights.bind(m); (m as any).setupLights = (builder: any) => { builder.lightsNode ??= (m as any).lightsNode; return own(builder); };
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark", "thin"] as const) cell[c].assign(0); for (const c of ["open", "relief", "rough"] as const) cell[c].assign(1); for (const c of ["toGrid", "glow"] as const) cell[c].assign(vec3(0));
      cell.lamp.assign(given.lamp); cell.sky.assign(given.sky); cell.metal.assign(given.metal); cell.normal.assign(given.n); cell.face.assign(given.n); return vec4(1);
    })() as never;
    m.fog = false; useCell(m, nodes, false); m.outputNode = Fn(() => { told.assign(output); return output; })() as never;
    this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: EYE, at: AHEAD }), ["toldOut"]); if (gpu) (this.stages.pixel as any).cpu.stores = (gpu as any).stores;
  }
  /** Three numbers for each place. */
  colour(spots: readonly Spot[], metal = 0): number[][] {
    const { pixel, camera } = this.stages, turn = camera.quaternion.clone().invert(); this.given.metal.value = metal;
    return spots.map(([p, n]) => {
      this.given.n.value.set(...n); this.given.sky.value = this.site.level([p[0] + n[0] * 0.5, p[1] + n[1] * 0.5, p[2] + n[2] * 0.5]);
      const view = new THREE.Vector3(...p).sub(camera.position).applyQuaternion(turn).toArray(), given: Record<string, readonly number[]> = { v_positionWorld: p, v_positionView: view, v_positionViewDirection: view.map((v) => -v), v_normalViewGeometry: new THREE.Vector3(...n).applyQuaternion(turn).toArray(), lod: [0], fragCoord: [80.5, 45.5, 0.5, 1] };
      return [...pixel.run(Object.fromEntries(pixel.inputs.map((s) => { if (!given[s.name]) throw new Error(`No numbers for ${s.name}`); return [s.name, Float32Array.from(given[s.name])]; })), 1).toldOut.subarray(0, 3)];
    });
  }
  see(spots: readonly Spot[] = ROOM, metal = 0, lamp: V3 = [0, 0, 0]): number[] {
    this.given.lamp.value.set(...lamp);
    return this.colour(spots, metal).map((c) => luma(c));
  }
}

/** A volume in that room that has followed its light for a while. */
export class Followed {
  readonly site: Site; readonly rig: Rig; readonly eyes: Eyes; readonly volume: BounceVolume; readonly deps: LightDeps;
  constructor(roof: string | 0, high = true) {
    const nodes = new FrameUniforms().nodes; this.site = new Site(roof); this.rig = new Rig(this.site, EYE, NOON, high); this.volume = this.rig.volume;
    this.deps = { sky: this.rig.sky, openness: float(0), shadows: null as never, bounce: this.volume, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }; this.eyes = new Eyes(this.site, this.deps, this.rig.cpu); this.frame(80); if (this.volume.share.value !== 1) throw new Error("The light of the room was not found");
  }
  /** As the style goes about a frame. */
  frame(n = 1): void { for (let i = 0; i < n; i++) { this.volume.stand(eye, 1 / 60, false); this.volume.update(this.rig.eye, 1 / 60); } }
  /** What a device shows that has been on low settings from the start and never followed any light. */
  born(): Eyes { const room = new RoomLight(this.rig.sky, colours(), true); for (let i = 0; i < 400; i++) room.update(this.site.view, eye, 1 / 60, false); return new Eyes(this.site, { ...this.deps, bounce: null, room }); }
}

/**
 * Puts finished style pictures on the canvas. Normally one picture, copied as it is. During a switch two: the old one is
 * a wall of square tiles that turn over one after the other, with the new world on their backs and lantern light in the
 * gaps while they turn. The light is already made the way the arriving style makes light: in squares of a few colours, in
 * small blocks, in flat panes with a dark line between them, or soft. All of it is branches of one shader, so a switch never
 * builds a pipeline.
 */
import * as THREE from "three/webgpu";
import { STYLES, type StyleId } from "../../contract";
import type { N } from "../types";
import { Fn, If, abs, clamp, cos, exp, float, floor, fract, hash3, length, max, min, mix, mod, rgb, screenUV, select, sin, smoothstep, step, texture, toSrgb, uniform, vec2, vec3, vec4 } from "./tsl";

/** Tiles over the height of a wide canvas, fewest tiles over its width, and the share of the width in which one turns. */
const ROWS = 14, COLUMNS = 26, TURN = 0.11;
/** How far chance and the lean of the front hold a tile back, as a share of the width. */
const CHANCE = 0.04, LEAN = 0.03;
/** The front has to run this far for the slowest tile in the last column to finish: the width, its own turn, and what holds it back. */
const WAY = 1 + TURN + CHANCE + LEAN / 2;

/** A tile that turns less than this lies flat. */
const EDGE = 0.002;

/** How far a tile has turned, 0..1, on plain numbers: the same sum as in the shader. `chance` is 0..1 and differs from tile to tile. */
export const turnedAt = (progress: number, column: number, row: number, across: number, down: number, chance: number): number =>
  clampNumber((progress * WAY - chance * CHANCE - Math.abs((row + 0.5) / down - 0.5) * LEAN - (column + 0.5) / across) / TURN);

function blankTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([16, 24, 32, 255]), 1, 1);
  // The WebGPU compiler chooses textureLoad or textureSample from this first texture.
  // It must match the linear sampler on the render targets that take its place.
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Reconstruct a smaller Real picture at the canvas resolution. A cubic along either axis is just the
 * linear value plus a weighted second difference of three linear samples. Share the centre and omit
 * the small mixed derivative. Keep each channel between the four source texels under the pixel, even
 * in HDR. A bright flame mustn't put a dark outline on the wall beside it.
 */
function enlarge(at: N, size: N, read: (uv: N) => N): N {
  const p = at.mul(size).sub(0.5).toVar(), t = fract(p).toVar(), origin = floor(p).add(0.5).div(size);
  const dx = vec2(float(1).div(size.x), 0), dy = vec2(0, float(1).div(size.y));
  const a = read(origin).toVar(), b = read(origin.add(dx)).toVar(), c = read(origin.add(dy)).toVar(), d = read(origin.add(dx).add(dy)).toVar();
  const center = mix(mix(a, b, t.x), mix(c, d, t.x), t.y).toVar(), k = t.mul(t.oneMinus()).mul(0.5).toVar();
  const across = center.mul(2).sub(read(at.sub(dx))).sub(read(at.add(dx)));
  const down = center.mul(2).sub(read(at.sub(dy))).sub(read(at.add(dy)));
  return clamp(center.add(across.mul(k.x)).add(down.mul(k.y)), min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}

export class Compositor {
  /**
   * Stand-ins, one for each side. three tells texture nodes apart by the texture they hold when the shader is built, so
   * two nodes with the same one become a single node, and both sides of the edge would show the new style.
   */
  private readonly blank = blankTexture(); private readonly blankFrom = blankTexture();
  private readonly from: N; private readonly to: N;
  /** 0 shows only `from`, 1 shows only `to`. */
  private readonly progress: N = uniform(1);
  /** Tiles across and down. */
  private readonly grid: N = uniform(new THREE.Vector2(COLUMNS, ROWS));
  private readonly glow: N = uniform(1);
  /** Place of the arriving style in STYLES. */
  private readonly kind: N = uniform(0);
  private readonly sourceSize: N = uniform(new THREE.Vector2());
  private readonly quad: THREE.QuadMesh;

  constructor() {
    this.from = texture(this.blankFrom); this.to = texture(this.blank);
    const material = new THREE.NodeMaterial();
    material.name = "present";
    material.depthTest = material.depthWrite = false;
    material.fragmentNode = Fn(() => {
      const lit = vec3(0).toVar();
      const read = (uv: N): N => this.to.sample(uv).rgb;
      If(this.sourceSize.x.greaterThan(0), () => {
        lit.assign(enlarge(screenUV, this.sourceSize, read));
      }).Else(() => { lit.assign(read(screenUV)); });
      // At rest there is no wall, only the picture.
      If(this.progress.lessThan(1), () => {
        const spot = screenUV.mul(this.grid), tile = floor(spot).toVar(), own = fract(spot).sub(0.5).toVar();
        // 0 still the old picture, 1 already the new one. The front leans and is ragged by a little chance.
        const jag = hash3(vec3(tile.x, tile.y, 7)).mul(CHANCE).add(abs(tile.y.add(0.5).div(this.grid.y).sub(0.5)).mul(LEAN));
        const turned = clamp(this.progress.mul(WAY).sub(jag).sub(tile.x.add(0.5).div(this.grid.x)).div(TURN), 0, 1).toVar();
        const open = abs(cos(turned.mul(Math.PI))).max(0.02).toVar(), moving = sin(turned.mul(Math.PI)).toVar();
        // A tile that turns is narrow: squeeze the picture onto it, and see past it where it no longer reaches.
        const at = vec2(tile.x.add(own.x.div(open)).add(0.5), spot.y).div(this.grid).toVar();
        const seen = select(turned.greaterThan(0.5), this.to.sample(at).rgb, this.from.sample(at).rgb).toVar();
        // Only a tile that turns has an edge to look past. On a picture with an odd number of pixels across, the one in the
        // middle lies exactly on the edge of a tile, and that column glowed from top to bottom.
        const past = step(0.5, abs(own.x).div(open)).mul(step(EDGE, moving)), rim = smoothstep(0.38, 0.5, max(abs(own.x).div(open), abs(own.y))).mul(moving);
        const is = (style: StyleId): N => abs(this.kind.sub(STYLES.indexOf(style))).lessThan(0.5);
        // Squares, six to a tile, in four steps of one ramp.
        const dot6 = floor(own.add(0.5).mul(6)).toVar(), mid = dot6.add(0.5).div(6).sub(0.5).toVar(), step4 = floor(exp(mid.dot(mid).mul(-6)).add(mod(dot6.x.add(dot6.y), 2).mul(0.16)).mul(4)).div(4).clamp(0.12, 1).toVar();
        const squares = mix(rgb("#8a2f1c"), rgb("#ffd98a"), step4).mul(step4).toVar();
        // Nine small blocks, some higher than others, lit from above.
        const nine = own.add(0.5).mul(3).toVar(), inOne = fract(nine).sub(0.5).toVar(), high = hash3(vec3(tile.x.mul(3).add(floor(nine.x)), tile.y.mul(3).add(floor(nine.y)), 3)).toVar();
        const blocks = mix(rgb("#d9582f"), rgb("#ffcf8e"), high).mul(smoothstep(0.4, 0.5, max(abs(inOne.x), abs(inOne.y))).oneMinus().mul(0.6).add(0.4)).mul(select(inOne.y.lessThan(-0.34), float(1.3), select(inOne.y.greaterThan(0.34), float(0.55), float(0.9)))).toVar();
        // Flat panes set in lead: a cream diamond in a gold one, honey in the corners.
        const out = abs(own.x).add(abs(own.y)).toVar(), pane = select(out.lessThan(0.24), rgb("#fff0bd"), select(out.lessThan(0.5), rgb("#ffc044"), rgb("#ef8a3c"))), lead = min(abs(out.sub(0.24)), abs(out.sub(0.5)));
        const panes = pane.mul(smoothstep(0.012, 0.035, lead).mul(0.8).add(0.2)).toVar();
        // One flame behind them all, seen through haze: no edge from tile to tile.
        const soft = exp(own.x.mul(own.x).mul(-6)).mul(sin(screenUV.y.mul(9).add(this.progress.mul(5))).mul(0.12).add(0.88)).toVar(), haze = mix(rgb("#ff8a3a"), rgb("#fff0d6"), soft.mul(soft)).mul(soft.mul(0.85).add(0.2)).toVar();
        const dark = vec3(0.02, 0.016, 0.014), light = mix(dark, select(is("pixel"), squares, select(is("voxel"), blocks, select(is("toon"), panes, haze))), this.glow).toVar();
        const lantern = mix(dark, rgb("#ffb45e"), this.glow);
        const face = seen.mul(moving.mul(-0.35).add(1)).add(lantern.mul(rim.mul(0.4).add(moving.mul(0.06))));
        lit.assign(select(past.greaterThan(0.5), light, face));
      });
      // Linear to sRGB. Values above 1 keep their curve, which is what an extended-range canvas expects.
      return vec4(toSrgb(max(lit, vec3(0))), 1);
    })();
    this.quad = new THREE.QuadMesh(material);
  }

  /** Width of the ragged part, so callers can clip each style a little past its side. */
  static readonly RAGGED = 0.14;

  set(to: THREE.Texture | null, from: THREE.Texture | null, progress: number, arriving?: StyleId): void {
    this.to.value = to ?? this.blank;
    this.from.value = from && from !== to ? from : this.blankFrom;
    this.progress.value = progress;
    if (arriving) this.kind.value = STYLES.indexOf(arriving);
  }
  /** Less motion: the tiles still turn, without a line of light that runs over the screen. */
  setGlow(value: number): void { this.glow.value = clampNumber(value); }

  present(renderer: THREE.WebGPURenderer, width: number, height: number): void {
    const across = Math.max(COLUMNS, Math.round((ROWS * width) / Math.max(1, height)));
    this.grid.value.set(across, Math.max(1, Math.round((across * height) / Math.max(1, width))));
    const image = this.to.value.image;
    if (this.kind.value === STYLES.indexOf("real") && this.progress.value >= 1 && image && (image.width < width || image.height < height)) {
      this.sourceSize.value.set(image.width, image.height);
    } else this.sourceSize.value.set(0, 0);
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
  }

  /** For building the pipeline before the first frame. */
  warmObject(): { object: THREE.Object3D; camera: THREE.Camera } { return { object: this.quad, camera: this.quad.camera }; }

  dispose(): void { this.blank.dispose(); this.blankFrom.dispose(); (this.quad.material as THREE.Material).dispose(); }
}

function clampNumber(v: number): number { return Math.min(1, Math.max(0, v)); }

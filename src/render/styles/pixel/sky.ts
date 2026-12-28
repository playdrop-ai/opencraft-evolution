/**
 * Sky of the Pixel look: a clean blue that pales toward the horizon, a band of sunset around the sun, a square sun, a
 * square moon with a few grey texels, and square stars that turn with the night. The clouds are in clouds.ts.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes, N } from "../../types";
import { discDir, moonlit, sunlit } from "../../core/evening";
import { clearSky, hushCover, hushSky } from "../../core/hush";
import {
  Fn, If, abs, cameraProjectionMatrixInverse, cameraWorldMatrix, clamp, cos, cross, dot, exp, float, floor, fract, hash3, ivec2, max, mix, positionGeometry,
  rgb, sin, smoothstep, step, textureLoad, varying, vec2, vec3, vec4,
} from "../../core/tsl";

export interface Hour { day: N; dusk: N; night: N }
/** `dusk` is 1 while the sun stands on the horizon, in the morning as in the evening. */
export function hourOf(n: FrameNodes): Hour {
  const height = sin(n.dayPhase.mul(Math.PI * 2));
  return { day: n.daylight, dusk: exp(height.mul(height).mul(-16)), night: n.daylight.oneMinus() };
}

/** Half the width of the discs, as a share of the distance to them, and texels across. */
const SUN = 0.105, MOON = 0.08, ACROSS = 8;
/** The moon, drawn by hand: letters from bright to dark. */
const MOON_ROWS = ["abbaaaba", "bbcbaaab", "bcdcbaaa", "abcbaabb", "aaaabcdb", "abaabdcb", "bcbaabba", "abbaaaab"];
const MOON_TONES: Readonly<Record<string, number>> = { a: 255, b: 226, c: 188, d: 160 };

/** Sky without discs, stars and clouds. The far land fades into this very tone. */
export function skyTone(n: FrameNodes, dir: N): N {
  const { day, dusk } = hourOf(n), up = max(dir.y, 0);
  // Pale at the horizon, full blue from a third of the way up.
  const rise = exp(up.mul(-4.6));
  const noon = mix(rgb("#6da2f4"), rgb("#bfdafa"), rise), dark = mix(rgb("#04060f"), rgb("#101a30"), rise);
  const flat = max(vec2(dir.x, dir.z).length(), 1e-3), sunFlat = max(vec2(n.sunAt.x, n.sunAt.z).length(), 1e-3);
  const toward = dot(vec2(dir.x, dir.z).div(flat), vec2(n.sunAt.x, n.sunAt.z).div(sunFlat)).mul(0.5).add(0.5);
  // Sunset: yellow on the horizon, orange over it and a breath of red above, only on the side of the sun.
  const side = toward.mul(toward).mul(toward), band = exp(up.mul(mix(float(11), float(4.2), side)).negate()).mul(side);
  const warm = mix(rgb("#d4614a"), mix(rgb("#f08a3c"), rgb("#ffd27a"), smoothstep(0.5, 1, band)), smoothstep(0.12, 0.6, band));
  const evening = mix(mix(dark, noon, day.mul(0.86).add(0.04)), warm, clamp(band.mul(1.15), 0, 0.94));
  const clear = mix(mix(dark, noon, day), evening, dusk);
  return mix(clear, hushSky(n, dir), hushCover(n));
}
/** Colour that water fades to for somebody inside it. `open` is how much sky the place has. */
export const waterMurk = (n: FrameNodes, open: N): N => mix(rgb("#050b1c"), rgb("#2a5cb4"), n.daylight.mul(open.mul(0.8).add(0.2)));

export interface Discs { texture: THREE.DataTexture; dispose(): void }
export function moonDrawing(): Discs {
  const data = new Uint8Array(ACROSS * ACROSS * 4);
  MOON_ROWS.forEach((row, y) => { for (let x = 0; x < ACROSS; x++) data.set([MOON_TONES[row[x]], 0, 0, 255], (y * ACROSS + x) * 4); });
  const texture = new THREE.DataTexture(data, ACROSS, ACROSS, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = "pixel-moon"; texture.needsUpdate = true;
  return { texture, dispose: () => texture.dispose() };
}

/** The whole sky in one direction, all but the clouds. */
export function skyAt(n: FrameNodes, moon: THREE.Texture, dir: N): N {
  const { night, dusk } = hourOf(n), color = skyTone(n, dir).toVar(), clear = clearSky(n).toVar();
  // The discs lie square to the way they go: they stand on an edge when they rise and set.
  const s = discDir(n).normalize().toVar(), along = cross(vec3(0, 0, 1), s).normalize().toVar(), across = cross(s, along).toVar();
  const ahead = dot(dir, s).toVar(), p = vec2(dot(dir, across), dot(dir, along)).div(max(ahead, 0.01)).toVar(), front = step(0.2, ahead);
  const sun = sunlit(n).toVar(), moonUp = moonlit(n).toVar(), out = max(abs(p.x), abs(p.y)).toVar();

  // Stars on the six sides of a cube that turns once a day around the axis of the sun.
  If(night.greaterThan(0.05), () => {
    const a = n.dayPhase.mul(Math.PI * 2), c = cos(a), q = sin(a);
    const d = vec3(dir.x.mul(c).add(dir.y.mul(q)), dir.y.mul(c).sub(dir.x.mul(q)), dir.z).toVar(), m = abs(d).toVar();
    const onX = step(m.y, m.x).mul(step(m.z, m.x)), onY = onX.oneMinus().mul(step(m.z, m.y)), onZ = onX.oneMinus().mul(onY.oneMinus());
    const big = max(max(m.x, m.y), m.z), face = d.yz.mul(onX).add(d.xz.mul(onY)).add(d.xy.mul(onZ)).div(big);
    const which = dot(vec3(onX, onY.mul(2), onZ.mul(3)), vec3(1)).add(step(0, dot(d, vec3(onX, onY, onZ))).mul(3));
    const g = face.mul(26).toVar(), cell = floor(g).toVar(), at = fract(g).toVar();
    const luck = hash3(vec3(cell, which)).toVar(), size = hash3(vec3(cell, which.add(20))).pow(3).mul(0.05).add(0.05);
    const spot = vec2(hash3(vec3(cell, which.add(40))), hash3(vec3(cell, which.add(60)))).mul(0.8).add(0.1);
    const star = step(max(abs(at.x.sub(spot.x)), abs(at.y.sub(spot.y))), size).mul(step(0.8, luck));
    const beat = sin(n.time.mul(0.9).add(luck.mul(90))).mul(0.18).add(0.82);
    color.addAssign(mix(rgb("#aebfe8"), rgb("#ffffff"), luck.sub(0.8).mul(5)).mul(star).mul(beat).mul(smoothstep(0.35, 1, night)).mul(smoothstep(0, 0.16, dir.y)).mul(clear).mul(dusk.mul(0.8).oneMinus()));
  });

  // Sun: one plain square of white and yellow with a border one texel wide, and nothing around it.
  const ring = out.div(SUN / 4).toVar(), inner = step(ring, 4), core = step(ring, 3);
  const face = mix(rgb("#ffe06a"), rgb("#fffbe0"), core);
  const sunColor = mix(face, face.mul(vec3(1, 0.8, 0.6)), dusk.mul(0.8));
  color.assign(mix(color, sunColor, inner.mul(front).mul(smoothstep(0, 0.35, sun)).mul(clear)));

  // Moon: eight by eight texels.
  const place = p.div(MOON).mul(0.5).add(0.5).mul(ACROSS), tone = textureLoad(moon, ivec2(clamp(floor(place), 0, ACROSS - 1))).x;
  const onMoon = step(out, MOON).mul(front).mul(smoothstep(0, 0.35, moonUp)).mul(clear);
  color.assign(mix(color, rgb("#e8edf8").mul(tone.mul(tone)), onMoon));
  return color;
}

export function pixelSky(n: FrameNodes, moon: THREE.Texture): { mesh: THREE.Mesh; dispose(): void } {
  const m = new THREE.NodeMaterial();
  m.name = "pixel-sky"; m.depthWrite = false; m.side = THREE.DoubleSide;
  m.vertexNode = vec4(positionGeometry.xy, 1, 1);
  const ray = varying(cameraWorldMatrix.mul(vec4(cameraProjectionMatrixInverse.mul(vec4(positionGeometry.xy, 1, 1)).xyz, 0)).xyz, "v_pixelRay");
  m.fragmentNode = Fn(() => {
    const dir = ray.normalize().toVar(), color = skyAt(n, moon, dir).toVar();
    // From inside the water there is no sky, only light that comes from above.
    return vec4(mix(color, waterMurk(n, float(1)).mul(clamp(dir.y.mul(0.35).add(0.9), 0.4, 1.3)), n.underwater), 1);
  })();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "sky"; mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, dispose() { g.dispose(); m.dispose(); } };
}

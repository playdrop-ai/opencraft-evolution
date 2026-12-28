/** Paints the sheet of a body on the graphics card: every triangle at its new place, with the picture it had at the old one. */
import * as THREE from "three";
import { DRESS } from "./dress.mjs";

const VERT = `in vec3 spot; in vec3 look; in vec2 at; in vec2 uvA; in vec2 uvN; in vec4 tone; out vec3 vSpot; out vec3 vLook; out vec2 vA; out vec2 vN; out vec4 vTone;
void main(){ vSpot = spot; vLook = look; vA = uvA; vN = uvN; vTone = tone; gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0); }`;
const HEAD = `precision highp float; layout(location=0) out vec4 paint; layout(location=1) out vec4 surface;
in vec3 vSpot; in vec3 vLook; in vec2 vA; in vec2 vN; in vec4 vTone;`;
const PART = (dress) => `${HEAD}
uniform sampler2D map, bumps, gloss; uniform vec3 tint; uniform float bump, rough, grey, toned; uniform int kind;
vec3 toLinear(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 toScreen(vec3 c){ c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float hash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ return noise(p) * 0.5 + noise(p * 2.03 + 7.1) * 0.25 + noise(p * 4.01 + 3.7) * 0.15 + noise(p * 8.1 + 1.3) * 0.1; }
${dress}
void main(){
  vec4 picture = texture(map, vA); vec3 c = toLinear(picture.rgb); c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), grey) * tint * mix(vec3(1.0), vTone.rgb, toned); float cut = kind == 6 ? picture.a : 1.0, r = rough * texture(gloss, vA).g; vec2 n = (texture(bumps, vN).xy * 2.0 - 1.0) * bump;
  if (kind != 6) dress(c, cut, r, n, vSpot, normalize(vLook), kind);
  // Never fully clear: the canvas forgets the colour of what is, and the edge would turn black. 0.6 is the middle.
  paint = vec4(toScreen(c), 0.2 + 0.8 * cut); surface = vec4(clamp(n * 0.5 + 0.5, 0.0, 1.0), clamp(r, 0.04, 1.0), 1.0);
}`;
const STROKE = `${HEAD}
void main(){ float soft = 1.0 - smoothstep(0.35, 1.0, length(vA)); paint = vec4(vTone.rgb, vTone.a * soft); surface = vec4(0.0); }`;
const FULL = `out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** What lies around a piece takes the colour of its edge, so that no seam shows when the picture is seen from far away. */
const GROW = `precision highp float; layout(location=0) out vec4 paint; layout(location=1) out vec4 surface; in vec2 vUv; uniform sampler2D a, b;
void main(){ ivec2 p = ivec2(gl_FragCoord.xy), size = textureSize(a, 0); paint = texelFetch(a, p, 0); surface = texelFetch(b, p, 0); if (surface.a > 0.5) return;
  vec4 A = vec4(0.0), B = vec4(0.0); float n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 q = clamp(p + ivec2(x, y), ivec2(0), size - 1); vec4 s = texelFetch(b, q, 0); if (s.a > 0.5) { A += texelFetch(a, q, 0); B += s; n += 1.0; } }
  if (n > 0.0) { paint = A / n; surface = vec4((B / n).rgb, 1.0); } }`;

const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), FLAT = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
WHITE.needsUpdate = FLAT.needsUpdate = true;
const target = (size) => new THREE.WebGLRenderTarget(size, size, { count: 2, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
const attribute = (a, size) => new THREE.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), size);

/** `parts`: { index, spot, look, at, uvA, uvN, map, bumps, gloss, tint, bump, rough, kind }; `strokes`: { index, at, uvA, tone }. */
export async function bake(renderer, size, parts, strokes, dress = "none") {
  let now = target(size), next = target(size);
  const camera = new THREE.Camera(), scene = new THREE.Scene(), raw = (t) => { if (!t) return null; const c = t.clone(); c.colorSpace = THREE.NoColorSpace; c.generateMipmaps = true; c.minFilter = THREE.LinearMipmapLinearFilter; c.anisotropy = 8; c.needsUpdate = true; return c; };
  const old = renderer.autoClear; renderer.autoClear = false;
  renderer.setRenderTarget(now); renderer.setClearColor(0x000000, 0); renderer.clear();
  const mesh = (p, material) => {
    const g = new THREE.BufferGeometry(), n = p.at.length / 2, zero = (k) => new Float32Array(n * k);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.index), 1));
    for (const [k, w] of [["spot", 3], ["look", 3], ["at", 2], ["uvA", 2], ["uvN", 2], ["tone", 4]]) g.setAttribute(k, attribute(p[k] ?? zero(w), w));
    const m = new THREE.Mesh(g, material); m.frustumCulled = false; scene.clear(); scene.add(m); renderer.render(scene, camera); g.dispose(); material.dispose();
  };
  for (const p of parts) mesh(p, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: PART(DRESS[dress]), side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { map: { value: raw(p.map) ?? WHITE }, bumps: { value: raw(p.bumps) ?? FLAT }, gloss: { value: raw(p.gloss) ?? WHITE }, tint: { value: new THREE.Vector3(...(p.tint ?? [1, 1, 1])) }, bump: { value: p.bumps ? p.bump ?? 1 : 0 }, rough: { value: p.rough ?? 0.8 }, kind: { value: p.kind ?? 0 }, grey: { value: p.grey ?? 0 }, toned: { value: p.toned ? 1 : 0 } } }));
  for (const s of strokes) mesh(s, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: STROKE, side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
  for (let i = 0; i < 14; i++) {
    renderer.setRenderTarget(next); scene.clear();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader: GROW, depthTest: false, blending: THREE.NoBlending, uniforms: { a: { value: now.textures[0] }, b: { value: now.textures[1] } } }));
    m.frustumCulled = false; scene.add(m); renderer.render(scene, camera); [now, next] = [next, now];
  }
  const read = async (which) => { const px = new Uint8Array(size * size * 4); await renderer.readRenderTargetPixelsAsync(now, 0, 0, size, size, px, undefined, which); return px; };
  const out = [await read(0), await read(1)];
  renderer.setRenderTarget(null); renderer.autoClear = old; now.dispose(); next.dispose();
  return out;
}

/** Rows as they came from the card: the first one is v = 0, which is the top row of a picture in glTF. */
export function canvasOf(px, size, solid) {
  const c = new OffscreenCanvas(size, size), g = c.getContext("2d"), d = g.createImageData(size, size);
  d.data.set(px); if (solid) for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
  g.putImageData(d, 0, 0); return c;
}
export async function webp(canvas, size, quality) {
  let c = canvas;
  while (c.width > size) { const s = Math.max(size, c.width >> 1), n = new OffscreenCanvas(s, s), g = n.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, s, s); c = n; }
  return new Uint8Array(await (await c.convertToBlob({ type: "image/webp", quality })).arrayBuffer());
}

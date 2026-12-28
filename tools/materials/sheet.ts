/**
 * Shows the photo materials of Real the way they lie on the graphics card: tools/materials/sheet.html?name=stone&view=slab
 *   view=slab   a slab of 2 x 2 m and a cube of 1 m, displaced        view=tiled   12 x 12 m, the bare repeat
 *   view=cut    12 x 12 m where every block takes its own cut-out     view=field   12 x 12 m laid as each kind of stuff should be:
 *     grown ground and rock: two shifted copies, mixed by a slow noise; bark is shifted only up and down, beds of rock and ripples only along themselves
 *     boards: every course of its own out of the map, moved along itself; walls: whole bonds are moved; sawn ends: one to a block, in quarter turns
 *   view=cards  a sheet of cut-outs, flat and as a bush
 * The cube wears what the block of the game wears: turf has sides of earth, a trunk has bark around its rings.
 * Ores lie on stone and dirt on a pane, as overlays do: where their height is above nothing. Others: &size=512, &blocks=astc, &webgl, &w=1400&h=900. Sun at 35 degrees, a sky with some clouds and a horizon, which is what smooth things mirror; neutral development, nothing else.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { CARDS, CARD_CUT, Stuff, TILES, type CardName, type TileFacts, type TileName } from "../../src/render/styles/real/stuff";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { vec2, vec3, vec4, float, floor, fract, positionLocal, uv, cameraViewMatrix, normalize, min, smoothstep, dFdx, dFdy, sin, dot, uniform, faceDirection, mix, mx_noise_float, normalView, tangentView, bitangentView, clamp } = TSL as N;
const ask = new URLSearchParams(location.search), W = Number(ask.get("w") ?? innerWidth), H = Number(ask.get("h") ?? innerHeight);
const canvas = document.getElementById("c") as HTMLCanvasElement, said = document.getElementById("said") as HTMLElement;
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: ask.has("webgl") });
renderer.setSize(W, H); renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.4;
await renderer.init();

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, W / H, 0.05, 200);
/** The sky without its sun: about 20 parts of light on the ground where the sun gives 100 to what faces it. Clouds, a pale rim and dark hills. */
const sky = (() => {
  const w = 512, h = 256, d = new Float32Array(w * h * 4), wrap = (x: number, y: number, k: number) => { const s = Math.sin((((x % k) + k) % k) * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x: number, y: number, k: number): number => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (wrap(i, j, k) * (1 - a) + wrap(i + 1, j, k) * a) * (1 - b) + (wrap(i, j + 1, k) * (1 - a) + wrap(i + 1, j + 1, k) * a) * b; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const high = ((y + 0.5) / h) * Math.PI - Math.PI / 2, up = Math.sin(high), i = (y * w + x) * 4, k = Math.pow(1 - Math.max(0, up), 3), round = x / w;
    const hill = 0.045 + 0.05 * noise(round * 14, 3, 14) + 0.02 * noise(round * 60, 5, 60);
    let cloud = 0, much = 0.55; for (let o = 0, q = 7; o < 5; o++, q *= 2, much *= 0.52) cloud += much * noise(round * q, (Math.tan(Math.min(1.35, Math.max(0, 1.5 - high))) * q) / 16 + o * 9, q);
    cloud = Math.max(0, Math.min(1, (cloud - 0.5) * 4)) * Math.min(1, Math.max(0, up - 0.06) * 6);
    const blue = [0.62 + 1.1 * k, 0.86 + 0.95 * k, 1.36 + 0.5 * k], c = up < hill ? (up > 0 ? [0.2, 0.24, 0.2] : [0.62, 0.57, 0.48]) : blue.map((v, j) => v * (1 - cloud) + [2.9, 2.85, 2.8][j] * cloud);
    d.set([...c, 1], i);
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
})();
scene.environment = sky; scene.background = new THREE.Color(0.55, 0.62, 0.72);
const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.93, 0.83), 18.5), e = (35 * Math.PI) / 180;
const from = (deg: number): THREE.Vector3 => new THREE.Vector3(Math.cos(e) * Math.sin((deg * Math.PI) / 180) * 20, Math.sin(e) * 20, Math.cos(e) * Math.cos((deg * Math.PI) / 180) * 20);
sun.position.copy(from(-128)); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.004;
const cover = (r: number): void => { const c = sun.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 40; c.updateProjectionMatrix(); };
scene.add(sun, sun.target);

const stuff = new Stuff(renderer, { ...(ask.has("size") ? { size: Number(ask.get("size")) as 512 | 1024 } : {}), anisotropy: 16, from: "/stuff", ...(ask.has("blocks") ? { blocks: ask.get("blocks") as "none" | "bc7" | "astc" } : {}) });
const began = performance.now();
const loaded = stuff.load({ progress: (s) => { said.textContent = `${Math.round(s * 100)} %`; } }).then((missing) => ({ missing, ms: performance.now() - began }));

const luck = (v: N, k = 0): N => fract(sin(vec2(dot(v, vec2(127.1 + k, 311.7)), dot(v, vec2(269.5, 183.3 + k)))).mul(43758.5453));
interface Take { albedo: N; rough: N; ao: N; normal: N; high: N; metal: N; alpha: N; height: N; }
type Lay = "plain" | "cut" | "field";
/** One stuff at `metres` of its picture. `fine`: the largest size of the map, for moving corners. */
function take(name: TileName, metres: N, lay: Lay, fine = false): Take {
  const f: TileFacts = TILES[name], layer = stuff.layer(name), high = (h: N): N => h.sub(f.zero).mul(f.depth);
  const read = (at: N, grad?: [N, N]): Take => {
    if (fine) { const h = stuff.height(layer, at, float(1)); return { high: high(h), height: h } as Take; }
    const s = stuff.tile(layer, at, grad); return { albedo: s.albedo, rough: s.rough, ao: s.ao, normal: s.normal, high: high(s.height), height: s.height, metal: float(f.metal ?? 0), alpha: float(1) };
  };
  const at: N = metres.div(f.metres);
  if (lay === "plain") return read(at);
  const grad: [N, N] = fine ? [vec2(0), vec2(0)] : [dFdx(at).toVar(), dFdy(at).toVar()];
  if (name.endsWith("_end")) {      // one to a block, in quarter turns
    const q = floor(luck(floor(metres)).x.mul(4)), p = fract(metres).sub(0.5), c = TSL.cos(q.mul(Math.PI / 2)) as N, n = sin(q.mul(Math.PI / 2)), turned = vec2(p.x.mul(c).sub(p.y.mul(n)), p.x.mul(n).add(p.y.mul(c))).add(0.5), s = read(turned, grad);
    return fine ? s : { ...s, normal: vec3(s.normal.x.mul(c).sub(s.normal.y.mul(n)), s.normal.x.mul(n).add(s.normal.y.mul(c)), s.normal.z) };
  }
  if (lay === "cut") {              // every block begins somewhere else in the map; courses keep their edges
    const r = luck(floor(metres)), jump = f.rows ? vec2(f.bond ? floor(r.x.mul(8)).mul(f.bond) : r.x.mul(f.metres), floor(r.y.mul(f.metres * f.rows)).div(f.rows)) : r.mul(f.metres);
    return read(metres.add(jump).div(f.metres), grad);
  }
  if (f.rows) {                     // built of parts: whole courses move, never a mixture of two
    const all = Math.round(f.metres * f.rows), row = f.bond ? floor(metres.y.mul(f.rows).div(all)).mul(all) : floor(metres.y.mul(f.rows)), r = luck(vec2(row, 5));
    const y = f.bond ? metres.y : fract(metres.y.mul(f.rows)).add(floor(r.y.mul(all))).div(f.rows), x = metres.x.add(f.bond ? floor(r.x.mul(8)).mul(f.bond) : r.x.mul(f.metres));
    return read(vec2(x, y).div(f.metres), grad);
  }
  // the two copies slide by amounts that a slow noise picks
  const slow = mx_noise_float(metres.mul(0.27)).mul(2.6).add(mx_noise_float(metres.mul(0.045).add(7.3)).mul(3.4)).add(9).toVar(), n = floor(slow).toVar();
  const along = name.endsWith("_bark") || name === "thatch" ? vec2(0, 1) : /sandstone|dark_stone|red_sand/.test(name) ? vec2(1, 0) : vec2(1, 1), slide = (i: N): N => fract(sin(vec2(3.1, 7.7).mul(i.add(1))).mul(43.7)).mul(along);
  const a = read(at.add(slide(n)), grad), b = read(at.add(slide(n.add(1))), grad), k: N = smoothstep(0.35, 0.65, fract(slow).add(b.height.sub(a.height).mul(0.3))).toVar();
  const out = {} as Take; for (const key of Object.keys(a) as (keyof Take)[]) out[key] = mix(a[key], b[key], k);
  if (!fine) out.albedo = out.albedo.mul(mx_noise_float(metres.mul(0.11).add(3)).mul(0.22).add(1));
  return out;
}
/** The same with what an overlay lies on: grains of ore stand in the stone, and stand out of it a little; dirt lies on a pane. */
function whole(name: TileName, metres: N, lay: Lay, fine = false): Take {
  const s = take(name, metres, lay, fine);
  if (!name.startsWith("ore_")) return s;
  const rock = take("stone", metres, lay, fine), high = rock.high.add(s.high.max(0).mul(0.6));
  if (fine) return { high } as Take;
  const there = smoothstep(-0.0035, 0.0005, s.high).toVar();
  return { ...rock, high, metal: s.metal.mul(there).mul(smoothstep(0.85, 0.7, s.rough)), albedo: mix(rock.albedo, s.albedo, there), rough: mix(rock.rough, s.rough, there), ao: mix(rock.ao, s.ao, there), normal: normalize(mix(rock.normal, s.normal.add(rock.normal.mul(0.4)), there)) };
}

/** A flat or displaced face. `right` and `up` are the picture's, `out` leaves the surface. `edge`: the face belongs to a cube whose edges are rounded by so much. */
function face(name: TileName, wide: number, segments: number, right: THREE.Vector3, up: THREE.Vector3, out: THREE.Vector3, lay: Lay, from = [0, 0], edge = 0): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(wide, wide, segments, segments), m = new THREE.MeshStandardNodeMaterial(), metres: N = vec2(uv().x, float(1).sub(uv().y)).mul(wide).add(vec2(from[0], from[1]));
  const s = whole(name, metres, lay), world = (v: THREE.Vector3): N => vec3(v.x, v.y, v.z);
  m.colorNode = s.albedo; m.roughnessNode = s.rough; m.metalnessNode = s.metal; m.aoNode = s.ao;
  let away: N = world(out);
  if (segments > 1) {
    const high = whole(name, metres, lay, true).high;
    if (edge) {
      const near: N = min(min(uv().x, float(1).sub(uv().x)), min(uv().y, float(1).sub(uv().y))).mul(wide), flat = wide / 2 - edge, core: N = clamp(positionLocal, -flat, flat), lean: N = normalize(positionLocal.sub(core).add(vec3(0, 0, wide / 2 - flat)).mul(vec3(1, 1, 1)));
      m.positionNode = core.mul(vec3(1, 1, 0)).add(vec3(0, 0, -edge)).add(lean.mul(high.mul(smoothstep(0, edge, near)).add(edge)));
      const l: N = TSL.varying(lean) as N; away = world(right).mul(l.x).add(world(up).mul(l.y)).add(world(out).mul(l.z));
    } else m.positionNode = positionLocal.add(vec3(0, 0, 1).mul(high));
  }
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(world(right).mul(s.normal.x).add(world(up).mul(s.normal.y)).add(away.mul(s.normal.z)), 0)).xyz);
  const mesh = new THREE.Mesh(geometry, m);
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, out)); mesh.castShadow = segments > 1; mesh.receiveShadow = true;
  return mesh;
}
/** Dirt on glass: where there is none, one looks through. */
function clean(mesh: THREE.Mesh, name: TileName, wide: number, lay: Lay): THREE.Mesh {
  const m = mesh.material as THREE.MeshStandardNodeMaterial, dirt = take(name, vec2(uv().x, float(1).sub(uv().y)).mul(wide), lay).height;
  m.transparent = true; m.opacityNode = dirt.mul(0.8).add(0.05); m.roughnessNode = mix(float(0.03), float(0.9), dirt); mesh.castShadow = false; return mesh;
}
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const set = new THREE.Group(); scene.add(set);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(0.18, 0.18, 0.18), roughness: 1 }));
ground.receiveShadow = true; ground.position.y = -0.115; scene.add(ground);

function clear(): void { for (const c of [...set.children]) { set.remove(c); (c as THREE.Mesh).geometry?.dispose(); ((c as THREE.Mesh).material as THREE.Material)?.dispose(); } }

const towards = uniform(new THREE.Vector3());
/** Cards with light through the leaf: what falls on the far side comes out here, greener. */
function cardMaterial(name: CardName): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), s = stuff.cutout(stuff.card(name), uv());
  const n: N = normalView, t: N = tangentView, b: N = bitangentView, l: N = cameraViewMatrix.mul(vec4(towards, 0)).xyz;
  const bent = normalize(t.mul(s.normal.x).add(b.mul(s.normal.y)).add(n.mul(s.normal.z)).mul(1)).mul(faceDirection);
  m.normalNode = bent; m.roughnessNode = float(CARDS[name].rough); m.aoNode = s.ao; m.opacityNode = s.alpha; m.alphaTest = CARD_CUT; m.alphaToCoverage = true;
  m.colorNode = s.albedo;
  const through = dot(bent, l).negate().max(0).mul(s.thin).mul(0.9);
  m.emissiveNode = s.albedo.mul(vec3(1.1, 1.25, 0.55)).mul(through).mul(18.5 / Math.PI).mul(s.ao);
  m.maskShadowNode = s.alpha.greaterThan(CARD_CUT);
  return m;
}

/** `bow`: how far a card bends over towards its tip, as the ribbons of the game do. */
function cardMesh(name: CardName, i: number, scale = 1, bow = 0): THREE.Mesh {
  const c = CARDS[name].cells[i], w = c.size[0] * scale, h = c.size[1] * scale, g = new THREE.PlaneGeometry(w, h, bow ? 4 : 1, bow ? 8 : 1).translate(w * (0.5 - c.anchor[0]), h * (0.5 - c.anchor[1]), 0), u = g.getAttribute("uv"), p = g.getAttribute("position");
  if (bow) { for (let k = 0; k < p.count; k++) { const y = p.getY(k), x = p.getX(k), a = (bow * Math.max(y, 0)) / h; p.setXYZ(k, x, a > 1e-3 ? (Math.sin(a) * h) / bow : y, (a > 1e-3 ? -((1 - Math.cos(a)) * h) / bow : 0) - (x * x * 0.5) / w); } g.computeVertexNormals(); }
  for (let k = 0; k < u.count; k++) u.setXY(k, c.uv[0] + (c.uv[2] - c.uv[0]) * u.getX(k), c.uv[1] + (c.uv[3] - c.uv[1]) * (1 - u.getY(k)));
  g.computeTangents();
  return new THREE.Mesh(g, cardMaterials.get(name) ?? cardMaterials.set(name, cardMaterial(name)).get(name)!);
}
const cardMaterials = new Map<CardName, THREE.MeshStandardNodeMaterial>();

async function show(name: string, view: string): Promise<void> {
  await stuff.when(name as TileName);
  clear();
  ground.visible = true; sun.position.copy(from(view === "cards" || name === "glass_smudge" ? 40 : -128)); towards.value.copy(sun.position).normalize(); scene.background = new THREE.Color(0.55, 0.62, 0.72);
  if (view === "cards") {
    const leafy = /leaves/.test(name) && name !== "dead_leaves";
    const cells = CARDS[name as CardName].cells, tall = Math.max(...cells.map((c) => c.size[1])), k = 1 / tall;
    let x = leafy ? -2.35 : -1.75;
    cells.forEach((c, i) => { const m = cardMesh(name as CardName, i, k); m.position.set(x + c.size[0] * k * c.anchor[0], 0, 0); x += c.size[0] * k + 0.04; m.castShadow = m.receiveShadow = true; set.add(m); });
    // the same cards as they stand in the world: many, turned every way, around a point
    let seed = 7; const r = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < (leafy ? 130 : name === "fern" ? 13 : 90); i++) {
      const blade = /grass|seed/.test(name), m = cardMesh(name as CardName, i % cells.length, leafy ? 0.95 : 0.8 * k, leafy ? 0.5 + r() * 0.7 : blade ? r() * 1.5 : name === "fern" ? 0.9 + r() * 0.8 : 0.15);
      // Sprays root inside the crown and lean out of it, their faces to the outside, as src/render/styles/real/ground/crowns.ts hangs them.
      if (leafy) { const o = V(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(), d = o.clone().multiplyScalar(0.45).add(V(r() * 2 - 1, r() * 2 - 0.9, r() * 2 - 1)).normalize(), side = d.clone().cross(o.clone().add(V(r() - 0.5, r() - 0.5, r() - 0.5))).normalize(), out = side.clone().cross(d); m.position.set(1.75, 1.05, -0.2).addScaledVector(o, 0.5 * Math.cbrt(r())).addScaledVector(d, -0.12); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, d, out)); }
      else if (name === "fern") { m.position.set(1.15, -0.02, -0.4); m.rotation.set(0, 0, 0); m.rotateY(i * 2.4); m.rotateX(-0.35 - r() * 0.45); }
      else { m.position.set(0.35 + r() * 1.7, -0.02, -1.1 + r() * 1.3); m.rotation.set((r() - 0.5) * 0.5, r() * 6.28, (r() - 0.5) * 0.5); }
      m.castShadow = m.receiveShadow = true; set.add(m);
    }
    cover(3.5); camera.position.set(0.1, 0.8, leafy ? 5.6 : 4.4); camera.fov = 32; camera.lookAt(0.1, leafy ? 0.62 : 0.42, 0);
  } else if (view === "tiled" || view === "cut" || view === "field") {
    const lay: Lay = view === "tiled" ? "plain" : view, whole = face(name as TileName, 12, 1, V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), lay); ground.visible = false;
    set.add(name === "glass_smudge" ? clean(whole, name, 12, lay) : whole);
    if (name === "glass_smudge") { await stuff.when("stone_bricks"); const back = face("stone_bricks", 12, 1, V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), "field"); back.position.y = -0.4; set.add(back); }
    cover(9); camera.position.set(0, 13.2, 6.4); camera.fov = 48; camera.lookAt(0, 0, 0.35);
  } else {
    const n = name as TileName, cube = 1, mid = V(0.98, 0.38, -0.62);
    const pane = n === "glass_smudge";
    if (pane) {        // an overlay: a sheet of window glass that carries it, something behind it to look at
      const g = clean(face(n, 2, 1, V(1, 0, 0), V(0, 1, 0), V(0, 0, 1), "plain"), n, 2, "plain"); g.position.set(-0.45, 0.55, 0.5); set.add(g);
    } else { const slab = face(n, 2, 420, V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), "plain"); slab.position.set(-0.62, 0, 0); set.add(slab); }
    const sides: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number[]][] = [
      [V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), [0.3, 0.4]], [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1), [0, 0]], [V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0), [1, 0]],
      [V(0, 0, -1), V(0, 1, 0), V(1, 0, 0), [0.5, 0]], [V(-1, 0, 0), V(0, 1, 0), V(0, 0, -1), [0.7, 0]]];
    const turn = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), 0.5);
    const kind = /^(oak|birch|spruce)_(end|bark)$/.exec(name)?.[1], beside = (kind ? `${kind}_bark` : n === "grass_top" || n === "forest_floor" ? "dirt" : pane ? "stone_bricks" : n) as TileName, above = (kind ? `${kind}_end` : pane ? "stone_bricks" : n) as TileName;
    await stuff.when(beside, above);
    for (const [r, u, o, from] of sides) { const top = o.y > 0.5, w = (v: THREE.Vector3) => v.clone().applyQuaternion(turn), s = face(top ? above : beside, cube, 220, w(r), w(u), w(o), "plain", top && kind ? [0, 0] : from, 0.018); s.position.copy(mid).addScaledVector(w(o), cube / 2); set.add(s); }
    cover(2.6); camera.position.set(0.05, 2.15, 3.05); camera.fov = 34; camera.lookAt(0.02, 0.06, -0.05);
  }
  camera.updateProjectionMatrix();
  if (!ask.has("webgl")) await renderer.compileAsync(scene, camera);
  for (let i = 0; i < 2; i++) { renderer.render(scene, camera); await new Promise((d) => requestAnimationFrame(d)); }
  said.textContent = "";
}
Object.assign(window, { sheet: { show, loaded, tiles: Object.keys(TILES), cards: Object.keys(CARDS), stuff, renderer } });
void loaded.then(() => show(ask.get("name") ?? "stone", ask.get("view") ?? "slab"));

/** The cook, in a page: a raw body of the character builder in, two small files (desktop, phone) out. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptEncoder } from "/meshoptimizer/meshopt_encoder.js";
import { MeshoptSimplifier } from "/meshoptimizer/meshopt_simplifier.js";
import { pack } from "../pack.mjs";
import { pieces, shared, sheet } from "./atlas.mjs";
import { bake, canvasOf, webp } from "./bake.mjs";
import { thin } from "./cards.mjs";
import { boxed, DROPS, MOULDS, without } from "./mould.mjs";
import { coarse, finish } from "./finish.mjs";
import { carriers, isKept } from "./shape.mjs";
import { sculpt, skeletonBones } from "./sculpt.mjs";

const linear = (c) => [c.r, c.g, c.b], KIND = { skin: 0, top: 1, bottom: 2, leather: 3, eye: 4, mouth: 5, hair: 7 };

/** All skinned meshes of a file in the rest pose, in metres, with the names of the bones that carry them. */
export async function read({ url, morph = {} }) {
  const scene = (await new GLTFLoader().loadAsync(url)).scene; scene.updateMatrixWorld(true);
  const bones = []; scene.traverse((o) => { if (o.isBone) bones.push(o); });
  straighten(bones);
  const meshes = [], v = new THREE.Vector3(), m = new THREE.Matrix3(), whole = new THREE.Matrix4();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    // Faces are cast with the look they will keep: the game has no use for moving lips.
    for (const [name, k] of Object.entries(morph)) { const at = o.morphTargetDictionary?.[name]; if (at !== undefined) o.morphTargetInfluences[at] = k; }
    const g = o.geometry, a = g.attributes, n = a.position.count, spot = new Float32Array(n * 3), look = new Float32Array(n * 3);
    const carry = o.isSkinnedMesh ? carriers(o.skeleton.bones) : null, skin = [];
    if (o.isSkinnedMesh) o.skeleton.update();
    for (let i = 0; i < n; i++) {
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld).toArray(spot, i * 3);
      whole.copy(o.matrixWorld);
      if (o.isSkinnedMesh) { const b = a.skinIndex.getX(i); whole.multiply(o.bindMatrixInverse).multiply(new THREE.Matrix4().fromArray(o.skeleton.boneMatrices, b * 16)).multiply(o.bindMatrix); }
      m.getNormalMatrix(whole); v.fromBufferAttribute(a.normal, i).applyMatrix3(m).normalize().toArray(look, i * 3);
      const list = [];
      if (o.isSkinnedMesh) for (let k = 0; k < 4; k++) { const w = a.skinWeight.getComponent(i, k); if (w > 0) for (const [name, part] of carry.get(o.skeleton.bones[a.skinIndex.getComponent(i, k)].name)) list.push([name, w * part]); }
      else list.push([o.parent?.isBone ? carriers(bones).get(o.parent.name)[0][0] : "head", 1]);
      skin.push(list);
    }
    const uv = (t) => { const at = t && a[t.channel ? `uv${t.channel}` : "uv"]; return at ? Float32Array.from({ length: n * 2 }, (_, i) => at.getComponent(i >> 1, i & 1)) : null; };
    const tone = a.color ? Float32Array.from({ length: n * 3 }, (_, i) => a.color.getComponent((i / 3) | 0, i % 3)) : null;
    meshes.push({ name: o.name, index: Uint32Array.from(g.index ? g.index.array : { length: n }, (x, i) => x ?? i), spot, look, skin, tone, uvA: uv(o.material.map), uvN: uv(o.material.normalMap), material: o.material, n });
  });
  return { bones, meshes };
}

/** The kit's poses start from arms that point straight out. The builder's arms hang by a few degrees. */
function straighten(bones) {
  const by = new Map(bones.map((b) => [b.name, b])), at = (b) => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  for (const side of ["L", "R"]) for (const [from, to] of [["arm", "forearm"], ["forearm", "hand"]]) {
    const b = by.get(from + side), way = at(by.get(to + side)).sub(at(b)).normalize(), turn = new THREE.Quaternion().setFromUnitVectors(way, new THREE.Vector3(side === "L" ? 1 : -1, 0, 0));
    b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(turn.multiply(b.getWorldQuaternion(new THREE.Quaternion())))); b.updateWorldMatrix(false, true);
  }
}

/** From a card of brow, beard or hairline to the skin right under it, on the sheet. */
function project(onto, card, tone, alpha) {
  const cell = 0.012, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < onto.n; i++) { const k = key(onto.spot[i * 3], onto.spot[i * 3 + 1], onto.spot[i * 3 + 2]); (grid.get(k) ?? grid.set(k, []).get(k)).push(i); }
  const near = (x, y, z) => { let best = -1, d = 0.02 ** 2; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const i of grid.get(key(x + a * cell, y + b * cell, z + c * cell)) ?? []) { const e = (onto.spot[i * 3] - x) ** 2 + (onto.spot[i * 3 + 1] - y) ** 2 + (onto.spot[i * 3 + 2] - z) ** 2; if (e < d) { d = e; best = i; } } return best; };
  // How the sheet runs around each corner of the skin: solves place on the sheet from place in space.
  const tri = new Map(); for (let t = 0; t < onto.index.length; t += 3) for (let k = 0; k < 3; k++) { const i = onto.index[t + k]; if (!tri.has(i)) tri.set(i, t); }
  const place = (i, x, y, z) => {
    const t = tri.get(i), ids = [onto.index[t], onto.index[t + 1], onto.index[t + 2]], P = ids.map((j) => new THREE.Vector3().fromArray(onto.spot, j * 3)), q = new THREE.Vector3(x, y, z), out = new THREE.Vector3();
    THREE.Triangle.getBarycoord(new THREE.Plane().setFromCoplanarPoints(...P).projectPoint(q, new THREE.Vector3()), ...P, out);
    return [0, 1].map((k) => ids.reduce((s, j, n) => s + onto.at[j * 2 + k] * out.getComponent(n), 0));
  };
  const at = new Float32Array(card.n * 2).fill(-9), good = new Uint8Array(card.n), four = new Float32Array(card.n * 4);
  for (let i = 0; i < card.n; i++) {
    const [x, y, z] = [card.spot[i * 3], card.spot[i * 3 + 1], card.spot[i * 3 + 2]], j = near(x, y, z);
    if (j >= 0) { const p = place(j, x, y, z); at.set(p, i * 2); good[i] = 1; }
    for (let k = 0; k < 3; k++) four[i * 4 + k] = Math.min(1, tone[k] * (card.tone ? 0.4 + 0.6 * Math.sqrt(card.tone[i * 3 + k]) : 1)); four[i * 4 + 3] = alpha;
  }
  const index = []; for (let t = 0; t < card.index.length; t += 3) { const v = [card.index[t], card.index[t + 1], card.index[t + 2]]; if (v.every((i) => good[i]) && v.every((i) => Math.hypot(at[i * 2] - at[v[0] * 2], at[i * 2 + 1] - at[v[0] * 2 + 1]) < 0.03)) index.push(...v); }
  return { index, at, tone: four, good };
}

/** The scalp takes the colour of the hair that grows out of it, so that thinner hair shows no bald skin. */
function scalp(onto, card, tone, alpha, radius) {
  const s = project(onto, card, tone, alpha), at = [], uvA = [], four = [], index = [];
  for (let i = 0; i < card.n; i += 2) {
    if (!s.good[i]) continue;
    const b = at.length / 2, x = s.at[i * 2], y = s.at[i * 2 + 1];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(x + u * radius, y + v * radius); uvA.push(u, v); four.push(...s.tone.slice(i * 4, i * 4 + 4)); }
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { index, at, uvA, tone: four };
}

/** The texels of a picture as [r, g, b] in linear light. */
function pixels(t) {
  const i = t.image, c = new OffscreenCanvas(i.width, i.height), g = c.getContext("2d"); g.drawImage(i, 0, 0);
  const d = g.getImageData(0, 0, i.width, i.height).data, lin = (x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  return { wide: i.width, at: (u, v) => { const x = Math.min(i.width - 1, Math.max(0, Math.floor(u * i.width))), y = Math.min(i.height - 1, Math.max(0, Math.floor(v * i.height))), k = (y * i.width + x) * 4; return [lin(d[k]), lin(d[k + 1]), lin(d[k + 2])]; } };
}
/** Takes the triangles out of a mesh whose place in the picture is smaller than three texels, and gives them its colour. `each`: also those that hang together with others. */
function swatches(m, px, each) {
  const small = 3 / px.wide, dots = [], rest = [], tone = new Float32Array(m.n * 3).fill(1);
  for (const p of pieces(m.index, m.spot, m.uvA)) { const dot = p.hi[0] - p.lo[0] < small && p.hi[1] - p.lo[1] < small;
    for (const t of p.tris) { const c = [0, 1, 2].map((k) => m.index[t * 3 + k]), wide = (a) => Math.max(...c.map((i) => m.uvA[i * 2 + a])) - Math.min(...c.map((i) => m.uvA[i * 2 + a])); (dot || (each && wide(0) < small && wide(1) < small) ? dots : rest).push(...c); } }
  if (!dots.length) return [m, null];
  for (const i of dots) { const c = px.at(m.uvA[i * 2], m.uvA[i * 2 + 1]); for (let k = 0; k < 3; k++) tone[i * 3 + k] = c[k] * (m.tone ? m.tone[i * 3 + k] : 1); }
  return [{ ...m, index: Uint32Array.from(rest) }, { ...m, index: Uint32Array.from(dots), tone }];
}

/** The kept bones, and the marks of the hands that the kit looks for, standing on the floor at their final size. `slot`: number of a bone as the corners count it. */
export function skeletonOf(main, floor, scale) {
  const wanted = main.bones.filter((b) => isKept(b.name) || /Hand(Thumb|Index|Middle|Ring|Pinky)4$|^Starter/.test(b.name)), bones = [];
  for (const b of wanted) {
    let up = b.parent; while (up && !wanted.includes(up)) up = up.parent;
    const world = new THREE.Matrix4().compose(new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).sub(new THREE.Vector3(0, floor, 0)).multiplyScalar(scale), b.getWorldQuaternion(new THREE.Quaternion()), new THREE.Vector3(1, 1, 1));
    const parent = up ? wanted.indexOf(up) : -1, local = parent < 0 ? world.clone() : bones[parent].world.clone().invert().multiply(world), t = new THREE.Vector3(), r = new THREE.Quaternion();
    local.decompose(t, r, new THREE.Vector3()); bones.push({ name: b.name, parent, world, t: t.toArray(), r: r.toArray(), inverse: world.clone().invert().toArray() });
  }
  const joints = bones.map((_, i) => i).sort((a, b) => Number(isKept(bones[b].name)) - Number(isKept(bones[a].name)) || a - b), slot = new Map(joints.map((j, i) => [bones[j].name, i]));

  return { bones, joints, slot };
}

const screen = (c) => c.map((x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
let renderer;
export async function cook(job) {
  if (job.level < 4) return (await import("./blocky.mjs")).cookBoxes(job);
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  renderer ??= new THREE.WebGLRenderer({ canvas: new OffscreenCanvas(4, 4) });
  const raws = []; for (const r of job.raw ?? []) raws.push(await read(r));
  const main = raws[0] ?? { bones: skeletonBones() }, all = [];
  raws.forEach((r, i) => { for (const m of r.meshes) if ((!job.raw[i].take || job.raw[i].take.includes(m.name)) && !job.raw[i].leave?.includes(m.name)) all.push({ ...m, name: job.raw[i].call?.[m.name] ?? m.name }); });
  const say = [];
  if (job.sculpt) { const r = sculpt(job.sculpt, main.bones); all.push(...r.meshes); say.push(...r.say); }
  // Size: the eyes (or the crown) come to their height, the soles to the floor.
  let floor = Infinity, crown = -Infinity; for (const m of all) if (!/hair|flyaway|hairline/i.test(m.name)) for (let i = 1; i < m.spot.length; i += 3) { floor = Math.min(floor, m.spot[i]); crown = Math.max(crown, m.spot[i]); }
  const tall = crown - floor; for (const m of all) {
    if (job.drop?.[m.name]) { const r = without(m.index, m.spot, tall, DROPS[job.drop[m.name]]); say.push(`${m.name}: ${r.boxes.length} loose pieces, ${m.index.length / 3} > ${r.index.length / 3}; tops ${r.boxes.map((b) => b.hi[1].toFixed(2)).sort().slice(-6)}`); m.index = r.index; }
    if (job.mould) { const p = [0, 0, 0]; for (let i = 0; i < m.spot.length; i += 3) { for (let k = 0; k < 3; k++) p[k] = m.spot[i + k]; p[1] -= floor; MOULDS[job.mould](p, tall, m.name); m.spot[i] = p[0]; m.spot[i + 1] = p[1] + floor; m.spot[i + 2] = p[2]; } }
  }
  const eyes = all.find((m) => /^eyes$/i.test(m.name));
  let eye = 0, n = 0, front = 0.1; if (job.sculpt) { floor = 0; eye = job.eye; } if (eyes) for (let i = 1; i < eyes.spot.length; i += 3) { eye += eyes.spot[i]; n++; front = Math.max(front, eyes.spot[i + 1]); } eye = n ? eye / n : eye || crown - 0.12;
  const scale = job.eye ? job.eye / (eye - floor) : job.height / (crown - floor);
  for (const m of all) for (let i = 0; i < m.spot.length; i += 3) { m.spot[i] *= scale; m.spot[i + 1] = (m.spot[i + 1] - floor) * scale; m.spot[i + 2] *= scale; }
  say.push(`tall ${((crown - floor) * scale).toFixed(3)} eyes ${((eye - floor) * scale).toFixed(3)} scale ${scale.toFixed(3)}`);

  const { bones, joints, slot } = skeletonOf(main, floor, scale);
  const plan = (name) => { for (const [k, v] of Object.entries(job.parts)) if (new RegExp(`^(${k})$`).test(name)) return v; return null; };
  const solid = [], skipped = [];
  for (const m of all) { const p = plan(m.name); if (!p) { skipped.push(m.name); continue; }
    if (p.boxed) { solid.push({ ...boxed(m), ...p }); continue; }
    // Skin that points at one single texel has no room for paint of its own.
    const [rest, dots] = p.fine && m.uvA && m.material.map ? swatches(m, pixels(m.material.map), !!p.flat) : [m, null];
    if (rest.index.length) solid.push({ ...rest, ...p }); if (dots) solid.push({ ...boxed(dots), ...p, taken: true, kind: p.flat ?? p.kind, tris: Math.round((p.tris ?? 500) * dots.index.length / m.index.length), fine: p.fine * 0.8 });
  }
  say.push(`left out: ${skipped.join(" ")}`);

  // The sheet.
  const list = [];
  for (const m of solid) {
    const wide = !m.inMetres && m.uvA && m.uvA.some((x) => x < -0.5 || x > 2.5);
    m.plain = !m.uvA || wide || !m.fine;
    if (m.plain) { list.push({ mesh: m, plain: true, lo: [0, 0], hi: [1, 1], solid: 1, flat: 1, also: [] }); continue; }
    const own = pieces(m.index, m.spot, m.uvA).map((p) => ({ ...p, mesh: m, overlaps: !m.inMetres, most: m.inMetres ? 5000 : (m.material.map?.image.width ?? 512) * 1.3 }));
    list.push(...shared(own));
  }
  const strands = job.hair ? all.filter((x) => job.hair.from.includes(x.name)) : [];
  if (strands.length) {
    const h = { name: "strands", strands: true, material: strands[0].material, most: 0 };
    h.lo = strands[0].uvA.reduce((m, x, i) => (i % 2 ? m : Math.min(m, x)), 9); h.hi = strands[0].uvA.reduce((m, x, i) => (i % 2 ? m : Math.max(m, x)), -9);
    h.tall = Math.max(1, ...strands[0].uvA.filter((_, i) => i % 2));
    list.push({ mesh: h, strands: true, lo: [h.lo, 0], hi: [h.hi, 1], solid: 1, flat: 1, most: job.hair.texels ?? 420, also: [] }); job.strands = h;
  }
  const S = job.sheet, put = sheet(list, S, (p) => (p.plain ? 0 : p.strands ? 1e6 : p.mesh.fine), Math.max(4, S / 256));
  for (const m of solid) { m.at = new Float32Array(m.n * 2); if (m.plain) { const r = put.rects.find((q) => q.piece.mesh === m), a = [(r.x + r.w / 2) / S, (r.y + r.h / 2) / S]; for (let i = 0; i < m.n; i++) m.at.set(a, i * 2); m.patch = r; } }
  for (const r of put.rects) for (const p of r.piece.also) for (const t of p.tris) for (let k = 0; k < 3; k++) { const i = p.mesh.index[t * 3 + k]; p.mesh.at.set(put.put(r, p.mesh.uvA[i * 2], p.mesh.uvA[i * 2 + 1]), i * 2); }
  say.push(`sheet ${S}: ${put.rects.length} pieces, ${(put.factor * Math.max(...solid.map((m) => m.fine ?? 0))).toFixed(0)} texels a metre at best`);
  const parts = solid.map((m) => {
    const none = m.plain || m.taken, base = { map: none ? null : m.material.map, bumps: none ? null : m.material.normalMap, gloss: none ? null : m.material.roughnessMap, bump: m.material.normalScale?.x, rough: m.rough ?? m.material.roughness, kind: KIND[m.kind] ?? 0, tint: m.tint ?? [1, 1, 1], grey: m.grey ?? 0 };
    if (m.plain) { const r = m.patch, q = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].flat().map((x) => x / S); return { ...base, tint: [1, 1, 1], index: [0, 1, 2, 0, 2, 3], at: q, uvA: q }; }
    return { ...base, index: m.index, spot: m.spot, look: m.look, at: m.at, uvA: m.uvA, uvN: m.uvN ?? m.uvA, ...(m.inMetres ? { tint: [1, 1, 1], tone: Float32Array.from({ length: m.n * 4 }, (_, i) => (i % 4 < 3 ? (m.tone ? m.tone[(i >> 2) * 3 + i % 4] : 1) * (m.tint ?? linear(m.material.color))[i % 4] : 1)), toned: true } : {}) };
  });
  if (job.strands) { const r = put.rects.find((q) => q.piece.strands), h = job.strands, box = [[h.lo, 0], [h.hi, 0], [h.hi, 1], [h.lo, 1]]; h.rect = r; parts.push({ map: h.material.map, kind: 6, rough: job.hair.rough ?? 0.6, index: [0, 1, 2, 0, 2, 3], uvA: box.flat(), at: box.flatMap(([u, v]) => put.put(r, u, v)) }); }
  const head = solid.find((m) => m.name === "Head"), strokes = [];
  for (const [name, how] of Object.entries(job.paint ?? {})) for (const m of all.filter((x) => x.name === name)) {
    const tone = screen((how.tone ?? linear(m.material.color)).map((x) => x * (how.dark ?? 1)));
    if (how.scalp) strokes.push(scalp(head, m, tone, how.alpha, how.scalp / S)); else { const s = project(head, m, tone, how.alpha); strokes.push({ index: s.index, at: s.at, tone: s.tone }); }
  }
  const [paint, surface] = await bake(renderer, S, parts, strokes, job.dress);

  const out = { say, files: {} };
  for (const [kind, want] of Object.entries(job.out)) {
    const near = { index: [], spot: [], look: [], at: [], tone: [], skin: [] };
    for (const m of solid) {
      const base = m.plain ? (m.tint ?? linear(m.material.color)) : [1, 1, 1], attrs = new Float32Array(m.n * 8);
      for (let i = 0; i < m.n; i++) { attrs.set([m.look[i * 3], m.look[i * 3 + 1], m.look[i * 3 + 2], m.at[i * 2] * 4, m.at[i * 2 + 1] * 4, ...(m.tone && !m.inMetres ? m.tone.slice(i * 3, i * 3 + 3) : [1, 1, 1])], i * 8); }
      const goal = Math.round((m.tris ?? 500) * want.share) * 3, w = m.name === "Head" ? 0.25 : 0.35;
      const [index] = m.index.length <= goal ? [m.index] : MeshoptSimplifier.simplifyWithAttributes(m.index, m.spot, 3, attrs, 8, [w, w, w, 0.5, 0.5, 0.3, 0.3, 0.3], null, goal, 1, ["Permissive", "Prune"]);
      const map = new Map();
      for (const i of index) { if (!map.has(i)) { map.set(i, near.at.length / 2); near.spot.push(...m.spot.slice(i * 3, i * 3 + 3)); near.look.push(...m.look.slice(i * 3, i * 3 + 3)); near.at.push(m.at[i * 2], m.at[i * 2 + 1]); near.tone.push(...base.map((c, k) => Math.min(1, c * (m.tone && !m.even && !m.inMetres ? m.tone[i * 3 + k] : 1)))); near.skin.push(m.skin[i]); } near.index.push(map.get(i)); }
      say.push(`${kind} ${m.name} ${m.index.length / 3} > ${index.length / 3}`);
    }
    const farIndex = coarse(near, want.far);
    // Hair lies on the same sheet, so that a whole body is one mesh. Its cards run once along their picture instead of many times.
    for (const m of strands) {
      const c = thin(m.index, m.spot, m.n, want.hair), b = near.at.length / 2, tint = job.hair.tone ?? linear(m.material.color), h = job.strands;
      c.from.forEach((i, k) => { near.spot.push(...[0, 1, 2].map((x) => m.spot[i * 3 + x] + c.shift[k * 3 + x])); near.look.push(...m.look.slice(i * 3, i * 3 + 3)); near.at.push(...put.put(h.rect, m.uvA[i * 2], m.uvA[i * 2 + 1] / h.tall)); near.tone.push(...tint.map((t, x) => Math.min(1, t * (m.tone ? m.tone[i * 3 + x] : 1)))); near.skin.push(m.skin[i]); });
      for (const t of c.tris) near.index.push(b + t);
      // From afar: a few of the same cards, only their ends and one bend.
      const some = thin(c.tris, Float32Array.from(near.spot.slice(b * 3)), c.from.length, want.hairFar); for (const t of some.tris) farIndex.push(b + some.from[t]);
      say.push(`${kind} hair ${m.name}: ${c.cards} cards, ${c.odd} odd, ${m.index.length / 3} > ${c.tris.length / 3} and ${some.tris.length / 3}`);
    }
    const whole = finish(near, farIndex, slot);
    const meshes = [{ name: "body", parts: [{ material: 0, index: whole.near, attributes: whole.attributes }] }, { name: "body.far", parts: [{ material: 0, index: whole.far, attributes: whole.attributes }] }];
    const materials = [{ name: "body", pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.8 }, normalTexture: { index: 1 }, alphaMode: "MASK", alphaCutoff: 0.6, doubleSided: true }];
    const images = [{ name: "paint", mime: "image/webp", bytes: await webp(canvasOf(paint, S), want.sheet, want.quality ?? 0.88) }, { name: "surface", mime: "image/webp", bytes: await webp(canvasOf(surface, S, true), want.surface ?? want.sheet / 2, 0.88) }];
    const file = pack({ level: job.level, name: job.name, bones, joints, images, materials, meshes, extras: { body: job.name, tall: +((crown - floor) * scale).toFixed(3), eye: [0, +((eye - floor) * scale).toFixed(3), +(front * scale).toFixed(3)], moving: joints.filter((j) => isKept(bones[j].name)).length } }, MeshoptEncoder);
    say.push(`${kind}: ${(file.length / 1024).toFixed(0)} KB (${images.map((i) => `${i.name} ${(i.bytes.length / 1024).toFixed(0)}`).join(", ")}); ${meshes.map((m) => `${m.name} ${m.parts[0].index.length / 3}`).join(", ")}; ${near.at.length / 2} corners`);
    out.files[kind] = file;
  }
  out.sheets = await Promise.all([paint, surface].map((p) => webp(canvasOf(p, S, true), 1024, 0.8)));
  return out;
}

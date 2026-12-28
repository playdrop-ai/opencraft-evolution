/** The cook for looks made of boxes: no baking, one small picture with hard texels. Bodies of PlayDrop's builder get other colours, and boxes of our own are added. */
import * as THREE from "three";
import { MeshoptEncoder } from "/meshoptimizer/meshopt_encoder.js";
import { pack } from "../pack.mjs";
import { classicBody, FRAME, joints as frameOf, SKINS } from "./classic.mjs";
import { finish } from "./finish.mjs";
import { read, skeletonOf } from "./page.mjs";
import { isKept, JOINTS } from "./shape.mjs";
import { BUILDS, COLORS, LEAVE } from "./voxels.mjs";

const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 0, 17, 18];
/** A skeleton out of plain places, for bodies without a file of the builder. */
function plainBones(at) {
  const bones = JOINTS.map((name, i) => { const p = at[name], up = PARENT[i] < 0 ? [0, 0, 0] : at[JOINTS[PARENT[i]]]; return { name, parent: PARENT[i], t: p.map((x, k) => x - up[k]), r: [0, 0, 0, 1], inverse: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1] }; });
  return { bones, joints: bones.map((_, i) => i), slot: new Map(bones.map((b, i) => [b.name, i])) };
}
const png = async (px, w, h) => { const c = new OffscreenCanvas(w, h); c.getContext("2d").putImageData(new ImageData(px, w, h), 0, 0); return new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()); };

/** Rows of rectangles, tallest first. */
function shelves(rects, wide) { let x = 0, y = 0, high = 0; for (const r of [...rects].sort((a, b) => b.h - a.h)) { if (x + r.w > wide) { x = 0; y += high; high = 0; } r.x = x; r.y = y; x += r.w; high = Math.max(high, r.h); } return y + high; }

const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Boxes `{ on, at, size, paint, turn, texel }` as corners, with a rectangle of texels for every side. `paint(place, side, x, y, w, h)` gives a colour or null. */
export function boxes(list, texel) {
  const out = { index: [], spot: [], look: [], bone: [], rects: [], uv: [] }, q = new THREE.Quaternion(), v = new THREE.Vector3();
  for (const b of list) {
    const px = b.texel ?? texel; q.setFromEuler(new THREE.Euler(...(b.turn ?? [0, 0, 0])));
    for (const [side, n] of SIDES.entries()) {
      const axis = side >> 1, U = axis === 0 ? 2 : 0, V = axis === 1 ? 2 : 1, w = Math.max(1, Math.round(b.size[U] / px)), h = Math.max(1, Math.round(b.size[V] / px)), start = out.spot.length / 3, rect = { w: w + 2, h: h + 2 };
      const at = (s, t) => { const p = [0, 0, 0]; p[axis] = n[axis] * b.size[axis] / 2; p[U] = (s - 0.5) * b.size[U]; p[V] = (0.5 - t) * b.size[V]; return v.set(...p).applyQuaternion(q).add(new THREE.Vector3(...b.at)).toArray(); };
      rect.px = []; for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) { const X = Math.min(w - 1, Math.max(0, x)), Y = Math.min(h - 1, Math.max(0, y)); rect.px.push(b.paint(at((X + 0.5) / w, (Y + 0.5) / h), side, X, Y, w, h)); }
      out.rects.push(rect);
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { out.spot.push(...at(s, t)); out.look.push(...v.set(...n).applyQuaternion(q).toArray()); out.bone.push(b.on); out.uv.push([rect, 1 + s * w, 1 + t * h]); }
      const e = [0, 1, 2].map((k) => out.spot[(start + 1) * 3 + k] - out.spot[start * 3 + k]), f = [0, 1, 2].map((k) => out.spot[(start + 2) * 3 + k] - out.spot[start * 3 + k]), c = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], N = out.look.slice(start * 3, start * 3 + 3);
      out.index.push(...(c[0] * N[0] + c[1] * N[1] + c[2] * N[2] > 0 ? [start, start + 1, start + 2, start, start + 2, start + 3] : [start, start + 2, start + 1, start, start + 3, start + 2]));
    }
  }
  return out;
}

const pixelsOf = (t) => { const i = t.image, c = new OffscreenCanvas(i.width, i.height), g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
const mostly = (list) => list.reduce((a, b) => (b[1] > a[1] ? b : a))[0];

export async function cookBoxes(job) {
  await MeshoptEncoder.ready;
  const say = [], near = { index: [], spot: [], look: [], at: [], tone: [], skin: [] };
  let rig, picture, W = 64, H = 64, tall = 1.8, eye = [0, job.eye ?? 1.62, 0.24], palm = job.palm;
  if (job.level === 1) {
    const b = classicBody(job.thin); rig = plainBones(frameOf(FRAME(job.thin ? 5 : 6)));
    Object.assign(near, { index: b.index, spot: b.spot, look: b.look, at: b.at, skin: b.bone.map((n) => [[n, 1]]) });
    picture = SKINS[job.skin]();
  } else {
    let scale = 1, floor = 0; const rects = [], corners = [];
    const push = (spot, look, skin, uv) => { near.spot.push(...spot); near.look.push(...look); near.skin.push(skin); corners.push(uv); return corners.length - 1; };
    if (job.raw) {
      const raw = await read(job.raw[0]), body = raw.meshes.find((m) => m.name === "body"), face = raw.meshes.find((m) => m.name === "face"), fix = COLORS[job.colors], leave = LEAVE[job.leave];
      floor = Infinity; let mid = 0; for (let i = 1; i < body.spot.length; i += 3) floor = Math.min(floor, body.spot[i]); for (let i = 1; i < face.spot.length; i += 3) mid += face.spot[i] / face.n;
      scale = (job.eye ?? 1.62) / (mid + 0.004 - floor); rig = skeletonOf(raw, floor, scale);
      const img = pixelsOf(body.material.map), sheet = { w: img.width, h: img.height, data: img.data }; rects.push(sheet);
      const place = (m, i) => [m.spot[i * 3] * scale, (m.spot[i * 3 + 1] - floor) * scale, m.spot[i * 3 + 2] * scale], map = new Map(), done = new Uint8Array(img.width * img.height);
      const put = (m, r, i) => { const k = `${m.name}${i}`; if (!map.has(k)) map.set(k, push(place(m, i), m.look.slice(i * 3, i * 3 + 3), m.skin[i], [r, m.uvA[i * 2] * r.w, m.uvA[i * 2 + 1] * r.h])); return map.get(k); };
      const fresh = new Uint8ClampedArray(img.data);
      for (let t = 0; t < body.index.length; t += 3) {
        const v = [0, 1, 2].map((k) => body.index[t + k]), P = v.map((i) => place(body, i)), bone = mostly(body.skin[v[0]]), T = v.map((i) => [body.uvA[i * 2] * img.width, body.uvA[i * 2 + 1] * img.height]);
        const x0 = Math.floor(Math.min(...T.map((p) => p[0])) + 0.01), x1 = Math.ceil(Math.max(...T.map((p) => p[0])) - 0.01), y0 = Math.floor(Math.min(...T.map((p) => p[1])) + 0.01), y1 = Math.ceil(Math.max(...T.map((p) => p[1])) - 0.01);
        const first = ((Math.min(img.height - 1, y0) * img.width + Math.min(img.width - 1, x0)) * 4), c0 = [...img.data.slice(first, first + 3)], centre = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3);
        if (leave?.(bone, centre, c0, P)) continue;
        near.index.push(...v.map((i) => put(body, sheet, i)));
        const area = (T[1][0] - T[0][0]) * (T[2][1] - T[0][1]) - (T[2][0] - T[0][0]) * (T[1][1] - T[0][1]);
        for (let y = Math.max(0, y0); y < Math.min(img.height, Math.max(y1, y0 + 1)); y++) for (let x = Math.max(0, x0); x < Math.min(img.width, Math.max(x1, x0 + 1)); x++) {
          const n = y * img.width + x; if (done[n]) continue; const b1 = area ? ((x + 0.5 - T[0][0]) * (T[2][1] - T[0][1]) - (T[2][0] - T[0][0]) * (y + 0.5 - T[0][1])) / area : 0.33, b2 = area ? ((T[1][0] - T[0][0]) * (y + 0.5 - T[0][1]) - (x + 0.5 - T[0][0]) * (T[1][1] - T[0][1])) / area : 0.33;
          if (b1 < -0.02 || b2 < -0.02 || b1 + b2 > 1.02) continue; done[n] = 1;
          fresh.set(fix([...img.data.slice(n * 4, n * 4 + 3)], bone, [0, 1, 2].map((k) => P[0][k] + (P[1][k] - P[0][k]) * b1 + (P[2][k] - P[0][k]) * b2), x, y), n * 4);
        }
      }
      sheet.data = fresh;
      if (!job.noFace) {
        const f = pixelsOf(face.material.map), plate = { w: f.width, h: f.height, data: f.data }; rects.push(plate); if (job.faceColors) for (let i = 0; i < f.data.length; i += 4) f.data.set(COLORS[job.faceColors]([...f.data.slice(i, i + 3)], "face", [0, 0, 0], (i / 4) % f.width, Math.floor(i / 4 / f.width)), i);
        near.index.push(...[...face.index].map((i) => put(face, plate, i)));
      }
    }
    if (job.build) {
      const make = BUILDS[job.build](rig ? new Map(rig.bones.map((b) => [b.name, new THREE.Vector3(-b.inverse[12], -b.inverse[13], -b.inverse[14]).toArray()])) : null); if (make.joints) rig = plainBones(make.joints);
      const b = boxes(make.boxes, job.texel ?? 1 / 32), base = corners.length; if (make.palm) palm = make.palm;
      b.uv.forEach((uv, i) => push(b.spot.slice(i * 3, i * 3 + 3), b.look.slice(i * 3, i * 3 + 3), [[b.bone[i], 1]], uv)); near.index.push(...b.index.map((i) => i + base)); rects.push(...b.rects); 
    }
    let crown = 0; for (let i = 1; i < near.spot.length; i += 3) crown = Math.max(crown, near.spot[i]); tall = crown; say.push(`scale ${scale.toFixed(3)} tall ${crown.toFixed(3)}`);
    W = 256; H = shelves(rects, W); H = Math.ceil(H / 4) * 4; picture = new Uint8ClampedArray(W * H * 4);
    for (const r of rects) for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { const to = ((r.y + y) * W + r.x + x) * 4; if (r.data) picture.set(r.data.slice((y * r.w + x) * 4, (y * r.w + x) * 4 + 4), to); else { const c = r.px[y * r.w + x]; if (c) picture.set([...c, 255], to); } }
    near.at = corners.flatMap(([r, u, v]) => [(r.x + u) / W, (r.y + v) / H]);
  }
  near.tone = new Array(near.spot.length).fill(1);
  const { bones, joints, slot } = rig, whole = finish(near, Uint32Array.from(near.index), slot);
  const file = pack({ level: job.level, name: job.name, bones, joints, images: [{ name: "paint", mime: "image/png", bytes: await png(picture, W, H) }], samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    materials: [{ name: "body", pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.85 }, alphaMode: "MASK", alphaCutoff: 0.6, doubleSided: true }],
    meshes: [{ name: "body", parts: [{ material: 0, index: whole.near, attributes: whole.attributes }] }], extras: { body: job.name, tall: +tall.toFixed(3), eye, ...(palm ? { palm } : {}), moving: joints.filter((j) => isKept(bones[j].name)).length } }, MeshoptEncoder);
  say.push(`${(file.length / 1024).toFixed(1)} KB; ${near.index.length / 3} triangles, picture ${W} x ${H}`);
  return { say, files: { desktop: file }, sheets: [await png(picture, W, H)] };
}

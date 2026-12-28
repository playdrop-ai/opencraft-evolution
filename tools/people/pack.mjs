/**
 * Writes the body files of the game: one skeleton, a few skinned meshes, their textures, all in one small GLB that the avatar kit
 * reads as well (the 20 joints by name, the level in `asset.extras`). Vertices are rounded (KHR_mesh_quantization) and packed by
 * meshoptimizer. Runs in Node and in the page of the cook.
 */
const COMPONENT = { f32: 5126, u32: 5125, u16: 5123, i16: 5122, u8: 5121, i8: 5120 };
const KIND = { 1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4" };
const pad = (bytes, to = 4) => { const out = new Uint8Array(Math.ceil(bytes.length / to) * to); out.set(bytes); return out; };
const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/**
 * `body`: { level, name, bones: [{ name, parent, t: [x,y,z], r: [x,y,z,w], inverse?: number[16] }], joints: [bone index],
 *   images: [{ mime, bytes }], materials: [glTF material], meshes: [{ name, parts: [{ material, index, lods, attributes }] }] }`
 * Attributes: `{ POSITION: { data, size, type, normalized } }`; meshes that share attribute objects share their bytes.
 */
export function pack(body, encoder) {
  const views = [], accessors = [], chunks = [], seen = new Map();
  let at = 0, loose = 0;
  const put = (bytes) => { const p = pad(bytes), offset = at; chunks.push(p); at += p.length; return offset; };
  const plain = (bytes, target) => { views.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length, ...(target ? { target } : {}) }); return views.length - 1; };
  const packed = (bytes, count, stride, mode, filter, target) => {
    const small = encoder.encodeGltfBuffer(bytes, count, stride, mode);
    views.push({ buffer: 1, byteOffset: loose, byteLength: count * stride, ...(mode === "ATTRIBUTES" ? { byteStride: stride } : {}), target,
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: put(small), byteLength: small.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } } });
    loose += Math.ceil(count * stride / 4) * 4;
    return views.length - 1;
  };
  const accessor = (bufferView, count, type, size, more = {}) => { accessors.push({ bufferView, componentType: COMPONENT[type], count, type: KIND[size], ...more }); return accessors.length - 1; };
  const attribute = (key, a) => {
    if (seen.has(a)) return seen.get(a);
    const count = a.data.length / a.size, more = a.normalized ? { normalized: true } : {};
    let view;
    if (a.type === "f32") {
      // 15 bits of a coordinate are far finer than a texel, and pack to a third.
      view = packed(encoder.encodeFilterExp(a.data, count, a.size * 4, a.bits ?? 15), count, a.size * 4, "ATTRIBUTES", "EXPONENTIAL", 34962);
    } else {
      const each = a.data.BYTES_PER_ELEMENT * a.size, stride = Math.ceil(each / 4) * 4, wide = new Uint8Array(count * stride), raw = bytesOf(a.data);
      for (let i = 0; i < count; i++) wide.set(raw.subarray(i * each, i * each + each), i * stride);
      view = packed(wide, count, stride, "ATTRIBUTES", null, 34962);
    }
    if (key === "POSITION") {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      a.data.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
      Object.assign(more, { min, max });
    }
    const id = accessor(view, count, a.type, a.size, more);
    seen.set(a, id);
    return id;
  };
  const indices = (index, count) => {
    const wide = count > 65535, data = wide ? Uint32Array.from(index) : Uint16Array.from(index);
    return accessor(packed(bytesOf(data), data.length, wide ? 4 : 2, "TRIANGLES", null, 34963), data.length, wide ? "u32" : "u16", 1);
  };

  const meshes = [], nodes = [{ name: body.name, children: [] }];
  for (const b of body.bones) nodes.push({ name: b.name, translation: b.t, rotation: b.r });
  body.bones.forEach((b, i) => { const up = nodes[b.parent < 0 ? 0 : b.parent + 1]; (up.children ??= []).push(i + 1); });
  for (const m of body.meshes) {
    const primitives = m.parts.map((p) => {
      const count = p.attributes.POSITION.data.length / 3;
      return { material: p.material, indices: indices(p.index, count), attributes: Object.fromEntries(Object.entries(p.attributes).map(([k, a]) => [k, attribute(k, a)])) };
    });
    meshes.push({ name: m.name, primitives });
    nodes.push({ name: m.name, mesh: meshes.length - 1, skin: 0 });
    nodes[0].children.push(nodes.length - 1);
  }
  const inverse = new Float32Array(body.joints.flatMap((j) => body.bones[j].inverse));
  const skin = { inverseBindMatrices: accessor(plain(bytesOf(inverse)), body.joints.length, "f32", 16), joints: body.joints.map((j) => j + 1), skeleton: 1 };
  const images = (body.images ?? []).map((i) => ({ mimeType: i.mime, name: i.name, bufferView: plain(i.bytes) }));
  const webp = (body.images ?? []).some((i) => i.mime === "image/webp");
  const json = {
    asset: { version: "2.0", generator: "tools/people", extras: { playdropCharacter: { version: 1, level: body.level }, ...(body.extras ?? {}) } },
    extensionsUsed: ["EXT_meshopt_compression", "KHR_mesh_quantization", ...(webp ? ["EXT_texture_webp"] : [])],
    extensionsRequired: ["EXT_meshopt_compression", "KHR_mesh_quantization", ...(webp ? ["EXT_texture_webp"] : [])],
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes, skins: [skin], accessors, bufferViews: views,
    materials: body.materials,
    images, samplers: (body.samplers ?? [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]),
    textures: images.map((i, n) => (i.mimeType === "image/webp" ? { sampler: 0, extensions: { EXT_texture_webp: { source: n } } } : { sampler: 0, source: n })),
    buffers: [{ byteLength: at }, { byteLength: loose, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  };
  if (!images.length) { delete json.images; delete json.textures; delete json.samplers; }
  let text = new TextEncoder().encode(JSON.stringify(json));
  const padded = new Uint8Array(Math.ceil(text.length / 4) * 4).fill(32); padded.set(text); text = padded;
  const size = 12 + 8 + text.length + 8 + at, out = new Uint8Array(size), view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, size, true);
  view.setUint32(12, text.length, true); view.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  view.setUint32(20 + text.length, at, true); view.setUint32(24 + text.length, 0x004e4942, true);
  let o = 28 + text.length;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

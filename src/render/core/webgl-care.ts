/**
 * Repairs for three r183 on WebGL 2, where it keeps vertex arrays for ever. A vertex array holds on to its buffers even
 * after they were deleted, so every region that streams away would stay in graphics memory and a long walk would end in a
 * lost context. Here a vertex array goes together with the first of its buffers.
 *
 * It also lets an index be changed in place: binding an index buffer writes into whatever vertex array happens to be
 * bound, so that one is let go first.
 */
import type * as THREE from "three/webgpu";

type Attribute = THREE.BufferAttribute;
/** The parts of three's WebGL backend that are used here. None of them is public, hence the check in `careForWebGL`. */
export interface GLBackend {
  gl: WebGL2RenderingContext;
  vaoCache: Record<string, WebGLVertexArrayObject>;
  state: { currentVAO: WebGLVertexArrayObject | null; resetVertexState(): void };
  get(key: object): { vaoGPU?: WebGLVertexArrayObject; bufferType?: number; buffers?: WebGLBuffer[] };
  has(key: object): boolean;
  _createVao(attributes: Attribute[]): WebGLVertexArrayObject;
  _getVaoKey(attributes: Attribute[]): string;
  createIndexAttribute(attribute: Attribute): void;
  updateAttribute(attribute: Attribute): void;
  destroyAttribute(attribute: Attribute): void;
}
/** One vertex array: where three keeps it, and the attribute list that remembers it. */
interface Kept { key: string; vao: WebGLVertexArrayObject; attributes: Attribute[] }

/** Returns how many vertex arrays are alive. */
export function careForWebGL(backend: GLBackend): () => number {
  const users = new Map<Attribute, Set<Kept>>();
  let alive = 0;
  const { state } = backend;
  for (const name of ["_createVao", "_getVaoKey", "createIndexAttribute", "updateAttribute", "destroyAttribute"] as const) {
    if (typeof backend[name] !== "function") throw new Error(`three changed: WebGLBackend.${name} is missing`);
  }

  const make = backend._createVao.bind(backend);
  backend._createVao = (attributes) => {
    const vao = make(attributes), kept: Kept = { key: backend._getVaoKey(attributes), vao, attributes };
    alive++;
    for (const a of attributes) { const set = users.get(a); if (set) set.add(kept); else users.set(a, new Set([kept])); }
    return vao;
  };

  const drop = (kept: Kept): void => {
    for (const a of kept.attributes) { const set = users.get(a); if (set?.delete(kept) && !set.size) users.delete(a); }
    if (backend.vaoCache[kept.key] === kept.vao) delete backend.vaoCache[kept.key];
    // The list belongs to a render object that may live on with a new buffer. It has to ask for a vertex array again.
    if (backend.has(kept.attributes)) { const memory = backend.get(kept.attributes); if (memory.vaoGPU === kept.vao) memory.vaoGPU = undefined; }
    if (state.currentVAO === kept.vao) state.resetVertexState();
    backend.gl.deleteVertexArray(kept.vao);
    alive--;
  };

  const destroy = backend.destroyAttribute.bind(backend);
  backend.destroyAttribute = (attribute) => {
    for (const kept of [...(users.get(attribute) ?? [])]) drop(kept);
    // Attributes written by transform feedback have two buffers; three frees the one in use.
    const { buffers } = backend.get(attribute);
    if (buffers) for (const b of buffers) backend.gl.deleteBuffer(b);
    destroy(attribute);
  };

  const createIndex = backend.createIndexAttribute.bind(backend), update = backend.updateAttribute.bind(backend);
  backend.createIndexAttribute = (attribute) => { state.resetVertexState(); createIndex(attribute); };
  backend.updateAttribute = (attribute) => {
    if (backend.get(attribute).bufferType === backend.gl.ELEMENT_ARRAY_BUFFER) state.resetVertexState();
    update(attribute);
  };
  return () => alive;
}

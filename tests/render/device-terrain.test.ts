/** A dug block sends only what changed to the graphics card, and the card then draws exactly the rebuilt mesh. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { makeState, stateId, type MeshBucket, type RegionMesh } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { TerrainStore } from "../../src/render/core/terrain";
import { World } from "../../src/world/world";

const material = new THREE.MeshBasicNodeMaterial(), empty = (): MeshBucket => ({ data: new Uint32Array(0), index: new Uint32Array(0), quads: 0 });

type Words = Uint32Array | Uint16Array;
/** What three does with a buffer: the whole of it at first, then the marked ranges whenever the version rises. */
class Card {
  private readonly held = new Map<THREE.BufferAttribute, { copy: Words; version: number }>();
  bytes = 0; made = 0;
  see(a: THREE.BufferAttribute): Words {
    const array = a.array as Words, had = this.held.get(a);
    if (!had) { this.held.set(a, { copy: array.slice(), version: a.version }); this.bytes += array.byteLength; this.made++; return array; }
    if (had.version < a.version) {
      const ranges = a.updateRanges.length ? a.updateRanges : [{ start: 0, count: array.length }];
      for (const { start, count } of ranges) { had.copy.set(array.subarray(start, start + count), start); this.bytes += count * array.BYTES_PER_ELEMENT; expect((start * array.BYTES_PER_ELEMENT) % 4 + (count * array.BYTES_PER_ELEMENT) % 4).toBe(0); }
      a.clearUpdateRanges(); had.version = a.version;
    }
    return had.copy;
  }
}
const quadsOf = (data: Words, index: Words, count: number): string[] => {
  const out: string[] = [];
  for (let i = 0; i < count; i += 6) { const first = index[i] & ~3; out.push([...data.subarray(first * 4, first * 4 + 16), "|", ...[...index.subarray(i, i + 6)].map((k) => k - first)].join()); }
  return out.sort();
};

/** Draws a store near and far, and compares both with the mesh that a region was given last. */
function stage(store = new TerrainStore(), madeOnly?: boolean | "opaque") {
  const scene = new THREE.Scene(), card = new Card();
  const view = store.createView({ scene, madeOnly, castShadow: { opaque: true, cutout: true }, materials: { opaque: material, cutout: material, glass: material, liquid: material } });
  const drawn = (name: string, far: boolean, shadow = false): string[] => {
    const eye = new THREE.PerspectiveCamera(170, 1, 0.05, 400);
    // From above: right over the region, or so far away that only the first part of the index counts.
    eye.position.set(16, far ? 60 : 200, far ? 32 + 120 : 16); eye.lookAt(16, 40, 16); eye.updateMatrixWorld(); eye.updateProjectionMatrix();
    view.cull(eye, shadow ? { center: { x: 16, y: 40, z: 16 }, direction: { x: 0, y: 1, z: 0 }, radius: 96, castersOnly: true } : null);
    const mesh = scene.children[0].children.find((o) => o.visible && o.name === `terrain-${name}`) as THREE.Mesh | undefined;
    if (!mesh) return [];
    const g = mesh.geometry;
    return quadsOf(card.see(g.getAttribute("position") as THREE.BufferAttribute), card.see(g.getIndex()!), g.drawRange.count);
  };
  return { store, scene, card, view, drawn };
}
const copyOf = (b: MeshBucket): MeshBucket => ({ ...b, data: b.data.slice(), index: b.index.slice() });

describe("a region that is edited", () => {
  /** Random quads: a third of them buried, some of them plants in the cutout bucket, both ways to cut a quad in two. */
  const bucket = (list: number[], name: "opaque" | "cutout"): MeshBucket => {
    const plant = BLOCKS.find((b) => b.family === "plant")!.id, buried = (n: number): boolean => n % 3 === 0, sorted = name === "opaque" ? [...list.filter((n) => !buried(n)), ...list.filter(buried)] : list;
    const data = new Uint32Array(sorted.length * 16), index = new Uint32Array(sorted.length * 6);
    sorted.forEach((n, i) => {
      for (let c = 0; c < 4; c++) { const x = (n * 7) % 28 + (c === 1 || c === 2 ? 1 : 0), z = (n * 13) % 29 + (c > 1 ? 1 : 0); data.set([(x * 16) | ((z * 16) << 10) | (((n % 60) * 16) << 20), (name === "cutout" && n % 5 === 0 ? plant : BLOCK.dirt) | (c << 22), n * 2654435761, n], i * 16 + c * 4); }
      index.set((n & 1 ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0]).map((k) => k + i * 4), i * 6);
    });
    return { data, index, quads: sorted.length, ...(name === "opaque" ? { surfaceIndex: sorted.filter((n) => !buried(n)).length * 6 } : {}) };
  };
  it("expands ladders in Real and its shadows only, and replaces them after an edit", () => {
    const all = stage(), real = stage(all.store, true), world = new World(7);
    world.load(16, 16, 4);
    for (let i = 0; i < 4; i++) world.setBlock(8 + i * 4, 106, 16, makeState(BLOCK.ladder, i));
    const ladders = (view: typeof all, shadow = false) => view.drawn("cutout", false, shadow)
      .map((s) => s.split(",").slice(0, 16).map(Number)).filter((q) => stateId(q[1]) === BLOCK.ladder);
    for (const remaining of [4, 3, 2, 1, 0]) {
      const mesh = world.meshRegion(0, 0);
      expect(mesh.skin.ladders).toBe(remaining);
      all.store.setRegion({ ...mesh, version: 10 - remaining });
      const cards = ladders(all), pieces = ladders(real);
      expect(cards).toHaveLength(remaining);
      expect(pieces).toHaveLength(remaining * 26);
      expect(ladders(real, true)).toEqual(pieces);
      for (const q of pieces) {
        const facing = (q[1] >> 10) & 3, card = cards.find((c) => ((c[1] >> 10) & 3) === facing)!;
        for (let i = 0; i < 16; i += 4) {
          const x = (q[i] & 1023) - (8 + 4 * facing) * 16, z = ((q[i] >>> 10) & 1023) - 16 * 16;
          const y = (q[i] >>> 20) - 106 * 16, depth = [x, 16 - x, z, 16 - z][facing];
          if (Math.min(x, y, z, depth) < 0 || Math.max(x, y, z) > 16 || depth > 2) throw Error("Ladder left its cell");
          expect(q[i + 2] & 65535).toBe(card[2] & 65535);
        }
      }
      if (remaining > 0) world.setBlock(8 + (remaining - 1) * 4, 106, 16, 0);
    }
    all.store.dispose();
  });

  it("keeps ladders and torches in the close and far cuts when a leafy region is edited", () => {
    const all = stage(), real = stage(all.store, true), surface = new Uint32Array();
    for (const version of [1, 2, 3]) {
      const leaves = bucket([1,2,3,4,5,6,7,8,9,10], "cutout");
      const items = version === 2 ? [2, 8] : [1];
      for (let i = 0; i < leaves.quads; i++) {
        const id = items.includes(i) ? (i === 8 ? BLOCK.ladder : BLOCK.torch) : i === 4 ? BLOCK.fern : BLOCK.oak_leaves;
        for (let v = i * 16 + 1; v < i * 16 + 16; v += 4) leaves.data[v] = (leaves.data[v] & ~1023) | id;
      }
      all.store.setRegion({ rx: 0, rz: 0, version, minY: 0, maxY: 64, opaque: empty(), cutout: copyOf(leaves),
        glass: empty(), liquid: empty(), skin: { ground: surface, open: 0, leaves: surface, plants: surface, built: 0, cut: items.length } });
      const expected = items.flatMap((i) => quadsOf(leaves.data, leaves.index.subarray(i * 6, i * 6 + 6), 6)).sort();
      for (const far of [false, true]) {
        all.store.restNaturalSolids();
        expect(real.drawn("cutout", far)).toEqual(expected);
        expect(real.drawn("cutout", far, true)).toEqual(expected);
        expect(all.drawn("cutout", far)).toHaveLength(far ? 9 : 10);
      }
    }
    all.store.dispose();
  });
  it("draws sparse construction in Real with the original diagonals, keeping leaf shadows and other looks intact", () => {
    const all = stage(), real = stage(all.store, true), sun = stage(all.store, "opaque");
    const surface = new Uint32Array(), leaves = bucket([2], "cutout");
    const put = (b: MeshBucket, i: number, id: number) => {
      for (let v = i * 16 + 1; v < i * 16 + 16; v += 4) b.data[v] = (b.data[v] & ~1023) | id;
    };
    put(leaves, 0, BLOCK.oak_leaves);
    for (const version of [1, 2, 3, 4]) {
      const beds = bucket([1, 2, 3, 4, 5, 6, 7, 8, 9], "opaque");
      const built = version === 1 || version === 4 ? [] : [version - 2, 7];
      for (const i of built) put(beds, i, BLOCK.oak_planks);
      all.store.setRegion({ rx: 0, rz: 0, version, minY: 0, maxY: 64, opaque: copyOf(beds), cutout: copyOf(leaves),
        glass: empty(), liquid: empty(), skin: { ground: surface, open: 0, leaves: surface, plants: surface, built: built.length, cut: 0 } });
      for (let cycle = 0; cycle < 2; cycle++) {
        all.store.restNaturalSolids();
        for (const far of [false, true]) {
          const count = far ? beds.surfaceIndex! : beds.index.length;
          const expected = built.filter((i) => i * 6 < count).flatMap((i) => quadsOf(beds.data, beds.index.subarray(i * 6, i * 6 + 6), 6)).sort();
          expect(real.drawn("opaque", far)).toEqual(expected);
          if (far) expect(sun.drawn("opaque", far, true)).toEqual(expected);
          expect(all.drawn("opaque", far)).toEqual(quadsOf(beds.data, beds.index, count));
        }
        expect(real.drawn("cutout", false)).toEqual([]);
        expect(sun.drawn("cutout", false, true)).toEqual(quadsOf(leaves.data, leaves.index, 6));
        expect(all.drawn("cutout", false)).toHaveLength(1);
      }
    }
    all.store.dispose();
  });

  it("shows the rebuilt mesh after every one of many edits, near and far", () => {
    let seed = 5; const random = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    const { store, card, drawn } = stage(); let next = 900, list = Array.from({ length: 700 }, (_, i) => i + 1);
    for (let edit = 0; edit < 120; edit++) {
      // A few go, a few come, now and then a lot of them, and the order is kept as a mesher would keep it.
      const gone = new Set(Array.from({ length: edit % 17 === 9 ? 300 : random(9) }, () => list[random(list.length)])), more = Array.from({ length: edit % 13 === 5 ? 200 : random(12) }, () => next++);
      list = list.filter((n) => !gone.has(n)); list.splice(random(list.length), 0, ...more);
      const opaque = bucket(list, "opaque"), cutout = bucket(list.filter((n) => n % 2), "cutout"), mesh: RegionMesh = { rx: 0, rz: 0, version: edit, minY: 0, maxY: 64, opaque: copyOf(opaque), cutout: copyOf(cutout), glass: empty(), liquid: empty() };
      store.setRegion(mesh);
      // Not every edit is drawn before the next one comes.
      if (edit % 4 === 2) continue;
      expect(drawn("opaque", false)).toEqual(quadsOf(opaque.data, opaque.index, opaque.index.length));
      expect(drawn("opaque", true)).toEqual(quadsOf(opaque.data, opaque.index, opaque.surfaceIndex!));
      expect(drawn("cutout", false)).toEqual(quadsOf(cutout.data, cutout.index, cutout.index.length));
      expect(drawn("cutout", true)).toHaveLength(list.filter((n) => n % 2 && n % 5).length);
    }
    expect(card.made).toBeGreaterThan(4);        // it did run out of room on the way
    store.dispose();
  });

  it("sends a small part of a real region when a block is dug, and makes new buffers only when the room in them runs out", () => {
    const world = new World(7), { store, scene, card, drawn } = stage();
    const mesh = (version: number): RegionMesh => ({ ...world.meshRegion(0, 0), version });
    const look = (): THREE.BufferGeometry[] => { drawn("cutout", false); drawn("opaque", false); return (scene.children[0].children as THREE.Mesh[]).filter((m) => m.visible).map((m) => m.geometry); };
    store.setRegion(mesh(1)); look();
    // Dry ground with nothing growing on it and no water beside it, wherever this land has it: nobody digs water, and
    // plants and water lie in buffers of their own, which make room when they change for the first time.
    const kind = (x: number, y: number, z: number) => BLOCKS[stateId(world.get(x, y, z))];
    const dry = (x: number, z: number): boolean => { const y = world.top(x, z); return kind(x, y, z).bucket === "opaque" && kind(x, y, z).shape === "cube" && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => kind(x + a, y, z + b)?.shape !== "liquid"); };
    const places = Array.from({ length: 24 * 23 }, (_, i): [number, number] => [4 + (i * 7) % 24, 5 + (i * 11) % 23]).filter(([x, z]) => dry(x, z)).slice(0, 12); expect(places).toHaveLength(12);
    const whole = card.bytes, dig = (i: number): void => { const [x, z] = places[i]; world.setBlock(x, world.top(x, z), z, 0); store.setRegion(mesh(i + 2)); };
    dig(0); look();                              // the first one may make room
    const seen = new Set<number>(); let most = 0, grown = 0;
    for (let i = 1; i < 12; i++) {
      const before = card.bytes, made = card.made;
      dig(i); for (const g of look()) seen.add(g.id);
      // How full the buffers are depends on the land. Digging may cross the edge of the room once, and then there is plenty again.
      if (card.made > made) grown++; else most = Math.max(most, card.bytes - before);
      const fresh = world.meshRegion(0, 0);
      expect(drawn("opaque", false)).toEqual(quadsOf(fresh.opaque.data, fresh.opaque.index, fresh.opaque.index.length));
    }
    expect(grown).toBeLessThan(2); expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(whole / 6);
    // Shadows and grass of the Real style find out about an edit because the geometry is another one.
    expect(seen.size).toBeGreaterThanOrEqual(11);
    store.dispose();
  });

  it("leaves a region alone that comes back unchanged, and lets every shell of it go in the end", () => {
    const { store, scene, card, drawn } = stage(), a = bucket([1, 2, 3, 4, 5, 6], "opaque"), b = bucket([1, 2, 3, 7, 5, 6], "opaque"), at = (version: number, opaque: MeshBucket): RegionMesh => ({ rx: 0, rz: 0, version, minY: 0, maxY: 64, opaque: copyOf(opaque), cutout: empty(), glass: empty(), liquid: empty() });
    const geometry = (): THREE.BufferGeometry => { drawn("opaque", false); return (scene.children[0].children.find((o) => o.visible) as THREE.Mesh).geometry; };
    store.setRegion(at(1, a)); const first = geometry(), bytes = card.bytes;
    store.setRegion(at(2, a)); expect(geometry()).toBe(first); expect(card.bytes).toBe(bytes);
    const alive = new Set<THREE.BufferGeometry>();
    for (let i = 0; i < 60; i++) { store.setRegion(at(3 + i, i % 2 ? a : b)); const g = geometry(); if (!alive.has(g)) { alive.add(g); g.addEventListener("dispose", () => alive.delete(g)); } }
    expect(alive.size).toBeLessThanOrEqual(24);  // they do not pile up
    store.removeRegion(0, 0);
    expect(alive.size).toBe(0); expect(store.bytes()).toBe(0);
  });
});

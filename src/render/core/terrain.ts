/**
 * Region geometry, uploaded once and shared by every style. A style asks for a view: a set of meshes that pair the
 * shared geometry with its own materials.
 *
 * Meshes are pooled and never thrown away. three r183 keeps a draw record for every Mesh it has ever drawn, so a
 * streaming world that creates meshes leaks. Reusing the mesh and swapping its geometry keeps the record count flat.
 */
import * as THREE from "three/webgpu";
import { REGION, CHUNK, type RegionMesh, type Vec3 } from "../../contract";
import { BLOCK, BLOCKS } from "../../content/blocks";
import { LADDER_QUADS, writeLadder } from "./ladder";
import { LEAVES, MATTER, PLANTS as GROWTH } from "../../world/matter";
import { SHADOW_LAYER, type BucketName, type TerrainSource, type TerrainVertex, type TerrainView, type TerrainViewOptions, type LandRegion } from "../types";
import { decodeTerrain } from "./decode";
import { Sheet } from "./sheet";

export const REGION_SIZE = REGION * CHUNK;
const BUCKETS: readonly BucketName[] = ["opaque", "cutout", "glass", "liquid"];
const ORDER: Record<BucketName, number> = { opaque: 0, cutout: 0, liquid: 1, glass: 2 };

/**
 * Beyond this, buried faces (cave walls) are left out while the camera is outside. Nobody can see into a far cave through
 * the haze. The haze is closer on phones, so both limits shrink with the view distance.
 */
const DETAIL_REACH = 72, DETAIL_SHARE = 0.45;
/** From inside a cave they count as far as this share of the view; past it the haze has closed. */
const CAVE_SHARE = 0.8;
/** Beyond this, small plants are left out. They are a few pixels tall there, and most far regions then need one draw less. */
const PLANT_REACH = 96, PLANT_SHARE = 0.6;

/** Moves the quads of small plants to the end of an index and returns how many indices come before them. */
function plantsLast(data: Uint32Array, index: Uint32Array): number {
  const plants: number[] = [];
  let n = 0;
  for (let i = 0; i < index.length; i += 6) {
    if (isPlant(data[index[i] * 4 + 1] & 1023)) { for (let k = 0; k < 6; k++) plants.push(index[i + k]); continue; }
    if (n !== i) index.copyWithin(n, i, i + 6);
    n += 6;
  }
  index.set(plants, n);
  return n;
}

/** What can be drawn of one bucket: everything, or only what still matters far away. Boxes are relative to the region. */
interface Extent { count: number; box: THREE.Box3 }

/** Tight box around the quads of an index range. Much smaller than the region for water and trees, so more gets culled. */
function extent(data: Uint32Array, index: Uint32Array, count: number): Extent {
  let x0 = 4096, x1 = 0, y0 = 4096, y1 = 0, z0 = 4096, z1 = 0;
  // Six indices name the four corners of a quad, which stand together.
  for (let i = 0; i < count; i += 6) for (let first = (index[i] & ~3) * 4, k = first; k < first + 16; k += 4) {
    const w = data[k], x = w & 1023, z = (w >>> 10) & 1023, y = w >>> 20;
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  // Leaves sway and water sinks a little, so leave some room.
  return { count, box: new THREE.Box3(new THREE.Vector3(x0 / 16 - 0.3, y0 / 16 - 0.3, z0 / 16 - 0.3), new THREE.Vector3(x1 / 16 + 0.3, y1 / 16 + 0.3, z1 / 16 + 0.3)) };
}
const PLANTS = new Set(BLOCKS.filter((b) => b.family === "plant").map((b) => b.id));
const isPlant = (block: number): boolean => PLANTS.has(block);

interface Region {
  skin?: RegionMesh["skin"];
  key: string; x: number; z: number; minY: number; maxY: number; version: number;
  sheets: Partial<Record<BucketName, Sheet>>;
  whole: Partial<Record<BucketName, Extent>>;
  far: Partial<Record<BucketName, Extent>>;
  built?: Built | null;
  cut?: Built | null;
}

/** The Real surface pass and sun maps draw natural ground separately. A handful of props should not
 * keep the entire terrain mesh on the card. Extract the visible quads once per edit, only for those views.
 * Retain the original corners and drawing order, except for ladder cards
 * that become solid wood. Dense builds can still use the shared mesh. */
interface Built { sheet: Sheet; far: Extent; whole: Extent }
function madeGeometry(r: Region, bucket: "opaque" | "cutout"): Built | null {
  const count = bucket === "opaque" ? r.skin?.built : r.skin?.cut, solid = r.sheets[bucket];
  if (!count || !solid) return null;
  // Bound extra detail per region. A ladder tower can't force a duplicate of
  // a huge build. Dense regions retain the flat cutout as the fallback.
  const ladders = bucket === "cutout" ? r.skin?.ladders ?? 0 : 0;
  const detailed = ladders > 0 && ladders <= 64 && count <= 2048;
  if (!detailed && count * 12 >= r.whole[bucket]!.count) return null;
  const total = count + (detailed ? ladders * (LADDER_QUADS - 1) : 0);
  const data = new Uint32Array(total * 16), index = new Uint32Array(total * 6);
  let written = 0, far = 0;
  for (let i = 0; i < r.whole[bucket]!.count; i += 6) {
    const v = (solid.indices[i] & ~3) * 4;
    const id = solid.data[v + 1] & 1023;
    if (bucket === "opaque" ? MATTER[id] : LEAVES[id] || GROWTH[id]) continue;
    if (written >= total) return null;
    if (detailed && id === BLOCK.ladder) {
      writeLadder(solid.data, v, data, index, written);
      written += LADDER_QUADS;
    } else {
      data.set(solid.data.subarray(v, v + 16), written * 16);
      for (let j = 0; j < 6; j++) index[written * 6 + j] = written * 4 + (solid.indices[i + j] & 3);
      written++;
    }
    if (i < r.far[bucket]!.count) far = written * 6;
  }
  if (written !== total) return null;
  const whole = extent(data, index, index.length);
  return { sheet: Sheet.of(data, index, far, solid.shell.boundingSphere!), whole, far: far === index.length ? whole : extent(data, index, far) };
}

/** A one-quad mesh in the packed format, so pipelines can be compiled before the first region arrives. */
function placeholderGeometry(): THREE.BufferGeometry {
  const word = (x: number, z: number) => [(x * 16) | ((z * 16) << 10), 1 | (2 << 16) | (3 << 19), 0xf000, (x * 16) | ((z * 16) << 16)];
  return packedGeometry(new Uint32Array([...word(0, 0), ...word(0, 1), ...word(1, 1), ...word(1, 0)]), new Uint32Array([0, 1, 2, 0, 2, 3]));
}

function packedGeometry(data: Uint32Array, index: Uint32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(data, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

export interface CullCounts { regions: number; draws: number; triangles: number }

export class TerrainStore implements TerrainSource {
  readonly vertex: TerrainVertex = decodeTerrain();
  minY = 0; maxY = 0;
  /** Regions farther than this are skipped; fog has closed by then. Set by core with the tier. */
  viewDistance = 160;
  /** The camera is in a cave: buried faces are then drawn as far as everything else. Set by core. */
  inside = false;
  private regions = new Map<string, Region>();
  private views = new Set<View>();
  private readonly placeholder = placeholderGeometry();
  /** Counts every region that came, changed or went. */
  stamp = 0;

  get regionCount(): number { return this.regions.size; }
  /** The regions on the graphics card with their natural surfaces, leaves and plants, for looks that shape those themselves. */
  land(): Iterable<LandRegion> { return this.regions.values(); }
  has(rx: number, rz: number): boolean { return this.regions.has(`${rx},${rz}`); }

  setRegion(mesh: RegionMesh): void {
    const key = `${mesh.rx},${mesh.rz}`;
    const old = this.regions.get(key);
    if (old && old.version > mesh.version) return;             // a late worker answer must not undo a newer edit
    const region: Region = {
      key, x: mesh.rx * REGION_SIZE, z: mesh.rz * REGION_SIZE, minY: mesh.minY, maxY: mesh.maxY, version: mesh.version, sheets: {}, whole: {}, far: {}, skin: mesh.skin,
    };
    // Set by hand: three would otherwise read the packed words as floats.
    const h = (mesh.maxY - mesh.minY) / 2, half = REGION_SIZE / 2, sphere = new THREE.Sphere(new THREE.Vector3(half, mesh.minY + h, half), Math.hypot(half, h, half));
    for (const name of BUCKETS) {
      const bucket = mesh[name];
      if (!bucket.quads) continue;
      // src/world lists faces that see the sky first and says where they end. Other makers of meshes may not.
      const far = name === "cutout" ? plantsLast(bucket.data, bucket.index) : bucket.surfaceIndex ?? bucket.index.length;
      region.whole[name] = extent(bucket.data, bucket.index, bucket.index.length);
      region.far[name] = far === bucket.index.length ? region.whole[name] : extent(bucket.data, bucket.index, far);
      // After an edit most of a region is what it was, and stays on the graphics card.
      const before = old?.sheets[name];
      region.sheets[name] = !before ? Sheet.of(bucket.data, bucket.index, far, sphere) : before[name === "opaque" || name === "cutout" ? "take" : "replace"](bucket.data, bucket.index, far, sphere);
    }
    this.regions.set(key, region); this.stamp++;
    for (const view of this.views) view.place(region);
    old?.built?.sheet.dispose(); old?.cut?.sheet.dispose();
    if (old) for (const name of BUCKETS) if (old.sheets[name] !== region.sheets[name]) old.sheets[name]?.dispose();
    this.measure();
  }

  removeRegion(rx: number, rz: number): void {
    const key = `${rx},${rz}`, region = this.regions.get(key);
    if (!region) return;
    this.regions.delete(key); this.stamp++;
    for (const view of this.views) view.drop(key);
    this.free(region);
    this.measure();
  }

  clear(): void { for (const r of [...this.regions.values()]) this.removeRegion(r.x / REGION_SIZE, r.z / REGION_SIZE); }

  createView(options: TerrainViewOptions): TerrainView {
    const view = new View(options, this.placeholder, this, () => this.views.delete(view));
    this.views.add(view);
    for (const region of this.regions.values()) view.place(region);
    // One mesh of every bucket stands in the scene from the start, so that whatever compiles the scene meets every
    // material, also that of a bucket no region has yet: the first lake must not build a pipeline.
    view.warmObjects();
    return view;
  }

  /** Real draws natural surfaces, leaves and plants separately, including in sun maps.
   * Keep the packed words for a return to the other looks. Three uploads them on the next draw. */
  restNaturalSolids(): void {
    for (const r of this.regions.values()) {
      for (const bucket of ["opaque", "cutout"] as const) {
        const key = bucket === "opaque" ? "built" : "cut", sheet = r.sheets[bucket];
        if (!sheet || (!r[key] && r.skin?.[key] !== 0)) continue;
        sheet.rest();
        for (const view of this.views) view.refresh(r, bucket);
      }
    }
  }

  /** Bytes held by region buffers, for the capture report. */
  bytes(): number {
    let n = 0;
    for (const r of this.regions.values()) {
      for (const sheet of Object.values(r.sheets)) n += sheet.bytes;
      n += r.built?.sheet.bytes ?? 0;
      n += r.cut?.sheet.bytes ?? 0;
    }
    return n;
  }

  dispose(): void {
    for (const view of [...this.views]) view.dispose();
    this.clear();
    this.placeholder.dispose();
  }

  private free(region: Region): void { region.built?.sheet.dispose(); region.cut?.sheet.dispose(); for (const sheet of Object.values(region.sheets)) sheet.dispose(); }

  private measure(): void {
    let lo = Infinity, hi = -Infinity;
    for (const r of this.regions.values()) { lo = Math.min(lo, r.minY); hi = Math.max(hi, r.maxY); }
    this.minY = lo === Infinity ? 0 : lo; this.maxY = hi === -Infinity ? 0 : hi;
  }
}

const planes = new THREE.Frustum(), clip = new THREE.Matrix4(), box = new THREE.Box3();
const corner = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), dir = new THREE.Vector3();

interface Placed { region: Region; meshes: { mesh: THREE.Mesh; bucket: BucketName; built?: Built | null }[] }

class View implements TerrainView {
  counts: CullCounts = { regions: 0, draws: 0, triangles: 0 };
  private readonly root = new THREE.Group();
  private readonly placed = new Map<string, Placed>();
  private readonly spare: Record<BucketName, THREE.Mesh[]> = { opaque: [], cutout: [], glass: [], liquid: [] };

  constructor(private readonly options: TerrainViewOptions, private readonly placeholder: THREE.BufferGeometry, private readonly store: { viewDistance: number; inside: boolean }, private readonly onDispose: () => void) {
    this.root.name = "terrain";
    this.root.matrixAutoUpdate = false;
    options.scene.add(this.root);
  }

  place(region: Region): void {
    this.drop(region.key);
    const meshes: Placed["meshes"] = [];
    for (const bucket of BUCKETS) {
      const geometry = region.sheets[bucket]?.shell, material = this.options.materials[bucket];
      if (!geometry || !material) continue;
      const made = this.options.madeOnly;
      if (made && region.skin && ((bucket === "opaque" && region.skin.built === 0) || (made === true && bucket === "cutout" && region.skin.cut === 0))) continue;
      if (made && bucket === "opaque" && region.built === undefined) region.built = madeGeometry(region, bucket);
      if (made === true && bucket === "cutout" && region.cut === undefined) region.cut = madeGeometry(region, bucket);
      const built = made && bucket === "opaque" ? region.built : made === true && bucket === "cutout" ? region.cut : null;
      const mesh = this.spare[bucket].pop() ?? this.make(bucket, material);
      mesh.geometry = built?.sheet.shell ?? geometry;
      mesh.position.set(region.x, 0, region.z);
      mesh.updateMatrix();
      mesh.matrixWorld.copy(mesh.matrix);
      mesh.visible = false;               // cull() decides, so a new region cannot flash for one frame
      meshes.push({ mesh, bucket, built });
    }
    this.placed.set(region.key, { region, meshes });
  }

  refresh(region: Region, name: "opaque" | "cutout"): void {
    const part = this.placed.get(region.key)?.meshes.find(({ bucket }) => bucket === name);
    if (part && !part.built) part.mesh.geometry = region.sheets[name]!.shell;
  }

  drop(key: string): void {
    const placed = this.placed.get(key);
    if (!placed) return;
    this.placed.delete(key);
    for (const { mesh, bucket } of placed.meshes) { mesh.visible = false; mesh.geometry = this.placeholder; this.spare[bucket].push(mesh); }
  }

  cull(camera: THREE.PerspectiveCamera, shadow?: { center: Vec3; radius: number; direction: Vec3; castersOnly?: boolean } | null): void {
    camera.updateMatrixWorld();
    planes.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const at = camera.position, reach = this.store.viewDistance - 4, plants = Math.min(PLANT_REACH, reach * PLANT_SHARE);
    const detail = this.store.inside ? reach * CAVE_SHARE : Math.min(DETAIL_REACH, reach * DETAIL_SHARE);
    if (shadow) {
      dir.set(shadow.direction.x, shadow.direction.y, shadow.direction.z).normalize();
      right.set(Math.abs(dir.y) > 0.99 ? 1 : 0, Math.abs(dir.y) > 0.99 ? 0 : 1, 0).cross(dir).normalize();
      up.crossVectors(dir, right);
    }
    const counts = this.counts = { regions: 0, draws: 0, triangles: 0 };
    for (const { region, meshes } of this.placed.values()) {
      box.min.set(region.x, region.minY, region.z);
      box.max.set(region.x + REGION_SIZE, region.maxY, region.z + REGION_SIZE);
      const dx = Math.max(box.min.x - at.x, 0, at.x - box.max.x), dz = Math.max(box.min.z - at.z, 0, at.z - box.max.z);
      const gap = dx * dx + dz * dz, seen = shadow?.castersOnly !== true && gap < reach * reach && planes.intersectsBox(box);
      const lit = shadow ? this.touchesShadow(shadow.center, shadow.radius) : false;
      if (seen) counts.regions++;
      corner.set(region.x, 0, region.z);
      for (const { mesh, bucket, built } of meshes) {
        const reachOfAll = bucket === "cutout" ? plants : shadow?.castersOnly ? 0 : detail;
        const near = gap < reachOfAll * reachOfAll;
        const part = built ? (near ? built.whole : built.far) : (near ? region.whole : region.far)[bucket]!;
        mesh.visible = false;
        if (!part.count || !(seen || lit)) continue;
        box.copy(part.box).translate(corner);
        const shown = seen && planes.intersectsBox(box);
        const casts = lit && this.options.castShadow?.[bucket] === true && this.touchesShadow(shadow!.center, shadow!.radius);
        if (!shown && !casts) continue;
        // Geometry is shared, but every view culls right before it draws, so the range set here is the one used.
        mesh.geometry.setDrawRange(0, part.count);
        mesh.visible = true;
        mesh.layers.mask = (shown ? 1 : 0) | (casts ? 1 << SHADOW_LAYER : 0);
        counts.draws++; counts.triangles += part.count / 3;
      }
    }
  }

  /** The current box against the shadow's square column, measured across the light direction. */
  private touchesShadow(c: Vec3, radius: number): boolean {
    const cx = (box.min.x + box.max.x) / 2 - c.x, cy = (box.min.y + box.max.y) / 2 - c.y, cz = (box.min.z + box.max.z) / 2 - c.z;
    const ex = (box.max.x - box.min.x) / 2, ey = (box.max.y - box.min.y) / 2, ez = (box.max.z - box.min.z) / 2;
    // A caster far up the light would need to be a mountain to reach this area. The way counts over the ground: measured
    // along the light it grew while the sun went down, and a tree lost its whole long shadow at once.
    const flat = Math.hypot(dir.x, dir.z) || 1;
    if (Math.abs(dir.x * cx + dir.z * cz) - (Math.abs(dir.x) * ex + Math.abs(dir.z) * ez) > (radius + 40) * flat) return false;
    for (const a of [right, up]) {
      const gap = Math.abs(a.x * cx + a.y * cy + a.z * cz) - (Math.abs(a.x) * ex + Math.abs(a.y) * ey + Math.abs(a.z) * ez);
      if (gap > radius) return false;
    }
    return true;
  }

  setVisible(on: boolean): void { this.root.visible = on; }

  warmObjects(): THREE.Mesh[] {
    return BUCKETS.filter((b) => this.options.materials[b]).map((b) => {
      const mesh = this.spare[b][0] ?? this.make(b, this.options.materials[b]!);
      if (!this.spare[b].includes(mesh)) this.spare[b].push(mesh);
      return mesh;
    });
  }

  dispose(): void {
    this.onDispose();
    this.root.removeFromParent();
    this.root.clear();
    this.placed.clear();
  }

  private make(bucket: BucketName, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.placeholder, material);
    mesh.name = `terrain-${bucket}`;
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;           // cull() already tested the box, which is tighter than three's sphere
    mesh.castShadow = this.options.castShadow?.[bucket] === true;
    mesh.receiveShadow = this.options.receiveShadow === true;
    mesh.renderOrder = this.options.renderOrder?.[bucket] ?? ORDER[bucket];
    mesh.visible = false;
    this.root.add(mesh);
    return mesh;
  }
}

/** Culling results of a view made by this store, for the capture report. */
export const viewCounts = (view: TerrainView): CullCounts => (view as View).counts;

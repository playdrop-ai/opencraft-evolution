/**
 * Decides what to build next and hands finished pieces over as messages. It runs inside the worker, or on the main
 * thread in small steps when there is no worker; both send exactly the same messages.
 */
import { REGION } from "../contract";
import { keyOf, keyX, keyZ } from "./chunks";
import { REGION_BLOCKS } from "./mesher";
import { meshBuffers, type Post, type ToWorld } from "./protocol";
import { World } from "./world";

interface Wanted { rx: number; rz: number; rank: number }

export class Streamer {
  private world: World | null = null;
  private wanted: Wanted[] = [];
  private next = 0;                                   // everything before this in `wanted` is built
  private readonly built = new Set<number>();         // regions the main thread holds
  private readonly stale: number[] = [];              // built regions that need a new mesh, most urgent first
  private readonly sent = new Set<number>();          // chunks the main thread holds
  private bent = true;
  private lightDirty = false;
  private readonly flat = new Set<number>();          // built regions whose land was not worked out as one body
  private focus = { x: 0, z: 0, radius: 0, keep: 0, dx: 0, dz: 0 };

  constructor(private readonly post: Post) {}

  handle(m: ToWorld): void {
    if (m.t === "start") {
      this.lightDirty = false;
      this.world = new World(m.seed); this.world.bent = this.bent;
      if (m.edits) this.world.importEdits(m.edits);
      this.post({ t: "ready" }, []);
      return;
    }
    const w = this.world;
    if (m.t === "form") {
      this.bent = m.bent; if (w) w.bent = m.bent;
      // What was built without it is made anew, nearest first. The other way round nothing has to be done: no other look asks for it.
      if (m.bent) for (const key of [...this.flat].sort((a, b) => this.distance(keyX(a), keyZ(a)) - this.distance(keyX(b), keyZ(b)))) this.mark(key);
      return;
    }
    if (!w) return;
    if (m.t === "focus") { this.focus = m; this.plan(w); }
    else if (m.t === "edit") {
      if (w.setBlock(m.x, m.y, m.z, m.state)) { this.markCell(m.x, m.z); this.lightDirty = true; }
      // The chunk was dropped here while the edit was on its way: remember it for when the chunk returns.
      else w.edits.addUnseen(keyOf(m.x >> 4, m.z >> 4), (m.y << 8) | ((m.z & 15) << 4) | (m.x & 15), m.state);
    } else if (m.t === "import") {
      this.lightDirty = false;
      for (const c of w.store.map.values()) c.touched = 0;
      w.importEdits(m.edits);
      // Loaded chunks may have changed anywhere, so the main thread gets them whole again.
      this.sent.clear();
      for (const key of this.built) this.mark(key);
      for (const c of w.store.map.values()) c.touched = 0;
    }
  }

  /** Does one small job. Returns false when there is nothing left to do. */
  step(): boolean {
    const w = this.world;
    if (!w) return false;
    // Edits update light immediately. Transfer only the last image of each touched chunk
    // before its mesh, even when an explosion changes dozens of cells in the same turn.
    if (this.lightDirty) { this.lightDirty = false; this.flushLight(w); }
    const stale = this.stale.shift();
    if (stale !== undefined) { this.emitRegion(w, keyX(stale), keyZ(stale)); return true; }
    while (this.next < this.wanted.length) {
      const r = this.wanted[this.next];
      if (this.built.has(keyOf(r.rx, r.rz))) { this.next++; continue; }
      for (let cz = -1; cz <= REGION; cz++) for (let cx = -1; cx <= REGION; cx++) {
        const x = r.rx * REGION + cx, z = r.rz * REGION + cz;
        if (!w.store.at(x, z)) { w.loadChunk(x, z); return true; }
      }
      this.emitRegion(w, r.rx, r.rz);
      this.built.add(keyOf(r.rx, r.rz));
      this.next++;
      this.post({ t: "progress", done: this.built.size, total: Math.max(this.wanted.length, this.built.size), cost: { ...w.cost } }, []);
      return true;
    }
    return false;
  }

  private emitRegion(w: World, rx: number, rz: number): void {
    const mesh = w.meshRegion(rx, rz);
    if (w.bent) this.flat.delete(keyOf(rx, rz)); else this.flat.add(keyOf(rx, rz));
    for (let cz = 0; cz < REGION; cz++) for (let cx = 0; cx < REGION; cx++) this.sendChunk(w, rx * REGION + cx, rz * REGION + cz);
    this.post({ t: "region", mesh }, meshBuffers(mesh));
  }
  private sendChunk(w: World, cx: number, cz: number): void {
    const key = keyOf(cx, cz), c = w.store.at(cx, cz);
    if (!c || this.sent.has(key)) return;
    this.sent.add(key);
    c.touched = 0;
    const blocks = c.blocks.slice(), light = c.light.slice(), tops = c.tops.slice(), origins = w.edits.origins(key);
    this.post({ t: "chunk", cx, cz, blocks, light, tops, origins }, [blocks.buffer, light.buffer, tops.buffer, origins.buffer as ArrayBuffer]);
  }

  /** Sends changed light and marks every region whose faces can see it. */
  private flushLight(w: World): void {
    for (const c of w.store.map.values()) {
      if (c.touched === 0) continue;
      const t = c.touched;
      c.touched = 0;
      if (!this.sent.has(keyOf(c.cx, c.cz))) continue;
      const light = c.light.slice();
      this.post({ t: "light", cx: c.cx, cz: c.cz, light }, [light.buffer]);
      const x0 = t & 2 ? -1 : 0, x1 = t & 4 ? 1 : 0, z0 = t & 8 ? -1 : 0, z1 = t & 16 ? 1 : 0;
      for (let dz = z0; dz <= z1; dz++) for (let dx = x0; dx <= x1; dx++) this.mark(keyOf(Math.floor((c.cx + dx) / REGION), Math.floor((c.cz + dz) / REGION)));
    }
  }
  /** The region of an edited cell goes to the front of the line; neighbours that touch the cell follow. */
  private markCell(x: number, z: number): void {
    const own = keyOf(Math.floor(x / REGION_BLOCKS), Math.floor(z / REGION_BLOCKS));
    const at = this.stale.indexOf(own);
    if (at >= 0) this.stale.splice(at, 1);
    if (this.built.has(own)) this.stale.unshift(own);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) this.mark(keyOf(Math.floor((x + dx) / REGION_BLOCKS), Math.floor((z + dz) / REGION_BLOCKS)));
  }
  private mark(region: number): void { if (this.built.has(region) && !this.stale.includes(region)) this.stale.push(region); }

  /** Lists regions in view distance, nearest first and those ahead of the player before those behind. */
  private plan(w: World): void {
    const { x, z, radius, keep, dx, dz } = this.focus;
    const reach = Math.ceil(radius / REGION_BLOCKS) + 1, cx = Math.floor(x / REGION_BLOCKS), cz = Math.floor(z / REGION_BLOCKS);
    this.wanted = [];
    for (let rz = cz - reach; rz <= cz + reach; rz++) for (let rx = cx - reach; rx <= cx + reach; rx++) {
      const mx = (rx + 0.5) * REGION_BLOCKS - x, mz = (rz + 0.5) * REGION_BLOCKS - z, d = this.distance(rx, rz);
      if (d <= radius) this.wanted.push({ rx, rz, rank: d < 1 ? 0 : d - 0.35 * (mx * dx + mz * dz) });
    }
    this.wanted.sort((a, b) => a.rank - b.rank || a.rx - b.rx || a.rz - b.rz);
    this.next = 0;
    const needed = new Set<number>();
    for (const key of [...this.built]) {
      if (this.distance(keyX(key), keyZ(key)) <= keep) continue;
      this.built.delete(key); this.flat.delete(key);
      const at = this.stale.indexOf(key);
      if (at >= 0) this.stale.splice(at, 1);
      this.post({ t: "gone", rx: keyX(key), rz: keyZ(key) }, []);
    }
    const ring = (rx: number, rz: number): void => { for (let j = -1; j <= REGION; j++) for (let i = -1; i <= REGION; i++) needed.add(keyOf(rx * REGION + i, rz * REGION + j)); };
    for (const key of this.built) ring(keyX(key), keyZ(key));
    for (const r of this.wanted) ring(r.rx, r.rz);
    for (const key of [...w.store.map.keys()]) {
      if (needed.has(key)) continue;
      w.unloadChunk(keyX(key), keyZ(key));
      if (this.sent.delete(key)) this.post({ t: "drop", cx: keyX(key), cz: keyZ(key) }, []);
    }
  }
  /** Blocks from the focus to the nearest point of a region. */
  private distance(rx: number, rz: number): number {
    const ax = Math.max(rx * REGION_BLOCKS - this.focus.x, 0, this.focus.x - (rx + 1) * REGION_BLOCKS);
    const az = Math.max(rz * REGION_BLOCKS - this.focus.z, 0, this.focus.z - (rz + 1) * REGION_BLOCKS);
    return Math.sqrt(ax * ax + az * az);
  }
}

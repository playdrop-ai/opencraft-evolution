/**
 * Where light has to be found, and whose turn it is. Around the camera lies a grid of cells, one block apart. Light is kept where it can be seen: on
 * every face between a block and the open cell before it, and for bodies, leaves and mist in the open cells themselves. The processor knows the
 * blocks, so it keeps the list of those places and hands the graphics card a fixed amount of work each frame. No ray is spent inside rock.
 *
 * What lies close to the eye comes round almost every frame, the rest in turn, and what has just come into being goes first.
 */
import { HEIGHT } from "../../../contract";
import { HIGH, LOW, PASSES, SHARED, WHOLE, type Occupancy } from "./occupancy";

export const GX = 64, GY = 32, GZ = 64, CELLS = GX * GY * GZ;
/** Faces that can hold light at once. Most places need half of this. The fullest one found in two worlds, a wood over caves, has a twentieth too many, all of them out of sight: see `trade`. */
export const FACES = 24576;
/** Stands for the number of a face that found no room. */
export const LATE = 0xffff;
/** The most jobs a frame can hand over: faces, then open cells. */
export const FACE_JOBS = 8192, ROOM_JOBS = 2048;
/** What a job for open cells asks for. */
export const ONE_CELL = 0, EIGHT_CELLS = 1, FORGET = 2;

/** The way a surface looks, by the number of its face: +x, -x, +y, -y, +z, -z. */
export const LOOKS: readonly (readonly [number, number, number])[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
/** Looks a new face takes one after the other before it waits in line like all others. */
const SOON = 4;
/** Frames a block that was just set is known here before its mesh is sure to stand. Until then the wall it will hide is in sight, and keeps its light. */
const FADES = 24;
/** So far the eye can be from the middle of the grid before it moves along: a jump, or a step to and fro, moves nothing. */
export const SLACK = { x: 3, y: 2, z: 3 };
/** Farther than this and hardly anything of it would stay: then it starts anew around the eye. */
const LEAP = 16;
/** Half the size of the box around the eye in which light comes round quickest. */
const CLOSE = { x: 10, y: 7, z: 10 };
/** Sides of cells in one layer of the grid across z. */
const LAYER = GX * GY * 6;
/** Kinds of cells. */
const SHUT = 0, OPEN = 1, BESIDE = 2;

const slotOf = (x: number, y: number, z: number): number => ((z & (GZ - 1)) * GY + (y & (GY - 1))) * GX + (x & (GX - 1));
/** Eight cells of open air share one unit of work, named by their block of two by two by two. */
const eightOf = (x: number, y: number, z: number): number => (((z & (GZ - 1)) >> 1) * (GY / 2) + ((y & (GY - 1)) >> 1)) * (GX / 2) + ((x & (GX - 1)) >> 1);

export class Faces {
  /** Lowest corner of the grid, always even, so that groups of eight cells never lie across its border. */
  readonly base = { x: 0, y: 0, z: 0 };
  /** Two words a job, faces first. */
  readonly jobs = new Uint32Array((FACE_JOBS + ROOM_JOBS) * 2);
  faceJobs = 0;
  roomJobs = 0;
  /** Boxes of cells that hold the light of another place: x, y, z of the lowest cell and the size. To be wiped before anything is traced. */
  wipes: [number, number, number, number, number, number][] = [];
  /** Faces in use. */
  used = 0;
  /** Cell and side of each face that found no room. */
  private readonly late = new Set<number>();
  private turn = 0;

  private placed = false;
  /** Number of the face plus one, by cell and side. */
  private readonly held = new Uint16Array(CELLS * 6);
  /** The same for the graphics card, which must not believe a face before its first look: until then a number still holds the light of the place it had before. */
  readonly told = new Uint16Array(CELLS * 6);
  /** 1 for each layer of the grid, across z, in which `told` changed. */
  private readonly news = new Uint8Array(GZ);
  /** Faces that had their first look in the last frame. */
  private met: number[] = [];
  /** Cell and side plus one, by number of the face; 0 where the number is free. */
  private readonly where = new Uint32Array(FACES);
  private readonly free: number[] = [];
  private high = 0;
  /** How often each face was looked at, up to 255, and in which frame last. */
  private readonly looks = new Uint8Array(FACES);
  private readonly when = new Uint32Array(FACES);
  /** 1 where a shining block stands in the same wall close by. */
  private readonly glows = new Uint8Array(FACES);
  private readonly kind = new Uint8Array(CELLS);
  private readonly half = new Uint8Array(CELLS);
  /** Units of open air: a cell, or `CELLS` plus the number of eight. `unitAt` finds them again, plus one. */
  private units: number[] = [];
  private readonly unitAt = new Uint32Array(CELLS + CELLS / 8);
  /** 1 once a unit has had its first look. */
  private readonly rounds = new Uint8Array(CELLS);
  private readonly roundWhen = new Uint32Array(CELLS);
  private soonFaces: number[] = [];
  private soonRooms: number[] = [];
  private closeFaces: number[] = [];
  private closeRooms: number[] = [];
  private closeFace = 0; private closeRoom = 0; private farFace = 0; private farRoom = 0;
  private fading: { x: number; y: number; z: number; left: number }[] = [];
  private frame = 0;

  constructor(private readonly blocks: Occupancy) { blocks.changed = (...box) => { this.survey(...box, false); }; }

  /** Everything is looked at anew from here. */
  forget(): void { this.placed = false; }

  /** Faces that found no room. */
  get missed(): number { return this.late.size; }

  /** How far the grid has to move so that the eye is close enough to its middle, always in steps of two. It never leaves the world. */
  private dues(x: number, y: number, z: number): number[] {
    const b = this.base, by = (off: number, slack: number): number => (Math.abs(off) > slack ? 2 * Math.ceil((Math.abs(off) - slack) / 2) * Math.sign(off) : 0);
    return [by(x - b.x - GX / 2, SLACK.x), Math.min(HEIGHT - GY, Math.max(0, b.y + by(y - b.y - GY / 2, SLACK.y))) - b.y, by(z - b.z - GZ / 2, SLACK.z)];
  }
  /** Whether the eye is so far away that all of the light is of another place. */
  lost(x: number, y: number, z: number): boolean { return this.placed && this.dues(x, y, z).some((d) => Math.abs(d) > LEAP); }

  /** Moves the grid to the eye, for a walk along one axis in a frame. What comes in on one side takes the place of what went out on the other. */
  follow(x: number, y: number, z: number): void {
    const b = this.base;
    if (!this.placed || this.lost(x, y, z)) {
      const to = { x: 2 * Math.round(x / 2) - GX / 2, y: Math.min(HEIGHT - GY, Math.max(0, 2 * Math.round(y / 2) - GY / 2)), z: 2 * Math.round(z / 2) - GZ / 2 };
      this.held.fill(0); this.where.fill(0); this.free.length = 0; this.high = this.used = 0; this.late.clear(); this.kind.fill(SHUT); this.unitAt.fill(0); this.rounds.fill(0);
      this.units = []; this.soonFaces = []; this.soonRooms = []; this.closeFaces = []; this.closeRooms = []; this.fading = [];
      this.closeFace = this.closeRoom = this.farFace = this.farRoom = 0; this.told.fill(0); this.news.fill(1); this.met = [];
      Object.assign(b, to); this.placed = true; this.wipes = [[b.x, b.y, b.z, GX, GY, GZ]];
      this.survey(b.x, b.y, b.z, b.x + GX - 1, b.y + GY - 1, b.z + GZ - 1, true);
      return;
    }
    const all = this.dues(x, y, z); if (!all.some((d) => d)) return;
    // Up and down is the dearest, and can wait for the other two. After a leap of several steps nothing waits.
    const leap = all.some((d) => Math.abs(d) > 2), dx = all[0], dz = dx && !leap ? 0 : all[2], dy = (dx || dz) && !leap ? 0 : all[1]; b.x += dx; b.y += dy; b.z += dz;
    const strip = (at: number, by: number, size: number): [number, number] => (by > 0 ? [at + size - by, by] : [at, -by]);
    const come = (x0: number, y0: number, z0: number, sx: number, sy: number, sz: number): void => { this.wipes.push([x0, y0, z0, sx, sy, sz]); this.survey(x0, y0, z0, x0 + sx - 1, y0 + sy - 1, z0 + sz - 1, true); };
    if (dx) { const [at, n] = strip(b.x, dx, GX); come(at, b.y, b.z, n, GY, GZ); }
    if (dy) { const [at, n] = strip(b.y, dy, GY); come(b.x, at, b.z, GX, n, GZ); }
    if (dz) { const [at, n] = strip(b.z, dz, GZ); come(b.x, b.y, at, GX, GY, n); }
    this.closeFaces.length = this.closeRooms.length = 0;
  }

  /** Looks at a box of cells and at those around it, whose walls it may be. `fresh`: the cells hold nothing yet. */
  private survey(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, fresh: boolean): void {
    if (!this.placed) return;
    // The glow of a shining block reaches two blocks along its wall.
    const b = this.base, by = fresh ? 0 : 2, ax = Math.max(b.x, x0 - by), ay = Math.max(b.y, y0 - by), az = Math.max(b.z, z0 - by), ex = Math.min(b.x + GX - 1, x1 + by), ey = Math.min(b.y + GY - 1, y1 + by), ez = Math.min(b.z + GZ - 1, z1 + by);
    if (ax > ex || ay > ey || az > ez) return;
    for (let z = az; z <= ez; z++) for (let y = ay; y <= ey; y++) for (let x = ax; x <= ex; x++) this.look(x, y, z, fresh);
    for (let z = az & ~1; z <= ez; z += 2) for (let y = ay & ~1; y <= ey; y += 2) for (let x = ax & ~1; x <= ex; x += 2) this.group(x, y, z);
    if (!fresh) this.closeFaces.length = this.closeRooms.length = 0;
  }

  private look(x: number, y: number, z: number, fresh: boolean): void {
    // Land that has not been read yet is shut: no light is looked for in it, and none is believed.
    const o = this.blocks, slot = slotOf(x, y, z), own = o.knows(x, z) ? o.body(x, y, z) : WHOLE, was = this.kind[slot];
    // Rays pass through ice and glass, but light falls on them. In open air each side of them is a face like any other: the cells over a frozen lake would only know it in groups
    // of eight, and a torch on the ice burns lower than the middle of those.
    // On the free side of a door, keep light on the sill and jambs. The leaf cuts both the sample area and the connections to neighbouring cells in relight.ts.
    const exposed = own === PASSES || (own === SHARED && o.hasLeaf(x, y, z)), air = exposed && !o.filled(x, y, z);
    let walls = 0;
    for (let f = 0; f < 6; f++) {
      const n = LOOKS[f], at = slot * 6 + f, stands = own !== WHOLE && (o.body(x - n[0], y - n[1], z - n[2]) !== PASSES || (air && o.clear(x - n[0], y - n[1], z - n[2]))), wall = stands && exposed;
      if (stands) walls++;
      if (this.held[at] && (!wall || fresh)) this.drop(at); else if ((!wall || fresh) && this.late.size && this.late.delete(at)) this.tell(at, 0);
      if (wall) { if (!this.held[at]) this.take(at); if (this.held[at]) this.glows[this.held[at] - 1] = this.shinesBeside(x - n[0], y - n[1], z - n[2], f >> 1) ? 1 : 0; }
    }
    this.half[slot] = own === LOW ? 1 : own === HIGH ? 2 : 0;
    this.kind[slot] = own === WHOLE ? SHUT : walls || own !== PASSES ? BESIDE : OPEN;
    if (fresh) this.rounds[slot] = 0;
    else if (own === WHOLE) { if (was !== SHUT) this.fading.push({ x, y, z, left: FADES }); }
    else if (was === SHUT) this.rounds[slot] = 0;
  }
  private shinesBeside(x: number, y: number, z: number, axis: number): boolean {
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (axis === 0 ? this.blocks.shines(x, y + i, z + j) : axis === 1 ? this.blocks.shines(x + i, y, z + j) : this.blocks.shines(x + i, y + j, z)) return true;
    return false;
  }

  private take(at: number): void {
    if (!this.free.length && this.high >= FACES) { this.late.add(at); this.tell(at, LATE); return; }
    const n = this.free.length ? this.free.pop()! : this.high++;
    this.held[at] = n + 1; this.where[n] = at + 1; this.looks[n] = 0; this.used++; this.soonFaces.push(n);
  }
  private drop(at: number): void { const n = this.held[at] - 1; this.held[at] = 0; this.where[n] = 0; this.free.push(n); this.used--; this.tell(at, 0); }
  /** Where there are more faces than numbers, those close to the eye get theirs from others far away. */
  private trade(): void {
    if (!this.late.size || this.frame % 8) return;
    const { eye } = this, b = this.base, spot = (at: number): [number, number, number] => { const p = this.place(Math.floor(at / 6)); return [b.x + (p & 255), b.y + ((p >> 8) & 255), b.z + (p >> 16)]; };
    const far = (at: number): number => { const [x, y, z] = spot(at); return Math.max(Math.abs(x + 0.5 - eye.x), 2 * Math.abs(y + 0.5 - eye.y), Math.abs(z + 0.5 - eye.z)); };
    let tries = 4096;
    for (const [at, d] of [...this.late].map((at) => [at, far(at)] as const).sort((p, q) => p[1] - q[1]).slice(0, 512)) {
      while (!this.free.length && this.high >= FACES && tries-- > 0) { this.turn = (this.turn + 1) % FACES; const w = this.where[this.turn] - 1; if (w >= 0 && far(w) > d + 4) { this.drop(w); this.late.add(w); this.tell(w, LATE); } }
      if (!this.free.length && this.high >= FACES) return;
      this.late.delete(at); this.look(...spot(at), false);
    }
  }
  private tell(at: number, face: number): void { if (this.told[at] !== face) { this.told[at] = face; this.news[Math.floor(at / LAYER)] = 1; } }
  /** Runs of `told` that changed since the last call: first entry and length. */
  takeNews(): [number, number][] {
    const out: [number, number][] = [];
    for (let z = 0; z < GZ; z++) if (this.news[z]) { const last = out[out.length - 1]; if (last && last[0] + last[1] === z * LAYER) last[1] += LAYER; else out.push([z * LAYER, LAYER]); }
    this.news.fill(0); return out;
  }

  /** Eight cells of open air are one unit of work. Where a wall or a slab is near each cell is one of its own. */
  private group(x: number, y: number, z: number): void {
    const eight = CELLS + eightOf(x, y, z), first = slotOf(x, y, z), slots = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => slotOf(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2)));
    if (slots.every((s) => this.kind[s] === OPEN)) { for (const s of slots) this.leave(s); this.join(eight, this.rounds[first]); return; }
    // The cells of a group that is split up keep what they had together.
    if (this.unitAt[eight]) { this.leave(eight); for (const s of slots) if (this.kind[s] !== SHUT) this.rounds[s] = Math.max(this.rounds[s], this.rounds[first]); }
    for (const s of slots) if (this.kind[s] === SHUT) this.leave(s); else this.join(s, this.rounds[s]);
  }
  private join(unit: number, rounds: number): void {
    if (!this.unitAt[unit]) { this.units.push(unit); this.unitAt[unit] = this.units.length; }
    if (rounds === 0) this.soonRooms.push(unit);
  }
  private leave(unit: number): void {
    const at = this.unitAt[unit]; if (!at) return;
    const last = this.units.pop()!; this.unitAt[unit] = 0;
    if (last !== unit) { this.units[at - 1] = last; this.unitAt[last] = at; }
  }

  /** Whether everything in sight around the eye has been looked at often enough to be shown. */
  get close(): boolean { return this.placed && this.nearFaces().every((n) => this.looks[n] >= SOON); }

  private box(x: number, y: number, z: number, each: (x: number, y: number, z: number) => void, step: number): void {
    const b = this.base, from = (v: number, by: number, low: number): number => Math.max(low, Math.floor(v) - by) & -step;
    for (let k = from(z, CLOSE.z, b.z); k <= Math.min(b.z + GZ - 1, z + CLOSE.z); k += step) for (let j = from(y, CLOSE.y, b.y); j <= Math.min(b.y + GY - 1, y + CLOSE.y); j += step) for (let i = from(x, CLOSE.x, b.x); i <= Math.min(b.x + GX - 1, x + CLOSE.x); i += step) each(i, j, k);
  }
  private readonly eye = { x: 0, y: 0, z: 0 };
  private nearFaces(): number[] {
    const out: number[] = [];
    this.box(this.eye.x, this.eye.y, this.eye.z, (x, y, z) => { const at = slotOf(x, y, z) * 6; for (let f = 0; f < 6; f++) if (this.held[at + f]) out.push(this.held[at + f] - 1); }, 1);
    return out;
  }
  private nearRooms(): number[] {
    const out: number[] = [];
    this.box(this.eye.x, this.eye.y, this.eye.z, (x, y, z) => {
      const eight = CELLS + eightOf(x, y, z);
      if (this.unitAt[eight]) { out.push(eight); return; }
      for (let i = 0; i < 8; i++) { const s = slotOf(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2)); if (this.unitAt[s]) out.push(s); }
    }, 2);
    return out;
  }

  /** Writes the work of this frame: at most so many faces and so many units of open air, each at most once. */
  plan(x: number, y: number, z: number, faces: number, rooms: number): void {
    this.frame++; this.faceJobs = this.roomJobs = 0; Object.assign(this.eye, { x, y, z });
    for (const n of this.met) if (this.where[n] && this.looks[n]) this.tell(this.where[n] - 1, n + 1);
    this.met.length = 0; this.trade();
    // Who finds no room in this frame has to wait for the next: light that stays in a wall would shine on beside it for good.
    this.fading = this.fading.filter((f) => {
      if (--f.left > 0) return true;
      const slot = slotOf(f.x, f.y, f.z); if (!this.inside(f.x, f.y, f.z) || this.kind[slot] !== SHUT) return false;
      if (this.roomJobs >= rooms) return true;
      this.room(slot, FORGET); return false;
    });
    // What is new goes first, but leaves some of the frame to the rest.
    const most = (all: number, waiting: number): number => (waiting > all * 4 ? all : Math.ceil(all * 0.6));
    this.soonFaces = this.first(this.soonFaces, most(faces, this.soonFaces.length), (n) => { if (this.where[n] && this.looks[n] < SOON) this.face(n); return this.where[n] !== 0 && this.looks[n] < SOON; }, () => this.faceJobs);
    this.soonRooms = this.first(this.soonRooms, most(rooms, this.soonRooms.length), (u) => { if (this.unitAt[u] && this.roundsOf(u) === 0) this.unit(u); return false; }, () => this.roomJobs);
    // Then what is close to the eye, half of what is left, and with the rest a walk through all.
    const halfFaces = this.faceJobs + Math.ceil((faces - this.faceJobs) / 2), halfRooms = this.roomJobs + Math.ceil((rooms - this.roomJobs) / 2);
    if (this.closeFace >= this.closeFaces.length) { this.closeFaces = this.nearFaces(); this.closeFace = 0; }
    for (; this.closeFace < this.closeFaces.length && this.faceJobs < halfFaces; this.closeFace++) this.face(this.closeFaces[this.closeFace]);
    if (this.closeRoom >= this.closeRooms.length) { this.closeRooms = this.nearRooms(); this.closeRoom = 0; }
    for (; this.closeRoom < this.closeRooms.length && this.roomJobs < halfRooms; this.closeRoom++) this.unit(this.closeRooms[this.closeRoom]);
    for (let n = 0; n < this.high && this.faceJobs < faces; n++) { this.farFace = (this.farFace + 1) % this.high; this.face(this.farFace); }
    for (let n = 0; n < this.units.length && this.roomJobs < rooms; n++) { this.farRoom = (this.farRoom + 1) % this.units.length; this.unit(this.units[this.farRoom]); }
  }
  /** Works through a queue until the frame is full; `again` tells whether a thing wants another turn. */
  private first(queue: number[], most: number, again: (n: number) => boolean, done: () => number): number[] {
    const back: number[] = []; let i = 0;
    for (; i < queue.length && done() < most; i++) if (again(queue[i])) back.push(queue[i]);
    // Those that had a turn go to the end, so that all of them get a first look before any gets its second.
    return i === 0 ? queue : queue.slice(i).concat(back);
  }

  private inside(x: number, y: number, z: number): boolean { const b = this.base; return x >= b.x && y >= b.y && z >= b.z && x < b.x + GX && y < b.y + GY && z < b.z + GZ; }
  /** Place of a slot in the grid, as the shader reads it: a byte for each direction. */
  private place(slot: number): number {
    const b = this.base, x = slot & (GX - 1), y = (slot >> 6) & (GY - 1), z = slot >> 11;
    return ((x - b.x) & (GX - 1)) | (((y - b.y) & (GY - 1)) << 8) | (((z - b.z) & (GZ - 1)) << 16);
  }
  private face(n: number): void {
    const at = this.where[n] - 1; if (at < 0 || this.when[n] === this.frame) return;
    this.when[n] = this.frame;
    const slot = Math.floor(at / 6), j = this.faceJobs++ * 2, looks = this.looks[n];
    this.jobs[j] = n | ((at - slot * 6) << 16) | ((looks === 0 ? 1 : 0) << 19) | (this.glows[n] << 20); this.jobs[j + 1] = this.place(slot);
    if (looks === 0) this.met.push(n);
    if (looks < 255) this.looks[n]++;
  }
  private roundsOf(unit: number): number { return this.rounds[this.cellOf(unit)]; }
  /** The cell that names a unit: itself, or the lowest of its eight. */
  private cellOf(unit: number): number { if (unit < CELLS) return unit; const e = unit - CELLS; return slotOf((e & (GX / 2 - 1)) << 1, ((e >> 5) & (GY / 2 - 1)) << 1, (e >> 9) << 1); }
  private unit(unit: number): void {
    const slot = this.cellOf(unit); if (!this.unitAt[unit] || this.roundWhen[slot] === this.frame) return;
    this.roundWhen[slot] = this.frame;
    this.room(slot, unit < CELLS ? ONE_CELL : EIGHT_CELLS); this.rounds[slot] = 1;
  }
  private room(slot: number, kind: number): void {
    let mask = 0; for (let f = 0; f < 6; f++) if (this.held[slot * 6 + f]) mask |= 1 << f;
    const j = (FACE_JOBS + this.roomJobs++) * 2;
    this.jobs[j] = mask | (kind << 6) | (this.half[slot] << 8); this.jobs[j + 1] = this.place(slot);
  }
}

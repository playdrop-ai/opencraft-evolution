/** Compact binary reading and writing. Whole numbers are variable length, so small values cost one byte. */
export class ByteWriter {
  private bytes: Uint8Array;
  private view: DataView;
  private n = 0;
  constructor(size = 256) { this.bytes = new Uint8Array(size); this.view = new DataView(this.bytes.buffer); }
  get length(): number { return this.n; }

  private room(more: number): void {
    if (this.n + more <= this.bytes.length) return;
    const next = new Uint8Array(Math.max(this.bytes.length * 2, this.n + more));
    next.set(this.bytes); this.bytes = next; this.view = new DataView(next.buffer);
  }
  byte(v: number): this { this.room(1); this.bytes[this.n++] = v; return this; }
  uint(v: number): this {
    this.room(5); v >>>= 0;
    while (v > 127) { this.bytes[this.n++] = (v & 127) | 128; v >>>= 7; }
    this.bytes[this.n++] = v;
    return this;
  }
  int(v: number): this { return this.uint((v << 1) ^ (v >> 31)); }
  u16(v: number): this { this.room(2); this.view.setUint16(this.n, v, true); this.n += 2; return this; }
  f32(v: number): this { this.room(4); this.view.setFloat32(this.n, v, true); this.n += 4; return this; }
  f64(v: number): this { this.room(8); this.view.setFloat64(this.n, v, true); this.n += 8; return this; }
  raw(v: Uint8Array): this { this.room(v.length); this.bytes.set(v, this.n); this.n += v.length; return this; }
  text(s: string): this { const b = new TextEncoder().encode(s); return this.uint(b.length).raw(b); }
  /** A copy, so the writer can be used again. */
  done(): Uint8Array { return this.bytes.slice(0, this.n); }
}

/** Every read is checked: data from the wire may be short, long or nonsense, and then this throws. */
export class ByteReader {
  private n = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) { this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  get left(): number { return this.bytes.length - this.n; }
  private need(count: number): void { if (count < 0 || this.left < count) throw new Error("message is cut short"); }

  byte(): number { this.need(1); return this.bytes[this.n++]; }
  uint(): number {
    let v = 0;
    for (let shift = 0; shift < 35; shift += 7) { const b = this.byte(); v |= (b & 127) << shift; if (b < 128) return v >>> 0; }
    throw new Error("message holds a broken number");
  }
  int(): number { const v = this.uint(); return (v >>> 1) ^ -(v & 1); }
  u16(): number { this.need(2); const v = this.view.getUint16(this.n, true); this.n += 2; return v; }
  f32(): number { this.need(4); const v = this.view.getFloat32(this.n, true); this.n += 4; return v; }
  f64(): number { this.need(8); const v = this.view.getFloat64(this.n, true); this.n += 8; return v; }
  raw(count: number): Uint8Array { this.need(count); const v = this.bytes.slice(this.n, this.n + count); this.n += count; return v; }
  text(max: number): string { const n = this.uint(); if (n > max) throw new Error("message holds too much text"); return new TextDecoder().decode(this.raw(n)); }
  end(): void { if (this.left) throw new Error("message has extra data at the end"); }
}

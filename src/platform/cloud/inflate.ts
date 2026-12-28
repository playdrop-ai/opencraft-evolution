/**
 * Reads "deflate" data (RFC 1950 and 1951) in one go. The browser's own reader only works in steps, and joining two
 * versions of a world must finish before a closing page is gone. Throws on damaged data; the checksum is verified.
 */
const LENGTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BACK = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const BACK_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
/** Far above any real state. Stops a tiny text that would unfold into gigabytes. */
const MOST = 32 * 1024 * 1024;

const broken = () => new Error("save_state_damaged");
/** How many codes have each length, and the symbols in the order of their codes. */
interface Codes { count: Uint16Array; symbols: Uint16Array }
function codes(lengths: ArrayLike<number>): Codes {
  const count = new Uint16Array(16), at = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) count[lengths[i]]++;
  for (let n = 1; n < 15; n++) at[n + 1] = at[n] + count[n];
  for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbols[at[lengths[i]]++] = i;
  return { count, symbols };
}
const FIXED = codes(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))), FIXED_BACK = codes(new Array<number>(30).fill(5));

export function inflate(data: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(1024, data.length * 6)), size = 0, at = 2, held = 0, holding = 0;
  if (data.length < 6 || (data[0] & 15) !== 8 || ((data[0] << 8) | data[1]) % 31 || data[1] & 32) throw broken();
  const bits = (n: number): number => {
    while (holding < n) { if (at >= data.length) throw broken(); held |= data[at++] << holding; holding += 8; }
    const v = held & ((1 << n) - 1);
    held >>>= n; holding -= n;
    return v;
  };
  const symbol = ({ count, symbols }: Codes): number => {
    for (let n = 1, code = 0, first = 0, index = 0; n < 16; n++) {
      code |= bits(1);
      if (code - count[n] < first) return symbols[index + code - first];
      index += count[n]; first = (first + count[n]) << 1; code <<= 1;
    }
    throw broken();
  };
  const room = (n: number): void => {
    if (size + n > MOST) throw broken();
    if (size + n > out.length) { const next = new Uint8Array(Math.max(out.length * 2, size + n)); next.set(out); out = next; }
  };
  for (let last = 0; !last;) {
    last = bits(1);
    const kind = bits(2);
    if (kind === 3) throw broken();
    if (kind === 0) {
      held = 0; holding = 0;                             // stored as it is, from the next whole byte
      const n = data[at] | (data[at + 1] << 8);
      if (at + 4 + n > data.length || (n ^ 0xffff) !== (data[at + 2] | (data[at + 3] << 8))) throw broken();
      room(n); out.set(data.subarray(at + 4, at + 4 + n), size); size += n; at += 4 + n;
      continue;
    }
    let text = FIXED, back = FIXED_BACK;
    if (kind === 2) {
      const texts = bits(5) + 257, backs = bits(5) + 1, n = bits(4) + 4, small = new Uint8Array(19), all = new Uint8Array(texts + backs);
      for (let i = 0; i < n; i++) small[ORDER[i]] = bits(3);
      const how = codes(small);
      for (let i = 0; i < all.length;) {
        const s = symbol(how);
        if (s < 16) { all[i++] = s; continue; }
        if (s === 16 && !i) throw broken();
        const value = s === 16 ? all[i - 1] : 0, times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        if (i + times > all.length) throw broken();
        all.fill(value, i, i += times);
      }
      text = codes(all.subarray(0, texts)); back = codes(all.subarray(texts));
    }
    for (let s = symbol(text); s !== 256; s = symbol(text)) {
      if (s < 256) { room(1); out[size++] = s; continue; }
      const l = s - 257;
      if (l > 28) throw broken();
      const n = LENGTH[l] + bits(LENGTH_BITS[l]), b = symbol(back);
      if (b > 29) throw broken();
      const from = BACK[b] + bits(BACK_BITS[b]);
      if (from > size) throw broken();
      room(n);
      for (let i = 0; i < n; i++, size++) out[size] = out[size - from];
    }
  }
  let a = 1, b = 0;
  for (let i = 0; i < size; i++) { a = (a + out[i]) % 65521; b = (b + a) % 65521; }
  if (at + 4 > data.length || ((b << 16) | a) !== ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3])) throw broken();
  return out.subarray(0, size);
}

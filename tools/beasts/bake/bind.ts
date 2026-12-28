/** Lays the pictures of all animals side by side, with a corner for strands of hair, and packs them: `node bind.js <work> <kinds>`. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { strands } from '../playdrop/core/strands';
import { HERD, PICTURE, STRANDS } from './herd';

const [work, kinds] = process.argv.slice(2), S = PICTURE;
const paint = new Uint8Array(S * S * 4).fill(255), lean = new Uint8Array(S * S * 4);
for (let i = 0; i < S * S; i++) { lean[i * 4] = lean[i * 4 + 1] = 128; lean[i * 4 + 2] = lean[i * 4 + 3] = 255; }
const lay = (from: Uint8Array, to: Uint8Array, [x, y, w, h]: readonly number[]): void => { for (let r = 0; r < h; r++) to.set(from.subarray(r * w * 4, (r + 1) * w * 4), ((y + r) * S + x) * 4); };
for (const kind of kinds.split(',')) for (const [name, to] of [['paint', paint], ['lean', lean]] as const) if (existsSync(`${work}/${kind}.${name}.raw`)) lay(readFileSync(`${work}/${kind}.${name}.raw`), to, HERD[kind].tile);
// Strands for manes and tails: the two bundles of long hair of the pack, half as wide.
{
  const { data, width, height } = strands().image as unknown as { data: Uint8Array; width: number; height: number }, [, , w, h] = STRANDS, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) { const a = (Math.min(height - 1, y) * width + x * 2) * 4 + k; out[(y * w + x) * 4 + k] = (data[a] + data[a + 4]) / 2; }
  lay(out, paint, STRANDS);
}
// Packing takes minutes, so a picture that is the same as last time stays as it is.
const out = 'src/actors/beasts/data', fresh = ([['paint', paint], ['lean', lean]] as const).map(([name, data]) => ({ name, data, print: createHash('sha256').update(data).digest('hex') }))
  .filter(({ name, print }) => ![`${out}/herd-${name}.webp`, `${out}/herd-${name}-small.webp`].every(f => existsSync(f) && statSync(f).size > 0) || !existsSync(`${work}/${name}.print`) || readFileSync(`${work}/${name}.print`, 'utf8') !== print);
for (const { name, data } of fresh) writeFileSync(`${work}/${name}.raw`, data);
if (fresh.length) execFileSync('python3', ['-I', '-c', `
import sys
from PIL import Image
w, out = sys.argv[1], sys.argv[2]
for name in sys.argv[3].split(","):
    q = {"paint": 84, "lean": 88}[name]
    im = Image.frombytes("RGBA", (${S}, ${S}), open(f"{w}/{name}.raw", "rb").read())
    if name == "lean": im = im.convert("RGB")
    im.save(f"{w}/{name}.png")
    im.save(f"{out}/herd-{name}.webp", quality=q, method=6, exact=True)
    im.resize((${S / 2}, ${S / 2}), Image.LANCZOS).save(f"{out}/herd-{name}-small.webp", quality=q, method=6, exact=True)
`, work, out, fresh.map(f => f.name).join()], { stdio: 'inherit' });
for (const { name, print } of fresh) writeFileSync(`${work}/${name}.print`, print);

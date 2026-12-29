/**
 * Expose one tracking frame over three real renders at 180 Hz. The camera
 * and the world move between samples. Each buffer belongs to this frame
 * only. Blending the last delivery frame in would double the rider's edges.
 */
const light = Uint16Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return Math.round(16384 * (c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4));
});
const byte = Uint8Array.from({ length: 3 * 16384 + 1 }, (_, i) => {
  const c = i / (3 * 16384);
  return Math.round(255 * (c < .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055));
});

export class Shutter {
  constructor() { this.sums = new Map(); }
  expose(name, pixels, pass) {
    if (!this.sums.has(name)) this.sums.set(name, new Uint16Array(pixels.length));
    const sum = this.sums.get(name);
    if (pass === 1) for (let i = 0; i < pixels.length; i++) sum[i] = light[pixels[i]];
    if (pass === 2) for (let i = 0; i < pixels.length; i++) sum[i] += light[pixels[i]];
    if (pass === 3) for (let i = 0; i < pixels.length; i++) pixels[i] = byte[sum[i] + light[pixels[i]]];
    return pixels;
  }
}

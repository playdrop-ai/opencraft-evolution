/**
 * Physical sky, solved on the CPU. One implementation serves WebGPU, WebGL 2, the ambient light and the tests, and it
 * needs no extra render pipeline. Rayleigh, Mie and ozone, single scattering plus an isotropic multiple-scattering term.
 * Distances are kilometres. Results are for a light of strength 1 above the air; callers scale them.
 */
type RGB = [number, number, number];

const GROUND = 6360, TOP = 6460;
const RAYLEIGH: RGB = [5.802e-3, 13.558e-3, 33.1e-3];
const MIE_SCATTER = 3.996e-3, MIE_EXTINCT = 8.4e-3;
const OZONE: RGB = [0.65e-3, 1.881e-3, 0.085e-3];
const EYE = GROUND + 0.35;

/** Table size: columns follow the angle away from the sun, rows follow the height above the horizon. */
export const SKY_COLS = 32, SKY_ROWS = 64;
/** Two blocks side by side: Rayleigh with multiple scattering, then Mie without its phase function. */
export const SKY_WIDTH = SKY_COLS * 2;

const density = (h: number) => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)] as const;

/** Distance along a ray to a sphere around the planet, or -1. */
function toSphere(r: number, mu: number, radius: number): number {
  const d = r * r * (mu * mu - 1) + radius * radius;
  if (d < 0) return -1;
  const s = Math.sqrt(d), near = -r * mu - s;
  return near > 0 ? near : -r * mu + s;
}

const T_MU = 96, T_H = 24;
let transmittanceTable: Float32Array | null = null;
let multiTable: Float32Array | null = null;

function buildTransmittance(): Float32Array {
  const out = new Float32Array(T_MU * T_H * 3);
  for (let j = 0; j < T_H; j++) for (let i = 0; i < T_MU; i++) {
    const r = GROUND + (TOP - GROUND) * (j / (T_H - 1)) ** 2 + 0.001;
    const t = (i / (T_MU - 1)) * 2 - 1, mu = Math.sign(t) * t * t;
    const len = Math.max(0, toSphere(r, mu, TOP)), steps = 32;
    const od = [0, 0, 0];
    for (let s = 0; s < steps; s++) {
      const x = ((s + 0.5) / steps) ** 2 * len, dx = (((s + 1) / steps) ** 2 - (s / steps) ** 2) * len;
      const h = Math.max(0, Math.sqrt(r * r + x * x + 2 * r * mu * x) - GROUND), d = density(h);
      for (let c = 0; c < 3; c++) od[c] += (RAYLEIGH[c] * d[0] + MIE_EXTINCT * d[1] + OZONE[c] * d[2]) * dx;
    }
    for (let c = 0; c < 3; c++) out[(j * T_MU + i) * 3 + c] = Math.exp(-od[c]);
  }
  return out;
}

/** Share of light that survives from the top of the air to radius r, along a ray with this cosine to the zenith. */
export function transmittance(r: number, mu: number, out: RGB): RGB {
  const table = (transmittanceTable ??= buildTransmittance());
  // The planet itself blocks the light. A soft edge stands in for the size of the sun.
  const horizon = -Math.sqrt(Math.max(0, 1 - (GROUND / r) ** 2));
  const open = Math.min(1, Math.max(0, (mu - horizon) / 0.012 + 0.5));
  if (open === 0) { out[0] = out[1] = out[2] = 0; return out; }
  const x = (Math.sign(mu) * Math.sqrt(Math.abs(mu)) * 0.5 + 0.5) * (T_MU - 1);
  const y = Math.sqrt(Math.min(1, Math.max(0, (r - GROUND) / (TOP - GROUND)))) * (T_H - 1);
  const i = Math.min(T_MU - 2, Math.floor(x)), j = Math.min(T_H - 2, Math.floor(y)), fx = x - i, fy = y - j;
  for (let c = 0; c < 3; c++) {
    const a = table[(j * T_MU + i) * 3 + c], b = table[(j * T_MU + i + 1) * 3 + c];
    const d = table[((j + 1) * T_MU + i) * 3 + c], e = table[((j + 1) * T_MU + i + 1) * 3 + c];
    out[c] = open * ((a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy);
  }
  return out;
}

const M_MU = 24, M_H = 6;
/** Light that has bounced around the air more than once, treated as equal from all sides. */
function buildMulti(): Float32Array {
  const out = new Float32Array(M_MU * M_H * 3), t: RGB = [0, 0, 0];
  for (let j = 0; j < M_H; j++) for (let i = 0; i < M_MU; i++) {
    const r = GROUND + 0.05 + (TOP - GROUND - 0.1) * (j / (M_H - 1)) ** 2, mu = (i / (M_MU - 1)) * 1.4 - 0.4;
    const light = [0, 0, 0], again = [0, 0, 0], sinS = Math.sqrt(Math.max(0, 1 - mu * mu)), dirs = 48;
    for (let k = 0; k < dirs; k++) {
      const dy = 1 - (2 * (k + 0.5)) / dirs, ring = Math.sqrt(1 - dy * dy), phi = k * 2.399963, dx = Math.cos(phi) * ring;
      const ground = toSphere(r, dy, GROUND), hits = ground > 0 && dy < 0, len = hits ? ground : toSphere(r, dy, TOP);
      const seen = [1, 1, 1], steps = 12, dt = len / steps;
      for (let s = 0; s < steps; s++) {
        const x = (s + 0.5) * dt, rr = Math.sqrt(r * r + x * x + 2 * r * dy * x), h = Math.max(0, rr - GROUND), d = density(h);
        const sun = (r * mu + x * (dx * sinS + dy * mu)) / rr;
        transmittance(rr, sun, t);
        for (let c = 0; c < 3; c++) {
          const scat = RAYLEIGH[c] * d[0] + MIE_SCATTER * d[1], ext = RAYLEIGH[c] * d[0] + MIE_EXTINCT * d[1] + OZONE[c] * d[2];
          const step = Math.exp(-ext * dt), part = (seen[c] * scat * (1 - step)) / Math.max(1e-9, ext);
          light[c] += part * t[c] / (4 * Math.PI); again[c] += part;
          seen[c] *= step;
        }
      }
      if (hits) { transmittance(GROUND + 0.01, mu, t); for (let c = 0; c < 3; c++) light[c] += seen[c] * t[c] * Math.max(0, mu) * 0.3 / Math.PI; }
    }
    for (let c = 0; c < 3; c++) out[(j * M_MU + i) * 3 + c] = light[c] / dirs / Math.max(0.05, 1 - again[c] / dirs);
  }
  return out;
}
function multi(r: number, mu: number, c: number): number {
  const table = (multiTable ??= buildMulti());
  const x = Math.min(1, Math.max(0, (mu + 0.4) / 1.4)) * (M_MU - 1), y = Math.sqrt(Math.min(1, Math.max(0, (r - GROUND) / (TOP - GROUND)))) * (M_H - 1);
  const i = Math.min(M_MU - 2, Math.floor(x)), j = Math.min(M_H - 2, Math.floor(y)), fx = x - i, fy = y - j;
  const at = (a: number, b: number) => table[(b * M_MU + a) * 3 + c];
  return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
}

/** Fill some rows of the sky table for a light at this height (sine). Spread over frames so it never costs a hitch. */
export function solveSkyRows(out: Float32Array, sinSun: number, from: number, to: number): void {
  const cosSun = Math.sqrt(Math.max(0, 1 - sinSun * sinSun)), t: RGB = [0, 0, 0], steps = 18;
  for (let j = from; j < to; j++) {
    const v = ((j + 0.5) / SKY_ROWS) * 2 - 1, dy = Math.sign(v) * v * v, flat = Math.sqrt(Math.max(0, 1 - dy * dy));
    const ground = dy < 0 ? toSphere(EYE, dy, GROUND) : -1, len = ground > 0 ? ground : toSphere(EYE, dy, TOP);
    for (let i = 0; i < SKY_COLS; i++) {
      const half = i / (SKY_COLS - 1), cosAz = 1 - 2 * half * half;
      const cosAngle = flat * cosAz * cosSun + dy * sinSun, phase = (3 / (16 * Math.PI)) * (1 + cosAngle * cosAngle);
      const ray = [0, 0, 0], mie = [0, 0, 0], seen = [1, 1, 1];
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) ** 2 * len, b = ((s + 1) / steps) ** 2 * len, x = (a + b) / 2, dt = b - a;
        const r = Math.sqrt(EYE * EYE + x * x + 2 * EYE * dy * x), h = Math.max(0, r - GROUND), d = density(h);
        const sun = (EYE * sinSun + x * cosAngle) / r;
        transmittance(r, sun, t);
        for (let c = 0; c < 3; c++) {
          const sr = RAYLEIGH[c] * d[0], sm = MIE_SCATTER * d[1], ext = sr + MIE_EXTINCT * d[1] + OZONE[c] * d[2];
          const step = Math.exp(-ext * dt), w = (seen[c] * (1 - step)) / Math.max(1e-9, ext);
          ray[c] += w * (sr * phase * t[c] + (sr + sm) * multi(r, sun, c)); mie[c] += w * sm * t[c];
          seen[c] *= step;
        }
      }
      if (ground > 0) { transmittance(GROUND + 0.01, sinSun, t); for (let c = 0; c < 3; c++) ray[c] += seen[c] * t[c] * Math.max(0, sinSun) * 0.18 / Math.PI; }
      const p = (j * SKY_WIDTH + i) * 4, q = p + SKY_COLS * 4;
      for (let c = 0; c < 3; c++) { out[p + c] = ray[c]; out[q + c] = mie[c]; }
      out[p + 3] = out[q + 3] = 1;
    }
  }
}

/** Forward-leaning phase function shared with the shaders. */
export const miePhase = (cos: number, g = 0.78) => ((1 - g * g) * (1 + cos * cos) * 3) / (8 * Math.PI * (2 + g * g) * Math.max(1e-4, 1 + g * g - 2 * g * cos) ** 1.5);

export function skyAt(table: Float32Array, sinSun: number, dy: number, cosAz: number, out: RGB): RGB {
  const x = Math.sqrt(Math.max(0, (1 - cosAz) / 2)) * (SKY_COLS - 1), y = (Math.sign(dy) * Math.sqrt(Math.abs(dy)) * 0.5 + 0.5) * SKY_ROWS - 0.5;
  const i = Math.min(SKY_COLS - 1, Math.round(x)), j = Math.min(SKY_ROWS - 1, Math.max(0, Math.round(y)));
  const cos = Math.sqrt(Math.max(0, 1 - dy * dy)) * cosAz * Math.sqrt(Math.max(0, 1 - sinSun * sinSun)) + dy * sinSun, ph = miePhase(cos);
  const p = (j * SKY_WIDTH + i) * 4, q = p + SKY_COLS * 4;
  for (let c = 0; c < 3; c++) out[c] = table[p + c] + table[q + c] * ph;
  return out;
}

/** Irradiance from the sky dome on faces that look up, toward the sun and away from it. */
export function skyIrradiance(table: Float32Array, sinSun: number): { up: RGB; toward: RGB; away: RGB } {
  const up: RGB = [0, 0, 0], toward: RGB = [0, 0, 0], away: RGB = [0, 0, 0], l: RGB = [0, 0, 0], dirs = 160;
  for (let k = 0; k < dirs; k++) {
    const dy = (k + 0.5) / dirs, ring = Math.sqrt(1 - dy * dy), cosAz = Math.cos(k * 2.399963);
    skyAt(table, sinSun, dy, cosAz, l);
    const w = (2 * Math.PI) / dirs, side = ring * cosAz;
    for (let c = 0; c < 3; c++) { up[c] += l[c] * dy * w; toward[c] += l[c] * Math.max(0, side) * w; away[c] += l[c] * Math.max(0, -side) * w; }
  }
  return { up, toward, away };
}

/** Colour of direct light at the ground. */
export const lightAtGround = (sinSun: number): RGB => transmittance(EYE, sinSun, [0, 0, 0]);
/** The same so many kilometres up. A cloud sees the sun a little longer than the land below it, and ice far above that longer still. */
export const lightAtHeight = (km: number, sinSun: number): RGB => transmittance(GROUND + km, sinSun, [0, 0, 0]);

import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { GROUND_WORDS } from "../../src/world/skin";
import { ShadowWindow } from "../../src/render/styles/real/ground/shadow-window";
import { WHOLE } from "../../src/render/styles/real/ground/shape";

function blocks() {
  const words = new Uint32Array(32 * 32 * 16 * GROUND_WORDS);
  for (let i = 0; i < words.length / GROUND_WORDS; i++) {
    const at = i * GROUND_WORDS, y = (i >>> 10) * 8;
    words[at] = (i & 1023) | (y << 10);
    for (let k = 1; k < GROUND_WORDS; k++) words[at + k] = at + k;
  }
  return words;
}

it("crops the nearest shadow without losing even a displaced corner at a grazing angle", () => {
  const crop = new ShadowWindow(), source = blocks(), selected = new Uint32Array(source.length);
  const x = -96, z = 64, eye = new THREE.OrthographicCamera(-10, 10, 10, -10, 0, 300);
  let count = 0;
  for (const angle of [0.02, 0.021, 0.4, 0.6, 0.599, Math.PI * 0.5]) {
    const focus = new THREE.Vector3(x + 5, 48, z + 6);
    eye.position.copy(focus).addScaledVector(new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0.15).normalize(), 150);
    eye.lookAt(focus); eye.updateMatrixWorld();
    const next = crop.select(source, x, z, eye, selected);
    if (next >= 0) count = next;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(source.length / GROUND_WORDS / 2);
    const included = new Set<number>();
    for (let i = 0; i < count * GROUND_WORDS; i += GROUND_WORDS) {
      included.add(selected[i]);
      const offset = selected[i + 1] - 1;
      for (let j = 0; j < GROUND_WORDS; j++) if (selected[i + j] !== source[offset + j]) throw Error("damaged face");
    }
    const p = new THREE.Vector3();
    for (let i = 0; i < source.length; i += GROUND_WORDS) {
      const w = source[i];
      if (included.has(w)) continue;
      for (let k = 0; k < 8; k++) {
        const edge = (bit: number) => (k & bit) ? 1 + WHOLE : -WHOLE;
        p.set(x + (w & 31) + edge(1), (w >>> 10) + edge(2), z + ((w >>> 5) & 31) + edge(4)).project(eye);
        if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1) throw new Error("omitted an in-frame point");
      }
    }
  }
});

it("reuses a safe margin, invalidates on edit, and follows changes in extent or origin", () => {
  const crop = new ShadowWindow(), a = blocks(), b = a.slice(), out = new Uint32Array(a.length);
  const eye = new THREE.OrthographicCamera(-5, 5, 5, -5, 0, 300);
  const at = (x: number) => { eye.position.set(x, 48, 110); eye.updateMatrixWorld(); };
  at(8);
  expect(crop.select(a, 0, 0, eye, out)).toBeGreaterThan(0);
  at(8.75);
  expect(crop.select(a, 0, 0, eye, out)).toBe(-1);
  at(9.5);
  expect(crop.select(a, 0, 0, eye, out)).toBeGreaterThan(0);
  expect(crop.select(b, 0, 0, eye, out)).toBeGreaterThan(0);
  eye.zoom = 2; eye.updateProjectionMatrix();
  expect(crop.select(b, 0, 0, eye, out)).toBeGreaterThan(0);
  expect(crop.select(b, 96, 0, eye, out)).toBe(0);
});

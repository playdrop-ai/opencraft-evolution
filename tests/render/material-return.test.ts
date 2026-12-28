import { it, expect, vi } from "vitest";
import * as THREE from "three/webgpu";
import { cachedMaterials } from "../../src/render/core/style-manager";

it("restores fresh texture nodes when a profile is evicted and seen again", () => {
  const make = vi.fn(() => new THREE.MeshBasicMaterial());
  const cache = cachedMaterials(make);
  const profile = () => ({ key: "people-real-astro", colorNode: {} as never });
  const first = cache.get(profile());
  expect(cache.get(profile())).toBe(first);
  const friend = cache.get({ color: "#cc3311" }), dispose = vi.spyOn(friend, "dispose");
  first.dispose();
  const next = cache.get(profile());
  expect(next).not.toBe(first);
  first.dispose();
  expect(cache.get(profile())).toBe(next);
  expect(cache.get({ color: "#cc3311" })).toBe(friend);
  expect(make).toHaveBeenCalledTimes(3);
  const release = vi.spyOn(next, "dispose");
  cache.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
});

it("keeps reflective materials separate from diffuse particles of the same tint", () => {
  const cache = cachedMaterials(() => new THREE.MeshBasicMaterial());
  const base = { color: "#dbc67a" }, dust = { ...base, diffuseOnly: true };
  expect(cache.get(base)).not.toBe(cache.get(dust));
  expect(cache.get(dust)).toBe(cache.get({ ...dust }));
  cache.dispose();
});

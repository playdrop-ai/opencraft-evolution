import { describe, expect, it } from "vitest";
import { Recoil } from "../../src/actors/people/recoil";
import { someone } from "./people-kit";

describe("a maker's legs after a hit", () => {
  it.each([30, 60, 120])("keeps walking after a remote player's sudden start at %i fps", fps => {
    const legs = new Recoil(), dt = 1 / fps;
    legs.step(someone("idle"), dt, 0);
    legs.step(someone("hurt", { hurt: 1 }), dt, 0);
    let speed = 0;
    for (let f = 0; f < fps * 0.25; f++) {
      speed = legs.step(someone("run", { vx: 5, hurt: 0.9 - f * dt }), dt, 5);
    }
    expect(legs.stands).toBe(false);
    expect(speed).toBeGreaterThan(3.5);
  });
  it("keeps the feet planted while knockback slows", () => {
    const legs = new Recoil(), dt = 1 / 60;
    legs.step(someone("idle"), dt, 0);
    for (let f = 0; f < 16; f++) {
      const vx = 6 * 0.988 ** f;
      expect(legs.step(someone("hurt", { hurt: 1 - f * dt, vx }), dt, vx)).toBe(0);
      expect(legs.stands).toBe(true);
    }
    legs.step(someone("idle"), dt, 0);
    expect(legs.stands).toBe(false);
  });
});

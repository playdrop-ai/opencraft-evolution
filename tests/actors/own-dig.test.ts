/** Project the actual tools held by both Real rigs. The chip belongs under the cutting edge, even on narrow screens. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { DIG_AT, DIG_SWING } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { OwnArms } from "../../src/actors/people/own";
import { armOf, EYE, shoot, thingAt, thingOf } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

const screens = [{ wide: 1280, tall: 720, small: false }, { wide: 412, tall: 876, small: true }];
const tools = ["iron_pickaxe", "wood_axe", "iron_shovel", "iron_hoe", "iron_sword"];

it("settles back after a break even when mining ends at the top of the swing", async () => {
  const arms = new OwnArms(await modelFor("player", 5), moves()), feel = new HandFeel().now;
  const step = (action: "dig" | "idle", t: number) =>
    arms.pose(someone(action, { actionTime: t }), EYE, "iron_pickaxe", feel,
      { dt: 1 / 60, aspect: 16 / 9, touch: false, calm: true }).R!;
  const rest = step("idle", 1);
  for (const stop of [0.08, DIG_AT, DIG_AT + 0.08, DIG_SWING]) {
    for (let t = 0; t < stop; t += 1 / 60) step("dig", t);
    let last = step("dig", stop);
    expect(last.place.distanceTo(rest.place) / last.zoom).toBeGreaterThan(0.05);
    for (let i = 1; i <= 34; i++) {
      const next = step("idle", i / 60);
      const angle = last.spin.angleTo(next.spin);
      expect(angle, `stop ${stop} frame ${i}`).toBeLessThan(i === 1 ? 0.07 : 0.23);
      expect(last.place.distanceTo(next.place) / next.zoom).toBeLessThan(0.05);
      last = next;
    }
    expect(last.spin.angleTo(rest.spin)).toBeLessThan(0.01);
  }
});

it.each(screens)("meets the sight with the working end at $wide × $tall", async ({ wide, tall, small }) => {
  for (const key of tools) {
    const act = someone("dig", { held: key, actionTime: DIG_AT + (small ? DIG_SWING : 0) });
    const pose = await armOf(key, { act, small, aspect: wide / tall });
    const hand = pose.hands.R!, tool = thingOf(hand, key);
    const shot = shoot([tool], { wide, tall, box: [0.375, 0.375, 0.625, 0.625] });
    const x = wide / 2 - Math.floor(wide * 0.375), y = tall / 2 - Math.floor(tall * 0.375);
    let nearest = Infinity;
    for (let i = 0; i < shot.hit.length; i++) {
      if (!shot.hit[i]) continue;
      nearest = Math.min(nearest, Math.hypot(i % shot.wide + 0.5 - x, Math.floor(i / shot.wide) + 0.5 - y));
    }
    expect(nearest, key).toBeLessThan(tall * 0.01);
    if (key !== "iron_pickaxe") continue;

    // A haft crossing the screen centre could also pass the pixel check. Check the point
    // that reaches furthest into the world, using the pick head's own axes.
    const tip = new THREE.Vector3(0, 0, Infinity);
    for (let i = 0; i < tool.at.length; i += 3) if (tool.at[i + 2] < tip.z) tip.fromArray(tool.at, i);
    expect(Math.hypot(tip.x, tip.y) / -tip.z).toBeLessThan(0.012);
    const { place, spin, zoom } = thingAt(hand, key);
    const end = tip.sub(place).applyQuaternion(spin.invert()).divideScalar(zoom);
    expect(end.z).toBeGreaterThan(0.28);
  }
});

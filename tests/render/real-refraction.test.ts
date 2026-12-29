import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { drawRefraction } from "../../src/render/styles/real/refraction";

function view() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), group = new THREE.Group(), fire = new THREE.Scene();
  const water = new THREE.NodeMaterial(), glass = new THREE.NodeMaterial();
  const pool = new THREE.Mesh(undefined, water), pane = new THREE.Mesh(undefined, glass);
  scene.add(group); group.add(pool, pane);
  const log: string[] = [];
  let active = "", interrupt = false;
  const renderer = {
    autoClear: true,
    setRenderTarget(to: string) { active = to; },
    render(s: THREE.Scene) {
      expect(s).toBe(scene);
      expect(active).toBe("composition");
      expect(this.autoClear).toBe(false);
      const drawn: string[] = [];
      s.traverseVisible((o) => {
        if (o === pane && glass.visible) drawn.push("window");
        if (o === pool && water.visible) drawn.push("pool");
      });
      log.push(drawn.join("+"));
    },
  };
  const post = {
    scene: "composition",
    beforeFluids(copy: boolean, flames: THREE.Scene) {
      expect(flames).toBe(fire);
      log.push(copy ? "copy world" : "world");
    },
    snapshot() {
      active = "history";
      if (interrupt) throw new Error("draw interrupted");
      log.push("copy again");
    },
  };
  return { pool, pane, group, water, glass, paint(below = false, fail = false) {
    interrupt = fail; log.length = 0;
    drawRefraction(renderer as never, post as never, scene, camera, { water, glass }, below, fire);
    expect(active).toBe("composition");
    return log;
  } };
}

it("puts the lake behind windows and reverses the order under water", () => {
  const v = view();
  expect(v.paint()).toEqual(["copy world", "pool", "copy again", "window"]);
  expect(v.paint(true)).toEqual(["copy world", "window", "copy again", "pool"]);
  expect(() => v.paint(false, true)).toThrow("draw interrupted");
  expect(v.glass.visible && v.water.visible).toBe(true);
});

it("pays for the extra copy only when both materials are in view", () => {
  const v = view();
  v.pane.visible = false;
  expect(v.paint()).toEqual(["copy world", "pool"]);
  v.pane.visible = true; v.water.visible = false;
  expect(v.paint()).toEqual(["copy world", "window"]);
  expect(v.water.visible).toBe(false);
  v.group.visible = false;
  expect(v.paint()).toEqual(["world"]);
});

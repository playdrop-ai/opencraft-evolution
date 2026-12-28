/**
 * Sets the name of the game into the world of a shot. It is a layer like the actors: every style draws it with its own
 * material, so it stands in that style's light, throws that style's shadow, hides behind hills, and is in the depth of the
 * scene. That is why it goes through a change of style like everything around it.
 *
 * Touched here and private in TypeScript: `shadows` of the Real style with its scene, cascades and movers. Its maps draw
 * things that move only near the camera, and a title is large and may stand far away, so it is drawn with the land.
 */
import * as THREE from "three/webgpu";
import { attribute } from "three/tsl";
import { wordmark } from "../../../src/ui/screens/wordmark.ts";
import { SHADOW_LAYER } from "../../../src/render/types.ts";
import { blockDef } from "../../../src/content/blocks.ts";
import { blocks as between, boxOf } from "../lib/bodies.mjs";
import { ENTRANCES, PAINT, TITLE, blocksOf, bounds, insideO, pose, tallOf, under } from "../lib/title.mjs";
import { noise } from "../lib/masks.mjs";
import { blockState, settle } from "./actors.js";

/** Middle of the first O, where the lamp hangs, in units of the letters. */
const LAMP = [40, -39];
/** The exposure of the Real style opens so wide at night that the same glow would burn the letters out. */
const GLOW = { real: 0.12 };
/** Corners of a box, face by face, with the direction each face looks in. */
const FACES = [[[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]], [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]], [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]], [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]], [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]], [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]];

/** The lines of both words, straight from the title page. */
function lettering(small) {
  const art = wordmark().querySelector("svg"), rows = [...art.querySelectorAll("g")].filter((_, i) => i === 0 || small);
  const lines = rows.map((g) => {
    const d = g.querySelector(".w-cord").getAttribute("d");
    const strokes = d.split(/(?=M)/).map((part) => { const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", part); const n = Math.max(0, Math.round(path.getTotalLength() / 0.5)); return Array.from({ length: n + 1 }, (_, i) => { const p = path.getPointAtLength(i * 0.5); return [p.x, p.y]; }); });
    return strokes;
  });
  return rows.flatMap((g, row) => {
    const [, dx, dy, scale] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(g.getAttribute("transform")).map(Number);
    return blocksOf(lines[row], row && small === "under" ? under(lines) : { scale, dx, dy }).map((b) => ({ ...b, row }));
  });
}

export class Title {
  constructor(spec, { world, sim, core }) {
    Object.assign(this, { ...TITLE, ...spec }, { world, sim, core });
    this.over ||= ENTRANCES[this.by];
    const blocks = this.blocks = lettering(this.small), [left, right, low, high] = bounds(blocks), k = this.unit = this.width / (right - left), turn = (this.yaw * Math.PI) / 180;
    // The rig foresees who will stand before the title without a browser, from the shape of the letters as it knows it.
    const tall = (high - low) / (right - left), known = tallOf(this.small);
    if (Math.abs(tall - known) > 0.02) throw new Error(`The lettering of the game has got another shape: ${tall.toFixed(4)} high for a width of 1, not ${known}. Put the new number into SHAPE in tools/film/lib/title.mjs`);
    this.right = [Math.cos(turn), 0, -Math.sin(turn)]; this.front = [Math.sin(turn), 0, Math.cos(turn)];
    // `at` is the middle of its lowest edge. With a lamp in it, it moves by less than half a block, so that the lamp, which
    // is a block of the world, hangs in the middle of the O.
    const at = settle(world, spec.at), place = (x, y) => [at[0] + this.right[0] * (x - (left + right) / 2) * k, at[1] + (y - low) * k, at[2] + this.right[2] * (x - (left + right) / 2) * k];
    let slip = [0, 0, 0];
    if (this.lamp !== null) { const o = place(...LAMP); this.cell = o.map(Math.floor); slip = o.map((v, i) => this.cell[i] + 0.5 - v); }
    this.origin = place(0, 0).map((v, i) => v + slip[i]);
    this.build();
    this.shown = null; this.lit = false;
  }
  build() {
    const { blocks, unit: k, right, front } = this, n = blocks.length, normals = new Float32Array(n * 72), colors = new Float32Array(n * 72), index = new Uint32Array(n * 36), paint = Object.fromEntries(Object.entries(PAINT).map(([name, hex]) => [name, new THREE.Color(hex)])), rim = this.rim && new THREE.Color(this.rim), inside = rim && insideO(blocks);
    this.places = new Float32Array(n * 72); this.lights = new Float32Array(n * 96); this.offsets = new Float32Array(n * 72); this.spots = [];
    const spots = new Map();
    blocks.forEach((b, i) => {
      const { r, g, b: blue } = inside?.(b) ? rim : paint[b.part], tone = 0.93 + 0.12 * noise(Math.round(b.x), Math.round(b.y), 3);
      FACES.forEach(([[nx, ny, nz], corners], f) => {
        corners.forEach((c, q) => {
          const at = (i * 24 + f * 4 + q) * 3;
          normals.set([right[0] * nx + front[0] * nz, ny, right[2] * nx + front[2] * nz], at); colors.set([r * tone, g * tone, blue * tone], at);
          const x = (c[0] * b.size * k) / 2, z = c[2] * b.deep * k * 0.5;
          this.offsets.set([right[0] * x + front[0] * z, (c[1] * b.size * k) / 2, right[2] * x + front[2] * z], at);
        });
        const v = i * 24 + f * 4; index.set([v, v + 1, v + 2, v, v + 2, v + 3], (i * 6 + f) * 6);
      });
      // Light is read at places half a block apart and shared by the blocks around them.
      const key = `${Math.round((b.x * k) / 0.5)},${Math.round((b.y * k) / 0.5)}`;
      if (!spots.has(key)) spots.set(key, { x: Math.round((b.x * k) / 0.5) * 0.5, y: Math.round((b.y * k) / 0.5) * 0.5, blocks: [] });
      spots.get(key).blocks.push(i);
    });
    this.spots = [...spots.values()];
    const g = this.geometry = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.places, 3)); g.setAttribute("normal", new THREE.BufferAttribute(normals, 3)); g.setAttribute("color", new THREE.BufferAttribute(colors, 3)); g.setAttribute("titleLight", new THREE.BufferAttribute(this.lights, 4));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1e3, -1e3, -1e3), new THREE.Vector3(1e3, 1e3, 1e3));
  }
  mesh(material) {
    const mesh = new THREE.Mesh(this.geometry, material);
    mesh.name = "film-title"; mesh.frustumCulled = false; mesh.position.set(...this.origin);
    return mesh;
  }
  // ---- a layer of every style ----
  attach(style, root) {
    const mesh = this.mesh(style.objectMaterial({ key: "film-title", vertexColors: true, rough: 0.85, glow: this.glow * (GLOW[style.id] ?? 1), lightNode: attribute("titleLight", "vec4") }));
    mesh.castShadow = mesh.receiveShadow = true; mesh.layers.enable(SHADOW_LAYER);
    root.add(mesh);
    if (style.id === "real" && style.shadows?.movers) { this.maps = style.shadows; this.shade = this.mesh(style.shadows.movers); this.shade.layers.set(SHADOW_LAYER); this.shade.castShadow = true; style.shadows.scene.add(this.shade); }
  }
  update(style) {
    if (style !== "real" || !this.shade) return;
    this.shade.visible = true;
    // Its near map is drawn whenever something moves, its wide one now and then, and once more when all is still.
    if (this.moved > 0) { this.moved--; this.maps.cascades[0].dirty = true; if (this.moved % 5 === 0 && this.maps.cascades[1]) this.maps.cascades[1].dirty = true; }
  }

  /**
   * How much of the title is inside the picture, and who hides how much of that: "the land", "plants", and everybody in
   * `actors` by name. A plant counts as the box in which the game aims at it, though one can see between its leaves.
   */
  seen({ x, y, z, yaw, pitch, fov }, aspect, actors = []) {
    const { blocks, unit: k, right, origin: o, world } = this, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), tall = Math.tan((fov * Math.PI) / 360), bodies = actors.map(boxOf), by = {};
    let all = 0, inside = 0;
    const hides = (who) => { by[who] = (by[who] ?? 0) + 1; };
    for (let i = 0; i < blocks.length; i += 17) {
      const b = blocks[i], p = [o[0] + right[0] * b.x * k, o[1] + b.y * k, o[2] + right[2] * b.x * k], v = [p[0] - x, p[1] - y, p[2] - z], ahead = -sy * cp * v[0] + sp * v[1] - cy * cp * v[2];
      all++;
      if (!(ahead > 0 && Math.abs((cy * v[0] - sy * v[2]) / ahead) < tall * aspect && Math.abs((sy * sp * v[0] + cp * v[1] + cy * sp * v[2]) / ahead) < tall)) continue;
      inside++;
      const far = Math.hypot(...v), hit = world.raycast(x, y, z, v[0] / far, v[1] / far, v[2] / far, far - 0.6);
      if (hit) hides(blockDef(hit.state).shape === "plant" ? "plants" : "the land");
      for (const name of new Set(bodies.filter((body) => between(body, [x, y, z], p)).map((body) => body.name))) hides(name);
    }
    return { inside: inside / all, by: Object.fromEntries(Object.entries(by).map(([who, n]) => [who, n / inside])) };
  }

  /** Puts everything where it belongs in one frame of the shot. */
  play(frame) {
    if (this.lamp !== null && !this.lit && frame >= this.lamp) {
      this.lit = true;
      const [x, y, z] = this.cell, there = this.world.get(x, y, z);
      if (there !== 0) throw new Error(`The lamp of the title needs a free place at ${this.cell.join(", ")}. Move the title`);
      this.sim.setBlock(x, y, z, blockState(this.lampBlock), 0);
    }
    const step = Math.max(-1, Math.min(this.over, Math.floor(frame) - this.on));
    if (step !== this.shown) {
      this.shown = step; this.moved = 8;
      const { places, offsets, blocks, unit: k, right, front } = this;
      pose(blocks, this.by, step, this.over, (i, dx, dy, dz, size) => {
        const b = blocks[i], x = (b.x + dx) * k, y = (b.y + dy) * k, z = dz * k, cx = right[0] * x + front[0] * z, cz = right[2] * x + front[2] * z;
        for (let q = i * 72, end = q + 72; q < end; q += 3) { places[q] = cx + offsets[q] * size; places[q + 1] = y + offsets[q + 1] * size; places[q + 2] = cz + offsets[q + 2] * size; }
      });
      this.geometry.attributes.position.needsUpdate = true;
    }
    if (step < 0) return;
    const { lights, origin: [ox, oy, oz], right, front, blocks } = this, light = new THREE.Vector4();
    for (const s of this.spots) {
      this.core.lightAt(ox + right[0] * s.x + front[0] * 0.3, oy + s.y, oz + right[2] * s.x + front[2] * 0.3, light);
      for (const i of s.blocks) for (let q = i * 96, end = q + 96; q < end; q += 4) { lights[q] = light.x; lights[q + 1] = light.y; lights[q + 2] = light.z; lights[q + 3] = light.w; }
    }
    this.geometry.attributes.titleLight.needsUpdate = true;
  }
}

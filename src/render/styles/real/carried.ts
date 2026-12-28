/**
 * Blocks that are carried or lie on the ground, made of the same baked recipes as the placed ones. Follows `shade` in
 * surface.ts step by step, without what belongs to a place in the land: weather, drifting tones, growth and worn edges.
 */
import type { BlockPaint, BlockPlace, N } from "../../types";
import type { SurfaceAtlas } from "./atlas";
import { drawnCarried, type DrawnMaps } from "./drawn";
import { ROWS, type LookTables } from "./looks";
import { HOST, isSeam, isSnow, isTurf } from "./roles";
import { RECIPE_NAMES } from "./recipes";
import { HEM, SNOW } from "./surface";
import { clamp, float, int, ivec2, mix, select, smoothstep, texture, textureLoad, vec2, vec3, vec4 } from "./tsl";

/** `objectMaterial` darkens what it is given by this much. The tones here are those of finished matter already. */
const MATTER = 0.72;

export function carriedPaint(atlas: Pick<SurfaceAtlas, "detail" | "relief">, looks: Pick<LookTables, "ramp" | "numbers">, maps: DrawnMaps, at: BlockPlace): BlockPaint {
  const { block, face, uv } = at, is = (l: N): N => select(l, float(1), float(0)), up = face.equal(int(2)), down = face.equal(int(3));
  const number = (r: N, column: number): N => textureLoad(looks.numbers, ivec2(int(column), r)).toVar();
  const color = (r: N, tone: N): N => texture(looks.ramp, vec2(clamp(tone, 0, 1).mul(30 / 32).add(1 / 32), float(r).add(0.5).div(ROWS))).level(0).rgb;
  const hang = is(isTurf(block).and(up.not()).and(down.not()).and(uv.y.greaterThan(1 - HEM))).toVar();
  const row = block.mul(3).add(select(up.or(hang.greaterThan(0.5)), int(1), select(down, int(2), int(0)))).toVar();
  const A = mix(number(row, 0), vec4(RECIPE_NAMES.indexOf("lip"), 1, 0.05, 1), hang).toVar(), B = number(row, 1), C = number(row, 2), D = number(row, 3), E = number(row, 4);

  const scale = mix(vec2(A.y), vec2(1, -1 / HEM), hang).toVar(), spot = mix(uv.mul(A.y), vec2(uv.x, uv.y.oneMinus().div(HEM)), hang), dx = at.dx.mul(scale), dy = at.dy.mul(scale), layer = int(A.x.add(0.5));
  const detail = texture(atlas.detail, spot).depth(layer).grad(dx, dy).toVar(), relief = texture(atlas.relief, spot).depth(layer).grad(dx, dy).toVar();
  const layered = E.x.greaterThan(0.5), seam = isSeam(block).toVar(), drawn = number(block.mul(3), 5).w.greaterThan(0.5).toVar(), shown = drawnCarried(maps, at);
  // Snow lies thick: its hollows stay pale.
  const tone = select(isSnow(block).and(up), detail.y.sub(0.5).mul(SNOW.spread).add(SNOW.tone), detail.y).toVar(), own = color(row, tone).toVar(), accent = detail.z.toVar();
  // Ground in section: plum earth, rust beds, and pale pebbles and root threads. Seams paint their mineral into common stone.
  const earth = mix(mix(own, color(block.mul(3).add(2), tone), accent), mix(E.yzw, C.xyz, smoothstep(0.42, 0.62, detail.y)).mul(detail.y.mul(0.6).add(0.6)), detail.w);
  const vein = mix(color(int(HOST * 3), tone), color(row, detail.y), smoothstep(0.2, 0.7, accent));
  const paint = select(layered, earth, select(seam, vein, mix(own, C.xyz, accent.mul(0.85)))).mul(mix(vec3(1), vec3(0.62, 0.6, 0.62), hang)).toVar();
  const rough = select(layered, mix(B.x, float(0.62), detail.w), select(seam, mix(float(0.8), B.x, accent), mix(B.x, detail.w.mul(0.7).add(B.x.mul(0.5)), 0.45)));
  const glow = select(layered, float(0), accent.mul(accent).mul(B.w)).add(D.x);
  return {
    color: select(drawn, shown.paint.rgb.mul(0.78), paint).div(MATTER), rough: select(drawn, shown.relief.y, rough), metal: select(drawn, shown.relief.w.mul(0.8), B.y.mul(select(seam, accent, float(1)))), open: select(drawn, float(1), relief.z),
    glow: select(drawn, shown.relief.z.mul(shown.glow.mul(5).add(0.25)), glow), tilt: select(drawn, vec2(0), relief.xy.mul(2).sub(1)),
  };
}

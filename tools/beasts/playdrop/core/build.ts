/** Turns one description into the mesh of one look level. The result is shared by every animal of the same kind and colour. */
import type { BufferGeometry } from 'three';
import { add, clamp, clouds, cross, dot, hex, len, lerp, mix, mul, norm, rgb, shade, step, sub, type Ink, type RGB, type V3 } from './math';
import { bothSides, Field } from './field';
import { border, castNet, differs, refine, settle } from './net';
import { buildHard, hardParts } from './hard';
import { ballName, buildEye, eyeFrame, eyePairs, lidClose, lidName, SINK } from './eyes';
import { buildFacets, facetTubes } from './facet';
import { buildVoxels, type Bar, type Dot } from './voxel';
import { blockEyes, buildBlocks } from './block';
import { buildLid, lidAxis, type Lid } from './lids';
import { strandGain } from './strands';
import { detail } from './detail';
import { growCoat, growHair, type Ground } from './hair';
import { Mouth } from './mouth';
import { Sheet, type Hold } from './sheet';
import type { AnimalSpec, Colors, Hard, Level, Skin } from './types';

export interface Model {
  body: BufferGeometry; hard?: BufferGeometry; shine?: BufferGeometry; ink?: BufferGeometry; fur?: BufferGeometry; coat?: BufferGeometry;
  support: [number, V3][]; triangles: number; milliseconds: number;
}

/** The description of one level, with the lids that close its eyes. `close` is the turn in radians. */
export interface Prepared extends AnimalSpec { lids: (Lid & { close: number; sink?: V3 })[] }

/** The parts a level draws larger or smaller than the animal file says. */
const sizes = (spec: AnimalSpec, level: Level): Record<string, number> | undefined => level === 4 ? spec.toon : level === 5 ? spec.real : undefined;

/** Adds the lid bones, and the larger head and paws of the toon and lifelike levels. */
export function prepare(spec: AnimalSpec, level: Level): Prepared {
  if (level === 5 && spec.eyes) spec = { ...spec, eyes: spec.eyes.map(e => ({ ...e, ...e.real })) };
  const grow = sizes(spec, level); let grown = grow ? enlarge(spec, grow) : spec;
  if (level > 1 && grown.eyes) grown = { ...grown, eyes: seat(grown, level) };
  const bones = { ...grown.bones };
  const lids: Prepared['lids'] = level === 1 ? blockEyes(spec.blocks, spec.pixel).map(e => ({ ...e.lid, close: Math.PI }))
    : eyePairs(grown.eyes ?? []).map(e => level === 2 ? { bone: e.bone, at: add(e.at, mul(norm(e.look), -spec.voxel * 1.6)), axis: lidAxis(norm(e.look)), close: Math.PI }
      : { bone: e.bone, at: e.at, axis: norm(cross([0, 1, 0], norm(e.look))), close: lidClose(level, e.wide), sink: mul(norm(e.look), -e.r * SINK) });
  lids.forEach((l, i) => { bones[lidName(i)] = [l.bone, l.at]; if (l.sink) bones[ballName(i)] = [l.bone, l.at]; });
  return { ...grown, bones, lids };
}

/** Slides a hard part along `sit` until its root rests just under the skin. */
function sitDown(h: Hard, spec: AnimalSpec, names: string[], level: Level): Hard {
  const field = new Field(spec.flesh, names, level === 2 ? 5 : level), d = norm(h.sit!), reach = spec.body.height * 0.25;
  let t = -reach;
  while (t < reach && field.at(...add(h.path[0], mul(d, t))) < 0) t += reach / 120;
  if (t <= -reach || t >= reach) { t = reach; while (t > -reach && field.at(...add(h.path[0], mul(d, t))) > 0) t -= reach / 120; }
  const shift = mul(d, t - Math.max(...h.r) * 0.35);
  return { ...h, path: h.path.map(p => add(p, shift)) };
}

/** Slides every eye along its look until it rests in the skin: easier than guessing the depth by hand. */
function seat(spec: AnimalSpec, level: Level): AnimalSpec['eyes'] {
  const field = new Field(spec.flesh, Object.keys(spec.bones), level === 2 ? 5 : level);
  return spec.eyes!.map(e => {
    const d = norm(e.look), start = sub(e.at, mul(d, e.r * 2));
    let t = 0;
    for (let i = 0; i < 60; i++) { const q = add(start, mul(d, t)), v = field.at(...q); if (v > -0.0004) break; t += Math.max(0.0006, -v * 0.8); }
    const out = (e.out ?? 0.5) + (level === 3 ? 0.12 : level === 4 ? 0.12 : 0);
    return { ...e, at: add(start, mul(d, t - e.r * (1 - out))) };
  });
}

/** Undoes these sizes, so coats and manes are painted in the coordinates of the animal file. */
export function original(spec: AnimalSpec, level: Level): (p: V3, bone: string) => V3 {
  const grow = sizes(spec, level); if (!grow) return p => p;
  const { find, all } = growth(spec, grow);
  return (p, bone) => { const o = spec.bones[bone] ? find(bone) : null; if (!o) return p; const c = spec.bones[o][1]; return add(c, mul(sub(p, c), 1 / all[o])); };
}
function growth(spec: AnimalSpec, grow: Record<string, number>): { all: Record<string, number>; legs: Set<string>; find: (b: string) => string | null } {
  const all: Record<string, number> = {};
  for (const [b, s] of Object.entries(grow)) { if (spec.bones[b]) all[b] = s; if (spec.bones[b + 'L']) { all[b + 'L'] = s; all[b + 'R'] = s; } }
  // A leg bone grows alone: its joints must stay where the ground is.
  const legs = new Set(spec.motion.legs.flatMap(l => l.bones));
  const find = (b: string): string | null => { if (legs.has(b)) return all[b] ? b : null; for (let n: string | null = b; n; n = spec.bones[n][0]) if (all[n]) return n; return null; };
  return { all, legs, find };
}

/** Scales the flesh of some bones, and everything that hangs from them, about their joint. */
function enlarge(spec: AnimalSpec, grow: Record<string, number>): AnimalSpec {
  const { all, legs, find } = growth(spec, grow);
  const move = (b: string, p: V3): V3 => { const o = find(b); if (!o) return p; const c = spec.bones[o][1], s = all[o], q = add(c, mul(sub(p, c), s)); return legs.has(b) ? [q[0], b === o && c[1] < 0.2 * spec.body.height ? p[1] * s : q[1], q[2]] : q; };
  const size = (b: string): number => { const o = find(b); return o ? all[o] : 1; };
  const point = <T extends { bone: string; at: V3 }>(p: T): T => ({ ...p, at: move(p.bone, p.at) });
  return { ...spec,
    bones: Object.fromEntries(Object.entries(spec.bones).map(([n, [p, a]]) => [n, [p, legs.has(n) || !p ? a : move(p, a)]])),
    flesh: spec.flesh.map(m => ({ ...m, ball: m.ball && move(m.bone, m.ball), r: m.r && mul(m.r, size(m.bone)), limb: m.limb && [move(m.bone, m.limb[0]), move(m.bone, m.limb[1])], ra: m.ra && m.ra * size(m.bone), rb: m.rb && m.rb * size(m.bone) })),
    hard: spec.hard?.map(h => ({ ...h, path: h.path.map(p => move(h.bone, p)), r: h.r.map(r => r * size(h.bone)) })),
    eyes: spec.eyes?.map(e => ({ ...e, at: move(e.bone, e.at), r: e.r * size(e.bone) })),
    mouth: spec.mouth && { ...spec.mouth, hinge: move(spec.mouth.head, spec.mouth.hinge), tip: move(spec.mouth.head, spec.mouth.tip), half: spec.mouth.half * size(spec.mouth.head), gap: spec.mouth.gap * size(spec.mouth.head) },
    fine: spec.fine?.map(f => { const b = nearest(spec, f.at); return { ...f, at: move(b, f.at), r: f.r * size(b) }; }),
    points: Object.fromEntries(Object.entries(spec.points).map(([k, p]) => [k, p && point(p)])) as AnimalSpec['points'],
  };
}
const nearest = (spec: AnimalSpec, p: V3): string => Object.keys(spec.bones).reduce((a, b) => len(sub(spec.bones[a][1], p)) < len(sub(spec.bones[b][1], p)) ? a : b);

/** Fills in the colours an animal file names after its coat: `$horn` is the colour `horn` of the chosen coat. */
function dyed(spec: Prepared, c: Colors): Prepared {
  const one = <T,>(v: T): T => { if (typeof v !== 'string' || v[0] !== '$') return v; const found = c[v.slice(1)]; if (!found) throw new Error(spec.id + ': the coat has no colour ' + v.slice(1)); return found as T; };
  const ink = (v: Ink | Ink[]): Ink | Ink[] => Array.isArray(v) && v.some(x => typeof x === 'string') ? (v as Ink[]).map(one) : one(v);
  return { ...spec,
    hard: spec.hard?.filter(h => !h.when || h.when(c)).map(h => ({ ...h, color: ink(h.color), inside: one(h.inside) })),
    eyes: spec.eyes?.map(e => ({ ...e, iris: one(e.iris), white: one(e.white), lid: one(e.lid) })),
    mouth: spec.mouth && { ...spec.mouth, inside: one(spec.mouth.inside) },
    blocks: spec.blocks.map(b => b.fill ? { ...b, fill: one(b.fill) } : b), ink: spec.ink && Object.fromEntries(Object.entries(spec.ink).map(([k, v]) => [k, one(v)])) };
}

export interface BuildOptions { level: Level; colors: Colors; seed: number; share: number }

/** What the baker needs besides the triangles. Added for OpenCraft: the pack itself keeps these to itself. */
export interface Insides { ground: Ground; field: Field; color: (p: V3, n: V3, bone: string, ao?: number) => RGB; holdAt: (p: V3, lower?: boolean) => Hold; way: (bone: string) => V3; tones: RGB[]; folds: number[]; /** Index entries of the coat; what follows are lids, ears and the inside of the mouth. */ skinEnd: number; spec: Prepared }
export function buildModel(source: AnimalSpec, ready: Prepared, { level, colors, seed, share }: BuildOptions, inside?: (i: Insides) => void): Model {
  const started = performance.now(), spec = dyed(ready, colors), names = Object.keys(spec.bones), boneOf = (n: string): number => { const i = names.indexOf(n); if (i < 0) throw new Error(spec.id + ' has no bone ' + n); return i; };
  const m = spec.mouth, mouth = m && level > 1 ? new Mouth(m) : undefined;
  const parts = hardParts((spec.hard ?? []).map(h => h.sit ? sitDown(h, spec, names, level) : h), level);
  const field = new Field(spec.flesh, names, level), scale = spec.body.height, body = new Sheet(), hard = new Sheet(), shine = new Sheet(), fur = new Sheet(), coat = new Sheet();
  let hairy: [number, number] = [0, 0];
  const soft = spec.net * 3.2, jaw = m ? boneOf(m.jaw) : -1, head = m ? boneOf(m.head) : -1;
  // In front of the hinge a point belongs to one lip or the other, never to both.
  const holdAt = (p: V3, lower = !!mouth && mouth.above(p) < 0, corner = false): Hold => {
    const h = field.hold(p[0], p[1], p[2], soft);
    if (!mouth || corner) return h;
    const sum = h.reduce((s, e) => s + (e[0] === jaw || e[0] === head ? e[1] : 0), 0);
    if (sum <= 0) return h;
    const was = (h.find(e => e[0] === jaw)?.[1] ?? 0) / sum, w = lerp(was, lower ? 1 : 0, mouth.firm(p));
    const list = ([...h.filter(e => e[0] !== jaw && e[0] !== head), [head, sum * (1 - w)], [jaw, sum * w]] as Hold).filter(e => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4), all = list.reduce((s, e) => s + e[1], 0);
    // The weights must add up to 1: on a tall animal a missing hundredth moves the point by centimetres.
    return list.map(([bone, v]) => [bone, v / all]);
  };
  const lead = (h: Hold): string => names[h.reduce((a, b) => b[1] > a[1] ? b : a)[0]];
  const home = original(source, level), tight = level === 5 ? 1 : level === 4 ? 0.04 : 0.04;
  const skin: Skin = { p: [0, 0, 0], n: [0, 1, 0], bone: '', ao: 1, level, c: colors, seed, edge: (a, b, v) => { const mid = (a + b) / 2, half = (b - a) / 2 * tight; return step(mid - half, mid + half, v); },
    mottle: (size, much) => 1 + (clouds(skin.p, size) - 0.5) * 2 * much * (level === 5 ? 1 : level === 4 ? 0 : 0.4) };
  const color = (p: V3, n: V3, bone: string, ao = 1): RGB => {
    skin.p = home(p, bone); skin.n = n; skin.bone = bone; skin.ao = ao;
    const c = rgb(spec.coat(skin) as Ink);
    // Skin of one jaw that faces the other is mouth, not coat.
    if (m && mouth && level > 3 && (bone === m.head || bone === m.jaw) && mouth.between(p, m.gap * 1.6) && (mouth.above(p) < 0 ? 1 : -1) * dot(n, mouth.lift([0, 0, 0], 1)) > 0.6) return mouth.lining(p, 0, level);
    return c;
  };
  const eyes = eyePairs(spec.eyes ?? []);
  
  if (level === 1) {
    buildBlocks(body, spec.blocks, spec.pixel, spec.ink ?? {}, boneOf, (p, n, b) => color(p, n, b), seed);
    blockEyes(spec.blocks, spec.pixel).forEach((e, i) => buildLid(body, e.lid, e.quads, color(e.lid.at, e.quads[0].n, e.lid.bone), spec.pixel * 0.07, [[boneOf(lidName(i)), 1]]));
  }
  else if (level === 2) {
    const used = [...new Set(field.blobs.map(b => names[b.bone]).concat(parts.map(p => p.bone)))], groups = bothSides((spec.stiff ?? []).map(g => ({ bone: g[0], g, mirror: /L\d*$/.test(g[0]) && !g.some(b => /R\d*$/.test(b)) })), x => ({ ...x, g: x.g.map(b => b.replace(/L(\d*)$/, 'R$1')) })).map(x => x.g);
    const taken = new Set(groups.flat()), pieces = [...groups.map(g => ({ bone: boneOf(g[0]), bones: g })), ...used.filter(b => !taken.has(b)).map(b => ({ bone: boneOf(b), bones: [b] }))];
    const bars: Bar[] = parts.map(h => {
      const list = (Array.isArray(h.color) && (typeof h.color[0] === 'string' || Array.isArray(h.color[0])) ? h.color as Ink[] : [h.color as Ink]).map(rgb), face = norm(h.face ?? [0, 1, 0]);
      return { bone: boneOf(h.bone), path: h.path, r: h.r, flat: h.flat ?? 1, face, color: (t, front) => front && h.inside ? rgb(h.inside) : list[Math.min(list.length - 1, Math.floor(t * list.length))] };
    });
    const dots: Dot[] = eyes.flatMap((e, eye) => {
      const [f, , u] = eyeFrame(e), out = add(e.at, mul(f, e.r * 0.5)), bone = boneOf(e.bone);
      return e.cube === 0 ? [] : [{ bone, eye, at: out, r: Math.max(e.r * 1.1, spec.voxel * 0.72) * (e.cube ?? 1), color: shade(e.iris, 0.95) }, { bone, eye, at: add(out, mul(f, spec.voxel * 0.3)), r: spec.voxel * 0.55, color: hex('#15110f') },
        { bone, at: add(out, mul(u, Math.max(e.r, spec.voxel) * 1.15)), r: spec.voxel * 0.5, color: rgb(e.lid ?? '#2a211c') }];
    });
    const parted = new Map(pieces.map(p => [p.bone, field.only(p.bones)])), nearest = (p: V3, b: number): string => pieces.find(q => q.bone === b)!.bones.length > 1 ? lead(parted.get(b)!.hold(p[0], p[1], p[2], soft)) : names[b];
    const covers = buildVoxels(body, field, pieces, bars, dots, spec.voxel, (p, n, b) => { const c = color(p, n, nearest(p, b)), ao = field.open(p, n, scale * 0.16); return mix(shade(c, 0.6 + 0.4 * ao), c, 0.35).map(v => Math.round(v * 40) / 40) as RGB; }, seed,
      (p, b) => !mouth || b !== jaw && b !== head || mouth.along(p) < 0.12 || (b === jaw ? mouth.above(p) < 0 : mouth.above(p) > 0),
      (p, n, b) => mouth && (b === jaw || b === head) && mouth.faces(p, n, b === jaw, spec.voxel) ? mouth.lining(p, 0, 2) : undefined);
    covers.forEach((quads, i) => buildLid(body, spec.lids[i], quads, eyes[i].lid ? rgb(eyes[i].lid!) : color(eyes[i].at, norm(eyes[i].look), eyes[i].bone), spec.voxel * 0.07, [[boneOf(lidName(i)), 1]]));
  } else {
    let ground: Ground, corners: ((t: [number, number, number], i: number) => RGB) | undefined;
    if (level === 3) {
      const points: V3[] = [], normals: V3[] = [], holds: Hold[] = [], tris: [number, number, number][] = [];
      const paint = { tone: (p: V3, n: V3, h: Hold): RGB => color(p, n, lead(h)), color: (p: V3, n: V3, h: Hold): RGB => shade(color(p, n, lead(h)), (n[1] < -0.3 ? 0.9 : 1) * (0.97 + 0.06 * clouds(p, 7 / scale, 1))),
        buried: (p: V3): boolean => field.at(p[0], p[1], p[2]) < -0.045 * scale, open: (p: V3, n: V3): number => field.open(add(p, mul(n, 0.004 * scale)), n, scale * 0.17) };
      for (const tube of facetTubes(spec.facets, 3)) {
        const which = m && tube.bones.includes(m.jaw) !== tube.bones.includes(m.head) ? tube.bones.includes(m.jaw) : undefined;
        const loops = buildFacets(body, field, tube, paint, p => holdAt(p, which), which === undefined ? undefined : mouth, which), base = points.length, sides = loops[0].length;
        for (const loop of loops) for (const p of loop) { points.push(p); normals.push(field.normal(p[0], p[1], p[2], 0.01 * scale)); holds.push(holdAt(p)); }
        for (let i = 0; i < loops.length - 1; i++) for (let j = 0; j < sides; j++) { const k = (j + 1) % sides, a = base + i * sides; tris.push([a + j, a + k, a + sides + k], [a + j, a + sides + k, a + sides + j]); }
      }
      ground = { points, normals, holds, tris, bone: lead };
    } else {
      const h = spec.net / Math.sqrt(clamp(share, 0.25, 2)) * (level === 4 ? 1.3 : 1), net = castNet(field, h), fine = spec.fine ?? [];
      settle(net, field, h);
      let size = h;
      for (let pass = 1; pass <= (share < 0.6 ? 1 : 2); pass++) {
        const zone = fine.filter(f => (f.times ?? 1) >= pass);
        if (zone.length) refine(net, field, size, (a, b) => { const p = net.points[a], q = net.points[b]; return zone.some(f => len(sub(p, f.at)) < f.r && len(sub(q, f.at)) < f.r) ? 0.5 : -1; });
        size /= 2;
      }
      // The lifelike eye lies in a socket: the skin right round it is darker.
      const socket = (p: V3): number => level < 5 ? 1 : eyes.reduce((v, e) => v * (1 - 0.4 * (1 - step(1.1, 2, len(sub(p, e.at)) / e.r))), 1);
      const tones: RGB[] = [], folds: number[] = [], normals: V3[] = [], holds: Hold[] = [], learn = (): void => {
        for (let i = tones.length; i < net.points.length; i++) {
          const p = net.points[i], near = field.near(p[0], p[1], p[2], h * 6), n = field.normal(p[0], p[1], p[2], h * 0.22, near), hold = holdAt(p), ao = field.open(p, n, scale * 0.15);
          normals.push(n); holds.push(hold); tones.push(shade(color(p, n, lead(hold), ao), socket(p))); folds.push(level === 4 ? 0.88 + 0.12 * clamp(ao * 1.5) : 0.42 + 0.58 * ao);
        }
      };
      learn();
      // New points exactly on the borders of spots, stripes and patches.
      const limit = level === 4 ? 0.16 : 0.2;
      for (let pass = 0; pass < (spec.crisp ?? 1); pass++) {
        refine(net, field, h, (a, b) => border(net.points[a], net.points[b], tones[a], tones[b], (p, t) => color(p, norm(add(mul(normals[a], 1 - t), mul(normals[b], t))), lead(holds[t < 0.5 ? a : b])), limit, h * 0.1));
        learn();
      }
      // One colour per side of a border: each corner takes the tone of its own triangle when they clearly differ.
      const corner = (t: [number, number, number], i: number): RGB => {
        const [a, b, c] = t, mid = differs(tones[a], tones[b]) + differs(tones[b], tones[c]) + differs(tones[c], tones[a]) < limit * 1.2 ? null
          : color(mul(add(add(net.points[a], net.points[b]), net.points[c]), 1 / 3), normals[a], lead(holds[a]));
        return shade(mid && differs(mid, tones[i]) > limit * 0.5 ? mid : tones[i], folds[i]);
      };
      let lips: ReturnType<Mouth['cut']> | undefined;
      if (mouth) {
        const kept = net.points.length;
        lips = mouth.cut(net, i => i >= kept || holds[i].some(e => (e[0] === jaw || e[0] === head) && e[1] > 0.35));
        learn();
        for (const [up, low] of lips.lower) { const corner = lips.corners.has(up); holds[up] = holdAt(net.points[up], false, corner); holds[low] = holdAt(net.points[low], true, corner); normals[low] = normals[up]; tones[low] = tones[up]; folds[low] = folds[up]; }
      }
      ground = { points: net.points, normals, holds, tris: net.tris, bone: lead };
      dress(body, ground, corner, spec); corners = corner;
      inside?.({ ground, field, color, holdAt, way: coatWay(spec), tones, folds, skinEnd: body.index.length, spec });
      if (mouth && lips) mouth.line(body, net.points, lips, holdAt, level);
    }
    const lean = (_p: V3, bone: string): Hold => [[boneOf(bone), 1]];
    for (const part of parts) buildHard(level === 5 && (part.rough ?? 0.35) < 0.6 ? hard : body, part, level, lean);
    hairy = [body.count, body.count];
    for (const hair of spec.hair ?? []) growHair(body, fur, hair, colors, ground, level, seed + 1, clamp(share, 0.35, 1.5), home);
    const used = (body.index.length + hard.index.length + fur.index.length) / 3 + 1500;
    if (level === 5 && corners && spec.surface.includes('fur') && spec.coatLength !== 0) {
      const long = (spec.hair ?? []).filter(h => (!h.only || h.only.includes(5)) && (!h.when || h.when(colors)));
      // Smaller tufts on shins, feet and tail: wide ones would stand off a thin limb like scales.
      const slim = new Set([...spec.motion.legs.flatMap(l => l.bones.slice(1)), ...(spec.motion.tail ?? [])]);
      const near = [...eyes.map(e => ({ at: e.at, r: e.r * 2.4 })), ...parts.filter(p => p.r[0] > 0.01 * scale).map(p => ({ at: p.path[0], r: Math.max(...p.r) * 1.6 }))];
      growCoat(coat, ground, { tone: corners, lie: coatWay(spec), grows: (p, bone) => {
        if (spec.bare?.(p, bone) || long.some(h => h.where(home(p, bone), [0, 1, 0], bone, colors) > 0.5) || mouth && (bone === m!.head || bone === m!.jaw) && mouth.along(p) > -0.1 && Math.abs(mouth.above(p)) < scale * 0.02) return 0;
        return clamp(near.reduce((s, e) => Math.min(s, (len(sub(p, e.at)) - e.r) / (e.r * 1.2)), 1)) * (bone !== m?.head && bone !== m?.jaw ? slim.has(bone) ? 0.62 : 1 : mouth && mouth.along(p) > 0 ? 0.38 : 0.6);
      } }, spec.coatLength && spec.coatLength * Math.sqrt(scale), Math.round(clamp((LIMIT * share - used) / 2, 0, 6500)), detail(spec.surface).tone * strandGain('coat'), seed + 3);
    }
    hairy[1] = body.count;
    eyes.forEach((e, i) => buildEye(level === 5 ? hard : body, shine, body, e, level, [[boneOf(ballName(i)), 1]], [[boneOf(lidName(i)), 1]]));
  }
  const model: Model = { body: body.geometry(), support: supports([body, hard], hairy), triangles: (body.index.length + hard.index.length + shine.index.length + fur.index.length + coat.index.length) / 3, milliseconds: 0 };
  model.body.userData.hair = hairy;
  if (hard.count) model.hard = hard.geometry();
  if (shine.count) model.shine = shine.geometry();
  if (fur.count) model.fur = fur.geometry();
  if (coat.count) model.coat = coat.geometry();
  if (level === 4) model.ink = outline(body, Math.max(scale, spec.body.length * 0.27), new Set(eyes.flatMap((_, i) => [boneOf(ballName(i)), boneOf(lidName(i))]))).geometry();
  model.milliseconds = performance.now() - started;
  return model;
}

/** Triangles of a whole animal at level 5; short hair takes what is left. */
const LIMIT = 45000;

/** Which way short hair lies: along each limb to its end, on the trunk to the back. */
function coatWay(spec: AnimalSpec): (bone: string) => V3 {
  const known = new Map<string, V3>();
  return bone => {
    let d = known.get(bone);
    if (!d) {
      let longest = 0; d = [0, -0.15, -1];
      const tail = spec.motion.tail?.includes(bone);
      for (const f of spec.flesh) if (f.limb && !f.cut && (f.bone === bone || f.mirror && f.bone.replace(/L(\d*)$/, 'R$1') === bone)) { const v = sub(f.limb[1], f.limb[0]); if (len(v) > longest) { longest = len(v); d = f.bone === bone ? v : [-v[0], v[1], v[2]]; } }
      d = norm(d);
      if (!tail && (Math.abs(d[2]) > Math.abs(d[1]) ? d[2] > 0 : d[1] > 0)) d = mul(d, -1); // the hair of a tail always runs to its tip
      if (!tail && Math.abs(d[2]) > 0.7) d = norm(add(d, [0, -0.3, 0]));
      known.set(bone, d);
    }
    return d;
  };
}

/** Writes the net with detail coordinates that run round and along each limb, so fur lies the right way. */
export function dress(sheet: Sheet, g: Ground, tone: (t: [number, number, number], i: number) => RGB, spec: AnimalSpec): void {
  const grain = spec.grain ?? 3.2, axis = new Map<string, [V3, V3, V3, V3]>(), size = new Map<string, [number, number]>();
  const frame = (bone: string): [V3, V3, V3, V3] => {
    let f = axis.get(bone);
    if (!f) {
      let d: V3 = [0, 0, -1], longest = 0;
      for (const m of spec.flesh) if (m.limb && (m.bone === bone || (m.mirror && m.bone.replace(/L(\d*)$/, 'R$1') === bone)) && !m.cut) { const v = sub(m.limb[1], m.limb[0]); if (len(v) > longest) { longest = len(v); d = m.bone === bone ? v : [-v[0], v[1], v[2]]; } }
      d = norm(d);
      const s = norm(cross(Math.abs(d[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0], d));
      axis.set(bone, f = [spec.bones[bone][1], d, s, cross(d, s)]);
    }
    return f;
  };
  const leads = g.holds.map(g.bone);
  g.points.forEach((p, i) => { const [o, , s, t] = frame(leads[i]), q = sub(p, o), r = Math.hypot(dot(q, s), dot(q, t)), e = size.get(leads[i]) ?? [0, 0]; size.set(leads[i], [e[0] + r, e[1] + 1]); });
  const made = new Map<string, number>();
  const corner = (t3: [number, number, number], i: number, bone: string, wrap: number, bare: boolean): number => {
    const [o, d, s, t] = frame(bone), q = sub(g.points[i], o), e = size.get(bone)!, mean = e[0] / e[1], around = Math.max(1, Math.round(mean * Math.PI * 2 * grain));
    // Far out on a fold, such as a dewlap, the angle hardly changes any more: there the pattern goes on with the distance.
    const fold = Math.max(0, Math.hypot(dot(q, s), dot(q, t)) - mean * 1.25) * grain;
    let a = Math.atan2(dot(q, t), dot(q, s)) / (Math.PI * 2);
    if (wrap && a < 0) a += 1;
    const c = tone(t3, i), key = i + bone + wrap + bare + ((c[0] * 60 | 0) * 4096 + (c[1] * 60 | 0) * 64 + (c[2] * 60 | 0)), old = made.get(key);
    if (old !== undefined) return old;
    // Bare skin stretches the pattern until nothing of it is seen.
    const fine = bare ? 0.03 : 1, id = sheet.point(g.points[i], g.normals[i], c, g.holds[i], (a * around + fold) * fine, dot(q, d) * grain * fine);
    made.set(key, id);
    return id;
  };
  for (const t3 of g.tris) {
    const [a, b, c] = t3, bone = leads[a], [o, , s, t] = frame(bone), turn = (i: number): number => { const q = sub(g.points[i], o); return Math.atan2(dot(q, t), dot(q, s)) / (Math.PI * 2); };
    const v = [turn(a), turn(b), turn(c)], wrap = Math.max(...v) - Math.min(...v) > 0.5 ? 1 : 0;
    if (!size.has(bone)) size.set(bone, [0.1, 1]);
    const bare = !!spec.bare?.(mul(add(add(g.points[a], g.points[b]), g.points[c]), 1 / 3), bone);
    sheet.tri(corner(t3, a, bone, wrap, bare), corner(t3, b, bone, wrap, bare), corner(t3, c, bone, wrap, bare));
  }
}

/** The ink line of the toon level: the same mesh, a little larger, seen from inside. */
function outline(sheet: Sheet, scale: number, eyes: Set<number>): Sheet {
  const out = new Sheet(), thick = 0.0062 * scale, merged = new Map<string, V3>(), key = (i: number): string => sheet.pos.slice(i * 3, i * 3 + 3).map(v => Math.round(v * 5000)).join();
  for (let i = 0; i < sheet.count; i++) { const k = key(i), n: V3 = [sheet.nor[i * 3], sheet.nor[i * 3 + 1], sheet.nor[i * 3 + 2]], o = merged.get(k); merged.set(k, o ? add(o, n) : n); }
  for (let i = 0; i < sheet.count; i++) {
    // Eyes and lids are framed by their own dark rim; a full line there would break through the skin around them.
    const w = eyes.has(sheet.joint[i * 4]) ? thick * 0.25 : thick;
    const n = norm(merged.get(key(i))!), hold: Hold = [0, 1, 2, 3].map(k => [sheet.joint[i * 4 + k], sheet.weight[i * 4 + k]]);
    const id = out.point([sheet.pos[i * 3] + n[0] * w, sheet.pos[i * 3 + 1] + n[1] * w, sheet.pos[i * 3 + 2] + n[2] * w], n, [0, 0, 0], hold);
    // A dark tone of the coat reads softer than black.
    for (let k = 0; k < 3; k++) out.col[id * 3 + k] = sheet.col[i * 3 + k] * 0.13 + [0.004, 0.002, 0.006][k];
  }
  for (const i of sheet.index) out.index.push(i);
  return out;
}

/** The outermost points of every bone: enough to know what touches the ground. Hair, a run of points, gives way and is left out. */
function supports(sheets: Sheet[], [from, to]: [number, number]): [number, V3][] {
  const best = new Map<string, { v: number; p: V3; bone: number }>(), dirs: V3[] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) dirs.push(norm([x, y, z]));
  for (const sheet of sheets) for (let i = 0; i < sheet.count; i++) if (sheet !== sheets[0] || i < from || i >= to) {
    let bone = 0, w = 0;
    for (let k = 0; k < 4; k++) if (sheet.weight[i * 4 + k] > w) { w = sheet.weight[i * 4 + k]; bone = sheet.joint[i * 4 + k]; }
    const p: V3 = [sheet.pos[i * 3], sheet.pos[i * 3 + 1], sheet.pos[i * 3 + 2]];
    dirs.forEach((d, k) => { const v = dot(p, d), key = bone * 32 + k + '', b = best.get(key); if (!b || v > b.v) best.set(key, { v, p, bone }); });
  }
  const seen = new Set<string>();
  return [...best.values()].filter(b => { const k = b.bone + b.p.join(); return seen.has(k) ? false : (seen.add(k), true); }).map(b => [b.bone, b.p]);
}

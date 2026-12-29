/** A drawing cut out of its sheet: every texel that is there gets a front and a back, and a side wherever its neighbour is missing. */
import { SIDE } from "../../art/tiles/tile";
import { substanceId, type IconCut } from "../sculpt/model";
import type { MeshSink } from "./sink";

type P = [number, number, number];
const DIAG = Math.SQRT1_2;
/** From the plane of the drawing (right, up, out to the eye) to the thing. */
export const TURNS: Record<IconCut["turn"], (r: number, u: number, o: number) => P> = {
  haft: (r, u, o) => [o, (r + u) * DIAG, (u - r) * DIAG],
  shaft: (r, u, o) => [o, (r - u) * DIAG, (u + r) * DIAG],
  side: (r, u, o) => [-o, u, r],
  front: (r, u, o) => [r, u, o],
};

export function iconMesh(out: MeshSink, cut: IconCut): void {
  const t = cut.tile(), turn = TURNS[cut.turn], half = (cut.thick * cut.texel) / 2, seen = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < SIDE && y < SIDE && t.alpha[y * SIDE + x] > 90;
  // Mirrored axes turn a face inside out, so the order of the corners is asked of the axes themselves.
  const [a, b, c] = [turn(1, 0, 0), turn(0, 1, 0), turn(0, 0, 1)], flips = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]) < 0;
  const face = (x: number, y: number, n: P, corners: readonly P[]): void => {
    const i = (y * SIDE + x), rgb = (t.rgb[i * 3] << 16) | (t.rgb[i * 3 + 1] << 8) | t.rgb[i * 3 + 2], m = turn(...n);
    out.coat = { color: () => rgb, trim: null, glow: t.glow[i] / 255, sub: substanceId("wood"), trimSub: 0, last: 0 };
    const ids = corners.map(([r, u, o]) => {
      // Rows of a drawing run down, the thing stands up.
      const p = turn((r - cut.at[0]) * cut.texel, (SIDE - u - cut.at[1]) * cut.texel, o * half), id = out.vertex(p[0], p[1], p[2], m[0], m[1], m[2], 0, false);
      if (cut.pull) out.weights(id, 0, 1, cut.pull(r, SIDE - u) * (t.alpha[i] ? 1 : 0));
      return id;
    });
    const [p, q, r, s] = flips ? [ids[3], ids[2], ids[1], ids[0]] : ids;
    out.tri(p, q, r); out.tri(p, r, s);
  };
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    if (!seen(x, y)) continue;
    face(x, y, [0, 0, 1], [[x, y + 1, 1], [x + 1, y + 1, 1], [x + 1, y, 1], [x, y, 1]]);
    face(x, y, [0, 0, -1], [[x, y, -1], [x + 1, y, -1], [x + 1, y + 1, -1], [x, y + 1, -1]]);
    if (!seen(x - 1, y)) face(x, y, [-1, 0, 0], [[x, y + 1, -1], [x, y + 1, 1], [x, y, 1], [x, y, -1]]);
    if (!seen(x + 1, y)) face(x, y, [1, 0, 0], [[x + 1, y + 1, 1], [x + 1, y + 1, -1], [x + 1, y, -1], [x + 1, y, 1]]);
    if (!seen(x, y - 1)) face(x, y, [0, 1, 0], [[x, y, 1], [x + 1, y, 1], [x + 1, y, -1], [x, y, -1]]);
    if (!seen(x, y + 1)) face(x, y, [0, -1, 0], [[x, y + 1, -1], [x + 1, y + 1, -1], [x + 1, y + 1, 1], [x, y + 1, 1]]);
  }
}

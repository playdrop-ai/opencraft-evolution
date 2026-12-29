/** Keep space between a fracture and the rim of the struck face, even on a corner hit. */
export const fractureOffset = (fromCentre: number): number => Math.max(-0.3, Math.min(0.3, fromCentre));

/** Keep chips on the plane the ray hit, including a thin post or a partial block. */
export function chipAxis(cell: number, normal: number, hit?: number): number {
  if (hit === undefined) return cell + 0.5 + normal * 0.5;
  if (normal) return hit;
  return cell + 0.5 + fractureOffset(hit - cell - 0.5);
}

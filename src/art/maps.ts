/** One RGBA8 texture array with its whole mip chain. levels[k] holds every layer at size >> k, one after another. */
export interface ArrayMap {
  name: string;
  size: number;
  layers: number;
  /** True for colors that the GPU must decode from sRGB. */
  srgb: boolean;
  /** Nearest keeps texels crisp up close; both kinds blend between mip levels. */
  filter: "nearest" | "linear";
  /** A layer ends at its edge instead of beginning again: for drawings whose neighbour may be another one. */
  clamp?: boolean;
  levels: Uint8Array[];
}

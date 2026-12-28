/** The regions of the contract by number, as one byte per column holds them, and their names. */
import { REGIONS, type RegionId } from "../../contract";

export const REGION_KEYS = REGIONS;
export type RegionKey = RegionId;
export const REGION_NAMES: Record<RegionKey, string> = {
  plains: "Plains", forest: "Oak Forest", birch_forest: "Birch Forest", taiga: "Taiga", snowy_peaks: "Snowy Peaks", desert: "Desert",
  red_canyon: "Red Canyon", swamp: "Swamp", river: "River", lake: "Lake", beach: "Beach", caves: "Caves",
};
export const PLAINS = 0, FOREST = 1, BIRCH = 2, TAIGA = 3, PEAKS = 4, DESERT = 5, CANYON = 6, SWAMP = 7, RIVER = 8, LAKE = 9, BEACH = 10, CAVES = 11;

/** Public face of the world module. Import from here, not from the files behind it. */
export { WorldClient, prepareWorldWorker, type WorldClientOptions } from "./client";
export { World, worldHash } from "./world";
export { raycast, type RayHit, type RayOptions } from "./raycast";
export { collisionBoxes, pickBoxes, modelOf, linksAt, type Box, type Part, type Model } from "./shapes";
export * from "./variants";
export type { WorldRegionMesh } from "./mesher";
export type { WorldBucket } from "./quads";
export { Generator, GENERATOR_VERSION, LAVA_LEVEL } from "./gen/generator";
export type { Landmark, LandmarkKind, Trail, WaylampSite } from "./gen/layout";
export { WELL, WELL_REACH, WELL_TOP, type DeepSite } from "./gen/well";
export { REGION_KEYS, REGION_NAMES, type RegionKey } from "./gen/regions";
export { EditStore, encodeEdits, decodeEdits, OtherLandError, toBase64, fromBase64, type DecodedEdits, type EditCell } from "./edits";
export { Hash64, hash2, hash3, noise2, noise3, fbm2, rand2, rand3, Rng, seedOf } from "./hash";

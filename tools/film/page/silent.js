/**
 * Stands in for src/audio while pictures are recorded. The game may say what it likes to its sound; nothing is played.
 * What it would have played is in the log of the take, and the sound step renders it later from the real thing.
 */
const deaf = { get: (own, key) => (key in own || typeof key === "symbol" || key === "then" ? own[key] : () => undefined) };
export class AudioDirector { constructor() { return new Proxy(this, deaf); } }

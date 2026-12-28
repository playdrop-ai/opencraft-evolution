/** Actions such as attack, rest and fall, written as a few key moments. */
import { clamp, ease } from './math';
import { mixPose, type Pose, type Rig } from './rig';
import type { Clip, Key } from './types';

export class Action {
  private readonly poses: Pose[];
  /** The pose the action starts from. */
  get first(): Pose { return this.poses[0]; }
  constructor(rig: Rig, readonly clip: Clip) { this.poses = clip.keys.map(k => rig.read(k)); }

  /** The pose at a time in seconds, and whether the action is over. */
  at(time: number): { pose: Pose; over: boolean; share: number } {
    const { keys, seconds, hold, loop } = this.clip;
    let u = time / seconds;
    const over = u >= 1 && !hold && loop === undefined;
    if (loop !== undefined && u > 1) u = loop + (u - 1) % Math.max(0.01, 1 - loop);
    const share = clamp(u);
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1].t <= share) i++;
    if (keys.length === 1) return { pose: mixPose(this.poses[0], this.poses[0], 0), over, share };
    const a: Key = keys[i], b = keys[i + 1], f = clamp((share - a.t) / Math.max(1e-4, b.t - a.t));
    const w = b.way === 'snap' ? 1 - (1 - f) ** 3 : b.way === 'fall' ? f * f : ease(f);
    return { pose: mixPose(this.poses[i], this.poses[i + 1], Math.max(w, 1e-6)), over, share };
  }
}

import type { V3 } from "../sculpt/prims";
import { WOLF_GRIP } from "../beasts";
import { eulerQ, mulQ, rotQ, type Pose } from "../rig/pose";
import type { Placed } from "./stage";

/** Transform a point on the rest skeleton with the same pose as its mesh. */
export function onJoint({ bone, at }: { bone: number; at: V3 }, pose: Pose, body: Placed): Placed {
  const rest = pose.bones[bone].at, head = pose.global(bone);
  const o = rotQ(head.q, [at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]]);
  const [x, y, z] = rotQ(body.spin, [(head.p[0] + o[0]) * body.zoom, (head.p[1] + o[1]) * body.zoom, (head.p[2] + o[2]) * body.zoom]);
  return { place: [body.place[0] + x, body.place[1] + y, body.place[2] + z], spin: mulQ(body.spin, head.q), zoom: body.zoom };
}

/** The haft crosses the muzzle. Follow the turn of the head when a player approaches. */
const across = eulerQ(0, -Math.PI / 2, -Math.PI / 2 + 0.075);
export function inMouth(item: string, pixel: boolean, pose: Pose, body: Placed): Placed {
  const mouth = onJoint(pixel ? WOLF_GRIP.pixel : WOLF_GRIP.sculpt, pose, body);
  const spin = mulQ(mouth.spin, across);
  const zoom = pixel ? 0.62 : 0.91;
  const grip = rotQ(spin, [0, (item === "stick" ? 0.075 : 0.12) * zoom, 0]);
  return { place: [mouth.place[0] - grip[0], mouth.place[1] - grip[1], mouth.place[2] - grip[2]], spin, zoom };
}

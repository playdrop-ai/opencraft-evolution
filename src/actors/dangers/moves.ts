/** How our three dangers move. None of them walks: one burns its way along, two are carried by the air. */
import { clamp01, ease, pulse, spell, type Beat, type Pose } from "../rig/pose";
import { drawnIn, gust, spit } from "./blows";
import { DIM, EMBER, HUSH } from "./rigs";

const sides = ["L", "R"] as const;

/** A coal that hangs in its own fire. The flames stay behind when it flies and flare when it is angry. */
export function burn(p: Pose, v: Beat): void {
  const b = EMBER.b as Record<string, number>, { t, action } = v, go = clamp01(v.speed / 2.4), s = v.tint * 9, dead = action === "die" || action === "rest" ? ease(t / (action === "die" ? 0.7 : 1.4)) : 0, live = 1 - dead;
  p.shift(b.root, Math.sin(t * 0.9 + s) * 0.05 * live, (Math.sin(t * 1.7 + s) * 0.055 + 0.12) * live - 0.17 * dead * (action === "die" ? 1 : 0.4), Math.cos(t * 0.7 + s) * 0.04 * live);
  p.turn(b.coal, 0.12 * go + Math.sin(t * 1.3 + s) * 0.07, Math.sin(t * 0.6 + s) * 0.22 * (1 - go), Math.sin(t * 1.1) * 0.08);
  p.turn(b.fire, -0.62 * go + Math.sin(t * 2.3) * 0.05, 0, Math.sin(t * 1.7 + 1) * 0.07);
  let flare = 1 + Math.sin(t * 5.1 + s) * 0.04 + Math.sin(t * 8.7) * 0.03;
  // It draws its fire in, swells, and spits.
  const { draw, out } = spit(v);
  if (draw > 0 || out > 0) { flare *= 1 - 0.3 * draw + 0.55 * out; p.shift(b.root, 0, 0.05 * draw, -0.12 * draw + 0.16 * out); p.turn(b.coal, -0.35 * draw + 0.3 * out, 0, 0); p.stretch(b.coal, 1 + 0.12 * out); }
  if (action === "hurt") { const k = pulse(t, 0.03, 0.45, 0.35); flare *= 1 - 0.5 * k; p.turn(b.coal, -0.6 * k, 0, 0.5 * k); p.shift(b.root, 0, 0.05 * k, -0.1 * k); }
  flare *= Math.max(0.03, 1 - 0.97 * dead);
  p.stretch(b.fire, (0.75 + 0.25 * flare) * Math.max(0.05, live), flare, (0.75 + 0.25 * flare) * Math.max(0.05, live));
  for (let i = 0; i < 4; i++) { const w = t * (3.1 + i * 0.37) + i * 1.9 + s; p.turn(b[`tongue${i}`], Math.sin(w * 0.8) * 0.09, Math.sin(w * 0.6) * 0.25, Math.sin(w) * 0.13); p.stretch(b[`tongue${i}`], 1 + Math.sin(w * 1.9) * 0.06, 1 + Math.sin(w * 1.7 + 1) * 0.17, 1); }
}

/** A cloth with nobody in it. It is carried by the top, and everything below follows late. */
export function haunt(p: Pose, v: Beat): void {
  const b = HUSH.b as Record<string, number>, { t, action } = v, go = clamp01(v.speed / 2.2), slow = Math.sin(t * 0.8 + v.tint * 6), dead = action === "die" ? ease(t / 1.2) : 0, still = 1 - dead;
  p.shift(b.root, 0, (0.06 + slow * 0.06) * still, 0);
  // Every so often it goes quite still and its head tips over to one side, as if it listened.
  const heed = spell(t, 8.5, 4, 2.4, 0.18) * (1 - go) * still;
  p.turn(b.body, 0.2 * go + slow * 0.03, 0, Math.sin(t * 0.55) * 0.04); p.turn(b.head, 0.06 - 0.12 * go + 0.1 * heed, Math.sin(t * 0.4) * 0.2 * (1 - heed) * (1 - go) + 0.25 * heed, 0.4 * heed);
  p.turn(b.mid, 0.1 * go + 0.04 * Math.sin(t * 0.8 - 0.6), 0, Math.sin(t * 0.7 - 0.6) * 0.04); p.turn(b.low, 0.2 * go + 0.05 * Math.sin(t * 0.8 - 1.2), 0, Math.sin(t * 0.7 - 1.2) * 0.06); p.turn(b.hem, 0.28 * go + 0.08 * Math.sin(t * 0.8 - 1.8), 0, Math.sin(t * 0.7 - 1.9) * 0.07);
  let reach = 0.3 * go + 0.08 * (1 - go) * Math.sin(t * 0.8 - 0.5) - 0.35 * (1 - go);
  if (action === "strike") reach = 0.75 * pulse(t, 0.28, 0.8, 0.35) - 0.2;
  if (action === "special") reach = 0.5 * ease(t / 0.7);
  sides.forEach((q, i) => { const s = i ? -1 : 1, w = Math.sin(t * 1.2 + i * 2) * 0.06 + Math.sin(t * 2.1 + i * 1.5) * 0.09 * go; p.turn(b[`arm${q}`], -reach * 0.8 + w, 0.12 * s * reach, 0); p.turn(b[`fore${q}`], -reach * 0.35 + w * 0.7, -0.1 * s * reach, 0); p.turn(b[`hand${q}`], 0.25 + 0.3 * reach + Math.sin(t * 1.5 + i) * 0.12, 0, 0); });
  // The drop sways on a thread nobody sees; it swells while it drinks light.
  const drink = action === "special" ? ease(t / 0.8) : 0; p.shift(b.drop, Math.sin(t * 1.3) * 0.008, Math.sin(t * 1.9) * 0.006 + 0.02 * spell(t, 5.3, 2.1, 0.5, 0.16), 0); p.stretch(b.drop, 1 + Math.sin(t * 3.7) * 0.06 + drink * 0.9);
  if (action === "special") p.turn(b.body, 0.16 * drink, 0, 0);
  if (action === "strike") { const k = pulse(t, 0.3, 0.8, 0.35); p.shift(b.root, 0, 0.08 * k, 0.25 * k); p.turn(b.body, 0.24 * k, 0, 0); }
  if (action === "hurt") { const k = pulse(t, 0.04, 0.6, 0.5); p.turn(b.body, -0.4 * k, 0, 0.25 * k); p.turn(b.hem, 0.7 * k, 0, 0); p.stretch(b.low, 1 + 0.25 * k, 1 - 0.15 * k, 1 + 0.25 * k); }
  if (action === "rest") p.shift(b.root, 0, -0.14 * ease(t / 2), 0);
  // Whatever held it up lets go: the cloth drops where it hung.
  if (dead) { p.shift(b.body, 0, -1.02 * dead, 0.1 * dead); p.stretch(b.body, 1 + 0.35 * dead, 1 - 0.78 * dead, 1 + 0.35 * dead); p.turn(b.head, 0.5 * dead, 0, 0.4 * dead); p.stretch(b.drop, 1 - 0.95 * dead); }
}

/** It leans over whoever is small. Long arms sweep, or close around a flame until that is out. */
export function loom(p: Pose, v: Beat): void {
  const b = DIM.b as Record<string, number>, { t, action } = v, on = (a: Beat["action"]) => action === a, go = clamp01(v.speed / 2.2), dead = on("die") || on("rest") ? ease(t / 2.4) : 0, still = 1 - dead;
  const { up: draw, slap } = gust(v), reel = on("hurt") ? pulse(t, 0.06, 0.8, 0.6) : 0, over = on("special") ? ease(t / 0.9) : 0, shut = on("special") ? ease((t - 0.7) / 0.8) : 0, gulp = shut * (0.5 + 0.5 * Math.sin(t * 5.2));
  const breath = Math.sin(t * 1.15), sway = Math.sin(t * 0.62);
  p.shift(b.root, 0.05 * sway * still, (0.1 * breath + 0.1 + 0.3 * draw - 0.25 * slap - 0.45 * over) * still, -0.45 * reel + 0.35 * slap);
  p.turn(b.body, (0.05 + 0.03 * breath + 0.12 * go - 0.16 * draw + 0.4 * slap - 0.34 * reel + 0.3 * over) * still, 0.06 * Math.sin(t * 0.41) * still + 0.25 * draw - 0.3 * slap, 0.035 * sway * still);
  p.stretch(b.body, 1 - 0.012 * breath, 1 + 0.02 * breath, 1 + 0.02 * breath);
  // The hanging cloth comes after everything else.
  p.turn(b.mid, 0.05 * Math.sin(t * 0.8 - 0.8) - 0.1 * over - 0.14 * slap + 0.08 * go, 0, 0.03 * Math.sin(t * 0.62 - 0.9)); p.turn(b.low, 0.06 * Math.sin(t * 0.8 - 1.5) + 0.14 * go + 0.2 * reel, 0, 0.04 * Math.sin(t * 0.62 - 1.6)); p.turn(b.hem, 0.09 * Math.sin(t * 0.8 - 2.2) + 0.2 * go + 0.3 * reel, 0, 0.05 * Math.sin(t * 0.62 - 2.3));
  // The mask looks down at what is small, and tips aside now and then, as birds do.
  const heed = spell(t, 9.5, 5, 2.6, 0.25) * (on("idle") ? 1 : 0);
  p.turn(b.neck, 0.12 * over - 0.15 * reel + 0.14 * slap, 0.14 * Math.sin(t * 0.5) * still, 0); p.turn(b.head, 0.1 + 0.05 * breath + 0.3 * shut - 0.1 * draw - 0.25 * reel + 0.5 * dead, 0.1 * Math.sin(t * 0.5 - 0.4) * still, 0.34 * heed + 0.05 * sway + 0.3 * dead);
  sides.forEach((q, i) => {
    const s = i ? -1 : 1, w = Math.sin(t * 0.9 + i * 1.7) * 0.06, step = Math.sin(v.stride * 1.4 + i * Math.PI) * 0.3 * go, high = i ? draw : draw * 0.35, hit = i ? slap : slap * 0.4;
    p.turn(b[`arm${q}`], w - step - 0.2 * go - 1.5 * high - 0.55 * hit - 0.6 * over + 0.3 * reel, s * (0.4 * over - 0.55 * shut), s * (0.05 + 0.3 * high + 0.55 * over - 0.6 * shut + 0.35 * reel) * still);
    p.turn(b[`elbow${q}`], w * 0.8 - 0.5 * high + 0.35 * hit - 0.35 * over + 0.2 * shut - 0.15 * go, 0, -s * 0.35 * shut); p.turn(b[`hand${q}`], Math.sin(t * 1.3 + i) * 0.1 - 0.5 * high + 0.45 * hit + 0.3 * shut, 0, 0); p.turn(b[`claw${q}`], 0.1 + Math.sin(t * 1.7 + i * 2) * 0.12 - 0.35 * high + 0.6 * hit + 0.5 * shut + 0.15 * gulp, 0, 0);
    p.turn(b[`feel${q}`], Math.sin(t * 1.3 + i) * 0.07 - 0.3 * slap - 0.4 * reel + 0.6 * dead, s * 0.08 * Math.sin(t * 0.9), s * (Math.sin(t * 1.1 + i * 0.8) * 0.06 - 0.14 * over - 0.35 * dead)); p.turn(b[`tip${q}`], Math.sin(t * 1.3 + i - 0.8) * 0.1 - 0.2 * reel, 0, s * Math.sin(t * 1.1 + i * 0.8 - 0.7) * 0.1);
  });
  // A Dimming dies in midair. Its mantle draws in around the mask as
  // the last brazier catches. Shrink all axes so it never flattens in flight.
  if (dead) {
    const drawIn = drawnIn(t), span = 1 - 0.99 * drawIn;
    p.shift(b.root, 0, 1.51 * drawIn, 0.14 * drawIn);
    p.turn(b.body, -0.27 * Math.sin(drawIn * Math.PI), 2.8 * drawIn, 0.14 * Math.sin(drawIn * Math.PI));
    p.stretch(b.root, span);
  }
}

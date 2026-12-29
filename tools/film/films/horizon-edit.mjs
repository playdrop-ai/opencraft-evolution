/** HORIZON. Durations and source trims are in 60 Hz frames.
 * One set of photographed performances for each screen shape. The store
 * cuts carry no lettering or end cards. The longer film adds the title
 * built from blocks over the lake. */
import { needed } from "../lib/timeline.mjs";
import { ALL, BREAKS, flicker, turned } from "./afterlight-scenes.mjs";
import { hammer } from "./launch-scenes.mjs";
import { CATCHES } from "./scenes.mjs";
import { takes } from "./horizon-scenes.mjs";

const lengths = {
  //        chase, run, peaks, vein, dig, build, ride, farm, dusk, first person, side, lamp, ridge, title
  wide:    [166, 138, 128, 70, 148, 196, 136, 129, 112, 60, 70, 197, 250, 0],
  phone:   [150, 134, 112, 64, 148, 192, 136, 114, 112, 60, 70, 194, 210, 0],
  youtube: [204, 168, 158, 90, 150, 210, 160, 154, 148, 60, 85, 214, 188, 237],
  short:   [112, 108,  78, 48, 114, 170, 110,   0,  86, 60, 62, 152, 150, 0],
};
const HIT = 65, ORE = 4, LANTERN = 54;
const single = (style = "real") => [{ at: 0, style }];
const kick = (at, place = [.5, .5], strength = 6) =>
  ({ at, place, kick: strength, hold: 0, flash: .42, zoom: .012 });

export function edit(format) {
  const [two, four, peaks, vein, mine, house, horse, farm, dusk, eyes, blade, lamp, ridge, title] = lengths[format];
  const tall = format === "phone" || format === "short";
  const store = format === "phone" || format === "wide";
  const long = format === "youtube", short = format === "short";
  const change = long ? [0, 36, 72, 108] : short ? [0, 17, 34, 52] : [0, 25, 52, 80];
  const split = tall
    ? { panes: ALL, layout: "quarters", fit: "whole", open: 14, line: 6 }
    : { panes: ALL, layout: "slants", fit: "each", hero: .5, slant: 7, open: 16, line: 6 };
  const splitEnd = four - (long ? 62 : short ? 32 : 44);
  const catchAt = long ? 118 : short ? 64 : 98;
  const from = CATCHES - catchAt;
  const ore = BREAKS.map(f => f - ORE).filter(f => f < mine - 6);

  const cut = [];
  let cursor = 0;
  function clip(shot, frames, start = 0, more = {}) {
    const at = cursor;
    if (frames) cut.push({ shot, frames, from: start, looks: single(), ...more });
    cursor += frames;
    return at;
  }
  clip("chase", two, 2, { ears: "Josh", looks: ALL.map((look, i) => ({ at: change[i], style: "Josh-" + look })) });
  const run = clip("run", four, 2, {
    looks: [{ at: 0, split }, { at: splitEnd, style: "real", by: "diagonal", over: 20 }],
  });
  const air = clip("cloudline", peaks, long ? 10 : 40);
  // The first crack and block removal arrive on source frames 18 and 40.
  const pick = clip("vein", vein, 2, { impacts: [kick(18 - 2, [.61, .5], 4), kick(40 - 2, [.61, .5], 5)] });
  const dig = clip("dig", mine, ORE, {
    impacts: ore.map((at, i) => kick(at, [.5, .5], 5 + i)),
    looks: [{ at: 0, style: "real" }, { at: ore[0], style: "pixel" }, { at: ore[1], style: "real" }],
  });
  const crew = clip("crew", house, 0, { ears: "Josh", looks: [{ at: 0, style: "Nat" }, { at: LANTERN, style: "Josh" }] });
  const ride = clip("ride", horse, 3);
  const field = clip("farm", farm, 14);
  const sunset = clip("breeze", dusk, long ? 52 : short ? 92 : 78);
  // Two views of the same final blow, without repeating or skipping its contact.
  const fight = clip("clash", eyes);
  clip("duel", blade, eyes, { impacts: [kick(HIT - eyes, [.59, .46], 10)] });
  const storm = clip("lamp", lamp, from, { impacts: [kick(catchAt, [.5, .53], 5)] });
  const dawn = clip("ridge", ridge, tall ? 49 : 1, { ears: "Josh", looks: single("Josh") });
  const name = clip("sunrise", title);
  const caught = storm + catchAt;
  const music = [
    { plan: "first light", gain: 5, seed: 1, chord: 0, at: -24, until: pick, out: .45, strike: [run, air] },
    { plan: "terraces", gain: 5, seed: 3, chord: 7, at: pick, from: pick, until: sunset, out: .45,
      strike: [dig, crew, ride, ...(farm ? [field] : [])] },
    { plan: "frayed edge", gain: 4, seed: 1, chord: 2, at: sunset, from: sunset, until: caught, out: .3,
      strike: [fight, fight + HIT, storm] },
    { plan: "rekindled", gain: 5, seed: 1, chord: 0, at: caught, from: caught, strike: [dawn, ...(title ? [name] : [])] },
  ];
  const cues = [
    ...flicker(0, ...change.slice(1)).map(c => ({ ...c, gain: c.gain - (c.id === "swing.hand" ? 7 : 2) })),
    ...turned(run, -4), ...turned(run + splitEnd, -5),
    { at: air, id: "gust.blow", gain: -10 },
    ...ore.slice(0, 2).map((at, i) => ({ at: dig + at, id: "ui.look", gain: i ? -7 : -4 })),
    ...hammer(crew, 0, house), { at: crew + LANTERN, id: "friend", gain: -3 },
    { at: ride + 4, id: "c.horse.special", gain: -1 },
    { at: sunset, id: "dusk", gain: 2 },
    { at: fight + 6, id: "c.zombie.special", gain: -3 }, { at: fight + HIT, id: "hit", gain: 2 },
    { at: caught, id: "waylamp", gain: 0, skip: 1.2, wide: .4 },
    ...(title ? [{ at: name + 46, id: "lamp.on", gain: 1 }] : []),
  ];
  const words = store ? [] : short ? [
    { line: "looks", at: 4, until: run - 2, lay: 10, place: "high", size: 1.1 },
    { line: "quick", at: air, until: pick - 1, lay: 8, place: "high", wide: .7 },
    { line: "together", at: crew + 58, until: ride - 6, lay: 8, place: "high", wide: .72 },
    { line: "game", at: dawn + 5, until: cursor, lay: 11, place: "high", y: .27, size: .85, wide: .72, stay: true },
    { line: "play", at: dawn + 31, until: cursor, lay: 10, place: "high", y: .38, size: .65, wide: .71, stay: true },
  ] : [
    { line: "looks", at: 9, until: run - 9, lay: 16, size: 1.2 },
    { line: "browser", at: air + 16, until: pick - 14, lay: 16, size: 1.1 },
    { line: "together", at: crew + 62, until: ride - 9, lay: 16, place: "high", size: 1.1 },
    { line: "falls", at: sunset + 46, until: fight - 6, lay: 18 },
    { line: "play", at: name + 60, until: cursor, lay: 11, place: "end", stay: true, x: .523, y: .705, size: 1.3, wide: .52 },
    { line: "browser", at: name + 85, until: cursor, lay: 11, place: "end", stay: true, x: .523, y: .81, size: .85, wide: .52 },
  ];
  const names = { youtube: "horizon", wide: "horizon-wide", phone: "horizon-phone", short: "horizon-tall" };
  return {
    name: names[format], size: tall ? [1080, 1920] : [1920, 1080],
    cut, shots: needed(cut, takes(tall)), words,
    ...(format === "wide" ? { borrow: [names.youtube] } : short ? { borrow: [names.phone] } : {}),
    store: store ? { most: 28.55, mib: 27.75 } : false,
    sound: { out: long ? 1.6 : 1.05, peak: -1.5, music, cues },
  };
}

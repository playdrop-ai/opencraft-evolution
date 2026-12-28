/** Every clip the game can make: WAV, measurements and a picture. Runs in Node, no browser. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allIds, render, make } from "../../src/audio/render";
import { faults, measure, wav, type Report, type Sound } from "./measure";
import { sheet, spectrogram, type Picture } from "./picture";

export const groupOf = (id: string): string => ({ m: "material", t: "tool", c: "creature", i: "band", bed: "bed", l: "life", hall: "hall" } as Record<string, string>)[id.split(".")[0]] ?? "moment";
export interface Row { id: string; group: string; ms: number; slice: number; bytes: number; report: Report; faults: string[] }

export function clip(id: string): { row: Row; sound: Sound } {
  const from = performance.now(), c = render(id)!, ms = performance.now() - from;
  // The longest piece of work between two yields: what a page without workers would feel.
  let slice = 0; const m = make(id);
  if (m && "next" in m) for (;;) { const a = performance.now(), s = m.next(); slice = Math.max(slice, performance.now() - a); if (s.done) break; } else slice = ms;
  const sound: Sound = { rate: c.rate, channels: c.right ? [c.data, c.right] : [c.data], loop: c.loop }, report = measure(sound), group = groupOf(id);
  return { sound, row: { id, group, ms, slice, bytes: sound.channels.length * c.data.byteLength, report, faults: group === "hall" ? [] : faults(report, !!c.loop) } };
}
const n1 = (v: number) => v.toFixed(1).padStart(6);
export const HEAD = `${"id".padEnd(24)}    sec      I      S      M     TP     DC  start    end   seam  crest  cent |  sub  low  mid high  air | mono phone |    ms`;
export function line(r: Row): string {
  const p = r.report, b = p.bands;
  return `${r.id.padEnd(24)} ${n1(p.seconds)} ${n1(p.integrated)} ${n1(p.shortTerm)} ${n1(p.momentary)} ${n1(p.truePeak)} ${n1(Math.max(-99, p.dc))} ${n1(Math.max(-99, p.startEdge))} ${n1(Math.max(-99, p.endEdge))} ${p.seamJump === null ? "     -" : n1(p.seamJump)} ${n1(p.crest)} ${p.centroid.toFixed(0).padStart(5)} | ${[b.sub, b.low, b.mid, b.high, b.air].map((v) => v.toFixed(0).padStart(4)).join(" ")} | ${p.monoLoss.toFixed(1).padStart(4)} ${p.phoneLoss.toFixed(1).padStart(5)} | ${r.ms.toFixed(1).padStart(5)}${r.faults.length ? `   ! ${r.faults.join("; ")}` : ""}`;
}
export function clips(filter: RegExp, out: string, keep: boolean): Row[] {
  mkdirSync(join(out, "clips"), { recursive: true });
  for (const id of ["m.rock.dig.0", "bed.meadow", "i.pad.0"]) render(id);        // let the compiler warm up, so the times are fair
  const rows: Row[] = [], pictures = new Map<string, Picture[]>();
  for (const id of allIds().filter((i) => filter.test(i))) {
    const { row, sound } = clip(id); rows.push(row);
    if (keep) writeFileSync(join(out, "clips", `${id}.wav`), wav(sound));
    // One take of each material on the sheets; every picture is written on its own too.
    const pic = spectrogram(sound, `${id}  ${row.report.momentary.toFixed(0)}`, 230, 150);
    if (keep) writeFileSync(join(out, "clips", `${id}.png`), spectrogram(sound, `${id}  ${row.report.momentary.toFixed(1)} lufs`, 560, 280).png());
    if (row.group !== "material" || id.endsWith(".0")) pictures.set(row.group, [...(pictures.get(row.group) ?? []), pic]);
  }
  for (const [g, p] of pictures) writeFileSync(join(out, `sheet-${g}.png`), sheet(p, 7).png());
  console.log(HEAD); for (const r of rows) console.log(line(r));
  console.log("\ngroup       clips   loudest 0.4 s, LUFS     ms sum  ms max  longest slice     MB  faults");
  for (const g of [...new Set(rows.map((r) => r.group))]) {
    const k = rows.filter((r) => r.group === g), m = k.map((r) => r.report.momentary);
    console.log(`${g.padEnd(10)} ${String(k.length).padStart(6)}   ${n1(Math.min(...m))} to ${n1(Math.max(...m))}      ${k.reduce((a, r) => a + r.ms, 0).toFixed(0).padStart(6)}  ${Math.max(...k.map((r) => r.ms)).toFixed(0).padStart(6)}  ${Math.max(...k.map((r) => r.slice)).toFixed(1).padStart(13)}  ${(k.reduce((a, r) => a + r.bytes, 0) / 1e6).toFixed(2).padStart(5)}  ${k.filter((r) => r.faults.length).length}`);
  }
  console.log(`all        ${String(rows.length).padStart(6)}   ${" ".repeat(20)}  ${rows.reduce((a, r) => a + r.ms, 0).toFixed(0).padStart(6)}  ${" ".repeat(23)} ${(rows.reduce((a, r) => a + r.bytes, 0) / 1e6).toFixed(2).padStart(5)}  ${rows.filter((r) => r.faults.length).length}`);
  writeFileSync(join(out, "clips.json"), JSON.stringify(rows));
  return rows;
}

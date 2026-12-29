#!/usr/bin/env node
/** Compare a new recording with its edits before spending time on exports.
 * Read the actual simulated events and cast. The logs cannot check poses,
 * cuts or the compressed picture. Those still need a screening. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { edit } from "./films/horizon-edit.mjs";

const folders = process.argv.slice(2);
if (!folders.length) throw Error("Pass one or both of the horizon and horizon-phone recording folders");
const events = (rows, kind) => rows.filter(r => r.events.some(e => e.type === kind)).map(r => r.f);
let build;
for (const folder of folders) {
  const load = (name, file) => readFile(join(folder, "takes", name, file), "utf8");
  const card = async (name) => JSON.parse(await load(name, "take.json"));
  const [w, h] = (await card("chase")).size;
  const edits = (w > h ? ["wide", "youtube"] : ["phone", "short"]).map(edit);
  const byName = new Map();
  for (const [name, shot] of Object.entries(edits[0].shots)) {
    if (!shot.profiles) continue;
    const info = await card(name);
    build ??= info.print;
    assert.equal(info.print, build, name + " is from another game build");
    assert.deepEqual(info.size, [w, h], name + " has another picture size");
    const file = shot.players ? "log-Josh.jsonl" : "log.jsonl";
    const rows = (await load(name, file)).trim().split("\n").map(line => JSON.parse(line));
    assert.equal(rows.length, shot.frames, name + " is incomplete");
    byName.set(name, rows);
    const expected = Object.values(shot.profiles).sort();
    for (const row of rows) {
      const who = row.view.actors.filter(a => a.kind === "maker");
      const where = name + " frame " + row.f;
      assert.deepEqual(who.map(a => a.avatar?.playdrop).sort(), expected, where);
      for (const a of who) {
        assert.notEqual(a.action, "jump", where);
        if (name === "ride") assert.equal(a.action, "ride", where);
        if (name === "run" || name === "chase") assert.equal(a.action, "run", where);
      }
    }
  }

  // The two cameras must tell the same story across the cut to the last blow.
  const seen = byName.get("clash"), side = byName.get("duel");
  const hits = events(side, "hit");
  assert.equal(hits.length, 1);
  const [at] = hits;
  assert.deepEqual(events(seen, "hit"), hits);
  assert.deepEqual(events(side, "defeated"), hits);
  assert.deepEqual(seen[at].events, side[at].events);
  assert.ok(side.slice(at, at + 80).every(r => !r.view.drops.length), "loot overlaps the fall");
  const hit = side[at].events.find(e => e.type === "hit");
  const maker = side[at].view.actors.find(a => a.id === hit.striker);
  assert.equal(maker.action, "strike");
  assert.deepEqual(maker.contact, { x: hit.x, y: hit.y, z: hit.z });

  // Exclude background changes below the field. Each use of the hoe
  // should reach the next plant while the maker walks beside the row.
  const crop = byName.get("farm").flatMap(row => {
    const maker = row.view.actors.find(a => a.kind === "maker");
    return row.events.filter(e => e.type === "blockChanged" && e.by === maker.id)
      .map(e => [e.edit.x, e.edit.y, e.edit.z, maker.held, maker.action]);
  });
  assert.deepEqual(crop, [2, 1, 0, -1].map(z => [-1, 45, z, "iron_hoe", "place"]), "missed harvest");

  const vein = byName.get("vein");
  const marks = {
    vein: [...events(vein, "digProgress"), ...events(vein, "blockChanged")],
    dig: events(byName.get("dig"), "blockChanged"),
    duel: hits,
    lamp: events(byName.get("lamp"), "blockChanged").slice(0, 1),
  };
  for (const film of edits) for (const clip of film.cut) {
    if (!marks[clip.shot]) continue;
    const due = marks[clip.shot].filter(f => f >= clip.from && f < clip.from + clip.frames);
    assert.deepEqual(clip.impacts.map(k => k.at + clip.from), due, film.name + " " + clip.shot);
  }
  console.log(`${w}×${h} · ${byName.size} performances · cast, movement, two camera angles and impact frames verified`);
}

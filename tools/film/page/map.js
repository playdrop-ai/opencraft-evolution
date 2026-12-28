/** A map of the land around a place, seen from above, for planning camera paths. North (-z) is up, one block is `zoom` pixels. */
import { BLOCKS } from "../../../src/content/blocks.ts";
import { surfaceFor } from "../../../src/art/bible.ts";
import { stateId } from "../../../src/contract.ts";

export function drawMap(world, x0, z0, reach, zoom, marks) {
  const n = reach * 2 + 1, c = Object.assign(document.createElement("canvas"), { width: n * zoom, height: n * zoom }), g = c.getContext("2d"), px = (x) => (x - x0 + reach) * zoom, pz = (z) => (z - z0 + reach) * zoom;
  for (let z = z0 - reach; z <= z0 + reach; z++) for (let x = x0 - reach; x <= x0 + reach; x++) {
    if (!world.isLoaded(x, z)) continue;
    const y = world.top(x, z), def = BLOCKS[stateId(world.get(x, y, z))];
    g.fillStyle = def.shape === "liquid" ? "#2f7fb0" : surfaceFor(def.id, "top").tones[2]; g.fillRect(px(x), pz(z), zoom, zoom);
    // Lit from the north-west: a step up is bright, a step down dark.
    const slope = Math.max(-3, Math.min(3, y - world.top(x - 1, z - 1)));
    if (slope && world.isLoaded(x - 1, z - 1)) { g.fillStyle = slope > 0 ? `rgba(255,255,255,${slope * 0.13})` : `rgba(0,0,0,${-slope * 0.17})`; g.fillRect(px(x), pz(z), zoom, zoom); }
  }
  g.font = "bold 13px sans-serif"; g.textBaseline = "top";
  for (let v = Math.ceil((x0 - reach) / 16) * 16; v <= x0 + reach; v += 16) { g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(px(v), 0, 1, c.height); label(g, `x ${v}`, px(v) + 3, 2); }
  for (let v = Math.ceil((z0 - reach) / 16) * 16; v <= z0 + reach; v += 16) { g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(0, pz(v), c.width, 1); label(g, `z ${v}`, 2, pz(v) + 3); }
  for (let z = Math.ceil((z0 - reach) / 16) * 16; z <= z0 + reach; z += 16) for (let x = Math.ceil((x0 - reach) / 16) * 16; x <= x0 + reach; x += 16) if (world.isLoaded(x, z)) label(g, String(world.top(x, z)), px(x) + 3, pz(z) + 17, "#ffe9a8");
  for (const way of marks) {
    g.strokeStyle = way.color; g.lineWidth = 3; g.beginPath(); way.points.forEach(([x, , z], i) => (i ? g.lineTo(px(x), pz(z)) : g.moveTo(px(x), pz(z)))); g.stroke();
    way.points.forEach(([x, , z], i) => { if (i % way.every) return; g.fillStyle = way.color; g.beginPath(); g.arc(px(x), pz(z), 5, 0, 7); g.fill(); });
  }
  return c.toDataURL("image/png").split(",")[1];
}
function label(g, text, x, y, color = "#fff") { g.fillStyle = "rgba(0,0,0,.6)"; g.fillText(text, x + 1, y + 1); g.fillStyle = color; g.fillText(text, x, y); }

/** Pictures of bodies and coats lie whole on the card only for whoever stands close by in the look on screen. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STYLES, type ActorView, type StyleId } from "../../src/contract";
import { Forge } from "../../src/actors/mesh/forge";
import { Pictures } from "../../src/actors/pictures";
import { serve, someone } from "./people-kit";
import { stage, view } from "./stage-kit";

vi.setConfig({ testTimeout: 120_000 });
interface Bitmap { width: number; height: number; closed: boolean; close(): void }
let made: Bitmap[] = [], broken = false;
/** A browser that knows how large a picture is, which these files say in their first bytes. */
async function decode(from: Blob | Bitmap, how: { resizeWidth?: number; resizeHeight?: number } = {}): Promise<Bitmap> {
  if (broken) throw new Error("no memory");
  let width: number, height: number;
  if (from instanceof Blob) {
    const d = new DataView(await from.arrayBuffer()), kind = String.fromCharCode(...[12, 13, 14, 15].map((i) => d.getUint8(i)));
    if (d.getUint8(0) === 0x89) { width = d.getUint32(16); height = d.getUint32(20); }
    else if (kind === "VP8X") { width = 1 + d.getUint16(24, true); height = 1 + d.getUint16(27, true); }
    else if (kind === "VP8L") { const n = d.getUint32(21, true); width = 1 + (n & 16383); height = 1 + ((n >> 14) & 16383); }
    else { width = d.getUint16(26, true) & 16383; height = d.getUint16(28, true) & 16383; }
  } else { if (from.closed) throw new Error("closed"); ({ width, height } = from); }
  const b: Bitmap = { width: how.resizeWidth ?? width, height: how.resizeHeight ?? height, closed: false, close() { b.closed = true; } }; made.push(b);
  return b;
}
const settle = () => new Promise((r) => setTimeout(r, 15));
beforeEach(() => { serve(); made = []; broken = false; vi.stubGlobal("createImageBitmap", decode); vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {})); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
/** Megabytes of a picture on the card, with all its smaller copies. */
const mb = (t: THREE.Texture | null): number => { const i = t?.image as Bitmap | undefined; return i ? (i.width * i.height * 4 * 4) / 3 / 1e6 : 0; };
const me = someone("idle", { id: 1 }), friend = someone("walk", { id: 2, z: -4, avatar: { body: "second" } } as Partial<ActorView>), zombie = someone("walk", { id: 3, kind: "zombie", z: -6 });

describe("the pictures of the people", () => {
  it("take a fraction of the memory they took when all four looks lay there whole", async () => {
    const s = stage(); for (const id of STYLES) { s.add(id); await s.layer.people.ready(id); }
    const all = () => { let sum = 0; for (const [, m] of s.layer.people.wardrobe.all()) sum += mb(m.paint) + mb(m.surface); return sum; }, whole = () => [...s.layer.people.wardrobe.all()].filter(([, m]) => m.pictures.whole && !m.pictures.fixed).map(([b, m]) => `${b}${m.level}`).sort();
    let time = 1; const play = async (look: StyleId, frames: number, who: ActorView[]) => { for (let i = 0; i < frames; i++) { s.layer.update(look, view((time += 1 / 60), who)); if (i % 40 < 8) await settle(); } };
    await play("pixel", 20, [me, friend, zombie]); expect(whole()).toEqual([]); expect(all()).toBeLessThan(15);
    // One's own arms, and a friend and a zombie close by. Nobody sees a skeleton, and the other looks are not on screen.
    await play("real", 40, [me, friend, zombie]); expect(whole()).toEqual(["player5", "second5", "zombie5"]); expect(all()).toBeGreaterThan(80);
    await play("toon", 700, [me, zombie]); expect(whole()).toEqual(["player4", "zombie4"]); expect(all()).toBeLessThan(30);
    // Nothing is left behind: every bitmap that is still open belongs to a body, and no material shows a picture that is gone.
    expect(made.filter((b) => !b.closed).length).toBe([...s.layer.people.wardrobe.all()].reduce((n, [, m]) => n + (m.surface ? 2 : 1), 0));
    s.layer.dispose(); await settle(); expect(made.filter((b) => !b.closed)).toEqual([]);
  });
  it("stay as they are when a larger one cannot be opened, and the change is told before the old ones go", async () => {
    const blob = new Blob([new Uint8Array(await (await import("node:fs/promises")).readFile(new URL("../../src/actors/beasts/data/herd-paint.webp", import.meta.url)))]), p = await Pictures.of([{ blob, color: true }]), small = p.textures[0];
    expect((small.image as Bitmap).width).toBe(512); vi.spyOn(console, "error").mockImplementation(() => undefined);
    broken = true; await p.turn(true, () => { throw new Error("nothing changed"); }); expect(p.textures[0]).toBe(small); expect((small.image as Bitmap).closed).toBe(false);
    broken = false; await p.turn(false, () => undefined); const before = p.textures[0], now = before.image as Bitmap;
    await p.turn(true, () => expect([now.closed, (p.textures[0].image as Bitmap).width]).toEqual([false, 2048])); expect(now.closed).toBe(true);
    // What three may still hold on to is not sent again.
    expect(before.version).toBe(0);
  });
});

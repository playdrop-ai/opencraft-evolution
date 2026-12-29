/**
 * The player on the pack page: the body of the look that is on, in what they wear, turned a little toward the pointer. It
 * stands in a small scene of its own and is drawn by the game's renderer, only when something about it has changed.
 */
import * as THREE from "three/webgpu";
import type { ActorView, Avatar, StyleId, Worn } from "../../contract";
import { wornCode } from "../armor";
import type { Header } from "../draw/palette";
import { PosePalette } from "../draw/palette";
import { previewFactory, SUN } from "../draw/preview";
import { LEVEL, type Wardrobe } from "./cast";
import { Mover } from "./motion";
import { writeSkin, type Stand } from "./skin";
import { MAIL, Troupe } from "./troupe";

/** Draws a scene into the target and gives its pixels, top row first. Null while there are no graphics. */
export type Portrait = (scene: THREE.Scene, camera: THREE.Camera, target: THREE.RenderTarget) => Promise<Uint8Array | null>;
export interface Sitter { worn: Worn; held: string | null; offhand: string | null; lookX: number; lookY: number; avatar?: Avatar }

/** Rows of a picture that is read back are whole only if the width is a multiple of 64. The shape is that of the space on the page. */
const W = 256, H = 484, SPAN = 2.02, MIDDLE = 0.93, LENS = 20;
const BARE: readonly string[] = [], WHITE = [1, 1, 1] as const;

interface Stage { style: StyleId; scene: THREE.Scene; troupe: Troupe; palette: PosePalette }

export class Mirror {
  private stage: Stage | null = null;
  private readonly target = new THREE.RenderTarget(W, H, { samples: 4 });
  private readonly camera = new THREE.PerspectiveCamera(LENS, W / H, 0.1, 40);
  private readonly head: Header = { tint: 0.5, hurt: 0, cell: 0.03, flutter: 0.04, light: new THREE.Vector4(1, 0, 0, 0), dye: WHITE, glow: 1, stand: 1, phase: 0, lamp: new THREE.Vector4(0, 0, 0, 0) };
  /** What is painted, whether something is being painted, and what the page wanted last: painting takes a moment, and the page does not ask twice. */
  private said = ""; private busy = false; private asked: [HTMLCanvasElement, StyleId, Sitter] | null = null;
  /** The last picture, and for which look it was painted. */
  private picture: { style: StyleId; image: ImageData } | null = null;
  constructor(private readonly wardrobe: Wardrobe, private readonly portrait: Portrait) {
    const far = SPAN / 2 / Math.tan((LENS / 2) * (Math.PI / 180)); this.camera.position.set(0, MIDDLE + 0.12, far); this.camera.lookAt(0, MIDDLE, 0); this.camera.updateMatrixWorld();
  }

  /** Shows the figure on a canvas. False as long as there is no picture of this look yet. */
  show(canvas: HTMLCanvasElement, style: StyleId, sitter: Sitter): boolean {
    const part = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 6) / 6, x = part(sitter.lookX), y = part(sitter.lookY), body = this.wardrobe.forLook("maker", sitter.avatar, LEVEL[style]), said = [style, body, x, y, ...sitter.worn].join("|");
    this.asked = [canvas, style, sitter];
    if (said !== this.said && !this.busy) {
      this.busy = true;
      const after = (wait: number) => { this.busy = false; setTimeout(() => { if (this.asked?.[0].isConnected) this.show(...this.asked); }, wait); };
      // Without a body or graphics there is nothing to paint yet: it looks again a little later, not at once.
      this.paint(style, { ...sitter, lookX: x, lookY: y }).then((done) => { if (done) this.said = said; after(done ? 0 : 300); }, (e) => { console.error("the figure in the pack failed", e); this.said = said; this.busy = false; });
    }
    if (this.picture?.style !== style) return false;
    if (canvas.width !== W) { canvas.width = W; canvas.height = H; canvas.dataset.drawn = ""; canvas.style.imageRendering = "auto"; }
    if (canvas.dataset.drawn !== this.said) { canvas.getContext("2d")!.putImageData(this.picture.image, 0, 0); canvas.dataset.drawn = this.said; }
    return true;
  }
  /** The graphics are new: what was built for the old ones is of no use. */
  renew(): void { this.stage?.troupe.dispose(); this.stage?.palette.dispose(); this.stage = null; this.said = ""; }
  dispose(): void { this.asked = null; this.renew(); this.target.dispose(); this.picture = null; }

  private async paint(style: StyleId, sitter: Sitter): Promise<boolean> {
    const body = this.wardrobe.forLook("maker", sitter.avatar, LEVEL[style]), model = this.wardrobe.best(body, LEVEL[style]), { moves } = this.wardrobe;
    if (!model || !moves || model.level !== LEVEL[style]) return false;
    if (this.stage?.style !== style) { this.renew(); this.stage = this.build(style); }
    const { scene, troupe, palette } = this.stage!, yaw = Math.PI + sitter.lookX * 0.6, stand: Stand = { x: 0, y: 0, z: 0, yaw: yaw - Math.PI, zoom: 1 };
    const a: ActorView = { id: 1, kind: "maker", x: 0, y: 0, z: 0, yaw, pitch: sitter.lookY * 0.5, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 1, stride: 0, held: null, hurt: 0 };
    const mover = new Mover(moves, model, null, 1); for (let i = 0; i < 12; i++) mover.step(a, 1 / 12);
    troupe.dress(body, model); troupe.begin(); palette.begin();
    const row = palette.take(model.bones.length), code = wornCode(sitter.worn.some(Boolean) ? sitter.worn : (BARE as unknown as Worn));
    palette.header(row, this.head); palette.wear(row, code); palette.skin(row, model.bones.length, { m: new Float32Array(model.bones.length * 12), ready: false }, (out, from) => writeSkin(out, from, model, mover, stand));
    troupe.add(body, "near", row); if (code) troupe.add(body, MAIL.near, row);
    palette.end(); troupe.show();
    const data = await this.portrait(scene, this.camera, this.target);
    if (!data) return false;
    const image = new ImageData(W, H); image.data.set(data.subarray(0, W * H * 4)); this.picture = { style, image };
    return true;
  }
  private build(style: StyleId): Stage {
    const scene = new THREE.Scene(), root = new THREE.Group(), palette = new PosePalette(); scene.add(root);
    if (style === "real") { const sun = new THREE.DirectionalLight("#fff0d6", 2.8), back = new THREE.DirectionalLight("#cfe0ff", 1.4); sun.position.copy(SUN).multiplyScalar(20); back.position.set(-8, 6, -9); scene.add(sun, sun.target, back, back.target, new THREE.HemisphereLight("#dbe7ff", "#8a7a68", 1.7)); }
    return { style, scene, palette, troupe: new Troupe(style, previewFactory(style, { value: 0 }), root, palette, {}) };
  }
}

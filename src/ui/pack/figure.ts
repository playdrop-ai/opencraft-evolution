/**
 * The player on the pack page, seen from the front. The game hands in a live body through `UiHost.figure`; until it does, or
 * where it cannot, this flat one stands there: drawn here on 18 by 34 dots, in the clothes and the armor that are worn.
 */
import { itemDef } from "../../content/items";
import type { FigureView } from "../model";

const W = 18, H = 34;
const SKIN = "#7d4a30", SKIN_2 = "#673b26", HAIR = "#1f1a1a", HAIR_2 = "#2d2626", SHIRT = "#c98a2b", SHIRT_2 = "#a86f20", BELT = "#3a2c24", TROUSERS = "#4d5058", TROUSERS_2 = "#41444c", SHOES = "#5b3a22";
/** Light, middle and dark of what a piece is made of. */
const METAL: Record<string, readonly [string, string, string]> = {
  leather: ["#b8713f", "#99572e", "#6f3d20"], iron: ["#f0f1f1", "#cfd1d2", "#8f9396"], gold: ["#ffe97a", "#f0c234", "#b3831c"], diamond: ["#a6f5ee", "#56d6cd", "#2b938d"],
};

export function drawFigure(canvas: HTMLCanvasElement, look: FigureView): void {
  const g = canvas.getContext("2d");
  if (!g) return;
  if (canvas.width !== W) { canvas.width = W; canvas.height = H; canvas.style.imageRendering = ""; }
  g.clearRect(0, 0, W, H);
  const box = (c: string, x: number, y: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const metal = (i: number) => METAL[itemDef(look.worn[i] ?? "")?.armor?.made ?? ""];
  const ox = 1, oy = 1, [head, chest, legs, feet] = [metal(0), metal(1), metal(2), metal(3)];
  // Legs, then the body with both arms, then the head: 4, 4 and 8 dots wide, as every body in this game.
  box(TROUSERS, ox + 4, oy + 20, 4, 12); box(TROUSERS_2, ox + 8, oy + 20, 4, 12); box(SHOES, ox + 4, oy + 30, 8, 2);
  box(SHIRT, ox + 4, oy + 8, 8, 12); box(SHIRT_2, ox + 4, oy + 17, 8, 2); box(BELT, ox + 4, oy + 19, 8, 1); box(SKIN_2, ox + 6, oy + 8, 4, 1);
  for (const x of [0, 12]) { box(SHIRT, ox + x, oy + 8, 4, 5); box(SHIRT_2, ox + x, oy + 12, 4, 1); box(x ? SKIN_2 : SKIN, ox + x, oy + 13, 4, 7); }
  box(SKIN, ox + 4, oy, 8, 8); box(HAIR, ox + 4, oy, 8, 2); box(HAIR_2, ox + 5, oy, 3, 1); box(HAIR, ox + 4, oy + 2, 1, 2); box(HAIR, ox + 11, oy + 2, 1, 2); box(SKIN_2, ox + 6, oy + 6, 4, 1);
  // The eyes go to the side where the pointer is. They are one dot high, so there is no up and down for them.
  const ex = Math.round(Math.max(-1, Math.min(1, look.lookX)));
  for (const x of [5, 9]) { box("#f4f1ea", ox + x, oy + 4, 2, 1); box("#2a2c3a", ox + x + (ex > 0 ? 1 : ex < 0 ? 0 : x === 5 ? 1 : 0), oy + 4, 1, 1); }
  if (legs) { box(legs[1], ox + 4, oy + 19, 4, 9); box(legs[2], ox + 8, oy + 19, 4, 9); box(legs[0], ox + 4, oy + 19, 8, 1); box(legs[2], ox + 4, oy + 24, 8, 1); }
  if (feet) { box(feet[1], ox + 4, oy + 28, 4, 4); box(feet[2], ox + 8, oy + 28, 4, 4); box(feet[0], ox + 4, oy + 28, 8, 1); }
  if (chest) {
    box(chest[1], ox + 4, oy + 8, 8, 10); box(chest[0], ox + 4, oy + 8, 2, 2); box(chest[0], ox + 10, oy + 8, 2, 2); box(chest[2], ox + 6, oy + 8, 4, 1); box(chest[2], ox + 4, oy + 17, 8, 1); box(chest[0], ox + 5, oy + 11, 6, 1); box(chest[2], ox + 7, oy + 12, 2, 5);
    for (const x of [0, 12]) { box(chest[1], ox + x, oy + 7, 4, 5); box(chest[0], ox + x, oy + 7, 4, 1); box(chest[2], ox + x, oy + 11, 4, 1); }
  }
  if (head) { box(head[1], ox + 3, oy - 1, 10, 4); box(head[0], ox + 3, oy - 1, 10, 1); box(head[1], ox + 3, oy + 3, 2, 4); box(head[1], ox + 11, oy + 3, 2, 4); box(head[2], ox + 3, oy + 2, 10, 1); }
}

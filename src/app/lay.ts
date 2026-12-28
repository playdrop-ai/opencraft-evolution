/**
 * The switch beside the jump button of a phone. While it is lit, a finger that holds still lays a row of blocks instead of
 * digging. A mouse and a controller have a button of their own for that. It is there only with something in hand that is
 * laid in rows, so a pick in hand always digs.
 */
import { blockDef, type Shape } from "../content/blocks";
import { placedBlock } from "../content/items";
import { h, svg } from "../ui/dom";
import { onLanguage, t } from "../ui";
import "./lay.css";

/** The same as in src/sim/laying.ts. A test compares the two. */
const IN_ROWS: ReadonlySet<Shape> = new Set<Shape>(["cube", "half", "stair", "pane", "rail", "wall", "plant", "crop", "ladder", "layer"]);
const ONE_OF: ReadonlySet<string> = new Set(["crafting_table", "furnace", "powder_keg", "jack_o_lantern"]);
export function laysRows(item: string | null | undefined): boolean {
  const { shape, key } = blockDef(item ? placedBlock(item) : 0);
  return key !== "air" && IN_ROWS.has(shape) && !ONE_OF.has(key);
}

/** Three blocks in a line, the last still open. */
const picture = () => svg("svg", { viewBox: "0 0 30 24", width: 30, height: 24, "aria-hidden": "true" },
  svg("path", { d: "M2.500 7.500h8v8h-8ZM11 7.500h8v8h-8Z", class: "set" }), svg("path", { d: "M19.500 7.500h8v8h-8Z", class: "next" })) as unknown as Node;

export class LaySwitch {
  readonly el = h("button", { class: "oc-thumb lay", type: "button", tabindex: "-1", "aria-pressed": "false" }, picture());
  private on = false; private shown = false;

  /** `told` is called each time it is switched on, to say what holding does now. */
  constructor(private readonly hub: { laying: boolean }, private readonly told: () => void) {
    // Not a click: browsers make none for a second finger while the first one walks.
    this.el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.set(!this.on); if (this.on) this.told(); });
    this.el.hidden = true;
    const name = () => this.el.setAttribute("aria-label", t("lay.name"));
    onLanguage(name); name();
  }
  /** Once a frame, with what is in hand. */
  update(item: string | null | undefined): void {
    const shown = laysRows(item);
    if (shown !== this.shown) { this.shown = shown; this.el.hidden = !shown; }
    this.hub.laying = shown && this.on;
  }
  /** A world begins with a finger that digs. */
  reset(): void { this.set(false); }
  private set(on: boolean): void { this.on = on; this.el.classList.toggle("is-on", on); this.el.setAttribute("aria-pressed", String(on)); this.hub.laying = on && this.shown; }
}

/** Tiny element builder. Text always goes through textContent, so names from friends can never become markup. */
type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; on?: Partial<Record<string, (e: any) => void>> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = String(value);
    else if (key === "on") for (const [type, fn] of Object.entries(value as object)) el.addEventListener(type, fn as EventListener);
    else if (key === "style") el.setAttribute("style", String(value));
    else if (key in el && typeof value !== "string") (el as any)[key] = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) el.append(child instanceof Node ? child : String(child));
  return el;
}

const NS = "http://www.w3.org/2000/svg";
export function svg(tag: string, attrs: Record<string, string | number>, ...children: SVGElement[]): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/** Writes only when the value changed. The HUD runs every frame, and layout work must stay near zero. */
export class Text {
  private last: string | null = null;
  constructor(readonly el: HTMLElement | SVGElement) {}
  set(value: string): void { if (value !== this.last) { this.last = value; this.el.textContent = value; } }
}
export function flag(el: Element, name: string, on: boolean): void { if (el.classList.contains(name) !== on) el.classList.toggle(name, on); }
export function data(el: HTMLElement, name: string, value: string): void { if (el.dataset[name] !== value) el.dataset[name] = value; }

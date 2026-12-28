const SPEED = 900;               // CSS px per second at full tilt

/** The list that the right stick moves: the one around the focus if it has more to show, else the largest on the page. */
export function scrollPage(root: HTMLElement, amount: number, dt: number): void {
  const long = (el: Element | null | undefined): el is HTMLElement => !!el && el.scrollHeight > el.clientHeight + 1;
  const at = root.ownerDocument.activeElement, near = at && root.contains(at) ? at.closest(".oc-scroll") : null;
  const list = long(near) ? near : [...root.querySelectorAll<HTMLElement>(".oc-stage .oc-scroll")].filter(long).sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0];
  if (list) list.scrollTop += amount * SPEED * Math.min(dt, 0.1);
}

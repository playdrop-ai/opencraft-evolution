/** Synchronous painting for tools and previews. The game loads only the worker queue. */
import type { StyleId } from "../contract";
import { renderIcon } from "./icons-paint";
import { IconQueue } from "./icons-queue";

export * from "./icons-queue";

export class IconStudio extends IconQueue {
  /** The picture, painted on the spot when it has to be. */
  now(key: string, style: StyleId): string {
    const have = this.ready(key, style);
    if (have !== undefined) return have;
    const url = this.address(renderIcon(key, style, this.size));
    this.store(`${style}/${key}`, url);
    return url;
  }
}

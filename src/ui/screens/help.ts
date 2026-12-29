import type { Action, Device } from "../../input/actions";
import { PAD_DOUBLE } from "../../input/gamepad";
import { keyLabel, padLabel, promptFor } from "../../input/prompts";
import { h } from "../dom";
import { icon } from "../icons";
import { t, type TextKey } from "../text";
import type { Page, UiContext } from "./screen";

/** One sheet for each device. The one in the player's hands comes first. */
export class HelpPage implements Page {
  readonly el = h("div", { class: "oc-help oc-scroll", tabindex: "0", "data-first": "" });
  constructor(private readonly ui: UiContext) {}

  render(): void {
    const { keys, pad, device } = this.ui.hub, cap = (text: string) => h("span", { class: "oc-cap" }, text);
    const row = (label: string, caps: (string | HTMLElement)[]) => h("li", null, h("span", { class: "caps" }, caps.map((c) => (typeof c === "string" ? cap(c) : c))), h("span", null, label));
    const key = (action: Action) => [...new Set(keys.codesFor(action).map(keyLabel))];
    const acts = (list: Action[]) => list.flatMap((a) => {
      if (a !== "rest" || !this.ui.crew || keys.actionFor("KeyT") !== "rest") return [row(t(`act.${a}` as TextKey), key(a))];
      const other = keys.codesFor(a).filter((code) => code !== "KeyT").map(keyLabel);
      return [row(t("friends.signals"), [keyLabel("KeyT")]), ...(other.length ? [row(t("act.rest"), other)] : [])];
    });
    const first = (a: Action) => keys.codesFor(a).filter((c) => !c.startsWith("Mouse")).map(keyLabel)[0] ?? "";
    const sheets: Record<Device, HTMLElement> = {
      keyboard: this.sheet("help.keyboard", [
        row(t("act.walk"), (["forward", "left", "back", "right"] as Action[]).map((a) => key(a)[0])), row(t("act.look"), [t("help.pointer")]),
        ...acts(["dig", "place", "match", "jump", "sprint", "crouch"]), row(t("act.bar"), ["1–9"]),
        ...acts(["pack", "book", "eat", "drop", "offhand", "rest", "goal", "map", "looks", "camera", "fly", "pause"]), row(t("looks.title"), ["F1–F4"]),
      ], [t("help.double", { jump: first("jump"), forward: first("forward") }), t("help.trackpad", { dig: first("dig"), place: first("place") })], [
        row(t("pack.take"), [t("help.click")]), row(t("pack.half"), [t("help.click2")]), row(t("pack.send"), [t("help.shiftClick")]), row(t("pack.gather"), [t("help.doubleClick")]), row(t("pack.spread"), [t("help.drag")]),
        row(t("pack.toBar"), ["1–9"]), row(t("pack.throw"), key("drop")),
      ]),
      touch: this.sheet("help.touch", (["walk", "look", "place", "dig", "match", "jump", "pack", "send", "goal", "camera"] as const).map((k) =>
        row(t(`help.t.${k}`), [h("span", { class: "oc-round" }, icon(({ walk: "arrow", look: "eye", place: "place", dig: "dig", match: "hand", jump: "jump", pack: "dots", send: "right", goal: "help", camera: "gear" } as const)[k]))]))),
      pad: this.sheet("help.pad", [
        row(t("act.walk"), [t("help.p.walk")]), row(t("act.look"), [t("help.p.look")]),
        ...(["dig", "place", "match", "jump", "crouch", "pack", "book", "drop", "map", "goal", "sprint", "camera"] as const)
          .map((a) => row(a === "goal" && this.ui.crew ? t("friends.signals") : t(`act.${a}`), [promptFor(a, "pad", keys, pad.family)])),
        row(t("act.fly"), [padLabel(0, pad.family), "×2"]),
        row(t("act.bar"), [padLabel(4, pad.family), padLabel(5, pad.family)]), row(t("looks.title"), [t("help.p.looks")]),
        ...PAD_DOUBLE.map(([, , long]) => row(t(`act.${long}` as TextKey), [promptFor(long, "pad", keys, pad.family)])),
      ], [t("help.p.rows", { place: padLabel(6, pad.family) })], ([["take", 0], ["back", 1], ["half", 2], ["send", 3], ["throw", 6]] as const).map(([k, b]) => row(t(`pack.${k}`), [padLabel(b, pad.family)]))),
    };
    const order: Device[] = [device, ...(["keyboard", "touch", "pad"] as Device[]).filter((d) => d !== device)];
    this.el.replaceChildren(...order.map((d) => sheets[d]));
  }

  /** `inside` is what the same buttons mean while the pack is open. */
  private sheet(title: TextKey, rows: HTMLElement[], notes: string[] = [], inside: HTMLElement[] = []): HTMLElement {
    return h("section", null, h("h3", null, t(title)), h("ul", null, rows), notes.map((n) => h("p", { class: "oc-muted" }, n)), inside.length ? h("h4", null, t("help.inPack")) : null, inside.length ? h("ul", null, inside) : null);
  }
}

/** Sentences that are put together from what the game knows. Pure, so the tests can hold every one of them. */
import type { ShareResult } from "../platform";
import type { GameMode, SaveView } from "./model";
import { t, tMaybe, type TextKey } from "./text";

/** A seed starts an independent world. Only a room invite lets a friend join this build. */
export function shareWords(done: Exclude<ShareResult, "cancelled">, seed?: number): string {
  if (seed !== undefined) {
    if (done === "failed") return t("worlds.seedFailed", { seed });
    return t(done === "copied" ? "worlds.seedCopied" : "worlds.seedShared");
  }
  return t(done === "copied" ? "friends.copied" : done === "shared" ? "friends.shared" : "friends.shareFailed");
}

/** How long ago something was, in the player's words. */
export function ago(at: number, now = Date.now()): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  return min < 1 ? t("ago.now") : min < 60 ? t("ago.min", { n: min }) : min < 60 * 36 ? t("ago.hour", { n: Math.round(min / 60) }) : t("ago.day", { n: Math.round(min / 1440) });
}
export const worldNote = (w: { mode: GameMode; day: number }): string => (w.mode === "workshop" ? t("worlds.meta.workshop") : t("worlds.meta.journey", { day: w.day }));

export interface SaveWords { icon: string; short: string; note: string; tone: "good" | "calm" | "bad" }
/** What may honestly be said about the save. "Saved" stands for the player's PlayDrop save and for nothing else. */
export function saveWords(s: SaveView, now = Date.now()): SaveWords {
  const short = t(`save.${s.state}` as TextKey), more = s.unread && s.state !== "newer" ? ` ${t("save.unread.note")}` : "";
  const say = (icon: string, tone: SaveWords["tone"], note: string): SaveWords => ({ icon, short, tone: more && tone === "good" ? "calm" : tone, note: note + more });
  switch (s.state) {
    case "saved": return say("cloud", "good", s.savedAt === null ? `${short}.` : t("save.saved.note", { ago: ago(s.savedAt, now) }));
    case "loading": return say("cloud", "calm", `${short}.`);
    // While somebody plays there is always a newest step on its way, so the last kept moment is what counts.
    case "waiting": case "saving": return s.savedAt === null ? say("cloud", "calm", t("save.waiting.note"))
      : { ...say("cloud", "calm", t("save.waiting.since", { ago: ago(s.savedAt, now) })), short: t("save.saved.note", { ago: ago(s.savedAt, now) }).replace(/\.$/, "") };
    case "device": return say("device", "calm", t("save.device.note"));
    case "offline": return say("cloudOff", "calm", t("save.offline.note"));
    case "full": return say("warn", "bad", t("save.full.note", { names: s.held.join(", ") }));
    case "newer": return say("warn", "bad", t("save.newer.note"));
    default: return say("warn", "bad", t("save.none.note"));
  }
}

/** What the Shelf calls a maker, or nothing before the first lamp burns. */
export const makerTitle = (id: string | null | undefined): string => (id ? tMaybe(`maker.${id}`, "") : "");

/** A name to start from, so that nobody has to type one. Never one that is taken while a free one is left. */
export function suggestName(taken: readonly string[], random = Math.random): string {
  const all = t("worlds.names").split("|"), free = all.filter((n) => !taken.includes(n)), from = free.length ? free : all;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

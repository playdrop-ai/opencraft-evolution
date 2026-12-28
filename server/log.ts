/**
 * What somebody reads at three in the morning. One line for each thing that happened, in words and key=value pairs:
 *   [world] warn save_failed room=xKf3mQ9aB world=5f2c91 tries=3 for=24s why="MongoNetworkError: connection closed"
 *
 * No line names a person or opens a door. Accounts, players' names and world codes stay out, also when they hide in the
 * text of an error. `world` is worldMark(code): a code somebody reports leads to its lines, but a line does not lead to the
 * code. What goes wrong again and again is written once a minute, with the number of times it was left out.
 */
export type Level = "info" | "warn" | "error";
export type Facts = Record<string, string | number | boolean | undefined>;

const QUIET_MS = 60_000, MOST_KEYS = 300;
const recent = new Map<string, { until: number; more: number }>();

/** Where lines go. Tests put their own function here. */
export const out = { write: (level: Level, line: string): void => { if (level === "info") console.log(line); else console.error(line); }, now: Date.now as () => number };

/** A short name for a world. Its code would let anybody in; tens of thousands of codes share each of these. */
export function worldMark(code: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 0x01000193);
  return (h >>> 8).toString(16).padStart(6, "0");
}
/** Takes out whatever could be an account, a name, a code or an address with a password in it. */
const clean = (text: string): string => text.replace(/[a-z+]+:\/\/\S+/gi, "(address)").replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "(..)").replace(/\b\d{5,}\b/g, "(..)").replace(/\b[A-Z2-9]{4}-?[A-Z2-9]{4}\b/g, "(..)").replace(/[\s\p{C}]+/gu, " ").trim();
/** An error in one line. With `where`, the first places in the code it came through follow. */
export function reason(e: unknown, where = false): string {
  if (!(e instanceof Error)) return clean(String(e)).slice(0, 200);
  const { code } = e as { code?: unknown }, places = where ? (e.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 5).map((l) => l.trim().replace(/\(?(?:file:\/\/)?\/\S*\/([^/\s)]+)\)?/, "$1").replace(/^at /, "")) : [];
  return `${e.name}${typeof code === "number" || typeof code === "string" ? ` ${code}` : ""}: ${clean(e.message).slice(0, 200)}${places.length ? ` at ${places.join(" < ")}` : ""}`;
}

export function note(level: Level, event: string, facts: Facts = {}): void {
  const now = out.now(), key = `${event} ${facts.room ?? ""} ${String(facts.why ?? "").replace(/\d+/g, "#")}`, old = recent.get(key);
  if (old && now < old.until) { old.more++; return; }
  if (recent.size >= MOST_KEYS) for (const [k, r] of recent) if (now >= r.until || recent.size >= MOST_KEYS) recent.delete(k);
  recent.set(key, { until: now + QUIET_MS, more: 0 });
  const said = Object.entries(old?.more ? { ...facts, left_out: old.more } : facts).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${typeof v === "string" && /[\s"=]/.test(v) ? JSON.stringify(v) : v}`);
  out.write(level, ["[world]", level, event, ...said].join(" "));
}

/** Keeps the document under its limit without ever pushing out anything the cloud already holds. */
import { GENERATOR_VERSION } from "../../world";
import { docSize, lacks, utf8Size, worldSize, type SaveDoc } from "./doc";

export interface Fitted {
  doc: SaveDoc;
  bytes: number;
  /** Worlds whose newest version does not fit. The cloud keeps their last good version, this device keeps the new one. */
  held: string[];
}

/**
 * Starts from what is stored and lets newer versions in while there is room, `first` before the others, then playable worlds
 * before archives and the most recently played within each group. One world that grew too large therefore never stops the rest from being saved.
 */
export function fit(wanted: SaveDoc, stored: SaveDoc | null, limit: number, first: string | null): Fitted {
  const doc: SaveDoc = { ...wanted, worlds: {}, unread: {} }, held: string[] = [];
  for (const id of Object.keys(wanted.worlds)) { const old = stored?.worlds[id]; if (old) doc.worlds[id] = old; }
  for (const id of Object.keys(wanted.unread)) if (stored && id in stored.unread) doc.unread[id] = wanted.unread[id];
  let bytes = docSize(doc);
  const priority = (id: string) => id === first ? 2 : Number(wanted.worlds[id].gen === GENERATOR_VERSION);
  const order = Object.keys(wanted.worlds).sort((a, b) => priority(b) - priority(a) || wanted.worlds[b].at - wanted.worlds[a].at);
  for (const id of order) {
    const old = doc.worlds[id];
    let next = wanted.worlds[id];
    if (!lacks(old, next)) continue;
    const room = limit - bytes + (old ? worldSize(id, old) : 0);
    // What nobody can read is the first thing to go. This device keeps it.
    if (worldSize(id, next) > room && next.broken) { const { broken: _left, ...rest } = next; next = rest; }
    if (worldSize(id, next) > room) { held.push(id); continue; }
    bytes += worldSize(id, next) - (old ? worldSize(id, old) : 0);
    doc.worlds[id] = next;
  }
  // Worlds nobody can read and the cloud has never seen come last.
  for (const id of Object.keys(wanted.unread)) if (!(id in doc.unread)) {
    const more = utf8Size(JSON.stringify({ [id]: wanted.unread[id] })) - 1;
    if (bytes + more > limit) { held.push(id); continue; }
    bytes += more; doc.unread[id] = wanted.unread[id];
  }
  return { doc, bytes, held };
}

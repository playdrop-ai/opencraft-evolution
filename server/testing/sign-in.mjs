/**
 * Stands in for PlayDrop's sign-in on this machine, for server/dev.mjs and for the tests. It returns the very shape the
 * host puts into `client.auth`, so a room that expects something else fails here first.
 *   dev:<name>@<id>     somebody who came by themselves
 *   party:<name>@<id>   leader of a party launch
 *   party:<name>@<id>:<room>:<leader>  guest with a reserved seat, without the leader flag
 */
export function signIn(token) {
  const m = /^(dev|party):([^@]{1,24})@([\w-]{1,40})(?::([\w-]{1,80}):([1-9]\d{0,14}))?$/.exec(String(token ?? ""));
  if (!m || (m[4] && m[1] !== "party")) throw new Error("authentication_required");
  // Every answer names a play session of its own. Colyseus uses it for the seat as well, and two pages never share one.
  return {
    userId: numberFor(m[3]), username: m[2], selectedProfileAssetRef: null, avatarUrl: null, sessionId: crypto.randomUUID(), appId: 1, appVersionId: 0,
    appRole: "PLAYER", isTestPlayer: false, testSlot: null, assetOwnerGrant: null, socialGrant: m[4] ? `local-room:${m[4]}:${m[5]}` : "local", ...(m[1] === "party" && !m[4] ? { partyPlay: true } : {}),
  };
}
/** Accounts are numbers on PlayDrop. Words are easier to read in a test, so each stands for one number, always the same. */
export function numberFor(id) {
  if (/^[1-9]\d{0,14}$/.test(id)) return Number(id);
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return 1e9 + (h >>> 0);
}

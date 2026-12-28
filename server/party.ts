import { playdrop, type PartyReader } from "@playdrop/server";
import { accountOf, type PlayDropPlayer } from "./player";

type Decision = { leader: string } | "absent" | "waiting" | "other_room" | "unavailable";

/**
 * PlayDrop gives each invited guest a reserved seat with empty join options. The optional
 * partyPlay hint can be absent on guests, and says nothing about this particular room.
 * The SDK's response is scoped to the signed-in player and game version. Only a participant
 * in a current, accepted launch sees its destination. Never accept a client-supplied roster.
 */
export async function partySeat(player: PlayDropPlayer, roomId: string, read: PartyReader = (p) => playdrop.social.getParty(p)): Promise<Decision> {
  const deadline = Date.now() + 3000;
  let pending: Decision = "waiting";
  // The first socket can arrive while the host is still publishing the destination.
  for (const delay of [0, 160, 400]) {
    if (delay) {
      if (Date.now() + delay >= deadline) return "unavailable";
      await new Promise<void>((done) => setTimeout(done, delay));
    }
    const left = deadline - Date.now();
    if (left <= 0) return "unavailable";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const party = await Promise.race([read(player), new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), left); })]);
      if (party === undefined) return "unavailable";
      if (!party || !party.members.some((m) => m.userId === player.userId)) return "absent";
      const launch = party.launch;
      if (!launch || (launch.status !== "joining" && launch.status !== "ready")) return "absent";
      if (launch.roomId) {
        if (launch.roomId !== roomId) return "other_room";
        const leader = accountOf(party.members.find((m) => m.userId === party.leaderUserId));
        return leader ? { leader } : "absent";
      }
      pending = "waiting";
    } catch {
      pending = "unavailable";
    } finally { clearTimeout(timer); }
  }
  return pending;
}

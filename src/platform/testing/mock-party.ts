/**
 * PlayDrop's parties and seats as the public guide to online parties describes them, shared by every pretend host that
 * plays with them:
 *
 *   - The first news holds the party as it is. After that there is one for every change, and its `revision` grows.
 *   - The game is started for the party as soon as the first invited friend has joined it. Then the news has a `launch`.
 *   - PlayDrop holds a seat for each member, in the one room the party meets in. That is the room its leader stands in: the
 *     one the leader's next `join` opens, or the one the leader was in already when the game was started.
 *   - The first `join` of a member uses the seat up, whatever that join asks for. It waits until there is such a room.
 *     Whoever stands in that room already has no seat, because they need none.
 *   - Being in the party does not mean being in the room.
 *   - A leader who opens a room while the party is started once more has opened it for the newest start, whether or not
 *     the page still wants it.
 *
 * What the guide leaves open, or what older hosts do differently, can be switched below.
 *
 * `OneRoom` is what the SDK in each page adds to that: a page is in one room of a name at a time.
 */
import type { SdkParty } from "../sdk";

export type PartyState = "invited" | "inParty" | "joining" | "inGame" | "disconnected";
interface Party { partyId: string; leader: number; revision: number; people: [number, PartyState][]; seats: number[]; launch: { revision: number; status: "joining" | "ready"; roomId?: string } | null }

export class MockParties {
  private now: Party | null = null;
  private readonly listeners = new Set<() => void>();
  private made = 0; private launches = 0;
  /** The room each player stands in, as far as the pages of this host have told. */
  private readonly where = new Map<number, string>();
  /** A host that also tells who has been invited. Older ones do not. */
  names = true;
  /** News that say when the party has its room, and which. Without them a start is "joining" for as long as it stands. */
  tells = true;
  /** Whoever has been seated once and is not in the party's room gets another seat there with every join. By the guide, later joins go their own way. */
  seatsAgain = false;
  /** Remembers the room a page was in. The next plain join gets that very place back, whatever world it asks for, until the page has said goodbye to the room. */
  returns = false;
  private readonly places = new Map<number, { room: MockRoom; scope: string }>();

  watch(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private change(work: (p: Party) => void): void { if (!this.now) return; work(this.now); this.now.revision++; for (const f of [...this.listeners]) f(); }
  private set(p: Party, id: number, state: PartyState): void { p.people = [...p.people.filter(([who]) => who !== id), [id, state]]; }

  /** Opens a party. One that exists already is used again. */
  open(leader: number): void {
    if (this.now) return;
    this.now = { partyId: `party-${++this.made}`, leader, revision: 0, people: [], seats: [], launch: null };
    this.change((p) => this.set(p, leader, "inParty"));
  }
  invite(id: number): void { this.change((p) => this.set(p, id, "invited")); }
  /** The first friend starts the game unless the leader has already closed the waiting card. */
  accept(id: number, start = true): void {
    this.change((p) => { this.set(p, id, p.launch ? "joining" : "inParty"); if (p.launch) p.seats.push(id); });
    if (start && this.now && !this.now.launch) this.start(); else this.settle();
  }
  /** Starts the game for the party, also when it has played before. */
  start(): void {
    this.change((p) => {
      p.launch = { revision: ++this.launches, status: "joining" };
      p.seats = p.people.filter(([, s]) => s !== "invited").map(([id]) => id);
      p.people = p.people.map(([id, s]) => [id, s === "invited" ? s : "joining"]);
    });
    this.settle();
  }
  /** The room of the leader is the party's, and whoever stands in it has arrived. PlayDrop asks the rooms only after it has told of the start, so this is news of its own. */
  private settle(): void {
    const p = this.now, room = p?.launch && (p.launch.roomId ?? this.where.get(p.leader));
    if (!p || !room) return;
    const there = p.people.filter(([id, s]) => this.where.get(id) === room && (s === "joining" || s === "inParty")).map(([id]) => id);
    if (p.launch!.roomId && !there.length) return;
    this.change(() => { p.launch = { ...p.launch!, status: "ready", roomId: room }; p.seats = p.seats.filter((id) => !there.includes(id)); for (const id of there) this.set(p, id, "inGame"); });
  }
  /** The start is called off while the party stays together. */
  cancel(): void { this.change((p) => { p.launch = null; p.seats = []; }); }
  leave(id: number): void { this.change((p) => { p.people = p.people.filter(([who]) => who !== id); p.seats = p.seats.filter((who) => who !== id); if (p.leader === id && p.people.length) p.leader = p.people[0][0]; }); }
  end(): void { this.now = null; for (const f of [...this.listeners]) f(); }

  /** The seat held for this member, and the room it is in, or null while its leader has none. Null without a seat. */
  seat(id: number): { roomId: string | null } | null {
    const p = this.now, room = p?.launch?.roomId;
    const again = this.seatsAgain && !!room && p.leader !== id && this.where.get(id) !== room && p.people.some(([who, s]) => who === id && s !== "invited");
    return p?.launch && (again || p.seats.includes(id)) ? { roomId: room ?? null } : null;
  }
  /** Leaders open the room themselves. Everybody else gets no answer before it is there, and a no when the start is over. */
  async seatFor(id: number, patience = 60_000): Promise<{ roomId: string | null } | null> {
    const launch = this.now?.launch?.revision, end = Date.now() + patience;
    for (let seat = this.seat(id); ; seat = this.seat(id)) {
      if (!seat || seat.roomId || this.now!.leader === id) return seat;
      await new Promise((done) => { setTimeout(done, 20); });
      if (this.now?.launch?.revision !== launch) throw new Error("party_join_cancelled");
      if (Date.now() > end) throw new Error("party_join_timeout");
    }
  }
  /** What a page tells its host about the room it is in. `goodbye`: it does not want that place back. */
  entered(id: number, roomId: string, room?: MockRoom): void { this.where.set(id, roomId); if (room) this.places.set(id, { room, scope: this.scope(id) }); this.settle(); }
  left(id: number, roomId: string, goodbye = true): void {
    if (this.where.get(id) === roomId) this.where.delete(id);
    if (goodbye && this.places.get(id)?.room.roomId === roomId) this.places.delete(id);
  }
  /** The ticket to the place a page had before it was loaded again. One from before a start of the party does not count any more. */
  place(id: number): string | null { const p = this.returns ? this.places.get(id) : undefined; return p && (p.scope === this.scope(id) || p.room.roomId === this.now?.launch?.roomId) ? p.room.reconnectionToken : null; }
  forget(id: number): void { this.places.delete(id); }
  private scope(id: number): string { const p = this.of(id); return p?.launch ? `${p.partyId}:${p.launch.revision}` : ""; }
  /** What this player's page hears. Guests and people outside the party hear null. */
  of(id: number | null): SdkParty | null {
    const p = this.now, person = (who: number) => ({ userId: who, username: `player${who}`, displayName: `Player ${who}` });
    if (!p || id === null || !p.people.some(([who, state]) => who === id && state !== "invited")) return null;
    return {
      partyId: p.partyId, leaderUserId: p.leader, revision: p.revision, members: p.people.filter(([, s]) => s !== "invited").map(([who]) => person(who)),
      ...(this.names ? { participants: p.people.map(([who, state]) => ({ ...person(who), state })) } : {}), ...(p.launch ? { launch: this.tells ? { ...p.launch } : { revision: p.launch.revision, status: "joining" } } : {}),
    };
  }
  /** For pages that share one party over a line of their own. */
  save(): string { return JSON.stringify([this.now, this.made, this.launches]); }
  load(text: string): void {
    const [p, made, launches] = JSON.parse(text) as [Party | null, number, number];
    if (p && this.now && p.partyId === this.now.partyId && p.revision <= this.now.revision) return;
    if (!p && !this.now) return;
    this.now = p; this.made = made; this.launches = launches;
    for (const f of [...this.listeners]) f();
    this.settle();
  }
}

/** The rooms behind the pretend host. */
export interface MockRooms {
  /** `roomId`: the seat is in that very room. Otherwise the server finds or makes one from the options. */
  join(who: { id: number; name: string; party: boolean; leader?: number }, room: string, options: Record<string, unknown>, roomId: string | null): Promise<MockRoom>;
  reconnect(who: { id: number; name: string }, room: string, token: string): Promise<MockRoom>;
}
/** The part of a Colyseus room that PlayDrop's SDK takes in hand. */
export interface MockRoom {
  readonly roomId: string; readonly reconnectionToken: string;
  readonly connection: { readonly isOpen: boolean; close(): void; reconnect(...how: never[]): void };
  readonly reconnection: { enabled: boolean };
  readonly onLeave: ((f: (code: number) => void) => unknown) & { invoke(code: number): void };
  leave(consented?: boolean): Promise<unknown>;
}

const no = (code: string): Error => Object.assign(new Error(code), { code });
/**
 * How the SDK keeps the rooms of one page, after its published source (packages/sdk/src/party-join.ts). It has one room of
 * each name. Whoever asks while in such a room gets that room, whatever they ask for, and whoever asks while a door is still
 * opening gets the answer of the one who asked first. A room is over at once when the game leaves it, before the server knows.
 */
export class OneRoom {
  private readonly inside = new Map<string, MockRoom>();
  private readonly opening = new Map<string, { token?: string; answer: Promise<MockRoom> }>();
  /** The rooms that belong to a launch of the party. They end with it. */
  private readonly ofParty = new Map<MockRoom, string>();
  private launch: string | null = null; private meets: string | undefined; private page = 0;
  /** `enters` tells the host that this page stands in a room, and gives back what tells it that the page has left, and whether with a goodbye. */
  constructor(private readonly enters: (room: MockRoom) => (goodbye: boolean) => void) {}

  open(name: string, token: string | undefined, knock: () => Promise<{ room: MockRoom; launch?: string }>): Promise<MockRoom> {
    const here = this.inside.get(name), before = this.opening.get(name);
    if (here) return !token || token.startsWith(`${here.roomId}:`) ? Promise.resolve(here) : Promise.reject(no("multiplayer_room_already_joined"));
    if (before) return before.token === token ? before.answer : Promise.reject(no("multiplayer_join_in_progress"));
    const { page } = this, answer = knock().then(async ({ room, launch }) => {
      // Too late for a start that is over, or for a page that has gone.
      if (page !== this.page || (launch && launch !== this.launch)) { await room.leave().catch(() => undefined); throw no(page !== this.page ? "multiplayer_session_closed" : "party_join_cancelled"); }
      this.keep(name, room);
      if (launch) this.ofParty.set(room, launch);
      return room;
    });
    this.opening.set(name, { token, answer });
    const done = () => { if (this.opening.get(name)?.answer === answer) this.opening.delete(name); };
    answer.then(done, done);
    return answer;
  }
  private keep(name: string, room: MockRoom): void {
    let over = false, leaving: Promise<unknown> | null = null, left: (goodbye: boolean) => void = () => undefined;
    const end = (goodbye: boolean) => {
      if (over) return;
      over = true; room.reconnection.enabled = false; this.ofParty.delete(room);
      if (this.inside.get(name) === room) this.inside.delete(name);
      left(goodbye);
    };
    const leave = room.leave.bind(room), again = room.connection.reconnect.bind(room.connection);
    room.connection.reconnect = (...how) => { if (!over) again(...how); };
    room.leave = (consented = true) => {
      if (leaving) return leaving;
      // A room that ended by itself keeps the place for this page, until the page says that it is not coming back.
      if (over) { if (consented) left(true); return Promise.resolve(4000); }
      end(consented);
      if (room.connection.isOpen) return leaving = leave(consented);
      // A line that is down takes no goodbye.
      room.connection.close(); room.onLeave.invoke(4000);
      return leaving = Promise.resolve(4000);
    };
    room.onLeave(() => end(false));
    this.inside.set(name, room);
    // Whichever way a page has come into the party's room, also with an old ticket: the room belongs to that start.
    if (this.launch && room.roomId === this.meets) this.ofParty.set(room, this.launch);
    left = this.enters(room);
  }
  /** News of the party. The room it meets in becomes the party's, also for a leader who stood there before, and the room of a start that is over is left. */
  party(launch: string | null, roomId?: string): void {
    this.launch = launch; this.meets = roomId;
    if (launch && roomId) for (const room of this.inside.values()) if (room.roomId === roomId) this.ofParty.set(room, launch);
    for (const [room, of] of [...this.ofParty]) if (of !== launch) void room.leave().catch(() => undefined);
  }
  /** The page is gone, and its lines with it. Nobody has said goodbye, so the rooms hold the places for a while. */
  gone(): void { this.page++; for (const room of [...this.inside.values()]) { room.reconnection.enabled = false; room.connection.close(); } this.inside.clear(); this.opening.clear(); this.ofParty.clear(); }
}

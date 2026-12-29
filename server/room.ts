/**
 * One shared world for up to eight makers. The room owns blocks, chests, furnaces, drops, creatures, the time of day and the
 * Waylamps. Clients send only what their hands and feet did; the room plays that through the same rules as a solo game.
 */
import { ClientState, Room, ServerError, type Client } from "@colyseus/core";
import type { Command, SimEvent } from "../src/contract";
import { decodeInputs } from "../src/net/inputs";
import { encodeChanges, type CellChange } from "../src/net/edits";
import { CLOSE, CONTENT_MARK, MAX_CLIENT_FRAME, MAX_MAKERS, NET_VERSION, PART_BYTES, PING_RANGE, SNAP_STEPS, STEP_TICKS } from "../src/net/limits";
import { DOWN, UP, type BoxState, type Bye, type Crack, type CrewMember, type JoinOptions, type NewWorld, type LampSite, type Notice, type Refusal, type Resting, type Saying, type Welcome } from "../src/net/messages";
import { encodePicture, selfOf } from "../src/net/picture";
import { encodeSigns } from "../src/net/signs";
import { GENERATOR_VERSION } from "../src/world";
import { closeUp } from "../src/sim/bag";
import { cancelStroke } from "../src/sim/maker";
import { tendFurnace } from "../src/sim/furnace";
import { len2, len3 } from "../src/sim/num";
import { arrivalPlace, wishOf } from "./arrival";
import { checkCommand, checkDoor, checkEmote, checkHello, checkJoin, checkPing, cleanName } from "./guard";
import { bringWorld, restoreWorld, takeDoor } from "./keeping";
import { Land } from "./land";
import { note, reason, worldMark, type Facts, type Level } from "./log";
import { loadMember, packSlots, type SavedMember } from "./member";
import { partySeat } from "./party";
import { Pictures } from "./pictures";
import { accountSkin, profileSkin } from "../src/content/avatars";
import { accountOf, type PlayDropPlayer } from "./player";
import { Seat, type Queued } from "./seat";
import { SharedSim, type Signed, type Told } from "./shared-sim";
import { memoryStore, openStore } from "./store/index";
import type { CreateResult, Door, OpenResult, StoredWorld, WorldStore } from "./store/types";
import { TUNING } from "./tuning";
import { Vault } from "./vault";

const STEP_MS = STEP_TICKS * 1000 / 60;
/** Steps of edits kept so a client that was away a moment gets only what it missed, and changed cells in all of them. */
const RING = 4096, RING_CELLS = 60_000;
/** Blocks from which the small signs are seen or heard. As far as the sound lets a storm carry, unless they are named here. */
const SIGN = 52, SIGNS: Partial<Record<Signed["cue"]["type"], number>> = { befriended: 16, warmAir: 24 };
/** Blocks from which an event is told. The others are told to everybody. */
const HEARD: Partial<Record<SimEvent["type"], number>> = { hit: 64, splash: 64, defeated: 64, hurt: 48, shot: 64, tamed: 64, sheared: 48, fuse: 64, exploded: 128 };
/** Steps between two looks at what each maker has counted, and the fewest between two messages about posts along a trail. */
const COUNTS = 60, POSTS = 20;
/** Bytes that wait for a client because it does not read them. */
const unread = (s: Seat): number => (s.client.ref as unknown as { bufferedAmount?: number }).bufferedAmount ?? 0;
const refuse = (status: number, why: Refusal) => new ServerError(status, why);
const mark = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export class WorldRoom extends Room {
  /** Tests replace these; the hosted bundle never does. */
  static tuning = { ...TUNING };
  static openStore: () => Promise<WorldStore> = openStore;
  /** Rooms of this process by world code, to tell a full world from one that is being handed over. */
  static readonly open = new Map<string, WorldRoom>();
  /** Worlds that were deleted here, and until when somebody who knocks is told so. */
  static readonly gone = new Map<string, number>();

  override maxClients = MAX_MAKERS;
  override autoDispose = true;
  /** The host sets the same limit. A room must not depend on that. */
  override maxMessagesPerSecond = 30;

  readonly seats = new Set<Seat>();
  code = "";
  sim!: SharedSim;
  /** Counts steps that changed blocks. With the epoch it names one exact state of the land. */
  rev = 0;
  epoch = mark();
  phase: "waiting" | "running" | "closing" = "running";

  private t = WorldRoom.tuning;
  private vault!: Vault;
  private name = ""; private owner = "";
  /** Epoch and revision this room started from: a client that holds exactly those holds the same land. */
  private origin = { epoch: "", rev: -1 };
  private founding: NewWorld | null = null;
  private founded: Promise<void> | null = null;
  /** The owner has asked for the end of this world, and the database has not answered yet. */
  private removing = false;
  /** The founder's solo world on its way in, and when anything was last heard of it. */
  private brought: { data: Uint8Array; got: number; at: number } | null = null;
  private saved = true;
  /** Account of whoever locked the door, "" while it is open. */
  private shut = "";
  private readonly banned = new Set<string>();
  /** Sent away by a stand-in for the owner. This room remembers them and the next one does not, for only the owner decides for longer than an evening. */
  private readonly outTonight = new Set<string>();
  /** People who were inside when the room before this one ended, and until when they may still walk into a locked world. */
  private expected = new Set<string>(); private expectedUntil = 0;
  /** Everybody who has been inside this evening. A closed gate is for newcomers, not for a friend whose line was gone for longer than a place is held. */
  private readonly tonight = new Set<string>();
  /**
   * When those went home who have been inside since the gate was closed. A room ends with the last one, also when a party only starts once more and its
   * friends come back a moment apart. So the next room lets them in as well, for `followMs` from here. Whoever was sent away is not among them, and neither
   * is anybody who had gone before the gate was closed: it may have been closed because of them.
   */
  private readonly left = new Map<string, number>();
  /** People whose maker is still being fetched, with the seat kept for them. `done` resolves either way. */
  private readonly arriving = new Map<string, { seat: number; done: Promise<void> }>();
  private readonly ring: { rev: number; cells: CellChange[] }[] = [];
  private ringCells = 0;
  private blob: { rev: number; bytes: Uint8Array } | null = null;
  private readonly pictures = new Pictures();
  private steps = 0; private owed = 0;
  private startedAt = 0; private savedAt = 0; private warned = 0;
  /** Something happened that should not wait for the next regular save. */
  private hurried = false;
  /** The process is going down and takes everybody out at once. */
  private leavingAll = false;
  /** Steps in a row that went wrong. */
  private wrong = 0;
  /** For the line in the log when the room ends. */
  private readonly sum = { most: 0, visits: 0, slowest: 0, why: "" };
  private crewSent = ""; private restSent = "";
  /** What was last told of each Waylamp, and at which step. */
  private readonly lampsSent = new Map<number, { text: string; road?: number; fresh?: readonly number[]; step: number }>();
  private fullAgain = 0; private fullTold = false; private clearAfter = 0;
  private healthTold = "ok";

  // ---- opening ------------------------------------------------------------------------------------------------------

  override async onCreate(options: unknown): Promise<void> {
    const join = checkJoin(options, this.t.bringBytes);
    if (!join) throw refuse(400, "bad_request");
    this.code = join.key;
    const other = WorldRoom.open.get(this.code), now = Date.now();
    for (const [code, until] of WorldRoom.gone) if (now > until) WorldRoom.gone.delete(code);
    if (WorldRoom.gone.has(this.code)) { if (!join.create) throw refuse(410, "world_removed"); WorldRoom.gone.delete(this.code); }
    // A second room is only asked for when the first one is full, or when it is not ready yet.
    if (other && other.phase !== "closing") throw refuse(409, other.hasReachedMaxClients() ? "room_full" : "world_busy");
    WorldRoom.open.set(this.code, this);
    try { await this.prepare(join); } catch (e) { if (WorldRoom.open.get(this.code) === this) WorldRoom.open.delete(this.code); throw e; }

    this.onMessageBytes(UP.inputs, (client: Client, bytes: Uint8Array) => this.onInputs(client, bytes));
    this.onMessageBytes(UP.bring, (client: Client, bytes: Uint8Array) => this.onBring(client, bytes));
    this.onMessage(UP.hello, (client: Client, m: unknown) => this.onHello(client, m));
    this.onMessage(UP.emote, (client: Client, m: unknown) => this.onEmote(client, m));
    this.onMessage(UP.ping, (client: Client, m: unknown) => this.onPing(client, m));
    this.onMessage(UP.door, (client: Client, m: unknown) => this.onDoor(client, m));
    this.onMessage("*", (client: Client) => { const s = this.seatOf(client); if (s) this.strike(s, 3); });
    this.startedAt = this.savedAt = Date.now();
    this.log("info", "room_open", { made: this.founding ? "new" : "stored", mode: this.sim.mode, cells: this.sim.land.edits.size, boxes: this.sim.containers.size + this.sim.furnaces.size, kept: this.saved, full: this.sim.land.tight });
    this.setSimulationInterval((ms) => this.tickOver(ms), STEP_MS);
  }

  private log(level: Level, event: string, facts: Facts = {}): void { note(level, event, { room: this.roomId, world: worldMark(this.code), ...facts }); }

  private async prepare(join: JoinOptions): Promise<void> {
    let store: WorldStore, down = false;
    try { store = await WorldRoom.openStore(); } catch (e) {
      this.log("error", "no_database", { new_world: !!join.create, why: reason(e) });
      // An existing world must not be opened empty. A new one may start and is told that nothing is kept.
      if (!join.create) throw refuse(503, "storage_down");
      store = memoryStore(); down = true;
    }
    this.saved = store.durable && !down;
    const vault = () => new Vault(store, this.code, this.roomId, this.sim, () => ({ epoch: this.epoch, rev: this.rev, members: [...this.sim.members], door: this.door() }));
    for (let tries = 0; ; tries++) {
      let got: OpenResult;
      try { got = await store.open(this.code, this.roomId); } catch (e) {
        this.log("error", "not_opened", { why: reason(e) });
        throw refuse(503, "storage_down");
      }
      if (got.ok && got.world.gen !== GENERATOR_VERSION) {
        // The land has another shape here. Houses would stand buried or in the air, and the next save would make that their only version. So it is
        // let go of before anything is read into this room. If a newer server made it, this one is the old one, and so is the page that asks.
        try { await store.release(this.code, this.roomId); } catch (e) { this.log("warn", "not_released", { why: reason(e) }); }
        this.log("warn", "other_land", { has: got.world.gen, needs: GENERATOR_VERSION });
        throw refuse(409, got.world.gen > GENERATOR_VERSION ? "version_mismatch" : "old_land");
      }
      if (got.ok) {
        this.start(got.world.seed, got.world.mode, got.world.name, got.world); this.owner = got.world.owner; this.vault = vault();
        this.sim.land.tight = this.fullTold = got.full;
        const door = takeDoor(got.world.state?.door);
        this.shut = door.shut; for (const id of door.out) this.banned.add(id);
        this.expected = new Set(door.inside); this.expectedUntil = Date.now() + this.t.followMs;
        for (const [id, at] of door.left) this.left.set(id, at);
        return;
      }
      if (got.why === "missing") break;
      if (got.why === "version") throw refuse(409, "version_mismatch");
      if (got.why === "old") { this.log("warn", "old_layout"); throw refuse(409, "old_land"); }
      if (tries >= 3) throw refuse(409, "world_busy");
      await wait(500);                                    // the room before this one may still be writing its last save
    }
    if (!join.create) throw refuse(404, "world_not_found");
    this.founding = join.create;
    this.start(join.create.seed, join.create.mode, join.create.name, null);
    if (join.create.bring) { this.phase = "waiting"; this.expectWorld(join.create.bring); }
    this.vault = vault();
  }
  private expectWorld(bytes: number): void { this.brought = { data: new Uint8Array(bytes), got: 0, at: Date.now() }; }
  private start(seed: number, mode: "journey" | "workshop", name: string, world: StoredWorld | null): void {
    const land = new Land(seed);
    land.limit = this.t.cells;
    this.sim = new SharedSim(land, mode);
    this.sim.trouble = (what, e) => this.log("error", "rule_broken", { why: `${what}: ${reason(e, true)}` });
    this.sim.mostBoxes = this.t.boxes; this.sim.mostTame = this.t.tame;
    this.name = name;
    if (!world) return;
    restoreWorld(this.sim, world);
    this.rev = world.rev;
    this.origin = { epoch: world.epoch, rev: world.rev };
  }

  // ---- coming and going ---------------------------------------------------------------------------------------------

  private seatOf(client: Client): Seat | undefined { for (const s of this.seats) if (s.client.sessionId === client.sessionId) return s; return undefined; }

  private seatFor(userId: string): Seat | undefined { return [...this.seats].find((s) => s.member.userId === userId); }
  /** Refuses whoever may not be here. Asked again after every wait, because the answer can change meanwhile. */
  private admit(userId: string): void {
    if (this.phase === "closing") throw WorldRoom.gone.has(this.code) ? refuse(410, "world_removed") : refuse(409, "world_busy");
    if (this.banned.has(userId) || this.outTonight.has(userId)) throw refuse(403, "kicked");
    if (!this.shut || userId === this.owner || userId === this.shut || this.tonight.has(userId) || this.seatFor(userId)) return;
    if (this.expected.has(userId) && Date.now() <= this.expectedUntil) return;
    if (!this.leftJustNow(userId)) throw refuse(403, "world_locked");
  }
  private leftJustNow(userId: string): boolean { const at = this.left.get(userId); return at !== undefined && Date.now() - at <= this.t.followMs; }

  /**
   * Eight people, not eight connections. Colyseus counts every place that was asked for, for fifteen seconds and before admit() is heard, so one
   * account could keep all friends out without ever coming in. Here nobody counts twice, and whoever would be refused does not count.
   */
  override hasReachedMaxClients(): boolean {
    if (!super.hasReachedMaxClients()) return false;
    const places = Object.values((this["_reservedSeats"] ?? {}) as Record<string, unknown[] | null | undefined>), asked = [...this.clients.map((c) => c.auth as unknown), ...places.map((r) => r?.[1])] as (PlayDropPlayer | undefined)[];
    // Few have asked and it is full all the same: the room is ending.
    if (asked.length < MAX_MAKERS || this.leavingAll || this.phase === "closing") return true;
    const people = new Set(asked.map((a, i) => accountOf(a) ?? `unknown ${i}`));
    return [...people].filter((id) => { try { this.admit(id); return true; } catch { return false; } }).length >= MAX_MAKERS;
  }
  /** Colyseus opens the room to the matchmaker whenever any connection or place ends, also one that did not count. So the count is taken again. */
  override async unlock(...how: []): Promise<void> {
    await super.unlock(...how);
    this.clock.setTimeout(() => { this.maxClients = MAX_MAKERS; }, 0);
  }

  private async checkGuest(player: PlayDropPlayer): Promise<void> {
    const seat = await partySeat(player, this.roomId);
    if (typeof seat === "string") {
      const retry = seat === "unavailable" || seat === "waiting";
      this.log(retry ? "warn" : "info", "party_seat", { result: seat });
      if (retry) throw refuse(409, "world_busy");
      throw refuse(403, "bad_request");
    }
    // PlayDrop can reserve seats before the leader finishes joining. For an existing world
    // the leader must have had access here. Starting a party is never a substitute for the code.
    // A brand-new world has its own founder handoff below.
    const { leader } = seat;
    const known = () => !!this.founding || leader === this.owner || this.tonight.has(leader) ||
      (this.expected.has(leader) && Date.now() <= this.expectedUntil);
    const until = Date.now() + 2000;
    while (!known() && this.phase !== "closing" && Date.now() < until) await wait(50);
    if (!known() || this.banned.has(leader) || this.outTonight.has(leader)) {
      this.log("info", "party_seat", { result: "no_host" });
      throw refuse(403, "bad_request");
    }
    this.log("info", "party_seat", { result: "invited" });
  }

  override async onJoin(client: Client, options: unknown): Promise<void> {
    const player = client.auth as PlayDropPlayer | undefined, userId = accountOf(player);
    if (!player || !userId) throw refuse(401, "signed_out");
    const join = checkJoin(options, this.t.bringBytes);
    if (join?.key !== this.code) {
      if (!options || typeof options !== "object" || Array.isArray(options) || Object.keys(options).length) throw refuse(403, "bad_request");
      await this.checkGuest(player);
    }
    this.admit(userId);
    if (this.founding) await this.waitForFounder(userId, join, this.founding);
    if (join?.create && this.owner !== userId) throw refuse(409, "code_taken");
    // One person twice in the same moment: the later page waits until the first one has its maker, then takes it over.
    // One turn after that the first has been let in as well, so it can still be told why it has to go.
    for (let first; (first = this.arriving.get(userId));) { await first.done; await wait(0); }
    this.admit(userId);
    // A founder whose page was loaded again may bring a world of another size than the first time.
    const size = this.phase === "waiting" && userId === this.owner ? join?.create?.bring : undefined;
    if (size && size !== this.brought?.data.length) this.expectWorld(size);

    const back = this.seatFor(userId);
    if (back) { this.takeOver(back, client); return; }
    // Seat and name are taken before the store is asked, so whoever arrives during that wait finds them taken.
    const seat = this.freeSeat();
    // Whoever did not count when they asked may count by now: the door has been opened, or they were forgiven.
    if (seat >= MAX_MAKERS) throw refuse(409, "room_full");
    let done!: () => void;
    this.arriving.set(userId, { seat, done: new Promise((r) => { done = r; }) });
    try { await this.settleIn(client, seat, userId, player?.username); } finally { this.arriving.delete(userId); done(); }
  }
  private freeSeat(): number {
    const taken = new Set([...[...this.seats].map((s) => s.member.seat), ...[...this.arriving.values()].map((a) => a.seat)]);
    let seat = 0; while (taken.has(seat)) seat++;
    return seat;
  }
  /** The same person from another tab or phone: the newest connection wins and carries on with the same maker. */
  private takeOver(seat: Seat, client: Client): void {
    const old = seat.client, held = seat.hold;
    this.playOut(seat);
    seat.reset(client, Date.now());
    held?.reject(new Error("replaced"));
    if (old !== client) try { old.leave(CLOSE.replaced); } catch { /* it was gone already */ }
    this.tellCrew();
  }
  private async settleIn(client: Client, seat: number, userId: string, username: string | undefined): Promise<void> {
    let kept: SavedMember | null = null;
    try { kept = await this.vault.recall(userId); } catch (e) {
      // Starting over with an empty pack would overwrite the real one at the next save.
      this.log("error", "maker_not_read", { why: reason(e) });
      throw refuse(503, "storage_down");
    }
    this.admit(userId);
    const land = this.sim.land, name = cleanName(username, `Maker ${seat + 1}`);
    // Whoever comes back stands where they left, so only a newcomer needs a place.
    const place = kept ? wishOf(land.spawn, seat) : arrivalPlace(this.sim, seat), member = loadMember(seat, userId, name, place, kept);
    land.ground(member.maker.x, member.maker.z);
    if (!kept) Object.assign(member.maker, { ...this.sim.newMaker(place), id: member.id });
    member.maker.shield = 180;
    this.sim.members.add(member);
    this.seats.add(new Seat(client, member, Date.now())); this.tonight.add(userId);
    this.sum.visits++; this.sum.most = Math.max(this.sum.most, this.seats.size);
    this.tellCrew();
  }

  /**
   * A new world belongs to whoever asked for it. A friend's line may open sooner, so everybody else waits for that one. If it was a party,
   * the host may keep to itself what its members asked for; when nobody shows the mark, the first one who came that way has to do.
   */
  private async waitForFounder(userId: string, join: JoinOptions | null, world: NewWorld): Promise<void> {
    if (join?.create && join.create.mark === world.mark) return (this.founded ??= this.found(userId, world));
    for (const end = Date.now() + this.t.founderMs; !this.founded && this.phase !== "closing" && Date.now() < end;) await wait(40);
    if (!this.founded && !join) return (this.founded = this.found(userId, world));
    // Why it came to nothing is the founder's business. For the others there is no such world yet.
    try { if (this.founded) { await this.founded; return; } } catch { /* below */ }
    throw join?.create ? refuse(409, "world_busy") : refuse(404, "world_not_found");
  }
  private async found(owner: string, world: NewWorld): Promise<void> {
    this.owner = owner;
    let made: CreateResult | "down";
    try { made = await this.vault.store.create({ code: this.code, owner, name: world.name, seed: this.sim.land.seed, gen: GENERATOR_VERSION, mode: world.mode }, this.epoch, this.roomId); } catch (e) {
      this.log("error", "not_made", { why: reason(e) });
      made = "down";
    }
    if (made === "ok") { this.founding = null; return; }
    // This room has no world. It ends a moment later, so that the reason reaches the client before the line closes.
    this.phase = "closing"; this.sum.why = `not_made_${made}`;
    if (WorldRoom.open.get(this.code) === this) WorldRoom.open.delete(this.code);
    this.clock.setTimeout(() => void this.disconnect(), 500);
    if (made === "too_many") throw new ServerError(507, `${"too_many_worlds" satisfies Refusal} ${(await this.vault.store.owned(owner, GENERATOR_VERSION)).join(" ")}`);
    throw made === "down" ? refuse(503, "storage_down") : made === "taken" ? refuse(409, "code_taken") : refuse(507, "storage_full");
  }

  /** The connection broke. The maker stays, out of harm's way, and its place is held. */
  override onDrop(client: Client): void {
    const s = this.seatOf(client);
    if (!s || s.client !== client) return;
    this.playOut(s);
    s.connected = s.live = false; s.member.present = false;
    if (s.closing || this.phase === "closing") return;
    const hold = this.allowReconnection(client, this.t.holdSeconds);
    s.hold = { reject: (why) => { hold.reject(why); } };
    // When the time runs out the promise rejects and onLeave() follows; unhandled, it would end the process.
    hold.catch(() => undefined);
    this.tellCrew();
  }
  override onReconnect(client: Client): void {
    const s = this.seatOf(client);
    if (s) { s.reset(client, Date.now()); this.tellCrew(); }
  }
  override onLeave(client: Client): void {
    const s = this.seatOf(client);
    if (!s || s.client !== client) return;                                    // somebody newer sits here
    const { userId } = s.member;
    this.playOut(s);
    this.seats.delete(s); this.sim.members.delete(s.member);
    this.vault.leaves(s.member); this.expected.delete(userId);
    if (this.banned.has(userId) || this.outTonight.has(userId)) this.left.delete(userId); else this.left.set(userId, Date.now());
    // Only the owner can lock a world for as long as it stands. What a stand-in decided ends with the last one who goes home.
    if (this.phase === "running" && !this.leavingAll && !this.seats.size && !this.arriving.size) { if (this.shut !== this.owner) this.shut = ""; this.outTonight.clear(); this.tonight.clear(); }
    this.tellCrew();
    this.hurried = true;
  }
  /** How the door stands, for the next room of this world. */
  private door(): Door {
    if (Date.now() > this.expectedUntil) this.expected.clear();
    for (const id of [...this.left.keys()]) if (!this.leftJustNow(id)) this.left.delete(id);
    return { shut: this.shut, out: [...this.banned], inside: [...new Set([...this.expected, ...[...this.seats].map((s) => s.member.userId)])], left: [...this.left] };
  }
  override onBeforeShutdown(): void { this.leavingAll = true; this.sum.why ||= "shutdown"; super.onBeforeShutdown(); }
  override async onDispose(): Promise<void> {
    // A founder who left while the world was being made leaves a world behind, and it has to be let go of like any other.
    if (this.founded) await this.founded.catch(() => undefined);
    if (this.phase === "waiting") await this.abandon();
    const last = !!this.vault && this.phase === "running" && !this.founding;
    // Whoever knocks while the last save is written is asked to wait a moment, not told that eight are here.
    this.phase = "closing";
    if (last) await this.vault.saveForGood(this.t.lastTryMs);
    await this.vault?.release();
    if (WorldRoom.open.get(this.code) === this) WorldRoom.open.delete(this.code);
    // A room that refused to open has nothing to tell.
    if (!this.startedAt) return;
    const { done, failed, slowest } = this.vault.saves;
    this.log("info", "room_closed", {
      end: this.sum.why || "empty", minutes: Math.round((Date.now() - this.startedAt) / 60_000), visits: this.sum.visits, most: this.sum.most, cells: this.sim.land.edits.size,
      saves: done, failed, slowest_save: `${slowest}ms`, slowest_step: `${Math.round(this.sum.slowest)}ms`,
    });
  }
  /** Colyseus calls this instead of letting an exception end the process and every other room with it. */
  onUncaughtException(error: Error, where: string): void {
    if (error.cause instanceof ServerError) return;                           // a refusal, already on its way to the client
    this.log("error", "exception", { in: where, why: reason(error.cause ?? error, true) });
  }

  private keeper(): Seat | undefined {
    const here = [...this.seats].filter((s) => s.connected && !s.closing);
    return here.find((s) => s.member.userId === this.owner) ?? here.sort((a, b) => a.arrived - b.arrived)[0];
  }
  private crew(): CrewMember[] {
    const keeper = this.keeper();
    return [...this.seats].map((s) => {
      const player = s.client.auth as PlayDropPlayer | undefined;
      const skin = accountSkin(profileSkin(player?.selectedProfileAssetRef), player?.userId);
      return { id: s.member.id, name: s.member.name, away: !s.connected, keeper: s === keeper, owner: s.member.userId === this.owner, skin };
    }).sort((a, b) => a.id - b.id);
  }
  private tellCrew(): void {
    const crew = this.crew(), text = JSON.stringify(crew);
    if (text === this.crewSent) return;
    this.crewSent = text;
    this.toAll(DOWN.crew, crew);
  }

  // ---- what clients say -----------------------------------------------------------------------------------------------

  private strike(s: Seat, weight = 1): void { if (s.strikes.add(weight)) this.end(s, CLOSE.nonsense, "nonsense"); }
  /** Ends a connection without holding its place. */
  private end(s: Seat, code: number, why: string): void {
    if (s.closing) return;
    s.closing = true;
    this.log("info", "sent_away", { why });
    try { s.client.leave(code); } catch { /* gone already */ }
  }

  private onHello(client: Client, m: unknown): void {
    const s = this.seatOf(client), hello = checkHello(m);
    if (!s) return;
    if (!hello) { this.strike(s, 5); return; }
    if (hello.v !== NET_VERSION || hello.gen !== GENERATOR_VERSION || hello.mark !== CONTENT_MARK) { this.end(s, CLOSE.version, "other_version"); return; }
    if (!s.welcomed) s.hello = hello;
    // A founder greets first and then sends the world they bring. After a cut both start again from its first byte.
    if (this.phase === "waiting" && this.brought && s.member.userId === this.owner) { this.brought.got = 0; this.brought.at = Date.now(); }
  }

  private onInputs(client: Client, bytes: Uint8Array): void {
    const s = this.seatOf(client);
    if (!s || !s.live || this.phase !== "running") return;                    // still on its way in or out
    let batch;
    try { batch = decodeInputs(bytes); } catch { this.strike(s, 2); return; }
    // A client is never more than its own backlog ahead; a wild jump is a mistake or a trick.
    if (batch.first > s.heard + 3600) { this.strike(s, 2); return; }
    const ticks = batch.ticks.map((t) => {
      const commands: Command[] = [];
      for (const c of t.commands) { const good = checkCommand(c, this.sim.mode); if (good) commands.push(good); else this.strike(s); }
      return { input: t.input, commands };
    });
    s.push(batch.first, batch.seen, ticks);
    if (s.pace.over(ticks.length)) this.strike(s, 0.4);
  }

  private onEmote(client: Client, m: unknown): void {
    const s = this.seatOf(client), emote = checkEmote(m);
    if (!s?.live) return;
    if (emote === null) { this.strike(s); return; }
    if (!s.emotes.take()) return;
    this.sim.gesture(s.member.maker, "special", 1.4);
    this.toAll(DOWN.emote, { from: s.member.id, emote });
  }
  private onPing(client: Client, m: unknown): void {
    const s = this.seatOf(client), ping = checkPing(m);
    if (!s?.live) return;
    const p = s.member.maker;
    if (!ping) { this.strike(s); return; }
    // While ticks still wait the maker stands farther back here than on the page that points. So too far away is no nonsense, it is only not passed on.
    if (Math.hypot(ping.x - p.x, ping.y - p.y, ping.z - p.z) > PING_RANGE + 4) return;
    if (s.pings.take()) this.toAll(DOWN.ping, { from: s.member.id, ...ping });
  }
  private onDoor(client: Client, m: unknown): void {
    const s = this.seatOf(client), order = checkDoor(m);
    if (!s?.live) return;
    if (!order) { this.strike(s); return; }
    if ("remove" in order) { if (s.member.userId === this.owner) void this.remove(s); return; }
    if (s !== this.keeper() || !s.doors.take()) return;
    // The door is stored with the next step: a room that ends in the next seconds must not leave it open.
    if ("lock" in order) {
      // An acting keeper has the key for this visit only. The owner's lock survives an empty room.
      if (this.shut === this.owner && s.member.userId !== this.owner) return;
      this.shut = order.lock ? s.member.userId : "";
      if (order.lock) this.left.clear();
      this.notify({ kind: order.lock ? "locked" : "unlocked", ownerLock: order.lock && s.member.userId === this.owner });
      this.hurried = true; return;
    }
    if ("forgive" in order) { if (s.member.userId === this.owner) { this.banned.clear(); this.outTonight.clear(); this.hurried = true; } return; }
    const out = [...this.seats].find((o) => o.member.id === order.kick);
    if (!out || out === s || out.member.userId === this.owner) return;
    (s.member.userId === this.owner ? this.banned : this.outTonight).add(out.member.userId);
    if (out.connected) this.end(out, CLOSE.kicked, "keeper"); else out.hold?.reject(new Error("kicked"));
    this.hurried = true;
  }

  /** The founder's world never arrived whole. The empty one made for it goes, or it would use up one of theirs. */
  private async abandon(close: number = CLOSE.upload): Promise<void> {
    if (this.phase === "closing") return;
    this.phase = "closing"; this.sum.why = "upload_failed";
    try { await this.vault.remove(); } catch (e) { this.log("error", "not_removed", { why: reason(e) }); }
    if (WorldRoom.open.get(this.code) === this) WorldRoom.open.delete(this.code);
    void this.disconnect(close);
  }

  /** Slices of the founder's own world. Nobody is let in until it is complete. */
  private onBring(client: Client, bytes: Uint8Array): void {
    const s = this.seatOf(client), b = this.brought;
    if (!s || s.member.userId !== this.owner || this.phase !== "waiting" || !b || bytes.length > MAX_CLIENT_FRAME) return;
    if (b.got + bytes.length > b.data.length) { this.end(s, CLOSE.nonsense, "upload_too_long"); return; }
    b.data.set(bytes, b.got); b.got += bytes.length; b.at = Date.now();
    if (b.got < b.data.length) return;
    let own: SavedMember;
    try { own = bringWorld(this.sim, b.data, this.owner); } catch (e) {
      this.log("warn", "upload_refused", { bytes: b.data.length, why: reason(e) });
      void this.abandon();
      return;
    }
    // From here on the founder's maker is the one in the room, and after that the stored one, as for everybody else.
    this.brought = null;
    this.rev = 1;
    this.sim.land.take();                                                    // clients get these cells with the whole world
    const kept = loadMember(s.member.seat, s.member.userId, s.member.name, this.sim.land.spawn, own);
    this.sim.members.delete(s.member);
    this.sim.members.add(kept);
    this.sim.land.ground(kept.maker.x, kept.maker.z);
    const seat = new Seat(client, kept, s.arrived);
    seat.hello = s.hello; seat.opened = Date.now();
    this.seats.delete(s); this.seats.add(seat);
    this.vault.touchedAll();
    this.phase = "running";
    void this.save();
  }

  // ---- telling clients ------------------------------------------------------------------------------------------------

  private tell(s: Seat, type: string, message: unknown): void { if (s.connected && s.welcomed) s.client.send(type, message); }
  private toAll(type: string, message: unknown): void { for (const s of this.seats) this.tell(s, type, message); }
  private notify(n: Notice): void { this.toAll(DOWN.notice, n); }

  /** Answers a hello: who you are, where you stand, and how to get the land level with ours. */
  private welcome(s: Seat): void {
    const h = s.hello!, m = s.member, p = m.maker;
    // Whoever was away, for a minute or a month, may find a wall where they stood and a story that went on.
    m.unsure = true; this.sim.find(m); this.sim.catchUp(m);
    // The client begins with empty hands. A button that was down when the line broke is pressed anew, or the two would differ about the first block.
    cancelStroke(p);
    p.fishing = null; p.row = null; p.pressDone = p.useWas = false; p.meal = p.dig = p.kindle = null; p.draw = p.guard = 0;
    this.sim.as(m, m.id, () => closeUp(this.sim, m.maker));
    const known = h.epoch === this.epoch ? h.rev : h.epoch === this.origin.epoch && h.rev === this.origin.rev ? h.rev : -1;
    const sync = known === this.rev ? "level" : known >= 0 && known < this.rev && this.ring.length > 0 && this.ring[0].rev <= known + 1 ? "edits" : "world";
    if (sync === "world") {
      // The whole list is packed once and shared; whoever comes a little later gets the rest as edits.
      if (!this.blob || (this.blob.rev < this.rev && !(this.ring.length && this.ring[0].rev <= this.blob.rev + 1))) this.blob = { rev: this.rev, bytes: this.sim.land.exportEdits() };
      const { bytes, rev } = this.blob;
      s.partRev = rev;
      for (let i = 0; i < bytes.length; i += PART_BYTES) s.parts.push(bytes.subarray(i, i + PART_BYTES));
    } else s.partRev = known;
    const msg: Welcome = {
      v: NET_VERSION, code: this.code, name: this.name, seed: this.sim.land.seed, mode: this.sim.mode, you: m.id, tick: this.sim.tick, dayTick: this.sim.dayTick, days: this.sim.days,
      epoch: this.epoch, rev: s.partRev, sync, parts: s.parts.length, saved: this.saved,
      saveTrouble: this.vault.health !== "ok", full: this.fullTold || this.sim.land.full, resting: this.sim.sleepers(),
      endsIn: Math.max(0, this.startedAt + this.t.lifetimeMs - Date.now()),
      self: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, slot: p.slot, health: p.health, food: p.food }, profile: m.profile(s.ack), pack: m.pack(s.ack), lamps: this.sim.sites(), crew: this.crew(), locked: this.shut !== "", ownerLock: !!this.shut && this.shut === this.owner,
    };
    s.welcomed = true;
    s.client.send(DOWN.welcome, msg);
    s.packSent = packSlots(p.slots).join(); s.profileSent = JSON.stringify(m.profile(0));
  }
  /** One slice per step; the last one is followed by whatever changed meanwhile, and the client is level. */
  private bringLevel(s: Seat): void {
    const part = s.parts.shift();
    if (part) { s.client.sendBytes(DOWN.part, part); if (s.parts.length) return; }
    if (s.partRev < this.rev) {
      const cells = new Map<string, CellChange>();
      // Nobody is seen at work here: it happened while this client was still loading.
      for (const r of this.ring) if (r.rev > s.partRev) for (const { by: _by, ...c } of r.cells) cells.set(`${c.x},${c.y},${c.z}`, c);
      s.client.sendBytes(DOWN.edits, encodeChanges({ rev: this.rev, cells: [...cells.values()] }));
    }
    s.live = true; s.silent = 0; s.member.present = true;
    this.tellCrew();
  }

  // ---- time -----------------------------------------------------------------------------------------------------------

  private tickOver(ms: number): void {
    this.owed = Math.min(this.owed + ms, STEP_MS * 4);
    while (this.owed >= STEP_MS) {
      this.owed -= STEP_MS;
      const from = performance.now();
      try { this.step(); this.wrong = 0; } catch (e) {
        this.log("error", "step_failed", { why: reason(e, true) });
        // Whatever it is, it does not pass. What there is gets saved, and a room without this one's past takes over.
        if (++this.wrong === this.t.wrongSteps) { this.sum.why = "broken"; void this.handOver(); }
      }
      this.sum.slowest = Math.max(this.sum.slowest, performance.now() - from);
    }
  }

  private step(): void {
    this.steps++;
    const now = Date.now();
    if (this.phase === "closing") return;
    for (const s of this.seats) {
      s.step();
      // Until a client has confirmed that it is in, Colyseus keeps everything for it, without a limit.
      if (!s.welcomed && !(s.hello && this.phase === "waiting") && s.connected && now - s.opened > this.t.helloMs) this.end(s, CLOSE.silent, s.hello ? "never_confirmed" : "never_said_hello");
      else if (this.steps % 10 === 0 && s.connected && unread(s) > this.t.unreadBytes) this.end(s, CLOSE.silent, "does_not_read");
    }
    if (this.phase === "waiting") {
      // Nothing more came: that is the line, not the world, and whoever brings it may begin anew. Only what takes far too long is too large.
      if (now - this.startedAt > this.t.bringMostMs) void this.abandon(); else if (now - (this.brought?.at ?? 0) > this.t.bringMs) void this.abandon(CLOSE.silent);
      return;
    }
    for (const s of this.seats) if (s.connected && s.hello && !s.welcomed && s.client.state === ClientState.JOINED) this.alone(s, () => this.welcome(s));
    for (const s of this.seats) if (s.connected && s.welcomed && !s.live) this.alone(s, () => this.bringLevel(s));

    this.sim.land.follow([...this.seats].map((s) => s.member.maker), this.t.landMs);
    // With nobody watching, the world waits: nights should not pass over an empty camp.
    if ([...this.seats].some((s) => s.live)) this.play();
    this.sendSigns();
    this.sendEdits();
    this.sendEvents();
    if (this.steps % SNAP_STEPS === 0) this.sendPictures();
    if (this.steps % 4 === 0) this.sendChanges();
    this.keepTime(now);
  }

  /** Nobody else has to stand still because of what one maker does, or where or who it is. If it goes on, that maker goes. */
  private alone(s: Seat, run: () => void): void {
    try { run(); } catch (e) {
      this.log("error", "maker_failed", { why: reason(e, true) });
      this.strike(s);
    }
  }

  /**
   * Somebody goes, and this page has already shown what the ticks do that still wait here. So they are played now, by the rules of any other tick, and
   * before the maker is written down. No step may come after this one, so the changes are handed on here, or the last save would not know of them.
   * Whoever is sent away has no say any more.
   */
  private playOut(s: Seat): void {
    if (!s.live || s.closing || this.phase !== "running" || !s.queue.length) return;
    this.alone(s, () => this.playTicks(s, s.rest()));
    s.live = false;                                                           // nothing more is told to this line
    this.sendSigns(); this.sendEdits();
  }
  private playTicks(s: Seat, turns: readonly Queued[]): void { turns.forEach((q, i) => this.sim.play(s.member, q.input, q.commands, Math.min(i, STEP_TICKS - 1), q.seen)); }
  private play(): void {
    for (const s of this.seats) {
      const m = s.member, p = m.maker, turns = s.live ? s.take() : [];
      s.silent = turns.length ? 0 : s.silent + 1;
      this.alone(s, () => {
        this.playTicks(s, turns);
        if (s.silent > 10 && !s.waits) for (let i = 0; i < STEP_TICKS; i++) this.sim.idle(m, i);
      });
      // Whoever is not at the controls is left alone by everything that bites, and does not hold up the night.
      m.present = s.live && s.silent < 40;
      if (!m.present) p.shield = Math.max(p.shield, 60);
    }
    this.sim.advance();
  }

  /** Signs and lines go before the changes and events of the same step: the sound wants to know first why a flame went out. */
  private sendSigns(): void {
    const { signs, said, tick } = this.sim;
    if (signs.length) {
      this.sim.signs = [];
      for (const s of this.seats) if (s.live) {
        const p = s.member.maker, near = signs.filter(({ cue: c, not }) => not !== s.member && len3(c.x - p.x, c.y - p.y, c.z - p.z) < (SIGNS[c.type] ?? SIGN) && s.signs.take()).map((g) => g.cue);
        if (near.length) s.client.sendBytes(DOWN.signs, encodeSigns({ tick, signs: near }));
      }
    }
    if (!said.length) return;
    this.sim.said = [];
    for (const s of this.seats) if (s.live) {
      const mine = said.filter((l) => l.to === s.member).map(({ id, next }): Saying => (next ? { id, next } : { id }));
      if (mine.length) s.client.send(DOWN.lines, mine);
    }
  }
  private sendEdits(): void {
    const cells = this.sim.land.take();
    if (!cells.length) return;
    this.rev++;
    this.ring.push({ rev: this.rev, cells }); this.ringCells += cells.length;
    // Whoever is still receiving the land gets everything since then at the end of it, so that much has to stay.
    const needed = Math.min(...[...this.seats].filter((s) => s.connected && s.welcomed && !s.live).map((s) => s.partRev));
    while ((this.ring.length > RING || this.ringCells > RING_CELLS) && this.ring[0].rev <= needed) this.ringCells -= this.ring.shift()!.cells.length;
    this.vault.touched(cells);
    const bytes = encodeChanges({ rev: this.rev, cells });
    for (const s of this.seats) if (s.live) s.client.sendBytes(DOWN.edits, bytes);
  }
  private sendEvents(): void {
    const told = this.sim.told;
    this.tellFull();
    if (!told.length) return;
    this.sim.told = [];
    for (const s of this.seats) if (s.live) {
      const mine = told.filter((t) => this.hears(s, t)).map((t) => t.event);
      if (mine.length) s.client.send(DOWN.events, mine);
    }
  }
  /** Report a new limit immediately. Further attempts can repeat the warning once a minute. */
  private tellFull(): void {
    const { full } = this.sim.land, tried = this.sim.refusedFull;
    this.sim.refusedFull = false;
    // Undo can free the final cell for just a few steps. Keep the banner until space is stable.
    if (full) this.clearAfter = this.steps + Math.ceil(1500 / STEP_MS);
    if ((full && !this.fullTold) || (tried && this.steps >= this.fullAgain)) {
      this.fullAgain = this.steps + Math.ceil(60_000 / STEP_MS);
      // A limit on chests or tamed creatures alone leaves the land free. Retire that warning after a minute.
      if (!full) this.clearAfter = this.fullAgain;
      this.fullTold = true;
      this.notify({ kind: "world_full" });
    } else if (this.fullTold && !full && this.steps >= this.clearAfter) {
      this.fullAgain = 0;
      this.fullTold = false;
      this.notify({ kind: "room_again" });
    }
  }
  private hears(s: Seat, t: Told): boolean {
    if (t.to) return t.to === s.member;
    if (t.not === s.member) return false;
    const e = t.event, p = s.member.maker;
    const far = HEARD[e.type];
    return far && "x" in e ? len2(e.x - p.x, e.z - p.z) < far : true;
  }
  private sendPictures(): void {
    this.pictures.refresh(this.sim);
    const cracks = [...this.sim.members].filter((m) => m.digging);
    for (const s of this.seats) {
      if (!s.live) continue;
      const m = s.member, p = m.maker;
      if (unread(s) > 256 * 1024) continue;                                  // a slow line catches up before it gets more
      const { gone, things } = this.pictures.news(s.known, m.id, p), mount = p.ride ? this.sim.creatures.find((c) => c.id === p.ride) ?? null : null;
      const pack = packSlots(p.slots), text = pack.join();
      if (text !== s.packSent) { s.packSent = text; s.client.send(DOWN.pack, { ack: s.ack, slots: pack }); }
      this.sendBox(s);
      s.client.sendBytes(DOWN.picture, encodePicture({ tick: this.sim.tick, dayTick: this.sim.dayTick, days: this.sim.days, self: selfOf(p, s.ack, m.moved, mount), gone, things }));
      const near = cracks.filter((o) => o !== m && len2(o.digging!.x - p.x, o.digging!.z - p.z) < 40).map((o): Crack => ({ type: "digProgress", ...o.digging!, by: o.id }));
      if (near.length) s.client.send(DOWN.events, near);
    }
    for (const m of cracks) m.digging = null;
  }
  private sendBox(s: Seat): void {
    const m = s.member, o = m.open, id = o ? `${o.x},${o.y},${o.z}` : "";
    // Not containerAt() or furnaceAt(): they would make up the contents of a box that is not there.
    const f = o?.station === "furnace" ? this.sim.furnaces.get(id) : undefined, box = o?.station === "chest" ? this.sim.containers.get(id) : f?.slots;
    if (!box) { s.boxSent = ""; return; }
    if (f) tendFurnace(f, this.sim.tick);
    // A furnace burns on by the same rule at the other end, so only what goes in and comes out is news.
    const slots = packSlots(box), text = `${id}:${slots.join()}`;
    if (text === s.boxSent && !m.boxAgain) return;
    s.boxSent = text; m.boxAgain = false;
    s.client.send(DOWN.box, { id, ack: s.ack, slots, ...(f ? { fire: [f.burn, f.full, f.cook] } : {}) } satisfies BoxState);
  }
  /** Waylamps that changed since they were last told of. A flame that burns down is no news, and posts that come alight one by one along a trail wait for each other. */
  private lampNews(): LampSite[] {
    return this.sim.sites().filter((site) => {
      const { road, fresh, ...rest } = site, text = JSON.stringify(rest), was = this.lampsSent.get(site.index);
      const news = text !== was?.text || (road !== was.road && this.steps - was.step >= POSTS) || !!fresh?.some((f, i) => f > (was.fresh?.[i] ?? 0));
      this.lampsSent.set(site.index, news ? { text, road, fresh, step: this.steps } : { ...was, fresh });
      return news;
    });
  }
  private sendChanges(): void {
    const lamps = this.lampNews();
    if (lamps.length) this.toAll(DOWN.lamps, lamps);
    if (this.steps % COUNTS === 0) for (const s of this.seats) if (s.live) {
      const text = JSON.stringify(s.member.profile(0));
      if (text !== s.profileSent) { s.profileSent = text; s.client.send(DOWN.profile, s.member.profile(s.ack)); }
    }
    const rest = this.sim.sleepers(), told = JSON.stringify(rest);
    if (told !== this.restSent) { if (rest.n || this.restSent) this.toAll(DOWN.rest, rest satisfies Resting); this.restSent = told; }
    if (this.vault.health !== this.healthTold) {
      const health = this.healthTold = this.vault.health;
      if (health === "lost") void this.handOver();
      else this.notify({ kind: health === "ok" ? "saving_again" : "not_saving" });
    }
  }

  // ---- saving and the end ---------------------------------------------------------------------------------------------

  private save(): Promise<void> { this.savedAt = Date.now(); this.hurried = false; return this.vault.save(); }

  private keepTime(now: number): void {
    const left = this.startedAt + this.t.lifetimeMs - now;
    if (left <= 0) { void this.handOver(); return; }
    while (this.warned < this.t.warnAt.length && left <= this.t.warnAt[this.warned]) { this.warned++; this.notify({ kind: "closing_soon", ms: left }); }
    // Until its founder is in there is no world to save, and the store would call it lost.
    if (!this.founding && now - this.savedAt >= (this.hurried ? Math.min(this.t.hurryMs, this.t.saveEveryMs) : this.t.saveEveryMs)) void this.save();
  }

  /** The owner's wish: the world and everything in it is gone, and everybody is told why. Until that is certain everybody goes on playing. */
  private async remove(by: Seat): Promise<void> {
    if (this.phase === "closing" || this.removing) return;
    this.removing = true;
    try { await this.vault.remove(); } catch (e) {
      this.log("error", "not_removed", { why: reason(e) });
      this.removing = false;
      this.tell(by, DOWN.notice, { kind: "not_removed" } satisfies Notice);
      return;
    }
    WorldRoom.gone.set(this.code, Date.now() + this.t.goneMs);
    if (this.isClosing()) return;                                             // its time was up while we waited; whoever follows is told at the door
    this.phase = "closing"; this.sum.why = "removed";
    try {
      this.toAll(DOWN.bye, { why: "removed" } satisfies Bye);
      await wait(this.t.farewellMs);
    } finally { void this.disconnect(CLOSE.removed); }                        // the code says it as well, to whoever is still on the way in
  }
  private isClosing(): boolean { return this.phase === "closing"; }

  /** Saves, lets go of the world and sends everyone to the room that will open it next. */
  async handOver(): Promise<void> {
    if (this.phase === "closing") return;
    // What was heard until now goes along. A room that ends because it is broken may fail at this too, and has to save all the same.
    for (const s of this.seats) try { this.playOut(s); } catch (e) { this.log("error", "maker_failed", { why: reason(e, true) }); }
    this.phase = "closing"; this.sum.why ||= this.vault.health === "lost" ? "lost" : "time";
    try {
      await this.vault.saveForGood(this.t.lastTryMs);
      await this.vault.release();
      if (WorldRoom.open.get(this.code) === this) WorldRoom.open.delete(this.code);
      await this.lock();
      this.toAll(DOWN.bye, { why: "rotate" } satisfies Bye);
      await wait(this.t.farewellMs);
      await this.disconnect(CLOSE.moved);
    } catch (e) { this.log("error", "not_handed_over", { why: reason(e) }); void this.disconnect(CLOSE.moved); }
  }
}

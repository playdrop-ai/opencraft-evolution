/**
 * Public face of multiplayer. The browser imports from here. local.ts stays out on purpose: it pulls in a Colyseus
 * client that the PlayDrop SDK already brings in the published game.
 */
export { PASSES, Together, TogetherError, sessionTokens, soloBytes, type Status, type TogetherEvents, type TogetherOptions, type TokenBox } from "./together";
export { GuestSim } from "./guest-sim";
export type { SharedCue } from "./signs";
export { playdropConnector, type Connector, type PlayDropMultiplayer, type RoomLink, type Visitor } from "./connect";
export type { NetWorld } from "./ledger";
export { EMOTES, PINGS, type Emote, type PingKind } from "./emotes";
export { codeFrom, newCode, readCode, showCode, type CrewMember, type NewWorld, type Notice, type NoticeKind, type PingNote, type Refusal } from "./messages";
export { MAX_MAKERS } from "./limits";

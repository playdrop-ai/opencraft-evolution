/** A client with nothing in between: it sends whatever bytes a test wants, reads only while it likes to, and says how it was cut off. */
import type { Socket } from "node:net";
import WebSocket from "ws";
import { Protocol, getMessageBytes } from "@colyseus/core";
import { CONTENT_MARK, NET_VERSION } from "../../src/net/limits";
import type { JoinOptions } from "../../src/net/messages";
import { GENERATOR_VERSION } from "../../src/world";

/** What an honest client of this build says first. */
export const HELLO = { v: NET_VERSION, mark: CONTENT_MARK, gen: GENERATOR_VERSION, epoch: "", rev: 0 };

export interface Place { roomId: string; processId: string; sessionId: string }
export class Raw {
  /** Bytes received, and the code this line was closed with. */
  got = 0; code = 0;
  private constructor(private readonly ws: WebSocket) {
    ws.on("message", (d: Buffer) => { this.got += d.length; });
    ws.on("close", (code) => { this.code = code || 1005; });
    ws.on("error", () => undefined);
  }
  /** `confirm: false` leaves out the message with which an honest client says that it has arrived. */
  static async join(url: string, name: string, options: JoinOptions, more: { confirm?: boolean } = {}): Promise<Raw> { return Raw.enter(url, await Raw.reserve(url, name, options), more); }
  /** The first half of join(): asks for a place. */
  static async reserve(url: string, name: string, options: JoinOptions): Promise<Place> {
    const answer = await fetch(`${url.replace("ws:", "http:")}/matchmake/joinOrCreate/world`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer dev:${name}@${name}` }, body: JSON.stringify(options) });
    const seat = await answer.json() as { roomId?: string; processId: string; sessionId: string; error?: string };
    if (!seat.roomId) throw new Error(seat.error ?? "refused");
    return { roomId: seat.roomId, processId: seat.processId, sessionId: seat.sessionId };
  }
  /** The second half: opens the connection the place is kept for. */
  static async enter(url: string, seat: Place, { confirm = true } = {}): Promise<Raw> {
    const ws = new WebSocket(`${url}/${seat.processId}/${seat.roomId}?sessionId=${seat.sessionId}`), raw = new Raw(ws);
    await new Promise<void>((done, failed) => {
      ws.once("message", (d: Buffer) => { if (d[0] === Protocol.JOIN_ROOM) done(); else failed(new Error("refused")); });
      ws.once("close", (code) => failed(new Error(`closed ${code}`)));
    });
    if (confirm) raw.bytes(new Uint8Array([Protocol.JOIN_ROOM]));
    return raw;
  }
  bytes(b: Uint8Array): void { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(b); }
  say(type: string, message: unknown): void { this.bytes(Buffer.from(getMessageBytes.raw(Protocol.ROOM_DATA, type, message))); }
  sayBytes(type: string, bytes: Uint8Array): void { this.bytes(Buffer.from(getMessageBytes.raw(Protocol.ROOM_DATA_BYTES, type, undefined, bytes))); }
  /** Takes nothing more from the line, so that it fills up on the other side. */
  stopReading(): void { (this.ws as unknown as { _socket: Socket })._socket.pause(); }
  /** Goes the proper way, so that no place is held. */
  bye(): void { this.bytes(new Uint8Array([Protocol.LEAVE_ROOM])); }
  /** No goodbye. */
  cut(): void { this.ws.terminate(); }
}

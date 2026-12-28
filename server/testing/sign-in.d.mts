import type { PlayDropPlayer } from "../player";
/** Reads "dev:<name>@<id>" or "party:<name>@<id>[:room:leader]" the way the host would answer. Throws for anything else. */
export function signIn(token: unknown): PlayDropPlayer;
/** The account number a word stands for. */
export function numberFor(id: string): number;

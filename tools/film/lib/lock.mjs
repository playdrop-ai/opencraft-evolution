/**
 * Locks for the few things that two people filming at the same time share: the prints, a take while it is recorded, and
 * the finished files of a film. The lock itself is macOS's own (O_EXLOCK): the system gives it out together with opening the
 * file, to one program at a time, and takes it back when that program ends, however it ends. The text in the file only
 * tells the others who is at work, so an old file that lies about means nothing and never has to be cleared away.
 */
import { constants, rmSync } from "node:fs";
import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

const mine = new Set();
let watching = false;
/** Whatever ends this program, its locks and its private folders go with it. */
export function atEnd(path) {
  mine.add(path);
  if (watching) return;
  watching = true;
  process.on("exit", () => { for (const p of mine) rmSync(p, { recursive: true, force: true }); });
  for (const [signal, code] of [["SIGTERM", 143], ["SIGHUP", 129], ["SIGINT", 130]]) process.on(signal, () => process.exit(code));
}
export const forget = async (path) => { await rm(path, { recursive: true, force: true }); mine.delete(path); };

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === "EPERM"; } };

const O_EXLOCK = 0x20;
/** The open and locked file, or null while somebody else has it. */
async function take(file) {
  if (process.platform !== "darwin") throw new Error("The rig's locks are those of macOS");
  let hold;
  try { hold = await open(file, constants.O_RDWR | constants.O_CREAT | constants.O_NONBLOCK | O_EXLOCK, 0o644); } catch (error) { if (error.code === "EAGAIN") return null; throw error; }
  // Whoever finishes removes the file. A lock on a file that is no longer the one with this name is worth nothing.
  const [held, named] = [await hold.stat(), await stat(file).catch(() => null)];
  if (named && named.ino === held.ino) return hold;
  await hold.close();
  return take(file);
}

/**
 * Runs `work` while nobody else holds `file`. `what` names the thing in messages. With wait: false it does not wait for
 * its turn but says at once who is at work; `hint` then tells what to do instead.
 */
export async function withLock(file, what, work, { wait = true, hint = "", say = (t) => console.log(t), beat = 400 } = {}) {
  await mkdir(dirname(file), { recursive: true });
  let hold = null;
  for (let told = false; !(hold = await take(file));) {
    let other = null;
    try { other = JSON.parse(await readFile(file, "utf8")); } catch { /* taken in this very moment, or gone again */ }
    const who = other ? `program ${other.pid} holds it since ${other.since}` : "another program has just taken it";
    if (other?.pid === process.pid) throw new Error(`${what} is already locked by this very program`);
    if (!wait) throw new Error(`${what} is in use: ${who}.${hint ? ` ${hint}` : ""}`);
    if (!told) { told = true; say(`waiting for ${what}: ${who}`); }
    await new Promise((done) => setTimeout(done, beat));
  }
  atEnd(file);
  try {
    await hold.truncate(0);
    await hold.write(JSON.stringify({ pid: process.pid, what, since: new Date().toISOString() }), 0);
    return await work();
  } finally { await forget(file); await hold.close(); }
}

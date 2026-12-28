/** The room server of a shared shot: the game's own server/dev.mjs out of the print, with server/clock.mjs loaded into it. */
import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function openServer(print) {
  const { NODE_USE_SYSTEM_CA: _drop, ...env } = process.env;
  const child = fork(join(print.root, "server/dev.mjs"), ["0"], {
    cwd: print.root, stdio: ["ignore", "pipe", "pipe", "ipc"], execArgv: ["--import", pathToFileURL(join(print.root, "tools/film/server/clock.mjs")).href],
    // Land has to be there when a step needs it, however slow the machine is; the room normally spares its beat instead.
    env: { ...env, OC_TUNING: JSON.stringify({ landMs: 2000 }) },
  });
  let said = "", errors = "", ids = 0;
  const open = new Map();
  child.stderr.on("data", (d) => { errors += d; });
  child.on("message", ({ id, value, error }) => { const o = open.get(id); open.delete(id); if (error) o?.failed(new Error(`Room server: ${error}`)); else o?.done(value); });
  child.on("exit", (code) => { for (const o of open.values()) o.failed(new Error(`The room server ended with ${code}:\n${errors}`)); open.clear(); });
  const port = await new Promise((done, failed) => {
    child.stdout.on("data", (d) => { said += d; for (const line of said.split("\n")) try { const m = JSON.parse(line); if (m.ready) done(m.port); } catch { /* half a line, or one of the room's own */ } });
    child.once("exit", () => failed(new Error(`The room server did not start:\n${errors}`)));
  });
  return {
    port,
    ask: (job, order = {}) => new Promise((done, failed) => { const id = ++ids; open.set(id, { done, failed }); child.send({ id, do: job, ...order }); }),
    async close() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = once(child, "exit"), last = setTimeout(() => child.kill("SIGKILL"), 5000);
      child.kill("SIGTERM"); await gone; clearTimeout(last);
    },
  };
}

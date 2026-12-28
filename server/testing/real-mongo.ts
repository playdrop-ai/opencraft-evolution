/**
 * A real MongoDB for the tests that need one. OC_MONGO holds its address, with 127.0.0.1 as the machine and a user who may make others.
 * Every test gets a database that is still empty, and an address whose user may read and write that one and nothing else: PlayDrop too
 * gives each game a database and a user of its own, and an administrator would never notice a right that is missing.
 */
import { MongoClient, type Db } from "mongodb";

export const MONGO = process.env.OC_MONGO ?? "";
/** `db` is the administrator's view of it, to look at what the game has stored. */
export interface RealDatabase { url: string; db: Db; drop(): Promise<void> }

export async function realDatabase(): Promise<RealDatabase> {
  const root = await new MongoClient(MONGO).connect(), db = root.db(`app_${crypto.randomUUID().slice(0, 8)}`), pwd = crypto.randomUUID(), url = new URL(MONGO);
  await db.command({ createUser: "game", pwd, roles: [{ role: "readWrite", db: db.databaseName }] });
  Object.assign(url, { username: "game", password: pwd, pathname: `/${db.databaseName}`, search: "" });
  return { url: url.href, db, drop: async () => { await db.command({ dropAllUsersFromDatabase: 1 }); await db.dropDatabase(); await root.close(); } };
}

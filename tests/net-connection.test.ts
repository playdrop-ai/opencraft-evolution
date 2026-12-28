/** Driver lifecycle without a live server. The live equivalent is tested in net-mongo. */
import { afterEach, describe, expect, it, vi } from "vitest";

const driver = vi.hoisted(() => ({
  close: vi.fn(async () => undefined),
  setup: vi.fn(async (_keys: unknown, _options: unknown) => undefined),
  connect: vi.fn(async () => undefined),
  created: vi.fn((_options: Record<string, unknown>) => undefined),
}));

vi.mock("mongodb", () => ({
  MongoClient: class {
    constructor(_url: string, options: Record<string, unknown>) { driver.created(options); }
    on() {}
    connect = driver.connect;
    close = driver.close;
    db() {
      return { collection: () => ({ createIndex: driver.setup, find: () => ({ toArray: async () => [] }) }) };
    }
  },
}));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); vi.resetModules(); });

describe("starting the world store", () => {
  it("shares the startup, closes a failed pool, then starts a clean one for a retry", async () => {
    vi.stubEnv("PLAYDROP_MONGO_URL", "mongodb://127.0.0.1");
    const { openStore } = await import("../server/store/index");
    driver.setup.mockRejectedValueOnce(new Error("offline"));
    const first = await Promise.allSettled([openStore(), openStore()]);
    expect(first.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(driver.created).toHaveBeenCalledTimes(1);
    expect(driver.close).toHaveBeenCalledTimes(1);
    const [a, b] = await Promise.all([openStore(), openStore()]);
    expect(a).toBe(b);
    expect(a.durable).toBe(true);
    expect(driver.created).toHaveBeenCalledTimes(2);
    expect(driver.close).toHaveBeenCalledTimes(1);
  });

  it("limits pool waits, network stalls and server work independently", async () => {
    vi.stubEnv("PLAYDROP_MONGO_URL", "mongodb://127.0.0.1");
    const { PATIENCE } = await import("../server/store/mongo");
    await (await import("../server/store/index")).openStore();
    const [config] = driver.created.mock.calls[0];
    expect(config).not.toHaveProperty("timeoutMS");
    expect(config.maxPoolSize).toBe(5);
    for (const k of ["serverSelectionTimeoutMS", "connectTimeoutMS", "waitQueueTimeoutMS", "socketTimeoutMS"]) {
      expect(config[k]).toBeGreaterThan(0);
      expect(config[k]).toBeLessThan(PATIENCE);
    }
    const { maxTimeMS } = driver.setup.mock.calls[0][1] as { maxTimeMS: number };
    expect(maxTimeMS).toBeGreaterThan(0);
    expect(maxTimeMS).toBeLessThan(config.socketTimeoutMS as number);
  });
});

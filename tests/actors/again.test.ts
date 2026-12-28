import { afterEach, expect, it, vi } from "vitest";
import { Again } from "../../src/actors/again";

afterEach(() => { vi.useRealTimers(); });

it("keeps a missing player retrying through a long outage and stops at recovery or detachment", () => {
  vi.useFakeTimers();
  const again = new Again();
  let asks = 0;
  const retry = () => { asks++; again.failed("player", "toon", retry, true); };
  again.failed("player", "toon", retry, true);
  vi.advanceTimersByTime(22000);
  expect(asks).toBe(3);
  vi.advanceTimersByTime(44999);
  expect(asks).toBe(3);
  vi.advanceTimersByTime(45001);
  expect(asks).toBe(5);
  again.came("player");
  vi.advanceTimersByTime(90000);
  expect(asks).toBe(5);
  again.failed("player", "toon", retry, true);
  again.forget("toon");
  vi.advanceTimersByTime(90000);
  expect(asks).toBe(5);
  expect(again.has("player")).toBe(false);
});

it("suspends further automatic retries once this look has a fallback", () => {
  vi.useFakeTimers();
  const again = new Again();
  let asks = 0;
  const retry = () => { asks++; again.failed("player", "real", retry, false); };
  again.failed("player", "real", retry, true);
  vi.advanceTimersByTime(300000);
  expect(asks).toBe(3);
  again.chosen("real");
  expect(asks).toBe(4);
  again.forget("real");
});

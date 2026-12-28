/** The report of a worker that calculated for more than a minute. The minute itself would take a minute, so Vitest's giving up is played here. */
import { describe, expect, it } from "vitest";
import { PATIENT, patient, worker, type Line } from "./patient";

const late = (what: string) => new Error(`[vitest-worker]: Timeout calling "${what}"`);
function line(report: () => Promise<unknown>, answers: (() => Promise<number>)[]): Line & { asked: number } {
  const l = { asked: 0, onTaskUpdate: report, getCountOfFailedTests: () => answers[Math.min(l.asked++, answers.length - 1)]() };
  return l;
}

describe("a report that took too long", () => {
  it("counts when the main process answers afterwards", async () => {
    const l = line(async () => { throw late("onTaskUpdate"); }, [async () => { throw late("getCountOfFailedTests"); }, async () => 0]);
    await expect(patient(l).onTaskUpdate([], [])).resolves.toBeUndefined(); expect(l.asked).toBe(2);
  });
  it("is lost when nobody answers any more, or when something else went wrong", async () => {
    const nobody = line(async () => { throw late("onTaskUpdate"); }, [async () => { throw late("getCountOfFailedTests"); }]);
    await expect(patient(nobody).onTaskUpdate()).rejects.toThrow('Timeout calling "onTaskUpdate"'); expect(nobody.asked).toBe(10);
    const broken = line(async () => { throw new Error("no room on the disk"); }, [async () => 0]);
    await expect(patient(broken).onTaskUpdate()).rejects.toThrow("no room"); expect(broken.asked).toBe(0);
    const shut = line(async () => { throw late("onTaskUpdate"); }, [async () => { throw new Error("rpc is closed"); }]);
    await expect(patient(shut).onTaskUpdate()).rejects.toThrow("closed");
  });
  it("is asked after in this worker too, as the setup of every test file sees to", () => {
    expect(Reflect.get(worker.rpc, PATIENT)).toBe(true); expect(Reflect.get(line(async () => 0, []), PATIENT)).toBeUndefined();
  });
});

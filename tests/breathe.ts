/**
 * Runs before every test file. Between two tests the worker gets a turn to read its messages, and a report whose answer had to wait behind
 * a long calculation is asked after instead of ending the run red with every test passed. See patient.ts.
 */
import { afterEach } from "vitest";
import { patient, worker } from "./patient";

worker.rpc = patient(worker.rpc);
const turn = setImmediate;                                                  // the real one, also where a test puts the clock in its own hands
/** Milliseconds. The pause checks nothing, so what a test left behind may take its time in it. */
const PATIENCE = 600_000;
afterEach(() => new Promise<void>((done) => { turn(done); }), PATIENCE);

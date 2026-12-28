/**
 * Everything a client sends passes this one gate. It counts messages in a sliding second, so no burst of any kind can
 * reach the rate at which the host cuts the connection.
 */
import { CLIENT_RATE } from "./limits";

export class SendBudget {
  private sent: number[] = [];
  constructor(private readonly now: () => number, private readonly rate = CLIENT_RATE) {}
  /** Messages sent during the last second. */
  get used(): number { const from = this.now() - 1000; while (this.sent.length && this.sent[0] <= from) this.sent.shift(); return this.sent.length; }
  /** Books one message if there is room for it and `keep` more. */
  take(keep = 0): boolean {
    if (this.used + keep >= this.rate) return false;
    this.sent.push(this.now());
    return true;
  }
}

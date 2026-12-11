import { browser } from 'wxt/browser';
import type { Currency, Wait } from './gate';
import type { DecisionKind } from './state';

export type GateWrite =
  | { type: 'gate:start'; wait: Wait }
  | { type: 'gate:continueOnce'; host: string; replayId: string }
  | { type: 'gate:decide'; kind: DecisionKind; host: string; amount: number; waitStartedAt?: number; currency?: Currency;
      pausedReceipt?: { amount: number; currency: Currency }; replayId?: string };

// An obsolete decision returns null. A storage failure rejects the request.
export async function writeGate(message: GateWrite): Promise<number | null> {
  const reply = await browser.runtime.sendMessage(message);
  if (!reply?.ok) throw new Error('Could not save checkout state.');
  return reply.value;
}

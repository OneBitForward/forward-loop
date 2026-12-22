import { setTimeout as sleep } from 'node:timers/promises';
import { TelegramError } from './telegram-client.js';

export async function watchTelegram(cycle, { signal, report, delay = sleep }) {
  let failures = 0;
  while (!signal.aborted) {
    let waitMs = 1000;
    try {
      const result = await cycle();
      failures = 0;
      if (result.received || result.delivery !== 'none') report(result);
      if (result.delivery === 'rate-limited') {
        waitMs = (result.retryAfterSeconds ?? 60) * 1000;
      }
    } catch (error) {
      // A revoked token, a competing poller or an invalid configuration needs an operator.
      if (!(error instanceof TelegramError) || error.kind === 'rejected') throw error;
      failures++;
      waitMs = error.kind === 'rate-limited'
        ? (error.retryAfterSeconds ?? 60) * 1000
        : Math.min(60_000, 1000 * (2 ** Math.min(failures, 6)));
      report({ poll: error.kind, retryInMs: waitMs });
    }
    try {
      if (!signal.aborted) await delay(waitMs, undefined, { signal });
    } catch (error) {
      if (!signal.aborted || error.name !== 'AbortError') throw error;
    }
  }
}

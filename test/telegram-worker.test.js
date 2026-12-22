import assert from 'node:assert/strict';
import test from 'node:test';
import { TelegramError } from '../src/messaging/telegram-client.js';
import { watchTelegram } from '../src/messaging/telegram-worker.js';

test('worker backs off for poll outages and provider rate limits, then stops on request', async () => {
  const shutdown = new AbortController();
  const waits = [];
  const reports = [];
  let call = 0;
  const cycle = async () => {
    call++;
    if (call < 3) throw new TelegramError('uncertain');
    if (call === 3) throw new TelegramError('rate-limited', 8);
    if (call === 4) return { received: 0, delivery: 'rate-limited', retryAfterSeconds: 7 };
    if (call === 5) throw new TelegramError('uncertain');
    shutdown.abort();
    return { received: 1, delivery: 'sent' };
  };
  await watchTelegram(cycle, {
    signal: shutdown.signal, report: result => reports.push(result),
    delay: async ms => waits.push(ms),
  });
  assert.equal(call, 6);
  assert.deepEqual(waits, [2000, 4000, 8000, 7000, 2000]);
  assert.deepEqual(reports.at(-1), { received: 1, delivery: 'sent' });
});

test('worker stops when the provider rejects polling', async () => {
  await assert.rejects(watchTelegram(async () => { throw new TelegramError('rejected'); }, {
    signal: new AbortController().signal,
    report: () => assert.fail('Unexpected retry'),
    delay: () => assert.fail('Unexpected wait'),
  }), /rejected/);
});

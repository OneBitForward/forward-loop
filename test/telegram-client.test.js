import assert from 'node:assert/strict';
import test from 'node:test';
import { telegramClient } from '../src/messaging/telegram-client.js';

const token = '123:fake-token';

test('polling preserves the offset and sends are plain text with paid delivery disabled', async () => {
  const calls = [];
  const client = telegramClient(token, async (url, options) => {
    calls.push({ url, ...options, body: JSON.parse(options.body) });
    return Response.json({ ok: true, result: url.endsWith('/getUpdates')
      ? [{ update_id: 6 }] : { message_id: 12 } });
  });
  assert.deepEqual(await client.poll(6), [{ update_id: 6 }]);
  assert.equal(await client.sendText(123, 'Project status'), 12);
  assert.equal(calls[0].url, 'https://api.telegram.org/bot123:fake-token/getUpdates');
  assert.equal(calls[0].redirect, 'error');
  assert.deepEqual(calls[0].body, { offset: 6, timeout: 15, allowed_updates: ['message'] });
  assert.deepEqual(calls[1].body, {
    chat_id: 123, text: 'Project status', allow_paid_broadcast: false, link_preview_options: { is_disabled: true },
  });
});

test('delivery errors distinguish retry delays, rejection, and uncertain completion', async () => {
  const outcomes = [
    [async () => Response.json({ ok: false, error_code: 429, parameters: { retry_after: 7 } }, { status: 429 }), 'rate-limited', 7],
    [async () => Response.json({ ok: false, error_code: 403 }, { status: 403 }), 'rejected'],
    [async () => Response.json({}, { status: 429 }), 'uncertain'],
    [async () => Response.json({}, { status: 503 }), 'uncertain'],
    [async () => Response.json({ ok: true, result: {} }), 'uncertain'],
    [async () => { throw Error(token); }, 'uncertain'],
  ];
  for (const [fetcher, kind, retryAfterSeconds] of outcomes) {
    await assert.rejects(telegramClient(token, fetcher).sendText(1, 'Status'), error => {
      assert.equal(error.kind, kind);
      assert.equal(error.retryAfterSeconds, retryAfterSeconds);
      assert.ok(!error.message.includes(token) && error.cause === undefined);
      return true;
    });
  }
});

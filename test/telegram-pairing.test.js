import assert from 'node:assert/strict';
import test from 'node:test';
import { findTelegramPairing } from '../src/messaging/telegram-pairing.js';

const challenge = 'pair-demo-123';
const update = (id, { type = 'private', text = challenge, bot = false } = {}) => ({
  message: { text, chat: { id, type }, from: { id, is_bot: bot } },
});

test('pairing requires one unique matching human in a private chat', () => {
  assert.deepEqual(findTelegramPairing([
    update(4, { type: 'group' }), update(5, { bot: true }), update(6, { text: 'pair-other' }),
    update(7), update(7),
  ], challenge), { chatId: 7, userId: 7 });
  assert.throws(() => findTelegramPairing([update(7), update(8)], challenge), /exactly one/);
  assert.throws(() => findTelegramPairing([], challenge), /exactly one/);
  assert.throws(() => findTelegramPairing([], 'short'), /eight characters/);
});

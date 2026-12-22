import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { telegramCycle } from '../src/messaging/telegram-cycle.js';
import { listTelegramNotes, TelegramJournal } from '../src/messaging/telegram-journal.js';
import { TelegramError } from '../src/messaging/telegram-client.js';

const pairing = { botId: '123', chatId: 123, userId: 456, projectId: 'reminders' };
const quietHours = { timeZone: 'Europe/Bucharest', start: '22:00', end: '08:00' };

test('cycle sends one paired status reply, persists its cursor and ignores duplicate updates', async context => {
  const journal = new TelegramJournal(':memory:', pairing);
  context.after(() => journal.close());
  const message = { update_id: 7, message: {
    chat: { id: 123, type: 'private' }, from: { id: 456, is_bot: false }, text: '/status',
  } };
  const offsets = [];
  const sends = [];
  const client = {
    async poll(offset) {
      offsets.push(offset);
      return offset === null ? [message] : [];
    },
    async sendText(chatId, text) {
      sends.push([chatId, text]);
      return 10;
    },
  };
  const store = {
    projectReviewStatus: () => ({ projectName: 'Reminders', pending: 1, decided: 0 }),
    listProposals: () => [{ id: 1, revision: 1, outcome: null }],
    listNotifications: () => [],
  };
  const config = { journal, store, client, pairing, quietHours };
  assert.deepEqual(await telegramCycle(config), { received: 1, delivery: 'sent' });
  assert.deepEqual(await telegramCycle(config), { received: 0, delivery: 'none' });
  assert.deepEqual(await telegramCycle(config), { received: 1, delivery: 'none' });
  assert.deepEqual(offsets, [null, 8, null]);
  assert.deepEqual(sends, [[123, 'Reminders · Review status\nAwaiting review: 1\nDecided: 0']]);
});

test('an uncertain send is not repeated and a resolved request is suppressed', async context => {
  const journal = new TelegramJournal(':memory:', pairing);
  context.after(() => journal.close());
  const now = () => new Date('2026-01-12T10:00:00Z');
  const sent = [];
  const candidate = { id: 1, kind: 'blocker', eventKey: '1/1', message: 'Decision needed' };
  const store = {
    projectReviewStatus: () => ({ projectName: 'Reminders', pending: 1, decided: 0 }),
    listProposals: () => [{ id: 1, revision: 1, outcome: null }],
    listNotifications: () => [candidate],
  };
  const client = {
    poll: async () => [],
    async sendText(chatId, text) {
      sent.push([chatId, text]);
      throw new TelegramError('uncertain');
    },
  };
  const config = { journal, store, client, pairing, quietHours, now };
  assert.equal((await telegramCycle(config)).delivery, 'uncertain');
  assert.equal((await telegramCycle(config)).delivery, 'none');
  journal.enqueueNotification(2, 123, 'Resolved', now().getTime());
  assert.equal((await telegramCycle(config)).delivery, 'expired');
  assert.deepEqual(sent, [[123, 'Decision needed']]);
});

test('the pilot resumes after a restart without duplicating a saved Telegram note or acknowledgement', async context => {
  const temp = mkdtempSync(join(tmpdir(), 'telegram-cycle-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, 'journal.sqlite');
  const message = { update_id: 7, message: {
    chat: { id: 123, type: 'private' }, from: { id: 456, is_bot: false }, text: '/note Check the time picker',
  } };
  const sent = [];
  const client = {
    poll: async offset => offset === null ? [message] : [],
    async sendText(chatId, text) {
      sent.push({ chatId, text });
      return 10;
    },
  };
  const store = {
    projectReviewStatus: () => ({ projectName: 'Reminders', pending: 1, decided: 0 }),
    listProposals: () => [{ id: 1, revision: 1, outcome: null }],
    listNotifications: () => [],
  };
  async function runCycles(count) {
    const journal = new TelegramJournal(path, pairing);
    try {
      for (let index = 0; index < count; index++) await telegramCycle({ journal, store, client, pairing, quietHours });
    } finally { journal.close(); }
  }
  await runCycles(1);
  await runCycles(2);
  assert.deepEqual(sent, [{ chatId: 123, text: 'Saved to Forward Loop for Reminders.' }]);
  assert.deepEqual(listTelegramNotes(path).notes.map(item => item.note), ['Check the time picker']);
});

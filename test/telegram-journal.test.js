import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { listTelegramNotes, TelegramJournal } from '../src/messaging/telegram-journal.js';

const pairing = { botId: '123', chatId: 123, userId: 456, projectId: 'reminders' };
const reply = () => ({ chatId: 123, text: 'Saved', note: 'Project note' });

test('polling cursor and reply commit together, with restart and duplicate protection', context => {
  const temp = mkdtempSync(join(tmpdir(), 'telegram-journal-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, 'journal.sqlite');
  let journal = new TelegramJournal(path, pairing);
  try {
    assert.throws(() => journal.recordBatch(null, [{ update_id: 7 }, { update_id: -1 }], reply, 10), /Invalid/);
    assert.throws(() => journal.recordBatch(null, [{ update_id: 7 }],
      () => ({ ...reply(), chatId: 789 }), 10), /paired chat/);
    assert.throws(() => journal.enqueueNotification(1, 789, 'Wrong chat', 10), /paired chat/);
    assert.equal(journal.offset(), null);
    assert.equal(journal.claim(10), null);
    assert.deepEqual(listTelegramNotes(path).notes, []);
    assert.equal(journal.recordBatch(null, [{ update_id: 7 }], reply, 10), 8);
  } finally {
    journal.close();
  }
  journal = new TelegramJournal(path, pairing);
  context.after(() => journal.close());
  assert.equal(journal.offset(), 8);
  assert.throws(() => new TelegramJournal(path, { ...pairing, userId: 789 }), /different bot or pairing/);
  assert.equal(journal.recordBatch(8, [], reply, 10), null);
  assert.equal(journal.recordBatch(null, [{ update_id: 7 }, { update_id: 3 }], reply, 10), 8);
  assert.deepEqual(listTelegramNotes(path), { projectId: 'reminders', notes: [
    { updateId: 3, note: 'Project note', receivedAt: 10 },
    { updateId: 7, note: 'Project note', receivedAt: 10 },
  ] });
  assert.equal(journal.claim(10).key, 'reply/7');
  assert.equal(journal.claim(10).key, 'reply/3');
  assert.equal(journal.claim(10), null);
});

test('claimed deliveries cannot be retried accidentally after a restart', context => {
  const temp = mkdtempSync(join(tmpdir(), 'telegram-journal-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, 'journal.sqlite');
  let journal = new TelegramJournal(path, pairing);
  try {
    assert.equal(journal.enqueueNotification(1, 123, 'Digest', 10), true);
    assert.equal(journal.claim(10).key, 'notification/1');
  } finally {
    journal.close();
  }
  journal = new TelegramJournal(path, pairing);
  context.after(() => journal.close());
  assert.equal(journal.enqueueNotification(1, 123, 'Digest', 11), false);
  assert.equal(journal.claim(11), null);
  assert.equal(journal.defer('notification/1', 100), true);
  assert.equal(journal.claim(99), null);
  assert.equal(journal.claim(100).key, 'notification/1');
  assert.equal(journal.markSent('notification/1', 51), true);
  assert.equal(journal.defer('notification/1', 200), false);
  assert.equal(journal.claim(200), null);
});

test('the read-only inbox works on a journal created before notes were added', context => {
  const temp = mkdtempSync(join(tmpdir(), 'telegram-legacy-'));
  context.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, 'journal.sqlite');
  new TelegramJournal(path, pairing).close();
  const old = new DatabaseSync(path);
  try { old.exec('DROP TABLE telegram_notes'); } finally { old.close(); }
  assert.deepEqual(listTelegramNotes(path), { projectId: 'reminders', notes: [] });
});

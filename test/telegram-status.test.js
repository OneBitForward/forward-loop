import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { EvidenceStore } from '../src/evidence-store.js';
import { telegramStatusReply } from '../src/messaging/telegram-status.js';

const pairing = { projectId: 'reminders', chatId: 123, userId: 456 };
const incoming = {
  update_id: 1,
  message: { chat: { id: 123, type: 'private' }, from: { id: 456, is_bot: false }, text: '/status' },
};

test('status reveals only the paired project and leaves its decisions unchanged', context => {
  const store = new EvidenceStore(':memory:');
  context.after(() => store.close());
  function createProject(id, name) {
    store.addProject(id, name);
    const fixture = path => JSON.parse(readFileSync(new URL('../fixtures/' + path, import.meta.url), 'utf8'));
    store.intakeEvidence(id, fixture('reminders-clock-change.json'));
    return store.createProposal(id, 'scheduling/ambiguous-local-time', fixture('reminders-proposal.json')).id;
  }
  const proposal = createProject('reminders', 'Reminders');
  createProject('other', 'Other');
  assert.deepEqual(telegramStatusReply(store, pairing, incoming), {
    updateId: 1, chatId: 123, text: 'Reminders · Review status\nAwaiting review: 1\nDecided: 0',
  });
  assert.equal(store.showProposal('reminders', proposal).revisions[0].decision, null);
  store.decideProposal('reminders', proposal, 1, 'approved', 'Reviewed');
  assert.match(telegramStatusReply(store, pairing, incoming).text, /Awaiting review: 0\nDecided: 1/);
});

test('wrong chats, wrong senders and other commands never query project data', () => {
  const store = { projectReviewStatus() { assert.fail('Unexpected project access'); } };
  for (const patch of [
    { from: { id: 789, is_bot: false } },
    { from: { id: 456, is_bot: true } },
    { chat: { id: 789, type: 'private' } },
    { chat: { id: 123, type: 'group' } },
    { text: '/status other' },
    { text: '/approve' },
    { text: 10 },
  ]) assert.equal(telegramStatusReply(store, pairing, { ...incoming, message: { ...incoming.message, ...patch } }), null);
  assert.equal(telegramStatusReply(store, pairing, null), null);
  assert.throws(() => telegramStatusReply(store, { ...pairing, userId: '456' }, incoming), /Telegram pairing/);
});

test('only the paired chat can submit an explicit short project note', async () => {
  const { telegramProjectReply } = await import('../src/messaging/telegram-status.js');
  const store = { projectReviewStatus: () => ({ projectName: 'Reminders' }) };
  const submit = text => ({ ...incoming, message: { ...incoming.message, text } });
  assert.equal(telegramProjectReply(store, pairing, submit('Use the picker first')), null);
  const reply = telegramProjectReply(store, pairing, submit('/note Use the picker first'));
  assert.equal(reply.note, 'Use the picker first');
  assert.match(reply.text, /Saved to Forward Loop/);
  assert.equal(telegramProjectReply(store, pairing, submit('/note ' + 'x'.repeat(2001))).note, undefined);
  assert.equal(telegramProjectReply(store, { ...pairing, userId: 789 }, submit('/note Wrong sender')), null);
});

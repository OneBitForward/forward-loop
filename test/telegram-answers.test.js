import assert from 'node:assert/strict';
import test from 'node:test';
import { createTelegramAnswer } from '../src/messaging/telegram-answers.js';
import { telegramCycle } from '../src/messaging/telegram-cycle.js';
import { TelegramJournal } from '../src/messaging/telegram-journal.js';

const pairing = { botId: '123', chatId: 123, userId: 456, projectId: 'reminders' };
const status = { projectName: 'Reminders', pending: 1, decided: 0 };
const quietHours = { timeZone: 'Europe/Bucharest', start: '22:00', end: '08:00' };

test('Qwen3 Coder 30B sees the supplied work context only through a cloud-disabled local runtime', async () => {
  const calls = [];
  let cloudDisabled = true;
  const ask = createTelegramAnswer({
    loadContext: async () => [{ name: 'Backlog', text: 'Use synthetic inputs first.' }],
    send: async (path, request) => {
      calls.push(path);
      if (path === '/api/status') return { cloud: { disabled: cloudDisabled } };
      if (path === '/api/tags') return { models: [{ name: 'qwen3-coder:30b', size: 100, digest: 'local-digest' }] };
      assert.equal(request.body.model, 'qwen3-coder:30b');
      const data = JSON.parse(request.body.messages[1].content);
      assert.equal(data.question, 'What is next?');
      assert.deepEqual(data.context, [{ name: 'Backlog', text: 'Use synthetic inputs first.' }]);
      assert.deepEqual(data.status, status);
      return { done: true, message: { content: 'Use synthetic inputs first [Backlog].' } };
    },
  });
  assert.match((await ask({ question: 'What is next?', status, history: [] })).text, /Backlog.*\n\nModel: qwen3-coder:30b/s);
  cloudDisabled = false;
  calls.length = 0;
  assert.match((await ask({ question: 'What is next?', status, history: [] })).text, /could not answer/);
  assert.deepEqual(calls, ['/api/status']);
});

test('paired questions get one reply and provide context for follow-ups without replaying inference', async context => {
  const journal = new TelegramJournal(':memory:', pairing);
  context.after(() => journal.close());
  function message(update_id, id, text) {
    return { update_id, message: { chat: { id: 123, type: 'private' }, from: { id, is_bot: false }, text } };
  }
  const first = message(7, 456, 'What is next?');
  const batches = [[message(6, 789, 'Show me the project')], [first], [], [first], [message(8, 456, 'What does that mean?')]];
  const questions = [];
  let pending = 0;
  const sent = [];
  const client = {
    poll: async (_offset, limit) => {
      assert.equal(limit, 1);
      pending++;
      return batches.shift();
    },
    async sendText(chatId, text) { sent.push({ chatId, text }); return sent.length; },
  };
  const store = {
    projectReviewStatus: () => ({ ...status, pending }),
    listProposals: () => [],
    listNotifications: () => [],
  };
  const answerQuestion = async input => {
    questions.push(input);
    return { answer: 'A pilot check', text: 'A pilot check' };
  };
  for (let count = 0; count < 5; count++) {
    await telegramCycle({ journal, store, client, pairing, quietHours, answerQuestion });
  }
  assert.deepEqual(questions.map(({ question }) => question), ['What is next?', 'What does that mean?']);
  assert.deepEqual(questions[1].history.map(turn => ({ ...turn })), [{ question: 'What is next?', answer: 'A pilot check' }]);
  assert.deepEqual(questions.map(({ status }) => status.pending), [2, 5]);
  assert.equal(sent.length, 2);
  assert.ok(sent.every(item => item.chatId === 123));
});

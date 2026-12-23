import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatGPTUsagePaused } from '../src/messaging/codex-conversation.js';
import { createTelegramAnswer } from '../src/messaging/telegram-answers.js';
import { telegramCycle } from '../src/messaging/telegram-cycle.js';
import { TelegramJournal } from '../src/messaging/telegram-journal.js';

const pairing = { botId: '123', chatId: 123, userId: 456, projectId: 'reminders' };
const status = { projectName: 'Reminders', pending: 1, decided: 0 };
const quietHours = { timeZone: 'Europe/Bucharest', start: '22:00', end: '08:00' };

test('Codex receives only the question, project references, status and bounded recent context', async () => {
  let available = true;
  const ask = createTelegramAnswer({
    loadContext: async () => [{ name: 'Backlog', text: 'Use synthetic inputs first.' }],
    converse: async prompt => {
      if (!available) throw new Error('Codex unavailable');
      const data = JSON.parse(prompt.split('\n').at(-1));
      assert.equal(data.question, 'What is next?');
      assert.deepEqual(data.context, [{ name: 'Backlog', text: 'Use synthetic inputs first.' }]);
      assert.deepEqual(data.status, status);
      return 'Use synthetic inputs first [Backlog].';
    },
  });
  assert.match((await ask({ question: 'What is next?', status, history: [] })).text, /Backlog.*\n\nCodex · Forward Loop/s);
  available = false;
  const fallback = await ask({ question: 'What is next?', status, history: [] });
  assert.match(fallback.text, /Codex could not answer/);
  assert.equal(fallback.answer, undefined);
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


test('plan limits route the same bounded context to labeled local inference', async () => {
  let received;
  const ask = createTelegramAnswer({
    loadContext: async () => [{ name: 'Backlog', text: 'Use synthetic inputs first.' }],
    converse: async () => { throw new ChatGPTUsagePaused(); },
    fallback: async prompt => {
      received = JSON.parse(prompt);
      return 'Use synthetic inputs first [Backlog].';
    },
  });
  const reply = await ask({ question: 'What is next?', status, history: [] });
  assert.equal(received.question, 'What is next?');
  assert.deepEqual(received.status, status);
  assert.match(reply.text, /Local Qwen3 Coder 30B · ChatGPT plan limit/);
  assert.equal(reply.answer, 'Use synthetic inputs first [Backlog].');
});

test('other Codex failures do not route through the local model', async () => {
  let fallbackCalls = 0;
  const ask = createTelegramAnswer({
    loadContext: async () => [],
    converse: async () => { throw new Error('Temporary inference failure'); },
    fallback: () => { fallbackCalls++; },
  });
  assert.match((await ask({ question: 'Help', status, history: [] })).text, /Codex could not answer/);
  assert.equal(fallbackCalls, 0);
});

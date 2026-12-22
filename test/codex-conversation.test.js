import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationalReply } from '../src/messaging/codex-conversation.js';

const stream = (...events) => events.map(event => JSON.stringify(event)).join('\n');
const completed = { type: 'turn.completed' };
const final = { type: 'item.completed', item: { type: 'agent_message', phase: 'final_answer', text: 'Ready.' } };

test('only the final conversational answer is returned', () => {
  assert.equal(conversationalReply(stream(
    { type: 'thread.started' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'reasoning', text: 'Internal' } },
    { type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'Progress' } },
    final, completed,
  )), 'Ready.');
});

test('tool activity and interrupted responses are excluded from Telegram', () => {
  assert.throws(() => conversationalReply(stream(
    { type: 'item.started', item: { type: 'mcp_tool_call' } }, final, completed,
  )), /unexpected conversation event/);
  assert.throws(() => conversationalReply(stream(final)), /no final reply/);
});

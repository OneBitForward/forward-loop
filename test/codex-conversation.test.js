import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatGPTUsagePaused, runCodexConversation } from '../src/messaging/codex-conversation.js';

const completed = {
  type: 'response.completed',
  response: {
    status: 'completed',
    output: [
      { type: 'reasoning', summary: [{ text: 'Internal' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Ready.' }] },
    ],
  },
};

function provider(events) {
  return {
    getAccessToken: async () => 'fixture-token',
    fetcher: async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer fixture-token');
      if (String(url).endsWith('/models')) {
        return Response.json({ models: [
          { slug: 'fixture-general', visibility: 'list' }, { slug: 'fixture-codex', visibility: 'list' },
        ] });
      }
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.deepEqual(JSON.parse(options.body), {
        model: 'fixture-codex', input: [{ role: 'user', content: 'Synthetic question' }],
        store: false, stream: true,
      });
      return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    },
  };
}

test('ChatGPT plan inference uses a streamed text request and grants no tools', async () => {
  assert.equal(await runCodexConversation('Synthetic question', provider([completed])), 'Ready.');
});

test('tool outputs and interrupted streams are rejected', async () => {
  const output = [{ type: 'function_call' }, ...completed.response.output];
  for (const events of [[{ ...completed, response: { ...completed.response, output } }], []]) {
    await assert.rejects(runCodexConversation('Synthetic question', provider(events)),
      /unexpected conversation item|did not complete/);
  }
});

test('a streamed plan limit pauses further requests to ChatGPT', async () => {
  const events = [{ type: 'response.failed', response: {
    error: { code: 'subscription_sharing_usage_limit_exceeded' },
  } }];
  await assert.rejects(runCodexConversation('Synthetic question', provider(events)),
    ChatGPTUsagePaused);
  await assert.rejects(runCodexConversation('Synthetic question', {
    getAccessToken: () => assert.fail('Paused provider was contacted'),
  }), ChatGPTUsagePaused);
});

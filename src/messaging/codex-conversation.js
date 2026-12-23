import OpenAI from 'openai';
import { chatgptAccessToken, resource } from './chatgpt-session.js';

function conversationalReply(response) {
  if (response?.status !== 'completed' || !Array.isArray(response.output)) {
    throw new Error('Codex did not complete its response');
  }
  const texts = [];
  for (const item of response.output) {
    if (item.type === 'reasoning') continue;
    if (item.type !== 'message' || item.role !== 'assistant' || !Array.isArray(item.content)) {
      throw new Error('Codex produced an unexpected conversation item');
    }
    for (const part of item.content) {
      if (part.type === 'output_text' && typeof part.text === 'string') texts.push(part.text);
      else if (part.type === 'refusal' && typeof part.refusal === 'string') texts.push(part.refusal);
      else throw new Error('Codex produced unexpected message content');
    }
  }
  const reply = texts.join('\n').trim();
  if (!reply) throw new Error('Codex produced no final reply');
  return reply;
}

export async function runCodexConversation(prompt, {
  getAccessToken = chatgptAccessToken, fetcher = fetch,
} = {}) {
  const token = await getAccessToken();
  const catalog = await fetcher(resource + '/models', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!catalog.ok) throw new Error('ChatGPT models are unavailable');
  const models = (await catalog.json()).models?.filter(model => model.visibility === 'list') ?? [];
  const model = models.find(candidate => /codex/i.test(candidate.slug)) ?? models[0];
  if (!model?.slug) throw new Error('ChatGPT has no available conversation model');

  const client = new OpenAI({
    apiKey: token, baseURL: resource, maxRetries: 0, timeout: 90_000, logLevel: 'off',
    fetch: (url, options) => fetcher(url, { ...options, redirect: 'error' }),
  });
  const stream = await client.responses.create({
    model: model.slug,
    input: [{ role: 'user', content: prompt }],
    store: false,
    stream: true,
  }, { signal: AbortSignal.timeout(90_000) });
  for await (const event of stream) {
    if (event.type === 'response.completed') return conversationalReply(event.response);
    if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) break;
  }
  throw new Error('Codex did not complete its response');
}

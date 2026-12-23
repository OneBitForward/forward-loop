import OpenAI from 'openai';
import { chatgptAccessToken, ChatGPTSignInRequired, resource } from './chatgpt-session.js';

export class ChatGPTUsagePaused extends Error {}

let pausedUntil = 0;

function checkProviderError(code, status) {
  if (status === 401) throw new ChatGPTSignInRequired();
  if (code === 'subscription_sharing_usage_limit_exceeded') {
    // Limit calls while the provider is rejecting them, regardless of the account's reset time.
    pausedUntil = Date.now() + 5 * 60_000;
    throw new ChatGPTUsagePaused();
  }
}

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
  if (Date.now() < pausedUntil) throw new ChatGPTUsagePaused();
  const token = await getAccessToken();
  const catalog = await fetcher(resource + '/models', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!catalog.ok) {
    const body = await catalog.json().catch(() => null);
    checkProviderError(body?.error?.code, catalog.status);
    throw new Error('ChatGPT models are unavailable');
  }
  const models = (await catalog.json()).models?.filter(model => model.visibility === 'list') ?? [];
  const model = models.find(candidate => /codex/i.test(candidate.slug)) ?? models[0];
  if (!model?.slug) throw new Error('ChatGPT has no available conversation model');

  const client = new OpenAI({
    apiKey: token, baseURL: resource, maxRetries: 0, timeout: 90_000, logLevel: 'off',
    fetch: (url, options) => fetcher(url, { ...options, redirect: 'error' }),
  });
  try {
    const stream = await client.responses.create({
      model: model.slug,
      input: [{ role: 'user', content: prompt }],
      store: false,
      stream: true,
    }, { signal: AbortSignal.timeout(90_000) });
    for await (const event of stream) {
      if (event.type === 'response.completed') return conversationalReply(event.response);
      if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) {
        checkProviderError(event.response?.error?.code ?? event.code);
        break;
      }
    }
  } catch (error) {
    checkProviderError(error.code, error.status);
    throw error;
  }
  throw new Error('Codex did not complete its response');
}

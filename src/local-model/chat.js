import { ollamaRequest } from './ollama.js';

export class LocalChatError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}

function isLocalModel(entry) {
  return typeof entry?.name === 'string' && entry.name.length > 0
    && Number.isSafeInteger(entry.size) && entry.size > 0
    && typeof entry.digest === 'string' && entry.digest.length > 0
    && !entry.remote_host && !entry.remote_model
    && !/(^|[:/-])cloud($|[:/-])/i.test(entry.name);
}

const coderModels = new Set(['qwen3-coder:30b', 'qwen3-coder:30b-64k']);

export const questionLimit = 4000;

export function createLocalChat(send = ollamaRequest) {
  let busy = false;

  async function listModels() {
    try {
      const result = await send('/api/tags');
      if (!Array.isArray(result?.models)) throw new Error('Invalid model list');
      return [...new Set(result.models.filter(isLocalModel).map(entry => entry.name))].sort();
    } catch {
      throw new LocalChatError('Ollama is unavailable. Start it on this Mac and reload this page.');
    }
  }

  return {
    listModels,
    async ask(model, input) {
      const question = typeof input === 'string' ? input.trim() : '';
      if (!question || question.length > questionLimit || question.includes('\0')) {
        throw new LocalChatError(`Enter a question of 1 to ${questionLimit} characters.`, 400);
      }
      if (busy) throw new LocalChatError('A local model is already answering. Try again when it finishes.', 429);
      busy = true;
      try {
        if (!(await listModels()).includes(model)) {
          throw new LocalChatError('Choose an installed local model.', 400);
        }
        let result;
        try {
          result = await send('/api/chat', {
            timeout: 90_000,
            body: {
              model, stream: false, keep_alive: 0,
              // Keep reasoning in Ollama's separate field for this model.
              think: model === 'qwen3:4b',
              options: { num_ctx: coderModels.has(model) ? 65_536 : 8192, num_predict: 1024 },
              messages: [{ role: 'user', content: question }],
            },
          });
        } catch {
          throw new LocalChatError('Ollama could not finish this answer. Try a shorter question or a smaller model.');
        }
        const text = result?.message?.content;
        if (result?.done !== true || typeof text !== 'string' || !text.trim()) {
          throw new LocalChatError('Ollama returned no answer. Try a shorter question or another model.');
        }
        return { text, limited: result.done_reason === 'length' };
      } finally {
        busy = false;
      }
    },
  };
}

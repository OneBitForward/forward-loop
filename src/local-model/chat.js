import { request } from 'node:http';

export class LocalChatError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.status = status;
  }
}

// Direct loopback HTTP avoids redirects and environment proxy settings.
function ollamaRequest(path, { body, timeout } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const call = request({
      hostname: '127.0.0.1',
      port: 11434,
      path,
      method: payload === undefined ? 'GET' : 'POST',
      agent: false,
      signal: AbortSignal.timeout(timeout ?? 3000),
      headers: payload === undefined ? undefined : {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, async response => {
      try {
        if (response.statusCode !== 200) throw new Error('Ollama request failed');
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 1_048_576) throw new Error('Ollama response too large');
          chunks.push(chunk);
        }
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    call.on('error', reject);
    call.end(payload);
  });
}

function isLocalModel(entry) {
  return typeof entry?.name === 'string' && entry.name.length > 0
    && Number.isSafeInteger(entry.size) && entry.size > 0
    && typeof entry.digest === 'string' && entry.digest.length > 0
    && !entry.remote_host && !entry.remote_model
    && !/(^|[:/-])cloud($|[:/-])/i.test(entry.name);
}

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
        // Some Qwen3 4B builds need the prompt switch as well as think: false.
        const prompt = model === 'qwen3:4b' ? question + '\n/no_think' : question;
        let result;
        try {
          result = await send('/api/chat', {
            timeout: 90_000,
            body: {
              model, stream: false, think: false, keep_alive: 0,
              options: { num_ctx: 8192, num_predict: 1024 },
              messages: [{ role: 'user', content: prompt }],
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

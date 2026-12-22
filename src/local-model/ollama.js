import { request } from 'node:http';

// Direct loopback HTTP avoids redirects and environment proxy settings.
export function ollamaRequest(path, { body, timeout } = {}) {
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

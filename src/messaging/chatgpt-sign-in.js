import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  exchangeChatGPTToken, issuer, readCredential, resource, sessionDirectory,
  updateTokens, withSessionLock, writeCredential,
} from './chatgpt-session.js';

const callbackPath = '/auth/callback';
const dynamicClient = 'dynamic_agent_client';
const jwks = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'));
const randomValue = () => randomBytes(32).toString('base64url');

export async function connectChatGPT({
  directory = sessionDirectory,
  openBrowser,
  fetcher = fetch,
  signal,
  verifyIdToken = (token, audience) => jwtVerify(token, jwks, {
    issuer, audience, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'nonce'],
  }),
} = {}) {
  return withSessionLock(directory, async () => {
    const saved = await readCredential(directory, 'session.json');
    let hostId = await readCredential(directory, 'host.json');
    if (!hostId) {
      hostId = 'urn:uuid:' + randomUUID();
      await writeCredential(directory, 'host.json', hostId);
    }
    const state = randomValue();
    const nonce = randomValue();
    const verifier = randomValue();
    const clientId = saved?.clientId ?? dynamicClient;
    let callback;
    const authorizing = new Promise(resolve => { callback = resolve; });
    const server = createServer((request, response) => {
      const url = URL.parse(request.url, 'http://127.0.0.1');
      if (request.method !== 'GET' || request.headers.host !== '127.0.0.1:' + server.address().port
        || url?.pathname !== callbackPath
        || url.searchParams.get('state') !== state) {
        response.writeHead(400).end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', Connection: 'close',
      }).end('Return to the Forward Loop terminal for the sign-in result.');
      callback(url.searchParams);
    });
    server.listen(0, '127.0.0.1');
    const cancel = () => callback(null);
    const expire = setTimeout(cancel, 300_000);
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      await once(server, 'listening');
      const redirectUri = 'http://127.0.0.1:' + server.address().port + callbackPath;
      const authorize = new URL(issuer + '/api/accounts/authorize');
      authorize.search = new URLSearchParams({
        client_id: clientId, ext_agent_host_id: hostId,
        ...(saved ? {} : { agent_name_hint: 'Forward Loop' }),
        response_type: 'code', redirect_uri: redirectUri, resource, state, nonce,
        scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      signal?.throwIfAborted();
      await openBrowser(authorize.href);
      const params = await authorizing;
      if (!params || params.has('error') || !params.get('code')) {
        throw new Error('ChatGPT sign-in was declined or expired');
      }
      const issuedId = params.get('client_id') ?? saved?.clientId;
      if (!issuedId || issuedId === dynamicClient || (saved && issuedId !== saved.clientId)) {
        throw new Error('ChatGPT sign-in returned an unexpected registration');
      }
      const tokens = await exchangeChatGPTToken({
        grant_type: 'authorization_code', client_id: issuedId, code: params.get('code'),
        code_verifier: verifier, redirect_uri: redirectUri,
      }, fetcher);
      const { payload } = await verifyIdToken(tokens.id_token, issuedId);
      if (payload.nonce !== nonce || typeof payload.sub !== 'string' || !payload.sub
        || (saved && payload.sub !== saved.subject)) {
        throw new Error('ChatGPT sign-in returned an unexpected account');
      }
      await writeCredential(directory, 'session.json', updateTokens({
        clientId: issuedId, subject: payload.sub,
      }, tokens));
    } finally {
      clearTimeout(expire);
      signal?.removeEventListener('abort', cancel);
      server.close();
      server.closeAllConnections();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    console.log('Continue with ChatGPT in your browser and approve Forward Loop.');
    await connectChatGPT({ signal: shutdown.signal, openBrowser: async url => {
      try {
        await promisify(execFile)('open', [url]);
      } catch {
        throw new Error('Could not open the browser for ChatGPT sign-in');
      }
    } });
    console.log('Forward Loop is connected to your ChatGPT plan.');
  } catch {
    console.error('ChatGPT sign-in did not complete. Retry with npm run telegram:chatgpt.');
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

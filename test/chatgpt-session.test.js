import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { connectChatGPT } from '../src/messaging/chatgpt-sign-in.js';
import { chatgptAccessToken, readCredential, withSessionLock, writeCredential } from '../src/messaging/chatgpt-session.js';

const tokens = {
  access_token: 'fixture-access', refresh_token: 'fixture-refresh', id_token: 'fixture-identity',
  scope: 'resource.invoke chatgpt.tokens.use.direct', token_type: 'Bearer', expires_in: 3600,
};

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'forward-loop-chatgpt-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('loopback sign-in validates state, PKCE, issued client and token identity', async t => {
  const directory = await fixture(t);
  let request;
  await connectChatGPT({
    directory,
    openBrowser: async url => {
      request = new URL(url).searchParams;
      assert.equal(request.get('client_id'), 'dynamic_agent_client');
      assert.equal(request.get('code_challenge_method'), 'S256');
      const callback = new URL(request.get('redirect_uri'));
      assert.equal(callback.hostname, '127.0.0.1');
      callback.search = new URLSearchParams({ code: 'code', state: 'wrong', client_id: 'oaiapp_fixture' });
      assert.equal((await fetch(callback)).status, 400);
      callback.searchParams.set('state', request.get('state'));
      assert.equal((await fetch(callback)).status, 200);
    },
    fetcher: async (url, options) => {
      assert.equal(url, 'https://auth.openai.com/api/accounts/oauth/token');
      assert.equal(options.body.get('client_id'), 'oaiapp_fixture');
      assert.equal(options.body.get('redirect_uri'), request.get('redirect_uri'));
      assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'),
        request.get('code_challenge'));
      return Response.json(tokens);
    },
    verifyIdToken: async (token, audience) => {
      assert.equal(token, tokens.id_token);
      assert.equal(audience, 'oaiapp_fixture');
      return { payload: { sub: 'account', nonce: request.get('nonce') } };
    },
  });
  assert.equal((await stat(join(directory, 'session.json'))).mode & 0o777, 0o600);
  assert.equal(await chatgptAccessToken({ directory }), tokens.access_token);
});

test('renewal uses the registered client and saves the rotated token', async t => {
  const directory = await fixture(t);
  await writeCredential(directory, 'session.json', {
    clientId: 'oaiapp_fixture', subject: 'account', expiresAt: 0, refreshToken: 'stale',
    scopes: ['resource.invoke', 'chatgpt.tokens.use.direct'],
  });
  const result = await chatgptAccessToken({
    directory,
    fetcher: async (_url, { body }) => {
      assert.equal(body.get('client_id'), 'oaiapp_fixture');
      assert.equal(body.get('refresh_token'), 'stale');
      assert.equal(body.has('scope'), false);
      return Response.json(tokens);
    },
  });
  assert.equal(result, tokens.access_token);
  assert.equal((await readCredential(directory, 'session.json')).refreshToken, tokens.refresh_token);
});

test('session operations exclude concurrent rotation and release the lock after failure', async t => {
  const directory = await fixture(t);
  await assert.rejects(withSessionLock(directory, async () => {
    await assert.rejects(withSessionLock(directory, () => assert.fail('Overlapping session operation')),
      /database is locked/);
    throw new Error('Interrupted session operation');
  }), /Interrupted session operation/);
  assert.equal(await withSessionLock(directory, () => 'available'), 'available');
});

test('reauthorization preserves an existing registration when the identity differs', async t => {
  const directory = await fixture(t);
  const existing = { clientId: 'oaiapp_fixture', subject: 'account', expiresAt: 0 };
  await writeCredential(directory, 'session.json', existing);
  let nonce;
  await assert.rejects(connectChatGPT({
    directory,
    openBrowser: async url => {
      const request = new URL(url).searchParams;
      assert.equal(request.get('client_id'), existing.clientId);
      assert.equal(request.has('agent_name_hint'), false);
      nonce = request.get('nonce');
      const callback = new URL(request.get('redirect_uri'));
      callback.search = new URLSearchParams({ code: 'code', state: request.get('state') });
      assert.equal((await fetch(callback)).status, 200);
    },
    fetcher: async () => Response.json(tokens),
    verifyIdToken: async () => ({ payload: { sub: 'different-account', nonce } }),
  }), /unexpected account/);
  assert.deepEqual(await readCredential(directory, 'session.json'), existing);
});

test('session operations exclude another process and recover after abrupt exit', { timeout: 5000 }, async t => {
  const directory = await fixture(t);
  const sessionModule = new URL('../src/messaging/chatgpt-session.js', import.meta.url).href;
  const holder = spawn(process.execPath, ['--input-type=module', '-e', `
    import { once } from 'node:events';
    import { withSessionLock } from ${JSON.stringify(sessionModule)};
    await withSessionLock(process.argv[1], async () => {
      const idle = once(process.stdin, 'end');
      process.stdin.resume();
      console.log('locked');
      await idle;
    });
  `, directory], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = once(holder, 'exit');
  try {
    assert.match((await once(holder.stdout, 'data'))[0].toString(), /locked/);
    await assert.rejects(withSessionLock(directory, () => assert.fail('Overlapping session operation')),
      /database is locked/);
  } finally {
    holder.kill('SIGKILL');
    await exited;
  }
  assert.equal(await withSessionLock(directory, () => 'available'), 'available');
});

import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const issuer = 'https://auth.openai.com';
export const resource = 'https://api.openai.com/v1';
export class ChatGPTSignInRequired extends Error {}

export const sessionDirectory = join(homedir(), '.config', 'forward-loop', 'telegram-chatgpt');

export async function readCredential(directory, name) {
  let file;
  try {
    file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW);
    const info = await file.stat();
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077)) {
      throw new Error('ChatGPT credentials require an owner-only file');
    }
    return JSON.parse(await file.readFile('utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    await file?.close();
  }
}

export async function writeCredential(directory, name, data) {
  const temp = join(directory, randomUUID());
  try {
    await writeFile(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
    await rename(temp, join(directory, name));
  } finally {
    await rm(temp, { force: true });
  }
}

export async function withSessionLock(directory, action) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const dir = await open(directory, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await dir.stat();
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
      throw new Error('ChatGPT credentials require an owner-only directory');
    }
  } finally {
    await dir.close();
  }
  const path = join(directory, 'session-lock.sqlite');
  try {
    const file = await open(path, 'wx', 0o600);
    await file.close();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const lock = new DatabaseSync(path);
  try {
    lock.exec('CREATE TABLE IF NOT EXISTS session_lock (id INTEGER PRIMARY KEY); BEGIN IMMEDIATE;');
    return await action();
  } finally {
    lock.close();
  }
}

export async function exchangeChatGPTToken(parameters, fetcher = fetch) {
  const response = await fetcher(issuer + '/api/accounts/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({ ...parameters, resource }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = body?.error?.code ?? body?.error;
    if (['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
      'refresh_token_invalidated', 'refresh_token_reused'].includes(code)) {
      throw new ChatGPTSignInRequired();
    }
    throw new Error('ChatGPT authorization was unsuccessful');
  }
  return response.json();
}

export function updateTokens(session, response) {
  const scopes = response.scope === undefined ? session.scopes : response.scope.split(/\s+/);
  if (!scopes?.includes('chatgpt.tokens.use.direct') || !scopes.includes('resource.invoke')
    || typeof response.access_token !== 'string' || !response.access_token
    || typeof response.token_type !== 'string' || response.token_type.toLowerCase() !== 'bearer'
    || !Number.isFinite(response.expires_in) || response.expires_in <= 0
    || typeof response.refresh_token !== 'string' || !response.refresh_token) {
    throw new Error('ChatGPT plan permission or renewable session is unavailable');
  }
  return {
    ...session, scopes, accessToken: response.access_token, refreshToken: response.refresh_token,
    expiresAt: Date.now() + response.expires_in * 1000,
  };
}

export async function chatgptAccessToken({ directory = sessionDirectory, fetcher = fetch } = {}) {
  const session = await readCredential(directory, 'session.json');
  if (!session) throw new ChatGPTSignInRequired();
  if (session.expiresAt > Date.now() + 60_000) return session.accessToken;
  return withSessionLock(directory, async () => {
    const current = await readCredential(directory, 'session.json');
    if (!current) throw new ChatGPTSignInRequired();
    if (current.expiresAt > Date.now() + 60_000) return current.accessToken;
    const tokens = await exchangeChatGPTToken({
      grant_type: 'refresh_token', client_id: current.clientId, refresh_token: current.refreshToken,
    }, fetcher);
    const renewed = updateTokens(current, tokens);
    await writeCredential(directory, 'session.json', renewed);
    return renewed.accessToken;
  });
}

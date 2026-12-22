import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export function conversationalReply(stream) {
  let finalAnswer;
  let completed = false;
  for (const line of stream.split('\n').filter(line => line.trim())) {
    const event = JSON.parse(line);
    if (event.type === 'thread.started' || event.type === 'turn.started') continue;
    if (event.type === 'turn.completed') {
      completed = true;
      continue;
    }
    if (!['item.started', 'item.updated', 'item.completed'].includes(event.type)
      || !['reasoning', 'agent_message'].includes(event.item?.type)) {
      throw new Error('Codex produced an unexpected conversation event');
    }
    if (event.type === 'item.completed' && event.item.type === 'agent_message' && event.item.phase === 'final_answer') {
      finalAnswer = event.item.text;
    }
  }
  if (!completed || typeof finalAnswer !== 'string' || !finalAnswer.trim()) {
    throw new Error('Codex produced no final reply');
  }
  return finalAnswer;
}

export async function runCodexConversation(prompt) {
  const codexHome = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  for (const filename of ['AGENTS.md', 'AGENTS.override.md']) {
    if (existsSync(join(codexHome, filename))) {
      throw new Error('Codex conversation requires a sign-in without global project instructions');
    }
  }
  const workingDirectory = await mkdtemp(join(tmpdir(), 'forward-loop-codex-'));
  try {
    return await new Promise((resolve, reject) => {
      // No project checkout, Telegram token, user configuration, hooks or shell tools.
      const env = { HOME: homedir(), PATH: process.env.PATH };
      if (process.env.CODEX_HOME) env.CODEX_HOME = process.env.CODEX_HOME;
      const child = execFile('codex', [
        '--ask-for-approval', 'never',
        'exec', '--cd', workingDirectory, '--skip-git-repo-check',
        '--ignore-user-config', '--ignore-rules', '--ephemeral', '--sandbox', 'read-only',
        '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'view_image',
        '--enable', 'skip_host_skill_discovery', '--disable', 'hooks', '--disable', 'apps',
        '--disable', 'plugins', '--disable', 'goals', '--disable', 'image_generation', '--no-subagents',
        '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0',
        '-c', 'suppress_unstable_features_warning=true', '--json', '-',
      ], { env, timeout: 120_000, maxBuffer: 512 * 1024 }, (error, stdout) => {
        if (error) reject(new Error('Codex could not complete its response'));
        else {
          try { resolve(conversationalReply(stdout)); } catch (error) { reject(error); }
        }
      });
      // A child that exits early may close stdin before the prompt is written.
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  } finally {
    await rm(workingDirectory, { recursive: true, force: true });
  }
}

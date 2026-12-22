import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export async function runCodexConversation(prompt) {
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
        '--disable', 'shell_tool', '--disable', 'hooks', '--no-subagents',
        '-c', 'web_search="disabled"', '-',
      ], { env, timeout: 120_000, maxBuffer: 512 * 1024 }, (error, stdout) => {
        if (error) reject(new Error('Codex could not complete its response'));
        else resolve(stdout);
      });
      // A child that exits early may close stdin before the prompt is written.
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  } finally {
    await rm(workingDirectory, { recursive: true, force: true });
  }
}

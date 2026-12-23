import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { readTaskCheckpoint, runScopedTask } from '../src/factory/scoped-task.js';

const exec = promisify(execFile);
const taskId = { projectId: 'pilot', proposalId: 1, revision: 1 };
const task = { ...taskId, title: 'Update greeting', scope: 'Change one file',
  requirements: { constraints: ['Use the approved directory'], acceptanceTest: 'Greeting is updated' } };
const policy = { allowedPaths: ['src'], maxSeconds: 30, maxTokens: 100 };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'forward-loop-worker-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const repository = join(root, 'repository');
  await mkdir(join(repository, 'src'), { recursive: true });
  await writeFile(join(repository, 'src', 'greeting.txt'), 'Hello\n');
  await exec('git', ['init', '-q', repository]);
  await exec('git', ['-C', repository, 'add', '.']);
  await exec('git', ['-C', repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    'commit', '-qm', 'Fixture']);
  return { repository, outputRoot: join(root, 'runs'), store: { showTask: () => task } };
}

test('approved task runs in one isolated worktree and checkpoints the reviewed files', async t => {
  const config = await fixture(t);
  const result = await runScopedTask({ ...config, taskId, policy,
    execute: async ({ worktree, task: approved, policy: limits }) => {
      assert.equal(approved, task);
      assert.deepEqual(limits.allowedPaths, ['src']);
      await writeFile(join(worktree, 'src', 'greeting.txt'), 'Hello Director\n');
      return { tokensUsed: 7 };
    } });
  assert.deepEqual(result.files, ['src/greeting.txt']);
  assert.equal((await readTaskCheckpoint(config.outputRoot, task)).status, 'ready-for-review');
  assert.equal(await readFile(join(config.repository, 'src', 'greeting.txt'), 'utf8'), 'Hello\n');
  await assert.rejects(runScopedTask({ ...config, taskId, policy,
    execute: () => assert.fail('Duplicate execution') }), { code: 'EEXIST' });
});

test('out-of-scope edits stop at a blocked checkpoint', async t => {
  const config = await fixture(t);
  await assert.rejects(runScopedTask({ ...config, taskId, policy,
    execute: async ({ worktree }) => {
      await writeFile(join(worktree, 'outside.txt'), 'No\n');
      return { tokensUsed: 1 };
    } }), /outside approved paths/);
  assert.equal((await readTaskCheckpoint(config.outputRoot, task)).status, 'blocked');
});

test('cancellation prevents a ready-for-review result', async t => {
  const config = await fixture(t);
  const shutdown = new AbortController();
  await assert.rejects(runScopedTask({ ...config, taskId, policy, signal: shutdown.signal,
    execute: async () => { shutdown.abort(); return { tokensUsed: 1 }; },
  }));
  assert.equal((await readTaskCheckpoint(config.outputRoot, task)).status, 'cancelled');
});

test('live execution is closed until worker isolation and metering exist', async t => {
  const config = await fixture(t);
  await assert.rejects(runScopedTask({ ...config, taskId, policy, allowLiveExecution: true,
    execute: async () => ({ tokensUsed: 1 }),
  }), /needs isolated worker identity/);
});

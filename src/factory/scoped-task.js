import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

function runGit(args, cwd, signal) {
  return new Promise((resolveCommand, reject) => {
    const child = spawn('git', args, { cwd, signal, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error('Git operation failed: ' + Buffer.concat(stderr).toString('utf8').trim()));
      resolveCommand(Buffer.concat(stdout));
    });
  });
}

function checkRelativePath(path) {
  if (typeof path !== 'string' || !path || isAbsolute(path)
    || path.split(/[\\/]/).some(part => !part || part === '.' || part === '..')) {
    throw new Error('Allowed paths must be relative to the repository');
  }
  return path.replaceAll('\\', '/');
}

function normalizedPolicy(policy) {
  if (!policy || !Array.isArray(policy.allowedPaths) || !policy.allowedPaths.length
    || !Number.isSafeInteger(policy.maxSeconds) || policy.maxSeconds < 1 || policy.maxSeconds > 3600
    || !Number.isSafeInteger(policy.maxTokens) || policy.maxTokens < 1) {
    throw new Error('A path, time and token policy is required');
  }
  return {
    allowedPaths: policy.allowedPaths.map(checkRelativePath),
    maxSeconds: policy.maxSeconds,
    maxTokens: policy.maxTokens,
  };
}

function taskKey(task) {
  const key = JSON.stringify([task.projectId, task.proposalId, task.revision]);
  return createHash('sha256').update(key).digest('hex').slice(0, 20);
}

async function writeCheckpoint(path, state) {
  const temp = path + '.' + randomUUID();
  try {
    await writeFile(temp, JSON.stringify(state, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

async function changedFiles(worktree, signal) {
  const output = await runGit(['status', '--porcelain=v1', '-z', '--untracked-files=all'], worktree, signal);
  const records = output.toString('utf8').split('\0').filter(Boolean);
  const paths = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    paths.push(record.slice(3));
    if (record[0] === 'R' || record[1] === 'R' || record[0] === 'C' || record[1] === 'C') {
      paths.push(records[++index]);
    }
  }
  return paths;
}

async function validateChanges(worktree, policy, signal) {
  const paths = await changedFiles(worktree, signal);
  for (const path of paths) {
    const normalized = checkRelativePath(path);
    if (!policy.allowedPaths.some(allowed => normalized === allowed || normalized.startsWith(allowed + '/'))) {
      throw new Error('Change outside approved paths: ' + path);
    }
    const file = resolve(worktree, path);
    if (relative(worktree, file).startsWith('..' + sep)) throw new Error('Change escaped worktree');
    try {
      const metadata = await lstat(file);
      if (!metadata.isFile() || relative(worktree, await realpath(file)).startsWith('..' + sep)) throw new Error('Only regular files are allowed: ' + path);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return paths;
}

export async function runScopedTask({ store, taskId, repository, outputRoot, policy,
  execute, signal, allowLiveExecution = false }) {
  if (allowLiveExecution) throw new Error('Live Codex execution needs isolated worker identity and metered enforcement');
  if (typeof execute !== 'function') throw new Error('A fixture executor is required');
  const task = store.showTask(taskId.projectId, taskId.proposalId, taskId.revision);
  if (!task.requirements?.acceptanceTest || !Array.isArray(task.requirements.constraints)) {
    throw new Error('Exported task is missing acceptance requirements');
  }
  const limits = normalizedPolicy(policy);
  const root = await realpath(repository);
  const actualRoot = (await runGit(['rev-parse', '--show-toplevel'], root, signal)).toString().trim();
  if (root !== actualRoot || basename(root) === '.git') throw new Error('Repository root mismatch');
  if ((await runGit(['status', '--porcelain'], root, signal)).length) throw new Error('Source repository must be clean');
  const baseCommit = (await runGit(['rev-parse', 'HEAD'], root, signal)).toString().trim();
  const key = taskKey(task);
  await mkdir(outputRoot, { recursive: true, mode: 0o700 });
  const runDirectory = join(await realpath(outputRoot), key);
  await mkdir(runDirectory, { mode: 0o700 });
  const checkpoint = join(runDirectory, 'checkpoint.json');
  const worktree = join(runDirectory, 'worktree');
  const state = { key, taskId, baseCommit, policy: limits, status: 'prepared', updatedAt: new Date().toISOString() };
  await writeCheckpoint(checkpoint, state);
  try {
    await runGit(['worktree', 'add', '--detach', worktree, baseCommit], root, signal);
    const deadline = AbortSignal.timeout(limits.maxSeconds * 1000);
    const guard = signal ? AbortSignal.any([signal, deadline]) : deadline;
    await writeCheckpoint(checkpoint, { ...state, status: 'running', updatedAt: new Date().toISOString() });
    const result = await execute({ task, worktree, policy: limits, signal: guard });
    if (guard.aborted) throw guard.reason;
    if (!Number.isSafeInteger(result?.tokensUsed) || result.tokensUsed > limits.maxTokens) {
      throw new Error('Fixture executor exceeded or omitted its token usage');
    }
    const files = await validateChanges(worktree, limits, signal);
    const completed = { ...state, status: 'ready-for-review', files, tokensUsed: result.tokensUsed,
      updatedAt: new Date().toISOString() };
    await writeCheckpoint(checkpoint, completed);
    return { ...completed, worktree };
  } catch (error) {
    await writeCheckpoint(checkpoint, { ...state, status: signal?.aborted ? 'cancelled' : 'blocked',
      reason: error.message, updatedAt: new Date().toISOString() });
    throw error;
  }
}

export async function readTaskCheckpoint(outputRoot, task) {
  return JSON.parse(await readFile(join(resolve(outputRoot), taskKey(task), 'checkpoint.json'), 'utf8'));
}

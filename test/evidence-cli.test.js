import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/reminders-clock-change.json', import.meta.url));
const execFileAsync = promisify(execFile);

function workspace(context) {
  const directory = mkdtempSync(join(tmpdir(), 'forward-loop-test-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  return { directory, database: join(directory, 'pilot.sqlite') };
}

function run(database, ...args) {
  const result = spawnSync(process.execPath, [cli, database, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function expectFailure(database, message, ...args) {
  const result = spawnSync(process.execPath, [cli, database, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, message);
}

test('imports three records once, lists them after restart, and restores a usable backup', context => {
  const { directory, database } = workspace(context);

  run(database, 'add-project', 'reminders', 'Reminders');
  assert.deepEqual(run(database, 'import', 'reminders', fixture), { imported: 3, duplicates: 0 });
  assert.deepEqual(run(database, 'import', 'reminders', fixture), { imported: 0, duplicates: 3 });

  const evidence = run(database, 'list-evidence', 'reminders');
  assert.deepEqual(evidence.map(record => record.sourceId), ['report-1', 'report-2', 'clock-change-1']);
  assert.deepEqual(evidence.map(record => record.kind), ['report', 'report', 'check']);

  const backup = join(directory, 'backup.sqlite');
  run(database, 'backup', backup);
  const originalBackup = readFileSync(backup);
  run(database, 'add-project', 'later', 'Later Project');
  expectFailure(database, /EEXIST/, 'backup', backup);
  assert.deepEqual(readFileSync(backup), originalBackup);

  const recoveryDirectory = join(directory, 'recovery');
  mkdirSync(recoveryDirectory);
  const restored = join(recoveryDirectory, 'restored.sqlite');
  copyFileSync(backup, restored);
  assert.deepEqual(run(restored, 'list-projects'), [{ id: 'reminders', name: 'Reminders' }]);
  assert.deepEqual(run(restored, 'list-evidence', 'reminders'), evidence);
  assert.deepEqual(run(restored, 'import', 'reminders', fixture), { imported: 0, duplicates: 3 });
});

test('rejects invalid batches and rolls back conflicts without affecting other projects', context => {
  const { directory, database } = workspace(context);
  const [first, second] = JSON.parse(readFileSync(fixture, 'utf8'));
  const input = join(directory, 'batch.json');
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'add-project', 'other', 'Other Project');
  expectFailure(database, /Unknown project/, 'import', 'missing', fixture);

  writeFileSync(input, JSON.stringify([first, { ...second, occurredAt: '2026-02-30T06:40:00Z' }]));
  expectFailure(database, /valid UTC timestamp/, 'import', 'reminders', input);
  assert.deepEqual(run(database, 'list-evidence', 'reminders'), []);

  run(database, 'import', 'reminders', fixture);
  writeFileSync(input, JSON.stringify([
    { ...second, sourceId: 'new-report' },
    { ...first, excerpt: 'Changed report' },
  ]));
  expectFailure(database, /Conflicting evidence/, 'import', 'reminders', input);
  assert.equal(run(database, 'list-evidence', 'reminders').length, 3);

  assert.deepEqual(run(database, 'import', 'other', input), { imported: 2, duplicates: 0 });
  const retained = run(database, 'list-evidence', 'reminders');
  assert.equal(retained[0].excerpt, first.excerpt);
});

test('concurrent retries import each source record once', async context => {
  const { database } = workspace(context);
  run(database, 'add-project', 'reminders', 'Reminders');

  const args = [cli, database, 'import', 'reminders', fixture];
  const results = await Promise.all([
    execFileAsync(process.execPath, args),
    execFileAsync(process.execPath, args),
  ]);
  assert.deepEqual(results.map(({ stdout }) => JSON.parse(stdout).imported).sort(), [0, 3]);
  assert.equal(run(database, 'list-evidence', 'reminders').length, 3);
});

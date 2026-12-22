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

test('intake groups evidence, quarantines invalid records and cites the evidence after a split and merge', context => {
  const { directory, database } = workspace(context);
  const input = join(directory, 'mixed.json');
  const group = 'scheduling/ambiguous-local-time';
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  const records = JSON.parse(readFileSync(fixture, 'utf8'));
  const invalid = { ...records[0], occurredAt: 'missing' };
  const conflict = { ...records[1], excerpt: 'Changed excerpt' };
  writeFileSync(input, JSON.stringify([...records, invalid, conflict]));
  run(database, 'add-project', 'reminders', 'Reminders');

  const expectedQuarantine = [invalid, conflict].map(record => record.sourceId).sort();
  assert.deepEqual(run(database, 'intake', 'reminders', input), { imported: 3, duplicates: 0, quarantined: 2 });
  assert.deepEqual(run(database, 'intake', 'reminders', input), { imported: 0, duplicates: 3, quarantined: 2 });
  assert.deepEqual(run(database, 'list-quarantine', 'reminders').map(row => row.input.sourceId).sort(), expectedQuarantine);
  assert.deepEqual(run(database, 'list-groups', 'reminders'), [
    { group, evidenceCount: 3, independentReports: 2, reproduced: true },
  ]);

  const split = 'scheduling/separate-issue';
  run(database, 'move-evidence', 'reminders', 'pilot-feedback', 'report-1', split);
  run(database, 'intake', 'reminders', fixture);
  expectFailure(database, /two distinct reporters/, 'draft', 'reminders', split, review);
  const reduced = run(database, 'draft', 'reminders', group, review);
  assert.equal(reduced.evidence.length, 2);
  assert.equal(reduced.reproduced, true);

  run(database, 'merge-groups', 'reminders', split, group);
  const draft = run(database, 'draft', 'reminders', group, review);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.independentReports, 2);
  assert.deepEqual(draft.evidence.map(({ source, sourceId }) => [source, sourceId]),
    records.map(({ source, sourceId }) => [source, sourceId]));
  assert.deepEqual(draft.alternatives, JSON.parse(readFileSync(review, 'utf8')).alternatives);
});

test('manual reports need distinct reporters to support a draft', context => {
  const { database } = workspace(context);
  const group = 'scheduling/ambiguity';
  const proposal = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  run(database, 'add-project', 'reminders', 'Reminders');

  function addReport(id, reporter) {
    run(database, 'record-report', 'reminders', id, reporter, '2026-11-01T06:35:00Z', 'Synthetic report');
    run(database, 'move-evidence', 'reminders', 'manual', id, group);
  }

  addReport('first', 'person-1');
  addReport('second', 'person-1');
  expectFailure(database, /two distinct reporters/, 'draft', 'reminders', group, proposal);
  addReport('third', 'person-2');
  const draft = run(database, 'draft', 'reminders', group, proposal);
  assert.equal(draft.independentReports, 2);
  assert.equal(draft.reproduced, false);
});

test('proposal decisions bind to the reviewed revision and preserve evidence snapshots', context => {
  const { directory, database } = workspace(context);
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  const group = 'scheduling/ambiguous-local-time';
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'add-project', 'other', 'Other Project');
  run(database, 'intake', 'reminders', fixture);

  const proposal = run(database, 'create-proposal', 'reminders', group, review);
  const id = String(proposal.id);
  const original = proposal.revisions[0].draft;
  expectFailure(database, /awaiting a decision/, 'create-proposal', 'reminders', group, review);
  expectFailure(database, /Unknown proposal/, 'approve', 'other', id, '1', 'Out of scope');

  const revised = join(directory, 'revised.json');
  writeFileSync(revised, JSON.stringify({ ...original, scope: 'Offer both 01:30 choices' }));
  run(database, 'move-evidence', 'reminders', 'pilot-feedback', 'report-1', 'scheduling/separate-issue');
  const refinement = run(database, 'refine', 'reminders', id, '1', revised, 'Narrow the scope');
  assert.equal(refinement.revisions[0].decision.outcome, 'refined');
  assert.equal(refinement.revisions[0].draft.evidence.length, 3);
  assert.equal(refinement.revisions[1].draft.evidence.length, 2);
  assert.equal(refinement.revisions[1].draft.scope, 'Offer both 01:30 choices');
  assert.equal(refinement.revisions[1].decision, null);
  expectFailure(database, /Stale revision/, 'approve', 'reminders', id, '1', 'Old revision');

  run(database, 'approve', 'reminders', id, '2', 'Scope and evidence agreed');
  expectFailure(database, /already has a decision/, 'decline', 'reminders', id, '2', 'Repeated decision');
  expectFailure(database, /already records a decision/, 'create-proposal', 'reminders', group, revised);
  const history = run(database, 'show-proposal', 'reminders', id);
  const decision = history.revisions[1].decision;
  assert.equal(decision.outcome, 'approved');
  assert.equal(decision.actor, 'local-director');
  assert.equal(decision.reason, 'Scope and evidence agreed');
  assert.ok(Number.isFinite(Date.parse(decision.decidedAt)));
});

test('concurrent decisions resolve once and new evidence can reopen a declined issue', async context => {
  const { directory, database } = workspace(context);
  const group = 'scheduling/ambiguous-local-time';
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'intake', 'reminders', fixture);
  const { id } = run(database, 'create-proposal', 'reminders', group, review);
  const args = [cli, database, 'decline', 'reminders', String(id), '1', 'Keep observing'];
  const results = await Promise.allSettled([
    execFileAsync(process.execPath, args),
    execFileAsync(process.execPath, args),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.stderr, /already has a decision/);
  expectFailure(database, /already records a decision/, 'create-proposal', 'reminders', group, review);

  run(database, 'record-report', 'reminders', 'follow-up', 'third-reporter', '2026-11-02T06:35:00Z', 'Synthetic follow-up');
  run(database, 'move-evidence', 'reminders', 'manual', 'follow-up', group);
  const reopened = run(database, 'create-proposal', 'reminders', group, review);
  assert.notEqual(reopened.id, id);
  assert.equal(reopened.revisions[0].draft.evidence.length, 4);

  const invalid = join(directory, 'invalid.json');
  const [record] = JSON.parse(readFileSync(fixture, 'utf8'));
  writeFileSync(invalid, JSON.stringify([{ ...record, sourceId: '\ud800' }]));
  assert.deepEqual(run(database, 'intake', 'reminders', invalid), { imported: 0, duplicates: 0, quarantined: 1 });
  assert.match(run(database, 'list-quarantine', 'reminders')[0].reason, /valid, non-empty Unicode/);
});

test('confirming reproduction can reopen a proposal without changing its source IDs', context => {
  const { directory, database } = workspace(context);
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  const group = 'scheduling/ambiguous-local-time';
  const records = JSON.parse(readFileSync(fixture, 'utf8'));
  delete records.find(record => record.kind === 'check').reproduced;
  const input = join(directory, 'pending.json');
  writeFileSync(input, JSON.stringify(records));
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'intake', 'reminders', input);
  const original = run(database, 'create-proposal', 'reminders', group, review);
  run(database, 'decline', 'reminders', String(original.id), '1', 'Confirm reproduction first');

  run(database, 'intake', 'reminders', fixture);
  const reopened = run(database, 'create-proposal', 'reminders', group, review);
  assert.notEqual(reopened.id, original.id);
  assert.equal(reopened.revisions[0].draft.reproduced, true);
  assert.deepEqual(reopened.revisions[0].draft.evidence, original.revisions[0].draft.evidence);
});

test('the notification outbox upgrades existing data and deduplicates across CLI processes', async context => {
  const { database } = workspace(context);
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'add-project', 'other', 'Other');
  run(database, 'intake', 'reminders', fixture);
  const { id } = run(database, 'create-proposal', 'reminders', 'scheduling/ambiguous-local-time', review);
  const { DatabaseSync } = await import('node:sqlite');
  const previous = new DatabaseSync(database);
  previous.exec('DROP TABLE simulated_task_outcomes; DROP TABLE approved_tasks; DROP TABLE notification_outbox; PRAGMA user_version = 3;');
  previous.close();

  assert.equal(run(database, 'queue-digest', 'other'), null);
  const digest = run(database, 'queue-digest', 'reminders');
  assert.match(digest.message, /Awaiting review: 1/);
  assert.deepEqual(run(database, 'queue-digest', 'reminders'), digest);
  const blockerArgs = [cli, database, 'queue-decision-blocker', 'reminders', String(id), '1'];
  const results = await Promise.all([execFileAsync(process.execPath, blockerArgs), execFileAsync(process.execPath, blockerArgs)]);
  const [blocker, duplicate] = results.map(result => JSON.parse(result.stdout));
  assert.deepEqual(duplicate, blocker);
  assert.match(blocker.message, /Decision needed/);
  assert.deepEqual(run(database, 'list-notifications', 'reminders'), [digest, blocker]);
  assert.deepEqual(run(database, 'list-notifications', 'other'), []);
  expectFailure(database, /current revision awaiting review/, 'queue-decision-blocker', 'reminders', id, 2);
  expectFailure(database, /Unknown proposal/, 'queue-decision-blocker', 'other', id, 1);
  run(database, 'approve', 'reminders', id, 1, 'Proceed');
  expectFailure(database, /current revision awaiting review/, 'queue-decision-blocker', 'reminders', id, 1);
  assert.deepEqual(run(database, 'list-notifications', 'reminders'), [digest, blocker]);
});

test('exports one immutable task for an approved revision and keeps it scoped to its project', async context => {
  const { directory, database } = workspace(context);
  const review = fileURLToPath(new URL('../fixtures/reminders-proposal.json', import.meta.url));
  run(database, 'add-project', 'reminders', 'Reminders');
  run(database, 'add-project', 'other', 'Other');
  run(database, 'intake', 'reminders', fixture);
  const { id } = run(database, 'create-proposal', 'reminders', 'scheduling/ambiguous-local-time', review);
  const args = ['export-task', 'reminders', String(id), '1'];
  expectFailure(database, /Only an approved revision/, ...args);
  run(database, 'approve', 'reminders', id, 1, 'Proceed');
  const results = await Promise.all([execFileAsync(process.execPath, [cli, database, ...args]),
    execFileAsync(process.execPath, [cli, database, ...args])]);
  const [task, retry] = results.map(result => JSON.parse(result.stdout));
  assert.deepEqual(retry, task);
  assert.equal(task.decision.outcome, 'approved');
  assert.match(task.scope, /both occurrences/);
  assert.equal(task.evidence.length, 3);
  assert.ok(task.evidence.every(item => !Object.hasOwn(item, 'excerpt')));
  assert.deepEqual(run(database, 'show-task', 'reminders', id, 1), task);
  expectFailure(database, /Unknown proposal/, 'show-task', 'other', id, 1);
  assert.deepEqual(task.constraints, ['Use synthetic inputs']);
  assert.match(task.acceptanceTest, /Both valid UTC instants/);
  expectFailure(database, /Usage:/, ...args, 'unexpected-requirements.json');
  assert.deepEqual(run(database, 'show-task', 'reminders', id, 1), task);
  const outcomeFile = join(directory, 'outcome.json');
  writeFileSync(outcomeFile, JSON.stringify({ observed: 'Replay found both times.', verdict: 'keep', reason: 'Matches the approved check.' }));
  const outcome = run(database, 'record-simulated-outcome', 'reminders', id, 1, outcomeFile);
  assert.deepEqual(outcome.task, task);
  assert.equal(outcome.outcome.kind, 'simulated');
  assert.equal(outcome.outcome.verdict, 'keep');
  assert.deepEqual(run(database, 'record-simulated-outcome', 'reminders', id, 1, outcomeFile), outcome);
  assert.deepEqual(run(database, 'show-simulated-outcome', 'reminders', id, 1), outcome);
  expectFailure(database, /Unknown proposal/, 'show-simulated-outcome', 'other', id, 1);
  const legacy = join(directory, 'legacy.json');
  const { requirements: _, ...legacyDraft } = JSON.parse(readFileSync(review, 'utf8'));
  writeFileSync(legacy, JSON.stringify(legacyDraft));
  run(database, 'intake', 'other', fixture);
  const old = run(database, 'create-proposal', 'other', 'scheduling/ambiguous-local-time', legacy);
  run(database, 'approve', 'other', old.id, 1, 'Existing approval');
  expectFailure(database, /approved without task requirements/, 'export-task', 'other', old.id, 1);
  const replacement = run(database, 'create-proposal', 'other', 'scheduling/ambiguous-local-time', review);
  assert.notEqual(replacement.id, old.id);
  run(database, 'approve', 'other', replacement.id, 1, 'Approved after reviewing requirements');
  assert.equal(run(database, 'export-task', 'other', replacement.id, 1).acceptanceTest, task.acceptanceTest);
  expectFailure(database, /already records a decision/, 'create-proposal', 'other', 'scheduling/ambiguous-local-time', review);
});

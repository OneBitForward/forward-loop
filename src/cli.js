import { readFileSync } from 'node:fs';
import { EvidenceStore } from './evidence-store.js';
import { readyNotifications } from './messaging/notification-policy.js';
import { telegramStatusReply } from './messaging/telegram-status.js';

const usage = `Usage: node src/cli.js <database> <command>
  add-project <project-id> <name>
  list-projects
  import <project-id> <evidence.json>
  intake <project-id> <evidence.json>
  record-report <project-id> <source-id> <reporter-id> <utc-time> <excerpt>
  list-evidence <project-id>
  list-quarantine <project-id>
  list-groups <project-id>
  move-evidence <project-id> <source> <source-id> <group>
  merge-groups <project-id> <from-group> <to-group>
  draft <project-id> <group> <proposal.json>
  create-proposal <project-id> <group> <proposal.json>
  show-proposal <project-id> <proposal-id>
  refine <project-id> <proposal-id> <revision> <proposal.json> <reason>
  approve <project-id> <proposal-id> <revision> <reason>
  decline <project-id> <proposal-id> <revision> <reason>
  queue-digest <project-id>
  queue-decision-blocker <project-id> <proposal-id> <revision>
  list-notifications <project-id>
  preview-ready-notifications <project-id> <time-zone> <quiet-start> <quiet-end>
  preview-telegram-reply <pairing.json> <update.json>
  export-task <project-id> <proposal-id> <revision> <requirements.json>
  show-task <project-id> <proposal-id> <revision>
  record-simulated-outcome <project-id> <proposal-id> <revision> <outcome.json>
  show-simulated-outcome <project-id> <proposal-id> <revision>
  backup <destination>`;

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

const commands = new Map([
  ['add-project', { arity: 2, run: (store, id, name) => store.addProject(id, name) }],
  ['list-projects', { arity: 0, run: store => store.listProjects() }],
  ['import', {
    arity: 2,
    run: (store, id, file) => store.importEvidence(id, readJson(file)),
  }],
  ['intake', { arity: 2, run: (store, id, file) => store.intakeEvidence(id, readJson(file)) }],
  ['record-report', {
    arity: 5,
    run: (store, id, sourceId, reporterId, occurredAt, excerpt) => store.intakeEvidence(id, [
      { source: 'manual', sourceId, reporterId, kind: 'report', occurredAt, excerpt },
    ]),
  }],
  ['list-evidence', { arity: 1, run: (store, id) => store.listEvidence(id) }],
  ['list-quarantine', { arity: 1, run: (store, id) => store.listQuarantine(id) }],
  ['list-groups', { arity: 1, run: (store, id) => store.listGroups(id) }],
  ['move-evidence', { arity: 4, run: (store, ...args) => store.moveEvidence(...args) }],
  ['merge-groups', { arity: 3, run: (store, ...args) => store.mergeGroups(...args) }],
  ['draft', { arity: 3, run: (store, id, group, file) => store.draftProposal(id, group, readJson(file)) }],
  ['create-proposal', {
    arity: 3,
    run: (store, id, group, file) => store.createProposal(id, group, readJson(file)),
  }],
  ['show-proposal', { arity: 2, run: (store, project, id) => store.showProposal(project, id) }],
  ['refine', {
    arity: 5,
    run: (store, project, id, revision, file, reason) =>
      store.decideProposal(project, id, revision, 'refined', reason, readJson(file)),
  }],
  ['approve', {
    arity: 4,
    run: (store, project, id, revision, reason) => store.decideProposal(project, id, revision, 'approved', reason),
  }],
  ['decline', {
    arity: 4,
    run: (store, project, id, revision, reason) => store.decideProposal(project, id, revision, 'declined', reason),
  }],
  ['queue-digest', { arity: 1, run: (store, id) => store.queueDigest(id) }],
  ['queue-decision-blocker', {
    arity: 3,
    run: (store, project, proposal, revision) => store.queueDecisionBlocker(project, proposal, revision),
  }],
  ['list-notifications', { arity: 1, run: (store, id) => store.listNotifications(id) }],
  ['preview-ready-notifications', {
    arity: 4,
    run: (store, project, timeZone, start, end) => readyNotifications(store, project, { timeZone, start, end }),
  }],
  ['preview-telegram-reply', {
    arity: 2,
    run: (store, pairing, update) => telegramStatusReply(store, readJson(pairing), readJson(update)),
  }],
  ['export-task', {
    arity: 4,
    run: (store, project, proposal, revision, file) => store.exportTask(project, proposal, revision, readJson(file)),
  }],
  ['show-task', { arity: 3, run: (store, project, proposal, revision) => store.showTask(project, proposal, revision) }],
  ['record-simulated-outcome', {
    arity: 4,
    run: (store, project, proposal, revision, file) =>
      store.recordSimulatedOutcome(project, proposal, revision, readJson(file)),
  }],
  ['show-simulated-outcome', {
    arity: 3,
    run: (store, project, proposal, revision) => store.showSimulatedOutcome(project, proposal, revision),
  }],
  ['backup', {
    arity: 1,
    async run(store, destination) {
      await store.backupTo(destination);
      return { backup: destination };
    },
  }],
]);

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
    return;
  }

  const [path, command, ...parameters] = args;
  const action = commands.get(command);
  if (!path || !action || parameters.length !== action.arity) {
    throw new Error(usage);
  }

  const store = new EvidenceStore(path);
  try {
    const result = await action.run(store, ...parameters);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    store.close();
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

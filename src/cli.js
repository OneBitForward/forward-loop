import { readFileSync } from 'node:fs';
import { EvidenceStore } from './evidence-store.js';

const usage = `Usage: node src/cli.js <database> <command>
  add-project <project-id> <name>
  list-projects
  import <project-id> <evidence.json>
  list-evidence <project-id>
  backup <destination>`;

const commands = new Map([
  ['add-project', { arity: 2, run: (store, id, name) => store.addProject(id, name) }],
  ['list-projects', { arity: 0, run: store => store.listProjects() }],
  ['import', {
    arity: 2,
    run: (store, id, file) => store.importEvidence(id, JSON.parse(readFileSync(file, 'utf8'))),
  }],
  ['list-evidence', { arity: 1, run: (store, id) => store.listEvidence(id) }],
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

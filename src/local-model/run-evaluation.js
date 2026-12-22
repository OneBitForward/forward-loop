import { readFile } from 'node:fs/promises';
import { evaluateLocalModel } from './evaluate.js';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--held-out')) {
  throw new Error('Usage: npm run evaluate:local -- [--held-out]');
}
const fixture = file => new URL(`../../fixtures/${file}`, import.meta.url);
const read = async file => JSON.parse(await readFile(fixture(file), 'utf8'));
const cases = args.length
  ? await read('local-model-held-out.json')
  : [{ name: 'reminders-clock-change', records: await read('reminders-clock-change.json') }];

for (const { name, records } of cases) {
  const result = await evaluateLocalModel(records);
  console.log(JSON.stringify({ case: name, ...result }, null, 2));
  if (result.source !== 'local-model') process.exitCode = 1;
}

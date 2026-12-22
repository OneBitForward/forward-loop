import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { evaluateLocalModel } from './evaluate.js';

const { values } = parseArgs({
  options: { 'held-out': { type: 'boolean' }, model: { type: 'string' } },
});
const fixture = file => new URL(`../../fixtures/${file}`, import.meta.url);
const read = async file => JSON.parse(await readFile(fixture(file), 'utf8'));
const cases = values['held-out']
  ? await read('local-model-held-out.json')
  : [{ name: 'reminders-clock-change', records: await read('reminders-clock-change.json') }];

for (const { name, records } of cases) {
  const result = await evaluateLocalModel(records, { model: values.model });
  console.log(JSON.stringify({ case: name, ...result }, null, 2));
  if (result.source !== 'local-model') process.exitCode = 1;
}

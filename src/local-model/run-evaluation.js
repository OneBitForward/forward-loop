import { readFile } from 'node:fs/promises';
import { evaluateLocalModel } from './evaluate.js';

const fixture = new URL('../../fixtures/reminders-clock-change.json', import.meta.url);
const records = JSON.parse(await readFile(fixture, 'utf8'));
const result = await evaluateLocalModel(records);
console.log(JSON.stringify(result, null, 2));
if (result.source !== 'local-model') process.exitCode = 1;

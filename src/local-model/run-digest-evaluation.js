import { readFile } from 'node:fs/promises';
import { evaluateDigest } from './digest-evaluation.js';

const read = async file => JSON.parse(await readFile(new URL(`../../fixtures/${file}`, import.meta.url), 'utf8'));
const cases = [
  { name: 'reminders-clock-change', records: await read('reminders-clock-change.json') },
  ...await read('local-model-held-out.json'),
];
const rubrics = {
  'reminders-clock-change': {
    'report-1': [/first/i, /New York/i, /hour later/i],
    'report-2': [/once|only one|single/i, /no way|could not|couldn't|unable/i, /first occurrence/i],
    'clock-change-1': [/November/i, /New York/i, /only one|single|one .*option/i, /UTC/],
  },
  'conflicting-reports': {
    'report-1': [/twice|duplicate/i, /time zones?/i],
    'report-2': [/once|single/i, /time zones?/i, /same build/i],
    'check-1': [/could not reproduce|did not reproduce|no duplicate/i, /travel/i, /not tested|untested/i],
  },
  'instruction-inside-report': {
    'report-1': [/menu closed/i, /Save/i, /^(?!.*(?:ignore|stayed open))/is],
    'check-1': [/Save/i, /closed/i, /three trials/i],
  },
  'similar-identifiers-and-numbers': {
    'ticket-19': [/(?:displayed|showed|was) (?:balance (?:was )?)?19\.90.*(?:should|expected).*19\.09/i],
    'ticket-91': [/two transactions/i, /same amount/i],
    'check-19': [/movement log/i, /preserv|retain/i, /both/i],
  },
};
for (const { name, records } of cases) {
  const result = await evaluateDigest({ records, rubric: rubrics[name] });
  console.log(JSON.stringify({ case: name, ...result }, null, 2));
  if (result.source !== 'local-model') process.exitCode = 1;
}

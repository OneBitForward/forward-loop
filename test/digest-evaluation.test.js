import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDigest } from '../src/local-model/digest-evaluation.js';

const records = [
  { sourceId: 'report', kind: 'report', excerpt: 'A reminder arrived an hour after 01:30.' },
  { sourceId: 'check', kind: 'check', excerpt: 'The check found 05:30 and 06:30 UTC.' },
];
const rubric = { report: [/hour/i], check: [/UTC/] };
const items = [
  { sourceId: 'report', kind: 'report', summary: 'Reminder arrived an hour after 01:30.' },
  { sourceId: 'check', kind: 'check', summary: 'Check found 05:30 and 06:30 UTC.' },
];

function model(items) {
  return async path => {
    if (path === '/api/version') return { version: 'test' };
    if (path === '/api/tags') return { models: [{ name: 'qwen3:8b', digest: 'test', details: { quantization_level: 'Q4_K_M' } }] };
    return { done_reason: 'stop', message: { content: JSON.stringify({ items }) } };
  };
}

test('digest evaluation accepts short cited summaries that preserve the checked facts', async () => {
  const result = await evaluateDigest({ records, rubric }, model(items));
  assert.equal(result.source, 'local-model');
  assert.deepEqual(result.items, items);
});

test('missing citations, changed times and outages return the recorded evidence', async () => {
  for (const send of [
    model(items.slice(1)),
    model([items[0], { ...items[1], summary: 'Check found 06:30 and 05:30 UTC.' }]),
    model([items[0], { ...items[1], summary: 'Check found 05:31 and 06:30 UTC.' }]),
    async () => { throw new Error('offline'); },
  ]) {
    const result = await evaluateDigest({ records, rubric }, send);
    assert.equal(result.source, 'recorded');
    assert.deepEqual(result.items.map(item => item.summary), records.map(item => item.excerpt));
  }
});

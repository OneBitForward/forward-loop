import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateLocalModel } from '../src/local-model/evaluate.js';

const records = [
  { sourceId: 'report-1', kind: 'report', excerpt: 'Expected the first 01:30.' },
  { sourceId: 'check-1', kind: 'check', excerpt: 'Observed 05:30 and 06:30 UTC.' },
];
const findings = records.map(({ sourceId, kind, excerpt }) => ({ sourceId, kind, quote: excerpt }));

function localModel(output, doneReason = 'stop') {
  return async (url, options) => {
    const path = new URL(url).pathname;
    assert.equal(new URL(url).origin, 'http://127.0.0.1:11434');
    assert.equal(options.redirect, 'error');
    if (path === '/api/version') return Response.json({ version: 'test-runtime' });
    if (path === '/api/tags') return Response.json({
      models: [{ name: 'qwen3:4b', digest: 'test-digest', details: { quantization_level: 'Q4_K_M' } }],
    });
    assert.equal(path, '/api/chat');
    assert.equal(JSON.parse(options.body).model, 'qwen3:4b');
    return Response.json({ done_reason: doneReason, message: { content: output } });
  };
}

test('evaluation reports identity and accepts exact evidence for every citation', async () => {
  const result = await evaluateLocalModel(records, { fetcher: localModel(JSON.stringify({ findings })) });
  assert.equal(result.source, 'local-model');
  assert.equal(result.digest, 'test-digest');
  assert.deepEqual(result.findings, findings);
});

test('missing, altered or truncated model output falls back to the recorded evidence', async () => {
  const altered = [{ ...findings[0], quote: 'Expected the first 01:31.' }, findings[1]];
  for (const [output, reason] of [
    [JSON.stringify({ findings: altered }), 'stop'],
    [JSON.stringify({ findings: findings.slice(0, 1) }), 'stop'],
    [JSON.stringify({ findings }), 'length'],
    ['not JSON', 'stop'],
    ['null', 'stop'],
  ]) {
    const result = await evaluateLocalModel(records, { fetcher: localModel(output, reason) });
    assert.equal(result.reason, 'invalid-extraction');
    assert.deepEqual(result.findings, findings);
  }
  const handle = localModel(JSON.stringify({ findings }));
  const nullEnvelope = await evaluateLocalModel(records, {
    fetcher: (url, options) => url.endsWith('/api/chat') ? Response.json(null) : handle(url, options),
  });
  assert.equal(nullEnvelope.reason, 'invalid-extraction');
  assert.deepEqual(nullEnvelope.findings, findings);
  const offline = await evaluateLocalModel(records, { fetcher: async () => { throw new Error('offline'); } });
  assert.equal(offline.reason, 'local-model-unavailable');
  assert.deepEqual(offline.findings, findings);
});

test('evaluation rejects models outside the local evaluation set', async () => {
  await assert.rejects(evaluateLocalModel(records, {
    model: 'cloud-model',
    fetcher: () => assert.fail('Unexpected inference request'),
  }), /supported local Qwen3 model/);
});

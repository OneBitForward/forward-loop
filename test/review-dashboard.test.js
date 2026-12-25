import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { EvidenceStore } from '../src/evidence-store.js';
import { createReviewServer } from '../src/review/server.js';
import { createLocalChat } from '../src/local-model/chat.js';

async function startReview(context, options) {
  const store = new EvidenceStore(':memory:');
  store.addProject('reminders', 'Reminders');
  store.addProject('other', 'Other Project');
  store.intakeEvidence('reminders', [{
    group: 'scheduling/ambiguity',
    source: 'pilot-check',
    sourceId: 'clock-1',
    kind: 'check',
    reproduced: true,
    occurredAt: '2026-11-01T06:35:00Z',
    excerpt: 'Choose between <script> and the second 01:30',
  }]);
  const proposal = store.createProposal('reminders', 'scheduling/ambiguity', {
    title: 'Review the picker', scope: 'Offer both times', cost: 'One evening',
    unknowns: ['How often it occurs'], alternatives: ['Choose a default'],
    requirements: { constraints: ['Use synthetic inputs'], acceptanceTest: 'Both choices are offered.' },
  });
  const server = createReviewServer(store, options).listen(0, '127.0.0.1');
  context.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    store.close();
  });
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, path: `/projects/reminders/proposals/${proposal.id}` };
}

function submit(origin, path, fields, sender = origin) {
  return fetch(origin + path + '/decision', {
    method: 'POST',
    headers: { Origin: sender },
    body: new URLSearchParams(fields),
    redirect: 'manual',
  });
}

test('the inbox supports a complete browser review and rejects a stale form', async context => {
  const { origin, path } = await startReview(context);
  const inbox = await (await fetch(origin)).text();
  assert.ok(inbox.includes(`href="${path}"`));

  assert.match(inbox, /Offer both times/);
  assert.match(inbox, /Evidence \(1\)/);
  const response = await fetch(origin + path);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  const page = await response.text();
  assert.match(page, /Acceptance test<\/dt><dd>Both choices are offered\./);
  assert.match(page, /Evidence \(1\)/);
  assert.match(page, /&lt;script&gt;/);
  assert.doesNotMatch(page, /<script>/);
  assert.match(page, /<label for="decision-reason">/);

  const refinement = await submit(origin, path, {
    revision: '1', outcome: 'refined', reason: 'Reduce the scope',
    title: 'Refined proposal', scope: 'Clarify the time labels', cost: 'One hour',
    unknowns: 'Adoption\nImpact', alternatives: 'Choose a default',
    constraints: 'Keep existing evidence', acceptanceTest: 'Both labels show the offset.',
  });
  assert.equal(refinement.status, 303);
  assert.equal(refinement.headers.get('location'), path);
  const comparison = await (await fetch(origin + path)).text();
  assert.match(comparison, /Revision 2 · Current/);
  assert.match(comparison, /Revision 1/);
  assert.match(comparison, /Compare with revision 1/);
  assert.match(comparison, /id="comparison"/);
  assert.match(comparison, /Reduce the scope/);
  assert.match(comparison, /Both labels show the offset\./);
  assert.match(comparison, /Clarify the time labels/);

  const decision = { revision: '1', outcome: 'approved', reason: 'Accept the scope' };
  const stale = await submit(origin, path, decision);
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Stale revision/);
  const approved = await submit(origin, path, { ...decision, revision: '2' });
  assert.equal(approved.status, 303);
  const history = await (await fetch(origin)).text();
  assert.match(history, /Decision history/);
  assert.match(history, /Approved/);
  const repeat = await submit(origin, path, { ...decision, revision: '2' });
  assert.equal(repeat.status, 409);
  await repeat.text();
});

test('the local app rejects cross-origin decisions and routes outside the project', async context => {
  const { origin, path } = await startReview(context);
  const decision = { revision: '1', outcome: 'declined', reason: 'More data needed' };
  const foreign = await submit(origin, path, decision, 'https://example.test');
  assert.equal(foreign.status, 403);
  await foreign.text();
  const other = await fetch(origin + path.replace('/reminders/', '/other/'));
  assert.equal(other.status, 404);
  await other.text();

  const status = await new Promise((resolve, reject) => {
    request(origin, { headers: { Host: 'example.test' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject).end();
  });
  assert.equal(status, 403);
  assert.equal((await submit(origin, path, decision)).status, 303);
});

test('the design system is linked from the dashboard and previews the live tokens and controls', async context => {
  const { origin } = await startReview(context);
  const inbox = await (await fetch(origin)).text();
  assert.match(inbox, /href="\/design-system">Design system/);
  const guide = await fetch(origin + '/design-system');
  assert.equal(guide.status, 200);
  const content = await guide.text();
  assert.match(content, /href="\/design-system" aria-current="page"/);
  assert.match(content, /<h1>Design system<\/h1>/);
  assert.match(content, /<code>--accent<\/code>/);
  const css = await (await fetch(origin + '/review.css')).text();
  for (const [, token, light, dark] of css.matchAll(/--([a-z-]+): light-dark\((#\w+), (#\w+)\);/g)) {
    assert.ok(content.includes(`<code>--${token}</code>`));
    assert.ok(content.includes(light) && content.includes(dark));
  }
  assert.doesNotMatch(content, /undefined/i);
  assert.match(content, /<button type="submit" class="secondary">/);
  assert.match(content, /<button type="submit" disabled>/);
  assert.match(content, /<span class="select-field">\s*<select id="sample-filter">/);
  assert.match(css, /\.select-field::after\s*\{[^}]*inset-inline-end: var\(--space-4\)[^}]*pointer-events: none/);
  assert.match(content, /<details class="evidence">/);
});

test('all pages offer a system, light and dark preview without scripts or underlines', async context => {
  const { origin, path } = await startReview(context);
  for (const route of ['/', '/design-system', path]) {
    const page = await (await fetch(origin + route)).text();
    assert.match(page, /name="appearance" value="system" aria-label="system" checked/);
    assert.match(page, /name="appearance" value="light"/);
    assert.match(page, /name="appearance" value="dark"/);
    assert.doesNotMatch(page, /<script/i);
  }
  const css = await (await fetch(origin + '/review.css')).text();
  assert.match(css, /color-scheme: light dark/);
  assert.match(css, /:where\(a, button\)\s*\{[^}]*text-decoration: none/);
  assert.doesNotMatch(css, /text-decoration[^;]*underline/);
  const oldLink = await fetch(origin + '/design-system/themes', { redirect: 'manual' });
  assert.equal(oldLink.status, 302);
  assert.equal(oldLink.headers.get('location'), '/design-system#palettes');
});

test('the guide offers every product palette and opens on Ember', async context => {
  const { origin } = await startReview(context);
  const css = await (await fetch(origin + '/review.css')).text();
  const page = await (await fetch(origin + '/design-system')).text();
  const palettes = [...css.matchAll(/\[data-palette="([a-z-]+)"\]/g)].map(match => match[1]);
  assert.deepEqual(palettes, [
    'ember', 'lagoon', 'iris', 'saffron', 'raspberry', 'glacier', 'cobalt-citrus', 'forest-lime', 'plum-coral',
  ]);
  assert.match(css, /\.mark-tile \.brand-mark\s*\{[^}]*color: var\(--brand-mark\)/);
  assert.match(page, /id="palette-ember" name="palette" value="ember" checked/);
  for (const id of palettes) {
    assert.ok(page.includes(`id="palette-${id}"`));
    assert.ok(css.includes(`:root:has(#palette-${id}:checked)`));
  }
});

test('each palette preserves text, field and keyboard focus contrast in both modes', async context => {
  const { origin } = await startReview(context);
  const css = await (await fetch(origin + '/review.css')).text();
  const common = css.match(/:root\s*\{([^}]+)\}/)[1];
  const palettes = [...css.matchAll(/\[data-palette="([a-z-]+)"\]\s*\{([^}]+)\}/g)];
  assert.ok(palettes.length);
  for (const [, id, declarations] of palettes) {
    const colors = [...(common + declarations).matchAll(/--([a-z-]+): light-dark\((#\w+), (#\w+)\);/g)];
    if (id === 'iris') assert.match(declarations, /--brand-mark: light-dark\(#ffffff, #191918\);/);
    for (const [mode, index] of [['light', 2], ['dark', 3]]) {
      const values = new Map(colors.map(match => [match[1], luminance(match[index])]));
      checkContrast(values, `${id} ${mode}`);
    }
  }
});

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(channel => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function checkContrast(values, mode) {
  function check(foreground, background, minimum = 4.5) {
    const a = values.get(foreground);
    const b = values.get(background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(ratio >= minimum, `${mode} ${foreground} on ${background} has contrast ${ratio}`);
  }
  for (const surface of ['background', 'surface', 'surface-subtle']) {
    check('text', surface);
    check('muted', surface);
    check('focus', surface, 3);
    check('border', surface, 3);
  }
  check('brand-mark', 'brand', 3);
  check('accent-text', 'accent');
  check('accent-text', 'accent-hover');
  for (const name of ['pending', 'positive', 'negative']) check(`${name}-text`, `${name}-surface`);
}

test('local model questions are routed only from the same origin and answers are escaped', async context => {
  const calls = [];
  const chat = createLocalChat(async (path, request) => {
    if (path === '/api/tags') return { models: [
      { name: 'qwen3:8b', size: 100, digest: 'local' },
      { name: 'qwen3-coder:30b', size: 100, digest: 'large-local' },
      { name: 'qwen3-coder:30b-256k', size: 100, digest: 'large-context' },
      { name: 'example:cloud', size: 100, digest: 'remote' },
      { name: 'remote:latest', size: 100, digest: 'remote', remote_host: 'https://example.test' },
    ] };
    calls.push(request.body);
    return { done: true, done_reason: 'length', message: { content: '<script>example</script>\nDone' } };
  });
  const { origin } = await startReview(context, { chat });
  const url = origin + '/local-models';
  const page = await (await fetch(url)).text();
  assert.match(page, /<a href="\/local-models" aria-current="page">/);
  assert.match(page, /qwen3:8b/);
  assert.match(page, /<option value="qwen3-coder:30b-256k" selected>/);
  assert.doesNotMatch(page, /example:cloud|remote:latest/);

  const ask = (model, question, sender = origin) => fetch(url, {
    method: 'POST', headers: { Origin: sender }, body: new URLSearchParams({ model, question }),
  });
  assert.equal((await ask('qwen3:8b', 'Hello', 'https://example.test')).status, 403);
  assert.equal((await ask('example:cloud', 'Hello')).status, 400);
  assert.equal((await ask('qwen3:8b', 'a'.repeat(4001))).status, 400);
  assert.equal(calls.length, 0);
  const response = await ask('qwen3:8b', '  What is 2 + 2?  ');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const answer = await response.text();
  assert.match(answer, /Answer from qwen3:8b/);
  assert.match(answer, /&lt;script&gt;example&lt;\/script&gt;/);
  assert.doesNotMatch(answer, /<script>/);
  assert.match(answer, /response limit/);
  assert.deepEqual(calls[0].messages, [{ role: 'user', content: 'What is 2 + 2?' }]);
  assert.equal(calls[0].model, 'qwen3:8b');
  const unicode = '漢'.repeat(4000);
  assert.equal((await ask('qwen3:8b', unicode)).status, 200);
  assert.equal(calls[1].messages[0].content, unicode);
  assert.equal(calls[0].options.num_ctx, 8192);
  assert.equal((await ask('qwen3-coder:30b', 'Use the coder model')).status, 200);
  assert.equal(calls[2].options.num_ctx, undefined);
  assert.equal((await ask('qwen3-coder:30b-256k', 'Use the 256K profile')).status, 200);
  assert.equal(calls[3].options.num_ctx, undefined);
});

test('local model failures preserve the question and release the generation slot', async context => {
  let available = true;
  let attempt = 0;
  const chat = createLocalChat(async path => {
    if (path === '/api/tags') {
      if (!available) throw Error('runtime offline');
      return { models: [{ name: 'qwen3:4b', size: 100, digest: 'local' }] };
    }
    if (++attempt === 1) {
      available = false;
      throw new Error('inference failed');
    }
    return { done: true, message: { content: '4' } };
  });
  const { origin } = await startReview(context, { chat });
  const ask = () => fetch(origin + '/local-models', {
    method: 'POST', headers: { Origin: origin },
    body: new URLSearchParams({ model: 'qwen3:4b', question: 'What is 2 + 2?' }),
  });
  const failed = await ask();
  assert.equal(failed.status, 503);
  assert.match(await failed.text(), /What is 2 \+ 2\?/);
  available = true;
  const recovered = await ask();
  assert.equal(recovered.status, 200);
  assert.match(await recovered.text(), /chat-answer-text">4/);
});

test('private proxy access requires the Director identity and public HTTPS origin', async context => {
  const { origin, path } = await startReview(context, {
    remoteAccess: { host: 'factory.example.ts.net', directorLogin: 'director@example.test' },
  });
  const proxyRequest = (route, headers, body) => new Promise((resolve, reject) => {
    const call = request(origin + route, {
      method: body ? 'POST' : 'GET',
      headers: { Host: 'factory.example.ts.net', ...headers },
    }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    call.on('error', reject);
    call.end(body);
  });
  assert.equal(await proxyRequest('/', {}), 403);
  assert.equal(await proxyRequest('/', { 'Tailscale-User-Login': 'other@example.test' }), 403);
  const identity = { 'Tailscale-User-Login': 'director@example.test' };
  assert.equal(await proxyRequest('/', identity), 200);
  const form = new URLSearchParams({ revision: '1', outcome: 'declined', reason: 'More data needed' });
  assert.equal(await proxyRequest(path + '/decision', {
    ...identity, Origin: 'http://factory.example.ts.net',
    'Content-Type': 'application/x-www-form-urlencoded',
  }, form.toString()), 403);
  assert.equal(await proxyRequest(path + '/decision', {
    ...identity, Origin: 'https://factory.example.ts.net',
    'Content-Type': 'application/x-www-form-urlencoded',
  }, form.toString()), 303);
});

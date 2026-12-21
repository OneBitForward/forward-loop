import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { EvidenceStore } from '../src/evidence-store.js';
import { createReviewServer } from '../src/review/server.js';

async function startReview(context) {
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
  });
  const server = createReviewServer(store).listen(0, '127.0.0.1');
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

  const response = await fetch(origin + path);
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  const page = await response.text();
  assert.match(page, /Evidence \(1\)/);
  assert.match(page, /&lt;script&gt;/);
  assert.doesNotMatch(page, /<script>/);
  assert.match(page, /<label for="decision-reason">/);

  const refinement = await submit(origin, path, {
    revision: '1', outcome: 'refined', reason: 'Reduce the scope',
    title: 'Refined proposal', scope: 'Clarify the time labels', cost: 'One hour',
    unknowns: 'Adoption\nImpact', alternatives: 'Choose a default',
  });
  assert.equal(refinement.status, 303);
  assert.equal(refinement.headers.get('location'), path);
  const comparison = await (await fetch(origin + path)).text();
  assert.match(comparison, /Revision 2 · Current/);
  assert.match(comparison, /Revision 1/);
  assert.match(comparison, /Reduce the scope/);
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
  const [, accent] = css.match(/--accent:\s*(#[\da-f]+);/i);
  assert.ok(content.includes(accent));
  assert.doesNotMatch(content, /undefined/i);
  assert.match(content, /<button type="submit" class="secondary">/);
  assert.match(content, /<button type="submit" disabled>/);
  assert.match(content, /<details class="evidence">/);
});

test('palette previews offer three light/dark pairs and keep candidate colors out of the default guide', async context => {
  const { origin } = await startReview(context);
  const guide = await (await fetch(origin + '/design-system')).text();
  assert.match(guide, /href="\/design-system\/themes"/);
  assert.match(guide, /#176455/);
  assert.doesNotMatch(guide, /#2448c6/);

  const response = await fetch(origin + '/design-system/themes');
  assert.equal(response.status, 200);
  const previews = await response.text();
  assert.equal((previews.match(/class="theme-preview theme-/g) ?? []).length, 6);
  assert.equal((previews.match(/name="typeface"/g) ?? []).length, 3);
  assert.match(previews, /theme-cobalt-light/);
  assert.match(previews, /theme-forest-dark/);
  assert.match(previews, /theme-plum-dark/);
});

import { button, checkbox, escape, radio, statusBadge, textField, textArea } from './shared-controls.mjs';

const statusLabel = { pending: 'Needs decision', approved: 'Approved', declined: 'Declined', refined: 'Refined' };

export const proposalPath = (project, id) => `/projects/${encodeURIComponent(project)}/proposals/${id}`;

export function status(outcome = 'pending') {
  return statusBadge(statusLabel[outcome], outcome);
}

export function brandMark() {
  return `<svg class="brand-mark" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
    <path d="M15 1h3v8h-3a6 6 0 0 0-6 6v8h8a6 6 0 0 0 6-6v-3h8v3a14 14 0 0 1-14 14H1V15A14 14 0 0 1 15 1Z"/>
    <rect x="22" y="1" width="9" height="9" rx="1.5"/>
  </svg>`;
}

export function brandLockup() {
  return `${brandMark()}<span class="brand-label">
    <span class="wordmark">Forward Loop</span>
    <span class="master-brand">OneBit Forward</span>
  </span>`;
}

const icons = {
  system: 'M3 4h18v13H3z M9 21h6m-3-4v4',
  light: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  dark: 'M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11Z',
  next: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  evidence: 'M5 4h14v12H9l-4 4z M9 8h6m-6 4h4',
};

export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`;
}

function appearance() {
  return `<fieldset class="appearance" aria-label="Preview this page">
    ${['system', 'light', 'dark'].map(mode => `<label title="Preview this page in ${mode} mode">
      ${radio({ name: 'appearance', value: mode, label: mode, checked: mode === 'system' })}
      ${icon(mode)}
    </label>`).join('')}
  </fieldset>`;
}

export function layout(title, content, current = 'inbox') {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} · Forward Loop</title>
  <link rel="stylesheet" href="/review.css">
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="masthead">
    <div class="wrap masthead-inner">
      <a class="brand" href="/" aria-label="Forward Loop home">
        ${brandLockup()}
      </a>
      <nav class="main-nav" aria-label="Main">
        <a href="/"${current === 'inbox' ? ' aria-current="page"' : ''}>Inbox</a>
        <a href="/local-models"${current === 'local-models' ? ' aria-current="page"' : ''}>Local models</a>
        <a href="/design-system"${current === 'design' ? ' aria-current="page"' : ''}>Design system</a>
      </nav>
      ${appearance()}
    </div>
  </header>
  <main class="wrap" id="content" tabindex="-1">${content}</main>
</body>
</html>`;
}

export function inbox(proposals) {
  const pending = proposals.filter(proposal => !proposal.outcome);
  const completed = proposals.filter(proposal => proposal.outcome);
  const cards = items => `<ul class="queue">${items.map(proposal => `
    <li class="queue-item">
      <a class="card" href="${proposalPath(proposal.projectId, proposal.id)}" aria-labelledby="open-${proposal.id} title-${proposal.id}">
        <span class="card-top">
          <span class="meta">${escape(proposal.projectName)} · Revision ${proposal.revision}</span>
          ${proposal.outcome ? status(proposal.outcome) : ''}
        </span>
        <span class="queue-title" id="title-${proposal.id}">${escape(proposal.title)}</span>
        <span class="scope">${escape(proposal.scope)}</span>
        <span class="queue-footer">
          <span class="meta">${icon('evidence')} Evidence (${proposal.evidenceCount})</span>
          <span class="open-label" id="open-${proposal.id}">${proposal.outcome ? 'View decision' : 'Review proposal'} ${icon('next')}</span>
        </span>
      </a>
    </li>`).join('')}</ul>`;

  return layout('Review inbox', `<div class="inbox">
    <h1>Review inbox</h1>
    <section aria-labelledby="needs-decision">
      <h2 id="needs-decision">Awaiting review <span class="count">${pending.length}</span></h2>
      ${pending.length ? cards(pending) : '<p class="empty">No proposals are waiting for review.</p>'}
    </section>
    ${completed.length ? `<section aria-labelledby="completed">
      <h2 id="completed">Decision history <span class="count">${completed.length}</span></h2>${cards(completed)}
    </section>` : ''}
  </div>`);
}

function list(items, empty) {
  return items.length ? `<ul>${items.map(item => `<li>${escape(item)}</li>`).join('')}</ul>` : `<p>${empty}</p>`;
}

function revisionCard({ revision, createdAt, draft, decision }, currentTitle, current = false) {
  return `<article class="card revision" aria-labelledby="revision-${revision}">
    <div class="card-top">
      <h2 id="revision-${revision}">Revision ${revision}${current ? ' · Current' : ''}</h2>
      ${status(decision?.outcome)}
    </div>
    <p class="meta"><time datetime="${escape(createdAt)}">${escape(createdAt.replace('T', ' ').slice(0, 16))} UTC</time></p>
    ${draft.title === currentTitle ? '' : `<h3>${escape(draft.title)}</h3>`}
    <dl>
      <dt>Scope</dt><dd>${escape(draft.scope)}</dd>
      <dt>Estimated cost</dt><dd>${escape(draft.cost)}</dd>
      ${draft.requirements ? `<dt>Constraints</dt><dd>${list(draft.requirements.constraints, 'None recorded.')}</dd>
      <dt>Acceptance test</dt><dd>${escape(draft.requirements.acceptanceTest)}</dd>` : ''}
      <dt>Unknowns</dt><dd>${list(draft.unknowns, 'None recorded.')}</dd>
      <dt>Alternatives</dt><dd>${list(draft.alternatives, 'None recorded.')}</dd>
    </dl>
    <details class="evidence"${current ? ' open' : ''}>
      <summary>Evidence (${draft.evidence.length})</summary>
      <p class="meta">${draft.independentReports} distinct reporters · ${draft.reproduced ? 'Failure reproduced' : 'Reproduction pending'}</p>
      <ul>${draft.evidence.map(item => `<li><strong>${escape(item.source)} · ${escape(item.sourceId)}</strong>
        <p>${escape(item.excerpt)}</p></li>`).join('')}</ul>
    </details>
    ${decision ? `<div class="decision">
      <h3>Decision</h3>
      <p>${escape(decision.reason)}</p>
      <p class="meta">${escape(decision.actor)} · <time datetime="${escape(decision.decidedAt)}">${escape(decision.decidedAt.replace('T', ' ').slice(0, 16))} UTC</time></p>
    </div>` : ''}
  </article>`;
}

function decisionForms(path, { revision, draft }) {
  const action = `${path}/decision`;
  const version = `<input type="hidden" name="revision" value="${revision}">`;
  const field = (name, label, value, multiline = false) => (multiline ? textArea : textField)({
    id: `refine-${name}`, name, label, value, required: !multiline || name === 'scope',
  });
  return `<section class="card decision-panel" aria-labelledby="decision">
    <h2 id="decision">Decide on revision ${revision}</h2>
    <form method="post" action="${action}">
      ${version}
      ${textArea({ id: 'decision-reason', name: 'reason', label: 'Reason', rows: 2, required: true })}
      <div class="actions">
        ${button('Approve revision', { submit: true, name: 'outcome', value: 'approved' })}
        ${button('Decline', { submit: true, secondary: true, name: 'outcome', value: 'declined' })}
      </div>
    </form>
    <details class="refine">
      <summary>Refine this proposal</summary>
      <form method="post" action="${action}">
        ${version}
        <input type="hidden" name="outcome" value="refined">
        ${field('title', 'Title', draft.title)}
        ${field('scope', 'Scope', draft.scope, true)}
        ${field('cost', 'Estimated cost', draft.cost)}
        ${field('unknowns', 'Unknowns, one per line', draft.unknowns.join('\n'), true)}
        ${field('alternatives', 'Alternatives, one per line', draft.alternatives.join('\n'), true)}
        ${field('constraints', 'Constraints, one per line', draft.requirements?.constraints.join('\n') ?? '', true)}
        ${field('acceptanceTest', 'Acceptance test', draft.requirements?.acceptanceTest ?? '', true)}
        ${textArea({ id: 'refinement-reason', name: 'reason', label: 'Reason for refinement', rows: 2, required: true })}
        <div class="actions">${button('Save new revision', { submit: true })}</div>
      </form>
    </details>
  </section>`;
}

export function proposalPage(proposal, message) {
  const current = proposal.revisions.at(-1);
  const older = proposal.revisions.slice(0, -2).reverse();
  const previous = proposal.revisions.at(-2);
  return layout(current.draft.title, `
    <a class="back" href="/">${icon('back')} Review inbox</a>
    <p class="meta">${escape(proposal.projectName)} · Proposal ${proposal.id}</p>
    <h1>${escape(current.draft.title)}</h1>
    ${message ? `<p class="notice" role="alert">${escape(message)}</p>` : ''}
    ${previous ? checkbox({ label: `Compare with revision ${previous.revision}`, className: 'compare', controls: 'comparison' }) : ''}
    <div class="review-grid">
      ${revisionCard(current, current.draft.title, true)}
      ${previous ? `<div id="comparison">${revisionCard(previous, current.draft.title)}</div>` : ''}
      ${current.decision ? '' : decisionForms(proposalPath(proposal.projectId, proposal.id), current)}
    </div>
    ${older.length ? `<details class="history"><summary>Earlier revisions (${older.length})</summary>
      <div class="revisions">${older.map(entry => revisionCard(entry, current.draft.title)).join('')}</div>
    </details>` : ''}`, null);
}

export function errorPage(title, message) {
  return layout(title, `<h1>${escape(title)}</h1><p>${escape(message)}</p><a class="back" href="/">${icon('back')} Review inbox</a>`, null);
}

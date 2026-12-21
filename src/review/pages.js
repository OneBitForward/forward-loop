const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = text => String(text).replace(/[&<>"']/g, character => entities[character]);
const statusLabel = { pending: 'Needs decision', approved: 'Approved', declined: 'Declined', refined: 'Refined' };

export const proposalPath = (project, id) => `/projects/${encodeURIComponent(project)}/proposals/${id}`;

export function status(outcome = 'pending') {
  return `<span class="status" data-state="${outcome}">${statusLabel[outcome]}</span>`;
}

export function brandLockup() {
  return `<span class="brand-mark" aria-hidden="true"></span>
    <span class="brand-label">
      <span class="wordmark">Forward <span>Loop</span></span>
      <span class="master-brand">OneBit Forward</span>
    </span>`;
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
        <a href="/"${current === 'inbox' ? ' aria-current="page"' : ''}>Review inbox</a>
        <a href="/design-system"${current === 'design' ? ' aria-current="page"' : ''}>Design system</a>
      </nav>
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
      <div>
        <p class="meta">${escape(proposal.projectName)} · Revision ${proposal.revision}</p>
        <a href="${proposalPath(proposal.projectId, proposal.id)}">${escape(proposal.title)}</a>
      </div>
      ${status(proposal.outcome ?? 'pending')}
    </li>`).join('')}</ul>`;

  return layout('Review inbox', `
    <h1>Review inbox</h1>
    <section aria-labelledby="needs-decision">
      <h2 id="needs-decision">Needs a decision <span class="count">${pending.length}</span></h2>
      ${pending.length ? cards(pending) : '<p class="empty">No proposals are waiting for review.</p>'}
    </section>
    ${completed.length ? `<section aria-labelledby="completed">
      <h2 id="completed">Decision history</h2>${cards(completed)}
    </section>` : ''}`);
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
  const field = (name, label, value, multiline = false) => `<label for="refine-${name}">${label}</label>${
    multiline
      ? `<textarea id="refine-${name}" name="${name}" rows="3"${name === 'scope' ? ' required' : ''}>${escape(value)}</textarea>`
      : `<input id="refine-${name}" name="${name}" type="text" value="${escape(value)}" required>`
  }`;
  return `<section class="card decision-panel" aria-labelledby="decision">
    <h2 id="decision">Decide on revision ${revision}</h2>
    <form method="post" action="${action}">
      ${version}
      <label for="decision-reason">Reason</label>
      <textarea id="decision-reason" name="reason" rows="2" required></textarea>
      <div class="actions">
        <button type="submit" name="outcome" value="approved">Approve revision</button>
        <button type="submit" class="secondary" name="outcome" value="declined">Decline</button>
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
        <label for="refinement-reason">Reason for refinement</label>
        <textarea id="refinement-reason" name="reason" rows="2" required></textarea>
        <div class="actions"><button type="submit">Save new revision</button></div>
      </form>
    </details>
  </section>`;
}

export function proposalPage(proposal, message) {
  const current = proposal.revisions.at(-1);
  const older = proposal.revisions.slice(0, -2).reverse();
  const previous = proposal.revisions.at(-2);
  return layout(current.draft.title, `
    <a class="back" href="/">Review inbox</a>
    <p class="meta">${escape(proposal.projectName)} · Proposal ${proposal.id}</p>
    <h1>${escape(current.draft.title)}</h1>
    ${message ? `<p class="notice" role="alert">${escape(message)}</p>` : ''}
    <div class="revisions">
      ${revisionCard(current, current.draft.title, true)}
      ${previous ? revisionCard(previous, current.draft.title) : ''}
    </div>
    ${current.decision ? '' : decisionForms(proposalPath(proposal.projectId, proposal.id), current)}
    ${older.length ? `<details class="history"><summary>Earlier revisions (${older.length})</summary>
      <div class="revisions">${older.map(entry => revisionCard(entry, current.draft.title)).join('')}</div>
    </details>` : ''}`, null);
}

export function errorPage(title, message) {
  return layout(title, `<h1>${escape(title)}</h1><p>${escape(message)}</p><a href="/">Review inbox</a>`, null);
}

import { brandLockup, escape, layout, status } from './pages.js';

const colorRoles = {
  background: 'Page background',
  surface: 'Cards and fields',
  'surface-subtle': 'Subtle fill and secondary hover',
  text: 'Primary text',
  muted: 'Supporting text',
  border: 'Control boundaries',
  accent: 'Primary actions and focus',
  'accent-text': 'Text on primary actions',
  'accent-hover': 'Primary hover',
  masthead: 'Warm brand surface',
  'masthead-border': 'Brand divider',
  'pending-surface': 'Pending fill',
  'pending-text': 'Pending text',
  'positive-surface': 'Approved fill',
  'positive-text': 'Approved text',
};

export const swatchStyles = Object.keys(colorRoles)
  .map(name => `.swatch-${name} { background-color: var(--${name}); }`).join('\n');

export function designSystem(stylesheet) {
  // Read the displayed values from the same stylesheets the browser receives.
  const rootStyles = Array.from(stylesheet.matchAll(/:root\s*\{([^}]+)\}/g), match => match[1]).join('\n');
  const tokens = new Map(Array.from(rootStyles.matchAll(/^\s*--([a-z0-9-]+):\s*([^;]+);/gm),
    ([, name, value]) => [name, value.trim()]));
  const swatches = Object.entries(colorRoles).map(([name, role]) => `<li class="swatch">
      <span class="swatch-color swatch-${name}" aria-hidden="true"></span>
      <strong>${role}</strong>
      <code>--${name}</code>
      <span class="meta">${escape(tokens.get(name))}</span>
    </li>`).join('');
  const spacing = [...tokens].filter(([name]) => name.startsWith('space-') || name.startsWith('radius-'))
    .map(([name, value]) => `<div><dt><code>--${name}</code></dt><dd>${escape(value)}</dd></div>`).join('');

  return layout('Design system', `
    <div class="guide">
      <header class="guide-intro">
        <h1>Design system</h1>
        <p>Brand, tokens, and live controls used in Forward Loop.</p>
        <p><a class="preview-entry" href="/design-system/themes">Compare palette previews <span aria-hidden="true">→</span></a></p>
        <nav class="guide-nav" aria-label="Design system sections">
          <a href="#branding">Branding</a><a href="#colors">Colors</a>
          <a href="#type">Typography and spacing</a><a href="#controls">Controls</a>
          <a href="#patterns">Review patterns</a>
        </nav>
      </header>

      <section id="branding" aria-labelledby="branding-title">
        <h2 id="branding-title">Branding</h2>
        <div class="brand sample-brand">${brandLockup()}</div>
        <p>Lead with the product name. Use the small stepped mark beside it and the OneBit Forward endorsement below. The warm header surface draws from Dividendswork. Keep the two words readable at small sizes.</p>
      </section>

      <section id="colors" aria-labelledby="colors-title">
        <h2 id="colors-title">Colors</h2>
        <ul class="swatches">${swatches}</ul>
      </section>

      <section id="type" aria-labelledby="type-title">
        <h2 id="type-title">Typography and spacing</h2>
        <div class="examples">
          <article class="card type-samples">
            <h3>Type roles</h3>
            <p class="wordmark">Forward <span>Loop</span></p>
            <code>${escape(tokens.get('font-wordmark'))}</code>
            <p class="sample-heading">Review inbox</p>
            <p>Body text describes evidence and actions.</p>
            <p class="meta">Small text shows revision numbers and times.</p>
            <code>${escape(tokens.get('font-body'))}</code>
          </article>
          <article class="card">
            <h3>Spacing and corners</h3>
            <dl class="token-list">${spacing}</dl>
          </article>
        </div>
      </section>

      <section id="controls" aria-labelledby="controls-title">
        <h2 id="controls-title">Controls</h2>
        <p>Hover to inspect pointer states, or press Tab to check keyboard focus.</p>
        <div class="examples">
          <article class="card">
            <h3>Actions and links</h3>
            <div class="actions">
              <button type="submit">Primary action</button>
              <button type="submit" class="secondary">Secondary action</button>
              <button type="submit" disabled>Disabled</button>
            </div>
            <p><a href="#patterns">Text link to review patterns</a></p>
            <p class="meta">Buttons and links use a tint on hover and a visible outline for keyboard focus.</p>
          </article>
          <article class="card">
            <h3>Fields</h3>
            <div class="sample-fields">
              <label for="sample-title">Proposal title</label>
              <input id="sample-title" type="text" value="Clarify the time picker">
              <label for="sample-filter">Decision filter</label>
              <select id="sample-filter"><option>All decisions</option><option>Needs decision</option><option>Approved</option></select>
              <label for="sample-reason">Reason</label>
              <textarea id="sample-reason" rows="2">The evidence supports a change to the picker.</textarea>
              <label for="sample-locked">Locked revision</label>
              <input id="sample-locked" type="text" value="Revision 1" disabled>
            </div>
          </article>
        </div>
      </section>

      <section id="patterns" aria-labelledby="patterns-title">
        <h2 id="patterns-title">Review patterns</h2>
        <div class="examples">
          <article class="card">
            <h3>Decision states</h3>
            <div class="actions">${['pending', 'approved', 'declined', 'refined'].map(status).join('')}</div>
            <p class="meta">Show the state in text so it can be read independently of color.</p>
          </article>
          <article class="card">
            <h3>Evidence and feedback</h3>
            <details class="evidence">
              <summary>Evidence (1)</summary>
              <p>A report describes two occurrences of 01:30 on the same day.</p>
            </details>
            <p class="notice">Stale revision. Review the current revision before deciding.</p>
          </article>
        </div>
      </section>
    </div>`, 'design');
}

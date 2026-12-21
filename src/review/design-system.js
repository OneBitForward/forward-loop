import { brandLockup, brandMark, escape, icon, layout, status } from './pages.js';

const colors = {
  brand: 'Brand', text: 'Ink', muted: 'Muted', line: 'Divider', background: 'Canvas', surface: 'Surface',
  'brand-mark': 'Mark on brand', 'surface-subtle': 'Subtle fill', border: 'Field border', accent: 'Primary action',
  'accent-text': 'Action label', 'accent-hover': 'Action hover', focus: 'Focus ring',
  'pending-surface': 'Pending fill', 'pending-text': 'Pending text',
  'positive-surface': 'Approved fill', 'positive-text': 'Approved text',
  'negative-surface': 'Declined fill', 'negative-text': 'Declined text',
};

function tokensFrom(css) {
  return new Map(Array.from(css.matchAll(/^\s*--([a-z0-9-]+):\s*([^;]+);/gm),
    ([, name, value]) => [name, value.trim()]));
}

function palettePicker(palettes) {
  return `<section id="palettes">
    <h2 id="palette-title">Product palettes</h2>
    <div class="palette-grid" role="radiogroup" aria-labelledby="palette-title">
      ${palettes.map(({ id }, index) => `<label class="palette-option" data-palette="${id}">
        <span class="palette-strip" aria-hidden="true">
          ${['brand', 'accent', 'muted', 'line', 'background'].map(name => `<span class="swatch-${name}"></span>`).join('')}
        </span>
        <span class="palette-label">
          <input type="radio" name="palette" id="palette-${id}" value="${id}"${index === 0 ? ' checked' : ''}>
          ${id.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' + ')}
        </span>
      </label>`).join('')}
    </div>
  </section>`;
}

function colorGuide(tokens, palettes) {
  // Keep the hex values selectable, including when switching palettes without scripts.
  function hex(name, mode) {
    const value = source => source.get(name).match(/^light-dark\((#\w+),\s*(#\w+)\)$/)[mode];
    if (tokens.has(name)) return value(tokens);
    return palettes.map(({ id, values }) =>
      `<span class="palette-value value-${id}">${value(values)}</span>`).join('');
  }
  const values = Object.entries(colors).map(([name, role]) => ({
    name, role, light: hex(name, 1), dark: hex(name, 2),
  }));
  return `<ul class="swatches">${values.slice(0, 6).map(({ name, role, light, dark }) => `
    <li><span class="swatch swatch-${name}"></span><strong>${role}</strong>
      <code class="light-value">${light}</code><code class="dark-value">${dark}</code>
    </li>`).join('')}</ul>
    <details class="token-details">
      <summary>All color values</summary>
      <table>
        <thead><tr><th>Role and token</th><th>Light</th><th>Dark</th></tr></thead>
        <tbody>${values.map(({ name, role, light, dark }) => `
          <tr><th scope="row">${role}<code>--${name}</code></th>
            <td><span class="swatch swatch-${name} light"></span><code>${light}</code></td>
            <td><span class="swatch swatch-${name} dark"></span><code>${dark}</code></td>
          </tr>`).join('')}
        </tbody>
      </table>
    </details>`;
}

export function designSystem(sharedStyles) {
  const tokens = tokensFrom(sharedStyles.match(/:root\s*\{([^}]+)\}/)[1]);
  const palettes = Array.from(sharedStyles.matchAll(/\[data-palette="([a-z-]+)"\]\s*\{([^}]+)\}/g),
    ([, id, declarations]) => ({ id, declarations, values: tokensFrom(declarations) }));
  const sizes = [...tokens].filter(([name]) => name.startsWith('space-') || name.startsWith('radius-'));
  const spacing = sizes.map(([name, value]) => `<div class="sample-${name}">
    <dt><code>--${name}</code></dt><dd>${escape(value)}</dd></div>`).join('');
  const styles = [
    ...palettes.map(({ id, declarations }) => `:root:has(#palette-${id}:checked) {${declarations}}
      :root:has(#palette-${id}:checked) .value-${id} { display: inline; }`),
    ...Object.keys(colors).map(name => `.swatch-${name} { background-color: var(--${name}); }`),
    ...sizes.map(([name]) => `.sample-${name}::after { ${name.startsWith('space-') ? 'width' : 'border-radius'}: var(--${name}); }`),
  ].join('\n');

  const page = layout('Design system', `
    <div class="guide">
      <nav class="guide-nav" aria-label="Design system sections">
        <h2>Foundations</h2>
        <a href="#palettes">Palettes</a><a href="#branding">Brand</a><a href="#colors">Color</a>
        <a href="#type">Typography</a><a href="#spacing">Spacing</a>
        <h2>Components</h2>
        <a href="#controls">Controls</a><a href="#patterns">Review patterns</a>
      </nav>
      <div>
        <header class="guide-intro">
          <h1>Design system</h1>
          <p>Choose a palette to preview the whole guide. Switch between light and dark in the header.</p>
        </header>
        ${palettePicker(palettes)}
        <section id="branding">
          <h2>Brand</h2>
          <div class="brand-board">
            <div class="brand">${brandLockup()}</div>
            <div class="mark-tile">${brandMark()}</div>
          </div>
        </section>

        <section id="colors">
          <h2>Color</h2>
          ${colorGuide(tokens, palettes)}
        </section>

        <section id="type">
          <h2>Typography</h2>
          <article class="card type-samples">
            <p class="sample-heading">Review inbox</p>
            <p class="queue-title">Choose a time when the clocks change</p>
            <p>Show both occurrences of 01:30 and confirm the selected time.</p>
            <p class="meta">Reminders · Revision 2</p>
            <code>${escape(tokens.get('font-body'))}</code>
          </article>
        </section>

        <section id="spacing">
          <h2>Spacing and corners</h2>
          <dl class="card token-list">${spacing}</dl>
        </section>

        <section id="controls">
          <h2>Controls</h2>
          <div class="examples">
            <article class="card">
              <h3>Actions and links</h3>
              <div class="actions">
                <button type="submit">Approve</button>
                <button type="submit" class="secondary">Decline</button>
                <button type="submit" disabled>Save</button>
              </div>
              <a class="back" href="/">${icon('back')} Review inbox</a>
              <h3>Selection</h3>
              <label class="compare"><input type="checkbox"> Compare revisions</label>
              <p class="meta">Tab through the samples to check focus. Sample actions leave proposals unchanged.</p>
            </article>
            <article class="card">
              <h3>Fields</h3>
              <div class="sample-fields">
                <label for="sample-title">Proposal title</label>
                <input id="sample-title" type="text" value="Clarify the time picker">
                <label for="sample-filter">Decision filter</label>
                <span class="select-field">
                  <select id="sample-filter"><option>All decisions</option><option>Needs decision</option><option>Approved</option><option>Declined</option></select>
                </span>
                <label for="sample-reason">Reason</label>
                <textarea id="sample-reason" rows="2" placeholder="Add a reason"></textarea>
                <label for="sample-locked">Locked revision</label>
                <input id="sample-locked" type="text" value="Revision 1" disabled>
              </div>
            </article>
          </div>
        </section>

        <section id="patterns">
          <h2>Review patterns</h2>
          <div class="card">
            <h3>Decision states</h3>
            <div class="actions">${['pending', 'approved', 'declined', 'refined'].map(status).join('')}</div>
            <details class="evidence">
              <summary>Evidence (1)</summary>
              <p>A report describes two occurrences of 01:30 on the same day.</p>
            </details>
            <p class="notice">Stale revision. Review the current revision before deciding.</p>
          </div>
        </section>
      </div>
    </div>`, 'design');
  return { page, styles };
}

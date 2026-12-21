import { brandLockup, layout, status } from './pages.js';

const palettes = [
  {
    id: 'cobalt',
    name: 'Cobalt + Citrus',
    description: 'Clear blue actions with a yellow accent and cool neutral surfaces.',
    light: {
      background: '#eef2ff', surface: '#ffffff', 'surface-subtle': '#e5ebfd',
      text: '#172448', muted: '#4e5e80', border: '#7482a6',
      accent: '#2448c6', 'accent-hover': '#1a3598', 'accent-text': '#ffffff',
      signal: '#e6a700',
    },
    dark: {
      background: '#10172b', surface: '#17223d', 'surface-subtle': '#243253',
      text: '#f0f3ff', muted: '#b3c0e0', border: '#8393bb',
      accent: '#9ab3ff', 'accent-hover': '#b9c9ff', 'accent-text': '#10172b',
      signal: '#ffd457',
    },
  },
  {
    id: 'forest',
    name: 'Forest + Lime',
    description: 'Deep green actions and a bright lime accent on green-tinted neutrals.',
    light: {
      background: '#eef4e2', surface: '#fcfff6', 'surface-subtle': '#e3edcc',
      text: '#142b21', muted: '#466052', border: '#6f8475',
      accent: '#105d42', 'accent-hover': '#08452e', 'accent-text': '#ffffff',
      signal: '#8ebc2e',
    },
    dark: {
      background: '#0e2119', surface: '#162f25', 'surface-subtle': '#234438',
      text: '#f0f8e9', muted: '#bdd2c4', border: '#7b9b88',
      accent: '#b6eb65', 'accent-hover': '#c9f693', 'accent-text': '#14281c',
      signal: '#52d999',
    },
  },
  {
    id: 'plum',
    name: 'Plum + Coral',
    description: 'Rich plum actions with coral highlights and warm, rosy surfaces.',
    light: {
      background: '#fff0ed', surface: '#fffaf8', 'surface-subtle': '#f6e1ea',
      text: '#321d38', muted: '#6b4c6a', border: '#947589',
      accent: '#81356f', 'accent-hover': '#632552', 'accent-text': '#ffffff',
      signal: '#ed7d65',
    },
    dark: {
      background: '#281729', surface: '#382139', 'surface-subtle': '#502b4b',
      text: '#fff0f8', muted: '#e2becf', border: '#a8809c',
      accent: '#ffac96', 'accent-hover': '#ffc0b0', 'accent-text': '#321d38',
      signal: '#f09ee4',
    },
  },
];

const modes = ['light', 'dark'];
const darkStatuses = {
  'pending-surface': '#443419', 'pending-text': '#ffdf9a',
  'positive-surface': '#1b4434', 'positive-text': '#b9e8ca',
};

export const themeStyles = palettes.flatMap(palette => modes.map(mode => {
  const tokens = mode === 'dark' ? { ...palette.dark, ...darkStatuses } : palette.light;
  const properties = Object.entries(tokens).map(([name, value]) => `  --${name}: ${value};`).join('\n');
  return `.theme-${palette.id}-${mode} {\n  color-scheme: ${mode};\n${properties}\n}`;
})).join('\n');

function sample(palette, mode) {
  const label = mode === 'light' ? 'Light' : 'Dark';
  const id = `${palette.id}-${mode}`;
  return `<article class="theme-preview theme-${id}" aria-labelledby="sample-${id}">
    <header class="theme-preview-header">
      <div class="brand">${brandLockup()}</div>
      <h3 id="sample-${id}">${label}</h3>
    </header>
    <div class="card theme-card">
      <div class="card-top">
        <h4>Proposal review</h4>
        ${status('pending')}
      </div>
      <p>Let people choose which time to use when the clocks change.</p>
      <div class="sample-fields">
        <label for="reason-${id}">Decision reason</label>
        <input id="reason-${id}" type="text" placeholder="Add a reason">
      </div>
      <div class="actions">
        <button type="submit">Approve</button>
        <button type="submit" class="secondary">Request changes</button>
      </div>
    </div>
    <dl class="theme-colors" aria-label="Key colors">
      ${[['accent', 'Action'], ['signal', 'Highlight'], ['background', 'Canvas'], ['surface', 'Card']].map(([key, name]) =>
        `<div><dt><span class="theme-chip chip-${key}" aria-hidden="true"></span>${name}</dt><dd><code>${palette[mode][key]}</code></dd></div>`).join('')}
    </dl>
  </article>`;
}

export function themePreviews() {
  return layout('Palette previews', `<div class="guide theme-studio">
    <header class="guide-intro">
      <a class="back" href="/design-system">Design system</a>
      <h1>Palette previews</h1>
      <p>Compare the same review controls in light and dark. Choose the typeface independently of the palette.</p>
    </header>
    <fieldset class="type-picker">
      <legend>Preview typeface</legend>
      <label><input id="preview-helvetica" type="radio" name="typeface" checked> Helvetica</label>
      <label><input id="preview-system" type="radio" name="typeface"> System sans</label>
      <label><input id="preview-avenir" type="radio" name="typeface"> Avenir Next (current)</label>
    </fieldset>
    ${palettes.map(palette => `<section aria-labelledby="palette-${palette.id}">
      <h2 id="palette-${palette.id}">${palette.name}</h2>
      <p>${palette.description}</p>
      <div class="examples theme-pair">${modes.map(mode => sample(palette, mode)).join('')}</div>
    </section>`).join('')}
  </div>`, 'design');
}

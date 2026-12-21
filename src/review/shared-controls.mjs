const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = value => String(value).replace(/[&<>"']/g, character => entities[character]);

function attribute(name, value) {
  return value == null ? '' : ` ${name}="${escape(value)}"`;
}

function fieldAttributes({ id, name, required, disabled, describedBy }) {
  return attribute('id', id) + attribute('name', name) + attribute('aria-describedby', describedBy)
    + (required ? ' required' : '') + (disabled ? ' disabled' : '');
}

function fieldLabel(id, label) {
  return `<label for="${escape(id)}">${escape(label)}</label>`;
}

export function button(label, { submit = false, secondary = false, disabled = false, name, value } = {}) {
  return `<button type="${submit ? 'submit' : 'button'}"${secondary ? ' class="secondary"' : ''}${attribute('name', name)}${attribute('value', value)}${disabled ? ' disabled' : ''}>${escape(label)}</button>`;
}

export function textField({ label, value, placeholder, ...field }) {
  return `${fieldLabel(field.id, label)}
    <input${fieldAttributes(field)} type="text"${attribute('value', value)}${attribute('placeholder', placeholder)}>`;
}

export function textArea({ label, value = '', placeholder, rows = 3, ...field }) {
  // HTML discards one newline immediately after the opening textarea tag.
  return `${fieldLabel(field.id, label)}
    <textarea${fieldAttributes(field)}${attribute('rows', rows)}${attribute('placeholder', placeholder)}>
${escape(value)}</textarea>`;
}

export function selectField({ label, options, value, ...field }) {
  const items = options.map(option => `<option value="${escape(option.value)}"${option.value === value ? ' selected' : ''}${option.disabled ? ' disabled' : ''}>${escape(option.label)}</option>`);
  return `${fieldLabel(field.id, label)}
    <span class="select-field"><select${fieldAttributes(field)}>${items.join('')}</select></span>`;
}

function choiceInput(type, { value, checked, controls, label, title, ...field }) {
  return `<input type="${type}"${fieldAttributes(field)}${attribute('value', value)}${attribute('aria-controls', controls)}${attribute('aria-label', label)}${attribute('title', title)}${checked ? ' checked' : ''}>`;
}

export function checkbox({ label, className, ...field }) {
  return `<label${attribute('class', className)}>${choiceInput('checkbox', field)} ${escape(label)}</label>`;
}

// Wrap this input in a label, or provide an accessible name for an icon-only radio.
export function radio(field) {
  return choiceInput('radio', field);
}

export function statusBadge(label, state) {
  return `<span class="status"${attribute('data-state', state)}>${escape(label)}</span>`;
}

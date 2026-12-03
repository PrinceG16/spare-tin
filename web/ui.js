const counts = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const units = new Map([
  ['ml', [1000, 'L', 'ml']],
  ['g', [1000, 'kg', 'g']],
]);

const symbols = {
  add: 'add', arrow: 'arrow_forward', calendar: 'calendar_today', check: 'check',
  chevron: 'chevron_right', close: 'close', copy: 'content_copy', droplet: 'water_drop',
  inventory: 'inventory_2', plan: 'menu_book', plus: 'add', print: 'print',
  search: 'search', settings: 'settings', shopping: 'shopping_basket',
  sliders: 'tune', utensils: 'restaurant', offline: 'wifi_off',
};

export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function formatQuantity(quantity, unit) {
  if (!Number.isFinite(quantity)) return 'Unknown';
  const scale = units.get(unit);
  if (!scale) return counts.format(quantity);
  const [threshold, larger, smaller] = scale;
  if (Math.abs(quantity) >= threshold) return `${counts.format(quantity / threshold)} ${larger}`;
  return `${counts.format(quantity)} ${smaller}`;
}

export function formatMoney(pence) {
  return Number.isSafeInteger(pence) ? pounds.format(pence / 100) : 'Check price at shop';
}

export function formatDate(value) {
  if (!value) return 'Unknown date';
  const label = String(value);
  const monthOnly = /^\d{4}-\d{2}$/.test(label);
  const date = new Date(monthOnly ? `${label}-01T12:00:00` : label.length === 10 ? `${label}T12:00:00` : label);
  if (!Number.isFinite(date.getTime())) return 'Unknown date';
  const options = { month: 'long', year: 'numeric' };
  if (!monthOnly) options.day = 'numeric';
  return new Intl.DateTimeFormat('en-GB', options).format(date);
}

export function icon(name) {
  const symbol = symbols[name];
  return symbol ? `<span class="symbol" aria-hidden="true">${symbol}</span>` : '';
}

export function rangeField({
  name, label, value, min, max, step = 1, display = String(value), minLabel, maxLabel,
}) {
  return `<label class="range-field">
    <span class="range-head"><span>${escape(label)}</span><span class="range-value" aria-hidden="true">${escape(display)}</span></span>
    <input class="range-input" type="range" id="range-${escape(name)}" name="${escape(name)}"
      aria-label="${escape(label)}" aria-valuetext="${escape(display)}"
      min="${min}" max="${max}" step="${step}" value="${value}">
    ${minLabel != null && maxLabel != null ? `<span class="range-bounds" aria-hidden="true">
      <span>${escape(minLabel)}</span><span>${escape(maxLabel)}</span>
    </span>` : ''}
  </label>`;
}

export function showRangeValue(input, display) {
  input.setAttribute('aria-valuetext', display);
  input.closest('.range-field').querySelector('.range-value').textContent = display;
}

export function quantityStepper({ name, label, value = 1, min = 1, max = 999, step = 1 }) {
  return `<div class="quantity-stepper">
    <span class="quantity-stepper-label" aria-hidden="true">${escape(label)}</span>
    <div class="quantity-stepper-controls">
      <button type="button" data-step="-1" aria-label="Decrease ${escape(label)}"
        aria-disabled="${value <= min}">−</button>
      <input data-stepper type="number" name="${escape(name)}" value="${value}" min="${min}" max="${max}"
        step="${step}" inputmode="${Number.isInteger(step) ? 'numeric' : 'decimal'}" aria-label="${escape(label)}" required>
      <button type="button" data-step="1" aria-label="Increase ${escape(label)}"
        aria-disabled="${value >= max}">+</button>
    </div>
  </div>`;
}

export function syncQuantityStepper(input) {
  const stepper = input.closest('.quantity-stepper');
  stepper.querySelector('[data-step="-1"]').setAttribute('aria-disabled', String(input.valueAsNumber <= Number(input.min)));
  stepper.querySelector('[data-step="1"]').setAttribute('aria-disabled', String(input.valueAsNumber >= Number(input.max)));
}

export function localDate(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

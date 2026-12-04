import { categories, guidance, products as catalogueProducts, starterFoods } from './catalogue.js';
import { applyStockChange, batchStatus, canonicalQuantity, dateEnd, undoStockChange } from './engine.js';
import { escape, formatQuantity, formatDate, icon, quantityStepper, rangeField, showRangeValue } from './ui.js';

const dateTypes = {
  'use-by': 'Use-by',
  'best-before': 'Best-before',
  expiry: 'Printed expiry',
  review: 'Check or service reminder',
};

const conditions = ['Working', 'Needs checking', 'Needs replacing'];
const equipmentKinds = new Set(['equipment', 'stove', 'generator', 'petrol']);
const reviewedPriority = ['replace', 'review-quality', 'check-equipment', 'use-first'];
const commonItems = [['water', 'Drinking water'], ['white-beans', 'Tinned beans'], ['tuna', 'Tinned tuna'], ['pineapple', 'Tinned pineapple']];
const litreNumber = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });
const nationalNames = {
  england: 'England', scotland: 'Scotland', wales: 'Wales', 'northern-ireland': 'Northern Ireland',
};

function options(values, selected) {
  return values.map(([value, label]) => `<option value="${escape(value)}"${selected === value ? ' selected' : ''}>${escape(label)}</option>`).join('');
}

function stockDay(ctx) {
  return typeof ctx.today === 'function' ? ctx.today() : ctx.today;
}

function productById(ctx, id) {
  return ctx.state.products.find(product => product.id === id);
}

function itemBatches(ctx, id) {
  return ctx.state.batches.filter(batch => batch.productId === id && batch.quantity > 0);
}

function isEquipment(product) {
  return equipmentKinds.has(product.kind) || product.category === 'equipment';
}

function totalQuantity(batches) {
  return batches.reduce((total, batch) => total + batch.quantity, 0);
}

function quantityLabel(product, quantity) {
  if (product.unit === 'ml' && (product.id === 'water' || quantity >= 1000)) {
    return `${litreNumber.format(quantity / 1000)} ${quantity === 1000 ? 'litre' : 'litres'}`;
  }
  const basis = product.unit === 'g' && product.basis === 'drained' ? ' drained' : '';
  return `${formatQuantity(quantity, product.unit)}${basis}`;
}

function packName(product) {
  if (product.id === 'water') return 'bottle';
  if (product.category === 'food' && /\btinned\b/i.test(product.name)) return 'tin';
  return 'pack';
}

function countedPacks(count, noun) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function sealedPacks(batch) {
  if (batch.packState !== 'sealed' || batch.openedOn || !batch.packSize || batch.packCount === null) return 0;
  const count = batch.quantity / batch.packSize;
  return Number.isSafeInteger(count) ? count : 0;
}

export function cupboardQuantity(product, batches) {
  const total = totalQuantity(batches);
  const noun = packName(product);
  if (noun === 'pack') return product.unit === 'count' ? countedPacks(total, 'item') : quantityLabel(product, total);
  const count = batches.reduce((sum, batch) => sum + sealedPacks(batch), 0);
  if (!count) return quantityLabel(product, total);
  if (noun === 'bottle') return `${quantityLabel(product, total)} · ${countedPacks(count, noun)} sealed`;
  const remainder = batches.reduce((sum, batch) => sum + (sealedPacks(batch) ? 0 : batch.quantity), 0);
  return `${countedPacks(count, noun)}${remainder ? ` · ${quantityLabel(product, remainder)} extra` : ''}`;
}

function canRecord(product) {
  return product.kind !== 'manual' || product.id === 'first-aid-dressing';
}

function knownProducts(ctx) {
  const recorded = new Set([...ctx.state.stockKnown, ...ctx.state.batches.map(batch => batch.productId)]);
  return ctx.state.products.filter(product => canRecord(product) && recorded.has(product.id));
}

function stockActions(action, label, productId = '', batchId = '', classes = 'quiet') {
  return `<button type="button" class="button ${classes}" data-stock-action="${action}" data-product="${escape(productId)}" data-batch="${escape(batchId)}">${label}</button>`;
}

function categoryButtons(ctx, products) {
  const selected = ctx.ui.stockCategory || '';
  const counts = new Map();
  for (const item of products) counts.set(item.category, (counts.get(item.category) || 0) + 1);
  if (counts.size < 2 && !selected) return '';
  const pairs = [['', 'All items', products.length]];
  for (const category of categories) {
    if (counts.has(category.id)) pairs.push([category.id, category.name, counts.get(category.id)]);
  }
  return `<div class="category-strip row-actions" role="group" aria-label="Filter by category">${pairs.map(([id, label, count]) =>
    `<button type="button" class="button ${selected === id ? 'secondary' : 'quiet'}" data-stock-category="${escape(id)}"
      aria-pressed="${selected === id}">${escape(label)} <span>${count}</span></button>`).join('')}</div>`;
}

function commonPicks(items, attribute) {
  const available = new Set(items.map(product => product.id));
  return commonItems.filter(([id]) => available.has(id)).map(([id, label]) =>
    `<button class="button secondary" type="button" ${attribute}="${id}">${icon('plus')} ${escape(label)}</button>`).join('');
}

function dateText(value) {
  return value ? formatDate(value) : 'Undated';
}

function safeLink(url, label) {
  try {
    const address = new URL(url);
    if (address.protocol !== 'https:' || address.username || address.password) return '';
    return `<a href="${escape(address.href)}" target="_blank" rel="noopener noreferrer" data-stock-link>${escape(label)}</a>`;
  } catch {
    return '';
  }
}

function guidanceScope(source) {
  if (!Array.isArray(source.nations) || source.nations.length === 4) return 'United Kingdom';
  return source.nations.map(nation => nationalNames[nation] || nation).join(', ');
}

function equipmentGuidance(ctx, product) {
  const nation = String(ctx.state.settings.nation || '').toLowerCase().replaceAll(' ', '-');
  const ids = [];
  if (product.kind === 'stove' || product.kind === 'generator') ids.push('carbon-monoxide');
  if (product.kind === 'generator' && (!nation || nation === 'northern-ireland')) ids.push('generator-ni');
  if (product.kind === 'petrol' || product.kind === 'generator') {
    if (nation !== 'northern-ireland') ids.push('petrol-gb');
    if (!nation || nation === 'northern-ireland') ids.push('petrol-ni');
  }
  if (product.category === 'first-aid') ids.push('first-aid');
  return ids.map(id => guidance.find(source => source.id === id)).filter(Boolean).map(source => `
    <div class="equipment-guidance">
      <strong>${escape(source.title)}</strong>
      <p>${escape(source.summary)}</p>
      <p class="muted">${escape(source.publisher)} · ${escape(guidanceScope(source))} · Reviewed ${escape(dateText(source.reviewedOn))}</p>
      ${safeLink(source.url, `Read guidance from ${source.publisher}`)}
    </div>`).join('');
}

function batchMarkup(ctx, product, batch) {
  const status = batchStatus(batch, stockDay(ctx));
  const printed = batch.date ? `${dateTypes[batch.dateType] || 'Recorded date'} ${dateText(batch.date)}` : 'Undated';
  const meta = [printed];
  const packCount = sealedPacks(batch);
  const noun = packName(product);
  if (packCount) {
    meta.push(`${countedPacks(packCount, noun)} of ${quantityLabel(product, batch.packSize)}`);
  } else if (batch.packSize && product.unit !== 'count') {
    meta.push(`${quantityLabel(product, batch.packSize)} per ${noun}`);
  }
  if (batch.packState === 'opened' || batch.openedOn) {
    meta.push(batch.openedOn ? `Opened ${dateText(batch.openedOn)}` : 'Opened');
    if (Number.isInteger(batch.openDays)) meta.push(`Use within ${batch.openDays} days of opening`);
    if (batch.openRefrigeration ?? product.openRefrigeration) meta.push('Refrigerate after opening');
  } else if (batch.packState === 'sealed') {
    meta.push('Sealed');
  }
  if (batch.condition) meta.push(batch.condition);
  if (batch.reviewDate) meta.push(`Review ${dateText(batch.reviewDate)}`);
  if (batch.parentKit) meta.push(`Kit: ${batch.parentKit}`);
  return `<div class="batch-card stock-batch-entry">
    <div class="section-head">
      <div><strong>${escape(quantityLabel(product, batch.quantity))}</strong>
        <span class="muted"> · ${escape(batch.location || 'No location recorded')}</span></div>
      ${status.kind !== 'ok' && status.kind !== 'unknown' ? `<span class="status">${escape(status.label)}</span>` : ''}
    </div>
    <p class="muted batch-meta">${meta.map(escape).join(' · ')}</p>
    ${batch.manualUrl ? `<p>${safeLink(batch.manualUrl, product.kind === 'petrol' ? 'Open the recorded reference' : 'Open the recorded equipment manual')}</p>` : ''}
    <div class="row-actions">
      ${stockActions('move', 'Move', product.id, batch.id)}
      ${stockActions('edit', 'Edit details', product.id, batch.id)}
      ${stockActions('correct', 'Correct count', product.id, batch.id)}
      ${stockActions('dispose', 'Record disposal', product.id, batch.id)}
      ${status.kind === 'review-quality' ? stockActions('quality', 'Record quality check', product.id, batch.id) : ''}
    </div>
  </div>`;
}

function itemMarkup(ctx, product, batches) {
  const total = totalQuantity(batches);
  const usable = totalQuantity(batches.filter(batch => batchStatus(batch, stockDay(ctx)).usable));
  const category = categories.find(entry => entry.id === product.category)?.name || 'Other';
  const attention = batches.filter(batch => reviewedPriority.includes(batchStatus(batch, stockDay(ctx)).kind)).length;
  const places = [...new Set(batches.map(batch => batch.location).filter(Boolean))];
  const measure = product.dailyRate > 0
    ? `<p class="muted">${Math.floor(usable / product.dailyRate)} complete days at ${escape(quantityLabel(product, product.dailyRate))} per day</p>`
    : product.target > 0
      ? `<p class="muted">${escape(quantityLabel(product, usable))} of ${escape(quantityLabel(product, product.target))} ${isEquipment(product) ? 'working and ready' : 'usable and ready'}</p>`
      : '';
  const targetAction = ['manual', 'stove', 'generator', 'petrol'].includes(product.kind)
    ? '' : stockActions('target', 'Set target', product.id);
  const advice = equipmentGuidance(ctx, product);
  return `<article class="card inventory-card" data-stock-item="${escape(product.id)}">
    <div class="section-head">
      <div>
        <span class="eyebrow">${escape(category)}</span>
        <h2>${escape(product.name)}</h2>
      </div>
      <strong class="stock-have-quantity">${escape(cupboardQuantity(product, batches))}</strong>
    </div>
    ${measure}
    ${places.length ? `<p class="muted">${places.map(escape).join(' · ')}</p>` : ''}
    ${batches.length ? '' : '<p class="muted">You checked and have none.</p>'}
    <div class="row-actions">
      ${stockActions('add', 'Add more', product.id, '', 'secondary')}
      ${total && !isEquipment(product) && usable > 0 ? stockActions('use', 'Used', product.id, '', 'secondary') : ''}
      ${total ? stockActions('move', 'Move', product.id, '', 'secondary') : ''}
    </div>
    ${batches.length || targetAction ? `<details class="stock-batches" data-product-batches="${escape(product.id)}"${ctx.ui.stockOpenProducts?.has(product.id) ? ' open' : ''}>
      <summary>${batches.length ? 'Locations and dates' : 'Item details'}${attention ? ` · ${attention} to review` : ''}</summary>
      <div class="stack">${batches.map(batch => batchMarkup(ctx, product, batch)).join('')}</div>
      ${targetAction}
    </details>` : ''}
    ${advice ? extraStockFields('Equipment guidance', advice) : ''}
  </article>`;
}

function attentionMarkup(ctx) {
  const check = stockDay(ctx);
  const entries = ctx.state.batches
    .filter(batch => batch.quantity > 0)
    .flatMap(batch => {
      const product = productById(ctx, batch.productId);
      const status = batchStatus(batch, check);
      return product && reviewedPriority.includes(status.kind) ? [{ product, batch, status }] : [];
    })
    .sort((a, b) => reviewedPriority.indexOf(a.status.kind) - reviewedPriority.indexOf(b.status.kind)
      || (a.status.deadline || '9999').localeCompare(b.status.deadline || '9999'));
  const review = ctx.state.settings.reviewDate;
  const kit = `<div class="section-head stock-kit-review">
      <p class="muted">${review ? `${review <= check ? 'Due ' : ''}${escape(dateText(review))}` : 'Be Ready suggests a review every six months.'}</p>
      ${stockActions('review-date', review ? 'Change date' : 'Choose a date')}
    </div>`;
  if (!entries.length && (!review || review > check)) return extraStockFields('Household kit review', kit);
  return `<section class="card stock-attention" aria-labelledby="stock-attention-heading">
    <div class="section-head"><h2 id="stock-attention-heading">Needs attention</h2>
      ${entries.length ? `<span class="status">${entries.length} to check</span>` : ''}
    </div>
    ${entries.length ? `<ul class="stock-attention-list">${entries.map(({ product, batch, status }, index) =>
      `<li${index >= 5 ? ' hidden data-extra-attention' : ''}>
        <div><strong>${escape(status.label)}</strong> · ${escape(product.name)}
          <span class="muted"> · ${escape(batch.location || 'No location')}</span></div>
        ${stockActions(status.kind === 'review-quality' ? 'quality' : 'edit', 'Review', product.id, batch.id)}
      </li>`).join('')}</ul>
      ${entries.length > 5 ? stockActions('all-attention', `Show all ${entries.length}`) : ''}
    ` : ''}
    ${extraStockFields('Household kit review', kit, review && review <= check ? 'open' : '')}
  </section>`;
}

function renderItemList(ctx, products) {
  const query = (ctx.ui.stockSearch || '').trim().toLocaleLowerCase('en-GB');
  const parts = query.split(/\s+/).filter(Boolean);
  const category = ctx.ui.stockCategory;
  const matches = products.flatMap(product => {
    if (category && product.category !== category) return [];
    const batches = itemBatches(ctx, product.id);
    const terms = `${product.name} ${batches.map(batch => [batch.location, batch.parentKit].filter(Boolean).join(' ')).join(' ')}`.toLocaleLowerCase('en-GB');
    return parts.every(part => terms.includes(part)) ? [itemMarkup(ctx, product, batches)] : [];
  });
  if (!products.length || matches.length) return matches.join('');
  return `<div class="card empty"><h2>No matching items</h2>
    <p>Try a different item, room or box.</p>${stockActions('clear-filters', 'Clear filters', '', '', 'secondary')}
  </div>`;
}

function historyMarkup(ctx) {
  const history = ctx.state.history || [];
  if (!history.length) return '';
  const labels = { add: 'Added', use: 'Used', move: 'Moved', correct: 'Corrected count', dispose: 'Disposed of', edit: 'Edited details', check: 'Checked', undo: 'Undid change to' };
  return `<details class="card history-list"${ctx.ui.stockHistoryOpen ? ' open' : ''}>
    <summary><strong>Recent activity</strong>${history.length ? ` · ${Math.min(history.length, 10)} changes` : ''}</summary>
    ${history.length ? `<ol>${history.slice(-10).reverse().map(entry => {
      const product = productById(ctx, entry.productId);
      const amount = Number.isInteger(entry.quantity) && product ? `${quantityLabel(product, entry.quantity)} · ` : '';
      return `<li>${escape(labels[entry.type] || 'Updated')} ${escape(product?.name || 'item')}${entry.undone ? ' · Undone' : ''}
        <span class="muted">${escape(amount)}${entry.location ? `${escape(entry.location)} · ` : ''}${entry.date ? escape(dateText(entry.date.slice(0, 10))) : ''}</span></li>`;
    }).join('')}</ol>` : '<p class="muted">Cupboard changes will appear here.</p>'}
    ${history.some(entry => entry.type !== 'undo' && !entry.undone) ? stockActions('undo', 'Undo last change', '', '', 'secondary') : ''}
  </details>`;
}

export function renderStock(ctx) {
  const products = knownProducts(ctx);
  const quickPicks = commonPicks(ctx.state.products.filter(item => !ctx.state.settings.hiddenCategories?.includes(item.category)), 'data-stock-shortcut');
  return `<div class="stock-screen stack">
    <section class="stock-hero section-head">
      <div><h1>What you have</h1>${products.length ? `<p class="muted">${products.length} ${products.length === 1 ? 'item' : 'items'} counted</p>` : '<p class="muted">Check your cupboard and count what’s already there.</p>'}</div>
      ${stockActions('add', `${icon('plus')} Add item`, '', '', 'primary')}
    </section>
    ${products.length ? `<div class="stock-filters">
      <label class="sr-only" for="stock-search">Search your cupboard</label>
      <input type="search" id="stock-search" autocapitalize="none" value="${escape(ctx.ui.stockSearch || '')}" placeholder="Search by item, room or box">
      <div data-stock-categories>${categoryButtons(ctx, products)}</div>
    </div>` : ''}
    <section class="stack" data-stock-results aria-label="Items you’ve counted"${products.length ? '' : ' hidden'}>${renderItemList(ctx, products)}</section>
    ${quickPicks ? `<section class="card stack stock-quick-add" aria-labelledby="stock-quick-title">
      <h2 id="stock-quick-title">${products.length ? 'Quick add' : 'Start with water and tins'}</h2>
      <div class="stock-quick-picks row-actions">${quickPicks}</div>
    </section>` : ''}
    ${attentionMarkup(ctx)}
    ${historyMarkup(ctx)}
  </div>`;
}

function unitChoices(unit, preferred) {
  const units = unit === 'g' ? [['g', 'g'], ['kg', 'kg']]
    : unit === 'ml' ? [['ml', 'ml'], ['L', 'litres']]
      : [['count', 'items']];
  return options(units, preferred);
}

function displayedMeasure(unit, value) {
  const large = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : unit;
  return unit !== 'count' && value >= 1000 ? [value / 1000, large] : [value, unit];
}

function amountInputs(unit, name, label, value) {
  const [display, unitValue] = displayedMeasure(unit, value);
  return `<div class="field-grid">
    <label>${label}<input name="${name}" type="number" min="0" step="any" value="${display ?? ''}"></label>
    <label>Unit<select name="${name}Unit">${unitChoices(unit, unitValue)}</select></label>
  </div>`;
}

function canonical(value, unit) {
  const result = canonicalQuantity(value, unit.toLowerCase());
  if (!result || result.quantity > 1_000_000_000) {
    throw new Error('Enter a quantity in whole grams, millilitres or items. Use up to three decimal places for litres or kilograms.');
  }
  return result.quantity;
}

function addId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

const errorSlot = '<p class="form-error" data-stock-error role="alert" hidden></p>';

function showError(form, error) {
  const message = form.querySelector('[data-stock-error]');
  message.hidden = false;
  message.textContent = error.message;
}

function commitStock(ctx, next, message) {
  if (!ctx.commit(next, { render: false })) return;
  ctx.closeDialog();
  ctx.render();
  ctx.toast(message);
}

export function openQuickCheck(ctx, productId) {
  const product = productById(ctx, productId);
  if (!product || !canRecord(product)) return;
  const batches = itemBatches(ctx, productId);
  if (batches.length) {
    ctx.showDialog(product.name, `<div class="stack">
      <p><strong>${escape(cupboardQuantity(product, batches))}</strong> already counted.</p>
      <div class="row-actions">
        <button class="button primary" type="button" data-quick-add>Add more</button>
        <button class="button secondary" type="button" data-quick-view>View in Cupboard</button>
      </div>
    </div>`, element => {
      element.querySelector('[data-quick-add]').onclick = () => editBatchDialog(ctx, product);
      element.querySelector('[data-quick-view]').onclick = () => {
        ctx.ui.stockCategory = '';
        ctx.ui.stockSearch = product.name;
        ctx.go('stock');
      };
    });
    return;
  }

  const individual = product.unit === 'count';
  const packSize = individual ? 1 : product.packSize;
  if (!Number.isSafeInteger(packSize) || packSize < 1 || packSize > 1_000_000_000) {
    editBatchDialog(ctx, product);
    return;
  }
  const starter = starterFoods.find(food => food.productId === productId);
  const standardSize = catalogueProducts.find(item => item.id === productId)?.packSize;
  const noun = individual ? 'item' : starter?.packUnit || packName(product);
  const plural = individual ? 'items' : starter?.packUnitPlural ?? `${noun}s`;
  const sizeLabel = starter?.packLabel && standardSize === packSize ? starter.packLabel : quantityLabel(product, packSize);
  const hint = individual ? 'Count the items you already have.'
    : product.id === 'water' ? `Count your unopened ${sizeLabel.replace(/ litres?$/, '-litre')} bottles.`
      : `Count unopened ${plural}. Each ${noun} holds ${sizeLabel}.`;
  const label = `Number of ${plural}`;
  const operationId = addId('stock');
  const batchId = addId('batch');
  const max = Math.min(999, Math.floor(1_000_000_000 / packSize));
  ctx.showDialog(`Check ${product.name.toLocaleLowerCase('en-GB')}`, `<form class="stack" data-quick-check>
    <p>${escape(hint)}</p>
    ${quantityStepper({ name: 'packCount', label, min: 0, value: 0, max })}
    ${product.id === 'water' ? '<output class="stock-quantity-preview" aria-live="polite" data-quick-total>0 litres total</output>' : ''}
    ${errorSlot}
    <div class="row-actions">
      <button class="button primary" type="submit">Save count</button>
      <button class="button quiet" type="button" data-quick-details>${individual ? 'Add dates or location' : 'Other sizes or dates'}</button>
    </div>
  </form>`, element => {
    const form = element.querySelector('form');
    const input = form.elements.packCount;
    const total = form.querySelector('[data-quick-total]');
    form.addEventListener('input', () => {
      if (!total) return;
      const count = input.valueAsNumber;
      total.textContent = Number.isSafeInteger(count) && count >= 0 && count <= max
        ? `${quantityLabel(product, count * packSize)} total` : '';
    });
    form.querySelector('[data-quick-details]').onclick = () => editBatchDialog(ctx, product, undefined, {
      initialCount: input.validity.valid && input.valueAsNumber > 0 ? input.valueAsNumber : 1,
      countIndividuals: individual,
    });
    form.onsubmit = event => {
      event.preventDefault();
      const count = input.valueAsNumber;
      if (!Number.isSafeInteger(count) || count < 0 || count > max) {
        showError(form, new Error('Choose a whole number, including zero if you have none.'));
        return;
      }
      const batch = { id: batchId, productId, quantity: count * packSize, location: '' };
      if (!individual) Object.assign(batch, { packSize, packCount: count, packState: 'sealed' });
      const action = count ? { type: 'add', batch } : { type: 'check', productId, quantity: 0 };
      commitStock(ctx, state => {
        if (!state.appliedOperations?.includes(operationId) && state.batches.some(entry => entry.productId === productId && entry.quantity > 0)) {
          throw new Error('This item already has a saved count. View it in the cupboard to make changes.');
        }
        return applyStockChange(state, { ...action, operationId, date: stockDay(ctx) });
      }, count ? 'Count saved.' : 'Checked and saved as none.');
    };
  });
}

function customFields() {
  return `<div data-custom-product hidden class="stack">
    <label>Item name<input name="customName" maxlength="80"></label>
    <div class="field-grid">
      <label>Category<select name="customCategory">${options(categories.map(category => [category.id, category.name]), 'household')}</select></label>
      <label>Measure in<select name="customUnit">${options([['count', 'Items'], ['g', 'Weight'], ['ml', 'Volume']], 'count')}</select></label>
    </div>
    <label data-custom-basis hidden>Weight on the label<select name="customBasis">${options([['net', 'Net weight'], ['drained', 'Drained weight']], 'net')}</select></label>
  </div>`;
}

function extraStockFields(title, fields, attributes = '') {
  return `<details class="stock-extra" ${attributes}>
    <summary>${escape(title)}</summary><div class="stack">${fields}</div>
  </details>`;
}

function locationFields(ctx, value = '', required = false) {
  const locations = [...new Set([...ctx.state.batches.map(batch => batch.location), 'Kitchen', 'Cupboard', 'Garage'].filter(Boolean))]
    .slice(0, 5);
  return `<div class="row-actions stock-quick-picks">
      ${locations.map(location => `<button type="button" class="button secondary" data-stock-location="${escape(location)}">${escape(location)}</button>`).join('')}
    </div>
    <label>${required ? 'New room, shelf or box' : 'Room, shelf or box'}<input name="location" maxlength="120"
      value="${escape(value)}" placeholder="For example Kitchen · top shelf" ${required ? 'required' : ''}></label>`;
}

function dateFields(batch) {
  const precision = batch?.date?.length === 7 ? 'month' : 'day';
  return `
    <label>Date type<select name="dateType">${options([['', 'No date recorded'], ...Object.entries(dateTypes)], batch?.dateType || '')}</select></label>
    <div class="field-grid" data-stock-date-fields${batch?.dateType ? '' : ' hidden'}>
      <label>Precision<select name="datePrecision">${options([['day', 'Day, month and year'], ['month', 'Month and year']], precision)}</select></label>
      <label data-date-day${precision === 'month' ? ' hidden' : ''}>Date<input type="date" name="dateDay" value="${precision === 'day' ? escape(batch?.date || '') : ''}"></label>
      <label data-date-month${precision === 'day' ? ' hidden' : ''}>Month and year<input type="month" name="dateMonth" value="${precision === 'month' ? escape(batch.date) : ''}" placeholder="YYYY-MM" pattern="[0-9]{4}-[0-9]{2}"></label>
    </div>
  `;
}

function editBatchDialog(ctx, product, batch, { initialCount = 1, countIndividuals = false } = {}) {
  const editing = Boolean(batch);
  const recorded = new Set(knownProducts(ctx).map(item => item.id));
  const catalogue = ctx.state.products.filter(item => canRecord(item) &&
    (!ctx.state.settings.hiddenCategories?.includes(item.category) || item.id === product?.id || recorded.has(item.id)));
  const choices = [['', 'Choose an item'], ['custom', 'Create a new item'], ...catalogue.map(item => [item.id, item.name])];
  const actionId = addId('stock');
  const itemSelect = `<label>Browse or create an item<select name="productId" required>${options(choices, '')}</select></label>`;
  const opened = batch?.packState === 'opened' || batch?.openedOn;
  ctx.showDialog(editing ? `Edit ${product.name} details` : product ? `Add ${product.name}` : 'Add an item', `
    <form class="stack" data-stock-form>
      ${editing ? `<p class="stock-quantity-preview"><strong>${escape(cupboardQuantity(product, [batch]))}</strong></p>`
        : product ? '' : `<div class="row-actions stock-quick-picks" data-stock-picks>${commonPicks(catalogue, 'data-stock-pick')}</div>${itemSelect}${customFields()}`}
      <div class="stack" data-stock-entry>
      <div data-stock-measure class="stack"></div>
      ${extraStockFields(batch?.location ? `Location · ${batch.location}` : 'Add a location', locationFields(ctx, batch?.location || ''))}
      ${extraStockFields(batch?.date ? `Printed date · ${dateText(batch.date)}` : 'Add a printed date', dateFields(batch), 'data-stock-printed-date')}
      ${extraStockFields(opened ? 'Opened pack' : 'Pack opening', `
        <label>Pack state<select name="packState">${options([['sealed', 'Sealed'], ['opened', 'Opened']], opened ? 'opened' : 'sealed')}</select></label>
        <div class="stack" data-stock-open-fields hidden>
          <div class="field-grid">
            <label>Opened on<input type="date" name="openedOn" max="${stockDay(ctx)}" value="${escape(batch?.openedOn || '')}"></label>
            <label>Use within (days)<input type="number" name="openDays" min="0" max="3650" step="1" value="${batch?.openDays ?? ''}" placeholder="If the label says"></label>
          </div>
          <label class="check-row"><input type="checkbox" name="openRefrigeration">The pack says to refrigerate after opening</label>
        </div>
      `, 'data-stock-pack-state')}
      ${extraStockFields('Condition and reminders', `
        <label data-stock-condition>Equipment condition<select name="condition">${options(conditions.map(value => [value, value]), batch?.condition || 'Working')}</select></label>
        <label>Equipment review date, optional<input type="date" name="reviewDate" value="${escape(batch?.reviewDate || '')}"></label>
        <label>Link to manual or reference, optional<input type="url" name="manualUrl" maxlength="900" value="${escape(batch?.manualUrl || '')}" placeholder="https://"></label>
      `, 'data-stock-equipment hidden')}
      <div data-stock-equipment-guidance></div>
      ${extraStockFields('Add to a first-aid kit', `<label>First-aid kit<input name="parentKit" maxlength="120" value="${escape(batch?.parentKit || '')}" placeholder="For example Hall cupboard kit"></label>`, 'data-stock-parent-kit hidden')}
      ${errorSlot}
      <div class="row-actions">
        <button type="submit" class="button primary">${editing ? 'Save details' : 'Add to cupboard'}</button>
        <button type="button" class="button quiet" data-cancel>Cancel</button>
      </div>
      ${editing ? '' : `<div class="row-actions" data-check-zero hidden><button type="button" class="button quiet">I checked and have none</button></div>`}
      </div>
    </form>
  `, element => {
    const form = element.querySelector('form');
    const currentProduct = () => {
      if (product) return product;
      const id = form.elements.productId.value;
      if (id !== 'custom') return productById(ctx, id);
      const category = form.elements.customCategory.value;
      const unit = form.elements.customUnit.value;
      return {
        name: form.elements.customName.value.trim(), category, unit, packSize: unit === 'count' ? 1 : undefined,
        ...(unit === 'g' ? { basis: form.elements.customBasis.value } : {}),
        ...(category === 'equipment' ? { kind: 'equipment' } : {}),
      };
    };
    const updateOpeningFields = () => {
      form.querySelector('[data-stock-open-fields]').hidden = form.elements.packState.value !== 'opened';
    };
    const updateDateFields = () => {
      form.querySelector('[data-stock-date-fields]').hidden = !form.elements.dateType.value;
      form.querySelector('[data-date-day]').hidden = form.elements.datePrecision.value !== 'day';
      form.querySelector('[data-date-month]').hidden = form.elements.datePrecision.value !== 'month';
    };
    const updateMeasureMode = () => {
      const byPack = form.elements.entryMode?.value === 'packs';
      const counter = form.querySelector('[data-stock-pack-count]');
      counter?.toggleAttribute('hidden', !byPack);
      if (counter) form.elements.packCount.disabled = !byPack;
      form.querySelector('[data-stock-loose]')?.toggleAttribute('hidden', byPack);
    };
    const updatePreview = () => {
      const preview = form.querySelector('[data-stock-preview]');
      if (!preview) return;
      const pack = canonicalQuantity(form.elements.packSize.value, form.elements.packSizeUnit.value.toLowerCase())?.quantity;
      const count = form.elements.packCount.valueAsNumber;
      const selected = currentProduct();
      const noun = packName(selected);
      preview.textContent = pack && Number.isSafeInteger(count) && count > 0
        ? `${countedPacks(count, noun)} of ${quantityLabel(selected, pack)}${noun === 'tin' ? '' : ` · ${quantityLabel(selected, count * pack)} total`}` : '';
    };
    const updateProductFields = () => {
      const selected = currentProduct();
      const custom = form.elements.productId?.value === 'custom';
      const equipment = selected && isEquipment(selected);
      form.querySelector('[data-custom-product]')?.toggleAttribute('hidden', !custom);
      form.querySelector('[data-custom-basis]')?.toggleAttribute('hidden', selected?.unit !== 'g');
      form.querySelector('[data-stock-equipment]').hidden = !equipment;
      form.querySelector('[data-stock-condition]').hidden = selected?.kind === 'petrol';
      const advice = selected ? equipmentGuidance(ctx, selected) : '';
      form.querySelector('[data-stock-equipment-guidance]').innerHTML = advice ? extraStockFields('Equipment guidance', advice) : '';
      form.querySelector('[data-stock-pack-state]').hidden = !selected || equipment;
      form.querySelector('[data-stock-parent-kit]').hidden = selected?.category !== 'first-aid';
      form.querySelector('[data-check-zero]')?.toggleAttribute('hidden', !selected?.id || itemBatches(ctx, selected.id).length > 0);
      form.elements.openRefrigeration.checked = batch?.openRefrigeration ?? Boolean(selected?.openRefrigeration);
      const measure = form.querySelector('[data-stock-measure]');
      form.querySelector('[data-stock-entry]').hidden = !selected;
      form.querySelector('[data-stock-picks]')?.toggleAttribute('hidden', Boolean(selected));
      if (!selected) {
        measure.replaceChildren();
        return;
      }
      if (equipment && selected.unit === 'count') {
        measure.innerHTML = editing ? '' : `${quantityStepper({ name: 'looseQuantity', label: 'Number of items', value: initialCount })}<input type="hidden" name="looseQuantityUnit" value="count">`;
        return;
      }
      const noun = packName(selected);
      const packLabel = selected.unit === 'g' && selected.basis === 'drained' ? `Drained weight per ${noun}` : `Amount per ${noun}`;
      const defaultSize = editing ? batch.packSize : itemBatches(ctx, selected.id).findLast(entry => entry.packSize)?.packSize ?? selected.packSize;
      if (!editing && selected.unit === 'count' && defaultSize === 1) {
        measure.innerHTML = `${quantityStepper({ name: 'looseQuantity', label: 'Number of items', value: initialCount })}<input type="hidden" name="looseQuantityUnit" value="count">`;
        return;
      }
      const waterPacks = selected.id === 'water' ? `<div class="row-actions stock-quick-picks">
        ${[500, 1000, 1500, 2000, 5000].map(size => `<button class="button secondary" type="button" data-stock-pack-size="${size}">${quantityLabel(selected, size)}</button>`).join('')}</div>` : '';
      const sizes = `${waterPacks}${amountInputs(selected.unit, 'packSize', packLabel, defaultSize)}`;
      const startWithPacks = defaultSize && !countIndividuals;
      measure.innerHTML = editing
        ? extraStockFields(`${noun[0].toUpperCase()}${noun.slice(1)} size`, sizes)
        : `<div class="stack" data-stock-pack-count>${quantityStepper({ name: 'packCount', label: `Number of ${noun}s`, value: initialCount })}
          <output class="stock-quantity-preview" aria-live="polite" data-stock-preview></output></div>
          <div data-stock-loose>${amountInputs(selected.unit, 'looseQuantity', 'Amount remaining', selected.unit === 'count' ? initialCount : undefined)}</div>
          ${extraStockFields(`Different ${noun} size or amount left`, `<label>Record as<select name="entryMode">${options([['packs', `Whole ${noun}s`], ['loose', 'Amount remaining']], startWithPacks ? 'packs' : 'loose')}</select></label>${sizes}`, defaultSize ? '' : 'open')}`;
      updateMeasureMode();
      updatePreview();
    };
    form.addEventListener('change', event => {
      const name = event.target.name;
      if (['productId', 'customUnit', 'customCategory'].includes(name)) updateProductFields();
      if (name === 'entryMode') updateMeasureMode();
      if (name === 'packState') updateOpeningFields();
      if (name === 'dateType' || name === 'datePrecision') updateDateFields();
    });
    form.addEventListener('input', event => {
      if (['packCount', 'packSize', 'packSizeUnit'].includes(event.target.name)) updatePreview();
    });
    form.addEventListener('click', event => {
      const pick = event.target.closest('[data-stock-pick]');
      if (pick) {
        form.elements.productId.value = pick.dataset.stockPick;
        updateProductFields();
        form.querySelector('[data-stepper]')?.focus();
        return;
      }
      const place = event.target.closest('[data-stock-location]');
      if (place) form.elements.location.value = place.dataset.stockLocation;
      const size = event.target.closest('[data-stock-pack-size]');
      if (size) {
        const [amount, unit] = displayedMeasure('ml', Number(size.dataset.stockPackSize));
        form.elements.packSize.value = amount;
        form.elements.packSizeUnit.value = unit;
        updatePreview();
      }
      const link = event.target.closest('[data-stock-link]');
      if (!link || !ctx.openLink) return;
      event.preventDefault();
      ctx.openLink(link.href);
    });
    form.querySelector('[data-cancel]').onclick = ctx.closeDialog;
    form.querySelector('[data-check-zero] button')?.addEventListener('click', () => {
      const selected = currentProduct();
      if (!selected?.id || itemBatches(ctx, selected.id).length) return;
      try {
        const next = applyStockChange(ctx.state, { type: 'correct', productId: selected.id, quantity: 0, operationId: actionId, date: stockDay(ctx) });
        commitStock(ctx, next, `Confirmed no ${selected.name} in stock.`);
      } catch (error) {
        showError(form, error);
      }
    });
    updateProductFields();
    updateOpeningFields();
    updateDateFields();
    form.onsubmit = event => {
      event.preventDefault();
      try {
        let selected = currentProduct();
        if (!selected?.name) throw new Error('Choose an item or enter a name for your new item.');
        const isNew = !selected.id;
        const data = new FormData(form);
        const mode = data.get('entryMode');
        const packSize = data.get('packSize') ? canonical(data.get('packSize'), data.get('packSizeUnit'))
          : data.has('packSize') ? undefined : batch?.packSize ?? selected.packSize;
        if (packSize === 0 || (mode === 'packs' && !packSize)) throw new Error('Enter the quantity in one pack.');
        const quantity = editing ? batch.quantity : mode === 'packs'
          ? Number(data.get('packCount')) * packSize
          : canonical(data.get('looseQuantity'), data.get('looseQuantityUnit'));
        if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 1_000_000_000) throw new Error('Enter a quantity greater than zero in a supported amount.');
        const equipment = isEquipment(selected);
        const manualUrl = data.get('manualUrl')?.trim();
        if (equipment && manualUrl && !safeLink(manualUrl, 'Manual')) throw new Error('Enter a web address beginning with https://.');
        const location = data.get('location').trim();
        const dateType = data.get('dateType') || '';
        const date = dateType ? data.get(data.get('datePrecision') === 'month' ? 'dateMonth' : 'dateDay') : '';
        if (dateType && !date) throw new Error('Enter the printed date or choose No date recorded.');
        if (date && !dateEnd(date)) throw new Error('Enter a valid printed date.');
        const packState = equipment ? undefined : data.get('packState');
        const openedOn = packState === 'opened' ? data.get('openedOn') || '' : '';
        const openDays = packState === 'opened' && data.get('openDays') !== '' ? Number(data.get('openDays')) : null;
        if (openDays !== null && !openedOn) throw new Error('Enter the opening date to use the pack’s after-opening instructions.');
        if (isNew) selected = { ...selected, id: addId('item'), packSize: packSize || 1 };
        const newBatch = {
          id: batch?.id || addId('batch'), productId: selected.id, quantity, location,
          dateType, date, packSize: packSize || null, packState, openedOn, openDays,
          openRefrigeration: packState === 'opened' ? data.has('openRefrigeration') : undefined,
          packCount: mode === 'packs' ? Number(data.get('packCount')) : batch?.packSize === packSize ? batch?.packCount : null,
          qualityChecked: batch?.date === date && batch?.dateType === dateType ? batch.qualityChecked : '',
          condition: equipment && selected.kind !== 'petrol' ? data.get('condition') : '',
          reviewDate: equipment ? data.get('reviewDate') || '' : '',
          manualUrl: equipment ? manualUrl || '' : '',
          parentKit: selected.category === 'first-aid' ? data.get('parentKit').trim() : '',
        };
        const base = isNew ? { ...ctx.state, products: [...ctx.state.products, selected] } : ctx.state;
        const next = applyStockChange(base, {
          type: editing ? 'edit' : 'add', productId: selected.id, batchId: batch?.id,
          batch: newBatch, operationId: actionId, date: stockDay(ctx),
        });
        commitStock(ctx, next, editing ? 'Details saved.' : `Added ${cupboardQuantity(selected, [newBatch])} of ${selected.name}.`);
      } catch (error) {
        showError(form, error);
      }
    };
  });
}

function stockActionDialog(ctx, action, product, batch) {
  const labels = { use: 'Record use', move: 'Move stock', dispose: 'Record disposal', correct: 'Correct count' };
  const candidates = itemBatches(ctx, product.id).filter(entry => action !== 'use' || batchStatus(entry, stockDay(ctx)).usable);
  if (!candidates.length) return;
  const actionId = addId('stock');
  const defaultBatch = batch || (action === 'use' ? undefined : candidates[0]);
  const batchOptions = candidates.map(entry => [entry.id,
    `${entry.location || 'No location'} · ${quantityLabel(product, entry.quantity)} · ${dateText(entry.date)}`]);
  if (action === 'use') batchOptions.unshift(['', 'Use the earliest usable stock first']);
  const amountLabel = action === 'correct' ? 'New amount'
    : action === 'use' ? 'Amount used' : action === 'move' ? 'Amount moved' : 'Amount disposed of';
  const packFactor = selected => {
    if (product.unit === 'count') return 1;
    const current = selected ? [selected] : candidates;
    const size = current[0].packSize || product.packSize;
    if (size > 0 && current.every(entry => (!entry.packSize || entry.packSize === size) && entry.quantity % size === 0)) return size;
    return 0;
  };
  const amountFields = selected => {
    const total = selected?.quantity ?? totalQuantity(candidates);
    const factor = packFactor(selected);
    const amount = action === 'use' ? Math.min(total, factor || product.packSize || total) : total;
    const exact = amountInputs(product.unit, 'quantity', amountLabel, amount);
    if (!factor) return exact;
    const min = action === 'correct' ? 0 : 1;
    const count = amount / factor;
    const max = action === 'correct' ? Math.max(999, total / factor) : total / factor;
    const label = product.unit === 'count' ? 'Number of items' : `Number of ${packName(product)}s`;
    const display = `${count} · ${quantityLabel(product, amount)}`;
    const quick = max >= 4 && max <= 30
      ? rangeField({ name: 'quickQuantity', label, min, max, value: count, display })
      : quantityStepper({ name: 'quickQuantity', label, min, max, value: count });
    return `<div data-stock-quick-amount class="stack">${quick}
        ${max >= 4 && max <= 30 ? '' : `<output class="stock-quantity-preview" aria-live="polite" data-stock-action-preview>${escape(display)}</output>`}
      </div>
      ${extraStockFields('Enter an exact amount', `<label class="check-row"><input type="checkbox" name="exactAmount">Use the exact amount below</label>${exact}`)}`;
  };
  const chooseBatch = `<label>Where it’s kept<select name="batchId">${options(batchOptions, defaultBatch?.id || '')}</select></label>`;
  ctx.showDialog(`${labels[action]} · ${product.name}`, `
    <form class="stack" data-stock-form>
      ${batch ? `<p class="muted">${escape(batch.location || 'No location recorded')} · ${escape(cupboardQuantity(product, [batch]))}</p>`
        : action === 'use' ? extraStockFields('Choose where to take it from', chooseBatch) : chooseBatch}
      <div class="stack" data-stock-action-amount>${amountFields(defaultBatch)}</div>
      ${action === 'move' ? locationFields(ctx, '', true) : ''}
      ${action === 'correct' ? '<p class="muted">Choose zero when you’ve checked and there’s none left here.</p>' : ''}
      ${errorSlot}
      <div class="row-actions">
        <button class="button primary" type="submit">${labels[action]}</button>
        <button class="button quiet" type="button" data-cancel>Cancel</button>
      </div>
    </form>
  `, element => {
    const form = element.querySelector('form');
    const selectedBatch = () => batch || candidates.find(entry => entry.id === form.elements.batchId?.value);
    if (form.elements.batchId) form.elements.batchId.onchange = () => {
      form.querySelector('[data-stock-action-amount]').innerHTML = amountFields(selectedBatch());
    };
    form.addEventListener('input', event => {
      const input = event.target;
      if (input.name !== 'quickQuantity') return;
      const count = input.valueAsNumber;
      const display = Number.isFinite(count) ? `${count} · ${quantityLabel(product, count * packFactor(selectedBatch()))}` : '';
      if (input.type === 'range') showRangeValue(input, display);
      else form.querySelector('[data-stock-action-preview]').textContent = display;
    });
    form.addEventListener('click', event => {
      const place = event.target.closest('[data-stock-location]');
      if (place) form.elements.location.value = place.dataset.stockLocation;
    });
    form.addEventListener('change', event => {
      if (event.target.name !== 'exactAmount') return;
      form.elements.quickQuantity.disabled = event.target.checked;
      form.querySelector('[data-stock-quick-amount]').hidden = event.target.checked;
    });
    form.querySelector('[data-cancel]').onclick = ctx.closeDialog;
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const data = new FormData(form);
        const quantity = data.has('quickQuantity')
          ? Number(data.get('quickQuantity')) * packFactor(selectedBatch())
          : canonical(data.get('quantity'), data.get('quantityUnit'));
        if (quantity <= 0 && action !== 'correct') throw new Error('Enter a quantity greater than zero.');
        const next = applyStockChange(ctx.state, {
          type: action, productId: product.id,
          batchId: batch?.id || data.get('batchId') || undefined,
          location: data.get('location')?.trim(), quantity,
          operationId: actionId, date: stockDay(ctx),
        });
        const messages = {
          use: 'Use recorded.', move: 'Stock moved.',
          dispose: 'Disposal recorded.', correct: 'Count corrected.',
        };
        commitStock(ctx, next, messages[action]);
      } catch (error) {
        showError(form, error);
      }
    };
  });
}

function targetDialog(ctx, product) {
  const mode = product.dailyRate > 0 ? 'rate' : product.target > 0 ? 'fixed' : '';
  const initialAmount = mode === 'rate' ? product.dailyRate : product.target;
  const choices = [['', 'No target'], ['fixed', 'Fixed amount']];
  if (!isEquipment(product)) choices.push(['rate', 'Usual amount used per day']);
  ctx.showDialog(`Set target · ${product.name}`, `
    <form class="stack" data-stock-form>
      <label>Target type<select name="targetMode">${options(choices, mode)}</select></label>
      <div data-stock-target-amount${mode ? '' : ' hidden'}>${amountInputs(product.unit, 'amount', 'Amount', initialAmount)}</div>
      <p class="muted" data-target-label>${product.targetSource ? `Current source: ${escape(product.targetSource)}. ` : ''}Saving a target sets it for your household.</p>
      ${errorSlot}
      <div class="row-actions">
        <button class="button primary" type="submit">Save target</button>
        <button class="button quiet" type="button" data-cancel>Cancel</button>
      </div>
    </form>
  `, element => {
    const form = element.querySelector('form');
    form.elements.targetMode.onchange = () => {
      form.querySelector('[data-stock-target-amount]').hidden = !form.elements.targetMode.value;
    };
    form.querySelector('[data-cancel]').onclick = ctx.closeDialog;
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const data = new FormData(form);
        const chosen = data.get('targetMode');
        const amount = chosen ? canonical(data.get('amount'), data.get('amountUnit')) : 0;
        if (chosen && !amount) throw new Error('Enter an amount greater than zero or select No target.');
        const updated = { ...product, target: chosen === 'fixed' ? amount : 0,
          dailyRate: chosen === 'rate' ? amount : 0, targetSource: 'Household' };
        const next = { ...ctx.state, products: ctx.state.products.map(existing => existing.id === product.id ? updated : existing) };
        commitStock(ctx, next, 'Household target saved.');
      } catch (error) {
        showError(form, error);
      }
    };
  });
}

function sixMonthReview(today) {
  const [year, month, day] = today.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + 6, 1));
  const maximum = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, maximum));
  return date.toISOString().slice(0, 10);
}

function reviewDateDialog(ctx) {
  const suggested = sixMonthReview(stockDay(ctx));
  const source = guidance.find(entry => entry.id === 'be-ready');
  ctx.showDialog('Household kit review', `
    <form class="stack" data-stock-form>
      <p>Be Ready suggests checking the kit every six months. Our suggested date is ${escape(dateText(suggested))}.</p>
      ${source ? `<p>${safeLink(source.url, 'Read the Be Ready guidance')}</p>` : ''}
      <label>Review date<input name="reviewDate" type="date" value="${escape(ctx.state.settings.reviewDate || suggested)}"></label>
      ${errorSlot}
      <div class="row-actions">
        <button class="button primary" type="submit">Save review date</button>
        <button class="button quiet" type="button" data-cancel>Cancel</button>
      </div>
    </form>
  `, element => {
    const form = element.querySelector('form');
    form.querySelector('[data-cancel]').onclick = ctx.closeDialog;
    form.addEventListener('click', event => {
      const link = event.target.closest('[data-stock-link]');
      if (!link || !ctx.openLink) return;
      event.preventDefault();
      ctx.openLink(link.href);
    });
    form.onsubmit = event => {
      event.preventDefault();
      const reviewDate = form.elements.reviewDate.value;
      if (reviewDate && !dateEnd(reviewDate)) {
        showError(form, new Error('Choose a valid day, month and year.'));
        return;
      }
      const next = { ...ctx.state, settings: { ...ctx.state.settings, reviewDate } };
      commitStock(ctx, next, reviewDate ? 'Review date saved.' : 'Review date cleared.');
    };
  });
}

function recordQualityDialog(ctx, product, batch) {
  ctx.showDialog(`Check quality · ${product.name}`, `
    <form class="stack" data-stock-form>
      <p>Check the packaging, quality and storage history against the label. A quality check applies to a best-before date.</p>
      <label class="check-row"><input name="confirmed" type="checkbox" required>
        I checked this batch and am keeping it in my stockpile.</label>
      ${errorSlot}
      <div class="row-actions">
        <button type="submit" class="button primary">Record check</button>
        <button type="button" class="button quiet" data-cancel>Cancel</button>
      </div>
    </form>
  `, element => {
    const form = element.querySelector('form');
    form.querySelector('[data-cancel]').onclick = ctx.closeDialog;
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const today = stockDay(ctx);
        const next = applyStockChange(ctx.state, { type: 'edit', batchId: batch.id, batch: { qualityChecked: today }, date: today });
        commitStock(ctx, next, 'Quality check recorded.');
      } catch (error) {
        showError(form, error);
      }
    };
  });
}

export function bindStock(ctx) {
  const screen = ctx.root.querySelector('.stock-screen');
  const search = screen.querySelector('#stock-search');
  const results = screen.querySelector('[data-stock-results]');
  const filterContainer = screen.querySelector('[data-stock-categories]');
  const filterResults = () => {
    const products = knownProducts(ctx);
    if (filterContainer) filterContainer.innerHTML = categoryButtons(ctx, products);
    results.innerHTML = renderItemList(ctx, products);
  };
  if (search) search.oninput = () => {
    ctx.ui.stockSearch = search.value;
    filterResults();
  };
  screen.addEventListener('toggle', event => {
    if (!event.target.matches('[data-product-batches], .history-list')) return;
    if (event.target.matches('.history-list')) {
      ctx.ui.stockHistoryOpen = event.target.open;
      return;
    }
    const open = ctx.ui.stockOpenProducts ??= new Set();
    const id = event.target.dataset.productBatches;
    if (event.target.open) open.add(id);
    else open.delete(id);
  }, true);
  screen.onclick = event => {
    const shortcut = event.target.closest('[data-stock-shortcut]');
    if (shortcut) {
      editBatchDialog(ctx, productById(ctx, shortcut.dataset.stockShortcut));
      return;
    }
    const link = event.target.closest('[data-stock-link]');
    if (link && ctx.openLink) {
      event.preventDefault();
      ctx.openLink(link.href);
      return;
    }
    const filter = event.target.closest('[data-stock-category]');
    if (filter) {
      ctx.ui.stockCategory = filter.dataset.stockCategory;
      filterResults();
      [...filterContainer.querySelectorAll('[data-stock-category]')]
        .find(button => button.dataset.stockCategory === ctx.ui.stockCategory)?.focus();
      return;
    }
    const button = event.target.closest('[data-stock-action]');
    if (!button) return;
    const action = button.dataset.stockAction;
    const product = productById(ctx, button.dataset.product);
    const batch = ctx.state.batches.find(entry => entry.id === button.dataset.batch);
    if (action === 'add' || (action === 'edit' && batch)) {
      editBatchDialog(ctx, product, batch);
    } else if (action === 'undo') {
      const next = undoStockChange(ctx.state, stockDay(ctx));
      if (next !== ctx.state && ctx.commit(next)) {
        ctx.toast('Last change undone.');
        ctx.root.querySelector('[data-stock-action="undo"], .history-list summary')?.focus();
      }
    } else if (action === 'target' && product) {
      targetDialog(ctx, product);
    } else if (action === 'review-date') {
      reviewDateDialog(ctx);
    } else if (action === 'quality' && product && batch) {
      recordQualityDialog(ctx, product, batch);
    } else if (action === 'clear-filters') {
      ctx.ui.stockCategory = '';
      ctx.ui.stockSearch = '';
      search.value = '';
      filterResults();
      search.focus();
    } else if (action === 'all-attention') {
      const opening = button.getAttribute('aria-expanded') !== 'true';
      screen.querySelectorAll('[data-extra-attention]').forEach(row => { row.hidden = !opening; });
      button.setAttribute('aria-expanded', String(opening));
      button.textContent = opening ? 'Show fewer' : `Show all ${screen.querySelectorAll('.stock-attention-list li').length}`;
    } else if (product && ['use', 'move', 'dispose', 'correct'].includes(action)) {
      stockActionDialog(ctx, action, product, batch);
    }
  };
  if (ctx.ui.addProduct) {
    const product = productById(ctx, ctx.ui.addProduct);
    ctx.ui.addProduct = null;
    editBatchDialog(ctx, product);
  }
}

import * as catalogue from './catalogue.js';
import { applyStockChange, batchStatus, dateEnd, shopping, undoStockChange } from './engine.js';
import { openQuickCheck } from './stock.js';
import { cupboardQuantity } from './stock.js';
import { escape, formatDate, formatMoney, formatQuantity, icon, quantityStepper, rangeField, showRangeValue, syncQuantityStepper } from './ui.js';

const units = {
  ml: [['ml', 'mL', 1], ['l', 'Litres', 1_000]],
  g: [['g', 'Grams', 1], ['kg', 'Kilograms', 1_000]],
  count: [['count', 'Items', 1]],
};
const maximumStoredAmount = 1_000_000_000;
const unsetBudget = -100;
const countNames = new Map([
  ['hand-sanitiser', ['bottle', 'bottles']],
  ['wet-wipes', ['pack', 'packs']],
  ['toilet-roll', ['roll', 'rolls']],
  ['bin-bags', ['bag', 'bags']],
  ['nappies', ['nappy', 'nappies']],
  ['first-aid-kit', ['kit', 'kits']],
  ['first-aid-dressing', ['dressing', 'dressings']],
  ['torch', ['torch', 'torches']],
  ['batteries', ['battery', 'batteries']],
  ['power-bank', ['power bank', 'power banks']],
  ['charging-cable', ['cable', 'cables']],
  ['tin-opener', ['tin opener', 'tin openers']],
]);
const containerNames = new Map([
  ['water', [2000, 'bottle']],
  ['pineapple', [260, 'tin']],
  ['tuna', [100, 'tin']],
  ['white-beans', [240, 'tin']],
  ['chickpeas', [240, 'pouch', 'pouches']],
]);

function modelFor(ctx, budgetPence = ctx.state.settings.budgetPence ?? null, includeEffects = true) {
  return shopping(ctx.state, { today: ctx.today, budgetPence, includeEffects });
}

function budgetLabel(pence) {
  return pence == null ? 'No budget set' : formatMoney(pence).replace(/\.00$/, '');
}

function budgetPosition(pence) {
  return pence == null ? unsetBudget : Math.round(pence / 100) * 100;
}

function decimalAmount(value, scale, precision) {
  const normalised = value.trim().replace(',', '.');
  if (!new RegExp(`^\\d+(?:\\.\\d{1,${precision}})?$`).test(normalised)) return null;
  const [whole, fraction = ''] = normalised.split('.');
  const amount = Number(whole) * scale + Number(fraction.padEnd(precision, '0')) * scale / 10 ** precision;
  return Number.isSafeInteger(amount) && amount <= maximumStoredAmount ? amount : null;
}

function moneyAmount(value) {
  return decimalAmount(value.trim().replace(/^£\s*/, ''), 100, 2);
}

function moneyInput(pence) {
  return Number.isSafeInteger(pence) ? (pence / 100).toFixed(2) : '';
}

function trustedShopUrl(destination, retailer) {
  try {
    const url = new URL(destination);
    const retailerUrl = new URL(retailer.website);
    if (url.protocol === 'https:' && url.host === retailerUrl.host && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

function shoppingLinks(productId, nation, today) {
  const offers = (catalogue.retailerOffers ?? []).filter(link => link.productId === productId);
  const searches = (catalogue.retailerSearches ?? []).filter(link => link.productId === productId);
  return [...offers, ...searches]
    .filter(link => !nation || link.nations?.includes(nation) || link.nations?.includes('UK'))
    .filter(link => !link.expiresOn || link.expiresOn >= today)
    .flatMap(link => {
      const retailer = (catalogue.retailers ?? []).find(candidate => candidate.id === link.retailerId);
      const url = retailer ? trustedShopUrl(link.url, retailer) : null;
      return url ? [{ ...link, url, retailer }] : [];
    });
}

function daysText(days) {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

function amountText(product, quantity) {
  const amount = formatQuantity(quantity, product.unit);
  if (product.unit !== 'count') return amount;
  const names = countNames.get(product.id) ?? ['item', 'items'];
  return `${amount} ${names[quantity === 1 ? 0 : 1]}`;
}

function packText(product, packSize, packs) {
  if (product.unit === 'count') {
    if (packSize === 1) return amountText(product, packs);
    return `${packs} ${packs === 1 ? 'pack' : 'packs'} of ${amountText(product, packSize)}`;
  }
  const size = formatQuantity(packSize, product.unit);
  const [knownSize, singular, plural = singular + 's'] = containerNames.get(product.id) ?? [];
  if (knownSize === packSize) {
    const container = packs === 1 ? singular : plural;
    if (product.basis === 'drained') {
      const label = catalogue.starterFoods.find(food => food.productId === product.id)?.packLabel ?? `${size} drained`;
      return `${packs} ${container} · ${label}${packs === 1 ? '' : ' each'}`;
    }
    return `${packs} × ${size} ${container}`;
  }
  return `${packs} × ${size} ${packs === 1 ? 'pack' : 'packs'}`;
}

function impact(effect, forecast) {
  if (!effect) return '';
  const outcomes = [
    ['jointDays', 'joint', 'Food and drinking water'],
    ['waterDays', 'water', 'Drinking water'],
    ['foodDays', 'food', 'Planned meals'],
  ];
  for (const [after, before, label] of outcomes) {
    const days = effect[after];
    if (Number.isInteger(days) && days > (forecast[before]?.coveredDays ?? -1)) {
      return `${label} would cover ${daysText(days)}.`;
    }
  }
  return effect.improvesFirstDay ? 'This addresses part of the first shortage.' : '';
}

function recommendationCard(ctx, model) {
  const budget = model.budgetPence;
  if (budget == null) return '';
  const rec = model.recommendation;
  if (rec?.purchases.length) {
    const list = rec.purchases.map(purchase => {
      const row = model.rows.find(candidate => candidate.productId === purchase.productId);
      return row ? `${row.product.name} · ${packText(row.product, purchase.packSize, purchase.packs)}` : '';
    }).filter(Boolean);
    const summary = impact(rec.effect, model.forecast);
    return `
      <section class="card shopping-summary stack" aria-labelledby="shopping-recommendation">
        <div class="section-head">
          <h2 id="shopping-recommendation">${rec.partial ? 'What fits this shop' : 'Buy these first'}</h2>
          <strong>${formatMoney(rec.costPence)} estimated</strong>
        </div>
        <ul class="shopping-recommendation-list">${list.map(line => `<li>${escape(line)}</li>`).join('')}</ul>
        ${summary ? `<p class="muted">${escape(summary)}</p>` : ''}
        ${rec.partial ? '<p class="muted">More supplies are needed to complete another day.</p>' : ''}
      </section>`;
  }
  if (!model.rows.length) return '';
  const pricedOptions = model.rows.some(row => !row.unchecked && row.choices.some(choice => choice.pricePence != null));
  if (budget !== 0) return `<p class="muted shopping-budget-feedback">${pricedOptions
    ? 'No priced purchase fits this budget.'
    : 'Check your cupboard and add a shelf price to see what fits.'}</p>`;
  return `
    <section class="card stack" aria-labelledby="shopping-budget-help">
      <h2 id="shopping-budget-help">A £0 shop</h2>
      <button type="button" class="button secondary" data-shopping-action="plan">${typeof ctx.printPlan === 'function' ? 'Print plan and list' : 'See printable plan'}</button>
    </section>`;
}

function priceDetails(row) {
  if (row.pricePence == null) return '';
  const measure = { ml: 'litre', g: 'kg', count: 'item' }[row.product.unit];
  const comparisonSize = row.product.unit === 'count' ? 1 : 1_000;
  const unitPrice = Math.round(row.pricePence * comparisonSize / row.packSize);
  const source = row.offer?.retailer ? `Shelf price you saved at ${row.offer.retailer}` : 'Shelf price you saved';
  const date = row.offer?.priceDate ? ` on ${formatDate(row.offer.priceDate)}` : '';
  return `<p class="muted">${escape(source + date)}. ${formatMoney(row.pricePence)} per pack · ${formatMoney(unitPrice)} per ${measure}. Check shelf price at the shop.</p>`;
}

function linkList(ctx, row) {
  const links = shoppingLinks(row.productId, ctx.state.settings.nation, ctx.today);
  if (!links.length) return '';
  const shops = new Set(links.map(link => link.retailer));
  return `
    <div class="stack">
      ${row.product.category === 'food' ? '<p class="muted">Check the pack label against your household’s requirements.</p>' : ''}
      ${links.map((link, index) => `
        <p>
          <a class="button quiet shop-link" data-shop-link id="shop-link-${escape(row.productId)}-${index}" href="${escape(link.url)}">${escape(link.packSize ? link.packName ?? formatQuantity(link.packSize, row.product.unit) : `Search ${link.retailer.name}`)}</a>
          ${link.checkedOn ? `<small class="muted">${escape(link.source)} · checked ${escape(formatDate(link.checkedOn))}</small>` : ''}
        </p>`).join('')}
      ${[...shops].map(retailer => {
        const conditionsUrl = trustedShopUrl(retailer.conditionsUrl, retailer);
        return `
          <p class="muted">${escape(retailer.conditions ?? 'Check current price and stock with the retailer.')}</p>
          ${conditionsUrl ? `<p><a class="button quiet" data-shop-link href="${escape(conditionsUrl)}">${escape(retailer.name)} delivery and collection terms</a></p>` : ''}`;
      }).join('')}
    </div>`;
}

function boughtAmount(row) {
  if (row.product.unit === 'count' && row.packSize === 1) return amountText(row.product, row.packs);
  const [size, singular, plural = singular + 's'] = containerNames.get(row.productId) ?? [];
  if (size === row.packSize) return `${row.packs} ${row.packs === 1 ? singular : plural}`;
  return `${row.packs} ${row.packs === 1 ? 'pack' : 'packs'}`;
}

function purchaseButtons(row) {
  const id = escape(row.productId);
  const quick = row.packSize * row.packs <= maximumStoredAmount;
  return `<div class="shopping-row-actions">
    ${quick ? `<button type="button" class="button primary" id="shop-bought-${id}" data-shopping-action="bought" data-product-id="${id}" aria-describedby="shop-name-${id} shop-pack-summary-${id}">Bought ${escape(boughtAmount(row))}</button>` : ''}
    <button type="button" class="button ${quick ? 'secondary' : 'primary'}" id="shop-purchase-${id}" data-shopping-action="purchase" data-product-id="${id}">${quick ? 'Different amount' : 'Record purchase'}</button>
  </div>`;
}

function shoppingOptions(ctx, row) {
  const id = escape(row.productId);
  const planned = ctx.state.shoppingPlanned?.[row.productId] === true;
  const otherChoices = row.choices?.filter(choice => choice.packSize !== row.packSize && choice.costPence != null) ?? [];
  return `
      <details class="shopping-options">
        <summary>${planned ? 'Planned · ' : ''}Price and other options</summary>
        <div class="stack">
          ${!row.extra ? '<p class="muted">No spare amount after filling this gap.</p>' : ''}
          ${row.separatePacks ? '<p class="muted">These meals need separate sealed packs when leftovers can’t be kept.</p>' : ''}
          ${priceDetails(row)}
          ${otherChoices.length ? `<ul class="shopping-recommendation-list">${otherChoices.map(choice => `<li>${escape(packText(row.product, choice.packSize, choice.packs))} · ${formatMoney(choice.costPence)} saved total</li>`).join('')}</ul>` : ''}
          <div class="shopping-row-actions">
            ${row.pricePence == null ? `<button type="button" class="button secondary" id="shop-price-${id}" data-shopping-action="price" data-product-id="${id}">Set shelf price</button>` : ''}
            <button type="button" class="button quiet" id="shop-pack-${id}" data-shopping-action="pack" data-product-id="${id}">Change pack${row.pricePence == null ? '' : ' or price'}</button>
            <button type="button" class="button quiet" id="shop-mark-${id}" data-shopping-action="mark" data-product-id="${id}" aria-pressed="${planned}">${planned ? 'Planned' : 'Mark as planned'}</button>
          </div>
          ${linkList(ctx, row)}
        </div>
      </details>`;
}

function shoppingRow(ctx, row, forecast) {
  const id = escape(row.productId);
  const product = row.product;
  const batches = ctx.state.batches.filter(batch => batch.productId === row.productId);
  const recorded = batches.reduce((sum, batch) => sum + batch.quantity, 0);
  const usable = product.id === 'water' ? forecast.water.stored ?? recorded
    : batches.reduce((sum, batch) => sum + (batchStatus(batch, ctx.today).usable ? batch.quantity : 0), 0);
  const effect = impact(row.effect, forecast);
  const cost = row.costPence == null ? 'Check price at shop' : `${formatMoney(row.costPence)} estimated`;
  const pack = packText(product, row.packSize, row.packs);
  const basis = product.basis === 'drained' ? ' drained' : '';
  const [tinSize, container] = containerNames.get(product.id) ?? [];
  const have = container === 'tin' ? cupboardQuantity(product, batches) : amountText(product, recorded) + basis;
  const need = container === 'tin' && row.packSize === tinSize && row.packs * tinSize === row.quantity
    ? `${row.packs} ${row.packs === 1 ? 'tin' : 'tins'}` : amountText(product, row.quantity) + basis;
  return `
    <article id="shop-row-${id}" class="card shopping-row stack" tabindex="-1" aria-labelledby="shop-name-${id}">
      <div class="section-head">
        <h3 id="shop-name-${id}">${escape(product.name)}</h3>
      </div>
      <dl class="shopping-measures">
        <div><dt>You have</dt><dd>${escape(have)}</dd></div>
        <div><dt>Still need</dt><dd>${escape(need)}</dd></div>
      </dl>
      ${usable < recorded ? `<p class="muted">${escape(amountText(product, usable))} can be used today. Check dates in Cupboard.</p>` : ''}
      <p id="shop-pack-summary-${id}" class="shopping-pack-summary"><strong>Buy ${escape(pack)}</strong>
        ${row.extra ? `<span class="muted"> · ${escape(amountText(product, row.extra) + basis)} spare</span>` : ''}
      </p>
      <p class="muted">${escape(cost)}</p>
      ${effect ? `<p class="muted">${escape(effect)}</p>` : ''}
      ${purchaseButtons(row)}
      ${shoppingOptions(ctx, row)}
    </article>`;
}

function shoppingResults(ctx, model) {
  const rows = model.rows.filter(row => !row.unchecked);
  const count = rows.length;
  if (!count && model.rows.length) return '';
  return `
      <section class="stack" aria-labelledby="shopping-list">
        ${count ? `
          <div class="section-head">
            <h2 id="shopping-list">To buy</h2>
            <span class="muted">${count} ${count === 1 ? 'item' : 'items'}</span>
          </div>
          ${model.pricedCount ? `<p><strong>${formatMoney(model.pricedSubtotal)}</strong> ${model.unknownCount ? 'for priced items' : 'estimated total'}. ${model.unknownCount ? `${model.unknownCount} ${model.unknownCount === 1 ? 'price' : 'prices'} to check.` : ''}</p>` : ''}
          ${rows.map(row => shoppingRow(ctx, row, model.forecast)).join('')}` : `
          <div class="card empty stack">
            <h2 id="shopping-list">${ctx.state.settings.people ? 'Nothing to add right now' : 'Start with your plan'}</h2>
            <p class="muted">${ctx.state.settings.people ? 'Items will appear here when your plan needs more than you have.' : 'Make a plan or add what you already have in Cupboard.'}</p>
            <div><button type="button" class="button secondary" data-shopping-action="go-plan">Open Plan</button></div>
          </div>`}
      </section>`;
}

function checkItem(row, suggested) {
  const id = escape(row.productId);
  const amount = amountText(row.product, row.quantity);
  const basis = row.product.basis === 'drained' ? ' drained' : '';
  return `<article id="shop-row-${id}" class="shopping-check-row" tabindex="-1" aria-labelledby="shop-name-${id}">
    <div class="section-head">
      <div><h3 id="shop-name-${id}">${escape(row.product.name)}</h3>
        <p class="muted">${suggested ? 'Suggested' : 'Plan amount'} · ${escape(amount + basis)}</p></div>
      <button type="button" class="button secondary" id="shop-check-${id}" data-shopping-action="check" data-product-id="${id}" aria-describedby="shop-name-${id}">Check stock</button>
    </div>
  </article>`;
}

function uncheckedShopping(ctx, model) {
  const rows = model.rows.filter(row => row.unchecked);
  if (!rows.length) return '';
  const suggestions = rows.filter(row => row.product.targetSource === 'Spare Tin starting suggestion');
  const planned = rows.filter(row => !suggestions.includes(row));
  const open = ctx.ui.shoppingCheckOpen ?? (!ctx.ui.shoppingReceipt && rows.length === model.rows.length);
  return `
    <details class="card shopping-check-list" ${open ? 'open' : ''}>
      <summary>Check at home · ${rows.length} ${rows.length === 1 ? 'item' : 'items'}</summary>
      <p class="muted">Record what you have to see if you need to buy anything.</p>
      <div class="stack">
        ${planned.map(row => checkItem(row, false)).join('')}
        ${suggestions.length ? `<details class="shopping-other-check">
          <summary>Other suggested items · ${suggestions.length}</summary>
          <div class="stack">${suggestions.map(row => checkItem(row, true)).join('')}</div>
        </details>` : ''}
      </div>
    </details>`;
}

function latestStockChange(state) {
  return state.history.findLast(entry => entry.type !== 'undo' && !entry.undone);
}

function shoppingReceipt(ctx) {
  const entry = ctx.state.history.find(item => item.id === ctx.ui.shoppingReceipt && !item.undone);
  if (!entry) return '';
  const product = ctx.state.products.find(item => item.id === entry.productId);
  if (!product) return '';
  const canUndo = latestStockChange(ctx.state)?.id === entry.id;
  const added = amountText(product, entry.quantity);
  return `<section class="card shopping-receipt" id="shopping-receipt" tabindex="-1" aria-labelledby="shopping-receipt-title">
    <div>
      <h2 id="shopping-receipt-title">Purchase recorded</h2>
      <p>${escape(product.name)} · ${escape(added)} added to Cupboard.</p>
    </div>
    ${canUndo ? '<button type="button" class="button secondary" data-shopping-action="undo-purchase">Undo</button>' : ''}
  </section>`;
}

export function renderShopping(ctx) {
  const model = modelFor(ctx);
  const maximum = Math.max(10_000, Math.ceil((model.budgetPence ?? 0) / 1000) * 1000);
  const hasShortage = model.rows.some(row => !row.unchecked);
  const check = uncheckedShopping(ctx, model);
  const budgetOpen = ctx.ui.shoppingBudgetOpen ?? (model.budgetPence != null);
  return `
    <div class="stack shopping-view">
      <header class="section-head">
        <h1>Next shop</h1>
        ${model.rows.length ? `<button type="button" class="button secondary" data-shopping-action="copy">${icon('copy')} Copy list</button>` : ''}
      </header>
      ${shoppingReceipt(ctx)}
      <div class="stack shopping-results" ${!hasShortage && model.rows.length ? 'hidden' : ''}>${shoppingResults(ctx, model)}</div>
      ${hasShortage ? '' : check}
      <details class="card shopping-budget-panel" ${budgetOpen ? 'open' : ''}>
        <summary>Shop budget <span class="muted" data-budget-summary>${model.budgetPence == null ? '· optional' : escape('· ' + budgetLabel(model.budgetPence))}</span></summary>
        <div class="shopping-budget-controls stack">
          ${rangeField({
            name: 'shop-budget', label: 'Shop budget', value: budgetPosition(model.budgetPence),
            min: unsetBudget, max: maximum, step: 100, display: budgetLabel(model.budgetPence),
            minLabel: 'No budget', maxLabel: budgetLabel(maximum),
          })}
          <div class="shopping-tools">
            <button type="button" class="button quiet" id="shop-exact-budget" data-shopping-action="exact-budget">Exact amount</button>
            <button type="button" class="button quiet" data-shopping-action="clear-budget" ${model.budgetPence == null ? 'hidden' : ''}>Clear budget</button>
          </div>
          <div class="stack shopping-budget-results">${recommendationCard(ctx, model)}</div>
        </div>
      </details>
      ${hasShortage ? check : ''}
    </div>`;
}

function preferredUnit(unit, quantity) {
  return units[unit].at(quantity >= 1_000 && unit !== 'count' ? -1 : 0);
}

function packFields(row, selectedPack, prefix) {
  const [preferred, , scale] = preferredUnit(row.product.unit, selectedPack);
  const value = selectedPack ? selectedPack / scale : '';
  return `
    <div class="field-grid">
      <label for="${prefix}-size">Amount in one pack${row.product.basis === 'drained' ? ' (drained)' : ''}
        <input id="${prefix}-size" name="packSize" type="text" inputmode="decimal" value="${value}" required>
      </label>
      <label for="${prefix}-unit">Pack unit
        <select id="${prefix}-unit" name="packUnit">
          ${units[row.product.unit].map(([unit, label]) => `<option value="${unit}" ${unit === preferred ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </label>
    </div>`;
}

function formPack(formData, row) {
  const unit = units[row.product.unit].find(([name]) => name === formData.get('packUnit'));
  if (!unit) return null;
  return decimalAmount(String(formData.get('packSize')), unit[2], 3);
}

function showError(form, message, field) {
  const error = form.querySelector('[role="alert"]');
  error.hidden = !message;
  error.textContent = message;
  form.querySelectorAll('[aria-invalid="true"]').forEach(input => input.removeAttribute('aria-invalid'));
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }
}

function choosePack(ctx, row, focusPrice = false) {
  const id = row.productId;
  const links = shoppingLinks(id, ctx.state.settings.nation, ctx.today).filter(link => link.packSize);
  const knownSizes = [...new Set([
    row.product.packSize, row.packSize, ...links.map(link => link.packSize),
    ...(ctx.state.offers ?? []).filter(offer => offer.productId === id).map(offer => offer.packSize),
  ].filter(Boolean))].sort((a, b) => a - b);
  ctx.showDialog(`${focusPrice ? 'Set shelf price' : 'Pack and price'} · ${row.product.name}`, `
    <form id="shopping-pack-form" class="stack" novalidate>
      <label for="shop-pack-price">Shelf price per pack (£)
        <input id="shop-pack-price" name="price" type="text" inputmode="decimal" value="${moneyInput(row.pricePence)}" placeholder="Optional" autocomplete="off" aria-describedby="shop-price-pack-amount" ${focusPrice ? 'autofocus' : ''}>
      </label>
      <p class="muted" id="shop-price-pack-amount"></p>
      <details ${focusPrice ? '' : 'open'}>
        <summary>Pack size and shop name</summary>
        <div class="stack">
          ${knownSizes.length > 1 ? `
            <label for="shop-known-packs">Known pack sizes
              <select id="shop-known-packs">
                <option value="">Enter a pack size</option>
                ${knownSizes.map(size => `<option value="${size}" ${size === row.packSize ? 'selected' : ''}>${escape(formatQuantity(size, row.product.unit))}</option>`).join('')}
              </select>
            </label>` : ''}
          ${packFields(row, row.packSize, 'shop-pack')}
          <label for="shop-pack-retailer">Shop name
            <input id="shop-pack-retailer" name="retailer" type="text" value="${escape(row.offer?.retailer ?? '')}" placeholder="Optional" maxlength="120">
          </label>
        </div>
      </details>
      <p class="error" role="alert" hidden></p>
      <button type="submit" class="button primary">${focusPrice ? 'Save price' : 'Save pack'}</button>
    </form>
  `, content => {
    const form = content.querySelector('form');
    const packAmount = content.querySelector('#shop-price-pack-amount');
    const showPackAmount = () => {
      const size = formPack(new FormData(form), row);
      packAmount.textContent = size ? `Price for one ${formatQuantity(size, row.product.unit)} pack.` : 'Enter the size of one pack.';
    };
    showPackAmount();
    let displayedOffer = row.offer;
    content.querySelector('#shop-known-packs')?.addEventListener('change', event => {
      const size = Number(event.target.value);
      if (!size) return;
      const [unit, , scale] = preferredUnit(row.product.unit, size);
      form.elements.packSize.value = size / scale;
      form.elements.packUnit.value = unit;
      const saved = (ctx.state.offers ?? []).find(offer => offer.productId === id && offer.packSize === size);
      displayedOffer = saved;
      form.elements.price.value = moneyInput(saved?.pricePence);
      form.elements.retailer.value = saved?.retailer ?? '';
      showPackAmount();
    });
    const clearPriceOnPackChange = () => {
      const changed = displayedOffer && formPack(new FormData(form), row) !== displayedOffer.packSize;
      if (changed && form.elements.price.value === moneyInput(displayedOffer.pricePence) &&
          form.elements.retailer.value === (displayedOffer.retailer ?? '')) {
        form.elements.price.value = '';
        form.elements.retailer.value = '';
        displayedOffer = null;
      }
    };
    form.elements.packSize.addEventListener('change', clearPriceOnPackChange);
    form.elements.packUnit.addEventListener('change', clearPriceOnPackChange);
    form.elements.packSize.addEventListener('input', showPackAmount);
    form.elements.packUnit.addEventListener('change', showPackAmount);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(form);
      const packSize = formPack(data, row);
      if (!packSize) {
        form.querySelector('details').open = true;
        showError(form, 'Enter a positive pack size in a compatible unit.', form.elements.packSize);
        return;
      }
      const entered = String(data.get('price')).trim();
      const pricePence = entered ? moneyAmount(entered) : null;
      if (entered && pricePence === null) {
        showError(form, 'Enter pounds and up to two digits after the decimal point.', form.elements.price);
        return;
      }
      const retailer = String(data.get('retailer')).trim();
      const previous = (ctx.state.offers ?? []).find(offer => offer.productId === id && offer.packSize === packSize);
      const saved = ctx.commit(draft => {
        draft.shoppingPackChoices = { ...draft.shoppingPackChoices, [id]: packSize };
        const offers = (draft.offers ?? []).filter(offer => offer.productId !== id || offer.packSize !== packSize);
        if (pricePence !== null) {
          offers.push({
            id: previous?.id ?? crypto.randomUUID(),
            productId: id,
            packSize,
            pricePence,
            priceDate: previous?.pricePence === pricePence && previous?.retailer === retailer ? previous.priceDate : ctx.today,
            source: 'household',
            retailer,
          });
        }
        draft.offers = offers;
      });
      if (saved === false) return;
      ctx.closeDialog();
      ctx.toast(pricePence == null ? 'Pack saved.' : 'Shelf price saved.');
    });
  });
}

function purchaseChange(ctx, row, {
  operationId = crypto.randomUUID(), batchId = crypto.randomUUID(),
  packCount = row.packs, packSize = row.packSize, actualPricePence = null,
  location = '', dateType = '', date = '',
} = {}) {
  return {
    type: 'add',
    source: 'purchase',
    date: ctx.today,
    operationId,
    actualPricePence,
    packCount,
    batch: {
      id: batchId,
      productId: row.productId,
      quantity: packCount * packSize,
      location,
      packSize,
      packCount,
      packState: 'sealed',
      ...(date ? { date, dateType } : {}),
    },
  };
}

function savePurchase(ctx, action) {
  if (!ctx.commit(draft => applyStockChange(draft, action), { render: false })) return false;
  ctx.ui.shoppingReceipt = action.operationId;
  ctx.closeDialog();
  ctx.render();
  window.requestAnimationFrame(() => {
    const receipt = document.getElementById('shopping-receipt');
    receipt?.focus({ preventScroll: true });
    receipt?.scrollIntoView({ block: 'nearest' });
  });
  return true;
}

function undoPurchase(ctx) {
  const operationId = ctx.ui.shoppingReceipt;
  let productId;
  const undone = ctx.commit(draft => {
    const latest = latestStockChange(draft);
    if (!operationId || latest?.id !== operationId) throw new Error('The latest cupboard change can be undone from Cupboard.');
    productId = latest.productId;
    return undoStockChange(draft, ctx.today);
  }, { render: false });
  if (!undone) return;
  delete ctx.ui.shoppingReceipt;
  ctx.ui.shoppingProduct = productId;
  ctx.render();
  ctx.toast('Purchase undone.');
}

function recordPurchase(ctx, row) {
  const operationId = crypto.randomUUID();
  const batchId = crypto.randomUUID();
  const countLimit = Math.floor(maximumStoredAmount / (row.packSize || 1));
  let recorded = false;
  ctx.showDialog(`Record purchase · ${row.product.name}`, `
    <form id="shopping-purchase-form" class="stack" novalidate>
      ${quantityStepper({ name: 'packCount', label: 'Packs bought', value: Math.min(row.packs || 1, countLimit), max: countLimit })}
      <output class="purchase-preview" aria-live="polite" aria-atomic="true"></output>
      <button type="submit" class="button primary">Confirm purchase</button>
      <p class="error" role="alert" hidden></p>
      <details>
        <summary>Change pack size</summary>
        ${packFields(row, row.packSize, 'shop-purchase')}
      </details>
      <details>
        <summary>Location, actual price and printed date</summary>
        <label for="shop-purchase-location">Storage location
          <input id="shop-purchase-location" name="location" type="text" placeholder="e.g. Cupboard or hall box" maxlength="120">
        </label>
        <label for="shop-purchase-price">Actual total paid (£)
          <input id="shop-purchase-price" name="price" type="text" inputmode="decimal" placeholder="Optional" autocomplete="off">
        </label>
        <div class="field-grid">
          <label for="shop-purchase-date-type">Date type
            <select id="shop-purchase-date-type" name="dateType">
              <option value="">Unknown</option>
              <option value="use-by">Use-by</option>
              <option value="best-before">Best-before</option>
              <option value="expiry">Manufacturer’s expiry</option>
              <option value="review">Check or service</option>
            </select>
          </label>
          <label for="shop-purchase-date">Printed date
            <input id="shop-purchase-date" name="date" type="text" placeholder="YYYY-MM-DD or YYYY-MM" maxlength="10">
          </label>
        </div>
      </details>
    </form>
  `, content => {
    const form = content.querySelector('form');
    const preview = form.querySelector('output');
    const count = form.elements.packCount;
    const showPurchase = () => {
      const data = new FormData(form);
      const packSize = formPack(data, row);
      const packCount = count.valueAsNumber;
      const quantity = packSize * packCount;
      count.max = packSize ? Math.floor(maximumStoredAmount / packSize) : countLimit;
      syncQuantityStepper(count);
      if (!packSize || !Number.isSafeInteger(packCount) || packCount < 1 || quantity > maximumStoredAmount) {
        preview.textContent = 'Enter a valid pack quantity.';
        return;
      }
      const price = moneyAmount(form.elements.price.value);
      const offer = ctx.state.offers.find(candidate =>
        candidate.productId === row.productId && candidate.packSize === packSize && candidate.pricePence != null);
      const estimatedCost = offer ? packCount * offer.pricePence : null;
      const estimate = Number.isSafeInteger(estimatedCost) ? formatMoney(estimatedCost) + ' estimated' : 'Check price at shop';
      const cost = price == null ? estimate : `${formatMoney(price)} paid`;
      preview.innerHTML = `<strong>${escape(amountText(row.product, quantity))} total</strong>
        <span>${escape(packText(row.product, packSize, packCount))} · ${escape(cost)}</span>`;
    };
    showPurchase();
    for (const field of [count, form.elements.packSize, form.elements.packUnit, form.elements.price]) {
      field.addEventListener('input', showPurchase);
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (recorded) return;
      const data = new FormData(form);
      const packCount = Number(data.get('packCount'));
      const packSize = formPack(data, row);
      if (!Number.isSafeInteger(packCount) || packCount < 1) {
        showError(form, 'Enter the number of whole packs you bought.', form.elements.packCount);
        return;
      }
      if (!packSize || packCount * packSize > maximumStoredAmount) {
        form.elements.packSize.closest('details').open = true;
        showError(form, 'Enter a positive pack size in a compatible unit.', form.elements.packSize);
        return;
      }
      const entered = String(data.get('price')).trim();
      const actualPricePence = entered ? moneyAmount(entered) : null;
      if (entered && actualPricePence === null) {
        form.elements.price.closest('details').open = true;
        showError(form, 'Enter pounds and up to two digits after the decimal point.', form.elements.price);
        return;
      }
      const dateType = String(data.get('dateType'));
      const date = String(data.get('date')).trim();
      if ((dateType || date) && !(dateType && dateEnd(date))) {
        form.elements.dateType.closest('details').open = true;
        showError(form, 'Choose a date type and enter a real date or month.', dateType ? form.elements.date : form.elements.dateType);
        return;
      }
      const action = purchaseChange(ctx, row, {
        operationId,
        batchId,
        actualPricePence,
        packCount,
        packSize,
        location: String(data.get('location')).trim(),
        date,
        dateType,
      });
      try {
        recorded = true;
        form.querySelector('button[type=submit]').disabled = true;
        if (!savePurchase(ctx, action)) {
          recorded = false;
          form.querySelector('button[type=submit]').disabled = false;
        }
      } catch {
        recorded = false;
        form.querySelector('button[type=submit]').disabled = false;
        showError(form, 'The purchase could not be saved. Check the amount and try again.');
      }
    });
  });
}

export function copyShoppingText(model) {
  const buy = [];
  const check = [];
  for (const row of model.rows) {
    const amount = amountText(row.product, row.quantity);
    const basis = row.product.basis === 'drained' ? ' drained' : '';
    if (row.unchecked) {
      check.push(`• ${row.product.name} · check for ${amount + basis}`);
      continue;
    }
    const pack = packText(row.product, row.packSize, row.packs);
    const price = row.costPence == null ? 'check price' : `${formatMoney(row.costPence)} estimated`;
    buy.push(`• ${row.product.name} · ${amount + basis} needed · ${pack} · ${price}`);
  }
  return [
    'Spare Tin · Next shop',
    ...(buy.length ? ['', 'To buy', ...buy] : []),
    ...(check.length ? ['', 'Check at home', ...check] : []),
  ].join('\n');
}

function editExactBudget(ctx, budget) {
  ctx.showDialog('Exact shop budget', `
    <form class="stack">
      <label>Budget in pounds (£)
        <input name="budget" type="text" inputmode="decimal" value="${moneyInput(budget)}" placeholder="0.00" autocomplete="off" autofocus>
      </label>
      <p class="error" role="alert" hidden></p>
      <button type="submit" class="button primary">Save budget</button>
    </form>
  `, content => {
    const form = content.querySelector('form');
    form.addEventListener('submit', event => {
      event.preventDefault();
      const field = form.elements.budget;
      const pence = moneyAmount(field.value);
      if (pence == null) {
        showError(form, 'Enter a budget of £0 or more, using up to two decimal places.', field);
        return;
      }
      if (ctx.commit(draft => { draft.settings.budgetPence = pence; }) !== false) {
        ctx.closeDialog();
        ctx.toast('Budget saved.');
      }
    });
  });
}

export function bindShopping(ctx) {
  const focusedProduct = ctx.ui.shoppingProduct;
  const openBudget = ctx.ui.openShoppingBudget;
  delete ctx.ui.shoppingProduct;
  delete ctx.ui.openShoppingBudget;
  if (focusedProduct && !openBudget) {
    const target = document.getElementById(`shop-row-${focusedProduct}`);
    if (target) window.requestAnimationFrame(() => {
      for (let details = target.closest('details'); details; details = details.parentElement.closest('details')) {
        details.open = true;
      }
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    });
  }
  const view = ctx.root.querySelector('.shopping-view');
  const slider = view.querySelector('#range-shop-budget');
  const results = view.querySelector('.shopping-results');
  const budgetPanel = view.querySelector('.shopping-budget-panel');
  const budgetResults = view.querySelector('.shopping-budget-results');
  const budgetSummary = view.querySelector('[data-budget-summary]');
  const checkList = view.querySelector('.shopping-check-list');
  const clear = view.querySelector('[data-shopping-action="clear-budget"]');
  let savedBudget = ctx.state.settings.budgetPence ?? null;
  let visibleBudget = savedBudget;
  let model;
  let previewFrame;
  const selectedBudget = () => slider.valueAsNumber < 0 ? null : slider.valueAsNumber;

  const updateBudgetLabel = budget => {
    showRangeValue(slider, budgetLabel(budget));
    budgetSummary.textContent = budget == null ? '· optional' : '· ' + budgetLabel(budget);
    clear.hidden = budget == null;
  };
  const showBudgetResults = (includeEffects) => {
    model = modelFor(ctx, visibleBudget, includeEffects);
    budgetResults.innerHTML = recommendationCard(ctx, model);
    if (!includeEffects) return;
    const openRows = new Set([...results.querySelectorAll('.shopping-options[open]')].map(entry => entry.closest('article').id));
    results.innerHTML = shoppingResults(ctx, model);
    for (const details of results.querySelectorAll('.shopping-options')) {
      details.open = openRows.has(details.closest('article').id);
    }
  };
  const saveBudget = budget => {
    window.cancelAnimationFrame(previewFrame);
    const saved = budget === savedBudget ||
      ctx.commit(draft => { draft.settings.budgetPence = budget; }, { render: false }) !== false;
    if (saved) savedBudget = budget;
    visibleBudget = savedBudget;
    slider.value = budgetPosition(savedBudget);
    updateBudgetLabel(savedBudget);
    showBudgetResults(true);
    return saved;
  };
  slider.addEventListener('input', () => {
    visibleBudget = selectedBudget();
    updateBudgetLabel(visibleBudget);
    window.cancelAnimationFrame(previewFrame);
    previewFrame = window.requestAnimationFrame(() => {
      if (slider.isConnected) showBudgetResults(false);
    });
  });
  slider.addEventListener('change', () => saveBudget(selectedBudget()));
  budgetPanel.addEventListener('toggle', () => {
    if (budgetPanel.isConnected) ctx.ui.shoppingBudgetOpen = budgetPanel.open;
  });
  if (openBudget) {
    budgetPanel.open = true;
    window.requestAnimationFrame(() => {
      if (!slider.isConnected) return;
      slider.focus({ preventScroll: true });
      slider.scrollIntoView({ block: 'center' });
    });
  }
  checkList?.addEventListener('toggle', () => {
    if (checkList.isConnected) ctx.ui.shoppingCheckOpen = checkList.open;
  });

  view.addEventListener('click', event => {
    const link = event.target.closest('[data-shop-link]');
    if (link) {
      event.preventDefault();
      ctx.openLink(link.href);
      return;
    }
    const button = event.target.closest('[data-shopping-action]');
    if (!button || button.disabled || !button.isConnected) return;
    const action = button.dataset.shoppingAction;
    if (action === 'undo-purchase') {
      undoPurchase(ctx);
      return;
    }
    if (action === 'exact-budget') {
      editExactBudget(ctx, savedBudget);
      return;
    }
    if (action === 'clear-budget') {
      if (saveBudget(null)) {
        slider.focus();
        ctx.toast('Budget cleared.');
      }
      return;
    }
    if (action === 'plan' || action === 'go-plan') {
      if (action === 'plan' && typeof ctx.printPlan === 'function') ctx.printPlan();
      else ctx.go('plan');
      return;
    }
    const currentModel = model ??= modelFor(ctx, visibleBudget);
    if (action === 'copy') {
      ctx.copyText(copyShoppingText(currentModel));
      return;
    }
    const id = button.dataset.productId;
    const row = currentModel.rows.find(candidate => candidate.productId === id);
    if (!row) return;
    if (action === 'check') {
      openQuickCheck(ctx, id);
      return;
    }
    if (action === 'bought') {
      button.disabled = true;
      if (!savePurchase(ctx, purchaseChange(ctx, row))) button.disabled = false;
      return;
    }
    if (action === 'purchase') recordPurchase(ctx, row);
    if (action === 'pack' || action === 'price') choosePack(ctx, row, action === 'price');
    if (action === 'mark') {
      const planned = ctx.state.shoppingPlanned?.[id] !== true;
      if (ctx.commit(draft => { draft.shoppingPlanned = { ...draft.shoppingPlanned, [id]: planned }; }) !== false) {
        ctx.toast(planned ? 'Marked for your next shop.' : 'Removed from your next-shop picks.');
      }
    }
  });
}

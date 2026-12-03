import * as catalogue from './catalogue.js';
import { applyStockChange, dateEnd, shopping } from './engine.js';
import { escape, formatDate, formatMoney, formatQuantity, icon, quantityStepper, rangeField, showRangeValue, syncQuantityStepper } from './ui.js';

const units = {
  ml: [['ml', 'mL', 1], ['l', 'Litres', 1_000]],
  g: [['g', 'Grams', 1], ['kg', 'Kilograms', 1_000]],
  count: [['count', 'Items', 1]],
};
const maximumStoredAmount = 1_000_000_000;
const unsetBudget = -100;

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
      return row ? `${purchase.packs} × ${formatQuantity(purchase.packSize, row.product.unit)} ${row.product.name}` : '';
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

function shoppingRow(ctx, row, forecast) {
  const id = escape(row.productId);
  const unit = row.product.unit;
  const progress = row.effect?.coveredQuantity;
  const effect = impact(row.effect, forecast) || (progress > 0
    ? progress >= row.quantity ? 'Fills this item’s gap.' : `Adds ${formatQuantity(progress, unit)} towards the target.`
    : '');
  const planned = ctx.state.shoppingPlanned?.[row.productId] === true;
  const cost = row.costPence == null ? 'Check price at shop' : formatMoney(row.costPence);
  const pack = row.packSize ? `${row.packs} × ${formatQuantity(row.packSize, unit)}` : 'Choose a pack';
  const otherChoices = row.choices?.filter(choice => choice.packSize !== row.packSize && choice.costPence != null) ?? [];
  return `
    <article id="shop-row-${id}" class="card shopping-row stack" tabindex="-1" aria-labelledby="shop-name-${id}">
      <div class="section-head">
        <h3 id="shop-name-${id}">${escape(row.product.name)}</h3>
        <span class="status">${escape(cost)}</span>
      </div>
      <dl class="shopping-measures">
        <div><dt>${row.unchecked ? 'Check cupboard for' : 'Needed'}</dt><dd>${escape(formatQuantity(row.quantity, unit))}</dd></div>
        <div><dt>Pack choice</dt><dd>${escape(pack)}</dd></div>
        <div><dt>Left over</dt><dd>${row.packSize ? escape(formatQuantity(row.extra, unit)) : '—'}</dd></div>
      </dl>
      ${row.product.basis === 'drained' ? '<p class="muted">Quantities use drained weight.</p>' : ''}
      ${row.separatePacks ? '<p class="muted">The pack count allows separate sealed packs for meals that can’t share opened leftovers.</p>' : ''}
      ${effect && !row.unchecked ? `<p class="muted">${escape(effect)}</p>` : ''}
      <div class="shopping-row-actions">
        <button type="button" class="button primary" id="shop-purchase-${id}" data-shopping-action="purchase" data-product-id="${id}">Record purchase</button>
        ${row.pricePence == null ? `<button type="button" class="button secondary" id="shop-price-${id}" data-shopping-action="price" data-product-id="${id}">Set shelf price</button>` : ''}
      </div>
      <details>
        <summary>${planned ? 'Planned · ' : ''}Pack, price and shop links</summary>
        <div class="stack">
          ${priceDetails(row)}
          ${otherChoices.length ? `<ul class="shopping-recommendation-list">${otherChoices.map(choice => `<li>${choice.packs} × ${escape(formatQuantity(choice.packSize, unit))} · ${formatMoney(choice.costPence)} saved total</li>`).join('')}</ul>` : ''}
          <div class="shopping-row-actions">
            <button type="button" class="button secondary" id="shop-pack-${id}" data-shopping-action="pack" data-product-id="${id}">Edit pack and price</button>
            <button type="button" class="button quiet" id="shop-mark-${id}" data-shopping-action="mark" data-product-id="${id}" aria-pressed="${planned}">${planned ? 'Planned' : 'Mark as planned'}</button>
          </div>
          ${linkList(ctx, row)}
        </div>
      </details>
    </article>`;
}

function shoppingResults(ctx, model) {
  const count = model.rows.length;
  return `
      ${recommendationCard(ctx, model)}
      <section class="stack" aria-labelledby="shopping-list">
        <div class="section-head">
          <h2 id="shopping-list">To buy</h2>
          <span class="muted">${count} ${count === 1 ? 'item' : 'items'}</span>
        </div>
        ${model.pricedCount ? `<p><strong>${formatMoney(model.pricedSubtotal)}</strong> ${model.unknownCount || model.uncheckedCount ? 'partial subtotal' : 'estimated subtotal'}</p>` : ''}
        ${model.unknownCount ? `<p class="muted">${model.unknownCount} ${model.unknownCount === 1 ? 'item needs a price' : 'items need prices'}.</p>` : ''}
        ${model.rows.map(row => shoppingRow(ctx, row, model.forecast)).join('')}
        ${!count ? `
          <div class="card empty stack">
            <h3>${ctx.state.settings.people ? 'Your list is clear' : 'Start with your plan'}</h3>
            <p class="muted">${ctx.state.settings.people ? 'When your stock or plan changes, anything you need to buy will show up here.' : 'Set a household target to see what to buy, or add the supplies you already have.'}</p>
            <div><button type="button" class="button secondary" data-shopping-action="go-plan">Open Plan</button></div>
          </div>` : ''}
      </section>`;
}

export function renderShopping(ctx) {
  const model = modelFor(ctx);
  const maximum = Math.max(10_000, Math.ceil((model.budgetPence ?? 0) / 1000) * 1000);
  return `
    <div class="stack shopping-view">
      <header class="section-head">
        <h1>Next shop</h1>
        ${model.rows.length ? `<button type="button" class="button secondary" data-shopping-action="copy">${icon('copy')} Copy list</button>` : ''}
      </header>
      <section class="card shopping-budget-controls stack" aria-label="Shop budget">
        ${rangeField({
          name: 'shop-budget', label: 'Shop budget', value: budgetPosition(model.budgetPence),
          min: unsetBudget, max: maximum, step: 100, display: budgetLabel(model.budgetPence),
          minLabel: 'No budget', maxLabel: budgetLabel(maximum),
        })}
        <div class="shopping-tools">
          <button type="button" class="button quiet" id="shop-exact-budget" data-shopping-action="exact-budget">Exact amount</button>
          <button type="button" class="button quiet" data-shopping-action="clear-budget" ${model.budgetPence == null ? 'hidden' : ''}>Clear budget</button>
        </div>
      </section>
      <div class="stack shopping-results">${shoppingResults(ctx, model)}</div>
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
      const unit = row.product.unit;
      preview.innerHTML = `<strong>${formatQuantity(quantity, unit)} total</strong>
        <span>${packCount} × ${formatQuantity(packSize, unit)} · ${escape(cost)}</span>`;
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
      const action = {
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
          location: String(data.get('location')).trim(),
          packSize,
          packCount,
          packState: 'sealed',
          ...(date ? { date, dateType } : {}),
        },
      };
      try {
        recorded = true;
        form.querySelector('button[type=submit]').disabled = true;
        if (ctx.commit(draft => applyStockChange(draft, action)) === false) {
          recorded = false;
          form.querySelector('button[type=submit]').disabled = false;
          return;
        }
        ctx.closeDialog();
        ctx.toast(`Added ${formatQuantity(action.batch.quantity, row.product.unit)} to My stockpile.`);
      } catch {
        recorded = false;
        form.querySelector('button[type=submit]').disabled = false;
        showError(form, 'The purchase could not be saved. Check the amount and try again.');
      }
    });
  });
}

export function copyShoppingText(model) {
  const lines = model.rows.map(row => {
    const amount = formatQuantity(row.quantity, row.product.unit);
    const pack = row.packSize ? ` · ${row.packs} × ${formatQuantity(row.packSize, row.product.unit)}` : '';
    const price = row.costPence == null ? 'check price' : `${formatMoney(row.costPence)} saved total`;
    return `• ${row.product.name} · ${amount} ${row.unchecked ? 'to check' : 'needed'}${pack} · ${price}`;
  });
  return ['Spare Tin · Next shop', ...lines].join('\n');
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
  delete ctx.ui.shoppingProduct;
  if (focusedProduct) {
    const target = document.getElementById(`shop-row-${focusedProduct}`);
    if (target) window.requestAnimationFrame(() => {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    });
  }
  const view = ctx.root.querySelector('.shopping-view');
  const slider = view.querySelector('#range-shop-budget');
  const results = view.querySelector('.shopping-results');
  const clear = view.querySelector('[data-shopping-action="clear-budget"]');
  let savedBudget = ctx.state.settings.budgetPence ?? null;
  let visibleBudget = savedBudget;
  let model;
  let previewFrame;
  const selectedBudget = () => slider.valueAsNumber < 0 ? null : slider.valueAsNumber;

  const updateBudgetLabel = budget => {
    showRangeValue(slider, budgetLabel(budget));
    clear.hidden = budget == null;
  };
  const showBudgetResults = (includeEffects) => {
    const openRows = new Set([...results.querySelectorAll('.shopping-row details[open]')].map(entry => entry.closest('article').id));
    model = modelFor(ctx, visibleBudget, includeEffects);
    results.innerHTML = shoppingResults(ctx, model);
    for (const details of results.querySelectorAll('.shopping-row details')) {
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

  view.addEventListener('click', event => {
    const link = event.target.closest('[data-shop-link]');
    if (link) {
      event.preventDefault();
      ctx.openLink(link.href);
      return;
    }
    const button = event.target.closest('[data-shopping-action]');
    if (!button) return;
    const action = button.dataset.shoppingAction;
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

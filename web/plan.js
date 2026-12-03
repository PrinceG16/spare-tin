import { categories as catalogueCategories, cuisines, guidance, mealTemplates } from './catalogue.js';
import { applyStockChange, budgetCoverage, forecast, methodIssue, shopping } from './engine.js';
import { escape as e, formatDate, formatMoney, formatQuantity as amount, icon, rangeField, showRangeValue } from './ui.js';

const slots = ['breakfast', 'lunch', 'dinner'];
const appliances = {
  none: 'No cooking',
  electricHob: 'Electric hob',
  gasHob: 'Gas hob',
  microwave: 'Microwave',
  kettle: 'Kettle',
  fridge: 'Fridge',
};
const restrictions = {
  powerCut: ['Power cut', 'Mains electricity is unavailable.'],
  noGas: ['No gas', 'The household gas supply is unavailable.'],
  noHob: ['No stove (hob)', 'All hobs are unavailable.'],
  noPrepWater: ['No water for preparation', 'Food preparation water is unavailable.'],
};
const nations = {
  england: 'England',
  scotland: 'Scotland',
  wales: 'Wales',
  'northern-ireland': 'Northern Ireland',
};
const diets = { unrestricted: 'No dietary requirement', vegetarian: 'Vegetarian', vegan: 'Vegan' };
const dietRank = { unrestricted: 0, vegetarian: 1, vegan: 2 };
const manualNeeds = { infant: 'Infant feeding', pets: 'Pets', personal: 'Other household needs' };
const title = word => word[0].toUpperCase() + word.slice(1);
const checked = bool => bool ? ' checked' : '';
const selected = bool => bool ? ' selected' : '';
const dayCount = n => `${n} ${n === 1 ? 'day' : 'days'}`;
const peopleCount = n => `${n} ${n === 1 ? 'person' : 'people'}`;
const defaultMaximumDays = 90;
const toList = value => String(value ?? '').split(/[,\n]+/).map(item => item.trim()).filter(Boolean);
const formatList = items => (items ?? []).join(', ');
const uuid = () => globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16)).join('-');
const fmtWater = q => amount(Math.max(0, q ?? 0), 'ml');

function householdDiners(settings) {
  return Array.from({ length: settings.people }, (_, index) => settings.diners?.[index] ?? { id: `diner-${index + 1}` });
}

function link(url, label) {
  return `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(label)}</a>`;
}

function button(action, label, style = 'secondary', attributes = '') {
  return `<button type="button" class="button ${style}" data-plan="${e(action)}" ${attributes}>${e(label)}</button>`;
}

function methodSummary(meal) {
  const method = meal.method ?? {};
  const cooking = appliances[method.appliance] ?? 'Confirm preparation';
  const mealWater = Math.ceil(method.water * (meal.portions ?? 1) / (meal.yield ?? meal.portions ?? 1));
  const water = method.water == null ? 'Check water needed' : mealWater === 0 ? 'No added water' : `${fmtWater(mealWater)} water for ${meal.portions} ${meal.portions === 1 ? 'portion' : 'portions'}`;
  const chilling = method.refrigeration == null ? ' · Check refrigeration' : method.refrigeration ? ' · Refrigeration needed' : '';
  return `${cooking} · ${water}${chilling}`;
}

function coverageHeadline(subject, days, known) {
  if (known === false || days == null) return `${subject} coverage is unknown`;
  return `${subject} ${subject === 'Meals' ? 'cover' : 'covers'} ${dayCount(days)}`;
}

function nextAction(ctx) {
  const { water, food, gaps = [] } = ctx.projection;
  const knowsWater = water.known !== false && water.coveredDays != null;
  const knowsMeals = food.known !== false && food.coveredDays != null;
  const waterGap = water.drinkingGap ?? Math.max(0, (water.drinkingGoal ?? water.goal ?? 0) - (water.stored ?? 0));
  if (!ctx.state.settings.path) return null;
  if (!ctx.state.settings.people) return { action: 'household', label: 'Set household size', text: 'Choose how many people to cover to see a drinking-water target.' };
  if (!knowsWater) return { action: 'add-water', label: 'Record drinking water', text: `Have a look for ${fmtWater(water.drinkingGoal ?? water.goal)} of drinking water for your goal.` };
  const foodGap = gaps.find(row => slots.includes(row.slot) && row.productId !== 'water');
  if (waterGap > 0 && (!knowsMeals || water.coveredDays <= food.coveredDays || !foodGap)) {
    return { action: 'shopping', productId: 'water', label: `See the ${fmtWater(waterGap)} to add` };
  }
  if (foodGap) {
    const product = ctx.state.products.find(item => item.id === foodGap.productId);
    if (product) return { action: 'shopping', productId: product.id, label: 'See what to buy', text: `${amount(foodGap.quantity, product.unit)} more ${product.name.toLowerCase()} is on your shopping list.` };
  }
  if (water.gap > 0) return { action: 'shopping', productId: 'water', label: 'See what to buy', text: `${fmtWater(water.gap)} more water is on your list for drinking and other household uses.` };
  if (food.firstIssue && (!knowsMeals || food.coveredDays < ctx.state.settings.goalDays)) return { action: 'edit-meal', label: 'Review meals', text: food.firstIssue };
  if (!knowsMeals) return { action: 'edit-meal', label: 'Plan meals', text: 'Start with one repeatable day of meals the household already eats.' };
  if (gaps.length) return { action: 'shopping', label: 'Review the shopping list', text: 'Your food and water meet the goal. There are other supplies to review.' };
  return { action: 'stock', label: 'Review my stockpile', text: 'Your recorded food and water meet the current goal.' };
}

function renderOverview(ctx) {
  const { settings } = ctx.state;
  const { water, food, joint, horizon } = ctx.projection;
  const knowsWater = water.coveredDays != null;
  const knowsMeals = food.coveredDays != null;
  const action = nextAction(ctx);
  return `<section class="card plan-hero" aria-labelledby="plan-coverage">
    <div class="water-summary">
      ${settings.people ? `<div class="summary-label">${icon('droplet')} Drinking water</div>` : ''}
      <h1 class="coverage-figure" id="plan-coverage">${e(!settings.people ? 'Plan your stockpile' : knowsWater ? coverageHeadline('Your water', water.coveredDays, true) : 'How much water do you have?')}</h1>
      <p>${!settings.people ? 'Choose who to plan for and how long supplies should last.' : knowsWater ? `${fmtWater(water.stored)} stored` : 'Record what you have to see how long it lasts.'}</p>
    </div>
    ${settings.people ? `<div class="plan-coverage-pills">
      <span class="status">${icon('plan')} ${e(knowsMeals ? coverageHeadline('Meals', food.coveredDays, true) : 'Meals to plan')}</span>
      ${joint?.coveredDays == null ? '' : `<span class="status">${e(dayCount(joint.coveredDays))} food and water${joint.limiting.length > 1 ? ' · tie' : ''}</span>`}
    </div>` : ''}
    ${horizon && (water.coveredDays === horizon || food.coveredDays === horizon) ? `<p class="muted">Forecast covers the next ${e(dayCount(horizon))}.</p>` : ''}
    ${settings.people && action ? `<div class="plan-next">
      ${knowsWater && action.text ? `<p>${e(action.text)}</p>` : ''}
      <div class="row-actions">${button(action.action, action.label, 'primary', `id="plan-next-action"${action.productId ? ` data-product="${e(action.productId)}"` : ''}`)}
      ${!knowsWater ? button('mark-water-zero', 'I have none', 'secondary') : ''}</div>
    </div>` : ''}
  </section>`;
}

function goalPreview(state, people, goalDays) {
  const settings = { ...state.settings, people, goalDays, path: state.settings.path || 'build' };
  if (people === state.settings.people) return { ...state, settings };
  settings.diners = householdDiners(settings);
  return { ...state, settings, meals: state.meals.map(meal => validateMeal(meal, settings, state.products)) };
}

function planningModel(ctx, state, budgetCache) {
  const model = shopping(state, { today: ctx.today, includeEffects: false });
  const { people } = state.settings;
  const horizon = Math.max(defaultMaximumDays, ctx.state.settings.goalDays);
  if (budgetCache?.has(people)) return { ...model, budgetCoverage: budgetCache.get(people) };
  const coverage = budgetCoverage(state, { today: ctx.today, horizon });
  budgetCache?.set(people, coverage);
  return { ...model, budgetCoverage: coverage };
}

function renderCost(model) {
  const partial = model.pricedCount > 0 && (model.unknownCount > 0 || model.uncheckedCount > 0);
  const price = !model.rows.length || model.pricedCount > 0
    ? formatMoney(model.pricedSubtotal) : model.unknownCount > 0 ? 'Check prices' : 'Check cupboard';
  return `<span>${partial ? 'Known cost' : 'Estimated total'}</span> <strong>${e(price)}</strong>`;
}

function renderEstimate(model, started) {
  const { water } = model.forecast;
  const cover = model.budgetCoverage;
  const hasUnchecked = model.uncheckedCount > 0;
  const hasUnpriced = model.unknownCount > 0;
  const hint = hasUnchecked && hasUnpriced ? 'Some cupboard quantities and prices need checking.'
    : hasUnchecked ? 'Some cupboard quantities need checking.'
      : hasUnpriced ? 'Add shelf prices in Shopping for a fuller estimate.'
        : model.pricedCount ? 'Based on your saved shelf prices.' : '';
  const scope = cover?.mode === 'joint' ? 'food and drinking water' : 'drinking water';
  const moreMayBeCovered = cover?.days > 0 && ['horizon', 'unpriced', 'search-limit'].includes(cover.limitedBy);
  const budgetText = cover?.days == null ? 'Record drinking water to get an estimate.'
    : `${moreMayBeCovered ? 'At least ' : ''}${dayCount(cover.days)} of ${scope}`;
  return `${started && hint ? `<p class="plan-estimate-note muted">${e(hint)}</p>` : ''}
    <dl class="plan-estimate">
      <div><dt>Drinking water target</dt><dd>${fmtWater(water.drinkingGoal)}</dd></div>
      ${started ? `<div><dt>${cover ? `Within ${e(formatMoney(cover.budgetPence))}` : 'Budget coverage'}</dt>
        <dd>${cover ? `<span data-budget-result>${e(budgetText)}</span>` : button('shopping', 'Set a budget', 'quiet')}</dd>
      </div>` : ''}
    </dl>
    ${started && cover?.days != null ? `<p class="plan-estimate-note muted">${e(cover.limitedBy === 'unpriced'
      ? 'Uses recorded stock and saved prices. Add missing prices to check farther.'
      : 'Uses recorded stock and saved prices.')}</p>` : started ? '' : '<p class="plan-estimate-note muted">The starting allowance is 3 L per person each day.</p>'}`;
}

function renderQuickGoals(ctx) {
  const { people, goalDays } = ctx.state.settings;
  const peopleValue = people || 1;
  const peopleMax = Math.max(8, peopleValue);
  const daysMax = Math.max(defaultMaximumDays, goalDays);
  const model = planningModel(ctx, goalPreview(ctx.state, peopleValue, goalDays));
  return `<form class="card plan-quick stack" data-quick-goals>
    <div class="section-head"><h2>${people ? 'Your goal' : 'Set your goal'}</h2>${people ? button('household', 'More options', 'quiet') : ''}</div>
    <div class="plan-ranges">
      ${rangeField({ name: 'quickPeople', label: 'People', value: peopleValue, min: 1, max: peopleMax, display: peopleCount(peopleValue), minLabel: '1', maxLabel: peopleMax })}
      <div class="plan-duration">
        ${rangeField({ name: 'quickDays', label: 'Days to stockpile for', value: goalDays, min: 1, max: daysMax, display: dayCount(goalDays), minLabel: '1 day', maxLabel: dayCount(daysMax) })}
        <div class="plan-duration-cost" data-plan-cost>${renderCost(model)}</div>
      </div>
    </div>
    <div data-plan-estimate>${renderEstimate(model, Boolean(people))}</div>
    <p class="sr-only" data-goal-status role="status"></p>
    ${people ? '' : `<div class="plan-start-actions">
      <button type="submit" class="button primary">Start my plan</button>
      ${button('start-record', 'Record what I already have')}
    </div>`}
  </form>`;
}

function planSection(ctx, key, title, inner) {
  return `<details class="card plan-section" data-plan-section="${key}"${ctx.ui.openPlanSections?.[key] ? ' open' : ''}>
    <summary>${e(title)}</summary><div class="plan-detail-body stack">${inner}</div>
  </details>`;
}

function renderSetup(ctx) {
  const settings = ctx.state.settings;
  return planSection(ctx, 'household', 'Household settings', `
    ${settings.nation ? `<p class="muted">${e(nations[settings.nation])}</p>` : ''}
    <div class="plan-toolbar">${button('household', 'Edit household')}${button('starter', 'Stockpile targets')}${button('print', 'Print or save A4')}</div>
    ${renderManualNeeds(settings)}${settings.path === 'build' ? renderStarterSummary(ctx) : ''}
  `);
}

function renderStarterSummary(ctx) {
  const { products, settings } = ctx.state;
  const targetItems = products.filter(product => product.id !== 'water' && !settings.hiddenCategories?.includes(product.category) && (product.target > 0 || product.dailyRate > 0));
  const toCheck = ctx.projection.gaps.filter(gap => gap.slot === 'stockpile').map(gap => gap.productId);
  const unquantified = products.some(product => product.id === 'nappies' && !settings.hiddenCategories?.includes(product.category) && !product.target && !product.dailyRate && settings.manualNeeds?.infant?.enabled);
  if (!targetItems.length && !unquantified) return '';
  return `<details><summary>Starter supplies${toCheck.length ? ` · ${e(toCheck.length)} to review` : ''}</summary>
    <ul class="compact-list">${targetItems.map(product => `<li><strong>${e(product.name)}</strong> · ${amount(product.dailyRate || product.target, product.unit)}${product.dailyRate ? ' a day' : ''}<p class="muted">${e(product.targetSource || 'Household target')}</p></li>`).join('')}${unquantified ? '<li><strong>Nappies</strong> · Still to plan</li>' : ''}</ul>
  </details>`;
}

function renderManualNeeds(settings) {
  const needs = Object.entries(manualNeeds).filter(([key]) => settings.manualNeeds?.[key]?.enabled);
  if (!needs.length) return '';
  return `<ul class="compact-list">${needs.map(([key, name]) => {
    const entry = settings.manualNeeds[key];
    return `<li><strong>${e(name)}</strong> <span class="status">${entry.complete ? 'Household plan recorded' : 'Still to plan'}</span>${entry.note ? `<p>${e(entry.note)}</p>` : ''}</li>`;
  }).join('')}</ul>`;
}

function renderMeals(ctx) {
  const { meals, settings } = ctx.state;
  const scheduled = meals.filter(meal => meal.day <= (settings.cycleDays ?? 1));
  const firstCycle = ctx.projection.days?.slice(0, settings.cycleDays ?? 1) ?? [];
  const activeRestrictions = Object.keys(restrictions).filter(key => settings.restrictions?.[key]);
  return planSection(ctx, 'meals', 'Meals and cooking', `
    <div class="section-head"><div><h2 id="plan-meals">What we’ll eat</h2><p class="muted">${scheduled.length ? (settings.cycleDays ?? 1) === 1 ? 'Repeats each day' : `Repeats every ${e(dayCount(settings.cycleDays))}` : 'Add familiar meals when you’re ready.'}</p></div>${button('edit-meal', scheduled.length ? 'Add meal' : 'Plan a meal', 'primary')}</div>
    ${scheduled.length ? `<div class="stack meal-details">${firstCycle.map(day => renderMealDay(day, scheduled, ctx.state.products)).join('')}</div>` : `<div class="empty"><p>Meals stay unplanned until you choose them. You can use the stockpile on its own.</p></div>`}
    <div class="plan-toolbar">${button('scenario', 'What’s unavailable?')}${button('meal-preferences', 'Meal preferences')}</div>
    ${activeRestrictions.length ? `<p class="status">${e(activeRestrictions.map(key => restrictions[key][0]).join(' · '))}</p>` : ''}
  `);
}

function renderMealDay(day, scheduled, products) {
  const heading = day.cycleDay === 1 ? 'Day 1' : `Day ${day.cycleDay}`;
  return `<section class="meal-day" aria-label="${e(heading)}"><h3>${e(heading)} <span class="muted">${e(formatDate(day.date))}</span></h3>
    <ul class="compact-list">${slots.map(slot => {
      const configured = scheduled.filter(meal => meal.slot === slot && meal.day === day.cycleDay);
      const slotResult = day.slots?.find(item => item.slot === slot);
      return `<li><div class="meal-slot"><strong>${title(slot)}</strong>
        ${configured.length ? '' : button('edit-meal', `Plan ${slot}`, 'quiet', `data-day="${day.cycleDay}" data-slot="${slot}"`)}</div>
        ${configured.map(meal => {
          const result = day.meals?.find(item => item.meal.id === meal.id);
          const ingredients = meal.ingredients.map(ingredient => {
            const product = products.find(item => item.id === ingredient.productId);
            if (!product) return '';
            const quantity = Math.ceil(ingredient.quantity * meal.portions / (meal.yield ?? meal.portions));
            const missing = result?.missing?.find(row => row.productId === product.id);
            return `<li>${e(product.name)} · ${amount(quantity, product.unit)}${missing ? ` <span class="status">${missing.unchecked ? 'Cupboard not checked' : `${amount(missing.quantity, product.unit)} missing`}</span>` : ''} ${button('record-ingredient', 'Record', 'quiet', `data-product="${e(product.id)}" aria-label="Record ${e(product.name)}"`)}</li>`;
          }).join('');
          return `<div class="meal-card"><div><p>${e(meal.name)} <span class="muted">· ${e(meal.portions)} ${meal.portions === 1 ? 'portion' : 'portions'}</span></p><p class="muted">${e(methodSummary(meal))}</p>${result?.reason ? `<p class="status">${e(result.reason)}</p>` : ''}<details><summary>Ingredients</summary><ul>${ingredients}</ul></details></div>${button('edit-meal', 'Edit', 'quiet', `data-id="${e(meal.id)}" aria-label="Edit ${e(meal.name)}"`)}</div>`;
        }).join('')}
        ${configured.length && slotResult?.issue && !day.meals?.some(result => result.meal.slot === slot && result.reason === slotResult.issue) ? `<p class="status">${e(slotResult.issue)}</p>` : ''}
      </li>`;
    }).join('')}</ul></section>`;
}

function guidanceFor(nation) {
  return guidance.filter(source => !nation || source.nations.includes(nation));
}

function renderCalculations(ctx) {
  const { water, food, joint, horizon } = ctx.projection;
  const { settings } = ctx.state;
  const drinkGoal = water.drinkingGoal ?? water.goal;
  const confirmedWater = water.known !== false && water.coveredDays != null;
  const usedGuidance = guidanceFor(settings.nation).filter(source => ['be-ready', 'date-labels', 'allergens', ...Object.keys(nations)].includes(source.id));
  return planSection(ctx, 'calcs', 'How we worked this out', `
    <dl class="plan-calculations">
      <div><dt>People covered</dt><dd>${settings.people ? e(peopleCount(settings.people)) : 'Household size still to plan'}. Infant feeding and other private needs use the household’s separate plan.</dd></div>
      <div><dt>Drinking water</dt><dd>${settings.people ? `${e(peopleCount(settings.people))} × ${e(dayCount(settings.goalDays))} × ${fmtWater(settings.waterPerPerson)} per person a day = <strong>${fmtWater(drinkGoal)}</strong>. ${settings.waterPerPerson === 3000 ? 'UK Government Be Ready planning allowance.' : 'Household planning allowance.'}` : 'The goal uses 3 litres per person per day. Enter the household size to see the target.'}</dd></div>
      <div><dt>Stored drinking water</dt><dd>${confirmedWater ? `${fmtWater(water.stored)} recorded · ${fmtWater(water.drinkingGap ?? Math.max(0, drinkGoal - water.stored))} to add for drinking` : 'Cupboard count unknown.'}</dd></div>
      <div><dt>Meal preparation</dt><dd>${fmtWater(water.preparationGoal)} over the goal period. ${settings.restrictions?.noPrepWater ? 'Preparation water is unavailable in the current scenario.' : settings.sharedWater ? 'Drawn from the same store as drinking water.' : `${fmtWater(settings.preparationWater)} allocated from a separate supply.`}</dd></div>
      <div><dt>Other uses</dt><dd>${fmtWater(water.otherGoal)} over the goal period${settings.otherWaterPerDay ? ` (${fmtWater(settings.otherWaterPerDay)} a day)` : ''} from the drinking-water store.</dd></div>
      ${confirmedWater ? `<div><dt>Remaining water</dt><dd>${fmtWater(joint?.coveredDays != null && settings.sharedWater ? joint.remaining : water.remaining)} after the ${settings.sharedWater && joint?.coveredDays != null ? 'joint' : 'drinking'} forecast.</dd></div>` : ''}
      <div><dt>Food coverage</dt><dd>Available batches are assigned to each planned meal and portion in order. The figure counts consecutive complete days for everyone, up to the ${e(dayCount(horizon ?? settings.goalDays))} forecast. ${e(food.firstIssue ?? '')}</dd></div>
    </dl>
    ${usedGuidance.length ? `<ul class="compact-list">${usedGuidance.map(source => `<li>${link(source.url, source.title)}<p class="muted">${e(source.publisher)} · Reviewed ${e(formatDate(source.reviewedOn))}</p><p>${e(source.summary)}</p></li>`).join('')}</ul>` : ''}
  `);
}

export function renderPlan(ctx) {
  const started = ctx.state.settings.people > 0;
  return `<div class="stack plan-screen">
    <div data-plan-overview>${renderOverview(ctx)}</div>
    ${renderQuickGoals(ctx)}
    ${started ? renderMeals(ctx) : ''}
    ${renderSetup(ctx)}${renderCalculations(ctx)}
  </div>`;
}

function textField(label, name, value, attributes = '') {
  return `<label><span>${e(label)}</span><input name="${e(name)}" value="${e(value ?? '')}" ${attributes}></label>`;
}

function option(value, label, current) {
  return `<option value="${e(value)}"${selected(value === current)}>${e(label)}</option>`;
}

function check(label, name, value, description = '', attributes = '') {
  return `<label class="check-row"><input type="checkbox" name="${e(name)}"${checked(value)} ${attributes}><span>${e(label)}${description ? `<small>${e(description)}</small>` : ''}</span></label>`;
}

function fieldset(label, inner) {
  return `<fieldset><legend>${e(label)}</legend>${inner}</fieldset>`;
}

function dialogActions(label, buttonText = '') {
  return `<div class="dialog-actions">${buttonText}<button type="submit" class="button primary">${e(label)}</button></div>`;
}

function suggestSixMonths(today) {
  const [year, month, day] = today.split('-').map(Number);
  const last = new Date(Date.UTC(year, month + 6, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + 5, Math.min(day, last))).toISOString().slice(0, 10);
}

function showHousehold(ctx, path = ctx.state.settings.path || 'build') {
  const { settings } = ctx.state;
  const starter = !settings.path;
  const reviewSuggestion = suggestSixMonths(ctx.today);
  ctx.showDialog(starter ? 'Set up your household' : 'Edit household', `<form class="stack" data-household>
    ${rangeField({ name: 'householdPeople', label: 'People covered', value: settings.people || 1, min: 1, max: 50, display: peopleCount(settings.people || 1) })}
    <div class="field-grid">
      <label><span>UK nation <small>(optional)</small></span><select name="nation">${option('', 'Choose a nation', settings.nation)}${Object.entries(nations).map(([key, name]) => option(key, name, settings.nation)).join('')}</select></label>
      <label><span>How to start</span><select name="path">${option('build', 'Build a stockpile', path)}${option('record', 'Record what I already have', path)}</select></label>
    </div>
    <p class="muted">Choose who uses the general drinking-water baseline. Make a separate household plan for infant feeding and other individual needs.</p>
    <details><summary>Water allowances and supplies</summary><div class="stack">
      <div class="field-grid">
        ${textField('Drinking water per person a day (litres)', 'waterPerPerson', settings.waterPerPerson / 1000, 'type="number" min="0.001" max="30" step="0.001" inputmode="decimal" required')}
        ${textField('Other water from the same store per day (litres)', 'otherWaterPerDay', (settings.otherWaterPerDay ?? 0) / 1000, 'type="number" min="0" max="200" step="0.001" inputmode="decimal" required')}
      </div>
      ${check('Draw preparation water from the drinking-water store', 'sharedWater', settings.sharedWater, 'Use stored drinking-quality water if the household chooses to prepare meals with it.')}
      ${textField('Separate preparation water available (litres)', 'preparationWater', (settings.preparationWater ?? 0) / 1000, 'type="number" min="0" max="100000" step="0.001" inputmode="decimal" required')}
      <p class="muted">3 litres per person per day is the starting storage allowance. Cooking, rinsing and other uses are counted separately.</p>
    </div></details>
    <details><summary>Working appliances</summary>${fieldset('Confirm which appliances work', Object.entries(appliances).filter(([key]) => key !== 'none').map(([key, label]) => check(label, `appliance-${key}`, settings.appliances?.[key])).join(''))}</details>
    <details><summary>Private household checklist</summary><div class="stack">
      <p class="muted">Use your household’s usual guidance for feeding, medicines and clinical needs. These notes stay on this device.</p>
      ${Object.entries(manualNeeds).map(([key, name]) => fieldset(name, `
        ${check(`Include ${name.toLowerCase()}`, `include-${key}`, settings.manualNeeds?.[key]?.enabled)}
        ${textField(`${name} note`, `note-${key}`, settings.manualNeeds?.[key]?.note, 'maxlength="250"')}
        ${check('Our plan is ready', `complete-${key}`, settings.manualNeeds?.[key]?.complete)}`)).join('')}
    </div></details>
    <details><summary>Review date</summary><div class="stack">
      ${textField('Your next kit review', 'reviewDate', settings.reviewDate, 'type="date"')}
      <p class="muted">Be Ready suggests a six-month kit review.</p>
      ${button('review-date', `Set ${formatDate(reviewSuggestion)}`, 'quiet')}
    </div></details>
    ${dialogActions(starter ? 'Save household plan' : 'Save changes')}
  </form>`, content => {
    const form = content.querySelector('form');
    const shared = form.elements.sharedWater;
    const separate = form.elements.preparationWater;
    const people = form.elements.householdPeople;
    people.addEventListener('input', () => showRangeValue(people, peopleCount(people.valueAsNumber)));
    const syncWater = () => { separate.disabled = shared.checked; };
    shared.addEventListener('change', syncWater);
    syncWater();
    content.querySelector('[data-plan="review-date"]').addEventListener('click', () => { form.elements.reviewDate.value = reviewSuggestion; });
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(form);
      const nextSettings = {
        ...settings,
        people: Number(data.get('householdPeople')),
        nation: data.get('nation'),
        path: data.get('path'),
        waterPerPerson: Math.round(Number(data.get('waterPerPerson')) * 1000),
        otherWaterPerDay: Math.round(Number(data.get('otherWaterPerDay')) * 1000),
        sharedWater: data.has('sharedWater'),
        preparationWater: Math.round(Number(separate.value) * 1000),
        appliances: Object.fromEntries(Object.keys(appliances).filter(key => key !== 'none').map(key => [key, data.has(`appliance-${key}`)])),
        manualNeeds: Object.fromEntries(Object.keys(manualNeeds).map(key => [key, {
          enabled: data.has(`include-${key}`),
          note: String(data.get(`note-${key}`)).trim(),
          complete: data.has(`complete-${key}`),
        }])),
        reviewDate: data.get('reviewDate'),
      };
      nextSettings.diners = householdDiners(nextSettings);
      if (!ctx.commit(draft => {
        draft.settings = nextSettings;
        draft.meals = draft.meals.map(meal => validateMeal(meal, nextSettings, draft.products));
      })) return;
      ctx.closeDialog();
      if (starter && nextSettings.path === 'record') quickAdd(ctx, true);
      ctx.toast('Household saved');
    });
  });
}

function categoryName(category) {
  return catalogueCategories.find(item => item.id === category)?.name ?? category.replace(/[-_]/g, ' ').replace(/^./, letter => letter.toUpperCase());
}

function showStarter(ctx) {
  const { products, settings } = ctx.state;
  const categories = [...new Set(products.map(product => product.category).filter(Boolean))];
  const targetProducts = products.filter(product => product.id !== 'water' && !['stove', 'generator', 'petrol', 'manual'].includes(product.kind));
  ctx.showDialog('Stockpile targets', `<form class="stack">
    <p>Choose the categories to plan for. Enter a fixed amount or a usual daily amount for each item. Leave a quantity blank if it needs planning.</p>
    ${fieldset('Show categories', categories.map(category => check(categoryName(category), 'categories', !settings.hiddenCategories?.includes(category), '', `value="${e(category)}"`)).join(''))}
    <div class="stack">${categories.filter(category => targetProducts.some(product => product.category === category)).map(category => `<details ${targetProducts.some(item => item.category === category && item.target > 0) ? 'open' : ''}><summary>${e(categoryName(category))}</summary>
      <div class="stack">${targetProducts.filter(product => product.category === category).map(product => {
        const unit = product.unit === 'ml' ? 'ml' : product.unit === 'g' ? 'g' : 'items';
        const currentType = product.dailyRate > 0 ? 'rate' : 'fixed';
        const currentValue = product.dailyRate || product.target;
        return `<div class="target-row">
          <div><strong>${e(product.name)}</strong><p class="muted">${e(product.targetSource || 'Still to plan')}${product.basis ? ` · ${e(product.basis)} weight` : ''}</p></div>
          <div class="field-grid"><label><span>Target type for ${e(product.name)}</span><select name="type-${e(product.id)}">${option('fixed', 'Fixed amount', currentType)}${option('rate', 'Daily use', currentType)}</select></label>
          ${textField(`${product.name} amount (${unit})`, `target-${product.id}`, currentValue > 0 ? currentValue : '', 'type="number" min="0" max="10000000" step="1" inputmode="numeric"')}</div>
        </div>`;
      }).join('')}</div></details>`).join('')}</div>
    <p class="muted">The drinking-water target is set in Edit household. Meal ingredients use the selected portions.</p>
    ${dialogActions('Save targets')}
  </form>`, content => {
    content.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      if (!ctx.commit(draft => {
        draft.settings.hiddenCategories = categories.filter(category => !data.getAll('categories').includes(category));
        draft.products = draft.products.map(product => {
          if (product.id === 'water') return product;
          const raw = data.get(`target-${product.id}`);
          if (raw == null) return product;
          const daily = data.get(`type-${product.id}`) === 'rate';
          const value = raw === '' ? 0 : Number(raw);
          if ((daily ? product.dailyRate || 0 : product.target || 0) === value && !(daily ? product.target : product.dailyRate)) return product;
          return { ...product, target: daily ? 0 : value, dailyRate: daily ? value : 0, targetSource: 'Household' };
        });
      })) return;
      ctx.closeDialog();
      ctx.toast('Targets saved');
    });
  });
}

function dietOptions(value, inherit = false) {
  return `${inherit ? option('', 'Use household default', value) : ''}${Object.entries(diets).map(([key, label]) => option(key, label, value)).join('')}`;
}

function showMealPreferences(ctx) {
  const settings = ctx.state.settings;
  const diners = householdDiners(settings);
  ctx.showDialog('Meal preferences', `<form class="stack">
    ${fieldset('Cuisines to put first', `<p class="muted">Suggestions are optional. Dietary needs and pack checks always apply.</p>${cuisines.map(({ id, name }) => check(name, 'cuisine', settings.cuisines?.includes(id), '', `value="${e(id)}"`)).join('')}`)}
    ${fieldset('Household defaults', `
      <div class="field-grid">
        <label><span>Dietary requirement</span><select name="diet">${dietOptions(settings.diet || 'unrestricted')}</select></label>
        ${textField('Meal cycle length (days)', 'cycleDays', settings.cycleDays || 1, 'type="number" min="1" max="14" step="1" inputmode="numeric" required')}
        ${textField('Avoided ingredients', 'avoided', formatList(settings.avoided), 'maxlength="250" placeholder="Separate with commas"')}
        ${textField('Allergens', 'allergies', formatList(settings.allergies), 'maxlength="250" placeholder="Separate with commas"')}
      </div>
      <p class="muted">Avoided ingredients and allergens add to each diner’s individual requirements. Check labels for every product used.</p>`)}
    <details><summary>Different requirements for each diner</summary><div class="stack">
      ${diners.map((diner, index) => fieldset(`Diner ${index + 1}`, `<div class="field-grid">
        <label><span>Diner ${index + 1} dietary requirement</span><select name="diet-${e(diner.id)}">${dietOptions(diner.diet || '', true)}</select></label>
        ${textField(`Diner ${index + 1} avoided ingredients`, `avoided-${diner.id}`, formatList(diner.avoided), 'maxlength="250"')}
        ${textField(`Diner ${index + 1} allergens`, `allergies-${diner.id}`, formatList(diner.allergies), 'maxlength="250"')}
      </div>`)).join('')}
    </div></details>
    ${dialogActions('Save meal preferences')}
  </form>`, content => {
    content.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const next = {
        ...settings,
        cuisines: data.getAll('cuisine'),
        diet: data.get('diet'),
        avoided: toList(data.get('avoided')),
        allergies: toList(data.get('allergies')),
        cycleDays: Number(data.get('cycleDays')),
        diners: diners.map(diner => ({
          id: diner.id,
          diet: data.get(`diet-${diner.id}`),
          avoided: toList(data.get(`avoided-${diner.id}`)),
          allergies: toList(data.get(`allergies-${diner.id}`)),
        })),
      };
      if (!ctx.commit(draft => {
        draft.settings = next;
        draft.meals = draft.meals.map(meal => validateMeal(meal, next, draft.products));
      })) return;
      ctx.closeDialog();
      ctx.toast('Meal preferences saved');
    });
  });
}

const aliases = {
  milk: ['dairy', 'ghee', 'milk', 'yoghurt', 'yogurt', 'cheese', 'whey', 'butter', 'casein', 'lactose'],
  gluten: ['gluten', 'wheat', 'barley', 'rye', 'oats', 'spelt'],
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts'],
  nut: ['nut', 'nuts', 'walnut', 'walnuts', 'almond', 'almonds', 'cashew', 'cashews', 'pistachio', 'pistachios', 'hazelnut', 'hazelnuts', 'pecan', 'pecans', 'macadamia'],
  soya: ['soy', 'soya', 'tofu', 'edamame'],
  egg: ['egg', 'eggs'],
  sesame: ['sesame', 'tahini'],
  fish: ['fish', 'tuna', 'salmon', 'sardine', 'sardines', 'anchovy', 'anchovies', 'mackerel'],
};

const words = value => String(value ?? '').normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

function matchesAvoidance(name, avoid) {
  const normalized = words(avoid);
  if (!normalized) return false;
  const options = Object.values(aliases).find(group => group.includes(normalized)) ?? [normalized];
  return options.some(term => ` ${words(name)} `.includes(` ${term} `));
}

function profilesFor(meal, settings) {
  const diners = householdDiners(settings);
  const assigned = meal.diners?.length ? meal.diners : diners.map(diner => diner.id);
  return diners.flatMap((diner, index) => assigned.includes(diner.id) ? [{
    id: diner.id,
    number: index + 1,
    diet: diner.diet || settings.diet || 'unrestricted',
    avoided: [...new Set([...(settings.avoided ?? []), ...(diner.avoided ?? [])])],
    allergies: [...new Set([...(settings.allergies ?? []), ...(diner.allergies ?? [])])],
  }] : []);
}

function fingerprint(meal, settings) {
  return JSON.stringify(profilesFor(meal, settings).map(({ id, diet, avoided, allergies }) => [id, diet, avoided, allergies]));
}

function mealIssues(meal, settings, products, verifyPack = true) {
  const issues = [];
  const recipeIngredients = meal.ingredients.map(({ productId }) => products.find(item => item.id === productId)?.name).filter(Boolean);
  const ingredientNames = [...recipeIngredients, ...(meal.allergens ?? [])];
  const knownIngredients = new Set(meal.ingredients.map(ingredient => ingredient.productId));
  const recipeDiet = knownIngredients.has('tuna') ? 0 : knownIngredients.has('ghee') ? 1 : 2;
  const declaredDiet = Math.min(recipeDiet, dietRank[meal.diet] ?? 0);
  const includesMilk = knownIngredients.has('ghee') || meal.allergens?.some(allergen => aliases.milk.includes(words(allergen)));
  for (const profile of profilesFor(meal, settings)) {
    const prefix = `Diner ${profile.number}`;
    const unsafe = [...new Set([...profile.avoided, ...profile.allergies])].find(avoid => ingredientNames.some(name => matchesAvoidance(name, avoid)));
    if (unsafe) {
      issues.push(`${prefix} avoids ${unsafe}. Choose another meal or ingredient.`);
      continue;
    }
    if (declaredDiet < (dietRank[profile.diet] ?? 0) || profile.diet === 'vegan' && includesMilk) {
      issues.push(`${prefix} needs a ${diets[profile.diet].toLowerCase()} meal.`);
      continue;
    }
    const needsPackCheck = profile.allergies.length || profile.avoided.length || (dietRank[profile.diet] ?? 0) > 0;
    if (verifyPack && needsPackCheck && (!meal.packChecked || meal.checkedConstraints !== fingerprint(meal, settings))) issues.push(`Check pack label for ${prefix.toLowerCase()}.`);
  }
  return [...new Set(issues)];
}

function validateMeal(meal, settings, products) {
  const issues = mealIssues(meal, settings, products);
  if (!meal.method?.appliance || meal.method.water == null || meal.method.refrigeration == null) issues.push('Confirm the appliance, added water and refrigeration requirements.');
  return { ...meal, issues };
}

function sortTemplates(options, settings) {
  const preferred = new Set(settings.cuisines ?? []);
  const rank = template => template.cuisines?.some(key => preferred.has(key)) ? 1 : 0;
  const noCook = template => template.method.appliance === 'none' ? 1 : 0;
  return [...options].sort((a, b) => rank(b) - rank(a) || noCook(b) - noCook(a) || a.name.localeCompare(b.name, 'en-GB'));
}

function fromTemplate(template, fields) {
  const { id, portions, ...recipe } = template;
  return {
    ...recipe,
    ...fields,
    templateId: id,
    yield: portions,
    ingredients: structuredClone(template.ingredients),
    method: { ...template.method },
    alternatives: structuredClone(template.alternatives ?? []),
    confirmed: false,
    packChecked: false,
    issues: [],
  };
}

function methodFields(prefix, method = {}, description = '') {
  const methods = Object.entries(appliances).filter(([key]) => key !== 'fridge');
  return `<div class="field-grid">
    <label><span>${e(description)} method</span><select name="${prefix}-appliance">${option('', 'Choose preparation', method.appliance || '')}${methods.map(([key, label]) => option(key, label, method.appliance)).join('')}</select></label>
    ${textField(`${description} added water (ml)`, `${prefix}-water`, method.water ?? '', 'type="number" min="0" max="100000" step="1" inputmode="numeric"')}
    <label><span>${e(description)} refrigeration</span><select name="${prefix}-fridge">${option('', 'Check requirements', method.refrigeration == null ? '' : String(method.refrigeration))}${option('false', 'No refrigeration', String(method.refrigeration))}${option('true', 'Refrigeration required', String(method.refrigeration))}</select></label>
  </div>`;
}

function readMethod(form, prefix) {
  const field = suffix => form.elements[`${prefix}-${suffix}`].value;
  return {
    appliance: field('appliance'),
    water: field('water') === '' ? null : Number(field('water')),
    refrigeration: field('fridge') === '' ? null : field('fridge') === 'true',
  };
}

function ingredientField(products, ingredient = {}, index) {
  const { productId = '', quantity = '', name = '', unit = 'g', basis = 'net' } = ingredient;
  return `<div class="ingredient-row" data-ingredient>
    <div class="field-grid">
      <label><span>Ingredient ${index + 1}</span><select name="product" data-product-choice>
        ${option('', 'Choose an ingredient', productId)}
        ${products.map(product => option(product.id, `${product.name}${product.basis ? ` (${product.basis})` : ''}`, productId)).join('')}
        ${option('new', 'Add a new ingredient', productId)}
      </select></label>
      <label><span data-ingredient-unit>Amount</span><input type="number" min="1" max="10000000" step="1" name="ingredient-quantity" value="${e(quantity)}" inputmode="numeric" aria-label="Ingredient ${index + 1} amount"></label>
    </div>
    <div data-new-ingredient class="field-grid"${productId === 'new' ? '' : ' hidden'}>
      ${textField('New ingredient name', 'ingredient-name', name, 'maxlength="80"')}
      <label><span>Unit</span><select name="ingredient-unit">${option('g', 'Grams', unit)}${option('ml', 'Millilitres', unit)}${option('count', 'Count', unit)}</select></label>
      <label><span>Weight shown on packaging</span><select name="ingredient-basis">${option('net', 'Net', basis)}${option('drained', 'Drained', basis)}</select></label>
    </div>
    <button type="button" class="button quiet" data-remove-ingredient>Remove ingredient ${index + 1}</button>
  </div>`;
}

function syncIngredient(row, products) {
  const selectedProduct = row.querySelector('[name="product"]').value;
  row.querySelector('[data-new-ingredient]').hidden = selectedProduct !== 'new';
  const unit = selectedProduct === 'new' ? row.querySelector('[name="ingredient-unit"]').value : products.find(product => product.id === selectedProduct)?.unit;
  row.querySelector('[data-ingredient-unit]').textContent = unit ? `Amount (${unit === 'count' ? 'count' : unit})` : 'Amount';
}

function collectIngredients(container, existingProducts) {
  const products = [];
  const ingredients = [];
  for (const row of container.querySelectorAll('[data-ingredient]')) {
    const raw = key => row.querySelector(`[name="${key}"]`).value;
    const id = raw('product');
    const quantity = Number(raw('ingredient-quantity'));
    if (!id && !quantity) continue;
    if (!id || !Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Choose an ingredient and enter a positive amount.');
    let product = existingProducts.find(item => item.id === id);
    if (id === 'new') {
      const name = raw('ingredient-name').trim();
      const unit = raw('ingredient-unit');
      const basis = unit === 'g' ? raw('ingredient-basis') : 'net';
      if (!name) throw new Error('Enter a name for your new ingredient.');
      product = [...existingProducts, ...products].find(item => words(item.name) === words(name) && item.unit === unit && (item.basis ?? 'net') === basis);
      if (!product) {
        product = { id: uuid(), name, category: 'food', unit, basis };
        products.push(product);
      }
    }
    if (!product) throw new Error('This ingredient could not be found.');
    ingredients.push({ productId: product.id, quantity, unit: product.unit, basis: product.basis ?? 'net' });
  }
  if (!ingredients.length) throw new Error('Add at least one ingredient.');
  return { products, ingredients };
}

function editorFields(meal, products, instruction = '') {
  const current = meal.method ?? {};
  const ingredientRows = meal.ingredients.length ? meal.ingredients : [{}];
  const alt = meal.alternatives?.[0]?.method ?? meal.alternatives?.[0] ?? {};
  return `<div class="stack">
    ${meal.notes ? `<p class="muted">${e(meal.notes)}</p>` : ''}
    ${textField('Meal name', 'mealName', meal.name, 'maxlength="100" required')}
    <div class="field-grid">
      ${textField('Portions for the diners selected', 'portions', meal.portions, 'type="number" min="1" max="120" step="1" inputmode="numeric" required')}
      ${textField('Portions these ingredient and water amounts make', 'recipeYield', meal.yield ?? meal.portions, 'type="number" min="1" max="120" step="1" inputmode="numeric" required')}
    </div>
    <details open><summary>Ingredients</summary>
      <p class="muted">Enter the total amounts for the recipe portions. Keep net and drained weights consistent with packs.</p>
      <div class="stack" data-ingredient-list>${ingredientRows.map((item, index) => ingredientField(products, item, index)).join('')}</div>
      <button type="button" class="button secondary" data-add-ingredient>Add ingredient</button>
    </details>
    <details open><summary>Preparation</summary>
      ${methodFields('main', current, 'Selected')}
      <p class="muted">Include water for rinsing, soaking, rehydrating and cooking, even if drained afterwards. Enter 0 for no added water.</p>
    </details>
    <details${alt.appliance ? ' open' : ''}><summary>Alternative preparation</summary>
      <p class="muted">Add an alternative only when the recipe or pack supports it. The current plan uses the selected method above.</p>
      ${check('The recipe or pack supports a second method', 'alternate', Boolean(alt.appliance))}
      ${methodFields('alternate-method', alt, 'Alternative')}
    </details>
    <div class="field-grid">
      <label><span>Dietary suitability of this meal</span><select name="mealDiet">${dietOptions(meal.diet || 'unrestricted')}</select></label>
      ${textField('Known allergens or ingredients to flag', 'mealAllergens', formatList(meal.allergens), 'maxlength="250" placeholder="Separate with commas"')}
    </div>
    ${check('I checked the exact pack labels for these diners', 'packChecked', meal.packChecked && !instruction, 'Check ingredients, allergen statements and any instructions after opening.')}
    ${check('Confirm portions and preparation for this meal', 'mealConfirmed', meal.confirmed && !instruction)}
    ${instruction ? `<p class="status" role="status">${e(instruction)}</p>` : ''}
  </div>`;
}

function installMeal(meals, replacement, settings) {
  const all = householdDiners(settings).map(diner => diner.id);
  const assigned = replacement.diners.length ? replacement.diners : all;
  const retained = meals.flatMap(meal => {
    if (meal.id === replacement.id) return [];
    if (meal.day !== replacement.day || meal.slot !== replacement.slot) return [meal];
    const previous = meal.diners?.length ? meal.diners : all;
    const remaining = previous.filter(id => !assigned.includes(id));
    if (remaining.length === previous.length) return [meal];
    if (!remaining.length) return [];
    const reduced = { ...meal, diners: remaining, portions: Math.ceil(meal.portions * remaining.length / previous.length) };
    if (meal.packChecked && meal.checkedConstraints === fingerprint(meal, settings)) reduced.checkedConstraints = fingerprint(reduced, settings);
    return [reduced];
  });
  return [...retained, replacement];
}

function showMealEditor(ctx, id, preferredDay, preferredSlot) {
  const { meals, products, settings } = ctx.state;
  if (!settings.people) {
    showHousehold(ctx);
    return;
  }
  const existing = meals.find(meal => meal.id === id);
  const diners = householdDiners(settings);
  const productChoices = products.filter(item => item.category === 'food' || existing?.ingredients.some(ingredient => ingredient.productId === item.id));
  const day = existing?.day ?? preferredDay ?? 1;
  const dayMeals = meals.filter(meal => meal.day === day);
  const slot = existing?.slot ?? preferredSlot ?? slots.find(key => !dayMeals.some(meal => meal.slot === key)) ?? 'dinner';
  const taken = dayMeals.filter(meal => meal.slot === slot).flatMap(meal => meal.diners?.length ? meal.diners : diners.map(diner => diner.id));
  const free = diners.filter(diner => !taken.includes(diner.id)).map(diner => diner.id);
  const defaultDiners = free.length ? free : diners.map(diner => diner.id);
  const initialDiners = existing?.diners?.length ? existing.diners : existing ? diners.map(diner => diner.id) : defaultDiners;
  const original = existing ? structuredClone(existing) : {
    id: uuid(), day, slot, name: '', diners: initialDiners, portions: initialDiners.length,
    ingredients: [], method: {}, diet: 'unrestricted', allergens: [], confirmed: false, packChecked: false,
  };
  let recipe = original;
  let ingredientsSerial = recipe.ingredients.length || 1;
  ctx.showDialog(existing ? 'Edit meal' : 'Plan a meal', `<form class="stack">
    <div class="field-grid">
      <label><span>Day in the cycle</span><select name="day">${Array.from({ length: settings.cycleDays ?? 1 }, (_, index) => option(String(index + 1), `Day ${index + 1}`, String(day))).join('')}</select></label>
      <label><span>Meal</span><select name="slot">${slots.map(key => option(key, title(key), slot)).join('')}</select></label>
    </div>
    ${fieldset('Who will eat this meal?', diners.map((diner, index) => {
      const requirement = diner.diet || settings.diet;
      return check(`Diner ${index + 1}`, 'assigned', initialDiners.includes(diner.id), requirement && requirement !== 'unrestricted' ? diets[requirement] : '', `value="${e(diner.id)}"`);
    }).join(''))}
    <p class="muted">Saving assigns this meal to the selected diners for this slot. Add separate meals for diners who eat different amounts or dishes.</p>
    <label><span>Choose a starter meal or use your own</span><select name="template" data-template></select></label>
    <div data-meal-fields>${editorFields(recipe, productChoices)}</div>
    <p role="alert" class="error" data-plan-error hidden></p>
    ${dialogActions('Save meal', existing ? '<button type="button" class="button quiet" data-remove-meal>Remove meal</button>' : '')}
  </form>`, content => {
    const form = content.querySelector('form');
    const fields = content.querySelector('[data-meal-fields]');
    const selector = content.querySelector('[data-template]');
    const feedback = content.querySelector('[data-plan-error]');
    const assigned = () => new FormData(form).getAll('assigned');
    const renderOptions = () => {
      const current = selector.value || recipe.templateId || '';
      const scoped = sortTemplates(mealTemplates.filter(template => template.slot === form.elements.slot.value), settings);
      const profiles = { diners: assigned() };
      const eligible = scoped.filter(template => !mealIssues({ ...template, ...profiles }, settings, products, false).length);
      selector.innerHTML = [
        option('', 'My own meal', current),
        ...eligible.map(template => option(template.id, `${template.name} · ${appliances[template.method.appliance]}`, current)),
        ...scoped.filter(template => !eligible.includes(template)).map(template => option(template.id, `${template.name} · adjust for selected diners`, current)),
        ...(current && !scoped.some(template => template.id === current) ? [option(current, `${recipe.name} · selected`, current)] : []),
      ].join('');
    };
    renderOptions();
    fields.querySelectorAll('[data-ingredient]').forEach(row => syncIngredient(row, productChoices));
    selector.addEventListener('change', () => {
      const template = mealTemplates.find(item => item.id === selector.value);
      const next = { id: original.id, day: Number(form.elements.day.value), slot: form.elements.slot.value, diners: assigned(), portions: assigned().length || 1 };
      recipe = template ? fromTemplate(template, next) : { ...next, name: '', ingredients: [], method: {}, allergens: [], diet: 'unrestricted' };
      const issue = mealIssues(recipe, settings, products, false)[0];
      fields.innerHTML = editorFields(recipe, productChoices, issue);
      ingredientsSerial = recipe.ingredients.length || 1;
      fields.querySelectorAll('[data-ingredient]').forEach(row => syncIngredient(row, productChoices));
      feedback.hidden = true;
    });
    form.addEventListener('change', event => {
      const input = event.target;
      if (input.name === 'slot' || input.name === 'assigned') {
        renderOptions();
        form.elements.packChecked.checked = false;
        return;
      }
      const row = input.closest('[data-ingredient]');
      if (row) syncIngredient(row, productChoices);
      if (row || ['mealAllergens', 'mealDiet'].includes(input.name)) form.elements.packChecked.checked = false;
    });
    fields.addEventListener('click', event => {
      const control = event.target.closest('button');
      if (!control) return;
      if (control.hasAttribute('data-add-ingredient')) {
        const list = fields.querySelector('[data-ingredient-list]');
        list.insertAdjacentHTML('beforeend', ingredientField(productChoices, {}, ingredientsSerial++));
        list.lastElementChild.querySelector('select').focus();
      }
      if (control.hasAttribute('data-remove-ingredient')) {
        control.closest('[data-ingredient]').remove();
        fields.querySelector('[data-add-ingredient]').focus();
        form.elements.packChecked.checked = false;
      }
    });
    const remove = content.querySelector('[data-remove-meal]');
    remove?.addEventListener('click', () => {
      if (!ctx.commit(draft => { draft.meals = draft.meals.filter(meal => meal.id !== original.id); })) return;
      ctx.closeDialog();
      ctx.toast('Meal removed');
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      try {
        const chosen = assigned();
        if (!chosen.length) throw new Error('Choose at least one diner for this meal.');
        const { products: newProducts, ingredients } = collectIngredients(fields, products);
        const data = new FormData(form);
        const method = readMethod(form, 'main');
        const alternative = data.has('alternate') ? readMethod(form, 'alternate-method') : null;
        if (alternative && (!alternative.appliance || alternative.water == null || alternative.refrigeration == null)) throw new Error('Complete the alternative preparation details or untick the option.');
        const meal = {
          ...recipe,
          id: original.id,
          name: String(data.get('mealName')).trim(),
          day: Number(data.get('day')),
          slot: data.get('slot'),
          portions: Number(data.get('portions')),
          yield: Number(data.get('recipeYield')),
          diners: chosen,
          ingredients,
          method,
          alternatives: alternative ? [alternative] : [],
          diet: data.get('mealDiet'),
          allergens: toList(data.get('mealAllergens')),
          packChecked: data.has('packChecked'),
          confirmed: data.has('mealConfirmed'),
        };
        if (!meal.name) throw new Error('Enter a name for this meal.');
        meal.checkedConstraints = meal.packChecked ? fingerprint(meal, settings) : '';
        const stockProducts = [...products, ...newProducts];
        const updated = validateMeal(meal, settings, stockProducts);
        if (!ctx.commit(draft => {
          draft.products.push(...newProducts);
          draft.meals = installMeal(draft.meals, updated, settings).map(entry => validateMeal(entry, settings, stockProducts));
        })) return;
        ctx.closeDialog();
        ctx.toast(updated.issues[0] || (updated.confirmed ? 'Meal saved' : 'Meal saved for confirmation'));
      } catch (error) {
        feedback.textContent = error.message;
        feedback.hidden = false;
      }
    });
  });
}

function affectedMeals(current, preview, restrictions) {
  const byMeal = new Map();
  preview.days.slice(0, preview.goalDays).forEach((day, index) => {
    day.meals.forEach(result => {
      if (result.status !== 'unavailable' || byMeal.has(result.meal.id)) return;
      const before = current.days[index]?.meals.find(row => row.meal.id === result.meal.id);
      const changed = before?.status !== 'unavailable' || before.reason !== result.reason;
      if (changed || Object.values(restrictions).some(Boolean)) byMeal.set(result.meal.id, { ...result, day, index });
    });
  });
  return [...byMeal.values()];
}

function showScenario(ctx) {
  const settings = ctx.state.settings;
  let proposed = { ...(settings.restrictions ?? {}) };
  const replacements = new Map();
  const stateFor = () => ({ ...ctx.state, meals: ctx.state.meals.map(meal => replacements.get(meal.id) ?? meal), settings: { ...settings, restrictions: proposed } });
  const previewFor = state => forecast(state, { today: ctx.today });
  const before = ctx.projection;
  ctx.showDialog('What’s unavailable?', `<form class="stack">
    <p>Try one or more changes to see which meals still work with your supplies.</p>
    ${fieldset('Change cooking conditions', Object.entries(restrictions).map(([key, [name, description]]) => check(name, key, proposed[key], description)).join(''))}
    ${button('adjust-appliances', 'Edit working appliances', 'quiet')}
    <div data-scenario-preview class="stack"></div>
    ${dialogActions('Apply to my plan')}
  </form>`, content => {
    const form = content.querySelector('form');
    const previewPanel = content.querySelector('[data-scenario-preview]');
    let candidates = new Map();
    const candidateInfo = (entry, candidate) => {
      const state = stateFor();
      const method = candidate.method;
      const scaledMethod = { ...method, water: method.water == null ? null : Math.ceil(method.water * candidate.portions / (candidate.yield ?? candidate.portions)) };
      if (methodIssue(scaledMethod, settings, proposed)) return null;
      if (mealIssues(candidate, settings, state.products, false).length) return null;
      const packLabels = profilesFor(candidate, settings).some(profile => profile.allergies.length || profile.avoided.length || profile.diet !== 'unrestricted');
      const candidateNeedsConfirmation = !candidate.confirmed || packLabels && (!candidate.packChecked || candidate.checkedConstraints !== fingerprint(candidate, settings));
      const hypothetical = {
        ...candidate, confirmed: true, packChecked: true, checkedConstraints: fingerprint(candidate, settings), issues: [],
      };
      state.meals = state.meals.map(meal => meal.id === entry.meal.id ? hypothetical : meal);
      const result = previewFor(state).days[entry.index]?.meals.find(row => row.meal.id === candidate.id);
      if (!result || result.status === 'unavailable') return null;
      return { candidate: hypothetical, label: result.status === 'complete' ? 'Recorded ingredients cover this meal' : result.reason, candidateNeedsConfirmation };
    };
    const renderPreview = () => {
      const preview = previewFor(stateFor());
      candidates = new Map();
      const affected = affectedMeals(before, preview, proposed);
      const coverage = `<div aria-live="polite" class="card stack">
        <h3>Preview</h3>
        <p><strong>${e(coverageHeadline('Your water', preview.water.coveredDays, preview.water.known))}</strong> · ${fmtWater(settings.waterPerPerson)} per person a day</p>
        <p><strong>${e(coverageHeadline('Meals', preview.food.coveredDays, preview.food.known))}</strong>${before.food.coveredDays == null ? '' : ` · current plan ${e(dayCount(before.food.coveredDays))}`}</p>
        ${preview.joint.coveredDays == null ? '' : `<p>${e(dayCount(preview.joint.coveredDays))} of food and water coverage</p>`}
        <p>Water used for preparation over the goal period · ${fmtWater(preview.water.allocatedPreparation)}</p>
      </div>`;
      const reported = affected.length ? affected.map(entry => {
        const original = entry.meal;
        const methods = (original.alternatives ?? []).map(alternate => ({ ...original, method: alternate.method ?? alternate, alternatives: [original.method] }));
        const templates = sortTemplates(mealTemplates.filter(template => template.slot === original.slot && template.id !== original.templateId), settings).map(template => fromTemplate(template, {
          id: original.id, day: original.day, slot: original.slot, portions: original.portions, diners: original.diners,
        }));
        const available = [...methods, ...templates].flatMap(candidate => {
          const info = candidateInfo(entry, candidate);
          if (!info) return [];
          const key = `candidate-${candidates.size}`;
          candidates.set(key, info);
          return [{ key, ...info }];
        });
        return `<section class="meal-card"><div class="stack"><div><h4>${e(original.name)}</h4><p class="muted">${e(formatDate(entry.day.date))} · ${e(title(original.slot))}</p><p class="status">${e(entry.reason)}</p></div>
          ${available.length ? `<details><summary>Try a compatible option</summary><ul class="compact-list">${available.slice(0, 4).map(({ key, candidate, label, candidateNeedsConfirmation }) => `<li class="stack"><strong>${e(candidate.name)}</strong><p>${e(methodSummary(candidate))}</p><p class="muted">${e(label)}</p>
            ${candidate.notes ? `<p class="muted">${e(candidate.notes)}</p>` : ''}
            ${candidateNeedsConfirmation ? check('I checked the portions, preparation and exact pack labels', `confirm-${key}`, false) : ''}
            <button type="button" class="button secondary" data-swap="${key}">Use in preview</button>
            <p class="error" role="alert" data-swap-error hidden>Check the portions, preparation and pack labels before using this option.</p>
          </li>`).join('')}</ul></details>` : `<p class="muted">No saved method or starter meal fits these conditions. Add a suitable meal in your plan.</p>`}
        </div></section>`;
      }).join('') : `<p class="muted">${ctx.state.meals.length ? 'No planned meal reports an unavailable appliance or preparation supply in this preview.' : 'Add a meal to see how these conditions affect it.'}</p>`;
      const changes = [...replacements.entries()].map(([id, meal]) => `<li><strong>${e(meal.name)}</strong> · ${e(methodSummary(meal))} ${button('undo-swap', 'Undo swap', 'quiet', `data-id="${e(id)}"`)}</li>`).join('');
      previewPanel.innerHTML = `${coverage}${changes ? `<ul class="compact-list">${changes}</ul>` : ''}${reported}`;
    };
    renderPreview();
    form.addEventListener('change', event => {
      if (!(event.target.name in restrictions)) return;
      proposed = Object.fromEntries(Object.keys(restrictions).map(key => [key, form.elements[key].checked]));
      renderPreview();
    });
    form.addEventListener('click', event => {
      const control = event.target.closest('[data-plan], [data-swap]');
      if (!control) return;
      if (control.dataset.plan === 'adjust-appliances') {
        ctx.closeDialog();
        showHousehold(ctx);
        const details = document.querySelector('[data-household] details:nth-of-type(2)');
        if (details) details.open = true;
      }
      if (control.dataset.plan === 'undo-swap') {
        replacements.delete(control.dataset.id);
        renderPreview();
      }
      const candidate = candidates.get(control.dataset.swap);
      if (candidate) {
        const confirmation = form.elements[`confirm-${control.dataset.swap}`];
        if (candidate.candidateNeedsConfirmation && !confirmation?.checked) {
          control.parentElement.querySelector('[data-swap-error]').hidden = false;
          confirmation?.focus();
          return;
        }
        replacements.set(candidate.candidate.id, candidate.candidate);
        renderPreview();
        content.querySelector('[name="powerCut"]').focus();
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!ctx.commit(draft => {
        draft.settings.restrictions = proposed;
        draft.meals = draft.meals.map(meal => replacements.get(meal.id) ?? meal);
      })) return;
      ctx.closeDialog();
      ctx.toast('Cooking conditions saved');
    });
  });
}

function quickAdd(ctx, product) {
  ctx.ui.addProduct = product;
  ctx.go('stock');
}

function bindQuickGoals(ctx, screen) {
  const form = screen.querySelector('[data-quick-goals]');
  const people = form.elements.quickPeople;
  const days = form.elements.quickDays;
  const started = ctx.state.settings.people > 0;
  const budgetCache = new Map();
  let frame = 0;

  function updateValues() {
    showRangeValue(people, peopleCount(people.valueAsNumber));
    showRangeValue(days, dayCount(days.valueAsNumber));
  }

  function preview() {
    frame = 0;
    if (!form.isConnected) return;
    const state = goalPreview(ctx.state, people.valueAsNumber, days.valueAsNumber);
    const model = planningModel(ctx, state, budgetCache);
    if (started) screen.querySelector('[data-plan-overview]').innerHTML = renderOverview({ ...ctx, state, projection: model.forecast });
    form.querySelector('[data-plan-cost]').innerHTML = renderCost(model);
    form.querySelector('[data-plan-estimate]').innerHTML = renderEstimate(model, started);
    return model;
  }

  function save() {
    updateValues();
    if (started && people.valueAsNumber === ctx.state.settings.people && days.valueAsNumber === ctx.state.settings.goalDays) return;
    window.cancelAnimationFrame(frame);
    frame = 0;
    if (!ctx.commit(draft => goalPreview(draft, people.valueAsNumber, days.valueAsNumber))) {
      if (started) {
        people.value = ctx.state.settings.people;
        days.value = ctx.state.settings.goalDays;
        updateValues();
        preview();
      }
      return;
    }
    const status = ctx.root.querySelector('[data-goal-status]');
    const cost = ctx.root.querySelector('[data-plan-cost]');
    const coverage = ctx.root.querySelector('[data-budget-result]');
    const target = fmtWater(people.valueAsNumber * days.valueAsNumber * ctx.state.settings.waterPerPerson);
    status.textContent = `Goal saved. Drinking water target ${target}. ${cost.textContent}.${coverage ? ` Within budget, ${coverage.textContent}.` : ''}`;
    if (!started) ctx.root.focus({ preventScroll: true });
  }

  form.addEventListener('input', event => {
    if (event.target !== people && event.target !== days) return;
    updateValues();
    if (!frame) frame = window.requestAnimationFrame(preview);
  });
  form.addEventListener('change', event => {
    if (event.target !== people && event.target !== days) return;
    if (started) save();
    else {
      window.cancelAnimationFrame(frame);
      const model = preview();
      form.querySelector('[data-goal-status]').textContent = `Drinking water target ${fmtWater(model.forecast.water.drinkingGoal)}. ${form.querySelector('[data-plan-cost]').textContent}.`;
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!started) save();
  });
}

export function bindPlan(ctx) {
  const screen = ctx.root.querySelector('.plan-screen');
  bindQuickGoals(ctx, screen);
  ctx.ui.openPlanSections ??= {};
  for (const section of screen.querySelectorAll('[data-plan-section]')) {
    section.addEventListener('toggle', () => {
      if (section.isConnected) ctx.ui.openPlanSections[section.dataset.planSection] = section.open;
    });
  }
  screen.addEventListener('click', event => {
    const control = event.target.closest('[data-plan]');
    if (!control) return;
    switch (control.dataset.plan) {
      case 'start-record':
        if (ctx.commit(draft => { draft.settings.path = 'record'; }, { render: false })) quickAdd(ctx, true);
        break;
      case 'add-water': quickAdd(ctx, 'water'); break;
      case 'record-ingredient': quickAdd(ctx, control.dataset.product); break;
      case 'mark-water-zero':
        if (ctx.commit(draft => applyStockChange(draft, { type: 'correct', productId: 'water', quantity: 0 }))) ctx.toast('No drinking water recorded');
        break;
      case 'household': showHousehold(ctx); break;
      case 'scenario': showScenario(ctx); break;
      case 'starter': showStarter(ctx); break;
      case 'print': ctx.printPlan(); break;
      case 'meal-preferences': showMealPreferences(ctx); break;
      case 'edit-meal': showMealEditor(ctx, control.dataset.id, Number(control.dataset.day) || undefined, control.dataset.slot); break;
      case 'shopping':
        ctx.ui.shoppingProduct = control.dataset.product;
        ctx.go('shopping');
        break;
      case 'stock': ctx.go('stock'); break;
    }
  });
}

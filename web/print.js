import { batchStatus } from './engine.js';
import { nationNames } from './catalogue.js';
import { escape as e, formatDate, formatQuantity as quantity } from './ui.js';

const conditions = {
  powerCut: 'Power cut', noGas: 'No gas', noHob: 'No stove (hob)',
  noPrepWater: 'No water for preparation',
};
const appliances = {
  none: 'No cooking', electricHob: 'Electric hob', gasHob: 'Gas hob',
  microwave: 'Microwave', kettle: 'Kettle',
};
const needs = { infant: 'Infant feeding', pets: 'Pets', personal: 'Other household needs' };
const dateTypes = { 'use-by': 'Use by', 'best-before': 'Best before', expiry: 'Printed expiry', review: 'Equipment review' };

function days(value, horizon) {
  if (value == null) return 'Unknown';
  if (value === horizon) return `${value} days (forecast horizon)`;
  return `${value} ${value === 1 ? 'day' : 'days'}`;
}

function table(headings, rows) {
  return `<table><thead><tr>${headings.map(heading => `<th scope="col">${e(heading)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${e(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function mealPreparation(meal) {
  const method = meal.method ?? {};
  const notes = [appliances[method.appliance] ?? 'Confirm cooking method'];
  const water = method.water == null ? null : Math.ceil(method.water * meal.portions / (meal.yield || meal.portions || 1));
  notes.push(water == null ? 'Confirm water' : water ? quantity(water, 'ml') + ' added water' : 'No added water');
  if (method.refrigeration) notes.push('Refrigeration needed');
  return notes.join(' · ');
}

export function printContents(state, forecast, date) {
  const { settings, products, batches } = state;
  const { water, food, joint, horizon, goalDays, gaps } = forecast;
  const byId = new Map(products.map(product => [product.id, product]));
  const outages = Object.keys(conditions).filter(key => settings.restrictions[key]).map(key => conditions[key]);
  const firstCycle = forecast.days.slice(0, settings.cycleDays);
  const meals = firstCycle.flatMap(day => day.meals.map(({ meal, reason }) => [
    `Day ${day.cycleDay} · ${meal.slot}`, meal.name, meal.portions ?? 'Unknown',
    mealPreparation(meal), reason ?? 'Available',
  ]));
  const shopping = gaps.map(gap => {
    const product = byId.get(gap.productId);
    return [product?.name ?? 'Item', quantity(gap.quantity, product?.unit),
      gap.unchecked ? 'Check cupboard count' : gap.reason, 'Day ' + gap.firstDay];
  });
  const stock = batches.map(batch => {
    const product = byId.get(batch.productId);
    const label = batch.date ? `${dateTypes[batch.dateType] ?? 'Printed date'} ${formatDate(batch.date)}` : 'Undated';
    const stateLabel = batch.condition || (batch.packState === 'opened' || batch.openedOn ? 'Opened' : '');
    const status = batchStatus(batch, date).label;
    return [product?.name ?? 'Item', quantity(batch.quantity, product?.unit), batch.location || 'Location unrecorded',
      [label, stateLabel, status === 'Undated' ? '' : status].filter(Boolean).join(' · ')];
  });
  const checklist = Object.entries(needs).filter(([key]) => settings.manualNeeds?.[key]?.enabled);
  return `
    <h1>Spare Tin household plan</h1>
    <p>Printed ${e(formatDate(date))}${settings.nation ? ' · ' + e(nationNames[settings.nation]) : ''}</p>
    <h2>Goal and coverage</h2>
    <p>${settings.people
      ? `${settings.people} people × ${goalDays} days × ${quantity(settings.waterPerPerson, 'ml')} per person a day = <strong>${quantity(water.drinkingGoal, 'ml')} drinking water</strong>.`
      : 'The household size is still to plan.'}
      Infant feeding and other private needs use the household’s own plan.</p>
    <p>Drinking water <strong>${e(days(water.coveredDays, horizon))}</strong> · Planned meals <strong>${e(days(food.coveredDays, horizon))}</strong>
      ${joint.coveredDays == null ? '' : `· Food and water together <strong>${e(days(joint.coveredDays, horizon))}</strong>`}</p>
    <p>Recorded usable drinking water ${quantity(water.stored, 'ml')} · Shopping gap ${quantity(water.gap, 'ml')}.
      Other uses ${quantity(water.otherGoal, 'ml')} · Meal preparation ${quantity(water.preparationGoal, 'ml')}
      ${water.shared ? 'from the same store' : `from a separate allocation of ${quantity(settings.preparationWater, 'ml')}`}.</p>
    <p>Conditions ${e(outages.length ? outages.join(', ') : 'No outage restrictions selected')}.</p>
    ${settings.reviewDate ? `<p>Next kit review ${e(formatDate(settings.reviewDate))}.</p>` : ''}
    ${checklist.length ? `<h2>Private checklist</h2><ul>${checklist.map(([key, label]) => {
      const entry = settings.manualNeeds[key];
      return `<li>${e(label)} · ${entry.complete ? 'Household plan recorded' : 'Still to plan'}${entry.note ? ' · ' + e(entry.note) : ''}</li>`;
    }).join('')}</ul>` : ''}
    <h2>What we’ll eat</h2>
    ${meals.length ? table(['Cycle and meal', 'Dish', 'Portions', 'Preparation', 'First cycle'], meals) : '<p>No meals planned yet.</p>'}
    <h2>Gaps for the goal</h2>
    ${shopping.length ? table(['Item', 'Amount', 'Reason', 'First needed'], shopping) : '<p>No recorded gaps. Unchecked quantities or unplanned meals can still need attention.</p>'}
    <h2>Storage and batches</h2>
    ${stock.length ? table(['Item', 'Quantity', 'Storage location', 'Date and state'], stock) : '<p>No batches recorded yet.</p>'}
  `;
}

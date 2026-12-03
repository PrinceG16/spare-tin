import { products, starterFoods, starterFoodPortions, starterFoodTips } from './catalogue.js';
import { escape } from './ui.js';

const starterNames = {
  chickpeas: 'Ready-to-eat chickpeas',
  crackers: 'Cream crackers',
  pineapple: 'Pineapple',
};
const numbers = new Intl.NumberFormat('en-GB');

export function renderFoodGuide(ctx) {
  const { settings, meals } = ctx.state;
  const people = ctx.foodGuidePreview?.people || settings.people || 1;
  const days = ctx.foodGuidePreview?.goalDays || settings.goalDays;
  const hasLunch = meals.some(meal => meal.slot === 'lunch');
  const started = settings.people > 0;
  const canAdd = started && !hasLunch;
  const rows = starterFoods.map(food => {
    const product = products.find(item => item.id === food.productId);
    const perDay = food.quantity * people / starterFoodPortions;
    const packCount = product.openRefrigeration
      ? Math.ceil(perDay / product.packSize) * days
      : Math.ceil(perDay * days / product.packSize);
    const packUnit = packCount === 1 ? food.packUnit : food.packUnitPlural;
    return `<li><span>${escape(starterNames[product.id] ?? product.name)}</span>
      <strong>${numbers.format(packCount)} ${escape(packUnit)} <span class="food-guide-size">(${escape(food.packLabel)}${packCount > 1 ? ' each' : ''})</span></strong></li>`;
  });
  return `<section class="card food-guide stack" aria-labelledby="food-to-stock">
    <div>
      <h2 id="food-to-stock">Food to stock</h2>
      <p class="muted">One no-cook lunch per day for ${numbers.format(people)} ${people === 1 ? 'person' : 'people'} over ${numbers.format(days)} ${days === 1 ? 'day' : 'days'}.</p>
    </div>
    <ul class="food-guide-list">${rows.join('')}</ul>
    <p class="muted">Check your cupboard first. Use unopened pouches and tins each day, and follow pack labels for allergens and leftovers.</p>
    ${canAdd ? `<div class="food-guide-action">
      <p class="muted">Add this lunch to include its ingredients in Shopping.</p>
      <button type="button" class="button secondary" data-plan="use-starter-lunch">Add this lunch to my plan</button>
    </div>` : ''}
    <details class="food-guide-tips"><summary>More food ideas</summary>
      <ul>${starterFoodTips.map(tip => `<li>${escape(tip)}</li>`).join('')}</ul>
    </details>
  </section>`;
}

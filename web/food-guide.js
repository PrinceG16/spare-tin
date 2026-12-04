import { starterFoods, starterFoodTips } from './catalogue.js';
import { escape, formatQuantity } from './ui.js';

const starterNames = {
  chickpeas: 'Ready-to-eat chickpeas',
  crackers: 'Cream crackers',
  pineapple: 'Tinned pineapple',
};
const starterByProduct = new Map(starterFoods.map(food => [food.productId, food]));

function packsText(row, quantity, roundUp = false) {
  const { product } = row;
  const starter = starterByProduct.get(product.id);
  const packSize = product.packSize;
  if (starter && packSize && (roundUp || quantity % packSize === 0)) {
    const packs = Math.ceil(quantity / packSize);
    return `${packs} ${packs === 1 ? starter.packUnit : starter.packUnitPlural}`;
  }
  return formatQuantity(quantity, product.unit) + (product.basis === 'drained' ? ' drained' : '');
}

function foodRow(row) {
  const { product, target, stored, unchecked, gap } = row;
  const name = starterNames[product.id] ?? product.name;
  const id = 'check-food-' + product.id;
  const plan = `Aim for ${packsText(row, target, true)}`;
  const have = stored ? `Have ${packsText(row, stored)}` : 'Have none';
  const toBuy = gap ? ` · Buy ${packsText(row, gap, true)}` : ' · Enough';
  return `<li class="checklist-food-row">
    <div><h3>${escape(name)}</h3>
      <p${unchecked ? '' : ` id="${escape(id)}" tabindex="-1"`}>${escape(unchecked ? plan : have + toBuy)}</p></div>
    ${unchecked ? `<button type="button" class="button secondary" id="${escape(id)}"
      data-plan="check-food" data-product="${escape(product.id)}" aria-label="Count ${escape(name.toLowerCase())}">Count</button>` : ''}
  </li>`;
}

export function renderFoodGuide(ctx) {
  const rows = ctx.projection.targets.filter(row => row.product.category === 'food');
  const example = rows.some(row => row.suggested);
  const hasMeals = ctx.state.meals.length > 0;
  return `<section class="card stack checklist-food" aria-labelledby="food-to-stock">
    <h2 id="food-to-stock">Food to check</h2>
    ${example ? '<p class="muted">Try an easy lunch you can repeat. Choose foods you already eat for other meals.</p>' : ''}
    ${rows.length ? `<ul class="checklist-food-list">${rows.map(foodRow).join('')}</ul>`
      : `<p>${hasMeals ? 'Find the food for your planned meals in Shopping.' : 'Start with food you normally eat that keeps in the cupboard.'}</p>`}
    <details class="food-guide-tips">
      <summary>Other food ideas</summary>
      <ul>${starterFoodTips.map(tip => `<li>${escape(tip)}</li>`).join('')}</ul>
      <div class="row-actions">
        ${example ? '<button type="button" class="button quiet" data-plan="skip-food">Hide these suggestions</button><button type="button" class="button quiet" data-plan="use-starter-lunch">Add lunch to meal plan</button>' : ''}
        ${!example && ctx.state.settings.starterFood === false && !hasMeals ? '<button type="button" class="button quiet" data-plan="show-food">Show example foods</button>' : ''}
        <button type="button" class="button quiet" data-plan="starter">Choose supplies for your list</button>
      </div>
    </details>
  </section>`;
}

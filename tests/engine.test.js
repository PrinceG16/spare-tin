import assert from 'node:assert/strict';
import test from 'node:test';
import { products as catalogue } from '../web/catalogue.js';
import {
  applyStockChange, batchStatus, budgetCoverage, canonicalQuantity, dateEnd, forecast,
  methodIssue, shopping, stockpileTargets, undoStockChange,
} from '../web/engine.js';

const today = '2026-12-03';
const options = { today };
const products = [
  { id: 'water', name: 'Drinking water', unit: 'ml', packSize: 2000 },
  { id: 'beans', name: 'Beans', unit: 'g', basis: 'drained', packSize: 400 },
  { id: 'crackers', name: 'Crackers', unit: 'g', packSize: 100 },
  { id: 'dressing', name: 'Dressing', unit: 'count', kind: 'supply', packSize: 1, target: 1 },
];
const defaults = {
  people: 2, goalDays: 3, waterPerPerson: 3000, cycleDays: 1,
  appliances: { gasHob: true, electricHob: true, microwave: true, kettle: true, fridge: true },
};
const batch = (id, productId, quantity, rest = {}) => ({ id, productId, quantity, ...rest });
const method = (appliance = 'none', water = 0, refrigeration = false) => ({ appliance, water, refrigeration });
const meal = (slot, ingredient = 'beans', quantity = 100, appliance = method(), overrides = {}) => ({
  id: slot, name: slot, slot, day: 1, portions: 2, confirmed: true,
  method: appliance, ingredients: [{ productId: ingredient, quantity }],
  ...overrides,
});
const state = (changes = {}) => ({
  settings: { ...defaults }, products, stockKnown: ['water', 'beans', 'crackers'],
  batches: [batch('bottle-1', 'water', 12000), batch('tin-1', 'beans', 900)],
  meals: ['breakfast', 'lunch', 'dinner'].map((slot) => meal(slot)),
  ...changes,
});
const waterRow = (model) => model.rows.find((row) => row.productId === 'water');
const eligible = (model, slot = 'dinner') => model.days[0].meals.find(({ meal: row }) => row.slot === slot)?.status;

test('the standard household has 2 drinking days and adds one idempotent purchase of three bottles', () => {
  const before = state();
  const plan = forecast(before, options);
  assert.equal(plan.water.goal, 18000);
  assert.equal(plan.water.coveredDays, 2);
  assert.equal(plan.water.gap, 6000);
  assert.equal(plan.food.coveredDays, 3);
  assert.equal(plan.joint.coveredDays, 2);
  const purchase = waterRow(shopping(before, options));
  assert.deepEqual([purchase.quantity, purchase.packSize, purchase.packs, purchase.extra], [6000, 2000, 3, 0]);
  assert.equal(purchase.effect.waterDays, 3);
  assert.equal(before.batches.length, 2);
  const action = { type: 'add', operationId: 'receipt', date: today, batch: batch('bottle-2', 'water', 6000, {
    packSize: 2000, location: 'Hall cupboard',
  }) };
  const after = applyStockChange(before, action);
  assert.equal(forecast(after, options).water.coveredDays, 3);
  assert.equal(forecast(after, options).joint.coveredDays, 3);
  assert.equal(waterRow(shopping(after, options)), undefined);
  assert.equal(applyStockChange(after, action), after);
});

test('pack ranking uses till spend and unpriced stock never makes a budget claim', () => {
  const offers = [
    { id: 'six', productId: 'water', packSize: 6000, pricePence: 240, source: 'household', priceDate: today },
    { id: 'twelve', productId: 'water', packSize: 12000, pricePence: 360, source: 'household', priceDate: today },
  ];
  const budgeted = shopping(state({ offers }), { ...options, budgetPence: 300 });
  assert.equal(waterRow(budgeted).offer.id, 'six');
  assert.equal(budgeted.recommendation.purchases[0].offer.id, 'six');
  assert.equal(budgeted.recommendation.costPence, 240);
  const unpriced = shopping(state(), { ...options, budgetPence: 300 });
  assert.equal(waterRow(unpriced).costPence, null);
  assert.equal(unpriced.recommendation, null);
  assert.equal(unpriced.pricedSubtotal, 0);
  assert.equal(shopping(state({ offers }), { ...options, budgetPence: 0 }).recommendation, null);
});

test('requirements for the same ingredient combine before rounding to whole packs', () => {
  const plan = state({
    settings: { ...defaults, goalDays: 1 },
    batches: [batch('water-stock', 'water', 6000), batch('beans-stock', 'beans', 200)],
    meals: [meal('breakfast', 'beans', 250), meal('lunch', 'beans', 250)],
  });
  const row = shopping(plan, options).rows.find((item) => item.productId === 'beans');
  assert.deepEqual([row.quantity, row.packs, row.extra], [300, 1, 100]);
});

test('a bundle fills tied shortages and a smaller shop reports partial progress', () => {
  const plan = state({
    settings: { ...defaults, goalDays: 1 },
    batches: [batch('water-stock', 'water', 2000), batch('beans-stock', 'beans', 200)],
    meals: [meal('breakfast'), meal('lunch'), meal('dinner', 'crackers')],
    offers: [
      { id: 'water-priced', productId: 'water', packSize: 2000, pricePence: 70 },
      { id: 'crackers-priced', productId: 'crackers', packSize: 100, pricePence: 90 },
    ],
  });
  assert.deepEqual(forecast(plan, options).joint.limiting, ['water', 'food']);
  const full = shopping(plan, { ...options, budgetPence: 230 }).recommendation;
  assert.equal(full.costPence, 230);
  assert.equal(full.purchases.length, 2);
  assert.equal(full.effect.jointDays, 1);
  assert.equal(full.partial, false);
  const partial = shopping(plan, { ...options, budgetPence: 100 }).recommendation;
  assert.equal(partial.costPence, 70);
  assert.equal(partial.purchases.length, 1);
  assert.equal(partial.partial, true);
});

test('power cut blocks electric hob and a confirmed cold swap restores coverage', () => {
  const meals = [meal('breakfast'), meal('lunch'), meal('dinner', 'beans', 100, method('electricHob'))];
  const preview = { ...options, restrictions: { powerCut: true } };
  const planned = state({ meals });
  assert.equal(eligible(forecast(planned, options)), 'complete');
  assert.equal(eligible(forecast(planned, preview)), 'unavailable');
  const swapped = state({ meals: [meals[0], meals[1], meal('dinner')] });
  assert.equal(eligible(forecast(swapped, preview)), 'complete');
  assert.equal(forecast(swapped, preview).food.coveredDays, 3);
  assert.equal(forecast(planned, preview).water.coveredDays, forecast(swapped, preview).water.coveredDays);
  assert.equal(planned.meals[2].method.appliance, 'electricHob');
});

test('No gas alone blocks gas hob and leaves the confirmed electric hob available', () => {
  const preview = { ...options, restrictions: { noGas: true } };
  const planned = state({ meals: [
    meal('breakfast', 'beans', 100, method('gasHob')),
    meal('lunch', 'beans', 100, method('electricHob')),
    meal('dinner'),
  ] });
  const result = forecast(planned, preview);
  assert.equal(eligible(result, 'breakfast'), 'unavailable');
  assert.equal(eligible(result, 'lunch'), 'complete');
});

test('No hob blocks both hob methods and leaves a kettle meal available', () => {
  const planned = state({
    settings: { ...defaults, preparationWater: 1000 },
    meals: [
      meal('breakfast', 'beans', 100, method('gasHob')),
      meal('lunch', 'beans', 100, method('electricHob')),
      meal('dinner', 'beans', 100, method('kettle', 250)),
    ],
  });
  const result = forecast(planned, { ...options, restrictions: { noHob: true } });
  assert.equal(eligible(result, 'breakfast'), 'unavailable');
  assert.equal(eligible(result, 'lunch'), 'unavailable');
  assert.equal(eligible(result), 'complete');
  assert.equal(result.days[0].preparation, 250);
});

test('No preparation water blocks a cold mix and preserves microwaving without added water', () => {
  const planned = state({
    settings: { ...defaults, preparationWater: 1000 },
    meals: [
      meal('breakfast', 'beans', 100, method('none', 250)),
      meal('lunch'),
      meal('dinner', 'beans', 100, method('microwave')),
    ],
  });
  const noWater = { noPrepWater: true };
  const result = forecast(planned, { ...options, restrictions: noWater });
  assert.equal(eligible(result, 'breakfast'), 'unavailable');
  assert.equal(eligible(result), 'complete');
  assert.equal(result.days[0].preparation, 0);
  assert.equal(result.water.drinkingGoal, 18000);
  const combined = { ...noWater, noHob: true, noGas: true };
  assert.equal(eligible(forecast(planned, { ...options, restrictions: combined })), 'complete');
  assert.equal(eligible(forecast(planned, { ...options, restrictions: { ...combined, powerCut: true } })), 'unavailable');
  assert.equal(eligible(forecast(planned, { ...options, restrictions: { ...combined, powerCut: false } })), 'complete');
  assert.equal(eligible(forecast(planned, { ...options, restrictions: { ...combined, powerCut: false } }), 'breakfast'), 'unavailable');
});

test('joint allocation spends drinking, other and cooking water once', () => {
  const planned = state({
    settings: { ...defaults, sharedWater: true, otherWaterPerDay: 100 },
    meals: [meal('breakfast'), meal('lunch'), meal('dinner', 'beans', 100, method('none', 250))],
    batches: [batch('water-stock', 'water', 18000), batch('tin-1', 'beans', 900)],
  });
  const result = forecast(planned, options);
  assert.equal(result.water.drinkingGoal, 18000);
  assert.equal(result.water.preparationGoal, 750);
  assert.equal(result.water.otherGoal, 300);
  assert.equal(result.water.goal, 19050);
  assert.equal(result.water.gap, 1050);
  assert.equal(result.water.coveredDays, 3);
  assert.equal(result.food.coveredDays, 2);
  assert.equal(result.joint.coveredDays, 2);
  assert.deepEqual(result.joint.limiting, ['water', 'food']);
  const separate = forecast({ ...planned, settings: { ...planned.settings, sharedWater: false, preparationWater: 750 } }, options);
  assert.equal(separate.water.goal, 18300);
  assert.equal(separate.water.gap, 300);
  assert.equal(separate.food.coveredDays, 3);
  assert.equal(separate.joint.coveredDays, 2);
});

test('unknown dates and stock are visible, zero is known, and surplus ends shopping at the goal', () => {
  const blank = state({ batches: [], stockKnown: [], meals: [] });
  assert.equal(forecast(blank, options).water.coveredDays, null);
  assert.equal(forecast(blank, options).food.coveredDays, null);
  assert.equal(forecast(blank, options).joint.coveredDays, null);
  const checked = applyStockChange(blank, { type: 'correct', productId: 'water', quantity: 0, date: today });
  assert.equal(forecast(checked, options).water.coveredDays, 0);
  const surplus = state({ batches: [batch('water-stock', 'water', 1_000_000), batch('tin-1', 'beans', 1_000_000)] });
  assert.equal(forecast(surplus, options).water.coveredDays, 30);
  assert.equal(forecast(surplus, options).food.coveredDays, 30);
  assert.equal(waterRow(shopping(surplus, options)), undefined);
});

test('missing portions and blocked allergen confirmations remain unconfirmed', () => {
  const settings = {
    ...defaults, diners: [{ id: 'vegetarian' }, { id: 'vegan' }],
  };
  const breakfast = meal('breakfast', 'beans', 100, method(), { diners: ['vegetarian', 'vegan'] });
  const lunch = meal('lunch', 'beans', 100, method(), { diners: ['vegetarian', 'vegan'] });
  const dinner = meal('dinner', 'beans', 100, method(), { diners: ['vegetarian', 'vegan'], issues: ['Check pack label.'] });
  assert.equal(forecast(state({ settings, meals: [breakfast, lunch, dinner] }), options).food.coveredDays, null);
  const ready = { ...dinner, issues: [] };
  const assigned = { ...ready, id: 'one', diners: ['vegetarian'], portions: 1, yield: 2 };
  const missing = forecast(state({ settings, meals: [breakfast, lunch, assigned] }), options);
  assert.equal(missing.food.coveredDays, null);
  const all = forecast(state({ settings, meals: [breakfast, lunch, assigned,
    { ...assigned, id: 'two', diners: ['vegan'] }] }), options);
  assert.equal(all.food.coveredDays, 3);
});

test('earliest-usable consumption, a partial move, undo and file-shaped state preserve batch facts', () => {
  const a = batch('a', 'beans', 200, { dateType: 'best-before', date: '2027-01', location: 'Kitchen' });
  const b = batch('b', 'beans', 400, { dateType: 'use-by', date: '2026-12-09', location: 'Hall' });
  const start = state({ batches: [a, b], meals: [] });
  const moved = applyStockChange(start, { type: 'move', batchId: 'b', quantity: 100, location: 'Box 2', date: today });
  assert.equal(moved.batches.reduce((n, item) => n + item.quantity, 0), 600);
  assert.equal(moved.batches.find((item) => item.location === 'Box 2').date, b.date);
  const used = applyStockChange(moved, { type: 'use', productId: 'beans', quantity: 200, date: today });
  assert.equal(used.batches.find((item) => item.id === 'b').quantity, 100);
  assert.equal(used.batches.find((item) => item.id === 'a').quantity, 200);
  const undo = undoStockChange(JSON.parse(JSON.stringify(used)), today);
  assert.deepEqual(undo.batches, moved.batches);
  assert.deepEqual(undoStockChange(undo, today).batches, start.batches);
});

test('labels distinguish use-by, best-before, printed expiry, service and opened periods', () => {
  assert.equal(dateEnd('2024-02'), '2024-02-29');
  assert.equal(dateEnd('2026-02-29'), null);
  assert.equal(batchStatus({ dateType: 'use-by', date: '2026-12-02' }, today).kind, 'replace');
  assert.equal(batchStatus({ dateType: 'best-before', date: '2026-12-02' }, today).kind, 'review-quality');
  assert.equal(batchStatus({ dateType: 'best-before', date: '2026-12-02', qualityChecked: today }, today).usable, true);
  assert.equal(batchStatus({}, today).kind, 'unknown');
  assert.equal(batchStatus({ dateType: 'expiry', date: '2026-11' }, today).kind, 'replace');
  assert.equal(batchStatus({ reviewDate: today, condition: 'Working' }, today).kind, 'check-equipment');
  assert.equal(batchStatus({ openedOn: '2026-12-01', openDays: 1, dateType: 'best-before', date: '2027-02' }, today).kind, 'replace');
  assert.equal(batchStatus({ openedOn: '2026-12-01', openDays: 2 }, today).usable, true);
});

test('later use-by and opened leftovers affect the forecast, and disposal increases the missing amount', () => {
  const cutoff = state({
    batches: [
      batch('water-stock', 'water', 18000),
      batch('beans-stock', 'beans', 900, { dateType: 'use-by', date: today }),
      batch('beans-second', 'beans', 100, { openedOn: today, openDays: 1, openRefrigeration: true }),
    ],
  });
  assert.equal(forecast(cutoff, options).food.coveredDays, 1);
  const prev = shopping(cutoff, options).rows.find((row) => row.productId === 'beans').quantity;
  const disposed = applyStockChange(cutoff, { type: 'dispose', batchId: 'beans-second', date: today });
  assert.equal(shopping(disposed, options).rows.find((row) => row.productId === 'beans').quantity, prev + 100);
  assert.equal(forecast(cutoff, { ...options, restrictions: { powerCut: true } }).days[1].meals[0].status, 'shortage');
});

test('equipment tracking does not create a petrol target or enable cooking', () => {
  const kit = [
    { id: 'generator', name: 'Generator', unit: 'count', kind: 'equipment' },
    { id: 'petrol', name: 'Petrol', unit: 'ml', kind: 'equipment' },
  ];
  const planned = state({
    products: [...products, ...kit],
    settings: { ...defaults, appliances: {} },
    batches: [...state().batches, batch('gen', 'generator', 1, { condition: 'Working' })],
    meals: [meal('breakfast'), meal('lunch'), meal('dinner', 'beans', 100, method('electricHob'))],
  });
  assert.equal(eligible(forecast(planned, options)), 'unavailable');
  assert.equal(shopping(planned, options).rows.some((row) => row.productId === 'petrol'), false);
  assert.equal(methodIssue(method('microwave'), defaults, { noHob: true }), null);
});

test('canonical dimensions and ingredient bases stay compatible', () => {
  assert.deepEqual(canonicalQuantity('2.25', 'l'), { quantity: 2250, unit: 'ml' });
  assert.deepEqual(canonicalQuantity('0.4', 'kg'), { quantity: 400, unit: 'g' });
  assert.equal(canonicalQuantity(1.2, 'count'), null);
  assert.equal(canonicalQuantity(1, 'pt'), null);
  const incompatible = state({ meals: [meal('dinner', 'beans', 100, method(), {
    ingredients: [{ productId: 'beans', quantity: 100, basis: 'net' }],
  })] });
  assert.equal(eligible(forecast(incompatible, options)), 'unconfirmed');
});

test('opened wet packs cannot carry across unavailable refrigeration, and shopping uses separately sealed packs', () => {
  const wetProducts = products.map((product) => product.id === 'beans' ? { ...product, openRefrigeration: true } : product);
  const planned = state({
    products: wetProducts,
    batches: [
      batch('water-stock', 'water', 18000),
      batch('beans-stock', 'beans', 400, { packState: 'sealed', packSize: 400 }),
    ],
  });
  const powered = forecast(planned, options);
  assert.equal(powered.food.coveredDays, 1);
  const withoutFridge = {
    ...planned,
    settings: { ...planned.settings, appliances: { ...planned.settings.appliances, fridge: false } },
  };
  const unpowered = forecast(withoutFridge, options);
  assert.equal(unpowered.food.coveredDays, 0);
  assert.equal(eligible(unpowered, 'breakfast'), 'complete');
  assert.equal(eligible(unpowered, 'lunch'), 'shortage');
  const replacement = shopping(withoutFridge, options).rows.find((row) => row.productId === 'beans');
  assert.equal(replacement.quantity, 800);
  assert.equal(replacement.packs, 8);
  assert.equal(replacement.separatePacks, true);
  assert.equal(replacement.effect.foodDays, 3);
  const labelAllowsTime = {
    ...planned,
    batches: planned.batches.map((item) => item.productId === 'beans' ? { ...item, openDays: 2 } : item),
  };
  assert.equal(eligible({ days: [forecast(labelAllowsTime, options).days[1]] }, 'breakfast'), 'complete');
});

test('using part of a sealed multipack records the opened portion and undo restores the original', () => {
  const tin = batch('tin', 'beans', 800, { packState: 'sealed', packSize: 400, location: 'Main cupboard' });
  const original = state({ batches: [tin] });
  const used = applyStockChange(original, { type: 'use', batchId: tin.id, quantity: 200, date: today });
  assert.equal(used.batches.length, 2);
  assert.equal(used.batches[0].id, tin.id);
  assert.equal(used.batches[0].packState, 'sealed');
  assert.equal(used.batches[0].quantity, 400);
  assert.equal(used.batches[1].packState, 'opened');
  assert.equal(used.batches[1].openedOn, today);
  assert.equal(used.batches[1].quantity, 200);
  assert.equal(used.batches[1].location, tin.location);
  assert.deepEqual(undoStockChange(used, today).batches, [tin]);
});

test('compatible fractional servings are combined before allocating whole units', () => {
  const settings = { ...defaults, goalDays: 1, diners: [{ id: 'a' }, { id: 'b' }] };
  const planned = state({
    settings,
    products: [...products, { id: 'wrap', name: 'Wrap', unit: 'count', packSize: 1 }],
    batches: [batch('water-stock', 'water', 6000), batch('three-wraps', 'wrap', 3)],
    meals: ['breakfast', 'lunch', 'dinner'].flatMap((slot) => ['a', 'b'].map((diner) =>
      meal(slot, 'wrap', 1, method(), { id: slot + diner, diners: [diner], portions: 1, yield: 2 }))),
  });
  assert.equal(forecast(planned, options).food.coveredDays, 1);
  assert.equal(shopping(planned, options).rows.some((row) => row.productId === 'wrap'), false);
});

test('remaining water reflects full days and date-aware shortages reflect future expiry', () => {
  const thirteen = state({ batches: [batch('water-stock', 'water', 13000), batch('tin-1', 'beans', 900)] });
  const ordinary = forecast(thirteen, options);
  assert.equal(ordinary.water.coveredDays, 2);
  assert.equal(ordinary.water.remaining, 1000);
  assert.equal(ordinary.joint.remaining, 1000);
  assert.equal(ordinary.water.drinkingGap, 5000);
  const expiring = state({
    batches: [batch('water-stock', 'water', 18000, { dateType: 'expiry', date: today }), batch('tin-1', 'beans', 900)],
  });
  const dated = forecast(expiring, options);
  assert.equal(dated.water.stored, 18000);
  assert.equal(dated.water.coveredDays, 1);
  assert.equal(dated.water.remaining, 0);
  assert.equal(dated.water.drinkingGap, 12000);
});

test('live shopping previews use proposed days and budget without changing the saved plan', () => {
  const saved = state({
    settings: { ...defaults, budgetPence: 300 },
    offers: [{ id: 'water-six', productId: 'water', packSize: 6000, pricePence: 240, source: 'household', priceDate: today }],
  });
  const snapshot = structuredClone(saved);
  const proposed = { ...saved, settings: { ...saved.settings, goalDays: 4, budgetPence: 240 } };
  const preview = shopping(proposed, { ...options, includeEffects: false });
  const detailed = shopping(proposed, options);
  assert.deepEqual(saved, snapshot);
  assert.equal(preview.forecast.goalDays, 4);
  assert.equal(preview.forecast.water.gap, 12000);
  assert.equal(preview.budgetPence, 240);
  assert.equal(preview.pricedSubtotal, 480);
  assert.equal(preview.recommendation.costPence, 240);
  assert.equal(detailed.recommendation.effect.waterDays, 3);
  detailed.recommendation.effect = null;
  for (const row of detailed.rows) {
    row.effect = null;
    for (const choice of row.choices) choice.effect = null;
  }
  assert.deepEqual(preview, detailed);
  assert.equal(forecast(saved, options).water.gap, 6000);
  assert.equal(shopping(proposed, { ...options, budgetPence: 0, includeEffects: false }).recommendation, null);
});

test('the known-price subtotal excludes unchecked amounts and counts free saved prices', () => {
  const planned = state({
    settings: { ...defaults, goalDays: 1 },
    stockKnown: ['water', 'beans', 'dressing'],
    batches: [],
    meals: [meal('breakfast'), meal('lunch', 'crackers'), meal('dinner')],
    offers: [
      { id: 'water-six', productId: 'water', packSize: 6000, pricePence: 240, source: 'household' },
      { id: 'free-dressing', productId: 'dressing', packSize: 1, pricePence: 0, source: 'household' },
      { id: 'unchecked-crackers', productId: 'crackers', packSize: 100, pricePence: 90, source: 'household' },
    ],
  });
  const estimate = shopping({
    ...planned, shoppingPackChoices: { water: 6000, crackers: 100 },
  }, { ...options, includeEffects: false, budgetPence: 300 });
  assert.equal(estimate.pricedSubtotal, 240);
  assert.equal(estimate.pricedCount, 2);
  assert.equal(estimate.unknownCount, 1);
  assert.equal(estimate.uncheckedCount, 1);
  assert.equal(estimate.rows.find((row) => row.productId === 'crackers').unchecked, true);
  assert.equal(estimate.rows.find((row) => row.productId === 'crackers').costPence, 90);
  assert.equal(estimate.rows.find((row) => row.productId === 'dressing').costPence, 0);
  assert.equal(estimate.recommendation.purchases.some((purchase) => purchase.productId === 'crackers'), false);
});

test('budget coverage prices all packs for complete drinking days', () => {
  const saved = state({
    settings: { ...defaults, budgetPence: 800 }, meals: [],
    offers: [{ id: 'water-two', productId: 'water', packSize: 2000, pricePence: 125 }],
  });
  const snapshot = structuredClone(saved);
  const estimate = budgetCoverage(saved, { ...options, horizon: 14 });
  assert.equal(estimate.mode, 'water');
  assert.equal(estimate.stockDays, 2);
  assert.equal(estimate.days, 4);
  assert.equal(estimate.spendPence, 750);
  assert.equal(estimate.purchases[0].packs, 6);
  assert.equal(estimate.limitedBy, 'budget');
  assert.equal(budgetCoverage(saved, { ...options, budgetPence: 374 }).days, 2);
  assert.equal(budgetCoverage(saved, { ...options, budgetPence: 375 }).days, 3);
  assert.equal(budgetCoverage(saved, { ...options, budgetPence: 0 }).days, 2);
  assert.equal(budgetCoverage(saved, { ...options, budgetPence: null }), null);
  assert.deepEqual(saved, snapshot);
});

test('budget coverage uses mixed prices and pack sizes when the combination costs less', () => {
  const saved = state({
    meals: [], batches: [],
    offers: [
      { id: 'water-four', productId: 'water', packSize: 4000, pricePence: 150 },
      { id: 'water-two', productId: 'water', packSize: 2000, pricePence: 95 },
    ],
  });
  const estimate = budgetCoverage(saved, { ...options, budgetPence: 250 });
  assert.equal(estimate.days, 1);
  assert.equal(estimate.spendPence, 245);
  assert.deepEqual(estimate.purchases.map((purchase) => purchase.packSize).sort(), [2000, 4000]);
});

test('unchecked water and missing prices stay out of the budget estimate', () => {
  const blank = state({ batches: [], stockKnown: [], meals: [], offers: [
    { id: 'water-two', productId: 'water', packSize: 2000, pricePence: 125 },
  ] });
  const unknown = budgetCoverage(blank, { ...options, budgetPence: 500 });
  assert.equal(unknown.days, null);
  assert.equal(unknown.limitedBy, 'stock-check');
  const unpriced = budgetCoverage(state({ meals: [] }), { ...options, budgetPence: 500 });
  assert.equal(unpriced.days, 2);
  assert.equal(unpriced.mode, 'water');
  assert.equal(unpriced.limitedBy, 'unpriced');
});

test('joint budget coverage requires all priced shortages including shared preparation water', () => {
  const saved = state({
    settings: { ...defaults, sharedWater: true },
    batches: [batch('water-stock', 'water', 5000), batch('beans-stock', 'beans', 200)],
    meals: [
      meal('breakfast'), meal('lunch'), meal('dinner', 'crackers', 100, method('none', 250)),
    ],
    offers: [
      { id: 'water-two', productId: 'water', packSize: 2000, pricePence: 125 },
      { id: 'crackers-one', productId: 'crackers', packSize: 100, pricePence: 75 },
    ],
  });
  const complete = budgetCoverage(saved, { ...options, budgetPence: 200 });
  assert.equal(complete.mode, 'joint');
  assert.equal(complete.stockDays, 0);
  assert.equal(complete.days, 1);
  assert.equal(complete.spendPence, 200);
  const short = budgetCoverage(saved, { ...options, budgetPence: 199 });
  assert.equal(short.days, 0);
  assert.equal(short.limitedBy, 'budget');
  const withoutMealPrice = budgetCoverage({ ...saved, offers: saved.offers.slice(0, 1) }, { ...options, budgetPence: 200 });
  assert.equal(withoutMealPrice.mode, 'joint');
  assert.equal(withoutMealPrice.days, 0);
  assert.equal(withoutMealPrice.limitedBy, 'unpriced');
});

test('budget coverage distinguishes an incomplete meal plan from an unavailable appliance', () => {
  const plan = state({
    meals: [meal('breakfast'), meal('lunch')],
    offers: [{ id: 'water-two', productId: 'water', packSize: 2000, pricePence: 125 }],
  });
  assert.equal(budgetCoverage(plan, { ...options, budgetPence: 500 }).mode, 'water');
  const restricted = {
    ...plan,
    settings: { ...plan.settings, restrictions: { powerCut: true } },
    meals: [...plan.meals, meal('dinner', 'beans', 100, method('electricHob'))],
  };
  const estimate = budgetCoverage(restricted, { ...options, budgetPence: 500 });
  assert.equal(estimate.mode, 'joint');
  assert.equal(estimate.days, 0);
  assert.equal(estimate.limitedBy, 'meal-plan');
});

test('budget coverage prices separate packs for wet meals without refrigeration', () => {
  const plan = state({
    settings: { ...defaults, appliances: { ...defaults.appliances, fridge: false } },
    products: products.map((item) => item.id === 'beans' ? { ...item, openRefrigeration: true } : item),
    batches: [batch('water-stock', 'water', 18000)],
    offers: [{ id: 'beans-large', productId: 'beans', packSize: 400, pricePence: 100 }],
  });
  const estimate = budgetCoverage(plan, { ...options, budgetPence: 500 });
  assert.equal(estimate.mode, 'joint');
  assert.equal(estimate.days, 1);
  assert.equal(estimate.spendPence, 300);
  assert.equal(budgetCoverage(plan, { ...options, budgetPence: 600 }).days, 2);
});

test('budget coverage derives a limit beyond 90 days from water and saved pack prices', () => {
  const saved = state({
    meals: [],
    offers: [{ id: 'water-two', productId: 'water', packSize: 2000, pricePence: 125 }],
  });
  const longPlan = budgetCoverage(saved, { ...options, budgetPence: 37500 });
  assert.equal(longPlan.days, 102);
  assert.equal(longPlan.horizon, 102);
  assert.equal(longPlan.spendPence, 37500);
  assert.equal(longPlan.purchases[0].packs, 300);
  assert.equal(longPlan.limitedBy, 'budget');
  const shorterView = budgetCoverage(saved, { ...options, budgetPence: 37500, horizon: 14 });
  assert.equal(shorterView.days, 14);
  assert.equal(shorterView.limitedBy, 'horizon');
});

test('recorded water remains usable without prices, and a zero shelf price does not imply unlimited packs', () => {
  const saved = state({ meals: [], batches: [batch('large-water-store', 'water', 606000)] });
  const noPrices = budgetCoverage(saved, { ...options, budgetPence: 100 });
  assert.equal(noPrices.days, 101);
  assert.equal(noPrices.limitedBy, 'unpriced');
  const nothingToSpend = budgetCoverage(saved, { ...options, budgetPence: 0 });
  assert.equal(nothingToSpend.days, 101);
  assert.equal(nothingToSpend.limitedBy, 'budget');
  const free = budgetCoverage({ ...saved, offers: [
    { id: 'free-water', productId: 'water', packSize: 2000, pricePence: 0 },
  ] }, { ...options, budgetPence: 100 });
  assert.equal(free.days, 101);
  assert.equal(free.limitedBy, 'free-packs');
  assert.deepEqual(free.purchases, []);
  const zeroAllowance = budgetCoverage({ ...saved, settings: { ...saved.settings, waterPerPerson: 0 } }, {
    ...options, budgetPence: 100,
  });
  assert.equal(zeroAllowance.days, null);
  assert.equal(zeroAllowance.limitedBy, 'water-allowance');
});

test('an extreme bound is explicitly partial instead of showing an invented natural limit', () => {
  const saved = state({
    meals: [],
    offers: [{ id: 'bulk', productId: 'water', packSize: 6000, pricePence: 1 }],
  });
  const estimate = budgetCoverage(saved, { ...options, budgetPence: 100000 });
  assert.ok(estimate.days > 366);
  assert.equal(estimate.limitedBy, 'search-limit');
  assert.ok(estimate.spendPence < estimate.budgetPence);
});

test('the drinking-water bound leaves room for long joint plans and excludes unaffordable packs', () => {
  const saved = state({
    batches: [batch('long-water-store', 'water', 600000), batch('food-store', 'beans', 30000)],
    offers: [{ id: 'unaffordable-bulk', productId: 'water', packSize: 500000000, pricePence: 100 }],
  });
  const estimate = budgetCoverage(saved, { ...options, budgetPence: 99 });
  assert.equal(estimate.mode, 'joint');
  assert.equal(estimate.days, 100);
  assert.equal(estimate.horizon, 100);
  assert.equal(estimate.spendPence, 0);
});

const starterPlan = (options = {}) => ({
  ...state(),
  settings: { ...defaults, path: 'build', people: 1 },
  products: catalogue,
  batches: [],
  meals: [],
  stockKnown: [],
  ...options,
});

test('starter food targets are immediately available as unchecked shopping quantities', () => {
  const saved = starterPlan();
  const targets = stockpileTargets(saved, today);
  const quantities = Object.fromEntries(targets.map(({ product, target }) => [product.id, target]));
  assert.deepEqual(quantities, { crackers: 180, pineapple: 780, chickpeas: 720 });
  assert.ok(targets.every(({ target, stored, unchecked, gap, suggested }) =>
    stored === null && unchecked && target === gap && suggested));
  const projection = forecast(saved, options);
  assert.deepEqual(projection.targets, targets);
  const list = shopping(saved, { ...options, includeEffects: false });
  assert.equal(list.rows.find((row) => row.productId === 'pineapple').packs, 3);
  assert.equal(list.rows.find((row) => row.productId === 'chickpeas').packs, 3);
  assert.equal(list.rows.find((row) => row.productId === 'crackers').packs, 1);
  assert.equal(list.pricedSubtotal, 0);
  assert.equal(projection.food.coveredDays, null);
  assert.deepEqual(saved.batches, []);
  assert.deepEqual(saved.meals, []);
});

test('unchecked starter food prices cannot enter spend totals until its stock is counted', () => {
  const blank = starterPlan({
    offers: [{ id: 'chickpeas-pound', productId: 'chickpeas', packSize: 240, pricePence: 100, source: 'household' }],
  });
  const withWater = applyStockChange(blank, {
    type: 'add', batch: batch('water-stock', 'water', 9000), date: today,
  });
  const unchecked = shopping(withWater, { ...options, budgetPence: 500, includeEffects: false });
  assert.equal(unchecked.pricedSubtotal, 0);
  assert.equal(unchecked.recommendation, null);
  const checked = applyStockChange(withWater, {
    type: 'correct', productId: 'chickpeas', quantity: 0, date: today,
  });
  const recorded = applyStockChange(checked, {
    type: 'add', batch: batch('pouch', 'chickpeas', 240, { packSize: 240, packState: 'sealed' }), date: today,
  });
  const item = stockpileTargets(recorded, today).find(({ product }) => product.id === 'chickpeas');
  assert.deepEqual([item.stored, item.gap, item.unchecked], [240, 480, false]);
  const toBuy = shopping(recorded, { ...options, budgetPence: 500, includeEffects: false });
  assert.equal(toBuy.pricedSubtotal, 200);
  assert.equal(toBuy.pricedCount, 1);
  assert.equal(budgetCoverage(recorded, { ...options, budgetPence: 500 }).mode, 'water');
});

test('starter targets respect food opt-outs, existing meals, hidden categories and authored targets', () => {
  const base = starterPlan();
  const ids = (plan) => stockpileTargets(plan, today).map(({ product }) => product.id);
  assert.deepEqual(ids({ ...base, settings: { ...base.settings, starterFood: false } }), []);
  assert.deepEqual(ids({ ...base, settings: { ...base.settings, path: 'record' } }), []);
  assert.deepEqual(ids({ ...base, settings: { ...base.settings, hiddenCategories: ['food'] } }), []);
  assert.deepEqual(ids({ ...base, meals: [meal('lunch', 'crackers')] }), []);
  const kit = ids({ ...base, settings: { ...base.settings, starterKit: true } });
  assert.ok(kit.includes('torch'));
  const edited = {
    ...base,
    products: catalogue.map((product) => product.id === 'crackers' ? { ...product, targetSource: 'Household', target: 0 }
      : product.id === 'torch' ? { ...product, targetSource: 'Household', target: 2 } : product),
  };
  assert.deepEqual(ids(edited), ['pineapple', 'chickpeas', 'torch']);
  const torch = stockpileTargets(edited, today).find(({ product }) => product.id === 'torch');
  assert.equal(torch.target, 2);
  assert.equal(torch.suggested, false);
});

test('a saved meal requirement and household stock target share the same available quantity', () => {
  const plan = starterPlan({
    settings: { ...defaults, path: 'build', people: 1, goalDays: 1 },
    products: catalogue.map((product) => product.id === 'crackers' ? { ...product, targetSource: 'Household', target: 270 } : product),
    batches: [batch('water-stock', 'water', 3000), batch('crackers-stock', 'crackers', 100)],
    meals: [meal('lunch', 'crackers', 200)],
  });
  const projection = forecast(plan, options);
  const target = projection.targets.find(({ product }) => product.id === 'crackers');
  const combined = projection.gaps.find(({ productId }) => productId === 'crackers');
  assert.equal(target.gap, 170);
  assert.equal(combined.quantity, 170);
  assert.equal(combined.slot, 'lunch');
  assert.equal(projection.food.coveredDays, 0);
});

test('household food requirements suppress example shopping without changing household targets', () => {
  const base = starterPlan({
    products: catalogue.map((product) => product.id === 'crackers' ? { ...product, targetSource: 'Household', target: 180 } : product),
  });
  const requirements = [
    { diet: 'vegan' },
    { avoided: ['chickpeas'] },
    { allergies: ['wheat'] },
    { diners: [{ id: 'one', diet: 'vegetarian' }] },
    { diners: [{ id: 'one', allergies: ['wheat'] }] },
  ];
  for (const profile of requirements) {
    const constrained = { ...base, settings: { ...base.settings, ...profile } };
    const targets = stockpileTargets(constrained, today);
    assert.deepEqual(targets.map(({ product, suggested }) => [product.id, suggested]), [['crackers', false]]);
    const foodRows = shopping(constrained, { ...options, includeEffects: false }).rows.filter(({ product }) => product.category === 'food');
    assert.deepEqual(foodRows.map(({ productId }) => productId), ['crackers']);
  }
  const inactive = {
    ...base, settings: { ...base.settings, diners: [{ id: 'one' }, { id: 'two', avoided: ['pineapple'] }] },
  };
  assert.ok(stockpileTargets(inactive, today).some(({ product, suggested }) => product.id === 'pineapple' && suggested));

  const confirmed = {
    ...base,
    settings: { ...base.settings, people: 2, allergies: ['sesame'] },
    batches: [batch('confirmed-crackers', 'crackers', 900)],
    meals: ['breakfast', 'lunch', 'dinner'].map((slot) => meal(slot, 'crackers')),
  };
  assert.equal(forecast(confirmed, options).food.coveredDays, 3);
});

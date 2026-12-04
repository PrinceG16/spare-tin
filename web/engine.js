import { starterFoodPortions, starterFoods } from './catalogue.js';

const SLOTS = ['breakfast', 'lunch', 'dinner'];
const HOB = ['gasHob', 'electricHob'];
const APPLIANCE = {
  gasHob: 'a gas hob',
  electricHob: 'an electric hob',
  microwave: 'a microwave',
  kettle: 'a kettle',
  fridge: 'refrigeration',
};
const METHOD_APPLIANCES = new Set(['none', 'gasHob', 'electricHob', 'microwave', 'kettle']);
const DAY_MS = 86400000;
const WATER = 'water';
const STARTER_KIT_SOURCE = 'Spare Tin starting suggestion';
const FOOD_STARTERS = new Map(starterFoods.map((food) => [food.productId, food]));
const AVAILABLE_FROM = Symbol('availableFrom');
const AVAILABLE_SLOT = Symbol('availableSlot');

const integer = (value, fallback = 0) => Number.isSafeInteger(value) && value >= 0 ? value : fallback;
const positive = (value, fallback) => integer(value) || fallback;
const list = (value) => Array.isArray(value) ? value : [];

export function localToday(now = new Date()) {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')].join('-');
}

export function dateEnd(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}(?:-\d{2})?$/.test(value)) return null;
  const [year, month] = value.split('-').map(Number);
  if (year < 1000 || month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (value.length === 7) return value + '-' + lastDay;
  const day = Number(value.slice(-2));
  return day >= 1 && day <= lastDay ? value : null;
}

export function shiftDate(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
}

export function canonicalQuantity(amount, unit) {
  const factors = { ml: [1, 'ml'], l: [1000, 'ml'], g: [1, 'g'], kg: [1000, 'g'], count: [1, 'count'] };
  if (!(typeof amount === 'number' || typeof amount === 'string' && amount.trim())) return null;
  const factor = factors[unit];
  if (!factor) return null;
  const raw = Number(amount) * factor[0];
  const quantity = Math.round(raw);
  if (!Number.isSafeInteger(quantity) || quantity < 0 || Math.abs(raw - quantity) > 1e-8) return null;
  return { quantity, unit: factor[1] };
}

export function batchStatus(batch, today = localToday()) {
  const printed = dateEnd(batch.date);
  const open = typeof batch.openedOn === 'string' && batch.openedOn.length === 10
    ? dateEnd(batch.openedOn) : null;
  const afterOpening = open && Number.isSafeInteger(batch.openDays) && batch.openDays >= 0
    ? shiftDate(open, batch.openDays) : null;
  const safetyDeadline = ['use-by', 'expiry'].includes(batch.dateType) ? printed : null;
  const deadlines = [safetyDeadline, afterOpening].filter(Boolean).sort();
  const deadline = deadlines[0] ?? printed;
  const status = (kind, label, usable = true) => ({ kind, label, usable, deadline });
  if (deadlines[0] && deadlines[0] < today) return status('replace', 'Replace', false);
  if (/needs replacing|needs-replace|broken/i.test(batch.condition ?? '')) {
    return status('replace', 'Replace', false);
  }
  const qualityCheck = dateEnd(batch.qualityChecked);
  if (batch.dateType === 'best-before' && printed && printed < today &&
    !(batch.qualityChecked === true || qualityCheck && qualityCheck >= printed && qualityCheck <= today)) {
    return status('review-quality', 'Review quality', false);
  }
  const review = dateEnd(batch.reviewDate) ?? (batch.dateType === 'review' ? printed : null);
  if (/needs checking|needs-check|needs_check/i.test(batch.condition ?? '')) {
    return status('check-equipment', 'Check equipment', false);
  }
  if (review && review <= today) {
    return { ...status('check-equipment', 'Check equipment'), deadline: review };
  }
  if (deadline && batch.dateType !== 'review' && deadline <= shiftDate(today, 14) && deadline >= today) {
    return status('use-first', 'Use first');
  }
  if (!printed && !afterOpening && !review) return status('unknown', 'Undated');
  return status('ok', 'Recorded');
}

const batchOrder = (a, b, today) => {
  const byDate = (batchStatus(a, today).deadline ?? '9999-12-31')
    .localeCompare(batchStatus(b, today).deadline ?? '9999-12-31');
  return byDate || Number(Boolean(b.openedOn)) - Number(Boolean(a.openedOn));
};

const newId = () => globalThis.crypto?.randomUUID?.() ?? ('stock-' + Date.now() + '-' + Math.random().toString(36).slice(2));

export function applyStockChange(state, action) {
  const id = action.operationId || newId();
  if (list(state.appliedOperations).includes(id)) return state;
  const original = list(state.batches);
  const history = list(state.history);
  const batches = original.map((batch) => ({ ...batch }));
  const today = dateEnd(action.date) ?? localToday();
  const batchIndex = batches.findIndex((entry) => entry.id === action.batchId);
  const selected = batches[batchIndex];
  if (action.batchId && !selected) throw new Error('This batch is no longer in your stockpile.');
  const productId = selected?.productId ?? action.batch?.productId ?? action.productId;
  if (!list(state.products).some((product) => product.id === productId)) throw new Error('Choose an item first.');
  let quantity = action.quantity ?? action.batch?.quantity;
  let location = action.location ?? action.batch?.location ?? selected?.location;
  let resultBatchId = action.batchId;
  if (quantity != null && (!Number.isSafeInteger(quantity) || quantity < 0)) {
    throw new Error('Enter a valid quantity in the item’s units.');
  }
  const add = (batch) => {
    if (batches.some((entry) => entry.id === batch.id)) throw new Error('This batch was already added.');
    batches.push(batch);
    resultBatchId = batch.id;
  };

  switch (action.type) {
    case 'add':
      if (!quantity) throw new Error('Enter an amount greater than zero.');
      add({ ...action.batch, id: action.batch?.id ?? newId(), productId, quantity, location: location ?? '' });
      break;
    case 'check':
    case 'correct':
      if (quantity == null) throw new Error('Enter the corrected amount.');
      if (selected) {
        selected.quantity = quantity;
        delete selected.packCount;
        if (quantity === 0) batches.splice(batchIndex, 1);
      } else if (quantity > 0) {
        add({ id: action.batch?.id ?? newId(), productId, quantity, location: location ?? '' });
      }
      break;
    case 'edit':
      if (!selected) throw new Error('Choose a batch to edit.');
      batches[batchIndex] = { ...selected, ...action.batch, id: selected.id, productId };
      if (quantity === 0) batches.splice(batchIndex, 1);
      break;
    case 'move': {
      if (!selected) throw new Error('Choose a batch to move.');
      quantity ??= selected.quantity;
      if (!quantity || quantity > selected.quantity) throw new Error('Enter an amount that is in the batch.');
      if (location == null || !String(location).trim()) throw new Error('Enter a storage location.');
      if (quantity === selected.quantity) {
        selected.location = location;
      } else {
        selected.quantity -= quantity;
        delete selected.packCount;
        const moved = { ...selected, id: newId(), location, quantity };
        add(moved);
      }
      break;
    }
    case 'dispose':
    case 'use': {
      quantity ??= action.type === 'dispose' ? selected?.quantity : null;
      if (!quantity) throw new Error('Enter an amount greater than zero.');
      const candidates = selected ? [selected] : batches.filter((batch) => batch.productId === productId);
      const eligible = candidates.filter((batch) => action.type === 'dispose' || batchStatus(batch, today).usable);
      eligible.sort((a, b) => batchOrder(a, b, today));
      if (eligible.reduce((total, batch) => total + batch.quantity, 0) < quantity) {
        throw new Error('The usable amount in the selected stock is smaller than that quantity.');
      }
      let remaining = quantity;
      for (const batch of eligible) {
        resultBatchId ??= batch.id;
        location ??= batch.location;
        const used = Math.min(batch.quantity, remaining);
        batch.quantity -= used;
        remaining -= used;
        delete batch.packCount;
        if (batch.quantity === 0) batches.splice(batches.indexOf(batch), 1);
        else if (action.type === 'use' && batch.packState === 'sealed' && positive(batch.packSize, 0) &&
          used % batch.packSize) {
          const leftover = Math.min(batch.quantity, batch.packSize - used % batch.packSize);
          if (leftover === batch.quantity) {
            batch.packState = 'opened';
            batch.openedOn = today;
          } else {
            batch.quantity -= leftover;
            batches.push({ ...batch, id: newId(), quantity: leftover, packState: 'opened', openedOn: today });
          }
        }
        if (remaining === 0) break;
      }
      break;
    }
    default:
      throw new Error('Choose a stock action.');
  }

  const knownBefore = list(state.stockKnown).includes(productId);
  const before = original.filter((batch) => batch.productId === productId);
  const after = batches.filter((batch) => batch.productId === productId);
  const entry = {
    id, type: action.type, date: today, productId, quantity, location, batchId: resultBatchId,
    before, after, knownBefore, actualPricePence: action.actualPricePence, packCount: action.packCount,
  };
  return {
    ...state,
    batches,
    stockKnown: [...new Set([...list(state.stockKnown), productId])],
    appliedOperations: [...list(state.appliedOperations), id],
    history: [...history.slice(-79), entry],
  };
}

export function undoStockChange(state, today = localToday()) {
  const history = list(state.history);
  const index = history.findLastIndex((entry) => entry.type !== 'undo' && !entry.undone);
  if (index < 0) return state;
  const entry = history[index];
  const batches = list(state.batches).filter((batch) => batch.productId !== entry.productId);
  const stockKnown = entry.knownBefore ? state.stockKnown
    : list(state.stockKnown).filter((id) => id !== entry.productId);
  return {
    ...state,
    batches: [...batches, ...entry.before],
    stockKnown,
    history: [
      ...history.map((event, sequence) => sequence === index ? { ...event, undone: true } : event),
      { id: newId(), type: 'undo', date: today, productId: entry.productId, quantity: entry.quantity },
    ],
  };
}

export function methodIssue(method, settings = {}, restrictions = settings.restrictions ?? {}, availableWater = Infinity) {
  if (!method || !METHOD_APPLIANCES.has(method.appliance) ||
    !Number.isSafeInteger(method.water) || method.water < 0 || typeof method.refrigeration !== 'boolean') {
    return 'Confirm the appliance, added water and refrigeration requirements.';
  }
  const appliance = method.appliance;
  if (HOB.includes(appliance) && restrictions.noHob) return 'The hob is unavailable.';
  if (appliance === 'gasHob' && restrictions.noGas) return 'The gas supply is unavailable.';
  if (appliance !== 'none' && appliance !== 'gasHob' && restrictions.powerCut) return 'A power cut makes ' + APPLIANCE[appliance] + ' unavailable.';
  if (appliance !== 'none' && !settings.appliances?.[appliance]) return 'Confirm that you have ' + APPLIANCE[appliance] + ' working.';
  if (method.refrigeration && restrictions.powerCut) return 'A power cut makes refrigeration unavailable.';
  if (method.refrigeration && !settings.appliances?.fridge) return 'Confirm that refrigeration is available.';
  if (method.water && restrictions.noPrepWater) return 'No water is available for preparation.';
  if (method.water > availableWater) return 'There is not enough water set aside for preparation.';
  return null;
}

function scaleMeal(meal, products) {
  const portions = positive(meal.portions, 0);
  const mealYield = positive(meal.yield, portions);
  if (!portions || !mealYield) return { issue: 'Confirm the portions for this meal.' };
  const amounts = new Map();
  for (const ingredient of list(meal.ingredients)) {
    const product = products.get(ingredient.productId);
    if (!product || !positive(ingredient.quantity, 0)) return { issue: 'Confirm the ingredient and its quantity.' };
    if (ingredient.unit && ingredient.unit !== product.unit ||
      ingredient.basis && ingredient.basis !== (product.basis ?? 'net')) {
      return { issue: 'The ingredient and stock use different units or pack bases.' };
    }
    amounts.set(ingredient.productId, (amounts.get(ingredient.productId) ?? 0) + ingredient.quantity);
  }
  if (!amounts.size) return { issue: 'Add the ingredients for this meal.' };
  const method = meal.method && { ...meal.method, water: Number.isSafeInteger(meal.method.water)
    ? Math.ceil(meal.method.water * portions / mealYield) : null };
  const ingredients = [...amounts].map(([productId, amount]) => ({
    productId, quantity: amount * portions / mealYield,
  }));
  return { method, ingredients };
}

function availableBatch(batch, date, refrigerationAvailable, mealMoment) {
  if (batch[AVAILABLE_FROM] && date < batch[AVAILABLE_FROM]) return false;
  if (batch[AVAILABLE_SLOT] && date === batch[AVAILABLE_FROM] &&
    SLOTS.indexOf(mealMoment?.split(':')[1]) < SLOTS.indexOf(batch[AVAILABLE_SLOT])) return false;
  if (!batchStatus(batch, date).usable || batch.refrigeration && !refrigerationAvailable) return false;
  if (!batch.openRefrigeration || !batch.openedOn && batch.packState !== 'opened') return true;
  if (mealMoment && batch.forecastOpenedFor === mealMoment) return true;
  if (!refrigerationAvailable || !batch.openedOn) return false;
  return Number.isSafeInteger(batch.openDays) || batch.openedOn === date;
}

function useStock(pools, productId, quantity, date, refrigerationAvailable, mealMoment) {
  if (!quantity) return 0;
  let remaining = quantity;
  const entries = pools.get(productId) ?? [];
  const batches = entries.filter((batch) => batch.quantity > 0 &&
    availableBatch(batch, date, refrigerationAvailable, mealMoment));
  batches.sort((a, b) => batchOrder(a, b, date));
  for (const batch of batches) {
    const originalQuantity = batch.quantity;
    const used = Math.min(remaining, batch.quantity);
    batch.quantity -= used;
    remaining -= used;
    if (batch.quantity && !batch.openedOn && batch.packState !== 'opened' &&
      (batch.openRefrigeration || Number.isSafeInteger(batch.openDays))) {
      const packSize = positive(batch.packSize, originalQuantity);
      const openedAmount = used % packSize;
      if (openedAmount) {
        const leftover = Math.min(packSize - openedAmount, batch.quantity);
        batch.quantity -= leftover;
        entries.push({ ...batch, quantity: leftover, openedOn: date, packState: 'opened', forecastOpenedFor: mealMoment });
      }
    }
    if (!remaining) break;
  }
  return remaining;
}

function poolStock(batches, products) {
  const pools = new Map();
  for (const batch of batches) {
    const entries = pools.get(batch.productId) ?? [];
    const product = products.get(batch.productId);
    entries.push({
      ...batch,
      openRefrigeration: batch.openRefrigeration ?? product?.openRefrigeration,
      refrigeration: batch.refrigeration ?? product?.refrigeration,
    });
    pools.set(batch.productId, entries);
  }
  return pools;
}

function currentTotal(pools, productId, date, refrigerationAvailable = true) {
  return (pools.get(productId) ?? []).filter((batch) => availableBatch(batch, date, refrigerationAvailable))
    .reduce((total, batch) => total + batch.quantity, 0);
}

function knownStock(state) {
  return new Set([...list(state.stockKnown), ...list(state.batches).map((batch) => batch.productId)]);
}

function hasFoodRequirements(profile) {
  return Boolean(profile?.diet && profile.diet !== 'unrestricted' ||
    list(profile?.avoided).length || list(profile?.allergies).length);
}

function stockpileRows(state, today, products, pools, known, fridge) {
  const settings = state.settings ?? {};
  const people = positive(settings.people, 0);
  const days = positive(settings.goalDays, 3);
  const hidden = new Set(list(settings.hiddenCategories));
  const activeDiners = list(settings.diners).slice(0, people);
  const showFoodExample = people > 0 && settings.path === 'build' && settings.starterFood !== false &&
    !list(state.meals).length && !hasFoodRequirements(settings) && !activeDiners.some(hasFoodRequirements);
  const rows = [];
  for (const product of products.values()) {
    if (product.id === WATER || hidden.has(product.category)) continue;
    const oldKit = product.targetSource === STARTER_KIT_SOURCE && product.category !== 'food';
    if (oldKit && settings.starterKit !== true) continue;
    let target = Math.max(integer(product.target), integer(product.dailyRate) * days);
    let suggested = oldKit;
    const starter = showFoodExample && !target && product.targetSource !== 'Household'
      ? FOOD_STARTERS.get(product.id) : null;
    if (starter) {
      const portion = starter.quantity * people / starterFoodPortions;
      const pack = positive(product.packSize, 1);
      target = product.openRefrigeration ? Math.ceil(portion / pack) * pack * days : Math.ceil(portion * days);
      suggested = true;
    }
    if (!target) continue;
    const unchecked = !known.has(product.id);
    const stored = unchecked ? null : currentTotal(pools, product.id, today, fridge);
    const gap = Math.max(0, target - (stored ?? 0));
    rows.push({ product, target, stored, unchecked, gap, suggested });
  }
  return rows;
}

export function stockpileTargets(state, today = localToday()) {
  const products = new Map(list(state.products).map((product) => [product.id, product]));
  const pools = poolStock(list(state.batches), products);
  const fridge = Boolean(state.settings?.appliances?.fridge && !state.settings?.restrictions?.powerCut);
  return stockpileRows(state, today, products, pools, knownStock(state), fridge);
}

function planDays(meals, people, cycleDays, products, dinerIds) {
  const cycle = Array.from({ length: cycleDays }, () => []);
  for (const meal of meals) {
    const day = positive(meal.day, 1) - 1;
    const slot = String(meal.slot ?? '').toLowerCase();
    if (!SLOTS.includes(slot) || day >= cycleDays) continue;
    cycle[day].push({ meal, slot, ...scaleMeal(meal, products) });
  }
  return cycle.map((rows) => SLOTS.map((slot) => {
    const assigned = rows.filter((row) => row.slot === slot);
    let issue = null;
    if (!assigned.length) issue = 'Plan ' + slot + ' for everyone eating.';
    const ids = assigned.flatMap((row) => list(row.meal.diners).length ? row.meal.diners : dinerIds);
    if (assigned.length && (ids.length !== people || new Set(ids).size !== ids.length ||
      ids.some((id) => !dinerIds.includes(id)))) {
      issue = 'Confirm one ' + slot + ' serving for each diner.';
    }
    return { slot, rows: assigned, issue };
  }));
}

function coverage(days, property) {
  const index = days.findIndex((day) => day[property] !== true);
  if (index < 0) return days.length;
  return index === 0 && days[0][property] == null ? null : index;
}

function roundQuantity(quantity) {
  return Math.ceil(quantity - Number.EPSILON * Math.max(1, quantity) * 4);
}

export function forecast(state, { today = localToday(), restrictions, minimumHorizon = 30, includeTargets = true } = {}) {
  const settings = state.settings ?? {};
  const selectedRestrictions = restrictions ?? settings.restrictions ?? {};
  const people = positive(settings.people, 0);
  const goalDays = positive(settings.goalDays, 3);
  const cycleDays = positive(settings.cycleDays, 1);
  const horizon = Math.max(goalDays, minimumHorizon);
  const waterPerPerson = integer(settings.waterPerPerson, 3000);
  const daily = people * waterPerPerson;
  const waterIsSet = people > 0;
  const shared = settings.sharedWater === true;
  const other = integer(settings.otherWaterPerDay);
  const availablePrep = selectedRestrictions.noPrepWater ? 0 : integer(settings.preparationWater);
  const fridge = Boolean(settings.appliances?.fridge && !selectedRestrictions.powerCut);
  const products = new Map(list(state.products).map((product) => [product.id, product]));
  const batches = list(state.batches);
  const known = knownStock(state);
  const waterKnown = waterIsSet && (known.has(WATER) || daily === 0);
  const goals = new Map();
  const days = [];
  const goalWarnings = [];
  const drinkingPools = poolStock(batches, products);
  const pools = poolStock(batches, products);
  const targets = includeTargets ? stockpileRows(state, today, products, pools, known, fridge) : [];
  const dinerIds = list(settings.diners).length === people && people > 0
    ? settings.diners.map((diner) => diner.id)
    : Array.from({ length: people }, (_, index) => 'diner-' + (index + 1));
  const cycle = planDays(list(state.meals), people, cycleDays, products, dinerIds);
  let preparationRemaining = availablePrep;
  let preparationGoal = 0;
  let allocatedPreparation = 0;
  const stored = waterKnown ? currentTotal(pools, WATER, today, fridge) : null;
  let drinkingRemaining = stored;
  let jointRemaining = stored;
  let finishedDrinking = false;
  let finishedJoint = false;
  let drinkingGap = 0;
  let waterGap = 0;

  const addGap = (productId, quantity, day, slot, reason, unchecked = !known.has(productId)) => {
    if (!quantity || day > goalDays) return;
    const existing = goals.get(productId);
    if (existing) {
      existing.quantity += quantity;
    } else {
      goals.set(productId, { productId, quantity, firstDay: day, slot, reason, unchecked });
    }
  };

  for (let number = 1; number <= horizon; number += 1) {
    const date = shiftDate(today, number - 1);
    const cycleDay = ((number - 1) % cycleDays) + 1;
    const drinkingBeforeDay = currentTotal(drinkingPools, WATER, date, fridge);
    const jointBeforeDay = currentTotal(pools, WATER, date, fridge);
    const drinkingMissing = useStock(drinkingPools, WATER, daily, date, fridge);
    const daysWater = waterKnown ? drinkingMissing === 0 : null;
    const combinedMissing = useStock(pools, WATER, daily + other, date, fridge);
    const jointWater = waterKnown ? combinedMissing === 0 : null;
    if (number <= goalDays) {
      waterGap += combinedMissing;
      drinkingGap += drinkingMissing;
    }
    if (waterKnown && !finishedDrinking) {
      finishedDrinking = drinkingMissing > 0;
      drinkingRemaining = finishedDrinking ? drinkingBeforeDay : drinkingBeforeDay - daily;
    }
    addGap(WATER, combinedMissing, number, 'water', 'Drinking water' + (other ? ' and other uses' : ''));
    const mealResults = [];
    const slots = [];
    let dayPreparation = 0;
    let preparationMissing = 0;
    for (const slot of cycle[cycleDay - 1]) {
      const assignedIngredients = new Map();
      const shortIngredients = new Set();
      let issue = slot.issue;
      let unknown = Boolean(issue);
      let incomplete = false;
      for (const row of slot.rows) {
        const meal = row.meal;
        let reason = row.issue ?? list(meal.issues)[0] ?? (!meal.confirmed ? 'Confirm this meal and its pack labels.' : null);
        let status = reason ? 'unconfirmed' : 'complete';
        let missingPrepWater = 0;
        const missing = [];
        if (!reason) {
          reason = methodIssue(row.method, settings, selectedRestrictions);
          if (reason) status = 'unavailable';
        }
        if (!reason) {
          if (number <= goalDays) preparationGoal += row.method.water;
          const usablePrep = shared ? currentTotal(pools, WATER, date, fridge) : preparationRemaining;
          reason = methodIssue(row.method, settings, selectedRestrictions, usablePrep);
          if (reason) {
            status = shared && !known.has(WATER) ? 'unconfirmed' : 'unavailable';
            if (shared) {
              const gap = row.method.water - usablePrep;
              missingPrepWater = gap;
              addGap(WATER, gap, number, slot.slot, 'Water for ' + meal.name);
              if (number <= goalDays) waterGap += gap;
              preparationMissing += gap;
            }
          }
          if (shared && row.method.water) useStock(pools, WATER, row.method.water, date, fridge);
          if (!reason) {
            if (!shared) preparationRemaining -= row.method.water;
            dayPreparation += row.method.water;
          }
          if (!reason || shared) {
            for (const ingredient of row.ingredients) {
              const previous = assignedIngredients.get(ingredient.productId) ?? 0;
              const total = previous + ingredient.quantity;
              const quantity = roundQuantity(total) - roundQuantity(previous);
              assignedIngredients.set(ingredient.productId, total);
              const gap = useStock(pools, ingredient.productId, quantity, date, fridge, date + ':' + slot.slot);
              if (gap || !quantity && shortIngredients.has(ingredient.productId)) {
                shortIngredients.add(ingredient.productId);
                missing.push({ productId: ingredient.productId, quantity: gap, unchecked: !known.has(ingredient.productId) });
                addGap(ingredient.productId, gap, number, slot.slot, meal.name);
              }
            }
            if (!reason && missing.length) {
              const names = missing.map((item) => products.get(item.productId).name);
              const unchecked = missing.every((item) => item.unchecked);
              reason = (unchecked ? 'Check your stock of ' : 'Missing ') + names.join(', ') + '.';
              status = unchecked ? 'unconfirmed' : 'shortage';
            }
          }
        }
        if (status === 'unconfirmed') unknown = true;
        if (status === 'shortage' || status === 'unavailable') incomplete = true;
        if (issue == null && reason) issue = reason;
        mealResults.push({ meal, status, reason, missing, missingPrepWater });
      }
      slots.push({ slot: slot.slot, complete: incomplete ? false : unknown ? null : true, issue, assigned: !slot.issue });
    }
    const food = slots.some((slot) => slot.complete === false) ? false
      : slots.some((slot) => slot.complete == null) ? null : true;
    const joint = jointWater == null || food == null ? null : jointWater && food;
    if (waterKnown && !finishedJoint) {
      finishedJoint = joint !== true;
      jointRemaining = finishedJoint ? jointBeforeDay : currentTotal(pools, WATER, date, fridge);
    }
    if (number <= goalDays) {
      allocatedPreparation += dayPreparation;
      for (const slot of slots.filter((entry) => entry.complete == null)) {
        goalWarnings.push({ day: number, date, slot: slot.slot, reason: slot.issue });
      }
    }
    days.push({
      date, cycleDay, complete: food, water: daysWater, joint,
      drinkingMissing, waterMissing: combinedMissing, preparation: dayPreparation, preparationMissing,
      slots, meals: mealResults,
    });
  }

  for (const { product, gap, unchecked, suggested } of targets) {
    const prior = goals.get(product.id);
    if (!prior || prior.quantity < gap) {
      if (prior) prior.quantity = gap;
      else addGap(product.id, gap, goalDays, 'stockpile', suggested ? 'Starter suggestion' : 'Stockpile target', unchecked);
    }
  }

  const waterDays = waterKnown ? coverage(days, 'water') : null;
  const foodDays = people ? coverage(days, 'complete') : null;
  const jointDays = waterDays == null || foodDays == null ? null : coverage(days, 'joint');
  const firstFoodDay = days.find((day) => day.complete !== true);
  const firstFoodSlot = firstFoodDay?.slots.find((slot) => slot.complete !== true);
  const limiting = jointDays == null || jointDays >= horizon ? []
    : [
      ...(days[jointDays].waterMissing || days[jointDays].preparationMissing ? ['water'] : []),
      ...(days[jointDays].complete !== true ? ['food'] : []),
    ];
  return {
    today, horizon, goalDays, days, refrigerationAvailable: fridge,
    water: {
      coveredDays: waterDays, known: waterKnown, daily, stored, remaining: drinkingRemaining,
      goal: waterIsSet ? (daily + other) * goalDays + (shared ? preparationGoal : 0) : null,
      gap: waterKnown ? waterGap : null,
      drinkingGap: waterKnown ? drinkingGap : null,
      drinkingGoal: waterIsSet ? daily * goalDays : null, preparationGoal,
      otherGoal: other * goalDays, allocatedPreparation, shared,
    },
    food: { coveredDays: foodDays, known: foodDays != null, firstIssue: firstFoodSlot?.issue ?? null },
    joint: { coveredDays: jointDays, remaining: jointRemaining, limiting },
    targets,
    gaps: [...goals.values()].sort((a, b) => a.firstDay - b.firstDay),
    goalWarnings,
  };
}

const offerOrder = (a, b) => a.costPence - b.costPence || a.extra - b.extra ||
  a.packSize - b.packSize || String(a.offer?.id ?? '').localeCompare(String(b.offer?.id ?? ''));

function choiceFor(gap, packSize, offer = null, packs = Math.ceil(gap / packSize)) {
  const pricePence = offer?.pricePence ?? null;
  return {
    packSize, offer, packs, extra: Math.max(0, packSize * packs - gap),
    pricePence, costPence: pricePence == null ? null : packs * pricePence,
    unitPricePence: pricePence == null ? null : pricePence / packSize,
    separatePacks: packs > Math.ceil(gap / packSize),
  };
}

function requiredPacks(product, quantity, packSize, plan, firstDay = 1, lastDay = plan.goalDays) {
  const aggregate = Math.ceil(quantity / packSize);
  if (!product.openRefrigeration) return aggregate;
  let separatelySealed = 0;
  for (const day of plan.days.slice(firstDay - 1, lastDay)) {
    const portions = new Map();
    for (const meal of day.meals) {
      const time = plan.refrigerationAvailable ? 'day' : meal.meal.slot;
      const needed = meal.missing.filter((item) => item.productId === product.id)
        .reduce((total, item) => total + item.quantity, 0);
      portions.set(time, (portions.get(time) ?? 0) + needed);
    }
    separatelySealed += [...portions.values()].reduce((sum, needed) => sum + Math.ceil(needed / packSize), 0);
  }
  return Math.max(aggregate, separatelySealed);
}

function firstDayNeeds(plan) {
  const byDay = new Map();
  const add = (dayNeeds, productId, amount) => {
    if (amount) dayNeeds.set(productId, (dayNeeds.get(productId) ?? 0) + amount);
  };
  for (let index = 0; index < plan.goalDays; index += 1) {
    const day = plan.days[index];
    const dayNeeds = new Map();
    if (plan.water.known) add(dayNeeds, WATER, day.waterMissing + (day.preparationMissing ?? 0));
    for (const meal of day.meals) {
      for (const item of meal.missing) {
        if (!item.unchecked) add(dayNeeds, item.productId, item.quantity);
      }
    }
    byDay.set(index + 1, dayNeeds);
  }
  for (const gap of plan.gaps) {
    if (!gap.unchecked && !byDay.get(gap.firstDay)?.has(gap.productId)) {
      add(byDay.get(gap.firstDay), gap.productId, gap.quantity);
    }
  }
  return byDay;
}

function touchesFirstShortage(purchases, firstShortage) {
  return purchases.some((purchase) => firstShortage?.has(purchase.productId));
}

function projectPurchase(state, plan, purchases, today, firstShortage) {
  const additions = purchases.map(({ productId, packSize, packs }, index) => ({
    id: 'projected-' + index, productId, quantity: packSize * packs, packSize,
  }));
  const next = forecast({ ...state, batches: [...list(state.batches), ...additions] }, { today });
  const rest = new Map(next.gaps.map((gap) => [gap.productId, gap.quantity]));
  const bought = new Set(purchases.map((purchase) => purchase.productId));
  return {
    waterDays: next.water.coveredDays, foodDays: next.food.coveredDays, jointDays: next.joint.coveredDays,
    improvesFirstDay: touchesFirstShortage(purchases, firstShortage),
    coveredQuantity: plan.gaps.filter((gap) => bought.has(gap.productId)).reduce((sum, gap) =>
      sum + Math.max(0, gap.quantity - (rest.get(gap.productId) ?? 0)), 0),
  };
}

function recommend(rows, budgetPence, byDay, plan) {
  if (!(budgetPence > 0)) return null;
  const comparable = rows.filter((row) => !row.unchecked && row.choices.some((choice) =>
    choice.pricePence != null && choice.pricePence <= budgetPence));
  if (!comparable.length) return null;
  const firstDay = Math.min(...comparable.map((row) => row.firstDay));
  const budgeted = comparable.filter((row) => row.firstDay === firstDay);
  const needs = byDay.get(firstDay);
  const purchases = [];
  const singles = [];

  for (const row of budgeted) {
    const need = needs.get(row.productId) ?? row.quantity;
    const choices = row.choices.filter((choice) => choice.pricePence != null && choice.pricePence <= budgetPence);
    const target = choices.map(({ offer, packSize }) =>
      ({ productId: row.productId, ...choiceFor(need, packSize, offer,
        requiredPacks(row.product, need, packSize, plan, firstDay, firstDay)) })).sort(offerOrder)[0];
    if (target) purchases.push(target);
    for (const { offer, packSize } of choices) {
      singles.push({ productId: row.productId, ...choiceFor(need, packSize, offer, 1) });
    }
  }

  const bundleCost = purchases.reduce((total, choice) => total + choice.costPence, 0);
  const fillsDay = purchases.length === needs.size && bundleCost <= budgetPence;
  const selected = fillsDay ? purchases : [singles.sort(offerOrder)[0]];
  return {
    purchases: selected,
    costPence: selected.reduce((total, choice) => total + choice.costPence, 0),
    surplus: selected.reduce((total, choice) => total + choice.extra, 0),
    partial: !fillsDay,
  };
}

export function shopping(state, {
  today = localToday(),
  budgetPence = state.settings?.budgetPence ?? state.budgetPence ?? null,
  includeEffects = true,
} = {}) {
  const plan = forecast(state, { today });
  const productMap = new Map(list(state.products).map((product) => [product.id, product]));
  const byDay = firstDayNeeds(plan);
  const firstShortage = [...byDay.values()].find((amounts) => amounts.size);
  const rows = plan.gaps.flatMap((gap) => {
    const product = productMap.get(gap.productId);
    if (!product) return [];
    const selectedPack = positive(state.shoppingPackChoices?.[product.id], 0);
    const defaultPack = positive(product.packSize, product.unit === 'count' ? 1 : gap.quantity);
    const offers = list(state.offers).filter((offer) => offer.productId === product.id &&
      positive(offer.packSize, 0) > 0 && integer(offer.pricePence, -1) >= 0);
    const sizes = new Set([defaultPack, selectedPack, ...list(product.packSizes)].filter((size) => positive(size, 0)));
    const choices = offers.map((offer) => choiceFor(gap.quantity, offer.packSize, offer,
      requiredPacks(product, gap.quantity, offer.packSize, plan)));
    for (const size of sizes) {
      if (!offers.some((offer) => offer.packSize === size)) {
        choices.push(choiceFor(gap.quantity, size, null, requiredPacks(product, gap.quantity, size, plan)));
      }
    }
    choices.sort((a, b) => (a.pricePence == null) - (b.pricePence == null) || offerOrder(a, b));
    return [{ ...gap, product, selectedPack, defaultPack, choices }];
  });
  const actualBudget = integer(budgetPence, null);
  const recommendation = recommend(rows, actualBudget, byDay, plan);
  if (recommendation) {
    recommendation.partial ||= !touchesFirstShortage(recommendation.purchases, firstShortage);
    recommendation.effect = includeEffects
      ? projectPurchase(state, plan, recommendation.purchases, today, firstShortage) : null;
  }
  for (const row of rows) {
    const recommended = recommendation?.purchases.find((purchase) => purchase.productId === row.productId);
    const chosen = row.selectedPack ? row.choices.find((choice) => choice.packSize === row.selectedPack)
      : recommended ? row.choices.find((choice) => choice.offer?.id === recommended.offer?.id)
        : row.choices.find((choice) => choice.packSize === row.defaultPack);
    for (const choice of row.choices) {
      choice.effect = includeEffects
        ? projectPurchase(state, plan, [{ ...choice, productId: row.productId }], today, firstShortage) : null;
    }
    Object.assign(row, chosen ?? row.choices[0]);
    delete row.selectedPack;
    delete row.defaultPack;
  }
  const checked = rows.filter((row) => !row.unchecked);
  const priced = checked.filter((row) => row.costPence != null);
  return {
    rows, budgetPence: actualBudget, recommendation, forecast: plan,
    pricedSubtotal: priced.reduce((total, row) => total + row.costPence, 0),
    pricedCount: priced.length,
    unknownCount: checked.length - priced.length,
    uncheckedCount: rows.length - checked.length,
  };
}

const PACK_SEARCH_LIMIT = 50_000;
const BUDGET_DAY_WORK_LIMIT = 3660;

function commonFactor(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

function bestSinglePack(offers, quantity, budget) {
  const choices = offers.map((offer) => choiceFor(quantity, offer.packSize, offer))
    .filter((choice) => choice.costPence <= budget).sort(offerOrder);
  return choices.length ? [choices[0]] : null;
}

function selectedPacks(offers, previous, target, distance) {
  const counts = new Map();
  for (let cursor = target; cursor > 0;) {
    const index = previous[cursor];
    counts.set(index, (counts.get(index) ?? 0) + 1);
    cursor -= distance(offers[index]);
  }
  return [...counts].map(([index, packs]) => choiceFor(
    offers[index].packSize * packs, offers[index].packSize, offers[index], packs));
}

function bySpend(offers, budget, step) {
  const size = Math.floor(budget / step);
  const maxima = new Float64Array(size + 1).fill(-Infinity);
  const previous = new Int32Array(size + 1);
  const distance = (offer) => offer.pricePence / step;
  const records = [0];
  maxima[0] = 0;
  for (let spend = 1; spend <= size; spend += 1) {
    offers.forEach((offer, index) => {
      const last = spend - distance(offer);
      if (last < 0) return;
      const quantity = maxima[last] + offer.packSize;
      if (quantity > maxima[spend]) {
        maxima[spend] = quantity;
        previous[spend] = index;
      }
    });
    if (maxima[spend] > maxima[records.at(-1)]) records.push(spend);
  }
  return (quantity) => {
    let low = 0;
    let high = records.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (maxima[records[middle]] < quantity) low = middle + 1;
      else high = middle;
    }
    return low === records.length ? null : selectedPacks(offers, previous, records[low], distance);
  };
}

function byQuantity(offers, budget, quantityLimit, step) {
  const size = Math.floor(quantityLimit / step);
  const prices = new Float64Array(size + 1).fill(Infinity);
  const previous = new Int32Array(size + 1);
  const bestAtLeast = new Int32Array(size + 1);
  const distance = (offer) => offer.packSize / step;
  prices[0] = 0;
  for (let amount = 1; amount <= size; amount += 1) {
    offers.forEach((offer, index) => {
      const last = amount - distance(offer);
      if (last < 0) return;
      const price = prices[last] + offer.pricePence;
      if (price < prices[amount] && price <= budget) {
        prices[amount] = price;
        previous[amount] = index;
      }
    });
  }
  let best = size;
  for (let amount = size; amount >= 0; amount -= 1) {
    if (prices[amount] <= prices[best]) best = amount;
    bestAtLeast[amount] = best;
  }
  return (quantity) => {
    const target = bestAtLeast[Math.ceil(quantity / step)];
    return target != null && prices[target] <= budget ? selectedPacks(offers, previous, target, distance) : null;
  };
}

function makePackSearch(offers, budget, maxQuantity) {
  const choices = offers.filter((offer) => offer.pricePence <= budget);
  if (choices.length < 2) {
    return { get: (quantity) => bestSinglePack(choices, quantity, budget), limited: false };
  }
  const single = bestSinglePack(choices, maxQuantity, budget);
  const spendLimit = single ? single[0].costPence : budget;
  const spendStep = choices.reduce((factor, offer) => commonFactor(factor, offer.pricePence), 0);
  const quantityStep = choices.reduce((factor, offer) => commonFactor(factor, offer.packSize), 0);
  const quantityLimit = maxQuantity + Math.max(...choices.map((offer) => offer.packSize)) - 1;
  const spendStates = Math.floor(spendLimit / spendStep);
  const quantityStates = Math.floor(quantityLimit / quantityStep);
  if (Math.min(spendStates, quantityStates) > PACK_SEARCH_LIMIT) {
    return { get: (quantity) => bestSinglePack(choices, quantity, budget), limited: true };
  }
  const get = spendStates <= quantityStates ? bySpend(choices, spendLimit, spendStep)
    : byQuantity(choices, budget, quantityLimit, quantityStep);
  return { get, limited: false };
}

function knownMealDay(day) {
  return day.slots.every((slot) => slot.assigned) && day.meals.every((meal) =>
    meal.status !== 'unconfirmed' && meal.missing.every((item) => !item.unchecked));
}

function budgetDemand(plan, days, products, mode) {
  const groups = new Map();
  const add = (productId, quantity, date, slot) => {
    if (!quantity) return;
    const key = JSON.stringify([productId, date, slot]);
    const group = groups.get(key) ?? { productId, quantity: 0, date, slot };
    group.quantity += quantity;
    groups.set(key, group);
  };
  for (const day of plan.days.slice(0, days)) {
    const water = mode === 'joint' ? day.waterMissing + day.preparationMissing : day.drinkingMissing;
    add(WATER, water);
    if (mode === 'water') continue;
    for (const { meal, missing } of day.meals) {
      for (const item of missing) {
        const separate = products.get(item.productId)?.openRefrigeration;
        add(item.productId, item.quantity, separate ? day.date : undefined,
          separate && !plan.refrigerationAvailable ? meal.slot : undefined);
      }
    }
  }
  return [...groups.values()];
}

function budgetDayBound(water, waterOffers, budget, requestedHorizon) {
  const paid = waterOffers.filter((offer) => offer.pricePence > 0);
  const affordable = paid.filter((offer) => offer.pricePence <= budget);
  const funds = BigInt(budget);
  const affordableWater = affordable.reduce((upper, offer) => {
    const packSize = BigInt(offer.packSize);
    const price = BigInt(offer.pricePence);
    const volume = affordable.length === 1 ? funds / price * packSize : funds * packSize / price;
    return volume > upper ? volume : upper;
  }, 0n);
  // The best unit price supplies an upper bound. Whole-pack search verifies any claimed days.
  const totalDays = (BigInt(water.stored) + affordableWater) / BigInt(water.daily);
  const searchLimit = BigInt(BUDGET_DAY_WORK_LIMIT);
  const hasFreePack = waterOffers.some((offer) => offer.pricePence === 0);
  if (requestedHorizon && requestedHorizon <= BUDGET_DAY_WORK_LIMIT && BigInt(requestedHorizon) <= totalDays) {
    return { days: requestedHorizon, limitedBy: 'horizon' };
  }
  if (totalDays > searchLimit) return { days: BUDGET_DAY_WORK_LIMIT, limitedBy: 'search-limit' };
  return {
    days: Number(totalDays),
    limitedBy: hasFreePack ? 'free-packs' : paid.length || budget === 0 ? 'budget' : 'unpriced',
  };
}

/**
 * Estimate a confirmed number of whole days using recorded stock and saved pack prices.
 * This projects purchases without modifying the household state.
 */
export function budgetCoverage(state, {
  today = localToday(),
  budgetPence = state.settings?.budgetPence ?? state.budgetPence ?? null,
  horizon,
} = {}) {
  const budget = integer(budgetPence, null);
  if (budget == null) return null;
  const requestedHorizon = positive(horizon, 0);
  const project = (days, batches = state.batches) => forecast({
    ...state, batches, settings: { ...state.settings, goalDays: Math.max(1, days) },
  }, { today, minimumHorizon: 1, includeTargets: false });
  const firstDay = project(1);
  const mode = knownMealDay(firstDay.days[0]) ? 'joint' : 'water';
  const result = {
    days: null, mode, horizon: requestedHorizon || null, stockDays: null, spendPence: null,
    budgetPence: budget, purchases: [], limitedBy: 'stock-check',
  };
  if (!firstDay.water.known) return result;
  if (!firstDay.water.daily) return { ...result, limitedBy: 'water-allowance' };

  const offers = list(state.offers).filter((offer) => positive(offer.packSize, 0) && integer(offer.pricePence, -1) >= 0)
    .sort((a, b) => a.packSize - b.packSize || a.pricePence - b.pricePence || String(a.id).localeCompare(String(b.id)));
  const bound = budgetDayBound(firstDay.water, offers.filter((offer) => offer.productId === WATER), budget, requestedHorizon);
  result.horizon = requestedHorizon || bound.days;
  result.limitedBy = bound.limitedBy;

  const coverageOf = (model) => model[mode].coveredDays ?? 0;
  const plan = bound.days > 1 ? project(bound.days) : firstDay;
  const stockDays = Math.min(bound.days, coverageOf(plan));
  result.stockDays = stockDays;
  result.days = stockDays;
  result.spendPence = 0;
  if (stockDays === bound.days) return result;

  const firstBlocked = mode === 'joint' ? plan.days.findIndex((day) =>
    !knownMealDay(day) || day.meals.some((meal) => meal.status === 'unavailable' && !meal.missingPrepWater)) : -1;
  const maxDays = firstBlocked < 0 ? bound.days : firstBlocked;
  const products = new Map(list(state.products).map((product) => [product.id, product]));
  const waterProduct = products.get(WATER);
  const verifyMealsOrStorage = mode === 'joint' || waterProduct?.refrigeration || waterProduct?.openRefrigeration;
  const upperGroups = budgetDemand(plan, maxDays, products, mode);
  const maxAmounts = new Map();
  for (const group of upperGroups) {
    maxAmounts.set(group.productId, Math.max(maxAmounts.get(group.productId) ?? 0, group.quantity));
  }
  const searches = new Map();
  for (const [id, quantity] of maxAmounts) {
    const matching = offers.filter((offer) => offer.productId === id);
    const paid = matching.filter((offer) => offer.pricePence > 0);
    searches.set(id, { ...makePackSearch(paid, budget, quantity), priced: paid.length > 0, free: paid.length < matching.length });
  }

  function tryDays(days) {
    let spendPence = 0;
    let limitedSearch = false;
    const purchases = [];
    const batches = [];
    for (const group of budgetDemand(plan, days, products, mode)) {
      const search = searches.get(group.productId);
      if (!search?.priced) return { limitedBy: search?.free ? 'free-packs' : 'unpriced' };
      limitedSearch ||= search.limited;
      const choices = search.get(group.quantity);
      if (!choices) return { limitedBy: search.limited ? 'search-limit' : search.free ? 'free-packs' : 'budget' };
      for (const choice of choices) {
        spendPence += choice.costPence;
        if (spendPence > budget) return { limitedBy: limitedSearch ? 'search-limit' : search.free ? 'free-packs' : 'budget' };
        purchases.push({ ...choice, productId: group.productId });
        batches.push({
          id: 'budget-estimate-' + batches.length, productId: group.productId,
          quantity: choice.packSize * choice.packs, packSize: choice.packSize,
          [AVAILABLE_FROM]: group.date, [AVAILABLE_SLOT]: group.slot,
        });
      }
    }
    // Newly bought shelf-stable water fills cumulative drinking deficits directly.
    if (verifyMealsOrStorage) {
      const simulation = project(days, [...list(state.batches), ...batches]);
      if (coverageOf(simulation) < days) return { limitedBy: 'meal-plan' };
    }
    return { days, spendPence, purchases };
  }

  let lower = stockDays + 1;
  let upper = maxDays;
  while (lower <= upper) {
    const days = Math.floor((lower + upper) / 2);
    const attempt = tryDays(days);
    if (attempt.days) {
      Object.assign(result, attempt);
      lower = days + 1;
    } else {
      upper = days - 1;
    }
  }
  if (result.days < maxDays) result.limitedBy = tryDays(result.days + 1).limitedBy ?? 'budget';
  else if (maxDays < bound.days) result.limitedBy = 'meal-plan';
  return result;
}

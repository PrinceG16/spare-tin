import { products } from './catalogue.js';
import { dateEnd } from './engine.js';

const storageKey = 'spare-tin:plan';
const backupFormat = 'spare-tin';
const schemaVersion = 1;
export const maxBackupBytes = 4 * 1024 * 1024;
export const maxGoalDays = 366;

export function freshState() {
  return {
    settings: {
      path: 'build', people: 1, goalDays: 3, waterPerPerson: 3000, otherWaterPerDay: 0,
      sharedWater: true, preparationWater: 0, cycleDays: 1, nation: '', budgetPence: null,
      appliances: {}, restrictions: {}, hiddenCategories: [], manualNeeds: {}, diners: [],
      diet: 'unrestricted', avoided: [], allergies: [], cuisines: [], reviewDate: '',
      starterFood: true, starterKit: false,
    },
    products: structuredClone(products),
    batches: [],
    meals: [],
    offers: [],
    stockKnown: [],
    appliedOperations: [],
    history: [],
    shoppingPackChoices: {},
    shoppingPlanned: {},
  };
}

export function backupText(state) {
  return JSON.stringify({
    format: backupFormat, version: schemaVersion, savedAt: new Date().toISOString(), plan: state,
  });
}

export function saveState(state) {
  const json = backupText(state);
  if (new Blob([json]).size > maxBackupBytes) throw new Error('Your device plan is too large to save.');
  localStorage.setItem(storageKey, json);
}

export function loadState() {
  const saved = localStorage.getItem(storageKey);
  return saved === null ? freshState() : readBackup(saved).plan;
}

export function eraseState() {
  localStorage.removeItem(storageKey);
}

const plain = value => value != null && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit = 2000) => typeof value === 'string' && value.length <= limit;
const integer = (value, min = 0, max = 1_000_000_000) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const oneOf = (value, options) => options.includes(value);
const optional = (value, validator) => value == null || validator(value);
const boolean = value => typeof value === 'boolean';
const date = value => value === '' || Boolean(dateEnd(value));
const textArray = values => Array.isArray(values) && values.every(value => text(value));

function safeTree(value, depth = 0) {
  if (depth > 16) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 20_000;
  if (Array.isArray(value)) return value.every(entry => safeTree(entry, depth + 1));
  if (!plain(value)) return false;
  return Object.entries(value).every(([key, entry]) =>
    !['__proto__', 'constructor', 'prototype'].includes(key) &&
    text(key, 250) && safeTree(entry, depth + 1));
}

function uniqueRecords(records, validate) {
  if (!Array.isArray(records)) return false;
  const seen = new Set();
  return records.every(record => {
    if (!plain(record) || !text(record.id, 250) || !record.id || seen.has(record.id) || !validate(record)) return false;
    seen.add(record.id);
    return true;
  });
}

const booleanMap = value => plain(value) && Object.values(value).every(entry => typeof entry === 'boolean');
const manualCheck = value => plain(value) && typeof value.enabled === 'boolean' &&
  typeof value.complete === 'boolean' && optional(value.note, text);
const prepNames = ['none', 'gasHob', 'electricHob', 'microwave', 'kettle'];
function validMethod(value) {
  return plain(value) && optional(value.appliance, name => oneOf(name, ['', ...prepNames])) &&
    optional(value.water, integer) && optional(value.refrigeration, entry => typeof entry === 'boolean');
}

function validSettings(settings) {
  return plain(settings) && oneOf(settings.path, [null, '', 'build', 'record']) &&
    integer(settings.people, 0, 50) && integer(settings.goalDays, 1, maxGoalDays) &&
    integer(settings.waterPerPerson) && integer(settings.otherWaterPerDay) &&
    integer(settings.preparationWater) && integer(settings.cycleDays, 1, 14) &&
    typeof settings.sharedWater === 'boolean' &&
    oneOf(settings.nation, ['', 'england', 'scotland', 'wales', 'northern-ireland']) &&
    optional(settings.budgetPence, integer) && optional(settings.reviewDate, date) &&
    optional(settings.starterFood, boolean) && optional(settings.starterKit, boolean) &&
    booleanMap(settings.appliances) && booleanMap(settings.restrictions) &&
    ['hiddenCategories', 'avoided', 'allergies', 'cuisines'].every(key => optional(settings[key], textArray)) &&
    optional(settings.diners, entries => uniqueRecords(entries, diner =>
      optional(diner.diet, value => oneOf(value, ['', 'unrestricted', 'vegetarian', 'vegan'])) &&
      optional(diner.avoided, textArray) && optional(diner.allergies, textArray))) &&
    optional(settings.manualNeeds, entries => plain(entries) && Object.values(entries).every(manualCheck));
}

function validPlan(plan) {
  if (!plain(plan) || !validSettings(plan.settings) || !uniqueRecords(plan.products, product =>
    text(product.name) && product.name.trim() && text(product.category) &&
    oneOf(product.unit, ['ml', 'g', 'count']) &&
    optional(product.basis, value => oneOf(value, ['', 'net', 'drained'])) &&
    optional(product.packSize, integer) && optional(product.target, integer) &&
    optional(product.dailyRate, integer))) return false;
  const productIds = new Set(plan.products.map(product => product.id));
  if (!productIds.has('water') || plan.products.find(product => product.id === 'water').unit !== 'ml') return false;
  const productExists = value => productIds.has(value);
  const validBatch = batch => productExists(batch.productId) && integer(batch.quantity, 1) &&
    optional(batch.location, text) &&
    optional(batch.dateType, value => oneOf(value, ['', 'use-by', 'best-before', 'expiry', 'review'])) &&
    ['date', 'reviewDate', 'openedOn'].every(key => optional(batch[key], date)) &&
    optional(batch.openDays, value => integer(value, 0, 3650));
  if (!uniqueRecords(plan.batches, validBatch) ||
    !uniqueRecords(plan.meals, meal =>
      text(meal.name) && meal.name.trim() && integer(meal.day, 1, 14) &&
      oneOf(meal.slot, ['breakfast', 'lunch', 'dinner']) && optional(meal.portions, value => integer(value, 0, 250)) &&
      optional(meal.yield, value => integer(value, 1, 250)) &&
      optional(meal.diners, textArray) && optional(meal.issues, textArray) &&
      typeof meal.confirmed === 'boolean' && optional(meal.method, validMethod) &&
      Array.isArray(meal.ingredients) && meal.ingredients.every(entry => plain(entry) &&
        productExists(entry.productId) && integer(entry.quantity, 1))) ||
    !uniqueRecords(plan.offers, offer => productExists(offer.productId) &&
      integer(offer.packSize, 1) && optional(offer.pricePence, integer) && optional(offer.priceDate, date)) ||
    !textArray(plan.stockKnown) || !plan.stockKnown.every(productExists) || !textArray(plan.appliedOperations)) return false;
  const recordedBatches = (rows, id) => uniqueRecords(rows, batch => batch.productId === id && validBatch(batch));
  return uniqueRecords(plan.history, entry => productExists(entry.productId) && optional(entry.date, date) &&
    (entry.type === 'undo' ||
      oneOf(entry.type, ['add', 'check', 'correct', 'edit', 'move', 'dispose', 'use']) &&
      typeof entry.knownBefore === 'boolean' &&
      recordedBatches(entry.before, entry.productId) && recordedBatches(entry.after, entry.productId))) &&
    optional(plan.shoppingPackChoices, choices =>
      plain(choices) && Object.values(choices).every(value => integer(value, 1))) &&
    optional(plan.shoppingPlanned, booleanMap);
}

export function readBackup(raw) {
  if (typeof raw !== 'string' || new Blob([raw]).size > maxBackupBytes) {
    throw new Error('Choose a Spare Tin backup under 4 MB.');
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('This file is not a readable Spare Tin backup.');
  }
  if (!plain(data) || data.format !== backupFormat || data.version !== schemaVersion) {
    throw new Error('This backup format is not supported by this version of Spare Tin.');
  }
  if (!safeTree(data) || !text(data.savedAt, 100) || !Number.isFinite(Date.parse(data.savedAt)) ||
    !validPlan(data.plan)) {
    throw new Error('The backup contains an invalid plan. Your device copy is still available.');
  }
  const defaults = freshState();
  const saved = data.plan.settings;
  const settings = {
    ...defaults.settings,
    ...saved,
    people: saved.people || defaults.settings.people,
    path: saved.path || defaults.settings.path,
  };
  return { savedAt: data.savedAt, plan: { ...defaults, ...data.plan, settings } };
}

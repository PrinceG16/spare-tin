import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyStockChange, forecast } from '../web/engine.js';
import { backupText, freshState, readBackup } from '../web/state.js';

test('backup retains batch details and idempotence across a restore', () => {
  const today = '2026-12-03';
  const state = freshState();
  state.settings.people = 2;
  state.settings.path = 'build';
  const purchase = {
    operationId: 'water-order', type: 'add', productId: 'water', date: today, actualPricePence: 240,
    batch: { id: 'water-under-stairs', productId: 'water', quantity: 12000, location: 'Under the stairs',
      dateType: 'best-before', date: '2027-09', packSize: 2000, packState: 'sealed' },
  };
  const recorded = applyStockChange(state, purchase);
  const saved = backupText(recorded);
  const restored = readBackup(saved).plan;
  assert.deepEqual(restored.batches, recorded.batches);
  assert.equal(restored.history[0].actualPricePence, 240);
  assert.equal(forecast(restored, { today }).water.coveredDays, 2);
  assert.equal(applyStockChange(restored, purchase), restored);
  assert.deepEqual(readBackup(saved).plan.batches, restored.batches);
});

test('rejects invalid backups before replacing the local plan', () => {
  const good = JSON.parse(backupText(freshState()));
  assert.throws(() => readBackup('{bad'), /readable/);
  assert.throws(() => readBackup(JSON.stringify({ ...good, version: 99 })), /format/);
  const orphanBatch = { id: '1', productId: 'missing', quantity: 8 };
  assert.throws(() => readBackup(JSON.stringify({ ...good, plan: { ...good.plan, batches: [orphanBatch] } })), /invalid/);
  assert.throws(() => readBackup(JSON.stringify({ ...good, plan: { ...good.plan, settings: {
    ...good.plan.settings, goalDays: 10000,
  } } })), /invalid/);
});

test('an older plan opens with a visible default goal and keeps its cupboard counts', () => {
  const legacy = freshState();
  legacy.settings.people = 0;
  legacy.settings.path = 'record';
  delete legacy.settings.starterFood;
  const recorded = applyStockChange(legacy, {
    operationId: 'older-bottle', type: 'add', productId: 'water', date: '2026-12-03',
    batch: { id: 'bottle', productId: 'water', quantity: 2000, location: 'Cupboard' },
  });
  const restored = readBackup(backupText(recorded)).plan;
  assert.equal(restored.settings.people, 1);
  assert.equal(restored.settings.goalDays, 3);
  assert.equal(restored.settings.path, 'record');
  assert.deepEqual(restored.batches, recorded.batches);
  assert.deepEqual(restored.stockKnown, ['water']);
  assert.deepEqual(freshState().stockKnown, []);
});

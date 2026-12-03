import { forecast } from './engine.js';
import { renderPlan, bindPlan } from './plan.js';
import { renderStock, bindStock } from './stock.js';
import { renderShopping, bindShopping } from './shopping.js';
import { printContents } from './print.js';
import { backupText, eraseState, freshState, loadState, readBackup, saveState, maxBackupBytes } from './state.js';
import { escape, formatDate, localDate, syncQuantityStepper } from './ui.js';

const screens = {
  plan: [renderPlan, bindPlan],
  stock: [renderStock, bindStock],
  shopping: [renderShopping, bindShopping],
};
const root = document.querySelector('#screen');
const dialog = document.querySelector('#dialog');
const dialogContent = document.querySelector('#dialog-content');
const offline = document.querySelector('#offline-status');
const toastArea = document.querySelector('#toast');
const backupFile = document.querySelector('#backup-file');
const native = window.SpareTinAndroid;
const ui = { tab: 'plan' };
let state;
let loadIssue = false;
let dialogOpener;
let toastTimer;
let shownDate;
let browserOfflineReady = false;

try {
  state = loadState();
} catch {
  state = freshState();
  loadIssue = true;
}

const requestedTab = location.hash.slice(1);
if (Object.hasOwn(screens, requestedTab)) ui.tab = requestedTab;
else if (state.settings.path && state.batches.length) ui.tab = 'stock';

function toast(message) {
  window.clearTimeout(toastTimer);
  toastArea.textContent = message;
  toastTimer = window.setTimeout(() => { toastArea.textContent = ''; }, 5000);
}

function showDialog(title, html, setup) {
  if (!dialog.open) dialogOpener = document.activeElement;
  document.querySelector('#dialog-title').textContent = title;
  dialogContent.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  setup?.(dialogContent);
  const initial = dialogContent.querySelector('[autofocus]') ?? document.querySelector('#close-dialog');
  initial.focus({ preventScroll: true });
}

function closeDialog() {
  if (dialog.open) dialog.close();
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  dialogContent.replaceChildren();
  const opener = dialogOpener?.isConnected ? dialogOpener
    : dialogOpener?.id ? document.getElementById(dialogOpener.id) : null;
  (opener ?? root).focus({ preventScroll: true });
  dialogOpener = undefined;
});

function commit(update, options = {}) {
  try {
    const next = typeof update === 'function' ? structuredClone(state) : update;
    const updated = typeof update === 'function' ? update(next) ?? next : next;
    saveState(updated);
    state = updated;
  } catch (error) {
    const message = error.name === 'QuotaExceededError'
      ? 'This device has no space left for that change. Make a backup before clearing storage.'
      : error.message || 'The change could not be saved on this device.';
    toast(message);
    return false;
  }
  if (options.render !== false) render();
  return true;
}

function go(tab) {
  if (!Object.hasOwn(screens, tab)) return;
  closeDialog();
  ui.tab = tab;
  if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  root.focus({ preventScroll: true });
}

function copyText(text) {
  if (native) {
    native.copyText(text);
    return;
  }
  const manualCopy = () => {
    showDialog('Copy shopping list', `<label>Shopping list
      <textarea readonly autofocus>${escape(text)}</textarea></label>`, content => {
      const area = content.querySelector('textarea');
      area.focus();
      area.select();
    });
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => toast('Shopping list copied.'), manualCopy);
  } else {
    manualCopy();
  }
}

function openLink(destination) {
  let url;
  try {
    url = new URL(destination);
  } catch {
    toast('There is no link available for this item.');
    return false;
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    toast('This link needs a valid HTTPS address.');
    return false;
  }
  if (native) {
    native.openLink(url.href);
    return true;
  }
  if (!navigator.onLine) {
    toast('You’re offline. Open the link when you have a connection.');
    return false;
  }
  window.open(url.href, '_blank', 'noopener,noreferrer');
  return true;
}

function printPlan() {
  if (loadIssue) return;
  updatePrint();
  closeDialog();
  if (native) window.requestAnimationFrame(() => native.printPlan());
  else window.print();
}

function updatePrint() {
  const today = localDate();
  document.querySelector('#print-plan').innerHTML = printContents(state, forecast(state, { today }), today);
}

function render() {
  const focusedId = root.contains(document.activeElement) ? document.activeElement.id : '';
  const today = localDate();
  shownDate = today;
  for (const link of document.querySelectorAll('.bottom-nav a[data-tab]')) {
    if (link.dataset.tab === ui.tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (loadIssue) {
    root.innerHTML = `<section class="card stack"><h1>Your device plan couldn’t open</h1>
      <p>Restore a Spare Tin backup or erase the local copy to start again.</p>
      <button class="button primary" id="recovery-settings" type="button">Open device settings</button>
    </section>`;
    root.querySelector('#recovery-settings').addEventListener('click', deviceSettings);
    return;
  }
  const [template, bind] = screens[ui.tab];
  const ctx = {
    state, projection: forecast(state, { today }), ui, root, render, commit, go, showDialog,
    closeDialog, toast, copyText, openLink, printPlan, today,
  };
  root.innerHTML = template(ctx);
  bind(ctx);
  if (focusedId && !dialog.open) document.getElementById(focusedId)?.focus({ preventScroll: true });
}

function downloadBackup() {
  if (loadIssue) return;
  const json = backupText(state);
  if (native) {
    native.saveBackup(json);
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'spare-tin-' + localDate() + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function previewRestore(text) {
  let backup;
  try {
    backup = readBackup(text);
  } catch (error) {
    toast(error.message);
    return;
  }
  const plan = backup.plan;
  const list = [
    [plan.settings.people, 'people in the plan'],
    [plan.batches.length, 'stock batches'],
    [plan.meals.length, 'meal entries'],
  ];
  showDialog('Restore this backup?', `
    <p>Saved ${escape(formatDate(backup.savedAt))}. Restoring replaces the plan on this device.</p>
    <ul>${list.map(([count, label]) => `<li><strong>${count}</strong> ${label}</li>`).join('')}</ul>
    <div class="dialog-actions">
      <button class="button primary" id="restore-confirm" type="button">Replace device plan</button>
      <button class="button secondary" id="restore-cancel" type="button">Cancel</button>
    </div>`, content => {
      content.querySelector('#restore-confirm').addEventListener('click', () => {
        if (!commit(plan, { render: false })) return;
        loadIssue = false;
        resetView();
        toast('Backup restored.');
      });
      content.querySelector('#restore-cancel').addEventListener('click', deviceSettings);
    });
}

function resetView() {
  for (const key of Object.keys(ui)) delete ui[key];
  go('plan');
}

function confirmErase() {
  showDialog('Erase your device plan?', `
    <p>This removes your household, stock, meals, shopping prices and activity from this device. Backups you saved as files remain available.</p>
    <div class="dialog-actions">
      <button class="button secondary" id="erase-cancel" type="button">Keep device plan</button>
      <button class="button danger" id="erase-confirm" type="button">Erase local plan</button>
    </div>`, content => {
      content.querySelector('#erase-cancel').addEventListener('click', deviceSettings);
      content.querySelector('#erase-confirm').addEventListener('click', () => {
        try {
          eraseState();
        } catch {
          toast('The local plan could not be erased.');
          return;
        }
        loadIssue = false;
        state = freshState();
        resetView();
        toast('Local plan erased.');
      });
    });
}

function deviceSettings() {
  showDialog('On this device', `
    <p>Your household plan is stored on this device. Spare Tin works in guest mode. Clearing app or browser storage can erase the device copy.</p>
    <section class="stack">
      <h3>Back up your plan</h3>
      <p class="muted">A backup contains your household details, cupboard locations, meals, prices and activity. Keep it somewhere private.</p>
      <div class="row-actions">
        <button class="button primary" id="save-backup" type="button" ${loadIssue ? 'disabled' : ''}>Save a backup</button>
        <button class="button secondary" id="open-backup" type="button">Restore a backup</button>
      </div>
    </section>
    <hr>
    <section class="stack">
      <h3>Local data</h3>
      <p class="muted">${native || browserOfflineReady
        ? 'Ready offline. Your planner, stockpile and shopping list are available without a connection.'
        : 'The browser prepares a local copy of the app for offline access.'}</p>
      <button class="button danger" id="erase-plan" type="button">Erase local plan</button>
    </section>`, content => {
      content.querySelector('#save-backup').addEventListener('click', downloadBackup);
      content.querySelector('#open-backup').addEventListener('click', () => {
        if (native) native.openBackup();
        else backupFile.click();
      });
      content.querySelector('#erase-plan').addEventListener('click', confirmErase);
    });
}

function refreshOfflineStatus() {
  const ready = Boolean(native || browserOfflineReady);
  offline.hidden = !ready;
  offline.textContent = !native && !navigator.onLine ? 'Offline' : 'Ready offline';
}

async function setUpOffline() {
  if (!native && 'serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      browserOfflineReady = true;
    } catch {
      // The device plan still works through this page when offline caching is unavailable.
    }
  }
  refreshOfflineStatus();
}

document.querySelector('#device-settings').addEventListener('click', deviceSettings);
document.querySelector('#close-dialog').addEventListener('click', closeDialog);

document.addEventListener('input', event => {
  if (event.target.matches('input[data-stepper]')) syncQuantityStepper(event.target);
});

document.addEventListener('click', event => {
  const control = event.target.closest('button[data-step]');
  if (!control || control.getAttribute('aria-disabled') === 'true') return;
  const input = control.closest('.quantity-stepper').querySelector('input');
  if (control.dataset.step === '-1') input.stepDown();
  else input.stepUp();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
});

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const link = event.target.closest('a');
  if (!link) return;
  if (link.dataset.tab) {
    event.preventDefault();
    go(link.dataset.tab);
  } else if (link.protocol === 'https:' && link.origin !== location.origin) {
    event.preventDefault();
    openLink(link.href);
  }
});

backupFile.addEventListener('change', async () => {
  const file = backupFile.files[0];
  backupFile.value = '';
  if (!file) return;
  if (file.size > maxBackupBytes) {
    toast('Choose a Spare Tin backup under 4 MB.');
    return;
  }
  try {
    previewRestore(await file.text());
  } catch {
    toast('That backup file could not be read.');
  }
});

window.addEventListener('sparetin:restore', event => previewRestore(event.detail));
window.addEventListener('sparetin:native-status', event => toast(event.detail));
window.addEventListener('sparetin:back', event => {
  if (dialog.open) {
    event.preventDefault();
    closeDialog();
  } else if (ui.tab !== 'plan') {
    event.preventDefault();
    go('plan');
  }
});
window.addEventListener('hashchange', () => {
  const tab = location.hash.slice(1);
  if (Object.hasOwn(screens, tab)) go(tab);
});
window.addEventListener('beforeprint', () => {
  if (!loadIssue) updatePrint();
});
window.addEventListener('online', refreshOfflineStatus);
window.addEventListener('offline', refreshOfflineStatus);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !dialog.open && shownDate !== localDate()) render();
});

render();
setUpOffline();

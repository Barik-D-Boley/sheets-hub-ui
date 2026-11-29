// Startup: picks demo or live mode, handles sign-in and connecting a sheet.
import * as auth from './auth.js';
import { SheetsBackend, parseSpreadsheetId } from './sheets.js';
import { DemoBackend } from './demo.js';
import { Store } from './store.js';
import { UI, esc } from './ui.js';
import { REFRESH_AFTER_MS } from './config.js';

const SHEET_KEY = 'hub.sheetId';
const params = new URLSearchParams(location.search);
const demo = params.has('demo');

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const del = (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

let store;
let ui;

function mount(backend, { live, cacheKey }) {
  store = new Store(backend, { cacheKey, persist: live });
  ui = new UI(store, {
    live,
    signIn: () => auth.signIn(),
    signOut: () => {
      auth.signOut();
      store.clearCache();
      del(SHEET_KEY);
      location.reload();
    },
    changeSheet: () => showSheetScreen(get(SHEET_KEY) || ''),
    exitDemo: () => { location.href = location.pathname; },
    sheetUrl: () => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(get(SHEET_KEY) || '')}/edit`,
  });
  window.hub = { store, ui }; // handy for debugging from the console
  store.subscribe(() => ui.render());
  return { store, ui };
}

function startDemo() {
  mount(new DemoBackend(), { live: false, cacheKey: 'hub.demo' });
  ui.render();
  store.refresh();
}

// Renew sign-in on the first tap once the token is close to running out, so
// the hourly Google limit doesn't need a Reconnect. Runs in the capture phase,
// before the tap's own handler, so a save started by the same tap waits for it.
let renewFailedAt = 0;
function renewOnTap() {
  document.addEventListener('click', () => {
    if (!store || !auth.isReady() || !auth.needsRenewal() || auth.pendingRenewal()) return;
    if (Date.now() - renewFailedAt < 2 * 60 * 1000) return; // don't pester after a cancel
    auth.renew().then(() => {
      if (store.status.authExpired) {
        store.status.authExpired = false;
        store.refresh();
      }
    }).catch(() => {
      renewFailedAt = Date.now();
      if (!auth.getToken()) store.setStatus({ authExpired: true });
    });
  }, true);
}

function startLive(sheetId) {
  const backend = new SheetsBackend(sheetId, () => auth.getToken() || auth.pendingRenewal());
  renewOnTap();
  mount(backend, { live: true, cacheKey: `hub.cache.${sheetId}` });
  const cached = store.loadCached();
  if (!auth.getToken()) {
    // Show what we have and ask to reconnect.
    store.status.authExpired = true;
    if (!cached) { showSignIn(); return; }
    ui.render();
    return;
  }
  ui.render();
  store.refresh();
}

// ---- Setup screens. These use a bare UI shell before a store exists.

function shell() {
  if (!ui) {
    // A throwaway store so the UI helpers work on setup screens.
    mount(new DemoBackend(), { live: false, cacheKey: 'hub.setup' });
  }
  return ui;
}

function showMissingClientId() {
  shell().setupScreen(`
    <h2>Almost ready</h2>
    <p>The app needs a Google sign-in client ID before it can open your sheet. Follow <a href="https://github.com/barik-d-boley/sheets-hub-ui/blob/main/docs/SETUP.md" target="_blank" rel="noopener">the setup steps</a>, then paste the ID into <code>js/config.js</code>.</p>
    <a class="btn btn-primary" href="?demo=1">Try it with sample data</a>`);
}

function showSignIn(message = '') {
  shell().setupScreen(`
    <h2>Claude Hub</h2>
    <p>Sign in with the Google account that owns your Claude Hub sheet. The app only asks for access to spreadsheets.</p>
    ${message ? `<p class="hint" role="alert">${esc(message)}</p>` : ''}
    <button class="btn btn-primary" type="button" id="signin">Sign in with Google</button>
    <p class="small"><a href="?demo=1">Try it with sample data first</a></p>`);
  const btn = document.getElementById('signin');
  auth.prepare().catch((e) => showSignIn(e.message));
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await auth.prepare();
      await auth.signIn({ firstTime: true });
      const id = get(SHEET_KEY);
      if (id) location.reload();
      else showSheetScreen();
    } catch (e) {
      showSignIn(e.message);
    }
  });
}

function showSheetScreen(current = '', message = '') {
  shell().setupScreen(`
    <h2>Connect your sheet</h2>
    <p>Paste the link to your Claude Hub sheet. It's saved on this device only.</p>
    <form id="sheet-form">
      <label class="field"><span>Sheet link or ID</span><input name="sheet" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://docs.google.com/spreadsheets/d/…" value="${esc(current)}"></label>
      ${message ? `<p class="hint" role="alert">${esc(message)}</p>` : ''}
      <button class="btn btn-primary" type="submit">Connect</button>
    </form>`);
  document.getElementById('sheet-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = new FormData(e.target).get('sheet');
    const id = parseSpreadsheetId(String(input));
    if (!id) { showSheetScreen(String(input), 'That doesn\'t look like a Google Sheets link.'); return; }
    const button = e.target.querySelector('button');
    button.disabled = true;
    button.textContent = 'Checking…';
    try {
      await new SheetsBackend(id, auth.getToken).load();
      set(SHEET_KEY, id);
      location.reload();
    } catch (err) {
      if (err.name === 'AuthError') { showSignIn('Your sign-in expired. Sign in again.'); return; }
      showSheetScreen(String(input), err.message);
    }
  });
}

// ---- Boot

function boot() {
  if (demo) { startDemo(); return; }
  if (!auth.hasClientId()) { showMissingClientId(); return; }
  const id = get(SHEET_KEY);
  if (!id) {
    if (auth.getToken()) showSheetScreen();
    else showSignIn();
    return;
  }
  auth.prepare().catch(() => {});
  startLive(id);
}

boot();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !store || !ui || document.body.classList.contains('is-setup')) return;
  if (Date.now() - store.loadedAt > REFRESH_AFTER_MS && (demo || auth.getToken())) store.refresh();
  else ui.render();
});
window.addEventListener('online', () => ui?.render());
window.addEventListener('offline', () => ui?.render());

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

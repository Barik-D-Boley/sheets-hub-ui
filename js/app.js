// Startup: picks demo or live mode, handles sign-in and connecting a sheet.
import * as auth from './auth.js';
import { SheetsBackend, RelayBackend, parseSpreadsheetId } from './sheets.js';
import { DemoBackend } from './demo.js';
import { Store } from './store.js';
import { UI, esc } from './ui.js';
import { REFRESH_AFTER_MS } from './config.js';

const SHEET_KEY = 'hub.sheetId';
const RELAY_KEY = 'hub.relay';
const params = new URLSearchParams(location.search);
const demo = params.has('demo');

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const del = (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

let store;
let ui;
let relayMode = false;

function getRelay() {
  try {
    const r = JSON.parse(get(RELAY_KEY) || 'null');
    if (r && r.url && r.key) return r;
  } catch { /* ignore */ }
  return null;
}

// The link the relay script emails: …/#relay=<web app URL>&key=<key>.
// Saved on this device, then removed from the address bar.
function takeRelayFromLink() {
  if (!location.hash.startsWith('#relay=')) return;
  const p = new URLSearchParams(location.hash.slice(1));
  const url = p.get('relay');
  const key = p.get('key');
  history.replaceState(null, '', location.pathname + location.search);
  if (validRelayUrl(url) && key) set(RELAY_KEY, JSON.stringify({ url, key }));
}

function validRelayUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'script.google.com' && /\/exec$/.test(u.pathname);
  } catch { return false; }
}

function mount(backend, { live, cacheKey }) {
  store = new Store(backend, { cacheKey, persist: live });
  ui = new UI(store, {
    live,
    relay: relayMode,
    signIn: () => auth.signIn(),
    signOut: () => {
      auth.signOut();
      store.clearCache();
      del(SHEET_KEY);
      del(RELAY_KEY);
      location.reload();
    },
    setUpRelay: () => showRelayScreen(),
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

// No sign-in: everything goes through the Apps Script relay.
function startRelay({ url, key }) {
  relayMode = true;
  const backend = new RelayBackend(url, key);
  mount(backend, { live: true, cacheKey: 'hub.cache.relay' });
  // Remember the sheet's ID (for "Open the sheet") once the relay names it.
  store.subscribe(() => { if (backend.id && get(SHEET_KEY) !== backend.id) set(SHEET_KEY, backend.id); });
  store.loadCached();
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
    <p class="small"><a href="#" id="use-relay">Connect with the relay instead (no sign-in)</a></p>
    <p class="small"><a href="?demo=1">Try it with sample data first</a></p>`);
  document.getElementById('use-relay').addEventListener('click', (e) => { e.preventDefault(); showRelayScreen(); });
  const btn = document.getElementById('signin');
  // Show a loading failure once; don't retry in a loop (e.g. when offline).
  auth.prepare().catch((e) => { if (!message) showSignIn(e.message); });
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

function showRelayScreen(current = {}, message = '') {
  shell().setupScreen(`
    <h2>Connect the relay</h2>
    <p>The relay is a small script in your Google account that lets this device use the sheet without signing in. Easiest: run <strong>setUpRelay</strong> in the sheet's Apps Script and open the link it emails you. Or paste its web app URL and key here. See <a href="https://github.com/barik-d-boley/sheets-hub-ui/blob/main/docs/RELAY.md" target="_blank" rel="noopener">the relay setup</a>.</p>
    <form id="relay-form">
      <label class="field"><span>Web app URL</span><input name="url" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(current.url || '')}"></label>
      <label class="field"><span>Key</span><input name="key" required autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(current.key || '')}"></label>
      ${message ? `<p class="hint" role="alert">${esc(message)}</p>` : ''}
      <button class="btn btn-primary" type="submit">Connect</button>
    </form>
    <p class="small"><a href="./">Back</a></p>`);
  document.getElementById('relay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const relay = { url: String(fd.get('url') || '').trim(), key: String(fd.get('key') || '').trim() };
    if (!validRelayUrl(relay.url)) { showRelayScreen(relay, 'The URL should start with https://script.google.com/macros/s/ and end with /exec.'); return; }
    if (!relay.key) { showRelayScreen(relay, 'Paste the key too.'); return; }
    const button = e.target.querySelector('button');
    button.disabled = true;
    button.textContent = 'Checking…';
    try {
      const backend = new RelayBackend(relay.url, relay.key);
      await backend.load();
      set(RELAY_KEY, JSON.stringify(relay));
      if (backend.id) set(SHEET_KEY, backend.id);
      location.href = location.pathname + location.search;
    } catch (err) {
      showRelayScreen(relay, err.message);
    }
  });
}

// ---- Boot

function boot() {
  if (demo) { startDemo(); return; }
  takeRelayFromLink();
  const relay = getRelay();
  if (relay) { startRelay(relay); return; }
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
  if (Date.now() - store.loadedAt > REFRESH_AFTER_MS && (demo || relayMode || auth.getToken())) store.refresh();
  else ui.render();
});
window.addEventListener('online', () => ui?.render());
window.addEventListener('offline', () => ui?.render());

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

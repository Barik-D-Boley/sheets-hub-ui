// Checks the Apps Script relay: apps-script/Relay.gs runs in Node against fake
// Apps Script services and a fake Sheets API, and the app runs in relay mode
// with its requests to script.google.com answered by that script.
// Run: NODE_PATH=$(npm root -g) node tests/relay.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

let failures = 0;
function check(cond, label) {
  if (cond) console.log('ok   ', label);
  else { failures++; console.log('FAIL ', label); }
}

// ---- Fake Sheets API (synchronous, as UrlFetchApp is)
const SHEET_ID = 'sheet123';
const grids = {
  Projects: [['#', 'Project or goal', 'Type', 'Phase', 'Task', 'Flag', 'Done', 'Details', 'Device', 'Done on', 'ID'],
    [1, 'Robot arm', 'Project', '', 'Order servos', '', false, '', '', '', 'P-aaaaaa']],
  'Planner Log': [['Date Added', 'Item', 'Source', 'Due', 'Done', 'Skip', 'Notes', 'Device', 'Done on', 'ID'],
    [46000, 'Water the plants', 'Task', '', false, false, '', '', '', 'T-aaaaaa']],
};
const fetches = [];
const writes = [];
const tabOf = (range) => { const m = /^'?(.+?)'?!/.exec(range); return m ? m[1].replace(/''/g, "'") : range; };
function fakeSheets(url, opts) {
  fetches.push({ url, opts });
  const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
  if (opts.headers?.Authorization !== 'Bearer script-token') return res(401, { error: { message: 'no token' } });
  const u = new URL(url);
  const prefix = `/v4/spreadsheets/${SHEET_ID}`;
  if (!u.pathname.startsWith(prefix)) return res(404, { error: { message: 'not found' } });
  const rest = decodeURIComponent(u.pathname.slice(prefix.length));
  if (opts.method === 'post') { writes.push(JSON.parse(opts.payload)); return res(200, { replies: [] }); }
  if (u.searchParams.get('fields')) return res(200, { properties: { title: 'Relay hub' }, sheets: Object.keys(grids).map((t, i) => ({ properties: { sheetId: i, title: t } })) });
  if (rest === '/values:batchGet') return res(200, { valueRanges: u.searchParams.getAll('ranges').map((r) => ({ values: grids[tabOf(r)] || [] })) });
  if (rest.startsWith('/values/')) return res(200, { values: grids[tabOf(rest.slice(8))] || [] });
  return res(400, { error: { message: 'unknown' } });
}

// ---- Fake Apps Script services, then load Relay.gs
const code = await readFile(new URL('../apps-script/Relay.gs', import.meta.url), 'utf8');
const props = {};
const mail = [];
const logs = [];
let serviceUrl = 'https://script.google.com/macros/s/DEPLOY/exec';
const sandbox = {
  SpreadsheetApp: { getActive: () => ({ getId: () => SHEET_ID }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  UrlFetchApp: { fetch: fakeSheets },
  ScriptApp: { getOAuthToken: () => 'script-token', getService: () => ({ getUrl: () => serviceUrl }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
  Utilities: { getUuid: () => crypto.randomUUID() },
  MailApp: { sendEmail: (to, subject, body) => mail.push({ to, subject, body }) },
  Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
  Logger: { log: (m) => logs.push(m) },
};
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const post = (obj) => JSON.parse(sandbox.doPost({ postData: { contents: typeof obj === 'string' ? obj : JSON.stringify(obj) } }).text);

// ---- Script on its own
serviceUrl = 'https://script.google.com/macros/s/DEV/dev';
sandbox.setUpRelay();
check(mail.length === 0 && logs.some((l) => /Deploy the relay first/.test(l)), 'setUpRelay asks to deploy first when there is no /exec URL');
const key = props.claudeHubRelayKey;
check(/^[0-9a-f]{64}$/.test(key), 'setUpRelay makes a 64-character key');
serviceUrl = 'https://script.google.com/macros/s/DEPLOY/exec';
sandbox.setUpRelay();
check(props.claudeHubRelayKey === key, 'running setUpRelay again keeps the key');
const link = /https:\/\/\S+/.exec(mail[0]?.body || '')?.[0] || '';
check(mail[0]?.to === 'owner@example.com' && link.includes('#relay=' + encodeURIComponent(serviceUrl)) && link.endsWith('&key=' + key), 'setUpRelay emails the owner a link with the URL and key');

check(post({ key: 'nope', path: '?fields=x' }).status === 401, 'wrong key is refused');
check(post('not json').status === 400, 'bad JSON is refused');
check(post({ key, method: 'POST', path: '/values:append' }).status === 400, 'only batchUpdate writes are allowed');
check(post({ key, path: '/values/../../other/values/A1' }).status === 400, 'paths can\'t leave the sheet');
check(post({ key, path: ':batchUpdate' }).status === 400, 'batchUpdate must be a POST');
const n = fetches.length;
const meta = post({ key, path: '?fields=properties.title' });
check(meta.status === 200 && meta.id === SHEET_ID && meta.body.properties.title === 'Relay hub', 'a good request is sent on and answered with the sheet ID');
check(fetches.length === n + 1 && fetches[n].url.startsWith(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?`), 'requests go only to the attached sheet');
sandbox.newRelayKey();
check(props.claudeHubRelayKey !== key && post({ key, path: '?fields=x' }).status === 401, 'newRelayKey shuts off the old key');
const key2 = props.claudeHubRelayKey;

// ---- The app in relay mode
const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'] });
const page = await context.newPage();
const errors = [];
// The morning check-in has its own test (smoke.mjs); mark today's as done.
await page.addInitScript((k) => {
  const d = new Date();
  localStorage.setItem(k, String(Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000)));
}, 'hub.morning.hub.cache.relay');
page.on('pageerror', (e) => errors.push(e.message));
let relayCalls = 0;
let sheetsCalls = 0;
await page.route('https://script.google.com/**', async (route) => {
  relayCalls++;
  const req = route.request();
  const ct = req.headers()['content-type'] || '';
  if (req.method() !== 'POST' || !ct.startsWith('text/plain')) return route.fulfill({ status: 405, body: 'no' });
  const out = sandbox.doPost({ postData: { contents: req.postData() } });
  return route.fulfill({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: out.text });
});
await page.route('https://accounts.google.com/**', (route) => route.abort());
await page.route('https://sheets.googleapis.com/**', (route) => { sheetsCalls++; return route.abort(); });

await page.goto(`${base}#relay=${encodeURIComponent(serviceUrl)}&key=${key2}`);
await page.waitForSelector('text=Water the plants', { timeout: 8000 });
check(!page.url().includes('key='), 'the key is removed from the address bar');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('hub.relay')).key.length === 64), 'the relay is saved on the device');
check(await page.evaluate(() => localStorage.getItem('hub.sheetId')) === SHEET_ID, 'the sheet ID is remembered for "Open the sheet"');
await page.locator('[aria-label="Mark done: Water the plants"]').click();
await page.waitForFunction(() => window.hub.store.status.saving === 0 && !window.hub.store.status.loading, null, { timeout: 8000 });
await page.waitForTimeout(800);
const cells = JSON.stringify(writes);
check(writes.length >= 1 && cells.includes('"boolValue":true'), 'checking a task off writes through the relay');

await page.reload();
await page.waitForSelector('text=Water the plants', { timeout: 8000 });
check(await page.locator('#signin').count() === 0, 'reopening needs no sign-in');
await page.locator('#menu-btn').click();
check(await page.locator('[data-menu="signout"]', { hasText: 'Disconnect this device' }).count() === 1
  && await page.locator('[data-menu="change"]').count() === 0, 'menu offers Disconnect, not sheet switching');
await page.locator('[data-menu="signout"]').click();
await page.waitForSelector('#signin');
check(await page.evaluate(() => localStorage.getItem('hub.relay')) === null, 'Disconnect forgets the relay');

// Entering it by hand, with a wrong key first
await page.locator('#use-relay').click();
await page.fill('input[name="url"]', serviceUrl);
await page.fill('input[name="key"]', 'wrong');
await page.locator('#relay-form button[type="submit"]').click();
await page.waitForSelector('text=The relay key is wrong');
check(true, 'a wrong key shows an error');
await page.fill('input[name="key"]', key2);
await page.locator('#relay-form button[type="submit"]').click();
await page.waitForSelector('text=Water the plants', { timeout: 8000 });
check(true, 'entering the URL and key by hand connects');
check(sheetsCalls === 0, 'no direct Sheets API requests in relay mode');
check(relayCalls > 0, 'requests went through the relay');
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
server.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);

// Checks sign-in renewal in live mode, with Google's sign-in script and the
// Sheets API both faked, so no Google account is needed.
// Run: NODE_PATH=$(npm root -g) node tests/auth.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
function check(cond, label) {
  if (cond) console.log('ok   ', label);
  else { failures++; console.log('FAIL ', label); }
}

// ---- Fake Google sign-in: each request hands out tok1, tok2, ... after a short delay.
const GIS = `
window.__gis = { requests: [] };
window.google = { accounts: { oauth2: {
  initTokenClient(cfg) {
    return { requestAccessToken(opts) {
      window.__gis.requests.push(opts);
      const n = window.__gis.requests.length;
      if (window.__gis.fail) { setTimeout(() => cfg.error_callback({ type: 'popup_closed' }), 300); return; }
      setTimeout(() => cfg.callback({ access_token: 'tok' + n, expires_in: 3600 }), 300);
    } };
  },
  revoke() {},
} } };`;

// ---- Fake Sheets API with one open task.
const grids = {
  Projects: [['#', 'Project or goal', 'Type', 'Phase', 'Task', 'Flag', 'Done', 'Details', 'Device', 'Done on', 'ID'],
    [1, 'Robot arm', 'Project', '', 'Order servos', '', false, '', '', '', 'P-aaaaaa']],
  'Planner Log': [['Date Added', 'Item', 'Source', 'Due', 'Done', 'Skip', 'Notes', 'Device', 'Done on', 'ID'],
    [46000, 'Water the plants', 'Task', '', false, false, '', '', '', 'T-aaaaaa']],
};
const writes = [];
const tokensSeen = [];
function tabOf(range) {
  const m = /^'?(.+?)'?!/.exec(range);
  return m ? m[1].replace(/''/g, "'") : range;
}

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'] });
const page = await context.newPage();
const errors = [];
// The morning check-in has its own test (smoke.mjs); mark today's as done.
await page.addInitScript((k) => {
  const d = new Date();
  localStorage.setItem(k, String(Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000)));
}, 'hub.morning.hub.cache.testsheet');
page.on('pageerror', (e) => errors.push(e.message));
if (process.env.DEBUG) { page.on('console', (m) => console.log('console', m.type(), m.text())); page.on('request', (r) => { if (!r.url().startsWith(base)) console.log('req', r.method(), r.url().slice(0, 140)); }); page.on('requestfailed', (r) => console.log('failed', r.url().slice(0, 100), r.failure()?.errorText)); }
await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: GIS }));
await page.route('https://sheets.googleapis.com/**', async (route) => {
  const req = route.request();
  const token = (req.headers().authorization || '').replace('Bearer ', '');
  tokensSeen.push(token);
  if (!/^tok|^old/.test(token) || token === 'expired') return route.fulfill({ status: 401, body: '{}' });
  const url = new URL(req.url());
  const json = (body) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  if (req.method() === 'POST') { writes.push({ token, body: JSON.parse(req.postData()) }); return json({ replies: [] }); }
  if (url.searchParams.get('fields')) {
    return json({ properties: { title: 'Test hub' }, sheets: Object.keys(grids).map((t, i) => ({ properties: { sheetId: i, title: t } })) });
  }
  if (url.pathname.endsWith('/values:batchGet')) {
    return json({ valueRanges: url.searchParams.getAll('ranges').map((r) => ({ values: grids[tabOf(r)] || [] })) });
  }
  const range = decodeURIComponent(url.pathname.split('/values/')[1] || '');
  return json({ values: grids[tabOf(range)] || [] });
});

const setToken = (access_token, msFromNow) => page.evaluate(([t, ms]) => {
  localStorage.setItem('hub.token', JSON.stringify({ access_token: t, expires_at: Date.now() + ms }));
}, [access_token, msFromNow]);
const gisRequests = () => page.evaluate(() => window.__gis?.requests.length || 0);

// Start signed in, with 5 minutes left on the token.
await page.goto(base);
await page.evaluate(() => { localStorage.setItem('hub.sheetId', 'testsheet'); localStorage.setItem('hub.device', 'all'); });
await setToken('old', 5 * 60 * 1000);
await page.goto(base + '#/tasks');
await page.reload(); // a hash-only goto doesn't restart the app
await page.waitForSelector('text=Water the plants');
check(await gisRequests() === 0, 'no sign-in window just from opening the app');

// A tap near the end of the hour renews quietly.
await page.locator('.cat-chip[data-cat="personal"]').click();
await page.waitForTimeout(600);
check(await gisRequests() === 1, 'a tap renews a token that is about to expire');
const req1 = await page.evaluate(() => window.__gis.requests[0]);
check(req1.prompt === '', 'renewal does not force the consent screen');
check(await page.evaluate(() => JSON.parse(localStorage.getItem('hub.token')).access_token) === 'tok1', 'new token is stored');
await page.locator('.cat-chip[data-cat="all"]').click();
await page.waitForTimeout(400);
check(await gisRequests() === 1, 'no second window while the token is fresh');

// Token runs out; the next tap is a check-off. The save waits for the renewal.
await setToken('expired', -60 * 1000);
writes.length = 0;
await page.locator('[aria-label="Mark done: Water the plants"]').click();
// The app saves a check-off after its short fade-out animation.
for (let i = 0; i < 50 && !writes.length; i++) await page.waitForTimeout(100);
check(writes.length === 1 && writes[0].token === 'tok2', 'a save made while expired waits for the renewal and uses the new token');
check(await page.locator('#banner:not([hidden])').count() === 0, 'no Reconnect banner after a successful renewal');
check(!tokensSeen.includes('expired'), 'the expired token is never sent');

// If renewal is cancelled, the banner comes back instead of popping up again.
await setToken('expired', -60 * 1000);
await page.evaluate(() => { window.__gis.fail = true; });
await page.locator('.cat-chip[data-cat="personal"]').click();
await page.waitForTimeout(700);
check(await page.locator('#banner:not([hidden])', { hasText: 'Reconnect' }).count() === 1, 'a cancelled renewal shows the Reconnect banner');
await page.locator('.cat-chip[data-cat="all"]').click();
await page.waitForTimeout(400);
check(await gisRequests() === 3, 'no new window right after a cancel');
await page.evaluate(() => { window.__gis.fail = false; });
await page.locator('[data-banner="reconnect"]').click();
await page.waitForTimeout(800);
check(await gisRequests() === 4 && await page.locator('#banner:not([hidden])').count() === 0, 'Reconnect still works after a cancel');
check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
server.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);

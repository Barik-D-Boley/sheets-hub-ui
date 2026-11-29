// Drives demo mode in a phone-sized browser and checks the main flows.
// Run: node tests/smoke.mjs   (serves the repo itself on a free port)
// Screenshots go to $SHOTS if it is set.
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

const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false }); };
const grid = (id) => page.evaluate((i) => window.hub.store.backend.grids[i], id);
const settle = () => page.waitForFunction(() => window.hub && !window.hub.store.status.loading && window.hub.store.status.saving === 0, null, { timeout: 5000 }).then(() => page.waitForTimeout(1800));

await page.goto(base + '?demo=1#/all');
await page.evaluate(() => localStorage.setItem('hub.device', 'all'));
await page.reload();
await settle();

// Archive: rows finished more than 90 days ago moved to the archive tabs.
const tasksGrid = await grid(1);
const taskArchive = await grid(3);
check(!tasksGrid.some((r) => r[9] === 'T-dm10bj'), 'old task removed from Planner Log');
check(taskArchive.some((r) => r[9] === 'T-dm10bj'), 'old task written to Planner Log Archive');
check((await grid(2)).some((r) => r[10] === 'P-dm10aj'), 'old step written to Projects Archive');
check(!(await grid(0)).some((r) => r[10] === 'P-dm10aj'), 'old step removed from Projects');
check((await grid(2)).find((r) => r[10] === 'P-dm10aj')?.[11] > 40000, 'Archived on is a date');

// Board
// Reading order on screen: top to bottom, then left to right.
const cats = await page.locator('.view > .board .note').evaluateAll((els) => els
  .map((e) => ({ r: e.getBoundingClientRect(), c: e.className.match(/c-(\w+)/)[1] }))
  .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map((x) => x.c));
check(cats[0] === 'projects' && cats.at(-1) === 'homework', 'board puts projects first and homework last');
check(await page.locator('.note.c-homework', { hasText: 'PH 121' }).locator('.ni').count() === 2, 'homework is grouped into one card per course');
check(await page.locator('.note', { hasText: 'Robot arm controller' }).locator('text=Order the servo motors').count() === 1, 'project card shows its open steps');
check(await page.locator('.ni-due.is-overdue').count() === 1, 'overdue homework is marked');
check(await page.locator('text=Follow up with the recruiter').count() === 0, 'skipped task hidden');
await shot('01-board');

// Filters
await page.locator('#filters [data-filter="homework"]').click();
await page.waitForTimeout(200);
check(await page.locator('.board .note').evaluateAll((els) => els.every((e) => e.classList.contains('c-homework'))), 'homework filter shows only homework');
await shot('01b-homework');
await page.locator('#filters [data-filter="all"]').click();
await page.waitForTimeout(200);

// Check off a task
await page.locator('[aria-label="Mark done: PH 121 Problem set 7"]').click();
await page.waitForSelector('.toast:not([hidden])');
await settle();
let row = (await grid(1)).find((r) => r[9] === 'T-dm01ba');
check(row[4] === true && typeof row[8] === 'number', 'check-off writes Done and Done on');
check(await page.locator('.ni-text', { hasText: 'Problem set 7' }).count() === 0, 'checked task leaves the board');

// Undo from the Done view
await page.goto(base + '?demo=1#/done');
await page.waitForSelector('text=PH 121 Problem set 7');
await shot('02-done');
await page.locator('[aria-label="Mark not done: PH 121 Problem set 7"]').click();
await page.waitForTimeout(600);
await settle();
row = (await grid(1)).find((r) => r[9] === 'T-dm01ba');
check(row[4] === false && row[8] === '', 'uncheck clears Done and Done on');

// Device filter
await page.goto(base + '?demo=1#/all');
await settle();
await page.selectOption('#device', 'phone');
check(await page.locator('text=Quiz 4').count() === 0, 'phone filter hides Computer task');
check(await page.locator('text=Reading: chapter 9').count() === 1, 'phone filter keeps phone task');
await page.selectOption('#device', 'laptop');
check(await page.locator('text=Set up the backup script on the desktop').count() === 0, 'laptop filter hides Desktop task');
await page.selectOption('#device', 'desktop');
check(await page.locator('text=Set up the backup script on the desktop').count() === 1, 'desktop filter shows Desktop task');
check(await page.locator('text=Reading: chapter 9').count() === 0, 'desktop filter hides phone task');
await page.selectOption('#device', 'all');

// Add a task
await page.locator('#fab').click();
await page.fill('textarea[name="item"]', 'Email the lab TA');
await page.fill('input[name="due"]', '2030-01-15');
await page.locator('button[value="save"]').click();
await settle();
let added = (await grid(1)).find((r) => r[1] === 'Email the lab TA');
check(added && /^T-[a-z0-9]{6}$/.test(added[9]) && added[2] === 'Task' && added[4] === false, 'add task writes a full row with ID');
check(await page.locator('text=Email the lab TA').count() === 1, 'added task shows');

// Quick add on the homework filter files it as homework
await page.goto(base + '?demo=1#/homework');
await settle();
await page.fill('.quick-add input', 'BIO 101 Worksheet 2');
await page.press('.quick-add input', 'Enter');
await settle();
added = (await grid(1)).find((r) => r[1] === 'BIO 101 Worksheet 2');
check(added && added[2] === 'Canvas', 'quick add uses the filter\'s category');
check(await page.locator('.note', { hasText: 'BIO 101' }).count() === 1, 'new course gets its own card');

// Card + button presets the course
await page.locator('.note', { hasText: 'PH 121' }).locator('[data-action="card-add"]').click();
check((await page.inputValue('textarea[name="item"]')) === 'PH 121 ', 'course card + prefills the course');
check((await page.inputValue('select[name="source"]')) === 'Canvas', 'course card + picks Homework');
await page.locator('button[value="cancel"]').click();

// Course page
await page.locator('.note-title', { hasText: 'PH 121' }).click();
await page.waitForSelector('h2:has-text("PH 121")');
check(await page.locator('.list .row').count() === 2, 'course page lists its tasks');
await page.goto(base + '?demo=1#/all');
await settle();

// Projects view and a project page
await page.goto(base + '?demo=1#/projects');
await settle();
await shot('03-projects');
await page.locator('.note-title', { hasText: 'Robot arm controller' }).click();
await page.waitForSelector('h2:has-text("Robot arm controller")');
await shot('04-project');
check(await page.locator('.section-head', { hasText: '[2] Hardware' }).count() === 1, 'steps grouped by phase');

// Add a step from the project page
await page.locator('[data-action="add-step"]').click();
await page.fill('textarea[name="task"]', 'Print the gripper');
await page.fill('input[name="phase"]', '[2] Hardware');
await page.selectOption('select[name="device"]', 'Desktop');
await page.locator('button[value="save"]').click();
await settle();
const pg = await grid(0);
const iNew = pg.findIndex((r) => r[4] === 'Print the gripper');
const iLastOpen = pg.findIndex((r) => r[4] === 'Write the inverse kinematics function');
check(iNew === iLastOpen + 1, 'new step goes right after the project\'s last open step');
check(pg[iNew][0] === 1 && pg[iNew][2] === 'Project' && pg[iNew][8] === 'Desktop', 'new step copies number, type and device');

// Edit a step
await page.locator('.row-main', { hasText: 'Order the servo motors' }).click();
await page.fill('textarea[name="task"]', 'Order the servo motors (MG996R)');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(0)).some((r) => r[4] === 'Order the servo motors (MG996R)' && r[10] === 'P-dm05ae'), 'edit updates the same row by ID');

// Rows inserted by someone else don't break edits (IDs, not row numbers)
await page.evaluate(() => { const g = window.hub.store.backend.grids[0]; g.splice(1, 0, ['', 'Inserted by Claude', 'Goal', '', 'Something new', '', false, '', '', '', 'P-zzzzzz']); });
await page.locator('[aria-label="Mark done: Order the servo motors (MG996R)"]').click();
await settle();
check((await grid(0)).find((r) => r[10] === 'P-dm05ae')[6] === true, 'check-off finds the row after rows shift');

// Rename
await page.locator('[data-action="rename"]').click();
await page.fill('input[name="name"]', 'Robot arm');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(0)).filter((r) => r[1] === 'Robot arm').length >= 5 && !(await grid(0)).some((r) => r[1] === 'Robot arm controller'), 'rename updates every step');
check(decodeURIComponent(page.url()).includes('Robot arm') && await page.locator('h2:has-text("Robot arm")').count() === 1, 'page follows the rename');

// New project
await page.locator('#fab').click();
await page.locator('.type-switch [data-type="project"]').click();
await page.fill('input[name="name"]', 'Weather station');
await page.fill('textarea[name="task"]', 'Pick a sensor');
await page.locator('button[value="save"]').click();
await settle();
const ws = (await grid(0)).find((r) => r[1] === 'Weather station');
check(ws && ws[0] === 4 && ws[2] === 'Project', 'new project gets the next number');
check(await page.locator('h2:has-text("Weather station")').count() === 1, 'opens the new project');

// Delete
await page.locator('.row-main', { hasText: 'Pick a sensor' }).click();
page.once('dialog', (d) => d.accept());
await page.locator('button[value="delete"]').click();
await settle();
check(!(await grid(0)).some((r) => r[4] === 'Pick a sensor'), 'delete removes the row');

// Goals view
await page.goto(base + '?demo=1#/goals');
await settle();
await shot('05-goals');
check(await page.locator('.note', { hasText: 'Run a half marathon' }).count() === 1, 'goals view lists goals');

// Add dialog screenshot
await page.goto(base + '?demo=1#/all');
await settle();
await page.locator('#fab').click();
await page.waitForTimeout(400);
await shot('06-add');
await page.keyboard.press('Escape');

// Layout: no horizontal scroll at phone width
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check(!overflow, 'no horizontal scroll');

// Dark mode
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(base + '?demo=1#/projects');
await settle();
await shot('07-dark');

// Start screen without demo mode: the setup screen if no client ID is
// configured, otherwise the sign-in screen.
const { GOOGLE_CLIENT_ID } = await import(new URL('../js/config.js', import.meta.url));
await page.emulateMedia({ colorScheme: 'light' });
await page.goto(base);
await page.waitForSelector('.setup');
if (GOOGLE_CLIENT_ID) {
  check(await page.locator('#signin').count() === 1, 'configured client ID shows sign-in screen');
} else {
  check(await page.locator('text=Almost ready').count() === 1, 'missing client ID shows setup screen');
}
await shot('08-setup');

check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
server.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);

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
const editRow = async (text) => {
  await page.locator('.row-main', { hasText: text }).click();
  await page.locator('button[value="edit"]').click();
};
const settle = () => page.waitForFunction(() => window.hub && !window.hub.store.status.loading && window.hub.store.status.saving === 0, null, { timeout: 5000 }).then(() => page.waitForTimeout(1800));

await page.goto(base + '?demo=1#/tasks');
await page.evaluate(() => localStorage.setItem('hub.who', 'all'));
// The morning check-in is tested on its own at the end; keep it out of the way here.
const todayNum = await page.evaluate(() => Math.round((Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - Date.UTC(1899, 11, 30)) / 86400000));
await page.evaluate((t) => localStorage.setItem('hub.morning.hub.demo', String(t)), todayNum);
await page.reload();
await settle();

// Archive: rows finished more than 90 days ago moved to the archive tabs.
const tasksGrid = await grid(1);
const taskArchive = await grid(3);
check(!tasksGrid.some((r) => r[9] === 'T-dm10bj'), 'old task removed from Planner Log');
check(taskArchive.some((r) => r[9] === 'T-dm10bj'), 'old task written to Planner Log Archive');
check((await grid(2)).some((r) => r[10] === 'P-dm10aj'), 'old step written to Projects Archive');
check(!(await grid(0)).some((r) => r[10] === 'P-dm10aj'), 'old step removed from Projects');
const pa = await grid(2);
check(pa.find((r) => r[10] === 'P-dm10aj')?.[pa[0].indexOf('Archived on')] > 40000, 'Archived on is a date');

// Tasks view
check(await page.locator('.section-head.is-overdue').count() === 1, 'overdue section shows');
const heads = await page.locator('.section-head').evaluateAll((els) => els.map((e) => e.firstChild.textContent.trim()));
check(heads.join('|') === 'Today|Overdue|No due date|Tomorrow|Upcoming', 'task sections: Today, Overdue, No due date, Tomorrow, Upcoming');
check(await page.locator('.row.cat-homework .chip.cat-homework', { hasText: 'Homework' }).count() >= 2, 'tasks show their category');

// Category chips
await page.locator('.cat-chip[data-cat="calling"]').click();
check(await page.locator('.list .row').count() === 1 && await page.locator('text=Text the youth leaders about Sunday').count() === 1, 'calling chip shows only calling tasks');
await page.locator('.cat-chip[data-cat="homework"]').click();
check(await page.locator('.list .row').evaluateAll((els) => els.length === 4 && els.every((e) => e.classList.contains('cat-homework'))), 'homework chip shows only homework');
await page.locator('#fab').click();
check((await page.inputValue('select[name="source"]')) === 'Canvas', 'add form defaults to the chosen category');
await page.locator('button[value="cancel"]').click();
await page.locator('.cat-chip[data-cat="all"]').click();
check(await page.locator('text=Follow up with the recruiter').count() === 0, 'skipped task hidden');
await shot('01-tasks');

// Check off a task
await page.locator('[aria-label="Mark done: Physics problem set 7"]').click();
await page.waitForSelector('.toast:not([hidden])');
await settle();
let row = (await grid(1)).find((r) => r[9] === 'T-dm01ba');
check(row[4] === true && typeof row[8] === 'number', 'check-off writes Done and Done on');
check(await page.locator('.row-title', { hasText: 'Physics problem set 7' }).count() === 0, 'checked task leaves the list');

// Undo from the Done view
await page.goto(base + '?demo=1#/done');
await page.waitForSelector('text=Physics problem set 7');
await shot('02-done');
check(await page.locator('.done-group', { hasText: 'Robot arm controller' }).locator('.phase-label', { hasText: 'Planning' }).count() === 1, 'Done tab groups steps by project and phase');
await page.locator('[aria-label="Mark not done: Physics problem set 7"]').click();
await page.waitForTimeout(600);
await settle();
row = (await grid(1)).find((r) => r[9] === 'T-dm01ba');
check(row[4] === false && row[8] === '', 'uncheck clears Done and Done on');

// Who's next filter
await page.goto(base + '?demo=1#/tasks');
await settle();
const mainRows = () => page.locator('.section .row-title').allTextContents();
check((await page.locator('#who-switch button').allTextContents()).join('|') === 'All|Claude|Review|Me', 'filter is All, Claude, Review, Me');
check((await mainRows()).includes('Reply to the club advisor about the meeting time')
  && await page.locator('.row', { hasText: 'Reply to the club advisor' }).locator('.chip.who-claude').count() === 1, 'All shows Claude rows with a Claude tag');
check(!(await mainRows()).includes('Text the youth leaders about Sunday')
  && await page.locator('details.waiting', { hasText: 'Waiting on others (1)' }).count() === 1, 'waiting rows sit in a collapsed Waiting section');
check(await page.locator('.row', { hasText: 'Calculus quiz 4' }).locator('.chip', { hasText: 'Computer' }).count() === 1, 'device shows as a tag');
await page.locator('[data-who="claude"]').click();
check((await mainRows()).join('|') === 'Reply to the club advisor about the meeting time', 'Claude shows only Claude rows');
check(await page.locator('details.waiting').count() === 0, 'Claude hides the Waiting section');
await page.locator('[data-who="me"]').click();
check((await mainRows()).includes('Reading: chapter 9') && !(await mainRows()).includes('Reply to the club advisor about the meeting time'), 'Me shows only my rows');
check(await page.locator('details.waiting').count() === 1, 'Me keeps the Waiting section');
await page.goto(base + '?demo=1#/projects');
await settle();
await page.locator('[data-who="review"]').click();
check((await page.locator('.proj .row-title').allTextContents()).join('|') === 'Add a monthly summary chart', 'Review shows only rows to review');
await page.locator('[data-who="all"]').click();
await page.goto(base + '?demo=1#/goals');
await settle();
check(await page.locator('details.waiting', { hasText: 'Waiting on others (1)' }).locator('.chip', { hasText: 'Run a half marathon' }).count() === 1, 'waiting steps show their project');

// Give a task to Claude, then take it back
await page.goto(base + '?demo=1#/tasks');
await settle();
await editRow('Reading: chapter 9');
await page.selectOption('select[name="who"]', 'Claude');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(1)).find((r) => r[9] === 'T-dm03bc')[10] === 'Claude', 'Give to Claude writes Who');
await editRow('Reading: chapter 9');
check((await page.inputValue('select[name="who"]')) === 'Claude', 'edit form shows Who');
await page.selectOption('select[name="who"]', '');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(1)).find((r) => r[9] === 'T-dm03bc')[10] === '', 'back to Me clears Who');

// Add a task
await page.locator('#fab').click();
await page.fill('textarea[name="item"]', 'Email the lab TA');
await page.fill('input[name="due"]', '2030-01-15');
await page.locator('button[value="save"]').click();
await settle();
let added = (await grid(1)).find((r) => r[1] === 'Email the lab TA');
check(added && /^T-[a-z0-9]{6}$/.test(added[9]) && added[2] === 'Task' && added[4] === false, 'add task writes a full row with ID');
check(await page.locator('text=Email the lab TA').count() === 1, 'added task shows');

// Due dates: quick buttons, and "No date" clears one
check((await page.locator('#who-switch button').first().getAttribute('data-who')) === 'all', 'All is first in the filter');
await editRow('Book a dentist appointment');
const dueBox = await page.locator('input[name="due"]').boundingBox();
const srcBox = await page.locator('input[name="source"]').boundingBox();
check(dueBox.y + dueBox.height <= srcBox.y && dueBox.x + dueBox.width <= 390, 'due and source fields don\'t overlap');
await page.locator('[data-due=""]').click();
check((await page.inputValue('input[name="due"]')) === '', 'No date empties the due field');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(1)).find((r) => r[9] === 'T-dm09bi')[3] === '', 'No date clears Due in the sheet');
await editRow('Book a dentist appointment');
await page.locator('.due-quick button', { hasText: 'Tomorrow' }).click();
await page.locator('button[value="save"]').click();
await settle();
const dueNow = (await grid(1)).find((r) => r[9] === 'T-dm09bi')[3];
check(dueNow === await page.evaluate(() => window.hub.store.items.tasks[0] && Math.round((Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - Date.UTC(1899, 11, 30)) / 86400000) + 1), 'Tomorrow sets Due to tomorrow');

// Projects view and a project page
await page.goto(base + '?demo=1#/projects');
await settle();
await page.locator('#fab').click();
check((await page.locator('.type-switch [aria-checked="true"]').textContent()) === 'Project', '+ on Projects opens a new project');
await page.locator('button[value="cancel"]').click();
await page.goto(base + '?demo=1#/goals');
await settle();
await page.locator('#fab').click();
check((await page.locator('.type-switch [aria-checked="true"]').textContent()) === 'Goal', '+ on Goals opens a new goal');
await page.locator('button[value="cancel"]').click();
await page.goto(base + '?demo=1#/projects');
await settle();
await page.locator('details.finished', { hasText: 'Finished projects' }).locator('> summary').click();
await page.locator('details.nested').first().locator('> summary').click();
check(await page.locator('.proj.is-finished .row-title', { hasText: 'Publish the site' }).count() === 1, 'finished projects list their done steps');
await shot('03-projects');
const projOrder = await page.locator('.proj-name').allTextContents();
check(projOrder[0] === 'Robot arm controller' && projOrder[1] === 'Budget tracker', 'projects follow Project Priority');
check((await page.locator('.proj-rank').allTextContents()).slice(0, 2).join(',') === '1,2', 'projects are numbered on their own');
check(await page.locator('.phase-label', { hasText: '[3]' }).count() === 0 && await page.locator('.phase-label', { hasText: 'Firmware' }).count() === 1, 'phase labels drop the [n] prefix');
check(await page.locator('.proj', { hasText: 'Robot arm controller' }).locator('.row-title', { hasText: 'Order the servo motors' }).count() === 1, 'project steps show without opening it');
check(await page.locator('.proj', { hasText: 'Robot arm controller' }).locator('.phase-label', { hasText: 'Firmware' }).count() === 1
  && await page.locator('.row.is-indented', { hasText: 'Set up the PlatformIO project' }).count() === 1, 'steps are indented under their phase');

// Reorder by dragging Budget tracker to the top
await page.locator('[data-action="reorder"]').click();
await page.waitForTimeout(400); // let the sheet finish sliding up before measuring
check((await page.locator('.ro-item .ro-name').allTextContents()).join('|') === 'Robot arm controller|Budget tracker', 'reorder lists only active projects');
const handle = page.locator('.ro-item', { hasText: 'Budget tracker' }).locator('.ro-handle');
const target = page.locator('.ro-item').first();
const hb = await handle.boundingBox();
const tb = await target.boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(hb.x + hb.width / 2, tb.y + 4, { steps: 8 });
await page.mouse.up();
check((await page.locator('.ro-item .ro-name').first().textContent()).startsWith('Budget tracker'), 'drag moves a project in the list');
await page.locator('button[value="save"]').click();
await settle();
const pr = await grid(4);
const prs = pr.slice(1).map((r) => `${r[0]} ${r[1]} ${r[3]}`);
check(prs[0] === '1 Budget tracker Project' && prs[1] === '2 Robot arm controller Project', 'projects are saved as 1, 2, 3');
check(prs[2] === '1 Run a half marathon Goal' && prs[3] === '2 Learn conversational Spanish Goal', 'goals are numbered separately');
check(pr[1][2] === 'Nice to have', 'notes move with their project');
check(!pr.some((r) => r[1] === 'Portfolio website'), 'finished projects are not ranked');
check((await page.locator('.proj-name').first().textContent()) === 'Budget tracker', 'projects tab follows the new order');

await page.locator('.proj-head', { hasText: 'Robot arm controller' }).click();
await page.waitForSelector('h2:has-text("Robot arm controller")');
check((await page.locator('.detail-title h2').textContent()).trim() === 'Robot arm controller', 'project title has no # number');
await shot('04-project');
check(await page.locator('.section-head', { hasText: 'Hardware' }).count() === 1 && await page.locator('.section-head', { hasText: '[2]' }).count() === 0, 'steps grouped by phase, without [n]');

// Add a step from the project page
await page.locator('[data-action="add-step"]').click();
await page.fill('textarea[name="task"]', 'Print the gripper');
const phaseOpts = await page.locator('select[name="phase"] option').allTextContents();
check(phaseOpts.join('|') === 'No phase|Planning|Hardware|Firmware|New phase…', 'phase dropdown lists the project\'s phases');
await page.selectOption('select[name="phase"]', '[2] Hardware');
await page.selectOption('select[name="device"]', 'Desktop');
await page.locator('button[value="save"]').click();
await settle();
const pg = await grid(0);
const iNew = pg.findIndex((r) => r[4] === 'Print the gripper');
const iLastOpen = pg.findIndex((r) => r[4] === 'Write the inverse kinematics function');
check(iNew === iLastOpen + 1, 'new step goes right after the project\'s last open step');
check(pg[iNew][0] === 1 && pg[iNew][2] === 'Project' && pg[iNew][8] === 'Desktop', 'new step copies number, type and device');
check(pg[iNew][3] === '[2] Hardware', 'picked phase is saved as written in the sheet');

// New phase from the dropdown
await page.locator('[data-action="add-step"]').click();
await page.fill('textarea[name="task"]', 'Calibrate the servos');
check(await page.locator('[data-new-phase]').isHidden(), 'new phase box starts hidden');
await page.selectOption('select[name="phase"]', '__new');
await page.fill('input[name="phaseNew"]', '[4] Testing');
await page.locator('button[value="save"]').click();
await settle();
check((await grid(0)).some((r) => r[4] === 'Calibrate the servos' && r[3] === '[4] Testing'), 'new phase is saved');

// Tapping a step opens a read-only view; Edit is a separate button
await page.locator('.row-main', { hasText: 'Set up the PlatformIO project' }).click();
check(await page.locator('.view-title', { hasText: 'Set up the PlatformIO project' }).count() === 1
  && await page.locator('.view-text', { hasText: 'pio project init --board uno' }).count() === 1
  && await page.locator('textarea[name="task"]').count() === 0, 'tapping a step opens a read-only view with its details');
check(await page.locator('.view-facts dd', { hasText: 'Firmware' }).count() === 1 && await page.locator('[data-copy]').count() === 1, 'view shows phase and a Copy button');
await page.waitForTimeout(400);
await shot('04b-view');
await page.locator('button[value="edit"]').click();
check((await page.inputValue('textarea[name="task"]')) === 'Set up the PlatformIO project', 'Edit opens the form');
await page.locator('button[value="cancel"]').click();

// Editing keeps the step's phase selected
await editRow('Calibrate the servos');
check((await page.inputValue('select[name="phase"]')) === '[4] Testing', 'edit form shows the step\'s phase');
await page.locator('button[value="cancel"]').click();

// Edit a step
await editRow('Order the servo motors');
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
check((await grid(4)).some((r) => r[1] === 'Robot arm') && !(await grid(4)).some((r) => r[1] === 'Robot arm controller'), 'rename keeps its place in Project Priority');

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
await editRow('Pick a sensor');
page.once('dialog', (d) => d.accept());
await page.locator('button[value="delete"]').click();
await settle();
check(!(await grid(0)).some((r) => r[4] === 'Pick a sensor'), 'delete removes the row');

// The page stays where it was behind the add sheet
await page.goto(base + '?demo=1#/tasks');
await settle();
await page.evaluate(() => window.scrollTo(0, 200));
const before = await page.evaluate(() => window.scrollY);
await page.locator('#fab').click();
await page.mouse.wheel(0, 400);
await page.locator('button[value="cancel"]').click();
await page.waitForTimeout(100); // the dialog's close event fires just after the tap
const after = await page.evaluate(() => window.scrollY);
check(before > 0 && after === before, 'closing the add sheet returns to the same spot');

// Goals view
await page.goto(base + '?demo=1#/goals');
await settle();
await shot('05-goals');
check(await page.locator('.proj-head', { hasText: 'Run a half marathon' }).count() === 1, 'goals view lists goals');

// Add dialog screenshot
await page.goto(base + '?demo=1#/tasks');
await settle();
await page.locator('#fab').click();
await page.waitForTimeout(400);
await shot('06-add');
await page.keyboard.press('Escape');

// Morning check-in: pops up on the first open of the day
await page.evaluate(() => localStorage.removeItem('hub.morning.hub.demo'));
await page.goto(base + '?demo=1#/tasks');
await page.reload();
await page.waitForSelector('#dialog-title:has-text("Yesterday\'s habits")', { timeout: 6000 });
check(await page.locator('.flow-step', { hasText: '1 of 3' }).count() === 1, 'check-in has three steps');
check(await page.locator('.habit').count() === 3, 'asks about active habits only');
await shot('09-habits');
check(await page.locator('.seg button').evaluateAll((els) => els.every((e) => e.getBoundingClientRect().right <= window.innerWidth && e.scrollWidth <= e.clientWidth + 1)), 'habit choices fit at phone width');
await page.locator('.habit', { hasText: 'Read the scriptures' }).locator('[data-choice="Yes"]').click();
await page.locator('.habit', { hasText: 'Swore' }).locator('[data-choice="A little"]').click();
await page.locator('.habit', { hasText: 'Hours of sleep' }).locator('input').fill('7.5');
await page.locator('button[value="next"]').click();
await page.waitForSelector('#dialog-title:has-text("How was yesterday")');
await page.fill('textarea[name="raw"]', 'Um so yesterday I finished the physics set and like went running.');
await page.locator('button[value="next"]').click();
await page.waitForSelector('#dialog-title:has-text("Plan today")');
await shot('10-plan');
const pre = await page.locator('.pick input:checked').evaluateAll((els) => els.map((e) => e.value));
check(pre.includes('T-dm01ba') && pre.includes('T-dm02bb'), 'plan starts with overdue and due-today tasks ticked');
check(await page.locator('.pick', { hasText: 'Next step · Robot arm' }).count() === 1, 'plan suggests the next step of top projects');
check(await page.locator('.pick input[value="T-dm05be"]').count() === 0, 'Claude\'s rows aren\'t offered');
await page.locator('.pick', { hasText: 'Next step · Robot arm' }).locator('input').check();
await page.locator('button[value="next"]').click();
await settle();
const ySerial = todayNum - 1;
const habitLog = await page.evaluate(() => { const b = window.hub.store.backend; return b.grids[b.ids['Habit Log']]; });
check(habitLog && habitLog[0].join('|') === 'Date|Habit|Answer|Habit ID|ID', 'Habit Log tab is created with its headers');
check(habitLog.length === 4 && habitLog.every((r, i) => i === 0 || r[0] === ySerial)
  && habitLog.some((r) => r[3] === 'H-dm03hc' && r[2] === 7.5) && habitLog.some((r) => r[3] === 'H-dm02hb' && r[2] === 'A little'), 'habit answers are saved for yesterday');
const journal = await page.evaluate(() => { const b = window.hub.store.backend; return b.grids[b.ids['Journal']]; });
check(journal?.length === 2 && journal[1][0] === ySerial && /physics set/.test(journal[1][1]) && journal[1][2] === '', 'journal entry is saved raw, waiting to be tidied');
const plan = await page.evaluate(() => { const b = window.hub.store.backend; return b.grids[b.ids['Today Plan']]; });
check(plan?.length === 2 && plan[1][0] === todayNum && plan[1][1].split(', ').length === 3 && /Robot arm controller: /.test(plan[1][2]), 'plan is saved with IDs and text');
check(await page.locator('.section.plan .row').count() === 3 && await page.locator('.section.plan .count').textContent() === '0/3', 'Today\'s plan shows at the top of Tasks');
check((await page.locator('.section-head').first().textContent()).startsWith('Today\'s plan'), 'plan comes first');
check(await page.locator('.section:not(.plan) .row-title', { hasText: 'Calculus quiz 4' }).count() === 0, 'planned tasks aren\'t listed twice');
await shot('11-plan-tasks');
await page.locator('.section.plan [aria-label="Mark done: Calculus quiz 4"]').click();
await settle();
check(await page.locator('.section.plan .count').textContent() === '1/3', 'checking off a planned item counts toward the plan');
// (Demo data lives in memory, so ask it to check again instead of reloading.)
await page.evaluate(() => { window.hub.ui.morning.tried = false; window.hub.ui.render(); });
check(!(await page.evaluate(() => document.getElementById('dialog').open)), 'check-in doesn\'t come back the same day');
await page.evaluate(() => { localStorage.removeItem('hub.morning.hub.demo'); window.hub.ui.morning.tried = false; window.hub.ui.render(); });
check(!(await page.evaluate(() => document.getElementById('dialog').open)), 'check-in stays closed when the sheet already has today\'s answers (another device)');

// Answering again updates the same rows
await page.locator('#menu-btn').click();
await page.locator('[data-menu="morning"]').click();
await page.locator('.habit', { hasText: 'Swore' }).locator('[data-choice="No"]').click();
await page.locator('button[value="next"]').click();
await page.locator('button[value="skip"]').click();
await page.locator('button[value="skip"]').click();
await settle();
const log2 = await page.evaluate(() => { const b = window.hub.store.backend; return b.grids[b.ids['Habit Log']]; });
check(log2.length === 4 && log2.some((r) => r[3] === 'H-dm02hb' && r[2] === 'No'), 'changing an answer updates its row');

// Habits editor
await page.locator('#menu-btn').click();
await page.locator('[data-menu="habits"]').click();
await page.locator('[data-habit-add]').click();
await page.fill('input[name="habit"]', 'Minutes on my phone');
await page.selectOption('select[name="kind"]', 'number');
await page.locator('button[value="save"]').click();
await settle();
const habits = await page.evaluate(() => window.hub.store.backend.grids[5]);
check(habits.some((r) => r[0] === 'Minutes on my phone' && r[1] === 'Number' && r[2] === true && /^H-/.test(r[3])), 'adding a habit writes it to Habits');
await page.locator('[data-habit-edit]', { hasText: 'Read the scriptures' }).click();
await page.locator('input[name="active"]').uncheck();
await page.locator('button[value="save"]').click();
await settle();
check((await page.evaluate(() => window.hub.store.backend.grids[5])).find((r) => r[3] === 'H-dm01ha')[2] === false, 'pausing a habit unchecks Active');
await page.keyboard.press('Escape');

// Journal list
await page.locator('#menu-btn').click();
await page.locator('[data-menu="journal"]').click();
check(await page.locator('.journal-entry', { hasText: 'physics set' }).locator('.chip', { hasText: 'Not tidied yet' }).count() === 1, 'journal list shows the entry, not tidied yet');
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

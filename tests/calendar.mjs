// Runs apps-script/CalendarReminders.gs against fake SpreadsheetApp,
// CalendarApp and ScriptApp objects and checks what it creates, moves and deletes.
// Run: node tests/calendar.mjs
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

let failures = 0;
function check(cond, label) {
  if (cond) console.log('ok   ', label);
  else { failures++; console.log('FAIL ', label); }
}

const code = await readFile(new URL('../apps-script/CalendarReminders.gs', import.meta.url), 'utf8');

const DAY = 24 * 60 * 60 * 1000;
const now = new Date();
const day = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);

// ---- Fakes
function makeWorld(rows) {
  const header = ['Date Added', 'Item', 'Source', 'Due', 'Done', 'Skip', 'Notes', 'Device', 'Done on', 'ID'];
  const world = { values: [header, ...rows], events: [], calendars: [], triggers: [] };
  class FakeEvent {
    constructor(title, start, end, opts) {
      Object.assign(this, { title, start, end, description: opts?.description || '', tags: {}, reminders: ['default'], deleted: false });
    }
    getTag(k) { return this.tags[k] ?? null; }
    setTag(k, v) { this.tags[k] = v; }
    getTitle() { return this.title; }
    setTitle(t) { this.title = t; }
    getStartTime() { return this.start; }
    setTime(s, e) { this.start = s; this.end = e; }
    getDescription() { return this.description; }
    setDescription(d) { this.description = d; }
    removeAllReminders() { this.reminders = []; }
    addPopupReminder(m) { this.reminders.push(`popup ${m}`); }
    deleteEvent() { this.deleted = true; world.events = world.events.filter((e) => e !== this); }
  }
  const calendar = {
    getEvents: (from, to) => world.events.filter((e) => e.start >= from && e.start < to),
    createEvent: (title, start, end, opts) => { const e = new FakeEvent(title, start, end, opts); world.events.push(e); return e; },
  };
  world.FakeEvent = FakeEvent;
  world.sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n === 'Planner Log' ? { getDataRange: () => ({ getValues: () => world.values.map((r) => [...r]) }) } : null) }) },
    CalendarApp: {
      getCalendarsByName: (n) => world.calendars.filter((c) => c.name === n).map(() => calendar),
      createCalendar: (name) => { world.calendars.push({ name }); return calendar; },
    },
    ScriptApp: {
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: (m) => ({ create: () => world.triggers.push({ fn, m }) }) }) }),
      getProjectTriggers: () => world.triggers.map((t) => ({ getHandlerFunction: () => t.fn, t })),
      deleteTrigger: (h) => { world.triggers = world.triggers.filter((t) => t !== h.t); },
    },
    Logger: { log: () => {} },
  };
  vm.createContext(world.sandbox);
  vm.runInContext(code, world.sandbox);
  return world;
}

const row = (item, source, due, done, skip, notes, id) => [day(-1), item, source, due ?? '', done, skip, notes, '', '', id];

// ---- First run
const w = makeWorld([
  row('MATH 316 Problem set 11', 'Canvas', day(2), false, false, 'Due 5 PM, hard copy', 'T-aaaaa1'),
  row('Book a dentist appointment', 'Task', day(0), false, false, '', 'T-aaaaa2'),
  row('Already done', 'Task', day(3), true, false, '', 'T-aaaaa3'),
  row('Skipped email', 'Email follow-up', day(3), false, true, '', 'T-aaaaa4'),
  row('No due date', 'Task', null, false, false, '', 'T-aaaaa5'),
  row('Overdue thing', 'Task', day(-2), false, false, '', 'T-aaaaa6'),
  row('No ID yet', 'Task', day(4), false, false, '', ''),
]);
let r = w.sandbox.setUpCalendarReminders();
check(w.calendars.length === 1 && w.calendars[0].name === 'Claude Hub', 'creates the Claude Hub calendar');
check(w.triggers.length === 1 && w.triggers[0].fn === 'syncCalendarReminders' && w.triggers[0].m === 15, 'sets a 15-minute trigger');
check(w.events.length === 2, 'one event per open task with a due date (today or later)');
const ps = w.events.find((e) => e.tags.claudeHubId === 'T-aaaaa1');
check(ps && ps.title === 'MATH 316 Problem set 11', 'event title is the task');
check(ps && ps.start.getHours() === 8 && ps.start.getDate() === day(2).getDate(), 'event is at 8 AM on the due date');
check(ps && (ps.end - ps.start) === 15 * 60 * 1000, 'event lasts 15 minutes');
check(ps && ps.reminders.join() === 'popup 0', 'one phone alert, at the event time');
check(ps && ps.description.includes('Source: Canvas') && ps.description.includes('Due 5 PM'), 'description has source and notes');
check(!w.events.some((e) => ['T-aaaaa3', 'T-aaaaa4', 'T-aaaaa5', 'T-aaaaa6'].includes(e.tags.claudeHubId)), 'skips done, skipped, undated and overdue tasks');

// ---- Second run with nothing changed
r = w.sandbox.syncCalendarReminders();
check(r.created === 0 && r.updated === 0 && r.deleted === 0 && r.kept === 2, 'a repeat run changes nothing');

// ---- Changes in the sheet
w.values[1][3] = day(5);          // due date moved
w.values[1][1] = 'MATH 316 Problem set 11 (revised)';
w.values[2][4] = true;            // dentist done
w.values.push(row('New task', 'Task', day(1), false, false, '', 'T-aaaaa8'));
r = w.sandbox.syncCalendarReminders();
const moved = w.events.find((e) => e.tags.claudeHubId === 'T-aaaaa1');
check(moved && moved.start.getDate() === day(5).getDate() && moved.title.endsWith('(revised)'), 'moved due date and new title update the same event');
check(!w.events.some((e) => e.tags.claudeHubId === 'T-aaaaa2'), 'checking a task off removes its event');
check(w.events.some((e) => e.tags.claudeHubId === 'T-aaaaa8'), 'new task gets an event');
check(r.created === 1 && r.updated === 1 && r.deleted === 1, 'counts match');

// ---- Clearing a due date, and events that aren't ours
w.values[w.values.length - 1][3] = '';
const mine = w.events.length;
w.events.push(new w.FakeEvent('Dinner', day(1), day(1), {}));
w.sandbox.syncCalendarReminders();
check(!w.events.some((e) => e.tags.claudeHubId === 'T-aaaaa8'), 'clearing the due date removes the event');
check(w.events.some((e) => e.title === 'Dinner') && w.events.length === mine, 'leaves events without a Claude Hub ID alone');

// ---- Turning it off
w.sandbox.stopCalendarReminders();
check(w.triggers.length === 0, 'stop removes the trigger');
w.sandbox.setUpCalendarReminders();
w.sandbox.setUpCalendarReminders();
check(w.triggers.length === 1, 'running setup twice keeps one trigger');

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);

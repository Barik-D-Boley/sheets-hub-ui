/**
 * Claude Hub calendar reminders.
 *
 * Copies every Planner Log task that has a due date (and isn't Done or Skip)
 * into a "Claude Hub" Google Calendar, as a short event on the due date with a
 * phone alert. Runs every 15 minutes: changed due dates move their event, and
 * finished or undated tasks lose theirs. Events are matched to rows by ID.
 *
 * Setup (once): see docs/NOTIFICATIONS.md. In short, add this file to the
 * sheet's Apps Script project (Extensions > Apps Script), then run
 * setUpCalendarReminders and allow access.
 */

// ---- Settings

var HUB_CALENDAR_NAME = 'Claude Hub';
var REMIND_AT_HOUR = 8;          // local time on the due date (0-23)
var EVENT_MINUTES = 15;          // length of each event
var SYNC_EVERY_MINUTES = 15;     // 1, 5, 10, 15 or 30
var TASKS_TAB = 'Planner Log';
var APP_URL = 'https://barik-d-boley.github.io/sheets-hub-ui/';

var ID_TAG = 'claudeHubId';
var DAY_MS = 24 * 60 * 60 * 1000;

// ---- Run these from the Apps Script editor

/** Turns reminders on: creates the calendar if needed, syncs now, then every 15 minutes. */
function setUpCalendarReminders() {
  removeReminderTriggers_();
  ScriptApp.newTrigger('syncCalendarReminders').timeBased().everyMinutes(SYNC_EVERY_MINUTES).create();
  var result = syncCalendarReminders();
  Logger.log('Reminders on. ' + JSON.stringify(result));
}

/** Turns reminders off. The calendar and its events stay; delete the calendar to remove them. */
function stopCalendarReminders() {
  removeReminderTriggers_();
  Logger.log('Reminders off.');
}

/** One sync. Returns counts, for the log and for tests. */
function syncCalendarReminders() {
  var wanted = wantedEvents_(readTasks_());
  var calendar = hubCalendar_();
  var now = new Date();
  var from = new Date(now.getTime() - 180 * DAY_MS);
  var to = new Date(now.getTime() + 2 * 365 * DAY_MS);
  var counts = { created: 0, updated: 0, deleted: 0, kept: 0 };
  var seen = {};

  calendar.getEvents(from, to).forEach(function (event) {
    var id = event.getTag(ID_TAG);
    if (!id) return; // not ours
    var want = wanted[id];
    if (!want || seen[id]) { event.deleteEvent(); counts.deleted++; return; }
    seen[id] = true;
    var changed = false;
    if (event.getTitle() !== want.title) { event.setTitle(want.title); changed = true; }
    if (event.getStartTime().getTime() !== want.start.getTime()) { event.setTime(want.start, want.end); changed = true; }
    if (event.getDescription() !== want.description) { event.setDescription(want.description); changed = true; }
    if (changed) counts.updated++; else counts.kept++;
  });

  // New events only for today or later; an overdue task's alert has already passed.
  var startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  Object.keys(wanted).forEach(function (id) {
    var want = wanted[id];
    if (seen[id] || want.start < startOfToday) return;
    var event = calendar.createEvent(want.title, want.start, want.end, { description: want.description });
    event.setTag(ID_TAG, id);
    event.removeAllReminders();
    event.addPopupReminder(0);
    counts.created++;
  });
  return counts;
}

// ---- Helpers

function readTasks_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TASKS_TAB);
  if (!sheet) throw new Error('No "' + TASKS_TAB + '" tab.');
  var values = sheet.getDataRange().getValues();
  var header = (values[0] || []).map(function (h) { return String(h).trim().toLowerCase(); });
  var col = function (name) { return header.indexOf(name); };
  var c = { item: col('item'), source: col('source'), due: col('due'), done: col('done'), skip: col('skip'), notes: col('notes'), id: col('id') };
  ['item', 'due', 'done', 'id'].forEach(function (k) {
    if (c[k] < 0) throw new Error('"' + TASKS_TAB + '" is missing a column the reminders need: ' + k);
  });
  return values.slice(1).map(function (row) {
    return {
      id: String(row[c.id] || '').trim(),
      item: String(row[c.item] || '').trim(),
      source: c.source >= 0 ? String(row[c.source] || '').trim() : '',
      due: asDate_(row[c.due]),
      done: row[c.done] === true || String(row[c.done]).toUpperCase() === 'TRUE',
      skip: c.skip >= 0 && (row[c.skip] === true || String(row[c.skip]).toUpperCase() === 'TRUE'),
      notes: c.notes >= 0 ? String(row[c.notes] || '').trim() : '',
    };
  });
}

function wantedEvents_(tasks) {
  var out = {};
  tasks.forEach(function (t) {
    if (!t.id || !t.item || !t.due || t.done || t.skip) return;
    var start = new Date(t.due.getFullYear(), t.due.getMonth(), t.due.getDate(), REMIND_AT_HOUR, 0, 0);
    var lines = [];
    if (t.source) lines.push('Source: ' + t.source);
    if (t.notes) lines.push(t.notes);
    lines.push('Open Claude Hub: ' + APP_URL);
    out[t.id] = {
      title: t.item,
      start: start,
      end: new Date(start.getTime() + EVENT_MINUTES * 60 * 1000),
      description: lines.join('\n'),
    };
  });
  return out;
}

function asDate_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) return v;
  if (typeof v === 'string' && v.trim()) {
    var d = new Date(v.trim());
    if (!isNaN(d)) return d;
  }
  return null;
}

function hubCalendar_() {
  var found = CalendarApp.getCalendarsByName(HUB_CALENDAR_NAME);
  if (found.length) return found[0];
  return CalendarApp.createCalendar(HUB_CALENDAR_NAME, { summary: 'Due dates from the Claude Hub sheet. Managed by a script; edits here are overwritten.' });
}

function removeReminderTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncCalendarReminders') ScriptApp.deleteTrigger(t);
  });
}

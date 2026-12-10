// App state and every action. Each write re-reads the tab, finds rows by ID,
// then sends one atomic batchUpdate. Local state updates first so the UI is instant.
import {
  TABS, PRIORITY, DAILY, ARCHIVED_ON, WHO_VALUES, tabDef, mapColumns, mapFields, rowToItem, isBlankItem, toCell, rawCell, newId, todaySerial,
} from './schema.js';
import { ARCHIVE_AFTER_DAYS } from './config.js';
import { AuthError } from './sheets.js';

const CACHE_KEY = 'hub.cache';
const ARCHIVE_KEY = 'hub.lastArchive';

export class SchemaError extends Error {
  constructor(message) { super(message); this.name = 'SchemaError'; }
}

function storage(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}

export class Store {
  constructor(backend, { cacheKey = CACHE_KEY, persist = true } = {}) {
    this.backend = backend;
    this.cacheKey = cacheKey;
    this.persist = persist;
    this.items = { projects: [], tasks: [] };
    // Morning check-in records, one list per tab (empty when the tab is missing).
    this.daily = emptyDaily();
    // Names from Project Priority, best first. null when the tab is missing.
    this.priority = null;
    this.title = '';
    this.loadedAt = 0;
    this.status = { loading: false, saving: 0, error: null, authExpired: false, schemaError: null };
    this.listeners = new Set();
    this.chain = Promise.resolve();
    this.refreshTimer = null;
  }

  // ---- Events

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this); }
  setStatus(patch) { Object.assign(this.status, patch); this.emit(); }

  // ---- Loading

  loadCached() {
    if (!this.persist) return false;
    const raw = storage(() => localStorage.getItem(this.cacheKey), null);
    if (!raw) return false;
    try {
      const data = JSON.parse(raw);
      this.ingest(data);
      this.loadedAt = data.loadedAt || 0;
      this.emit();
      return true;
    } catch {
      return false;
    }
  }

  clearCache() {
    storage(() => localStorage.removeItem(this.cacheKey));
  }

  ingest(data) {
    const items = {};
    const problems = [];
    this.data = data;
    for (const key of Object.keys(TABS)) {
      const tab = data.tabs[key];
      const { cols, missing } = mapColumns(key, tab.header);
      if (missing.length) problems.push(`"${TABS[key].title}" is missing: ${missing.join(', ')}`);
      tab.cols = cols;
      items[key] = tab.rows
        .map((row, i) => rowToItem(key, row, cols, i))
        .filter((item) => !isBlankItem(item));
    }
    if (problems.length) throw new SchemaError(problems.join('. ') + '.');
    this.items = items;
    this.daily = parseDaily(data.daily);
    this.title = data.title || '';
    this.priority = parsePriority(data.priority);
  }

  // Names of one type ('Project' or 'Goal'), best first: Project Priority
  // order, then anything not ranked there in sheet order.
  ranking(type) {
    const names = [...new Set(this.items.projects.filter((i) => i.type === type && i.name).map((i) => i.name))];
    const pos = new Map((this.priority || []).map((n, i) => [n, i]));
    const sheet = new Map(names.map((n, i) => [n, i]));
    const at = (n) => (pos.has(n) ? pos.get(n) : Infinity);
    return names.sort((a, b) => at(a) - at(b) || sheet.get(a) - sheet.get(b));
  }

  // Whether the sheet has a column for this field (optional ones like Who).
  hasColumn(key, field) {
    return this.data?.tabs?.[key]?.cols?.[field] !== undefined;
  }

  // Projects or goals with at least one open step (on any device).
  isActive(name, type) {
    return this.items.projects.some((i) => i.name === name && i.type === type && !i.finished);
  }

  // Saves a new order for one type. `names` is every active project (or goal),
  // best first. The tab is rewritten as: active projects numbered 1..n, active
  // goals numbered 1..m, then every other row with Priority left blank. Whole
  // rows move, so notes stay with their project, and nothing is removed.
  reorder(type, names) {
    const other = type === 'Project' ? 'Goal' : 'Project';
    const otherNames = this.ranking(other).filter((n) => this.isActive(n, other));
    const projects = type === 'Project' ? names : otherNames;
    const goals = type === 'Goal' ? names : otherNames;
    return this.mutate(
      () => {
        const ranked = [...projects, ...goals];
        this.priority = [...ranked, ...(this.priority || []).filter((n) => !ranked.includes(n))];
      },
      async () => {
        const tab = await this.backend.getPriority();
        if (!tab) throw new Error('The sheet has no "Project Priority" tab, so the order can\'t be saved.');
        const { cols, missing } = mapFields(PRIORITY.fields, tab.header);
        if (missing.length) throw new SchemaError(`"${PRIORITY.title}" is missing: ${missing.join(', ')}.`);
        const width = Math.max(tab.header.length, ...tab.rows.map((r) => r.length), ...Object.values(cols).map((c) => c + 1));
        const rows = tab.rows.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? ''));
        const nameOf = (r) => String(r[cols.name] ?? '').trim();
        const used = new Set();
        const take = (n, t, rank) => {
          let i = rows.findIndex((r, j) => !used.has(j) && nameOf(r) === n);
          let row;
          if (i >= 0) { used.add(i); row = rows[i]; } else { row = Array.from({ length: width }, () => ''); row[cols.name] = n; }
          row[cols.rank] = rank;
          if (cols.type !== undefined) row[cols.type] = t;
          return row;
        };
        const out = [
          ...projects.map((n, i) => take(n, 'Project', i + 1)),
          ...goals.map((n, i) => take(n, 'Goal', i + 1)),
        ];
        // Everything else (finished, no open steps, or unknown) stays, unranked.
        rows.forEach((r, j) => {
          if (used.has(j)) return;
          if (nameOf(r)) r[cols.rank] = '';
          out.push(r);
        });
        await this.backend.batchUpdate([
          { updateCells: { start: { sheetId: tab.sheetId, rowIndex: 1, columnIndex: 0 }, rows: out.map((r) => ({ values: r.map(rawCell) })), fields: 'userEnteredValue' } },
        ]);
      },
    );
  }

  async refresh({ maintenance = true } = {}) {
    this.setStatus({ loading: true });
    try {
      const data = await this.backend.load();
      this.ingest(data);
      this.loadedAt = Date.now();
      this.loadedLive = true; // fresh from the sheet, not the saved copy
      this.status.error = null;
      this.status.schemaError = null;
      this.status.authExpired = false;
      if (this.persist) {
        storage(() => localStorage.setItem(this.cacheKey, JSON.stringify({ ...data, loadedAt: this.loadedAt })));
      }
      this.setStatus({ loading: false });
      if (maintenance) this.enqueue(() => this.maintain(), { silent: true });
    } catch (e) {
      this.handleError(e, { loading: false });
    }
  }

  handleError(e, extra = {}) {
    if (e instanceof AuthError) this.setStatus({ ...extra, authExpired: true });
    else if (e instanceof SchemaError) this.setStatus({ ...extra, schemaError: e.message });
    else this.setStatus({ ...extra, error: e.message || String(e) });
  }

  // Refresh shortly after writes so several quick taps share one reload.
  scheduleRefresh() {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.enqueue(() => this.refresh({ maintenance: false }), { silent: true }), 1500);
  }

  // Run writes one at a time so each one reads the result of the last.
  enqueue(fn, { silent = false } = {}) {
    const run = async () => {
      if (!silent) this.setStatus({ saving: this.status.saving + 1 });
      try {
        return await fn();
      } finally {
        if (!silent) this.setStatus({ saving: Math.max(0, this.status.saving - 1) });
      }
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  // Applies a local change, then the remote one. Rolls back if the remote write fails.
  async mutate(localChange, remote) {
    const snapshot = JSON.stringify(this.items);
    const dailySnapshot = JSON.stringify(this.daily);
    const prioritySnapshot = this.priority && [...this.priority];
    localChange();
    this.emit();
    try {
      await this.enqueue(remote);
      this.scheduleRefresh();
      return true;
    } catch (e) {
      this.items = JSON.parse(snapshot);
      this.daily = JSON.parse(dailySnapshot);
      this.priority = prioritySnapshot;
      this.handleError(e);
      if (!(e instanceof AuthError)) this.scheduleRefresh();
      return false;
    }
  }

  // ---- Helpers for building requests

  async fresh(key) {
    let tab;
    if (TABS[key]) {
      tab = await this.backend.getTab(key);
    } else {
      // Morning check-in tabs are made the first time something is saved to them.
      tab = await this.backend.getDaily(key);
      if (!tab) {
        await this.backend.createDaily(key);
        tab = await this.backend.getDaily(key);
      }
    }
    const { cols, missing } = mapColumns(key, tab.header);
    if (missing.length) throw new SchemaError(`"${tabDef(key).title}" is missing: ${missing.join(', ')}.`);
    const byId = new Map();
    tab.rows.forEach((row, i) => {
      const id = String(row[cols.id] ?? '').trim();
      if (id) byId.set(id, i);
    });
    return { ...tab, cols, byId };
  }

  rowIndexOf(tab, id) {
    const i = tab.byId.get(id);
    if (i === undefined) throw new Error('That row is no longer in the sheet. It may have been deleted or archived. Refreshing.');
    return i + 1; // sheet row index, 0-based, header is 0
  }

  cellRequest(tab, rowIndex, key, field, value) {
    const col = tab.cols[field];
    if (col === undefined) return null;
    const type = tabDef(key).fields[field].type;
    return {
      updateCells: {
        start: { sheetId: tab.sheetId, rowIndex, columnIndex: col },
        rows: [{ values: [toCell(type, value)] }],
        fields: 'userEnteredValue',
      },
    };
  }

  fieldRequests(tab, rowIndex, key, changes) {
    return Object.entries(changes)
      .map(([field, value]) => this.cellRequest(tab, rowIndex, key, field, value))
      .filter(Boolean);
  }

  // Formatting for a newly inserted row: checkboxes, the Device dropdown and date formats.
  rowFormatRequests(tab, rowIndex, key) {
    const reqs = [];
    const range = (col) => ({ sheetId: tab.sheetId, startRowIndex: rowIndex, endRowIndex: rowIndex + 1, startColumnIndex: col, endColumnIndex: col + 1 });
    for (const [field, def] of Object.entries(tabDef(key).fields)) {
      const col = tab.cols[field];
      if (col === undefined) continue;
      if (def.type === 'bool') {
        reqs.push({ setDataValidation: { range: range(col), rule: { condition: { type: 'BOOLEAN' } } } });
      } else if (field === 'who') {
        reqs.push({ setDataValidation: { range: range(col), rule: { condition: { type: 'ONE_OF_LIST', values: WHO_VALUES.map((v) => ({ userEnteredValue: v })) }, strict: true, showCustomUi: true } } });
      } else if (field === 'device') {
        reqs.push({ setDataValidation: { range: range(col), rule: { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'Computer' }, { userEnteredValue: 'Desktop' }] }, strict: true, showCustomUi: true } } });
      } else if (def.type === 'date' && def.format) {
        reqs.push({ repeatCell: { range: range(col), cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: def.format } } }, fields: 'userEnteredFormat.numberFormat' } });
      }
    }
    return reqs;
  }

  insertRowRequests(tab, key, position, values) {
    const width = Math.max(tab.header.length, ...Object.values(tab.cols).map((c) => c + 1));
    const cells = Array.from({ length: width }, () => ({}));
    for (const [field, value] of Object.entries(values)) {
      const col = tab.cols[field];
      if (col === undefined) continue;
      cells[col] = toCell(tabDef(key).fields[field].type, value);
    }
    return [
      { insertDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: position, endIndex: position + 1 }, inheritFromBefore: position > 1 } },
      { updateCells: { start: { sheetId: tab.sheetId, rowIndex: position, columnIndex: 0 }, rows: [{ values: cells }], fields: 'userEnteredValue' } },
      ...this.rowFormatRequests(tab, position, key),
    ];
  }

  allIds(key) {
    return new Set(this.items[key].map((i) => i.id).filter(Boolean));
  }

  // ---- Actions

  toggle(item, value) {
    const key = item.kind;
    const today = todaySerial();
    const changes = { done: value, doneOn: value ? today : '' };
    if (key === 'tasks' && !value) changes.skip = false;
    return this.mutate(
      () => Object.assign(item, changes, { doneOn: value ? today : null, finished: value }),
      async () => {
        const tab = await this.fresh(key);
        const row = this.rowIndexOf(tab, item.id);
        await this.backend.batchUpdate(this.fieldRequests(tab, row, key, changes));
      },
    );
  }

  update(item, changes) {
    const key = item.kind;
    return this.mutate(
      () => {
        Object.assign(item, changes);
        if (key === 'tasks') item.finished = item.done || item.skip;
        else item.finished = item.done;
      },
      async () => {
        const tab = await this.fresh(key);
        const row = this.rowIndexOf(tab, item.id);
        await this.backend.batchUpdate(this.fieldRequests(tab, row, key, changes));
      },
    );
  }

  remove(item) {
    const key = item.kind;
    return this.mutate(
      () => { this.items[key] = this.items[key].filter((i) => i !== item); },
      async () => {
        const tab = await this.fresh(key);
        const row = this.rowIndexOf(tab, item.id);
        await this.backend.batchUpdate([{ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row, endIndex: row + 1 } } }]);
      },
    );
  }

  addTask(fields) {
    const today = todaySerial();
    const values = {
      added: today, source: 'Task', done: false, skip: false, ...fields,
      id: newId(TABS.tasks.idPrefix, this.allIds('tasks')),
    };
    const item = { kind: 'tasks', index: this.items.tasks.length, item: '', notes: '', device: '', source: '', due: null, doneOn: null, skip: false, done: false, ...values, finished: false };
    return this.mutate(
      () => { this.items.tasks.push(item); },
      async () => {
        const tab = await this.fresh('tasks');
        // After the last row that has anything in it.
        let last = tab.rows.length;
        while (last > 0 && (tab.rows[last - 1] || []).every((v) => v === '' || v === null || v === undefined)) last--;
        await this.backend.batchUpdate(this.insertRowRequests(tab, 'tasks', last + 1, values));
      },
    );
  }

  // Adds a step to an existing project or goal, or starts a new one when `isNew`.
  addStep(fields, { isNew = false } = {}) {
    const values = { done: false, ...fields, id: newId(TABS.projects.idPrefix, this.allIds('projects')) };
    if (isNew && values.type === 'Project' && (values.num === undefined || values.num === null || values.num === '')) {
      const nums = this.items.projects.map((i) => i.num).filter((n) => typeof n === 'number');
      values.num = nums.length ? Math.max(...nums) + 1 : 1;
    }
    if (values.type === 'Goal' && isNew) values.num = '';
    const item = { kind: 'projects', index: this.items.projects.length, num: null, phase: '', flag: '', details: '', device: '', doneOn: null, ...values, finished: false };
    return this.mutate(
      () => { this.items.projects.push(item); },
      async () => {
        const tab = await this.fresh('projects');
        const c = tab.cols;
        const val = (row, f) => (c[f] === undefined ? '' : row[c[f]]);
        const isOpen = (row) => !(val(row, 'done') === true || String(val(row, 'done')).toUpperCase() === 'TRUE');
        const hasContent = (row) => String(val(row, 'name') || val(row, 'task') || '').trim() !== '';
        let after = -1;
        tab.rows.forEach((row, i) => {
          if (isOpen(row) && hasContent(row) && String(val(row, 'name')).trim() === values.name) after = i;
        });
        if (after < 0) {
          // A new group, or one with no open steps: after the last open step in the tab.
          tab.rows.forEach((row, i) => { if (isOpen(row) && hasContent(row)) after = i; });
        }
        const position = after + 2; // data index -> sheet index of the row after it
        await this.backend.batchUpdate(this.insertRowRequests(tab, 'projects', position, values));
      },
    );
  }

  renameGroup(name, type, newName, newNum) {
    const targets = this.items.projects.filter((i) => i.name === name && i.type === type);
    return this.mutate(
      () => {
        targets.forEach((i) => { i.name = newName; if (newNum !== undefined) i.num = newNum; });
        if (this.priority) this.priority = this.priority.map((n) => (n === name ? newName : n));
      },
      async () => {
        const tab = await this.fresh('projects');
        const reqs = [];
        tab.rows.forEach((row, i) => {
          if (String(row[tab.cols.name] ?? '').trim() === name && String(row[tab.cols.type] ?? '').trim() === type) {
            const changes = { name: newName };
            if (newNum !== undefined) changes.num = newNum;
            reqs.push(...this.fieldRequests(tab, i + 1, 'projects', changes));
          }
        });
        await this.backend.batchUpdate(reqs);
        // Keep the project's place in Project Priority.
        if (newName === name) return;
        const pr = await this.backend.getPriority();
        if (!pr) return;
        const { cols } = mapFields(PRIORITY.fields, pr.header);
        if (cols.name === undefined) return;
        const renames = [];
        pr.rows.forEach((row, i) => {
          if (String(row[cols.name] ?? '').trim() === name) {
            renames.push({ updateCells: { start: { sheetId: pr.sheetId, rowIndex: i + 1, columnIndex: cols.name }, rows: [{ values: [toCell('text', newName)] }], fields: 'userEnteredValue' } });
          }
        });
        await this.backend.batchUpdate(renames);
      },
    );
  }

  // ---- Morning check-in

  // Inserts a row after the last non-empty one.
  // Several rows go in one batch, one under the other.
  appendRequests(tab, key, ...rows) {
    let last = tab.rows.length;
    while (last > 0 && (tab.rows[last - 1] || []).every((v) => v === '' || v === null || v === undefined)) last--;
    return rows.flatMap((values, k) => this.insertRowRequests(tab, key, last + 1 + k, values));
  }

  // Records for one date (a serial) from a fresh tab, by row.
  rowsOn(tab, key, date) {
    return tab.rows
      .map((row, i) => ({ rec: rowToItem(key, row, tab.cols, i), row: i + 1 }))
      .filter(({ rec }) => rec.date === date);
  }

  // Answers for one day: [{ habit, answer }], answer '' to clear it. Updates
  // that day's row for a habit if there is one, otherwise adds a row.
  saveHabitAnswers(date, answers) {
    const ids = new Set(this.daily.habitLog.map((r) => r.id));
    const local = answers.map(({ habit, answer }) => {
      const existing = this.daily.habitLog.find((r) => r.date === date && r.habitId === habit.id);
      const id = existing?.id || newId(DAILY.habitLog.idPrefix, ids);
      ids.add(id);
      return { habit, answer, existing, id };
    });
    return this.mutate(
      () => {
        for (const a of local) {
          if (a.existing) a.existing.answer = a.answer;
          else if (a.answer !== '') this.daily.habitLog.push({ kind: 'habitLog', date, habit: a.habit.habit, habitId: a.habit.id, answer: a.answer, id: a.id });
        }
      },
      async () => {
        const tab = await this.fresh('habitLog');
        const today = this.rowsOn(tab, 'habitLog', date);
        const reqs = [];
        const adds = [];
        for (const a of local) {
          const hit = today.find(({ rec }) => rec.habitId === a.habit.id);
          if (hit) reqs.push(...this.fieldRequests(tab, hit.row, 'habitLog', { answer: a.answer, habit: a.habit.habit }));
          else if (a.answer !== '') adds.push({ date, habit: a.habit.habit, answer: a.answer, habitId: a.habit.id, id: a.id });
        }
        // Updates first (they use current row numbers), then the new rows below.
        await this.backend.batchUpdate([...reqs, ...(adds.length ? this.appendRequests(tab, 'habitLog', ...adds) : [])]);
      },
    );
  }

  addHabit({ habit, answers }) {
    const values = { habit, answers, active: true, id: newId(DAILY.habits.idPrefix, new Set(this.daily.habits.map((h) => h.id))) };
    return this.mutate(
      () => { this.daily.habits.push({ kind: 'habits', index: this.daily.habits.length, ...values }); },
      async () => {
        const tab = await this.fresh('habits');
        await this.backend.batchUpdate(this.appendRequests(tab, 'habits', values));
      },
    );
  }

  updateHabit(habit, changes) {
    return this.mutate(
      () => { Object.assign(habit, changes); },
      async () => {
        const tab = await this.fresh('habits');
        const row = this.rowIndexOf(tab, habit.id);
        await this.backend.batchUpdate(this.fieldRequests(tab, row, 'habits', changes));
      },
    );
  }

  // One journal entry per day. Saving new words clears the tidied Entry, so
  // Claude tidies it again.
  saveJournal(date, raw) {
    const today = todaySerial();
    const existing = this.daily.journal.find((j) => j.date === date);
    if (existing && existing.raw === raw) return Promise.resolve(true);
    const id = existing?.id || newId(DAILY.journal.idPrefix, new Set(this.daily.journal.map((j) => j.id)));
    return this.mutate(
      () => {
        if (existing) Object.assign(existing, { raw, entry: '', written: today });
        else this.daily.journal.push({ kind: 'journal', date, raw, entry: '', written: today, id });
      },
      async () => {
        const tab = await this.fresh('journal');
        const hit = this.rowsOn(tab, 'journal', date)[0];
        if (hit) await this.backend.batchUpdate(this.fieldRequests(tab, hit.row, 'journal', { raw, entry: '', written: today }));
        else await this.backend.batchUpdate(this.appendRequests(tab, 'journal', { date, raw, written: today, id }));
      },
    );
  }

  // The day's picks: item IDs (tasks and steps), plus their text so the tab
  // reads well on its own.
  savePlan(date, ids) {
    const all = [...this.items.tasks, ...this.items.projects];
    const text = ids.map((id) => {
      const it = all.find((i) => i.id === id);
      if (!it) return '';
      return it.kind === 'tasks' ? it.item : `${it.name}: ${it.task}`;
    }).filter(Boolean).join('\n');
    const values = { itemIds: ids.join(', '), items: text };
    const existing = this.daily.plan.find((p) => p.date === date);
    const id = existing?.id || newId(DAILY.plan.idPrefix, new Set(this.daily.plan.map((p) => p.id)));
    return this.mutate(
      () => {
        if (existing) Object.assign(existing, values);
        else this.daily.plan.push({ kind: 'plan', date, ...values, id });
      },
      async () => {
        const tab = await this.fresh('plan');
        const hit = this.rowsOn(tab, 'plan', date)[0];
        if (hit) await this.backend.batchUpdate(this.fieldRequests(tab, hit.row, 'plan', values));
        else await this.backend.batchUpdate(this.appendRequests(tab, 'plan', { date, ...values, id }));
      },
    );
  }

  // The IDs picked for a day, in order.
  planIds(date) {
    const p = this.daily.plan.find((x) => x.date === date);
    return p ? p.itemIds.split(/[\s,]+/).filter(Boolean) : null;
  }

  // ---- Maintenance: fill missing IDs and Done on, then archive old rows (once a day).

  async maintain() {
    try {
      let changed = false;
      for (const key of Object.keys(TABS)) {
        if (await this.repair(key)) changed = true;
      }
      const today = todaySerial();
      const last = Number(storage(() => localStorage.getItem(this.archiveKey()), 0)) || 0;
      if (last !== today) {
        let ok = true;
        for (const key of Object.keys(TABS)) {
          try {
            if (await this.archive(key)) changed = true;
          } catch (e) {
            ok = false;
            throw e;
          }
        }
        if (ok) storage(() => localStorage.setItem(this.archiveKey(), String(today)));
      }
      if (changed) await this.refresh({ maintenance: false });
    } catch (e) {
      this.handleError(e);
    }
  }

  archiveKey() { return `${ARCHIVE_KEY}.${this.cacheKey}`; }

  async repair(key) {
    const tab = await this.fresh(key);
    const today = todaySerial();
    const existing = new Set(tab.byId.keys());
    const reqs = [];
    tab.rows.forEach((row, i) => {
      const item = rowToItem(key, row, tab.cols, i);
      if (isBlankItem(item)) return;
      const changes = {};
      if (!item.id) {
        const id = newId(TABS[key].idPrefix, existing);
        existing.add(id);
        changes.id = id;
      }
      if (item.finished && item.doneOn === null) changes.doneOn = today;
      if (Object.keys(changes).length) reqs.push(...this.fieldRequests(tab, i + 1, key, changes));
    });
    if (!reqs.length) return false;
    await this.backend.batchUpdate(reqs);
    return true;
  }

  async archive(key) {
    const archive = this.data?.archives?.[key];
    if (!archive || !archive.header.length) return false;
    const tab = await this.fresh(key);
    const cutoff = todaySerial() - ARCHIVE_AFTER_DAYS;
    const old = [];
    tab.rows.forEach((row, i) => {
      const item = rowToItem(key, row, tab.cols, i);
      if (!isBlankItem(item) && item.finished && item.doneOn !== null && item.doneOn < cutoff) old.push(i);
    });
    if (!old.length) return false;

    // Map archive columns to source columns by header name.
    const srcIndex = new Map(tab.header.map((h, i) => [String(h).trim().toLowerCase(), i]));
    const fieldByHeader = new Map(Object.entries(TABS[key].fields).map(([f, d]) => [d.header.toLowerCase(), d]));
    const today = todaySerial();
    const rows = old.map((i) => ({
      values: archive.header.map((h) => {
        const name = String(h).trim().toLowerCase();
        if (name === ARCHIVED_ON.toLowerCase()) {
          return { userEnteredValue: { numberValue: today }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } };
        }
        const j = srcIndex.get(name);
        const raw = j === undefined ? '' : tab.rows[i][j];
        const def = fieldByHeader.get(name);
        if (raw === '' || raw === null || raw === undefined) return {};
        if (typeof raw === 'boolean') return { userEnteredValue: { boolValue: raw } };
        if (typeof raw === 'number') {
          const cell = { userEnteredValue: { numberValue: raw } };
          if (def?.type === 'date') cell.userEnteredFormat = { numberFormat: { type: 'DATE', pattern: def.format || 'yyyy-mm-dd' } };
          return cell;
        }
        return { userEnteredValue: { stringValue: String(raw) } };
      }),
    }));
    // Delete from the bottom up so earlier indexes stay valid. Same batch as the
    // append, so the rows are never deleted without being archived.
    const deletes = [...old].sort((a, b) => b - a).map((i) => ({
      deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: i + 1, endIndex: i + 2 } },
    }));
    await this.backend.batchUpdate([
      { appendCells: { sheetId: archive.sheetId, rows, fields: 'userEnteredValue,userEnteredFormat.numberFormat' } },
      ...deletes,
    ]);
    return true;
  }
}

function emptyDaily() {
  return Object.fromEntries(Object.keys(DAILY).map((k) => [k, []]));
}

// Morning check-in tabs into records. A tab missing a column is read as far as
// it goes; saving to it reports the missing header.
function parseDaily(daily) {
  const out = emptyDaily();
  for (const key of Object.keys(DAILY)) {
    const tab = daily?.[key];
    if (!tab) continue;
    const { cols } = mapColumns(key, tab.header);
    out[key] = tab.rows
      .map((row, i) => rowToItem(key, row, cols, i))
      .filter((r) => Object.entries(r).some(([k, v]) => k !== 'kind' && k !== 'index' && v !== '' && v !== null && v !== false));
  }
  return out;
}

// Names from Project Priority, sorted by Priority, then by row.
function parsePriority(tab) {
  if (!tab) return null;
  const { cols, missing } = mapFields(PRIORITY.fields, tab.header);
  if (missing.length) return null;
  return tab.rows
    .map((r, i) => ({ name: String(r[cols.name] ?? '').trim(), rank: typeof r[cols.rank] === 'number' ? r[cols.rank] : Number(r[cols.rank]) || Infinity, i }))
    .filter((x) => x.name)
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.name);
}

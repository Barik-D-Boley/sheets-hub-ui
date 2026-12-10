// Tab and column definitions, and conversion between sheet rows and items.
// Columns are found by header text, so their order in the sheet doesn't matter.

export const TABS = {
  projects: {
    title: 'Projects',
    archive: 'Projects Archive',
    idPrefix: 'P',
    fields: {
      num: { header: '#', type: 'number' },
      name: { header: 'Project or goal', type: 'text', required: true },
      type: { header: 'Type', type: 'text', required: true },
      phase: { header: 'Phase', type: 'text' },
      task: { header: 'Task', type: 'text', required: true },
      flag: { header: 'Flag', type: 'text' },
      done: { header: 'Done', type: 'bool', required: true },
      details: { header: 'Details', type: 'text' },
      device: { header: 'Device', type: 'text' },
      doneOn: { header: 'Done on', type: 'date', required: true, format: 'yyyy-mm-dd' },
      id: { header: 'ID', type: 'text', required: true },
      who: { header: 'Who', type: 'text' },
    },
  },
  tasks: {
    title: 'Planner Log',
    archive: 'Planner Log Archive',
    idPrefix: 'T',
    fields: {
      added: { header: 'Date Added', type: 'date', format: 'yyyy-mm-dd' },
      item: { header: 'Item', type: 'text', required: true },
      source: { header: 'Source', type: 'text' },
      due: { header: 'Due', type: 'date', format: 'ddd mmm d, yyyy' },
      done: { header: 'Done', type: 'bool', required: true },
      skip: { header: 'Skip', type: 'bool' },
      notes: { header: 'Notes', type: 'text' },
      device: { header: 'Device', type: 'text' },
      doneOn: { header: 'Done on', type: 'date', required: true, format: 'yyyy-mm-dd' },
      id: { header: 'ID', type: 'text', required: true },
      who: { header: 'Who', type: 'text' },
    },
  },
};

// Project Priority: the ranking of active projects and of active goals, read by
// the app and by Claude. Projects are numbered 1, 2, 3, ... and goals separately
// 1, 2, 3, ...; Type says which. Optional: without it, projects show in sheet order.
export const PRIORITY = {
  title: 'Project Priority',
  fields: {
    rank: { header: 'Priority', type: 'number', required: true },
    name: { header: 'Project or goal', type: 'text', required: true },
    notes: { header: 'Notes', type: 'text' },
    type: { header: 'Type', type: 'text' },
  },
};

// Morning check-in tabs. All optional: the app creates each one, with its
// header row, the first time it saves to it.
export const DAILY = {
  habits: {
    title: 'Habits',
    idPrefix: 'H',
    fields: {
      habit: { header: 'Habit', type: 'text', required: true },
      // "Yes / No" (or blank), your own scale like "No / A little / A lot", or "Number".
      answers: { header: 'Answers', type: 'text' },
      active: { header: 'Active', type: 'bool' },
      id: { header: 'ID', type: 'text', required: true },
    },
  },
  habitLog: {
    title: 'Habit Log',
    idPrefix: 'L',
    fields: {
      date: { header: 'Date', type: 'date', required: true, format: 'yyyy-mm-dd' },
      habit: { header: 'Habit', type: 'text' },
      answer: { header: 'Answer', type: 'raw' },
      habitId: { header: 'Habit ID', type: 'text', required: true },
      id: { header: 'ID', type: 'text', required: true },
    },
  },
  journal: {
    title: 'Journal',
    idPrefix: 'J',
    fields: {
      date: { header: 'Date', type: 'date', required: true, format: 'yyyy-mm-dd' },
      raw: { header: 'Raw', type: 'text', required: true },
      entry: { header: 'Entry', type: 'text' },
      written: { header: 'Written', type: 'date', format: 'yyyy-mm-dd' },
      id: { header: 'ID', type: 'text', required: true },
    },
  },
  plan: {
    title: 'Today Plan',
    idPrefix: 'D',
    fields: {
      date: { header: 'Date', type: 'date', required: true, format: 'yyyy-mm-dd' },
      itemIds: { header: 'Item IDs', type: 'text', required: true },
      items: { header: 'Items', type: 'text' },
      id: { header: 'ID', type: 'text', required: true },
    },
  },
};

// The field definitions for a main tab or a daily one.
export function tabDef(key) {
  return TABS[key] || DAILY[key];
}

// Answer choices for a habit: a list of labels, or 'number'.
export function habitChoices(answers) {
  const s = String(answers || '').trim();
  if (!s) return ['Yes', 'No'];
  if (/^numbers?$/i.test(s)) return 'number';
  const list = s.split(/\s*[/,|]\s*/).map((x) => x.trim()).filter(Boolean);
  return list.length >= 2 ? list : ['Yes', 'No'];
}

// Planner Log rows are sorted into categories by their Source.
export const CATEGORIES = ['personal', 'homework', 'email', 'calling'];
export const CATEGORY_LABEL = { personal: 'Personal', homework: 'Homework', email: 'Email', calling: 'Calling' };
// The Source a task added under each category gets.
export const CATEGORY_SOURCE = { personal: 'Task', homework: 'Canvas', email: 'Email check', calling: 'Calling' };

export function categoryOf(source) {
  const s = String(source || '').trim().toLowerCase();
  if (s === 'canvas' || s === 'homework') return 'homework';
  if (s.startsWith('email')) return 'email';
  if (s === 'calling') return 'calling';
  return 'personal';
}

export const DEVICES = ['', 'Computer', 'Desktop'];

// Who acts next on a row. Blank means Barik.
export const WHO_VALUES = ['Claude', 'Review', 'Waiting'];
export const WHO_MODES = ['all', 'claude', 'review', 'me'];

export function whoOf(value) {
  const s = String(value || '').trim().toLowerCase();
  return s === 'claude' || s === 'review' || s === 'waiting' ? s : 'me';
}

// Waiting rows never match a filter; views list them in their own section.
export function whoAllowed(value, mode) {
  const w = whoOf(value);
  if (w === 'waiting') return false;
  return mode === 'all' || mode === w;
}
export const ARCHIVED_ON = 'Archived on';

// ---- Dates. The sheet stores dates as serial numbers (days since 1899-12-30).

const EPOCH = Date.UTC(1899, 11, 30);
const DAY = 86400000;

export function todaySerial(now = new Date()) {
  return Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - EPOCH) / DAY);
}

export function serialToISO(serial) {
  if (serial === null || serial === undefined || serial === '') return '';
  const d = new Date(EPOCH + Math.floor(serial) * DAY);
  return d.toISOString().slice(0, 10);
}

export function isoToSerial(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - EPOCH) / DAY);
}

export function serialToDate(serial) {
  const d = new Date(EPOCH + Math.floor(serial) * DAY);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// ---- Header mapping

// Returns { fieldKey: columnIndex } for one tab, plus the list of missing required headers.
export function mapColumns(tabKey, headerRow) {
  return mapFields(tabDef(tabKey).fields, headerRow);
}

export function mapFields(fields, headerRow) {
  const cols = {};
  const missing = [];
  const normalized = (headerRow || []).map((h) => String(h ?? '').trim().toLowerCase());
  for (const [key, def] of Object.entries(fields)) {
    const i = normalized.indexOf(def.header.toLowerCase());
    if (i >= 0) cols[key] = i;
    else if (def.required) missing.push(def.header);
  }
  return { cols, missing };
}

// ---- Value normalization

function asBool(v) {
  if (v === true || v === false) return v;
  if (typeof v === 'string') return v.trim().toUpperCase() === 'TRUE';
  return false;
}

function asSerial(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim()) {
    const s = isoToSerial(v.trim());
    if (s !== null) return s;
    const parsed = new Date(v);
    if (!isNaN(parsed)) return todaySerial(parsed);
  }
  return null;
}

function asText(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

function asNumber(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && !isNaN(+v)) return +v;
  return null;
}

// Turns one sheet row into an item. `index` is the 0-based data row (sheet row = index + 2).
export function rowToItem(tabKey, row, cols, index) {
  const fields = tabDef(tabKey).fields;
  const item = { kind: tabKey, index };
  for (const [key, def] of Object.entries(fields)) {
    const raw = cols[key] === undefined ? undefined : row[cols[key]];
    if (def.type === 'bool') item[key] = asBool(raw);
    else if (def.type === 'date') item[key] = asSerial(raw);
    else if (def.type === 'number') item[key] = asNumber(raw);
    else if (def.type === 'raw') item[key] = typeof raw === 'number' ? raw : asText(raw).trim();
    else item[key] = asText(raw).trim();
  }
  if (tabKey === 'tasks') item.finished = item.done || item.skip;
  else if (tabKey === 'projects') item.finished = item.done;
  return item;
}

export function isBlankItem(item) {
  return item.kind === 'projects' ? !item.name && !item.task : !item.item;
}

// Converts a field value to a Sheets API CellData for updateCells.
export function toCell(type, value) {
  if (value === null || value === undefined || value === '') return {};
  if (type === 'raw') return rawCell(value);
  if (type === 'bool') return { userEnteredValue: { boolValue: !!value } };
  if (type === 'date') {
    const serial = typeof value === 'number' ? value : isoToSerial(value);
    return serial === null ? {} : { userEnteredValue: { numberValue: serial } };
  }
  if (type === 'number') return { userEnteredValue: { numberValue: Number(value) } };
  return { userEnteredValue: { stringValue: String(value) } };
}

export function newId(prefix, existing) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (;;) {
    let s = '';
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    for (const b of bytes) s += chars[b % chars.length];
    if (!/[a-z]/.test(s)) continue;
    const id = `${prefix}-${s}`;
    if (!existing || !existing.has(id)) return id;
  }
}

// A raw value read with UNFORMATTED_VALUE, written back unchanged (used when
// moving whole rows). Empty cells clear the target.
export function rawCell(v) {
  if (v === null || v === undefined || v === '') return {};
  if (typeof v === 'boolean') return { userEnteredValue: { boolValue: v } };
  if (typeof v === 'number') return { userEnteredValue: { numberValue: v } };
  return { userEnteredValue: { stringValue: String(v) } };
}

// "[2] Hardware" -> "Hardware". Only for display; the sheet keeps the number.
export function phaseLabel(phase) {
  return String(phase || '').replace(/^\s*\[\d+\]\s*/, '');
}

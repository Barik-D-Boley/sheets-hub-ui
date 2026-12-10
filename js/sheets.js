// Google Sheets backend. Reads with values.get/batchGet, writes with batchUpdate.
import { TABS, PRIORITY, DAILY } from './schema.js';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

export class AuthError extends Error {
  constructor(message = 'Signed out') { super(message); this.name = 'AuthError'; }
}

export class SheetError extends Error {
  constructor(message, status) { super(message); this.name = 'SheetError'; this.status = status; }
}

function rangeFor(title, cols = 'A:Z') {
  return `'${title.replace(/'/g, "''")}'!${cols}`;
}

export class SheetsBackend {
  constructor(spreadsheetId, getToken) {
    this.id = spreadsheetId;
    this.getToken = getToken;
    this.meta = null; // title -> sheetId
  }

  async request(path, options = {}) {
    // getToken may return a promise while sign-in is being renewed.
    let token;
    try { token = await this.getToken(); } catch { token = null; }
    if (!token) throw new AuthError();
    const res = await fetch(`${API}/${encodeURIComponent(this.id)}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
    });
    if (res.status === 401) throw new AuthError();
    let body = null;
    try { body = await res.json(); } catch { /* checked below */ }
    return checkResponse(res.status, body);
  }

  async loadMeta() {
    const data = await this.request('?fields=properties.title,sheets.properties(sheetId,title)');
    this.meta = {};
    for (const s of data.sheets || []) this.meta[s.properties.title] = s.properties.sheetId;
    this.title = data.properties?.title || '';
    return this.meta;
  }

  sheetId(title) {
    return this.meta ? this.meta[title] : undefined;
  }

  async load() {
    await this.loadMeta();
    const titles = [];
    for (const key of Object.keys(TABS)) {
      const t = TABS[key];
      if (this.sheetId(t.title) === undefined) throw new SheetError(`The sheet has no "${t.title}" tab.`);
      titles.push(rangeFor(t.title));
    }
    const archiveTitles = Object.keys(TABS).map((k) => TABS[k].archive).filter((t) => this.sheetId(t) !== undefined);
    const hasPriority = this.sheetId(PRIORITY.title) !== undefined;
    const dailyKeys = Object.keys(DAILY).filter((k) => this.sheetId(DAILY[k].title) !== undefined);
    const ranges = [...titles, ...archiveTitles.map((t) => rangeFor(t, '1:1')), ...(hasPriority ? [rangeFor(PRIORITY.title)] : []), ...dailyKeys.map((k) => rangeFor(DAILY[k].title))];
    const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
    const data = await this.request(`/values:batchGet?${qs}&majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const vr = data.valueRanges || [];
    const out = { title: this.title, tabs: {}, archives: {} };
    Object.keys(TABS).forEach((key, i) => {
      const values = vr[i]?.values || [];
      out.tabs[key] = { sheetId: this.sheetId(TABS[key].title), header: values[0] || [], rows: values.slice(1) };
    });
    Object.keys(TABS).forEach((key) => {
      const title = TABS[key].archive;
      const j = archiveTitles.indexOf(title);
      out.archives[key] = j < 0 ? null : { sheetId: this.sheetId(title), header: vr[titles.length + j]?.values?.[0] || [] };
    });
    if (hasPriority) {
      const values = vr[titles.length + archiveTitles.length]?.values || [];
      out.priority = { sheetId: this.sheetId(PRIORITY.title), header: values[0] || [], rows: values.slice(1) };
    } else {
      out.priority = null;
    }
    // Morning check-in tabs that exist; missing ones are null.
    const start = titles.length + archiveTitles.length + (hasPriority ? 1 : 0);
    out.daily = {};
    for (const k of Object.keys(DAILY)) {
      const j = dailyKeys.indexOf(k);
      const values = j < 0 ? null : vr[start + j]?.values || [];
      out.daily[k] = values ? { sheetId: this.sheetId(DAILY[k].title), header: values[0] || [], rows: values.slice(1) } : null;
    }
    return out;
  }

  // Fresh read of a morning check-in tab, or null if it doesn't exist yet.
  async getDaily(key) {
    await this.loadMeta();
    const title = DAILY[key].title;
    if (this.sheetId(title) === undefined) return null;
    const data = await this.request(`/values/${encodeURIComponent(rangeFor(title))}?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const values = data.values || [];
    return { sheetId: this.sheetId(title), header: values[0] || [], rows: values.slice(1) };
  }

  // Adds a morning check-in tab with its header row (bold, frozen).
  async createDaily(key) {
    const def = DAILY[key];
    const sheetId = 100000 + Math.floor(Math.random() * 1e9);
    await this.batchUpdate(newTabRequests(sheetId, def));
    await this.loadMeta();
  }

  // Fresh read of one tab, used right before a write to find rows by ID.
  async getTab(key) {
    if (!this.meta) await this.loadMeta();
    const title = TABS[key].title;
    const data = await this.request(`/values/${encodeURIComponent(rangeFor(title))}?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const values = data.values || [];
    return { sheetId: this.sheetId(title), header: values[0] || [], rows: values.slice(1) };
  }

  // Fresh read of Project Priority, or null if the sheet has no such tab.
  async getPriority() {
    await this.loadMeta();
    const title = PRIORITY.title;
    if (this.sheetId(title) === undefined) return null;
    const data = await this.request(`/values/${encodeURIComponent(rangeFor(title))}?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    const values = data.values || [];
    return { sheetId: this.sheetId(title), header: values[0] || [], rows: values.slice(1) };
  }

  async batchUpdate(requests) {
    if (!requests.length) return null;
    return this.request(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
  }
}

// The requests that add a tab with a bold, frozen header row.
export function newTabRequests(sheetId, def) {
  const headers = Object.values(def.fields).map((f) => f.header);
  return [
    { addSheet: { properties: { sheetId, title: def.title, gridProperties: { frozenRowCount: 1 } } } },
    { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: headers.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }], fields: 'userEnteredValue,userEnteredFormat.textFormat.bold' } },
  ];
}

// Turns a Sheets API status and JSON body into the body, or a SheetError.
function checkResponse(status, body) {
  if (status >= 200 && status < 300 && body) return body;
  let message = body?.error?.message || `Google Sheets returned ${status}`;
  if (status === 403) message = `No access to this sheet. ${message}`;
  if (status === 404) message = 'Sheet not found. Check the link or ID.';
  throw new SheetError(message, status);
}

// The same backend, sent through the Apps Script relay in the owner's Google
// account (apps-script/Relay.gs) instead of signing in with Google. The relay
// checks the key and only reaches the sheet it is attached to.
export class RelayBackend extends SheetsBackend {
  constructor(url, key) {
    super('', null);
    this.url = url;
    this.key = key;
  }

  async request(path, options = {}) {
    let res;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        // text/plain keeps it a "simple" request: Apps Script can't answer a CORS preflight.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key: this.key, method: options.method || 'GET', path, body: options.body ? JSON.parse(options.body) : undefined }),
      });
    } catch {
      throw new SheetError('Couldn\'t reach the relay. Check your connection.');
    }
    let data = null;
    try { data = await res.json(); } catch { /* checked below */ }
    if (!res.ok || !data || typeof data.status !== 'number') {
      throw new SheetError('The relay didn\'t answer as expected. Check its web app URL, and that it\'s deployed with access for Anyone.', res.status);
    }
    if (data.id) this.id = data.id;
    if (data.status === 401) throw new SheetError('The relay key is wrong. Connect the relay again from the menu.', 401);
    return checkResponse(data.status, data.body);
  }
}

// Accepts a full sheet URL or a bare ID.
export function parseSpreadsheetId(input) {
  const s = (input || '').trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(s);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return null;
}

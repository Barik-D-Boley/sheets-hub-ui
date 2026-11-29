// Google Sheets backend. Reads with values.get/batchGet, writes with batchUpdate.
import { TABS, PRIORITY } from './schema.js';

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
    if (!res.ok) {
      let message = `Google Sheets returned ${res.status}`;
      try {
        const body = await res.json();
        if (body?.error?.message) message = body.error.message;
      } catch { /* keep default */ }
      if (res.status === 403) message = `No access to this sheet. ${message}`;
      if (res.status === 404) message = 'Sheet not found. Check the link or ID.';
      throw new SheetError(message, res.status);
    }
    return res.json();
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
    const ranges = [...titles, ...archiveTitles.map((t) => rangeFor(t, '1:1')), ...(hasPriority ? [rangeFor(PRIORITY.title)] : [])];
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
    return out;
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

// Accepts a full sheet URL or a bare ID.
export function parseSpreadsheetId(input) {
  const s = (input || '').trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(s);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return null;
}

// Rendering and event handling.
import { todaySerial, serialToDate, serialToISO, isoToSerial, deviceAllowed } from './schema.js';
import { RECENT_DONE_DAYS } from './config.js';
import { FILTERS, FILTER_KEYS, TASK_CATS, CAT_LABEL, CAT_SOURCE, buildCards, cardTasks, categoryOf, splitCourse } from './board.js';

const $ = (sel, root = document) => root.querySelector(sel);

const ICON = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  laptop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 19h18"/></svg>',
  desktop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16v4"/></svg>',
  sheet: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/></svg>',
  help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/></svg>',
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const DEVICE_KEY = 'hub.device';
const FILTER_KEY = 'hub.filter';
// Open items shown on a board card before "+N more".
const CARD_ITEMS = 6;
const MODES = ['phone', 'laptop', 'desktop', 'all'];
const MODE_LABEL = { phone: 'Phone', laptop: 'Laptop', desktop: 'Desktop', all: 'All' };

function defaultMode() {
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  const small = window.innerWidth < 700;
  return touch && small ? 'phone' : 'all';
}

// ---- Date labels

const WEEKDAY = { weekday: 'short', month: 'short', day: 'numeric' };

function dueLabel(serial, today) {
  const diff = serial - today;
  if (diff < 0) return { text: diff === -1 ? 'Due yesterday' : `${-diff} days overdue`, cls: 'is-overdue' };
  if (diff === 0) return { text: 'Due today', cls: 'is-today' };
  if (diff === 1) return { text: 'Tomorrow', cls: '' };
  const d = serialToDate(serial);
  const opts = diff < 180 ? WEEKDAY : { ...WEEKDAY, year: 'numeric' };
  return { text: d.toLocaleDateString(undefined, opts), cls: '' };
}

function dayLabel(serial, today) {
  if (serial === today) return 'Today';
  if (serial === today - 1) return 'Yesterday';
  return serialToDate(serial).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function ago(ms) {
  if (!ms) return '';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return 'Updated just now';
  const m = Math.round(s / 60);
  if (m < 60) return `Updated ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `Updated ${h} h ago`;
  return `Updated ${Math.round(h / 24)} d ago`;
}

// ---- Grouping helpers

function groupsOf(items, type) {
  const map = new Map();
  for (const it of items) {
    if (it.type !== type) continue;
    if (!map.has(it.name)) map.set(it.name, { name: it.name, type, num: null, steps: [] });
    const g = map.get(it.name);
    g.steps.push(it);
    if (g.num === null && typeof it.num === 'number') g.num = it.num;
  }
  return [...map.values()];
}

function phasesOf(steps) {
  const map = new Map();
  for (const s of steps) {
    const p = s.phase || '';
    if (!map.has(p)) map.set(p, []);
    map.get(p).push(s);
  }
  return [...map.entries()];
}

const HOT_FLAGS = new Set(['IMPORTANT', 'CRITICAL', 'URGENT']);

export class UI {
  constructor(store, ctx) {
    this.store = store;
    this.ctx = ctx; // { live, signIn, signOut, changeSheet, exitDemo, sheetUrl }
    this.mode = (() => {
      try { const m = localStorage.getItem(DEVICE_KEY); if (MODES.includes(m)) return m; } catch { /* ignore */ }
      return defaultMode();
    })();
    this.filter = (() => {
      try { const f = localStorage.getItem(FILTER_KEY); if (FILTER_KEYS.includes(f) && f !== 'done') return f; } catch { /* ignore */ }
      return 'all';
    })();
    this.cols = 0;
    this.view = $('#view');
    this.dialog = $('#dialog');
    this.toastEl = $('#toast');
    this.leaving = new Set();
    this.openDetails = new Set();
    this.bind();
  }

  // ---- Wiring

  bind() {
    window.addEventListener('hashchange', () => { this.render(); window.scrollTo(0, 0); });
    $('#device').addEventListener('change', (e) => {
      this.mode = e.target.value;
      try { localStorage.setItem(DEVICE_KEY, this.mode); } catch { /* ignore */ }
      this.render();
    });
    $('#filters').innerHTML = FILTERS.map((f) => `<a href="#/${f.key}" data-filter="${f.key}">${esc(f.label)}</a>`).join('');
    window.addEventListener('resize', () => { if (this.route().view === 'board' && this.colCount() !== this.cols) this.layoutBoard(); });
    $('#refresh').addEventListener('click', () => this.store.refresh());
    $('#menu-btn').addEventListener('click', () => this.openMenu());
    $('#fab').addEventListener('click', () => this.openAdd());
    this.view.addEventListener('click', (e) => this.onViewClick(e));
    this.view.addEventListener('submit', (e) => this.onQuickAdd(e));
    this.view.addEventListener('toggle', (e) => {
      const d = e.target;
      if (!d.dataset?.key) return;
      if (d.open) this.openDetails.add(d.dataset.key); else this.openDetails.delete(d.dataset.key);
    }, true);
    $('#banner').addEventListener('click', (e) => this.onBannerClick(e));
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.closeDialog(); });
    this.dialog.addEventListener('close', () => { this.dialog.innerHTML = ''; });
    setInterval(() => this.renderSync(), 30000);
  }

  route() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    if (parts[0] === 'g' && parts.length >= 3) {
      return { view: 'group', type: parts[1] === 'goal' ? 'Goal' : 'Project', name: decodeURIComponent(parts.slice(2).join('/')) };
    }
    if (parts[0] === 'c' && parts.length >= 3 && TASK_CATS.includes(parts[1])) {
      return { view: 'cat', cat: parts[1], name: decodeURIComponent(parts.slice(2).join('/')) };
    }
    if (parts[0] === 'done') return { view: 'done' };
    if (FILTER_KEYS.includes(parts[0])) return { view: 'board', filter: parts[0] };
    return { view: 'board', filter: this.filter };
  }

  boardHref() {
    return `#/${this.filter}`;
  }

  groupHref(type, name) {
    return `#/g/${type === 'Goal' ? 'goal' : 'project'}/${encodeURIComponent(name)}`;
  }

  visible(item) {
    return deviceAllowed(item.device, this.mode);
  }

  // ---- Render

  render() {
    document.body.classList.remove('is-setup');
    const r = this.route();
    if (r.view === 'board' && r.filter !== this.filter) {
      this.filter = r.filter;
      try { localStorage.setItem(FILTER_KEY, this.filter); } catch { /* ignore */ }
    }
    $('#device').value = this.mode;
    const current = r.view === 'done' ? 'done' : this.filter;
    for (const a of document.querySelectorAll('#filters a')) {
      if (a.dataset.filter === current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    document.body.classList.toggle('is-board', r.view === 'board');
    this.renderBanner();
    this.renderSync();

    const s = this.store.status;
    if (s.schemaError) {
      this.view.innerHTML = `<div class="empty"><strong>The sheet's layout doesn't match</strong>${esc(s.schemaError)}<p class="note">See docs/SHEET.md for the headers the app expects.</p></div>`;
      return;
    }
    const empty = !this.store.items.projects.length && !this.store.items.tasks.length;
    if (empty && (s.loading || !this.store.loadedAt)) {
      this.view.innerHTML = '<div class="empty"><strong>Loading…</strong>Reading the sheet.</div>';
      return;
    }
    // Re-rendering the board must not wipe a half-typed quick add.
    const draft = this.view.querySelector('.quick-add input');
    const draftText = draft?.value || '';
    const draftFocused = draft && document.activeElement === draft;
    if (r.view === 'board') this.view.innerHTML = this.renderBoard(r.filter);
    else if (r.view === 'done') this.view.innerHTML = this.renderDone();
    else if (r.view === 'cat') this.view.innerHTML = this.renderCat(r.cat, r.name);
    else this.view.innerHTML = this.renderGroup(r.type, r.name);
    if (r.view === 'board') {
      this.layoutBoard();
      const input = this.view.querySelector('.quick-add input');
      if (input && draftText) input.value = draftText;
      if (input && draftFocused) input.focus();
    }
    // Keep "Show finished" sections open across re-renders.
    for (const d of this.view.querySelectorAll('details[data-key]')) {
      if (this.openDetails.has(d.dataset.key)) d.open = true;
    }
  }

  renderSync() {
    const s = this.store.status;
    const busy = s.loading || s.saving > 0;
    document.body.classList.toggle('is-busy', busy);
    $('#sync').textContent = s.saving > 0 ? 'Saving…' : s.loading ? 'Syncing…' : ago(this.store.loadedAt);
  }

  renderBanner() {
    const el = $('#banner');
    const s = this.store.status;
    let html = '';
    let error = false;
    if (s.authExpired) {
      html = '<p>Your Google sign-in expired. Reconnect to save changes.</p><button class="btn btn-primary btn-sm" data-banner="reconnect" type="button">Reconnect</button>';
    } else if (s.error) {
      error = true;
      html = `<p>${esc(s.error)}</p><button class="btn btn-sm" data-banner="retry" type="button">Retry</button>`;
    } else if (!navigator.onLine) {
      html = '<p>You\'re offline. Showing the last loaded data.</p>';
    }
    el.hidden = !html;
    el.classList.toggle('is-error', error);
    el.innerHTML = html;
  }

  async onBannerClick(e) {
    const b = e.target.closest('[data-banner]');
    if (!b) return;
    if (b.dataset.banner === 'reconnect') {
      try {
        await this.ctx.signIn();
        this.store.status.authExpired = false;
        await this.store.refresh();
      } catch (err) { this.toast(err.message, { error: true }); }
    } else if (b.dataset.banner === 'retry') {
      this.store.status.error = null;
      this.store.refresh();
    }
  }

  // ---- Row markup

  rowHtml(item, { context = '', showPhase = false } = {}) {
    const today = todaySerial();
    const chips = [];
    let title;
    let sub = '';
    if (item.kind === 'tasks') {
      title = item.item;
      if (item.due !== null && !item.finished) {
        const d = dueLabel(item.due, today);
        chips.push(`<span class="chip ${d.cls}">${esc(d.text)}</span>`);
      }
      if (item.source && item.source !== 'Task') chips.push(`<span class="chip">${esc(item.source)}</span>`);
      if (item.skip) chips.push('<span class="chip">Skipped</span>');
      sub = item.notes;
    } else {
      title = item.task;
      if (item.flag) chips.push(`<span class="chip ${HOT_FLAGS.has(item.flag.toUpperCase()) ? 'is-hot' : 'is-flag'}">${esc(item.flag)}</span>`);
      if (showPhase && item.phase) chips.push(`<span class="chip">${esc(item.phase)}</span>`);
      sub = item.details;
    }
    if (context) chips.unshift(`<span class="chip">${esc(context)}</span>`);
    const dev = (item.device || '').toLowerCase();
    if (dev === 'computer') chips.push(`<span class="chip">${ICON.laptop}Computer</span>`);
    else if (dev === 'desktop') chips.push(`<span class="chip">${ICON.desktop}Desktop</span>`);
    const checked = item.finished;
    const label = checked ? `Mark not done: ${title}` : `Mark done: ${title}`;
    return `<li class="row${checked ? ' is-done' : ''}" data-row="${esc(item.id)}">
      <button class="check" type="button" role="checkbox" aria-checked="${checked}" aria-label="${esc(label)}" data-action="toggle" data-kind="${item.kind}" data-id="${esc(item.id)}"><span class="box">${ICON.check}</span></button>
      <button class="row-main" type="button" data-action="edit" data-kind="${item.kind}" data-id="${esc(item.id)}">
        <span class="row-title">${esc(title)}</span>
        ${sub ? `<span class="row-sub">${esc(sub)}</span>` : ''}
        ${chips.length ? `<span class="chips">${chips.join('')}</span>` : ''}
      </button>
    </li>`;
  }

  section(title, items, opts = {}) {
    if (!items.length) return '';
    return `<section class="section">
      <h2 class="section-head ${opts.cls || ''}">${esc(title)} <span class="count">${items.length}</span></h2>
      <ul class="list">${items.map((i) => this.rowHtml(i, opts)).join('')}</ul>
    </section>`;
  }

  hiddenNote(count, what) {
    if (!count || this.mode === 'all') return '';
    return `<p class="note">${count} ${what}${count === 1 ? ' is' : 's are'} hidden by the ${MODE_LABEL[this.mode]} filter.</p>`;
  }

  // ---- Views

  // ---- Board

  renderBoard(filter) {
    const cards = buildCards(this.store.items, filter, (i) => this.visible(i));
    const active = cards.filter((c) => c.open.length);
    const finished = cards.filter((c) => !c.open.length);
    let html = '';
    if (TASK_CATS.includes(filter) || filter === 'all') {
      const label = filter === 'all' ? 'task' : `${CAT_LABEL[filter].toLowerCase()} task`;
      html += `<form class="quick-add" data-cat="${filter === 'all' ? 'personal' : filter}" autocomplete="off">
        <input name="item" placeholder="Add a ${esc(label)}…" aria-label="Add a ${esc(label)}" enterkeyhint="done">
        <button class="icon-btn" type="submit" aria-label="Add">${ICON.plus}</button>
      </form>`;
    }
    if (active.length) {
      html += `<div class="board">${active.map((c) => this.noteHtml(c)).join('')}</div>`;
    } else {
      const what = filter === 'all' ? 'Nothing open' : `No open ${FILTERS.find((f) => f.key === filter).label.toLowerCase()}`;
      html += `<div class="empty"><strong>${esc(what)}</strong>${this.mode === 'all' ? 'Tap + to add something.' : `Nothing for the ${MODE_LABEL[this.mode]} filter. Switch to All to see everything.`}</div>`;
    }
    if (finished.length) {
      html += `<details class="finished" data-key="fin-${filter}"><summary>${ICON.chevron}Finished (${finished.length})</summary><div class="board">${finished.map((c) => this.noteHtml(c)).join('')}</div></details>`;
    }
    return html;
  }

  noteHtml(card) {
    const shown = card.open.slice(0, CARD_ITEMS);
    const more = card.open.length - shown.length;
    const addLabel = card.group ? `Add a step to ${card.title}` : `Add to ${card.title}`;
    const addData = card.group
      ? `data-group-type="${esc(card.group.type)}" data-group-name="${esc(card.group.name)}"`
      : `data-source="${esc(card.preset.source)}" data-prefix="${esc(card.preset.prefix)}"`;
    const meta = [];
    if (card.num !== null) meta.push(`#${card.num}`);
    if (card.sub) meta.push(card.sub);
    if (card.group && card.total) meta.push(`${card.done}/${card.total}`);
    return `<article class="note c-${card.cat}${card.open.length ? '' : ' is-finished'}" data-card="${esc(card.key)}">
      <div class="note-head">
        <a class="note-title" href="${card.href}">
          <span class="note-name">${esc(card.title)}</span>
          ${meta.length ? `<span class="note-meta">${esc(meta.join(' · '))}</span>` : ''}
        </a>
        <button class="note-add" type="button" data-action="card-add" ${addData} aria-label="${esc(addLabel)}">${ICON.plus}</button>
      </div>
      ${shown.length ? `<ul class="note-list">${shown.map((i) => this.noteItemHtml(i, card)).join('')}</ul>` : '<p class="note-empty">All done</p>'}
      ${more > 0 ? `<a class="note-more" href="${card.href}">+${more} more</a>` : ''}
    </article>`;
  }

  noteItemHtml(item, card) {
    const today = todaySerial();
    const isTask = item.kind === 'tasks';
    let title = isTask ? item.item : item.task;
    if (card.cat === 'homework' && card.title !== 'Other') title = splitCourse(title).rest;
    const bits = [];
    if (isTask && item.due !== null) {
      const d = dueLabel(item.due, today);
      bits.push(`<span class="ni-due ${d.cls}">${esc(d.text.replace(/^Due /, ''))}</span>`);
    }
    if (!isTask && item.flag) bits.push(`<span class="chip ${HOT_FLAGS.has(item.flag.toUpperCase()) ? 'is-hot' : 'is-flag'}">${esc(item.flag)}</span>`);
    const dev = (item.device || '').toLowerCase();
    if (this.mode !== 'phone' && dev === 'computer') bits.push(`<span class="ni-dev" title="Computer">${ICON.laptop}</span>`);
    else if (this.mode !== 'phone' && dev === 'desktop') bits.push(`<span class="ni-dev" title="Desktop">${ICON.desktop}</span>`);
    const full = isTask ? item.item : item.task;
    return `<li class="row ni" data-row="${esc(item.id)}">
      <button class="check" type="button" role="checkbox" aria-checked="false" aria-label="${esc(`Mark done: ${full}`)}" data-action="toggle" data-kind="${item.kind}" data-id="${esc(item.id)}"><span class="box">${ICON.check}</span></button>
      <button class="ni-main" type="button" data-action="edit" data-kind="${item.kind}" data-id="${esc(item.id)}">
        <span class="ni-text">${esc(title)}</span>
        ${bits.length ? `<span class="ni-bits">${bits.join('')}</span>` : ''}
      </button>
    </li>`;
  }

  colCount() {
    const w = this.view.clientWidth;
    return w >= 1000 ? 4 : w >= 680 ? 3 : 2;
  }

  // Masonry: each card goes into whichever column is shortest, so reading
  // order stays left to right, top to bottom (projects first).
  layoutBoard() {
    this.cols = this.colCount();
    for (const board of this.view.querySelectorAll('.board')) {
      const cards = [...board.querySelectorAll(':scope > .note, :scope > .board-col > .note')];
      board.innerHTML = '';
      board.style.setProperty('--cols', this.cols);
      const cols = Array.from({ length: this.cols }, () => {
        const c = document.createElement('div');
        c.className = 'board-col';
        board.append(c);
        return c;
      });
      for (const card of cards) {
        let best = cols[0];
        for (const c of cols) if (c.offsetHeight < best.offsetHeight) best = c;
        best.append(card);
      }
    }
  }

  renderCat(cat, name) {
    const back = `<a class="icon-btn back" href="${this.boardHref()}" aria-label="Back">${ICON.back}</a>`;
    const since = todaySerial() - (RECENT_DONE_DAYS - 1);
    const all = cardTasks(this.store.items.tasks, cat, name);
    const shown = all.filter((t) => this.visible(t));
    const open = shown.filter((t) => !t.finished);
    const done = shown.filter((t) => t.finished && t.doneOn !== null && t.doneOn >= since);
    const prefix = cat === 'homework' && name !== 'Other' ? `${name} ` : '';
    let html = `<div class="detail-head">${back}
      <div class="detail-title">
        <h2>${esc(name)}</h2>
        <p>${cat === 'homework' ? 'Homework · ' : ''}${open.length} open</p>
      </div>
    </div>
    <div class="detail-actions">
      <button class="btn btn-sm" type="button" data-action="card-add" data-source="${esc(CAT_SOURCE[cat])}" data-prefix="${esc(prefix)}">${ICON.plus}Add task</button>
    </div>`;
    if (open.length) {
      html += `<ul class="list">${open.map((t) => this.rowHtml(t)).join('')}</ul>`;
    } else {
      html += `<div class="empty"><strong>All clear</strong>Nothing open here${this.mode === 'all' ? '' : ' for this device'}.</div>`;
    }
    if (done.length) {
      html += `<details class="finished" data-key="fin-c-${esc(cat)}-${esc(name)}"><summary>${ICON.chevron}Finished this week (${done.length})</summary><ul class="list">${done.map((t) => this.rowHtml(t)).join('')}</ul></details>`;
    }
    html += this.hiddenNote(all.filter((t) => !t.finished).length - open.length, 'task');
    return html;
  }

  async onQuickAdd(e) {
    const form = e.target.closest('.quick-add');
    if (!form) return;
    e.preventDefault();
    const input = form.querySelector('input');
    const item = input.value.trim();
    if (!item) return;
    input.value = '';
    const ok = await this.store.addTask({ item, source: CAT_SOURCE[form.dataset.cat] || 'Task', due: null, notes: '', device: '' });
    this.toast(ok ? 'Task added' : 'Couldn\'t add the task.', { error: !ok });
  }

  renderGroup(type, name) {
    const all = this.store.items.projects.filter((i) => i.type === type && i.name === name);
    const back = `<a class="icon-btn back" href="${this.boardHref()}" aria-label="Back">${ICON.back}</a>`;
    if (!all.length) {
      return `<div class="detail-head">${back}<div class="detail-title"><h2>${esc(name)}</h2></div></div><div class="empty"><strong>Not found</strong>This ${type.toLowerCase()} isn't in the sheet anymore.</div>`;
    }
    const num = all.find((i) => typeof i.num === 'number')?.num;
    const steps = all.filter((s) => this.visible(s));
    const open = steps.filter((s) => !s.finished);
    const done = steps.filter((s) => s.finished);
    let html = `<div class="detail-head">${back}
      <div class="detail-title">
        <h2>${num !== undefined ? `${esc(num)} · ` : ''}${esc(name)}</h2>
        <p>${type} · ${open.length} open · ${done.length} done</p>
      </div>
    </div>
    <div class="detail-actions">
      <button class="btn btn-sm" type="button" data-action="add-step" data-type="${type}" data-name="${esc(name)}">${ICON.plus}Add step</button>
      <button class="btn btn-sm" type="button" data-action="rename" data-type="${type}" data-name="${esc(name)}">${ICON.edit}Rename</button>
    </div>`;
    if (!open.length) {
      html += `<div class="empty"><strong>${done.length ? 'All done' : 'Nothing here'}</strong>${done.length ? 'Every step is finished.' : 'No steps for this device.'}</div>`;
    } else {
      for (const [phase, items] of phasesOf(open)) {
        html += this.section(phase || (phasesOf(open).length > 1 ? 'Other steps' : 'Steps'), items);
      }
    }
    if (done.length) {
      html += `<details class="finished" data-key="fin-g-${esc(type)}-${esc(name)}"><summary>${ICON.chevron}Show finished (${done.length})</summary><ul class="list">${done.map((i) => this.rowHtml(i, { showPhase: true })).join('')}</ul></details>`;
    }
    html += this.hiddenNote(all.length - steps.length, 'step');
    return html;
  }

  renderDone() {
    const today = todaySerial();
    const since = today - (RECENT_DONE_DAYS - 1);
    const all = [...this.store.items.tasks, ...this.store.items.projects]
      .filter((i) => i.finished && i.doneOn !== null && i.doneOn >= since);
    const shown = all.filter((i) => this.visible(i))
      .sort((a, b) => b.doneOn - a.doneOn || (a.kind === b.kind ? b.index - a.index : a.kind === 'tasks' ? -1 : 1));
    if (!shown.length) {
      return `<div class="empty"><strong>Nothing finished yet</strong>Items you finish in the last ${RECENT_DONE_DAYS} days show here, so you can undo them.</div>${this.hiddenNote(all.length, 'item')}`;
    }
    const days = new Map();
    for (const i of shown) {
      if (!days.has(i.doneOn)) days.set(i.doneOn, []);
      days.get(i.doneOn).push(i);
    }
    let html = '';
    for (const [day, items] of days) {
      html += `<section class="section"><h2 class="section-head">${esc(dayLabel(day, today))} <span class="count">${items.length}</span></h2><ul class="list">${
        items.map((i) => this.rowHtml(i, { context: i.kind === 'projects' ? i.name : '' })).join('')
      }</ul></section>`;
    }
    html += this.hiddenNote(all.length - shown.length, 'item');
    return html;
  }

  // ---- Interactions

  find(kind, id) {
    return this.store.items[kind]?.find((i) => i.id === id);
  }

  onViewClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const { action, kind, id } = el.dataset;
    if (action === 'toggle') this.toggle(el, this.find(kind, id));
    else if (action === 'edit') { const it = this.find(kind, id); if (it) this.openEdit(it); }
    else if (action === 'add-step') this.openAdd({ type: 'step', group: { type: el.dataset.type, name: el.dataset.name } });
    else if (action === 'rename') this.openRename(el.dataset.type, el.dataset.name);
    else if (action === 'card-add') {
      if (el.dataset.groupName) this.openAdd({ type: 'step', group: { type: el.dataset.groupType, name: el.dataset.groupName } });
      else this.openAdd({ type: 'task', preset: { source: el.dataset.source, prefix: el.dataset.prefix } });
    }
  }

  toggle(button, item) {
    if (!item || this.leaving.has(item.id)) return;
    const value = !item.finished;
    button.setAttribute('aria-checked', String(value));
    const row = button.closest('.row');
    this.leaving.add(item.id);
    row?.classList.add('is-leaving');
    setTimeout(async () => {
      this.leaving.delete(item.id);
      const title = item.kind === 'tasks' ? item.item : item.task;
      const ok = await this.store.toggle(item, value);
      if (ok && value) {
        const again = () => { const it = this.find(item.kind, item.id); if (it) this.store.toggle(it, false); };
        this.toast(`Done: ${title}`, { action: { label: 'Undo', fn: again } });
      } else if (!ok) {
        this.toast('Couldn\'t save that change.', { error: true });
      }
    }, 420);
  }

  // ---- Dialogs

  showDialog(html, onSubmit) {
    this.dialog.innerHTML = html;
    const form = this.dialog.querySelector('form');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.submitter?.value === 'cancel') { this.closeDialog(); return; }
      onSubmit?.(new FormData(form), e.submitter?.value);
    });
    this.dialog.querySelector('[data-close]')?.addEventListener('click', () => this.closeDialog());
    if (!this.dialog.open) this.dialog.showModal();
    const first = this.dialog.querySelector('[autofocus]');
    // Avoid popping the keyboard over the sheet on phones when editing.
    if (first && !(window.matchMedia?.('(pointer: coarse)').matches && first.dataset.softFocus)) first.focus();
  }

  closeDialog() {
    if (this.dialog.open) this.dialog.close();
  }

  allGroups() {
    return [...groupsOf(this.store.items.projects, 'Project'), ...groupsOf(this.store.items.projects, 'Goal')];
  }

  deviceSelect(value) {
    const v = (value || '').toLowerCase();
    return `<label class="field"><span>Where can you do it?</span>
      <select name="device">
        <option value=""${v === '' ? ' selected' : ''}>Anywhere, including the phone</option>
        <option value="Computer"${v === 'computer' ? ' selected' : ''}>Computer (laptop or desktop)</option>
        <option value="Desktop"${v === 'desktop' ? ' selected' : ''}>Home desktop only</option>
      </select></label>`;
  }

  fieldsFor(type, item, group, preset = {}) {
    const today = todaySerial();
    if (type === 'task') {
      const t = item || { item: preset.prefix || '' };
      const source = item ? t.source : (preset.source || 'Task');
      const sources = [...new Set([...Object.values(CAT_SOURCE), ...this.store.items.tasks.map((i) => i.source).filter(Boolean)])];
      const cat = categoryOf({ source });
      return `
        <label class="field"><span>Task</span><textarea name="item" rows="2" required autofocus ${item ? 'data-soft-focus="1"' : ''}>${esc(t.item)}</textarea></label>
        <div class="field-row">
          <label class="field"><span>Due</span><input type="date" name="due" value="${esc(t.due != null ? serialToISO(t.due) : '')}"></label>
          ${item ? `<label class="field"><span>Source</span><input name="source" list="source-options" value="${esc(t.source)}" autocomplete="off"><datalist id="source-options">${sources.map((v) => `<option value="${esc(v)}">`).join('')}</datalist></label>` : `<label class="field"><span>Quick pick</span><select name="quick"><option value="">—</option><option value="${today}">Today</option><option value="${today + 1}">Tomorrow</option><option value="${today + 7}">In a week</option></select></label>`}
        </div>
        ${item ? '' : `<label class="field"><span>Category</span><select name="source">${TASK_CATS.map((c) => `<option value="${esc(CAT_SOURCE[c])}"${c === cat ? ' selected' : ''}>${esc(CAT_LABEL[c])}</option>`).join('')}</select></label>`}
        <label class="field"><span>Notes</span><textarea name="notes" rows="2">${esc(t.notes)}</textarea></label>
        ${this.deviceSelect(t.device)}`;
    }
    const groups = this.allGroups();
    if (type === 'step') {
      const s = item || {};
      const current = item ? { type: item.type, name: item.name } : group || (groups[0] && { type: groups[0].type, name: groups[0].name });
      const opt = (g) => `<option value="${esc(g.type)}|${esc(g.name)}"${current && g.type === current.type && g.name === current.name ? ' selected' : ''}>${esc(g.num !== null ? `${g.num} · ` : '')}${esc(g.name)}</option>`;
      const projects = groups.filter((g) => g.type === 'Project');
      const goals = groups.filter((g) => g.type === 'Goal');
      const flags = [...new Set(this.store.items.projects.map((i) => i.flag).filter(Boolean))];
      return `
        <label class="field"><span>Project or goal</span>
          <select name="group" required data-phase-source>
            ${projects.length ? `<optgroup label="Projects">${projects.map(opt).join('')}</optgroup>` : ''}
            ${goals.length ? `<optgroup label="Goals">${goals.map(opt).join('')}</optgroup>` : ''}
          </select></label>
        <label class="field"><span>Step</span><textarea name="task" rows="2" required autofocus ${item ? 'data-soft-focus="1"' : ''}>${esc(s.task)}</textarea></label>
        <label class="field"><span>Phase</span><input name="phase" list="phase-options" value="${esc(s.phase)}" placeholder="Optional" autocomplete="off"><datalist id="phase-options"></datalist></label>
        <label class="field"><span>Details</span><textarea name="details" rows="2" placeholder="Commands, links or longer instructions">${esc(s.details)}</textarea></label>
        <div class="field-row">
          <label class="field"><span>Flag</span><input name="flag" list="flag-options" value="${esc(s.flag)}" placeholder="Optional" autocomplete="off"><datalist id="flag-options">${flags.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
          <span></span>
        </div>
        ${this.deviceSelect(s.device)}`;
    }
    // New project or goal
    const label = type === 'goal' ? 'Goal' : 'Project';
    return `
      <label class="field"><span>${label} name</span><input name="name" required autofocus autocomplete="off"></label>
      <label class="field"><span>First step</span><textarea name="task" rows="2" required></textarea></label>
      <label class="field"><span>Phase</span><input name="phase" placeholder="Optional" autocomplete="off"></label>
      <label class="field"><span>Details</span><textarea name="details" rows="2" placeholder="Optional"></textarea></label>
      ${this.deviceSelect('')}
      ${type === 'project' ? '<p class="hint">It gets the next project number automatically.</p>' : ''}`;
  }

  updatePhaseOptions() {
    const sel = this.dialog.querySelector('[data-phase-source]');
    const list = this.dialog.querySelector('#phase-options');
    if (!sel || !list) return;
    const [type, ...rest] = sel.value.split('|');
    const name = rest.join('|');
    const phases = [...new Set(this.store.items.projects.filter((i) => i.type === type && i.name === name).map((i) => i.phase).filter(Boolean))];
    list.innerHTML = phases.map((p) => `<option value="${esc(p)}">`).join('');
  }

  defaultAddType() {
    const r = this.route();
    if (r.view === 'board' && (r.filter === 'projects' || r.filter === 'goals')) return 'step';
    if (r.view === 'group') return 'step';
    return 'task';
  }

  openAdd({ type, group, preset } = {}) {
    const r = this.route();
    type = type || this.defaultAddType();
    if (!group && r.view === 'group') group = { type: r.type, name: r.name };
    if (!group && r.view === 'board' && r.filter === 'goals') {
      const g = groupsOf(this.store.items.projects, 'Goal')[0];
      if (g) group = { type: 'Goal', name: g.name };
    }
    if (!preset && r.view === 'cat') preset = { source: CAT_SOURCE[r.cat], prefix: r.cat === 'homework' && r.name !== 'Other' ? `${r.name} ` : '' };
    if (!preset && r.view === 'board' && TASK_CATS.includes(r.filter)) preset = { source: CAT_SOURCE[r.filter] };
    if (type === 'step' && !this.allGroups().length) type = 'project';
    const types = [['task', 'Task'], ['step', 'Step'], ['project', 'Project'], ['goal', 'Goal']];
    const render = (t) => {
      this.showDialog(`<form method="dialog" novalidate>
        <div class="dialog-head"><h2 id="dialog-title">Add</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="dialog-body">
          <div class="type-switch" role="radiogroup" aria-label="What to add">
            ${types.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === t}" data-type="${k}">${l}</button>`).join('')}
          </div>
          ${this.fieldsFor(t, null, group, preset || {})}
        </div>
        <div class="dialog-foot"><span class="spacer"></span><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="save">Add</button></div>
      </form>`, (fd) => this.submitAdd(t, fd));
      this.dialog.querySelector('.type-switch').addEventListener('click', (e) => {
        const b = e.target.closest('[data-type]');
        if (b && b.dataset.type !== t) {
          if (b.dataset.type === 'step' && !this.allGroups().length) { this.toast('Add a project or goal first.'); return; }
          render(b.dataset.type);
        }
      });
      const sel = this.dialog.querySelector('[data-phase-source]');
      sel?.addEventListener('change', () => this.updatePhaseOptions());
      this.updatePhaseOptions();
      const quick = this.dialog.querySelector('[name="quick"]');
      quick?.addEventListener('change', () => {
        if (quick.value) this.dialog.querySelector('[name="due"]').value = serialToISO(Number(quick.value));
      });
    };
    render(type);
  }

  required(fd, ...names) {
    for (const n of names) {
      const v = String(fd.get(n) || '').trim();
      if (!v) {
        const el = this.dialog.querySelector(`[name="${n}"]`);
        el?.focus();
        this.toast('Fill in the required field first.', { error: true });
        return false;
      }
    }
    return true;
  }

  async submitAdd(type, fd) {
    const text = (n) => String(fd.get(n) || '').trim();
    if (type === 'task') {
      if (!this.required(fd, 'item')) return;
      this.closeDialog();
      const ok = await this.store.addTask({ item: text('item'), source: text('source') || 'Task', due: isoToSerial(text('due')), notes: text('notes'), device: text('device') });
      this.toast(ok ? 'Task added' : 'Couldn\'t add the task.', { error: !ok });
    } else if (type === 'step') {
      if (!this.required(fd, 'task')) return;
      const [gType, ...rest] = text('group').split('|');
      const name = rest.join('|');
      const num = this.store.items.projects.find((i) => i.type === gType && i.name === name && typeof i.num === 'number')?.num ?? '';
      this.closeDialog();
      const ok = await this.store.addStep({ name, type: gType, num, phase: text('phase'), task: text('task'), details: text('details'), flag: text('flag'), device: text('device') });
      this.toast(ok ? 'Step added' : 'Couldn\'t add the step.', { error: !ok });
    } else {
      if (!this.required(fd, 'name', 'task')) return;
      const gType = type === 'goal' ? 'Goal' : 'Project';
      const name = text('name');
      if (this.store.items.projects.some((i) => i.type === gType && i.name.toLowerCase() === name.toLowerCase())) {
        this.toast(`There's already a ${gType.toLowerCase()} with that name.`, { error: true });
        return;
      }
      this.closeDialog();
      const ok = await this.store.addStep({ name, type: gType, phase: text('phase'), task: text('task'), details: text('details'), device: text('device') }, { isNew: true });
      this.toast(ok ? `${gType} added` : `Couldn't add the ${gType.toLowerCase()}.`, { error: !ok });
      if (ok) location.hash = this.groupHref(gType, name);
    }
  }

  openEdit(item) {
    const isTask = item.kind === 'tasks';
    const type = isTask ? 'task' : 'step';
    this.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">Edit ${isTask ? 'task' : 'step'}</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">${this.fieldsFor(type, item)}</div>
      <div class="dialog-foot"><button class="btn btn-danger" value="delete" formnovalidate>Delete</button><span class="spacer"></span><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="save">Save</button></div>
    </form>`, (fd, action) => this.submitEdit(item, fd, action));
    const sel = this.dialog.querySelector('[data-phase-source]');
    sel?.addEventListener('change', () => this.updatePhaseOptions());
    this.updatePhaseOptions();
  }

  async submitEdit(item, fd, action) {
    const text = (n) => String(fd.get(n) || '').trim();
    if (action === 'delete') {
      const title = item.kind === 'tasks' ? item.item : item.task;
      if (!confirm(`Delete "${title}" from the sheet?`)) return;
      this.closeDialog();
      const ok = await this.store.remove(item);
      this.toast(ok ? 'Deleted' : 'Couldn\'t delete it.', { error: !ok });
      return;
    }
    const changes = {};
    const set = (field, value) => { if ((item[field] ?? '') !== (value ?? '')) changes[field] = value; };
    if (item.kind === 'tasks') {
      if (!this.required(fd, 'item')) return;
      set('item', text('item'));
      set('notes', text('notes'));
      set('source', text('source'));
      set('device', text('device'));
      const due = isoToSerial(text('due'));
      if ((item.due ?? null) !== due) changes.due = due;
    } else {
      if (!this.required(fd, 'task')) return;
      const [gType, ...rest] = text('group').split('|');
      const name = rest.join('|');
      if (gType !== item.type || name !== item.name) {
        changes.type = gType;
        changes.name = name;
        changes.num = this.store.items.projects.find((i) => i.type === gType && i.name === name && typeof i.num === 'number')?.num ?? '';
      }
      set('task', text('task'));
      set('phase', text('phase'));
      set('details', text('details'));
      set('flag', text('flag'));
      set('device', text('device'));
    }
    this.closeDialog();
    if (!Object.keys(changes).length) return;
    // Local state keeps null for empty dates and numbers.
    const ok = await this.store.update(item, changes);
    if (!ok) this.toast('Couldn\'t save the change.', { error: true });
  }

  openRename(type, name) {
    const num = this.store.items.projects.find((i) => i.type === type && i.name === name && typeof i.num === 'number')?.num;
    this.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">Rename ${type.toLowerCase()}</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">
        <label class="field"><span>Name</span><input name="name" value="${esc(name)}" required autofocus autocomplete="off"></label>
        ${type === 'Project' ? `<label class="field"><span>Number</span><input name="num" type="number" inputmode="numeric" value="${esc(num ?? '')}"></label>` : ''}
        <p class="hint">Changes the name on every step of this ${type.toLowerCase()}.</p>
      </div>
      <div class="dialog-foot"><span class="spacer"></span><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="save">Save</button></div>
    </form>`, async (fd) => {
      if (!this.required(fd, 'name')) return;
      const newName = String(fd.get('name')).trim();
      const numRaw = fd.get('num');
      const newNum = type === 'Project' ? (String(numRaw ?? '').trim() === '' ? '' : Number(numRaw)) : undefined;
      if (newName !== name && this.store.items.projects.some((i) => i.type === type && i.name === newName)) {
        this.toast(`There's already a ${type.toLowerCase()} with that name.`, { error: true });
        return;
      }
      this.closeDialog();
      if (newName === name && (newNum === undefined || newNum === (num ?? ''))) return;
      const ok = await this.store.renameGroup(name, type, newName, newNum === '' ? '' : newNum);
      if (ok) history.replaceState(null, '', this.groupHref(type, newName));
      this.render();
      if (!ok) this.toast('Couldn\'t rename it.', { error: true });
    });
  }

  openMenu() {
    const live = this.ctx.live;
    const title = this.store.title || 'Claude Hub';
    this.showDialog(`<form method="dialog">
      <div class="dialog-head"><h2 id="dialog-title">Menu</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">
        <p class="menu-meta">Connected to <strong>${esc(title)}</strong>${live ? '' : ' with sample data. Nothing is saved to Google.'}</p>
        <div class="menu-list">
          ${live ? `<a href="${esc(this.ctx.sheetUrl())}" target="_blank" rel="noopener">${ICON.sheet}Open the sheet in Google Sheets</a>` : ''}
          ${live ? `<button type="button" data-menu="change">${ICON.swap}Use a different sheet</button>` : ''}
          ${live ? `<button type="button" data-menu="signout">${ICON.out}Sign out</button>` : `<button type="button" data-menu="exit">${ICON.out}Leave the demo</button>`}
          <a href="https://github.com/barik-d-boley/sheets-hub-ui#readme" target="_blank" rel="noopener">${ICON.help}How it works</a>
        </div>
      </div>
    </form>`);
    this.dialog.querySelector('.menu-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu]');
      if (!b) return;
      this.closeDialog();
      if (b.dataset.menu === 'change') this.ctx.changeSheet();
      else if (b.dataset.menu === 'signout') this.ctx.signOut();
      else if (b.dataset.menu === 'exit') this.ctx.exitDemo();
    });
  }

  // ---- Toast

  toast(message, { action, error = false, ms = 4500 } = {}) {
    clearTimeout(this.toastTimer);
    const el = this.toastEl;
    el.classList.toggle('is-error', error);
    el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
    el.hidden = false;
    if (action) el.querySelector('button').addEventListener('click', () => { el.hidden = true; action.fn(); }, { once: true });
    this.toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---- Setup screens (rendered in place of the views)

  setupScreen(html) {
    document.body.classList.add('is-setup');
    $('#banner').hidden = true;
    $('#sync').textContent = '';
    this.view.innerHTML = `<div class="setup"><img class="setup-icon" src="icons/icon.svg" alt="">${html}</div>`;
  }
}

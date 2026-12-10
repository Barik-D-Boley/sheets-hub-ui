// Rendering and event handling.
import { todaySerial, serialToDate, serialToISO, isoToSerial, whoOf, whoAllowed, WHO_MODES, categoryOf, phaseLabel, CATEGORIES, CATEGORY_LABEL, CATEGORY_SOURCE } from './schema.js';
import { RECENT_DONE_DAYS } from './config.js';
import { Morning } from './morning.js';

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
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h14"/></svg>',
  sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3"/></svg>',
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>',
  help: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/></svg>',
};

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Escape text and turn web addresses into links, keeping line breaks.
function linkify(text) {
  return esc(text).replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)'"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
}

const WHO_KEY = 'hub.who';
const TASK_CAT_KEY = 'hub.taskCat';
const MODE_LABEL = { all: 'All', claude: 'Claude', review: 'Review', me: 'Me' };
const WHO_LABEL = { claude: 'Claude', review: 'Review', waiting: 'Waiting' };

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

export function dayLabel(serial, today) {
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
    // Who filter: all, claude, review or me.
    this.mode = (() => {
      try { const m = localStorage.getItem(WHO_KEY); if (WHO_MODES.includes(m)) return m; } catch { /* ignore */ }
      return 'all';
    })();
    this.taskCat = (() => {
      try { const c = localStorage.getItem(TASK_CAT_KEY); if (CATEGORIES.includes(c)) return c; } catch { /* ignore */ }
      return 'all';
    })();
    this.view = $('#view');
    this.dialog = $('#dialog');
    this.toastEl = $('#toast');
    this.leaving = new Set();
    this.openDetails = new Set();
    this.morning = new Morning(this);
    this.bind();
  }

  // ---- Wiring

  bind() {
    window.addEventListener('hashchange', () => { this.render(); window.scrollTo(0, 0); });
    $('#who-switch').addEventListener('click', (e) => {
      const b = e.target.closest('[data-who]');
      if (!b) return;
      this.mode = b.dataset.who;
      try { localStorage.setItem(WHO_KEY, this.mode); } catch { /* ignore */ }
      this.render();
    });
    $('#refresh').addEventListener('click', () => this.store.refresh());
    $('#menu-btn').addEventListener('click', () => this.openMenu());
    $('#fab').addEventListener('click', () => this.openAdd());
    this.view.addEventListener('click', (e) => this.onViewClick(e));
    this.view.addEventListener('toggle', (e) => {
      const d = e.target;
      if (!d.dataset?.key) return;
      if (d.open) this.openDetails.add(d.dataset.key); else this.openDetails.delete(d.dataset.key);
    }, true);
    $('#banner').addEventListener('click', (e) => this.onBannerClick(e));
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) { this.closeDialog(); return; }
      // Quick due dates, including "No date" to clear it.
      const q = e.target.closest('[data-due]');
      const due = q && this.dialog.querySelector('[name="due"]');
      if (due) due.value = q.dataset.due ? serialToISO(Number(q.dataset.due)) : '';
    });
    this.dialog.addEventListener('close', () => { this.dialog.innerHTML = ''; this.unlockScroll(); });
    setInterval(() => this.renderSync(), 30000);
  }

  route() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/');
    if (parts[0] === 'g' && parts.length >= 3) {
      return { view: 'group', type: parts[1] === 'goal' ? 'Goal' : 'Project', name: decodeURIComponent(parts.slice(2).join('/')) };
    }
    if (['tasks', 'projects', 'goals', 'done'].includes(parts[0])) return { view: parts[0] };
    return { view: 'tasks' };
  }

  groupHref(type, name) {
    return `#/g/${type === 'Goal' ? 'goal' : 'project'}/${encodeURIComponent(name)}`;
  }

  visible(item) {
    return whoAllowed(item.who, this.mode);
  }

  // Open rows waiting on someone else. Shown (collapsed) under All and Me.
  waiting(items) {
    if (this.mode !== 'all' && this.mode !== 'me') return [];
    return items.filter((i) => !i.finished && whoOf(i.who) === 'waiting');
  }

  waitingSection(items, key, { context = false } = {}) {
    if (!items.length) return '';
    return `<details class="finished waiting" data-key="wait-${esc(key)}"><summary>${ICON.chevron}Waiting on others (${items.length})</summary><ul class="list">${
      items.map((i) => this.rowHtml(i, { context: context && i.kind === 'projects' ? i.name : '' })).join('')
    }</ul></details>`;
  }

  // ---- Render

  render() {
    document.body.classList.remove('is-setup');
    const r = this.route();
    for (const b of document.querySelectorAll('[data-who]')) b.setAttribute('aria-checked', String(b.dataset.who === this.mode));
    const tab = r.view === 'group' ? (r.type === 'Goal' ? 'goals' : 'projects') : r.view;
    for (const a of document.querySelectorAll('.tabbar a')) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    this.renderBanner();
    this.renderSync();
    this.renderBadges();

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
    if (r.view === 'tasks') this.view.innerHTML = this.renderTasks();
    else if (r.view === 'projects') this.view.innerHTML = this.renderGroups('Project');
    else if (r.view === 'goals') this.view.innerHTML = this.renderGroups('Goal');
    else if (r.view === 'done') this.view.innerHTML = this.renderDone();
    else this.view.innerHTML = this.renderGroup(r.type, r.name);
    // Keep "Show finished" sections open across re-renders.
    for (const d of this.view.querySelectorAll('details[data-key]')) {
      if (this.openDetails.has(d.dataset.key)) d.open = true;
    }
    this.morning.maybeStart();
  }

  renderSync() {
    const s = this.store.status;
    const busy = s.loading || s.saving > 0;
    document.body.classList.toggle('is-busy', busy);
    $('#sync').textContent = s.saving > 0 ? 'Saving…' : s.loading ? 'Syncing…' : ago(this.store.loadedAt);
  }

  renderBadges() {
    const today = todaySerial();
    const n = this.store.items.tasks.filter((t) => !t.finished && this.visible(t) && t.due !== null && t.due <= today).length;
    const b = document.querySelector('[data-badge="tasks"]');
    b.hidden = n === 0;
    b.textContent = n > 99 ? '99+' : String(n);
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

  rowHtml(item, { context = '', showPhase = false, indent = false } = {}) {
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
      const cat = categoryOf(item.source);
      // Email keeps its exact Source (draft, follow-up, check); the rest show the category.
      const label = cat === 'email' && item.source ? item.source : CATEGORY_LABEL[cat];
      chips.unshift(`<span class="chip cat cat-${cat}">${esc(label)}</span>`);
      if (item.skip) chips.push('<span class="chip">Skipped</span>');
      sub = item.notes;
    } else {
      title = item.task;
      if (item.flag) chips.push(`<span class="chip ${HOT_FLAGS.has(item.flag.toUpperCase()) ? 'is-hot' : 'is-flag'}">${esc(item.flag)}</span>`);
      if (showPhase && item.phase) chips.push(`<span class="chip">${esc(phaseLabel(item.phase))}</span>`);
      sub = item.details;
    }
    if (context) chips.unshift(`<span class="chip">${esc(context)}</span>`);
    const who = whoOf(item.who);
    if (who !== 'me') chips.unshift(`<span class="chip who who-${who}">${esc(WHO_LABEL[who])}</span>`);
    const dev = (item.device || '').toLowerCase();
    if (dev === 'computer') chips.push(`<span class="chip">${ICON.laptop}Computer</span>`);
    else if (dev === 'desktop') chips.push(`<span class="chip">${ICON.desktop}Desktop</span>`);
    const checked = item.finished;
    const label = checked ? `Mark not done: ${title}` : `Mark done: ${title}`;
    const cls = ['row'];
    if (checked) cls.push('is-done');
    if (item.kind === 'tasks') cls.push(`cat-${categoryOf(item.source)}`);
    if (indent) cls.push('is-indented');
    return `<li class="${cls.join(' ')}" data-row="${esc(item.id)}">
      <button class="check" type="button" role="checkbox" aria-checked="${checked}" aria-label="${esc(label)}" data-action="toggle" data-kind="${item.kind}" data-id="${esc(item.id)}"><span class="box">${ICON.check}</span></button>
      <button class="row-main" type="button" data-action="view" data-kind="${item.kind}" data-id="${esc(item.id)}">
        <span class="row-title">${esc(title)}</span>
        ${sub ? `<span class="row-sub">${esc(sub)}</span>` : ''}
        ${chips.length ? `<span class="chips">${chips.join('')}</span>` : ''}
      </button>
    </li>`;
  }

  // Steps as a checklist: each phase is a label with its steps indented under it.
  phaseRows(steps, opts = {}) {
    let rows = '';
    for (const [phase, items] of phasesOf(steps)) {
      if (phase) rows += `<li class="phase-label">${esc(phaseLabel(phase))}</li>`;
      rows += items.map((i) => this.rowHtml(i, { ...opts, indent: !!phase })).join('');
    }
    return rows;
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
    return `<p class="note">${count} more ${what}${count === 1 ? '' : 's'} outside the ${MODE_LABEL[this.mode]} filter.</p>`;
  }

  // ---- Views

  renderTasks() {
    const today = todaySerial();
    const open = this.store.items.tasks.filter((t) => !t.finished);
    const inCat = this.taskCat === 'all' ? open : open.filter((t) => categoryOf(t.source) === this.taskCat);
    // Today's plan sits on top (All category, under All or Me), and its tasks
    // aren't repeated below.
    const planIds = this.store.planIds(today);
    const showPlan = this.taskCat === 'all' && (this.mode === 'all' || this.mode === 'me');
    const all = [...this.store.items.tasks, ...this.store.items.projects];
    const planned = showPlan && planIds ? planIds.map((id) => all.find((i) => i.id === id)).filter(Boolean) : [];
    const inPlan = new Set(planned.map((i) => i.id));
    const shown = inCat.filter((t) => this.visible(t) && !inPlan.has(t.id));
    const byDue = (a, b) => a.due - b.due || a.index - b.index;
    const overdue = shown.filter((t) => t.due !== null && t.due < today).sort(byDue);
    const dueToday = shown.filter((t) => t.due === today);
    const tomorrow = shown.filter((t) => t.due === today + 1);
    const upcoming = shown.filter((t) => t.due !== null && t.due > today + 1).sort(byDue);
    const noDate = shown.filter((t) => t.due === null);
    const chips = ['all', ...CATEGORIES].map((c) => {
      const n = (c === 'all' ? open : open.filter((t) => categoryOf(t.source) === c)).filter((t) => this.visible(t)).length;
      return `<button type="button" class="cat-chip${c === 'all' ? '' : ` cat-${c}`}" data-action="task-cat" data-cat="${c}" aria-pressed="${c === this.taskCat}">${esc(c === 'all' ? 'All' : CATEGORY_LABEL[c])}<span class="n">${n}</span></button>`;
    }).join('');
    let html = `<div class="cat-chips" role="group" aria-label="Category">${chips}</div>`;
    if (showPlan && planned.length) {
      const done = planned.filter((i) => i.finished).length;
      html += `<section class="section plan">
        <h2 class="section-head">Today's plan <span class="count">${done}/${planned.length}</span><button class="btn btn-sm btn-link" type="button" data-action="plan-today">Change</button></h2>
        <ul class="list">${planned.map((i) => this.rowHtml(i, { context: i.kind === 'projects' ? i.name : '' })).join('')}</ul>
      </section>`;
    } else if (showPlan && !planIds) {
      html += `<button class="plan-cta" type="button" data-action="plan-today">${ICON.plus}Plan today</button>`;
    }
    const waiting = this.waiting(inCat);
    const hidden = inCat.filter((t) => !inPlan.has(t.id)).length - shown.length - waiting.filter((t) => !inPlan.has(t.id)).length;
    if (!shown.length && planned.length) {
      return `${html}${this.waitingSection(waiting, 'tasks')}${this.hiddenNote(hidden, 'task')}`;
    }
    if (!shown.length) {
      const what = this.taskCat === 'all' ? 'open tasks' : `open ${CATEGORY_LABEL[this.taskCat].toLowerCase()} tasks`;
      return `${html}<div class="empty"><strong>All clear</strong>No ${what}${this.mode === 'all' ? '' : ` for ${MODE_LABEL[this.mode]}`}.</div>${this.waitingSection(waiting, 'tasks')}${this.hiddenNote(hidden, 'task')}`;
    }
    // Today first; no-date tasks sit right under Overdue so they don't sink to the bottom.
    html += [
      this.section('Today', dueToday),
      this.section('Overdue', overdue, { cls: 'is-overdue' }),
      this.section('No due date', noDate),
      this.section('Tomorrow', tomorrow),
      this.section('Upcoming', upcoming),
      this.waitingSection(waiting, 'tasks'),
      this.hiddenNote(hidden, 'task'),
    ].join('');
    return html;
  }

  // Every project (or goal) in priority order, each with all its open steps:
  // phases are labels and their steps are indented under them.
  renderGroups(type) {
    const label = type === 'Goal' ? 'goal' : 'project';
    // Only projects with open steps are ranked; numbers count within this type.
    const order = this.store.ranking(type);
    const active = order.filter((n) => this.store.isActive(n, type));
    const rankOf = new Map(active.map((n, i) => [n, i + 1]));
    const pos = new Map(order.map((n, i) => [n, i]));
    const groups = groupsOf(this.store.items.projects, type).sort((a, b) => pos.get(a.name) - pos.get(b.name));
    if (!groups.length) {
      return `<div class="empty"><strong>No ${label}s yet</strong>Tap + to add one.</div>`;
    }
    let html = `<div class="list-tools">
      <span class="hint">${this.store.priority ? 'In priority order' : 'In sheet order'}</span>
      ${active.length > 1 ? `<button class="btn btn-sm" type="button" data-action="reorder" data-type="${type}">${ICON.sort}Reorder</button>` : ''}
    </div>`;
    const finished = [];
    let hidden = 0;
    for (const g of groups) {
      const steps = g.steps.filter((s) => this.visible(s));
      if (!steps.length) { hidden++; continue; }
      const open = steps.filter((s) => !s.finished);
      const rank = rankOf.get(g.name);
      const head = `<a class="proj-head" href="${this.groupHref(type, g.name)}">
          <span class="proj-rank" title="Priority">${esc(rank ?? '')}</span>
          <span class="proj-name">${esc(g.name)}</span>
          <span class="proj-count">${steps.length - open.length}/${steps.length}</span>
          ${ICON.chevron}
        </a>`;
      if (!open.length) {
        // Finished: its done steps by phase, folded under the project's name.
        finished.push(`<section class="proj is-finished">${head}<details class="finished nested" data-key="fin-${esc(type)}-${esc(g.name)}"><summary>${ICON.chevron}Steps (${steps.length})</summary><ul class="list checklist">${this.phaseRows(steps)}</ul></details></section>`);
        continue;
      }
      html += `<section class="proj">${head}<ul class="list checklist">${this.phaseRows(open)}</ul></section>`;
    }
    // Waiting steps, in priority order, each labeled with its project.
    html += this.waitingSection(this.waiting(groups.flatMap((g) => g.steps)), type, { context: true });
    if (finished.length) {
      html += `<details class="finished" data-key="fin-${type}"><summary>${ICON.chevron}Finished ${label}s (${finished.length})</summary>${finished.join('')}</details>`;
    }
    if (hidden && this.mode !== 'all') {
      html += `<p class="note">${hidden} more ${label}${hidden === 1 ? ' has' : 's have'} nothing for ${MODE_LABEL[this.mode]}.</p>`;
    }
    return html;
  }

  // ---- Reorder (drag handles; arrow keys on a focused handle)

  openReorder(type) {
    const label = type === 'Goal' ? 'goals' : 'projects';
    // Only projects (or goals) that still have open steps are ranked.
    const ranking = this.store.ranking(type).filter((n) => this.store.isActive(n, type));
    const rows = ranking.map((n) => `<li class="ro-item" data-name="${esc(n)}">
        <span class="ro-rank"></span>
        <span class="ro-name">${esc(n)}</span>
        <button type="button" class="ro-handle" aria-label="Move ${esc(n)} (drag, or use the arrow keys)">${ICON.grip}</button>
      </li>`).join('');
    this.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">Reorder ${label}</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">
        <p class="hint">Drag by the handle. Top is what you want to finish first. Saved to the Project Priority tab, so Claude uses the same order.</p>
        <ol class="ro-list">${rows}</ol>
      </div>
      <div class="dialog-foot"><span class="spacer"></span><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="save">Save order</button></div>
    </form>`, async () => {
      const names = [...this.dialog.querySelectorAll('.ro-item')].map((li) => li.dataset.name);
      this.closeDialog();
      if (names.join('\n') === ranking.join('\n')) return;
      const ok = await this.store.reorder(type, names);
      this.toast(ok ? 'Order saved' : 'Couldn\'t save the order.', { error: !ok });
    });
    const list = this.dialog.querySelector('.ro-list');
    const body = this.dialog.querySelector('.dialog-body');
    const renumber = () => list.querySelectorAll('.ro-rank').forEach((el, i) => { el.textContent = i + 1; });
    renumber();
    let drag = null;
    list.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest('.ro-handle');
      if (!handle) return;
      e.preventDefault();
      const li = handle.closest('.ro-item');
      drag = { li, id: e.pointerId };
      handle.setPointerCapture(e.pointerId);
      li.classList.add('is-dragging');
    });
    list.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const y = e.clientY;
      // Scroll the sheet when dragging near its edges.
      const box = body.getBoundingClientRect();
      if (y < box.top + 40) body.scrollTop -= 12;
      else if (y > box.bottom - 40) body.scrollTop += 12;
      const others = [...list.querySelectorAll('.ro-item:not(.is-dragging)')];
      const before = others.find((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; });
      if (before) { if (before !== drag.li.nextElementSibling) list.insertBefore(drag.li, before); } else if (drag.li !== list.lastElementChild) list.append(drag.li);
      renumber();
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.li.classList.remove('is-dragging');
      drag = null;
    };
    list.addEventListener('pointerup', end);
    list.addEventListener('pointercancel', end);
    list.addEventListener('keydown', (e) => {
      const handle = e.target.closest('.ro-handle');
      if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const li = handle.closest('.ro-item');
      if (e.key === 'ArrowUp' && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      else if (e.key === 'ArrowDown' && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      handle.focus();
      renumber();
    });
  }

  renderGroup(type, name) {
    const all = this.store.items.projects.filter((i) => i.type === type && i.name === name);
    const back = `<a class="icon-btn back" href="${type === 'Goal' ? '#/goals' : '#/projects'}" aria-label="Back">${ICON.back}</a>`;
    if (!all.length) {
      return `<div class="detail-head">${back}<div class="detail-title"><h2>${esc(name)}</h2></div></div><div class="empty"><strong>Not found</strong>This ${type.toLowerCase()} isn't in the sheet anymore.</div>`;
    }
    const num = all.find((i) => typeof i.num === 'number')?.num;
    const steps = all.filter((s) => this.visible(s));
    const open = steps.filter((s) => !s.finished);
    const done = steps.filter((s) => s.finished);
    let html = `<div class="detail-head">${back}
      <div class="detail-title">
        <h2>${esc(name)}</h2>
        <p>${type} · ${open.length} open · ${done.length} done</p>
      </div>
    </div>
    <div class="detail-actions">
      <button class="btn btn-sm" type="button" data-action="add-step" data-type="${type}" data-name="${esc(name)}">${ICON.plus}Add step</button>
      <button class="btn btn-sm" type="button" data-action="rename" data-type="${type}" data-name="${esc(name)}">${ICON.edit}Rename</button>
    </div>`;
    if (!open.length) {
      html += `<div class="empty"><strong>${done.length ? 'All done' : 'Nothing here'}</strong>${done.length ? 'Every open step is finished.' : `No steps for ${MODE_LABEL[this.mode]}.`}</div>`;
    } else {
      for (const [phase, items] of phasesOf(open)) {
        html += this.section(phaseLabel(phase) || (phasesOf(open).length > 1 ? 'Other steps' : 'Steps'), items);
      }
    }
    if (done.length) {
      html += `<details class="finished" data-key="fin-g-${esc(type)}-${esc(name)}"><summary>${ICON.chevron}Show finished (${done.length})</summary><ul class="list checklist">${this.phaseRows(done)}</ul></details>`;
    }
    const waiting = this.waiting(all);
    html += this.waitingSection(waiting, `g-${type}-${name}`);
    html += this.hiddenNote(all.filter((s) => !s.finished).length - open.length - waiting.length, 'step');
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
      // Tasks first, then each project's steps by phase.
      const tasks = items.filter((i) => i.kind === 'tasks');
      const byGroup = new Map();
      for (const i of items) {
        if (i.kind !== 'projects') continue;
        const k = `${i.type}|${i.name}`;
        if (!byGroup.has(k)) byGroup.set(k, []);
        byGroup.get(k).push(i);
      }
      let body = tasks.length ? `<ul class="list">${tasks.map((i) => this.rowHtml(i)).join('')}</ul>` : '';
      for (const steps of byGroup.values()) {
        const { type, name } = steps[0];
        steps.sort((a, b) => a.index - b.index);
        body += `<div class="done-group"><a class="done-group-head" href="${this.groupHref(type, name)}">${esc(name)}</a><ul class="list checklist">${this.phaseRows(steps)}</ul></div>`;
      }
      html += `<section class="section"><h2 class="section-head">${esc(dayLabel(day, today))} <span class="count">${items.length}</span></h2>${body}</section>`;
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
    else if (action === 'view') { const it = this.find(kind, id); if (it) this.openView(it); }
    else if (action === 'add-step') this.openAdd({ type: 'step', group: { type: el.dataset.type, name: el.dataset.name } });
    else if (action === 'rename') this.openRename(el.dataset.type, el.dataset.name);
    else if (action === 'reorder') this.openReorder(el.dataset.type);
    else if (action === 'plan-today') this.morning.only('plan');
    else if (action === 'task-cat') {
      this.taskCat = el.dataset.cat;
      try { localStorage.setItem(TASK_CAT_KEY, this.taskCat); } catch { /* ignore */ }
      this.render();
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
    if (!this.dialog.open) { this.lockScroll(); this.dialog.showModal(); }
    const first = this.dialog.querySelector('[autofocus]');
    // Avoid popping the keyboard over the sheet on phones when editing.
    if (first && !(window.matchMedia?.('(pointer: coarse)').matches && first.dataset.softFocus)) first.focus();
  }

  // Pin the page while a sheet is open, so it doesn't scroll behind it and
  // comes back exactly where it was.
  lockScroll() {
    if (this.lockedAt !== undefined) return;
    this.lockedAt = window.scrollY;
    Object.assign(document.body.style, { position: 'fixed', top: `-${this.lockedAt}px`, left: '0', right: '0' });
  }

  unlockScroll() {
    if (this.lockedAt === undefined) return;
    const y = this.lockedAt;
    this.lockedAt = undefined;
    Object.assign(document.body.style, { position: '', top: '', left: '', right: '' });
    window.scrollTo(0, y);
  }

  closeDialog() {
    if (this.dialog.open) this.dialog.close();
  }

  allGroups() {
    return [...groupsOf(this.store.items.projects, 'Project'), ...groupsOf(this.store.items.projects, 'Goal')];
  }

  // "Who's next?" Only shown once the sheet has a Who column.
  whoSelect(key, value) {
    if (!this.store.hasColumn(key, 'who')) return '';
    const v = whoOf(value);
    const opt = (val, w, text) => `<option value="${val}"${v === w ? ' selected' : ''}>${text}</option>`;
    return `<label class="field"><span>Who's next?</span>
      <select name="who">
        ${opt('', 'me', 'Me')}
        ${opt('Claude', 'claude', 'Claude (give it to Claude)')}
        ${opt('Review', 'review', 'Review (Claude did it, I check it)')}
        ${opt('Waiting', 'waiting', 'Waiting on someone else')}
      </select></label>`;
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

  fieldsFor(type, item, group) {
    const today = todaySerial();
    if (type === 'task') {
      const t = item || {};
      const sources = [...new Set([...Object.values(CATEGORY_SOURCE), ...this.store.items.tasks.map((i) => i.source).filter(Boolean)])];
      const cat = this.taskCat === 'all' ? 'personal' : this.taskCat;
      return `
        <label class="field"><span>Task</span><textarea name="item" rows="2" required autofocus ${item ? 'data-soft-focus="1"' : ''}>${esc(t.item)}</textarea></label>
        <div class="field">
          <label for="due-input">Due</label>
          <input type="date" id="due-input" name="due" value="${esc(t.due != null ? serialToISO(t.due) : '')}">
          <div class="due-quick" role="group" aria-label="Quick due dates">
            <button type="button" data-due="${today}">Today</button>
            <button type="button" data-due="${today + 1}">Tomorrow</button>
            <button type="button" data-due="${today + 7}">Next week</button>
            <button type="button" data-due="">No date</button>
          </div>
        </div>
        ${item ? `<label class="field"><span>Source</span><input name="source" list="source-options" value="${esc(t.source)}" autocomplete="off"><datalist id="source-options">${sources.map((v) => `<option value="${esc(v)}">`).join('')}</datalist></label>` : `<label class="field"><span>Category</span><select name="source">${CATEGORIES.map((c) => `<option value="${esc(CATEGORY_SOURCE[c])}"${c === cat ? ' selected' : ''}>${esc(CATEGORY_LABEL[c])}</option>`).join('')}</select></label>`}
        <label class="field"><span>Notes</span><textarea name="notes" rows="2">${esc(t.notes)}</textarea></label>
        ${this.whoSelect('tasks', t.who)}
        ${this.deviceSelect(t.device)}`;
    }
    const groups = this.allGroups();
    if (type === 'step') {
      const s = item || {};
      const current = item ? { type: item.type, name: item.name } : group || (groups[0] && { type: groups[0].type, name: groups[0].name });
      const opt = (g) => `<option value="${esc(g.type)}|${esc(g.name)}"${current && g.type === current.type && g.name === current.name ? ' selected' : ''}>${esc(g.name)}</option>`;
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
        <label class="field"><span>Phase</span><select name="phase" data-phase-select data-current="${esc(s.phase)}"></select></label>
        <label class="field" data-new-phase hidden><span>New phase name</span><input name="phaseNew" autocomplete="off" placeholder="For example: Testing"></label>
        <label class="field"><span>Details</span><textarea name="details" rows="2" placeholder="Commands, links or longer instructions">${esc(s.details)}</textarea></label>
        <div class="field-row">
          <label class="field"><span>Flag</span><input name="flag" list="flag-options" value="${esc(s.flag)}" placeholder="Optional" autocomplete="off"><datalist id="flag-options">${flags.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
          <span></span>
        </div>
        ${this.whoSelect('projects', s.who)}
        ${this.deviceSelect(s.device)}`;
    }
    // New project or goal
    const label = type === 'goal' ? 'Goal' : 'Project';
    return `
      <label class="field"><span>${label} name</span><input name="name" required autofocus autocomplete="off"></label>
      <label class="field"><span>First step</span><textarea name="task" rows="2" required></textarea></label>
      <label class="field"><span>Phase</span><input name="phase" placeholder="Optional" autocomplete="off"></label>
      <label class="field"><span>Details</span><textarea name="details" rows="2" placeholder="Optional"></textarea></label>
      ${this.whoSelect('projects', '')}
      ${this.deviceSelect('')}
      ${type === 'project' ? '<p class="hint">It gets the next project number automatically.</p>' : ''}`;
  }

  // The phase dropdown lists the chosen project's phases (sheet order), plus
  // "No phase" and "New phase…", which shows a text box for the name.
  updatePhaseOptions() {
    const sel = this.dialog.querySelector('[data-phase-source]');
    const phaseSel = this.dialog.querySelector('[data-phase-select]');
    if (!sel || !phaseSel) return;
    const [type, ...rest] = sel.value.split('|');
    const name = rest.join('|');
    const phases = [...new Set(this.store.items.projects.filter((i) => i.type === type && i.name === name).map((i) => i.phase).filter(Boolean))];
    // Keep the current choice when it still exists (or is the step's own phase).
    const keep = phaseSel.value && phaseSel.value !== '__new' ? phaseSel.value : phaseSel.dataset.current || '';
    if (keep && !phases.includes(keep)) phases.push(keep);
    phaseSel.innerHTML = `<option value="">No phase</option>${phases.map((p) => `<option value="${esc(p)}">${esc(phaseLabel(p))}</option>`).join('')}<option value="__new">New phase…</option>`;
    phaseSel.value = keep;
    if (!phaseSel.dataset.wired) {
      phaseSel.dataset.wired = '1';
      phaseSel.addEventListener('change', () => {
        const box = this.dialog.querySelector('[data-new-phase]');
        box.hidden = phaseSel.value !== '__new';
        if (!box.hidden) box.querySelector('input').focus();
      });
    }
  }

  phaseValue(fd) {
    const v = String(fd.get('phase') || '').trim();
    return v === '__new' ? String(fd.get('phaseNew') || '').trim() : v;
  }

  defaultAddType() {
    const r = this.route();
    if (r.view === 'projects') return 'project';
    if (r.view === 'goals') return 'goal';
    if (r.view === 'group') return 'step';
    return 'task';
  }

  openAdd({ type, group } = {}) {
    const r = this.route();
    type = type || this.defaultAddType();
    if (!group && r.view === 'group') group = { type: r.type, name: r.name };
    if (!group && r.view === 'goals') {
      const g = groupsOf(this.store.items.projects, 'Goal')[0];
      if (g) group = { type: 'Goal', name: g.name };
    }
    if (type === 'step' && !this.allGroups().length) type = 'project';
    const types = [['task', 'Task'], ['step', 'Step'], ['project', 'Project'], ['goal', 'Goal']];
    const render = (t) => {
      this.showDialog(`<form method="dialog" novalidate>
        <div class="dialog-head"><h2 id="dialog-title">Add</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="dialog-body">
          <div class="type-switch" role="radiogroup" aria-label="What to add">
            ${types.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === t}" data-type="${k}">${l}</button>`).join('')}
          </div>
          ${this.fieldsFor(t, null, group)}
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
      const ok = await this.store.addTask({ item: text('item'), source: text('source') || 'Task', due: isoToSerial(text('due')), notes: text('notes'), device: text('device'), who: text('who') });
      this.toast(ok ? 'Task added' : 'Couldn\'t add the task.', { error: !ok });
      if (ok && this.route().view !== 'tasks') location.hash = '#/tasks';
    } else if (type === 'step') {
      if (!this.required(fd, 'task')) return;
      const [gType, ...rest] = text('group').split('|');
      const name = rest.join('|');
      const num = this.store.items.projects.find((i) => i.type === gType && i.name === name && typeof i.num === 'number')?.num ?? '';
      this.closeDialog();
      const ok = await this.store.addStep({ name, type: gType, num, phase: this.phaseValue(fd), task: text('task'), details: text('details'), flag: text('flag'), device: text('device'), who: text('who') });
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
      const ok = await this.store.addStep({ name, type: gType, phase: text('phase'), task: text('task'), details: text('details'), device: text('device'), who: text('who') }, { isNew: true });
      this.toast(ok ? `${gType} added` : `Couldn't add the ${gType.toLowerCase()}.`, { error: !ok });
      if (ok) location.hash = this.groupHref(gType, name);
    }
  }

  // Read-only view of a row: the full text and details, with Edit, Copy and Done.
  openView(item) {
    const isTask = item.kind === 'tasks';
    const today = todaySerial();
    const title = isTask ? item.item : item.task;
    const body = isTask ? item.notes : item.details;
    const facts = [];
    const fact = (label, value) => { if (value) facts.push(`<dt>${esc(label)}</dt><dd>${value}</dd>`); };
    if (isTask) {
      fact('Due', item.due !== null ? esc(dueLabel(item.due, today).text) : 'No date');
      fact('Source', esc(item.source));
    } else {
      fact(item.type, `<a href="${this.groupHref(item.type, item.name)}" data-close-link>${esc(item.name)}</a>`);
      fact('Phase', esc(phaseLabel(item.phase)));
      fact('Flag', esc(item.flag));
    }
    const who = whoOf(item.who);
    fact("Who's next", who === 'me' ? 'Me' : esc(WHO_LABEL[who]));
    const dev = (item.device || '').toLowerCase();
    fact('Where', dev === 'computer' ? 'Computer (laptop or desktop)' : dev === 'desktop' ? 'Home desktop only' : 'Anywhere, including the phone');
    if (item.finished) fact(item.skip ? 'Skipped' : 'Done', item.doneOn !== null ? esc(dayLabel(item.doneOn, today)) : 'Yes');
    this.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">${isTask ? 'Task' : 'Step'}</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">
        <p class="view-title">${esc(title)}</p>
        ${body ? `<div class="view-details"><div class="view-details-head"><span>${isTask ? 'Notes' : 'Details'}</span><button class="btn btn-sm" type="button" data-copy>Copy</button></div><div class="view-text">${linkify(body)}</div></div>` : ''}
        <dl class="view-facts">${facts.join('')}</dl>
      </div>
      <div class="dialog-foot"><button class="btn" value="toggle">${item.finished ? 'Mark not done' : 'Mark done'}</button><span class="spacer"></span><button class="btn btn-primary" value="edit">${ICON.edit}Edit</button></div>
    </form>`, (fd, action) => {
      if (action === 'edit') { this.openEdit(item); return; }
      if (action === 'toggle') {
        this.closeDialog();
        const btn = this.view.querySelector(`.row[data-row="${CSS.escape(item.id)}"] [data-action="toggle"]`);
        if (btn) this.toggle(btn, item);
        else this.store.toggle(item, !item.finished).then((ok) => { if (!ok) this.toast('Couldn\'t save that change.', { error: true }); });
      }
    });
    this.dialog.querySelector('[data-copy]')?.addEventListener('click', async (e) => {
      try { await navigator.clipboard.writeText(body); e.target.textContent = 'Copied'; } catch { this.toast('Couldn\'t copy.', { error: true }); }
    });
    this.dialog.querySelector('[data-close-link]')?.addEventListener('click', () => this.closeDialog());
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
      if (this.store.hasColumn(item.kind, 'who')) set('who', text('who'));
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
      set('phase', this.phaseValue(fd));
      set('details', text('details'));
      set('flag', text('flag'));
      set('device', text('device'));
      if (this.store.hasColumn(item.kind, 'who')) set('who', text('who'));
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
    const relay = this.ctx.relay;
    const title = this.store.title || 'Claude Hub';
    this.showDialog(`<form method="dialog">
      <div class="dialog-head"><h2 id="dialog-title">Menu</h2><button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="dialog-body">
        <p class="menu-meta">Connected to <strong>${esc(title)}</strong>${live ? (relay ? ' through the relay, no sign-in needed.' : '') : ' with sample data. Nothing is saved to Google.'}</p>
        <div class="menu-list">
          ${live ? `<a href="${esc(this.ctx.sheetUrl())}" target="_blank" rel="noopener">${ICON.sheet}Open the sheet in Google Sheets</a>` : ''}
          ${live && !relay ? `<button type="button" data-menu="change">${ICON.swap}Use a different sheet</button>` : ''}
          ${live && !relay ? `<button type="button" data-menu="relay">${ICON.swap}Stop signing in (use the relay)</button>` : ''}
          ${live ? `<button type="button" data-menu="signout">${ICON.out}${relay ? 'Disconnect this device' : 'Sign out'}</button>` : `<button type="button" data-menu="exit">${ICON.out}Leave the demo</button>`}
          <button type="button" data-menu="morning">${ICON.sun}Morning check-in</button>
          <button type="button" data-menu="habits">${ICON.check}Habits</button>
          <button type="button" data-menu="journal">${ICON.edit}Journal</button>
          <a href="https://github.com/barik-d-boley/sheets-hub-ui#readme" target="_blank" rel="noopener">${ICON.help}How it works</a>
        </div>
      </div>
    </form>`);
    this.dialog.querySelector('.menu-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-menu]');
      if (!b) return;
      const m = b.dataset.menu;
      if (m === 'morning') { this.morning.start(); return; }
      if (m === 'habits') { this.morning.openHabits(); return; }
      if (m === 'journal') { this.morning.openJournal(); return; }
      this.closeDialog();
      if (b.dataset.menu === 'change') this.ctx.changeSheet();
      else if (b.dataset.menu === 'signout') this.ctx.signOut();
      else if (b.dataset.menu === 'relay') this.ctx.setUpRelay();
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

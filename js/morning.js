// Morning check-in: yesterday's habits, a journal entry about yesterday, then
// picking what to get done today. Plus the habits editor and the journal list.
import { todaySerial, whoOf, habitChoices, phaseLabel } from './schema.js';
import { esc, dayLabel } from './ui.js';

const DONE_KEY = 'hub.morning';
const INTRO_KEY = 'hub.habitsIntro';
const CLOSE = '<button class="icon-btn" type="button" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
const SUGGESTED_GROUPS = 3; // next step of this many top projects, and of goals

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

// Only rows that are Barik's to act on can be planned.
const mine = (i) => !i.finished && ['me', 'review'].includes(whoOf(i.who));

export class Morning {
  constructor(ui) {
    this.ui = ui;
    this.store = ui.store;
    this.tried = false;
  }

  doneKey() { return `${DONE_KEY}.${this.store.cacheKey}`; }

  activeHabits() {
    return this.store.daily.habits.filter((h) => h.active && h.habit);
  }

  // Steps still to do today. Each is skipped when the sheet already has it,
  // so answering on another device counts.
  steps() {
    const today = todaySerial();
    const y = today - 1;
    const d = this.store.daily;
    const steps = [];
    if (this.activeHabits().length ? !d.habitLog.some((r) => r.date === y) : get(INTRO_KEY) !== '1') steps.push('habits');
    if (!d.journal.some((j) => j.date === y)) steps.push('journal');
    if (!this.store.planIds(today)) steps.push('plan');
    return steps;
  }

  // Called after each render: the first time fresh data arrives each day.
  maybeStart() {
    if (this.tried || !this.store.loadedLive || this.store.status.loading || this.ui.dialog.open) return;
    this.tried = true;
    if (Number(get(this.doneKey())) === todaySerial()) return;
    const steps = this.steps();
    if (!steps.length) { set(this.doneKey(), String(todaySerial())); return; }
    this.start(steps);
  }

  // The whole check-in. `steps` defaults to all three (from the menu).
  start(steps = ['habits', 'journal', 'plan']) {
    this.flow = { steps, at: 0 };
    this.show();
  }

  finish() {
    set(this.doneKey(), String(todaySerial()));
    this.flow = null;
    this.ui.closeDialog();
  }

  next() {
    if (!this.flow) { this.ui.closeDialog(); return; }
    this.flow.at++;
    if (this.flow.at >= this.flow.steps.length) this.finish();
    else this.show();
  }

  show() {
    const step = this.flow.steps[this.flow.at];
    const progress = this.flow.steps.length > 1 ? `<span class="flow-step">${this.flow.at + 1} of ${this.flow.steps.length}</span>` : '';
    if (step === 'habits') this.showHabits(progress);
    else if (step === 'journal') this.showJournal(progress);
    else this.showPlan(progress);
  }

  // Just one step, opened from a button (Plan today, Write about yesterday).
  only(step) {
    this.flow = { steps: [step], at: 0, single: true };
    this.show();
  }

  frame(title, progress, body, foot) {
    return `<form method="dialog" novalidate class="flow">
      <div class="dialog-head"><h2 id="dialog-title">${title}</h2>${progress}${CLOSE}</div>
      <div class="dialog-body">${body}</div>
      <div class="dialog-foot">${foot}</div>
    </form>`;
  }

  // ---- 1. Habits

  showHabits(progress) {
    const habits = this.activeHabits();
    const y = todaySerial() - 1;
    if (!habits.length) {
      this.ui.showDialog(this.frame('Track habits?', progress,
        '<p>Each morning, answer a few quick questions about yesterday: did you read, how much did you sleep, and so on. Answers go to a Habit Log tab, so Claude can look at them with you.</p>',
        '<button class="btn" value="skip">Not now</button><span class="spacer"></span><button class="btn btn-primary" value="setup">Add habits</button>'), (fd, action) => {
        if (action === 'setup') { this.openHabits({ onDone: () => this.show() }); return; }
        set(INTRO_KEY, '1');
        this.next();
      });
      return;
    }
    const logged = new Map(this.store.daily.habitLog.filter((r) => r.date === y).map((r) => [r.habitId, r.answer]));
    const rows = habits.map((h) => {
      const choices = habitChoices(h.answers);
      const current = logged.has(h.id) ? String(logged.get(h.id)) : '';
      const control = choices === 'number'
        ? `<input class="habit-num" type="number" inputmode="decimal" step="any" data-answer value="${esc(current)}" aria-label="${esc(h.habit)}">`
        : `<div class="seg" role="radiogroup" aria-label="${esc(h.habit)}">${choices.map((c) => `<button type="button" role="radio" aria-checked="${c === current}" data-choice="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
      return `<div class="habit" data-habit="${esc(h.id)}"><p class="habit-name">${esc(h.habit)}</p>${control}</div>`;
    }).join('');
    this.ui.showDialog(this.frame('Yesterday\'s habits', progress,
      `<p class="hint">${esc(dayLabel(y, todaySerial()))}, ${esc(new Date(Date.now() - 864e5).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }))}. Tap again to clear an answer.</p>
       <div class="habits">${rows}</div>
       <button class="btn btn-sm btn-link" type="button" data-edit-habits>Edit habits</button>`,
      `<button class="btn" value="skip">Skip</button><span class="spacer"></span><button class="btn btn-primary" value="next">${this.isLast() ? 'Save' : 'Next'}</button>`), async (fd, action) => {
      if (action === 'skip') { this.next(); return; }
      const answers = [];
      for (const el of this.ui.dialog.querySelectorAll('[data-habit]')) {
        const habit = habits.find((h) => h.id === el.dataset.habit);
        const num = el.querySelector('[data-answer]');
        let answer = '';
        if (num) answer = num.value.trim() === '' ? '' : Number(num.value);
        else answer = el.querySelector('[aria-checked="true"]')?.dataset.choice || '';
        const before = logged.has(habit.id) ? logged.get(habit.id) : '';
        if (String(answer) !== String(before)) answers.push({ habit, answer });
      }
      this.next();
      if (answers.length) {
        const ok = await this.store.saveHabitAnswers(y, answers);
        if (!ok) this.ui.toast('Couldn\'t save the habits.', { error: true });
      }
    });
    const box = this.ui.dialog.querySelector('.habits');
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-choice]');
      if (!b) return;
      const on = b.getAttribute('aria-checked') !== 'true';
      for (const o of b.parentElement.children) o.setAttribute('aria-checked', 'false');
      b.setAttribute('aria-checked', String(on));
    });
    this.ui.dialog.querySelector('[data-edit-habits]').addEventListener('click', () => this.openHabits({ onDone: () => this.show() }));
  }

  isLast() {
    return !this.flow || this.flow.at === this.flow.steps.length - 1;
  }

  // ---- 2. Journal

  showJournal(progress) {
    const y = todaySerial() - 1;
    const existing = this.store.daily.journal.find((j) => j.date === y);
    this.ui.showDialog(this.frame('How was yesterday?', progress,
      `<label class="field"><span>Journal</span><textarea name="raw" rows="9" placeholder="What happened, how it went, what's on your mind. Tap the mic on your keyboard to talk.">${esc(existing?.raw || '')}</textarea></label>
       <p class="hint">Claude tidies it up each morning in your own words. What you wrote is kept too.</p>`,
      `<button class="btn" value="skip">Skip</button><span class="spacer"></span><button class="btn btn-primary" value="next">${this.isLast() ? 'Save' : 'Next'}</button>`), async (fd, action) => {
      const raw = String(fd.get('raw') || '').trim();
      this.next();
      if (action === 'skip' || !raw) return;
      const ok = await this.store.saveJournal(y, raw);
      if (!ok) this.ui.toast('Couldn\'t save the journal entry.', { error: true });
    });
  }

  // ---- 3. Plan today

  candidates() {
    const today = todaySerial();
    const tasks = this.store.items.tasks.filter(mine);
    const dueNow = tasks.filter((t) => t.due !== null && t.due <= today).sort((a, b) => a.due - b.due || a.index - b.index);
    const nextSteps = [];
    const groups = { Project: [], Goal: [] };
    for (const type of ['Project', 'Goal']) {
      for (const name of this.store.ranking(type)) {
        const steps = this.store.items.projects.filter((i) => i.type === type && i.name === name && mine(i));
        if (!steps.length) continue;
        groups[type].push({ name, steps });
        if (groups[type].length <= SUGGESTED_GROUPS) nextSteps.push(steps[0]);
      }
    }
    const suggested = new Set([...dueNow, ...nextSteps].map((i) => i.id));
    const otherTasks = tasks.filter((t) => !suggested.has(t.id))
      .sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.index - b.index);
    return { dueNow, nextSteps, otherTasks, groups, suggested };
  }

  showPlan(progress) {
    const today = todaySerial();
    const current = this.store.planIds(today);
    const picked = new Set(current || []);
    const c = this.candidates();
    // A new plan starts with what's due already ticked.
    const isOn = (i, fallback) => (current ? picked.has(i.id) : fallback);
    const pick = (i, on, context = '') => `<label class="pick"><input type="checkbox" name="pick" value="${esc(i.id)}"${on ? ' checked' : ''}><span class="pick-text">${esc(i.kind === 'tasks' ? i.item : i.task)}${context ? `<small>${esc(context)}</small>` : ''}</span></label>`;
    const ctx = (i) => (i.kind === 'tasks' ? (i.due !== null ? (i.due < today ? 'Overdue' : i.due === today ? 'Due today' : '') : '') : i.name);
    const group = (title, inner, n, key) => (n ? `<details class="pick-group" data-key="${key}"><summary>${title} <span class="count">${n}</span></summary>${inner}</details>` : '');
    const stepsOf = (type) => c.groups[type].map((g) => {
      const rest = g.steps.filter((s) => !c.suggested.has(s.id));
      if (!rest.length) return '';
      let html = `<p class="pick-head">${esc(g.name)}</p>`;
      let phase = null;
      for (const s of rest) {
        if (s.phase && s.phase !== phase) html += `<p class="pick-phase">${esc(phaseLabel(s.phase))}</p>`;
        phase = s.phase;
        html += pick(s, isOn(s, false));
      }
      return html;
    }).join('');
    const count = (type) => c.groups[type].reduce((n, g) => n + g.steps.filter((s) => !c.suggested.has(s.id)).length, 0);
    const suggested = [...c.dueNow.map((i) => pick(i, isOn(i, true), ctx(i))), ...c.nextSteps.map((i) => pick(i, isOn(i, false), `Next step · ${i.name}`))].join('');
    // Keep anything already in the plan that isn't listed (finished, or reassigned).
    const listed = new Set([...c.dueNow, ...c.nextSteps, ...c.otherTasks, ...c.groups.Project.flatMap((g) => g.steps), ...c.groups.Goal.flatMap((g) => g.steps)].map((i) => i.id));
    const kept = [...picked].filter((id) => !listed.has(id));
    this.ui.showDialog(this.frame('Plan today', progress,
      `<p class="hint">Pick what you want to get done today. It shows at the top of Tasks.</p>
       ${suggested ? `<div class="pick-list"><p class="pick-head">Suggested</p>${suggested}</div>` : ''}
       ${group('Other tasks', `<div class="pick-list">${c.otherTasks.map((i) => pick(i, isOn(i, false), ctx(i))).join('')}</div>`, c.otherTasks.length, 'p-tasks')}
       ${group('Projects', `<div class="pick-list">${stepsOf('Project')}</div>`, count('Project'), 'p-proj')}
       ${group('Goals', `<div class="pick-list">${stepsOf('Goal')}</div>`, count('Goal'), 'p-goal')}`,
      `<button class="btn" value="skip">${this.flow?.single ? 'Cancel' : 'Skip'}</button><span class="spacer"></span><button class="btn btn-primary" value="next">Save plan</button>`), async (fd, action) => {
      if (action === 'skip') { this.next(); return; }
      const ids = [...kept, ...fd.getAll('pick').map(String)];
      this.next();
      if (!ids.length && !current) return;
      if (current && ids.join(',') === current.join(',')) return;
      const ok = await this.store.savePlan(today, ids);
      if (!ok) this.ui.toast('Couldn\'t save the plan.', { error: true });
    });
  }

  // ---- Habits editor

  openHabits({ onDone } = {}) {
    this.habitsDone = onDone || null;
    const all = this.store.daily.habits.filter((h) => h.habit);
    const row = (h) => `<li><button class="habit-row" type="button" data-habit-edit="${esc(h.id)}"><span>${esc(h.habit)}</span><small>${esc(describe(h.answers))}</small></button></li>`;
    const active = all.filter((h) => h.active);
    const paused = all.filter((h) => !h.active);
    this.ui.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">Habits</h2>${CLOSE}</div>
      <div class="dialog-body">
        ${active.length ? `<ul class="habit-list">${active.map(row).join('')}</ul>` : '<p class="hint">No habits yet. Add the ones you want to be asked about each morning.</p>'}
        ${paused.length ? `<details class="finished"><summary>Paused (${paused.length})</summary><ul class="habit-list">${paused.map(row).join('')}</ul></details>` : ''}
      </div>
      <div class="dialog-foot"><button class="btn" type="button" data-habit-add>Add habit</button><span class="spacer"></span><button class="btn btn-primary" value="done">Done</button></div>
    </form>`, () => this.habitsBack());
    this.ui.dialog.querySelector('[data-habit-add]').addEventListener('click', () => this.editHabit(null));
    for (const b of this.ui.dialog.querySelectorAll('[data-habit-edit]')) {
      b.addEventListener('click', () => this.editHabit(this.store.daily.habits.find((h) => h.id === b.dataset.habitEdit)));
    }
  }

  habitsBack() {
    const done = this.habitsDone;
    this.habitsDone = null;
    if (done) done(); else this.ui.closeDialog();
  }

  editHabit(habit) {
    const choices = habit ? habitChoices(habit.answers) : ['Yes', 'No'];
    const kind = choices === 'number' ? 'number' : (choices.length === 2 && choices[0] === 'Yes' && choices[1] === 'No') ? 'yesno' : 'scale';
    const scale = kind === 'scale' ? choices.join(' / ') : '';
    const opt = (v, t) => `<option value="${v}"${kind === v ? ' selected' : ''}>${t}</option>`;
    const onDone = this.habitsDone;
    this.ui.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">${habit ? 'Edit habit' : 'New habit'}</h2>${CLOSE}</div>
      <div class="dialog-body">
        <label class="field"><span>Question</span><input name="habit" required autofocus autocomplete="off" placeholder="For example: Read the scriptures" value="${esc(habit?.habit || '')}"></label>
        <label class="field"><span>Answer</span><select name="kind">${opt('yesno', 'Yes or no')}${opt('scale', 'Your own choices')}${opt('number', 'A number')}</select></label>
        <label class="field" data-scale${kind === 'scale' ? '' : ' hidden'}><span>Choices, separated by /</span><input name="scale" autocomplete="off" placeholder="No / A little / A lot / Excessively" value="${esc(scale)}"></label>
        ${habit ? `<label class="check-field"><input type="checkbox" name="active"${habit.active ? ' checked' : ''}> Ask me about this each morning</label>` : ''}
      </div>
      <div class="dialog-foot"><span class="spacer"></span><button class="btn" value="cancel-edit">Back</button><button class="btn btn-primary" value="save">Save</button></div>
    </form>`, async (fd, action) => {
      if (action === 'cancel-edit') { this.openHabits({ onDone }); return; }
      const name = String(fd.get('habit') || '').trim();
      if (!name) { this.ui.toast('Write the question first.', { error: true }); return; }
      const k = fd.get('kind');
      let answers = 'Yes / No';
      if (k === 'number') answers = 'Number';
      else if (k === 'scale') {
        const typed = String(fd.get('scale') || '').split('/').map((x) => x.trim()).filter(Boolean);
        if (typed.length < 2) { this.ui.toast('Give at least two choices, separated by /.', { error: true }); return; }
        answers = typed.join(' / ');
      }
      let ok;
      if (habit) {
        const changes = {};
        if (name !== habit.habit) changes.habit = name;
        if (answers !== habit.answers) changes.answers = answers;
        const active = fd.get('active') === 'on';
        if (active !== habit.active) changes.active = active;
        ok = Object.keys(changes).length ? await this.store.updateHabit(habit, changes) : true;
      } else {
        ok = await this.store.addHabit({ habit: name, answers });
      }
      if (!ok) this.ui.toast('Couldn\'t save the habit.', { error: true });
      this.openHabits({ onDone });
    });
    const kindSel = this.ui.dialog.querySelector('[name="kind"]');
    kindSel.addEventListener('change', () => {
      const box = this.ui.dialog.querySelector('[data-scale]');
      box.hidden = kindSel.value !== 'scale';
      if (!box.hidden) box.querySelector('input').focus();
    });
  }

  // ---- Journal list

  openJournal() {
    const today = todaySerial();
    const entries = this.store.daily.journal.filter((j) => j.date !== null && (j.raw || j.entry))
      .sort((a, b) => b.date - a.date).slice(0, 30);
    const hasYesterday = entries.some((j) => j.date === today - 1);
    const body = entries.length
      ? entries.map((j) => `<article class="journal-entry">
          <h3>${esc(dayLabel(j.date, today))}${j.entry ? '' : ' <span class="chip">Not tidied yet</span>'}</h3>
          <p>${esc(j.entry || j.raw)}</p>
          ${j.entry && j.raw ? `<details class="finished"><summary>What you wrote</summary><p>${esc(j.raw)}</p></details>` : ''}
        </article>`).join('')
      : '<p class="hint">No entries yet. The morning check-in asks about yesterday.</p>';
    this.ui.showDialog(`<form method="dialog" novalidate>
      <div class="dialog-head"><h2 id="dialog-title">Journal</h2>${CLOSE}</div>
      <div class="dialog-body">${body}</div>
      <div class="dialog-foot"><span class="spacer"></span><button class="btn btn-primary" value="write">${hasYesterday ? 'Edit yesterday' : 'Write about yesterday'}</button></div>
    </form>`, () => this.only('journal'));
  }
}

function describe(answers) {
  const c = habitChoices(answers);
  if (c === 'number') return 'A number';
  return c.join(' / ');
}

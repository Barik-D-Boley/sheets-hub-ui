// The board: every project, goal and task category as a card, Keep-style.
// Pure functions only; ui.js does the rendering.

// Filters, in board order. Projects come first and homework comes last on
// purpose: the board should pull you toward projects, not the nearest due date.
export const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'projects', label: 'Projects' },
  { key: 'goals', label: 'Goals' },
  { key: 'personal', label: 'Personal' },
  { key: 'email', label: 'Email' },
  { key: 'calling', label: 'Calling' },
  { key: 'homework', label: 'Homework' },
  { key: 'done', label: 'Done' },
];
export const FILTER_KEYS = FILTERS.map((f) => f.key);
export const TASK_CATS = ['personal', 'email', 'calling', 'homework'];
const CAT_ORDER = ['projects', 'goals', ...TASK_CATS];

export const CAT_LABEL = { projects: 'Project', goals: 'Goal', personal: 'Personal', email: 'Email', calling: 'Calling', homework: 'Homework' };

// The Source a new task gets when it's added under each category.
export const CAT_SOURCE = { personal: 'Task', email: 'Email check', calling: 'Calling', homework: 'Canvas' };

// Planner Log rows are sorted into categories by their Source.
export function categoryOf(task) {
  const s = (task.source || '').trim().toLowerCase();
  if (s === 'canvas' || s === 'homework') return 'homework';
  if (s.startsWith('email')) return 'email';
  if (s === 'calling') return 'calling';
  return 'personal';
}

// "MATH 316 Problem set 11" -> { course: "MATH 316", rest: "Problem set 11" }
const COURSE = /^([A-Z]{2,5} ?\d{3}[A-Z]?)\b[\s:–-]*/;
export function splitCourse(title) {
  const m = COURSE.exec(title || '');
  if (!m) return { course: '', rest: title || '' };
  return { course: m[1], rest: (title.slice(m[0].length) || title).trim() };
}

const byDue = (a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || a.index - b.index;

// Returns the cards for one filter. `visible(item)` applies the device filter.
// Each card: { key, cat, title, num, sub, open, total, done, href, group?, preset? }
export function buildCards(items, filter, visible) {
  const cards = [];
  const want = (cat) => filter === 'all' || filter === cat;

  // Projects and goals: one card per name, open steps in sheet order.
  for (const [cat, type] of [['projects', 'Project'], ['goals', 'Goal']]) {
    if (!want(cat)) continue;
    const groups = new Map();
    for (const it of items.projects) {
      if (it.type !== type) continue;
      if (!groups.has(it.name)) groups.set(it.name, { name: it.name, num: null, steps: [] });
      const g = groups.get(it.name);
      g.steps.push(it);
      if (g.num === null && typeof it.num === 'number') g.num = it.num;
    }
    for (const g of groups.values()) {
      const steps = g.steps.filter(visible);
      if (!steps.length) continue;
      const open = steps.filter((s) => !s.finished);
      cards.push({
        key: `${cat}:${g.name}`,
        cat,
        title: g.name,
        num: g.num,
        sub: open[0]?.phase || '',
        open,
        total: steps.length,
        done: steps.length - open.length,
        href: `#/g/${type === 'Goal' ? 'goal' : 'project'}/${encodeURIComponent(g.name)}`,
        group: { type, name: g.name },
      });
    }
  }

  // Planner Log: one card per category, and one per course for homework.
  const buckets = new Map();
  for (const t of items.tasks) {
    if (t.finished || !visible(t)) continue;
    const cat = categoryOf(t);
    if (!want(cat)) continue;
    const name = cat === 'homework' ? (splitCourse(t.item).course || 'Other') : CAT_LABEL[cat];
    const key = `${cat}:${name}`;
    if (!buckets.has(key)) buckets.set(key, { key, cat, name, open: [] });
    buckets.get(key).open.push(t);
  }
  for (const b of buckets.values()) {
    b.open.sort(byDue);
    cards.push({
      key: b.key,
      cat: b.cat,
      title: b.name,
      num: null,
      sub: b.cat === 'homework' ? 'Homework' : '',
      open: b.open,
      total: b.open.length,
      done: 0,
      href: `#/c/${b.cat}/${encodeURIComponent(b.name)}`,
      preset: { source: CAT_SOURCE[b.cat], prefix: b.cat === 'homework' && b.name !== 'Other' ? `${b.name} ` : '' },
    });
  }

  // Category order first; homework courses by their next due date.
  const rank = (c) => CAT_ORDER.indexOf(c.cat);
  const nextDue = (c) => c.open[0]?.due ?? Infinity;
  cards.sort((a, b) => rank(a) - rank(b) || (a.cat === 'homework' ? nextDue(a) - nextDue(b) : 0));
  return cards;
}

// Open tasks (plus recently finished ones) behind one category card.
export function cardTasks(tasks, cat, name) {
  return tasks.filter((t) => {
    if (categoryOf(t) !== cat) return false;
    if (cat !== 'homework') return true;
    return (splitCourse(t.item).course || 'Other') === name;
  }).sort(byDue);
}

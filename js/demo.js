// In-memory backend with made-up sample data, for ?demo=1. It applies the same
// batchUpdate requests the real backend sends, so it exercises the same code.
import { TABS, PRIORITY, DAILY, ARCHIVED_ON, todaySerial } from './schema.js';
import { newTabRequests } from './sheets.js';

const T = todaySerial();

const PROJECT_HEADER = ['#', 'Project or goal', 'Type', 'Phase', 'Task', 'Flag', 'Done', 'Details', 'Device', 'Done on', 'ID', 'Who'];
const TASK_HEADER = ['Date Added', 'Item', 'Source', 'Due', 'Done', 'Skip', 'Notes', 'Device', 'Done on', 'ID', 'Who'];

// Who's next on a few demo rows (blank means me).
const WHO = { 'P-dm06af': 'Claude', 'P-dm08ah': 'Review', 'P-dm13am': 'Waiting', 'T-dm05be': 'Claude', 'T-dm11bk': 'Waiting' };

function p(num, name, type, phase, task, flag, done, details, device, doneOn, id) {
  return [num, name, type, phase, task, flag, done, details, device, doneOn ?? '', id, WHO[id] || ''];
}

const PROJECT_ROWS = [
  p('', 'Learn conversational Spanish', 'Goal', '', 'Finish the first 20 lessons', '', false, '', '', null, 'P-dm01aa'),
  p('', 'Learn conversational Spanish', 'Goal', '', 'Watch one show with Spanish subtitles', '', false, '', '', null, 'P-dm02ab'),
  p(1, 'Robot arm controller', 'Project', '[1] Planning', 'Write the README with goals and parts list', '', true, '', 'Computer', T - 2, 'P-dm03ac'),
  p(1, 'Robot arm controller', 'Project', '[2] Hardware', 'Model the base plate in CAD', 'IMPORTANT', false, 'Use the 3 mm aluminium sheet dimensions from the parts list.', 'Desktop', null, 'P-dm04ad'),
  p(1, 'Robot arm controller', 'Project', '[2] Hardware', 'Order the servo motors', '', false, '', '', null, 'P-dm05ae'),
  p(1, 'Robot arm controller', 'Project', '[3] Firmware', 'Set up the PlatformIO project', '', false, 'pio project init --board uno', 'Computer', null, 'P-dm06af'),
  p(1, 'Robot arm controller', 'Project', '[3] Firmware', 'Write the inverse kinematics function', 'CRITICAL', false, '', 'Computer', null, 'P-dm07ag'),
  p(2, 'Budget tracker', 'Project', '', 'Add a monthly summary chart', '', false, '', 'Computer', null, 'P-dm08ah'),
  p(2, 'Budget tracker', 'Project', '', 'Decide which categories to merge', '', false, '', '', null, 'P-dm09ai'),
  p(2, 'Budget tracker', 'Project', '', 'Import last year of bank exports', '', true, '', 'Computer', T - 120, 'P-dm10aj'),
  p('', 'Run a half marathon', 'Goal', 'Base building', 'Run 3 times a week for a month', '', false, '', '', null, 'P-dm11ak'),
  p('', 'Run a half marathon', 'Goal', 'Base building', 'Buy new running shoes', '', true, '', '', T, 'P-dm12al'),
  p('', 'Run a half marathon', 'Goal', 'Race', 'Sign up for the spring race', '', false, '', '', null, 'P-dm13am'),
  p(3, 'Portfolio website', 'Project', '', 'Publish the site', '', true, '', 'Computer', T - 3, 'P-dm14an'),
  p(3, 'Portfolio website', 'Project', '', 'Fix the mobile navbar', 'MOBILE', true, '', 'Computer', T - 1, 'P-dm15ao'),
];

function t(added, item, source, due, done, skip, notes, device, doneOn, id) {
  return [added, item, source, due ?? '', done, skip, notes, device, doneOn ?? '', id, WHO[id] || ''];
}

const TASK_ROWS = [
  t(T - 3, 'Physics problem set 7', 'Canvas', T - 1, false, false, 'Hard copy, due at 5 PM', '', null, 'T-dm01ba'),
  t(T - 3, 'Calculus quiz 4', 'Canvas', T, false, false, '', 'Computer', null, 'T-dm02bb'),
  t(T - 2, 'Reading: chapter 9', 'Canvas', T + 1, false, false, '', '', null, 'T-dm03bc'),
  t(T - 2, 'Lab report: tensile test', 'Canvas', T + 5, false, false, 'Use the template from week 3', 'Computer', null, 'T-dm04bd'),
  t(T - 1, 'Reply to the club advisor about the meeting time', 'Email follow-up', '', false, false, 'No reply since last week', '', null, 'T-dm05be'),
  t(T - 1, 'Follow up with the recruiter', 'Email follow-up', '', false, true, 'No reply in 3 weeks', '', T - 1, 'T-dm06bf'),
  t(T - 4, 'Pick up groceries', 'Task', T - 2, true, false, '', '', T - 2, 'T-dm07bg'),
  t(T - 1, 'Set up the backup script on the desktop', 'Task', '', false, false, '', 'Desktop', null, 'T-dm08bh'),
  t(T, 'Book a dentist appointment', 'Task', T + 7, false, false, '', '', null, 'T-dm09bi'),
  t(T - 1, 'Text the youth leaders about Sunday', 'Calling', T + 1, false, false, '', '', null, 'T-dm11bk'),
  t(T - 100, 'Renew library card', 'Task', T - 95, true, false, '', '', T - 95, 'T-dm10bj'),
];

// Old-style mixed ranking, as the tab looked before projects and goals were
// numbered separately. Portfolio website is finished, so it isn't ranked.
const PRIORITY_ROWS = [
  [1, 'Run a half marathon', 'Race is in April', 'Goal'],
  [2, 'Robot arm controller', '', 'Project'],
  [3, 'Learn conversational Spanish', '', 'Goal'],
  [4, 'Budget tracker', 'Nice to have', 'Project'],
];

const HABIT_ROWS = [
  ['Read the scriptures', 'Yes / No', true, 'H-dm01ha'],
  ['Swore', 'No / A little / A lot / Excessively', true, 'H-dm02hb'],
  ['Hours of sleep', 'Number', true, 'H-dm03hc'],
  ['Practiced guitar', 'Yes / No', false, 'H-dm04hd'],
];

export class DemoBackend {
  constructor() {
    this.title = 'Claude Hub (demo)';
    this.grids = {
      0: [PROJECT_HEADER, ...PROJECT_ROWS.map((r) => [...r])],
      1: [TASK_HEADER, ...TASK_ROWS.map((r) => [...r])],
      2: [[...PROJECT_HEADER, ARCHIVED_ON]],
      3: [[...TASK_HEADER, ARCHIVED_ON]],
      4: [['Priority', 'Project or goal', 'Notes', 'Type'], ...PRIORITY_ROWS.map((r) => [...r])],
      // Habits exist; Habit Log, Journal and Today Plan get created on first save.
      5: [['Habit', 'Answers', 'Active', 'ID'], ...HABIT_ROWS.map((r) => [...r])],
    };
    this.ids = { [TABS.projects.title]: 0, [TABS.tasks.title]: 1, [TABS.projects.archive]: 2, [TABS.tasks.archive]: 3, [PRIORITY.title]: 4, [DAILY.habits.title]: 5 };
    this.log = [];
  }

  async delay() { await new Promise((r) => setTimeout(r, 120)); }

  tab(sheetId) {
    const grid = this.grids[sheetId];
    return { sheetId, header: [...grid[0]], rows: grid.slice(1).map((r) => [...r]) };
  }

  async load() {
    await this.delay();
    return {
      title: this.title,
      tabs: { projects: this.tab(0), tasks: this.tab(1) },
      archives: {
        projects: { sheetId: 2, header: [...this.grids[2][0]] },
        tasks: { sheetId: 3, header: [...this.grids[3][0]] },
      },
      priority: this.tab(4),
      daily: Object.fromEntries(Object.keys(DAILY).map((k) => [k, this.dailyTab(k)])),
    };
  }

  dailyTab(key) {
    const id = this.ids[DAILY[key].title];
    return id === undefined ? null : this.tab(id);
  }

  async getDaily(key) {
    await this.delay();
    return this.dailyTab(key);
  }

  async createDaily(key) {
    const sheetId = Math.max(...Object.keys(this.grids).map(Number)) + 1;
    await this.batchUpdate(newTabRequests(sheetId, DAILY[key]));
  }

  async getPriority() {
    await this.delay();
    return this.tab(4);
  }

  async getTab(key) {
    await this.delay();
    return this.tab(this.ids[TABS[key].title]);
  }

  async batchUpdate(requests) {
    await this.delay();
    // Validate everything first so a bad batch changes nothing, like the real API.
    const snapshot = JSON.stringify(this.grids);
    const ids = { ...this.ids };
    try {
      for (const r of requests) this.apply(r);
    } catch (e) {
      this.grids = JSON.parse(snapshot);
      this.ids = ids;
      throw e;
    }
    this.log.push(requests);
    return { replies: requests.map(() => ({})) };
  }

  apply(r) {
    const [type] = Object.keys(r);
    const body = r[type];
    if (type === 'insertDimension') {
      const g = this.grid(body.range.sheetId);
      if (body.range.dimension !== 'ROWS') throw new Error('demo: only ROWS');
      const n = body.range.endIndex - body.range.startIndex;
      if (body.range.startIndex > g.length + 1000) throw new Error('demo: insert out of range');
      while (g.length < body.range.startIndex) g.push([]);
      g.splice(body.range.startIndex, 0, ...Array.from({ length: n }, () => []));
    } else if (type === 'deleteDimension') {
      const g = this.grid(body.range.sheetId);
      if (body.range.startIndex < 1) throw new Error('demo: refusing to delete the header');
      g.splice(body.range.startIndex, body.range.endIndex - body.range.startIndex);
    } else if (type === 'addSheet') {
      const { sheetId, title } = body.properties;
      if (this.grids[sheetId] || this.ids[title] !== undefined) throw new Error('demo: sheet already exists');
      this.grids[sheetId] = [];
      this.ids[title] = sheetId;
    } else if (type === 'updateCells') {
      if (!body.start) throw new Error('demo: updateCells needs start');
      if (!/^userEnteredValue(,|$)/.test(body.fields)) throw new Error('demo: unexpected fields ' + body.fields);
      const g = this.grid(body.start.sheetId);
      body.rows.forEach((row, i) => {
        const ri = body.start.rowIndex + i;
        while (g.length <= ri) g.push([]);
        (row.values || []).forEach((cell, j) => {
          const ci = body.start.columnIndex + j;
          while (g[ri].length <= ci) g[ri].push('');
          g[ri][ci] = cellValue(cell);
        });
      });
    } else if (type === 'appendCells') {
      const g = this.grid(body.sheetId);
      let last = g.length - 1;
      while (last > 0 && g[last].every((v) => v === '' || v === undefined)) last--;
      g.splice(last + 1, 0, ...body.rows.map((row) => (row.values || []).map(cellValue)));
    } else if (type === 'setDataValidation' || type === 'repeatCell') {
      this.grid(body.range.sheetId);
    } else {
      throw new Error('demo: unsupported request ' + type);
    }
  }

  grid(sheetId) {
    const g = this.grids[sheetId];
    if (!g) throw new Error('demo: no sheet ' + sheetId);
    return g;
  }
}

function cellValue(cell) {
  const v = cell && cell.userEnteredValue;
  if (!v) return '';
  if ('boolValue' in v) return v.boolValue;
  if ('numberValue' in v) return v.numberValue;
  if ('stringValue' in v) return v.stringValue;
  if ('formulaValue' in v) throw new Error('demo: formulas are not written by this app');
  return '';
}

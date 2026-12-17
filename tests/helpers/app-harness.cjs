const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const NOW = Date.parse('2026-11-05T12:00:00+09:00');
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [NOW])); }
  static now() { return NOW; }
}
const clone = value => value == null ? value : structuredClone(value);

// Deliberately has no network primitives, real Firebase SDK, or credentials.
function context(extra = {}) {
  const sandbox = vm.createContext({ Date: FixedDate, Intl, console, ...extra }, {
    codeGeneration: { strings: false, wasm: false },
  });
  if(!extra.YoshiWeeklyDaily)vm.runInContext(read('weekly-daily.js'), sandbox, { filename: 'weekly-daily.js', timeout: 1000 });
  vm.runInContext(read('practice-xp.js'), sandbox, { filename: 'practice-xp.js', timeout: 1000 });
  vm.runInContext(read('learning-xp.js'), sandbox, { filename: 'learning-xp.js', timeout: 1000 });
  vm.runInContext(read('answer-variants.js'), sandbox, { filename: 'answer-variants.js', timeout: 1000 });
  return sandbox;
}

function accountHarness({ records = {}, teacher = false, loggedIn = true, now = NOW } = {}) {
  const uid = 'student_test_001';
  const events = new EventTarget();
  const windowEvents = new EventTarget();
  const timers = new Map();
  let timerId = 0;
  const data = {
    studentProfiles: { [uid]: { classNumber: 1, studentNumber: 1, name: '架空の生徒' } },
    learningRecords: { [uid]: clone(records) },
    teacherUids: { [uid]: teacher },
  };
  const writes = [];
  const lookup = key => key.split('/').reduce((v, k) => v?.[k], data) ?? null;
  const snapshot = value => ({ val: () => clone(value), exists: () => value != null });
  const write = (key, value) => {
    const parts = key.split('/');
    let parent = data;
    for (const part of parts.slice(0, -1)) parent = parent[part] ??= {};
    parent[parts.at(-1)] = clone(value);
    writes.push(key);
  };
  const user = { uid, emailVerified: true, getIdTokenResult: async () => ({ signInProvider: 'google.com' }) };
  const sandbox = context({
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    window: windowEvents, document: events, Event,
    setTimeout(fn, delay) { timers.set(++timerId, { fn, due: now + delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    initializeApp: () => ({}), getApps: () => [], getApp: () => ({}),
    getAuth: () => ({ currentUser: loggedIn ? user : null }), getDatabase: () => ({}),
    GoogleAuthProvider: class { setCustomParameters() {} },
    browserLocalPersistence: 'local', setPersistence: async () => {},
    signInWithPopup: async () => {}, signInWithRedirect: async () => {},
    getRedirectResult: async () => null, signOut: async () => {},
    onAuthStateChanged: (_auth, callback) => callback(loggedIn ? user : null),
    ref: (_db, key) => key,
    get: async key => snapshot(lookup(key)),
    set: async (key, value) => write(key, value),
    push: () => { throw Error('Unexpected push in this test'); },
    remove: async key => {
      const parts = key.split('/');
      const parent = parts.slice(0, -1).reduce((v, k) => v?.[k], data);
      if (parent) delete parent[parts.at(-1)];
    },
    runTransaction: async (key, update) => {
      const value = update(clone(lookup(key)));
      if (value === undefined) return { committed: false, snapshot: snapshot(lookup(key)) };
      write(key, value);
      return { committed: true, snapshot: snapshot(value) };
    },
  });
  vm.runInContext(read('learning-xp.js'), sandbox, { filename: 'learning-xp.js', timeout: 1000 });
  const source = read('account.js');
  const imports = source.match(/^import .*;\r?$/gm) || [];
  assert.equal(imports.length, 5, 'Review harness if Firebase imports change');
  vm.runInContext(source.replace(/^import .*;\r?$/gm, ''), sandbox, { filename: 'account.js', timeout: 1000 });
  return { api: sandbox.window.YoshiAccount, sandbox, uid, data, writes,
    advanceTo(timestamp, { runTimers = true } = {}) {
      now = timestamp;
      if (runTimers) for (const [id, timer] of [...timers]) {
        if (timer.due > now) continue;
        timers.delete(id);
        timer.fn();
      }
    },
    evaluate: code => vm.runInContext(code, sandbox, { timeout: 1000 }) };
}

// Minimal DOM double: tests exercise application control flow, not browser layout.
function element() {
  const classes = new Set();
  return {
    textContent: '', innerHTML: '', disabled: false, hidden: false, value: '',
    style: {}, dataset: {}, children: [],
    classList: {
      add: (...xs) => xs.forEach(x => classes.add(x)),
      remove: (...xs) => xs.forEach(x => classes.delete(x)),
      contains: x => classes.has(x),
      toggle(x, force) { const on = force ?? !classes.has(x); on ? classes.add(x) : classes.delete(x); return on; },
    },
    append(...xs) { this.children.push(...xs); },
    replaceChildren(...xs) { this.children = xs; },
    before() {}, after() {}, remove() {}, focus() {}, scrollIntoView() {},
    setAttribute() {}, addEventListener() {}, querySelectorAll() { return []; },
  };
}

function dailyHarness(options) {
  const account = accountHarness(options);
  const elements = new Map();
  const getElement = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  const listeners = new Map();
  const pendingFetches = [];
  const sandbox = context({
    window: { YoshiAccount: account.api, location: {}, confirm: () => false,
      addEventListener: (name, callback) => listeners.set(name, callback) },
    crypto:{randomUUID:()=> 'daily-test'},
    document: { getElementById: getElement, createElement: element, addEventListener() {},
      createTextNode: text => ({ textContent: text }), querySelectorAll: () => [] },
    history: { pushState() {}, replaceState() {}, go() {}, length: 1 },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    AbortSignal,
    fetch: url => {
      // Only allow the local fixtures requested by the actual Daily script.
      assert.match(url, /^\.\/(vocabulary|ronpyo_vocab|lessons|ronpyo_text|studio-content|material-seasons)\.json$/);
      const filename = url.slice(2);
      const response = Promise.resolve({ ok: true, json: async () => {
        const groups = options?.dailySources?.[filename] ?? JSON.parse(read(filename));
        // Put fixture content into eligible lessons for existing game/XP tests.
        // Eligibility tests opt into the production catalog and source IDs.
        if(filename==='material-seasons.json')return options?.dailySources?.[filename]??{...groups,current:2};
        if(filename==='studio-content.json')return options?.useProductionDailyCatalog?groups:[];
        return options?.useProductionDailyCatalog ? groups : groups.map(group=>({
          ...group, id: group.subject==='論表'?'17':'900',
        }));
      } });
      pendingFetches.push(response);
      return response;
    },
  });
  vm.runInContext(read('studio-functions/material-lessons.js'), sandbox);
  vm.runInContext(read('studio-functions/ronpyo-format.js'), sandbox);
  vm.runInContext(read('lesson-seasons.js'), sandbox, { filename: 'lesson-seasons.js' });
  vm.runInContext(read('studio-practice.js'), sandbox, { filename: 'studio-practice.js' });
  if (!options?.useProductionDailyCatalog) {
    vm.runInContext(`const lessonSeasons = YoshiLessonSeasons;
      globalThis.YoshiLessonSeasons = {
        ready: lessonSeasons.ready, get dailySeason(){return lessonSeasons.dailySeason;},
        partsInSeason: (subject, season, id, part) => subject === '英C'
          ? season === 2 && id === '900'
          : lessonSeasons.partsInSeason(subject, season, id, part),
      };`, sandbox);
  }
  vm.runInContext(read('practice-exit.js'), sandbox, { filename: 'practice-exit.js' });
  const scripts = [...read('daily.html').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  const matches = scripts.filter(([, , code]) => code.includes('const dailyXP='));
  assert.equal(matches.length, 1, 'Daily application script must be identified unambiguously');
  vm.runInContext(matches[0][2], sandbox, { filename: 'daily.html:inline', timeout: 1000 });
  return { ...account, sandbox, elements, listeners,
    evaluate: code => vm.runInContext(code, sandbox, { timeout: 1000 }),
    async ready() {
      await Promise.all(pendingFetches);
      await this.evaluate('load()');
      await this.evaluate('refreshDaily()');
      this.evaluate("chooseSubject('ec')");
    },
  };
}

function functionFromLine(file, name, bindings = {}) {
  const lines = read(file).split(/\r?\n/);
  const starts = lines.flatMap((line, i) => line.startsWith(`function ${name}(`) ? [i] : []);
  assert.equal(starts.length, 1, `Review extraction of ${name}`);
  const start = starts[0];
  // Support both legacy single-line functions and a top-level function whose
  // closing brace is on its own unindented line. Never evaluate adjacent code.
  const end = lines[start].endsWith('}') ? start : lines.findIndex((line, i) => i > start && line === '}');
  assert.ok(end >= start, `Missing closing brace for ${name}`);
  return vm.runInContext(`(${lines.slice(start, end + 1).join('\n')})`, context(bindings), { filename: file, timeout: 1000 });
}

module.exports = { accountHarness, dailyHarness, functionFromLine, context, read, NOW };

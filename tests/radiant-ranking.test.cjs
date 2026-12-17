const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { context, read, accountHarness } = require('./helpers/app-harness.cjs');

function node() {
  const classes = new Set();
  return { children: [], textContent: '', value: '', disabled: false,
    style: { setProperty() {} }, classList: {
      add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x),
      toggle(x, force) { const on = force ?? !classes.has(x); on ? classes.add(x) : classes.delete(x); },
    },
    append(...items) { for (const item of items) { item.parent = this; this.children.push(item); } },
    replaceChildren(...items) { this.children = []; this.append(...items); },
    replaceWith(item) { const p = this.parent; p.children[p.children.indexOf(this)] = item; item.parent = p; },
    setAttribute() {},
  };
}
function harness({ count = 3, grade = null, extra = {} } = {}) {
  const elements = new Map();
  const $ = id => { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); };
  const board = {}, grades = {};
  for (let i = 0; i < count; i++) {
    board['s' + i] = { name: 'Student ' + String(i).padStart(2, '0'), classNumber: 1,
      seasonId: 'current', seasonXP: 12000 + count - i, totalXP: 50000 };
    if (grade) grades['s' + i] = grade;
  }
  Object.assign(board, extra);
  const api = { user: { uid: 's0' }, getSeason: () => ({ id: 'current', label: 'SEASON 1', start: '2026-04-01', end: '2026-11-27' }),
    profile: async () => ({ classNumber: 1 }), syncXP: async () => {}, records: async () => [],
    getSeasons: () => [], leaderboard: async () => board, grades: async () => grades,
    grade: async () => grades[api.user.uid] || null,
    setGrade: async value => { grades[api.user.uid] = value; },
  };
  const events = new EventTarget();
  const sandbox = context({ window: {}, document: {
    getElementById: $, createElement: node, addEventListener: events.addEventListener.bind(events),
  }, alert() {} });
  const evaluate = code => vm.runInContext(code, sandbox, { timeout: 1000 });
  evaluate(read('yoshi-ranks-v14.js'));
  const scripts = [...read('ranking.html').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
  const app = scripts.filter(([, code]) => code.includes('let leaderboardRows='));
  assert.equal(app.length, 1);
  evaluate(app[0][1]);
  sandbox.window.YoshiAccount = api;
  return { $, api, board, grades, evaluate, events, sandbox };
}

for (const count of [1, 2, 3, 9, 10, 11]) {
  test(`${count} masters: up to ten become radiant immediately, without a minimum headcount`, async () => {
    const h = harness({ count });
    for (let i = 0; i < count; i++) {
      h.api.user.uid = 's' + i;
      await h.evaluate('refresh()');
      assert.equal(h.$('rankTitle').textContent, i < 10 ? 'レディアント' : 'マスター');
      assert.equal(h.$('radiantRows').children.length, Math.min(count, 10));
    }
  });
}
test('season XP and deterministic tie ordering are preserved without grade filtering', async () => {
  const h = harness({ count: 1, grade: null });
  h.board.old = { name: 'Old', seasonId: 'past', seasonXP: 99999, totalXP: 99999 };
  await h.evaluate('refresh()');
  assert.equal(h.$('rankTitle').textContent, 'レディアント');
  assert.equal(h.$('radiantRows').children.length, 1);
  h.board.s0.seasonXP = 11999;
  await h.evaluate('refresh()');
  assert.equal(h.$('rankTitle').textContent, 'ダイヤモンド Ⅰ');
  h.board.s0.seasonXP = 12000;
  for (let i = 1; i <= 10; i++) {
    h.board['s' + i] = { name: 'A' + i, seasonId: 'current', seasonXP: 12000, classNumber: 2 };
    h.grades['s' + i] = 2;
  }
  await h.evaluate('refresh()');
  assert.equal(h.$('rankTitle').textContent, 'マスター');
  assert.equal(h.$('radiantRows').children.length, 10);
});
test('unregistered students become radiant without reading or writing grades', async () => {
  const h = harness({ grade: null });
  for (const method of ['grade','grades','setGrade']) h.api[method] = () => { throw Error('Grade API must not be used'); };
  await h.evaluate('refresh()');
  assert.equal(h.$('rankTitle').textContent, 'レディアント');
  assert.equal(h.$('radiantRows').children.length, 3);
  assert.match(h.$('rankXP').textContent, /全体 1位/);
  assert.doesNotMatch(read('ranking.html'), /gradeSetup|studentGrade|学年/);
});
test('class and season\/total display filters never change the global season rank', async () => {
  const h = harness({ count: 1 });
  for (let i = 0; i < 10; i++) h.board['other' + i] = { name: 'Other ' + i, classNumber: 2,
    seasonId: 'current', seasonXP: 20000, weeklyXP: 0, totalXP: 20000 };
  await h.evaluate('refresh()');
  assert.equal(h.$('rankTitle').textContent, 'マスター');
  for (const tab of ['rankAll','rankTotal','rankClass','rankSeason']) {
    h.$(tab).onclick();
    assert.equal(h.$('rankTitle').textContent, 'マスター');
    assert.match(h.$('rankXP').textContent, /全体 11位/);
  }
});
test('signed-out and missing-profile visitors see the existing login/profile guidance', async () => {
  const h = harness();
  h.api.user = null;
  await h.evaluate('refresh()');
  assert.match(h.$('authMessage').textContent, /ログイン/);
  h.api.user = { uid: 's0' }; h.api.profile = async () => null;
  await h.evaluate('refresh()');
  assert.match(h.$('authMessage').textContent, /プロフィール/);
});
test('existing grade API writes only the signed-in student grade, not XP or records', async () => {
  const h = accountHarness();
  // Let the independent login lastAccess write finish before measuring this API.
  await new Promise(resolve => setImmediate(resolve));
  h.writes.length = 0;
  await h.api.setGrade(2);
  assert.equal(await h.api.grade(), 2);
  assert.deepEqual(h.writes, ['studentGrades/' + h.uid]);
});

async function rankSurface(file,board,uid='s0',seasonClock) {
  const elements=new Map(),callbacks=[],events=new EventTarget();
  const $=id=>{if(!elements.has(id)){const el=node();el.prepend=(...xs)=>el.children.unshift(...xs);el.add=o=>el.append(o);elements.set(id,el);}return elements.get(id);};
  const window={addEventListener(){}};
  const api={user:{uid},getSeason:seasonClock?.getSeason||(()=>({id:'current'})),leaderboard:async()=>board,
    profile:async()=>({name:'Student',classNumber:1,studentNumber:1}),records:async()=>[],syncXP:async()=>{},
    grade(){throw Error('must not read grade')},grades(){throw Error('must not read grades')}};
  const sandbox=context({window,document:{getElementById:$,createElement:node,addEventListener:events.addEventListener.bind(events)},
    setTimeout:fn=>callbacks.push(fn),fetch:async()=>({ok:true,json:async()=>[]}),Option:class {constructor(text,value){this.textContent=text;this.value=value;}}});
  const evaluate=code=>vm.runInContext(code,sandbox,{timeout:1000});
  evaluate(read('yoshi-ranks-v14.js'));
  const scripts=[...read(file).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  if(file==='index.html'){
    window.YoshiAccount=api;
    evaluate(scripts.find(([,attrs])=>attrs.includes('yoshi-v13-home-rank-script'))[2]);
    callbacks[0](); // The home timer starts the leaderboard request without returning its promise.
    await new Promise(resolve=>setImmediate(resolve));
    const rank = $('questProgress').children[0].children[2];
    return seasonClock ? { rank, events } : rank.textContent;
  }
  evaluate(scripts.find(([, ,code])=>code.includes('let leaderboardRows='))[2]);
  window.YoshiAccount=api;await evaluate('refresh()');
  const rank = $('mySeasonRank');
  return seasonClock ? { rank, events } : rank.textContent;
}
for(const count of [2,3,11])test(`all three screens agree with ${count} masters and no grade registration`,async()=>{
  const h=harness({count});
  for(const i of [0,count-1]){
    h.api.user.uid='s'+i;await h.evaluate('refresh()');
    const expected=i<10?'レディアント':'マスター';
    assert.equal(h.$('rankTitle').textContent,expected);
    for(const file of ['index.html','mypage.html'])assert.equal(await rankSurface(file,h.board,'s'+i),expected,file);
  }
});

test('rank buttons separate radiant, master and every diamond division using global season positions', async () => {
  const extra = {};
  for (const [id, xp] of [['d3',7000],['d2',8667],['d1',10334],['low',6999]]) {
    extra[id] = {name:id,classNumber:2,seasonId:'current',seasonXP:xp,totalXP:999999};
  }
  extra.old = {name:'past diamond',seasonId:'past',seasonXP:11000};
  const h=harness({count:12,extra});
  await h.evaluate('refresh()');
  assert.equal(h.$('radiantRows').children.length,10);
  const names=()=>h.$('radiantRows').children.map(row=>row.children[1].children[0].textContent);
  const badges=()=>h.$('radiantRows').children.map(row=>row.children[1].children[1].textContent);
  h.$('showMaster').onclick();
  assert.deepEqual(names(),['Student 10','Student 11']);
  assert.deepEqual(badges(),['マスター','マスター']);
  assert.equal(h.$('showMaster').classList.contains('active'),true);
  assert.equal(h.$('showRadiant').classList.contains('active'),false);
  assert.equal(h.$('rankTitle').textContent,'レディアント');
  h.$('showDiamond').onclick();
  assert.deepEqual(names(),['d1','d2','d3']);
  assert.deepEqual(badges(),['ダイヤモンド Ⅰ','ダイヤモンド Ⅱ','ダイヤモンド Ⅲ']);
  for(const id of ['rankAll','rankTotal','rankClass'])h.$(id).onclick();
  assert.deepEqual(names(),['d1','d2','d3']);
  h.$('showRadiant').onclick();
  assert.equal(h.$('radiantRows').children.length,10);
  assert.ok(badges().every(name=>name==='レディアント'));
});

test('empty rank groups show guidance and selecting a rank does not fetch or write data', async () => {
  const h=harness({count:1});
  await h.evaluate('refresh()');
  for(const key of ['leaderboard','syncXP','records','profile'])h.api[key]=()=>{throw Error('Rank buttons must only change display');};
  for(const id of ['showMaster','showDiamond']){
    h.$(id).onclick();
    assert.equal(h.$('radiantRows').children.length,0);
    assert.equal(h.$('radiantRows').textContent,'現在このランクのプレイヤーはいません。');
  }
  h.$('showRadiant').onclick();
  assert.equal(h.$('radiantRows').children.length,1);
});

test('open Ranking, Home and My Page switch at midnight with stale rows and reveal SEASON 1 history', async () => {
  const boundary = Date.parse('2026-11-28T00:00:00+09:00');
  const clock = accountHarness({ now: boundary - 1000, loggedIn: false });
  const h = harness({ count: 0, extra: {
    s0: { name: 'Same name', classNumber: 1, seasonId: '2026-S3', seasonXP: 13000, totalXP: 15000 },
    s1: { name: 'Same name', classNumber: 1, seasonId: '2026-S3', seasonXP: 13000, totalXP: 16000 },
  } });
  h.sandbox.Date = clock.sandbox.Date;
  h.api.getSeason = clock.api.getSeason;
  h.api.getSeasons = clock.api.getSeasons;
  h.api.records = async () => [{ mode: 'textTyping', total: 1, right: 1,
    createdAt: boundary - 1, xpPolicyV2: true }];
  await h.evaluate('refresh()');
  h.$('rankAll').onclick();
  h.$('rankSeason').onclick();
  assert.equal(h.$('rankTitle').textContent, 'レディアント');
  assert.equal(h.$('radiantRows').children.length, 2);
  assert.match(h.$('rankXP').textContent, /全体 1位/);
  assert.doesNotMatch(h.$('seasonHistory').children[0].children[1].children[0].textContent, /^SEASON 1/);
  const peers = () => h.sandbox.window.YoshiRanks.standings(h.board, clock.api.getSeason());
  const ranks = await Promise.all(['index.html', 'mypage.html'].map(file => rankSurface(file, h.board, 's0', clock.api)));
  for (const { rank } of ranks) assert.equal(rank.textContent, 'レディアント');
  h.api.syncXP = async () => assert.fail('rollover must not write to the leaderboard');
  clock.sandbox.document.addEventListener('yoshi-season-change', () => {
    for (const eventTarget of [h.events, ...ranks.map(({ events }) => events)]) {
      eventTarget.dispatchEvent(new Event('yoshi-season-change'));
    }
  });
  clock.advanceTo(boundary);
  assert.equal(h.$('seasonName').textContent, 'SEASON 2');
  assert.equal(h.$('rankTitle').textContent, 'ブロンズ Ⅲ');
  assert.match(h.$('rankXP').textContent, /^0 シーズンXP · 全体 1位$/);
  assert.equal(h.$('radiantRows').children.length, 0);
  for (const { rank } of ranks) assert.equal(rank.textContent, 'ブロンズ Ⅲ');
  const [, history] = h.$('seasonHistory').children[0].children;
  assert.match(history.children[0].textContent, /^SEASON 1 · ブロンズ/);
  assert.equal(history.children[1].textContent, '10 XP ／ 2026/11/27終了');
  assert.deepEqual(Array.from(peers(), r => [r.id, r.seasonXP]), [['s0', 0], ['s1', 0]]);
  h.board.s1.seasonId = '2026-S4';
  h.board.s1.seasonXP = 1;
  clock.advanceTo(boundary + 1000);
  assert.deepEqual(Array.from(peers(), r => [r.id, r.seasonXP]), [['s1', 1], ['s0', 0]]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.$('authNotice').classList.contains('hidden'), true);
});

test('SEASON 2 defaults to current-season earnings even with larger weekly and lifetime totals', async () => {
  const h=harness({count:0,extra:{
    s0:{name:'Current',classNumber:1,seasonId:'2026-S4',seasonXP:40,weeklyXP:100,totalXP:50},
    peer:{name:'Prior',classNumber:1,seasonId:'2026-S3',seasonXP:9000,weeklyXP:999,totalXP:9999},
  }});
  h.api.getSeason=()=>({id:'2026-S4',label:'SEASON 2',start:'2026-11-28T00:00:00+09:00',end:'2027-02-25T23:59:59+09:00'});
  await h.evaluate('refresh()');
  const first=()=>h.$('podium').children[1];
  const score=()=>first().children.at(-1).textContent;
  assert.match(h.$('rankLabel').textContent,/SEASON 2 獲得XP/);
  assert.match(first().children[1].textContent,/Current/);
  assert.equal(score(),'40 XP');
  assert.equal(h.$('podium').children[0].children.at(-1).textContent,'0 XP');
  h.$('rankAll').onclick();
  assert.equal(score(),'40 XP');
  h.$('rankTotal').onclick();
  assert.match(first().children[1].textContent,/Prior/);
  assert.equal(score(),'9,999 XP');
  h.$('rankSeason').onclick();
  assert.equal(score(),'40 XP');
});

test('weekly ranking reuses the sync ISO key, excludes stale or missing values and distinguishes 0 XP',async()=>{
  const before=Date.parse('2027-01-03T23:59:59+09:00'), after=before+1000;
  const sync=accountHarness({now:before});
  const saved=await sync.api.syncXP();
  assert.equal(saved.weekKey,'2026-W53');
  assert.equal(sync.api.getWeekKey(before),saved.weekKey);
  assert.equal(sync.api.getWeekKey(after),'2027-W01');
  const h=harness({count:4});
  h.api.getWeekKey=sync.api.getWeekKey;
  let now=before;
  h.sandbox.Date=class extends Date {static now(){return now;}};
  Object.assign(h.board.s0,{weekKey:saved.weekKey,weeklyXP:0,updatedAt:before});
  Object.assign(h.board.s1,{weekKey:saved.weekKey,weeklyXP:42,updatedAt:before});
  Object.assign(h.board.s2,{weekKey:saved.weekKey,weeklyXP:100,updatedAt:before-7*86400000});
  Object.assign(h.board.s3,{weekKey:saved.weekKey,updatedAt:before});
  await h.evaluate('refresh(false)');
  assert.equal(h.evaluate('rankPeriod'),'season');
  h.$('rankWeek').onclick();
  assert.match(h.$('rankLabel').textContent,/週間XP ／ 1人/);
  assert.match(h.$('myRank').textContent,/0 XP/);
  assert.match(h.$('podium').children[0].children[1].textContent,/Student 01/);
  now=after;
  h.evaluate('render()');
  assert.match(h.$('rankLabel').textContent,/週間XP ／ 0人/);
  assert.match(h.$('myRank').textContent,/確認できません/);
  h.$('rankTotal').onclick();
  assert.match(h.$('rankLabel').textContent,/累計XP ／ 4人/);
});

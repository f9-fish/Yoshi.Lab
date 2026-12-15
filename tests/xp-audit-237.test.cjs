const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {accountHarness, context, functionFromLine, read} = require('./helpers/app-harness.cjs');
const {period, rankCandidates} = require('../scripts/season-achievements.cjs');

const now = Date.parse('2026-12-10T12:00:00+09:00');
const sessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const row = (extra = {}) => ({
  subject:'英C', lesson:'8', part:'2', mode:'text', xpMode:'textTyping',
  xpPolicyV2:true, right:2, total:3, completedSet:false, createdAt:now, ...extra,
});
const teacherXP = functionFromLine('teacher.html', 'xpFromRecords');
const historyXP = functionFromLine('ranking.html', 'historicalSeasonXP', {
  recordXP:functionFromLine('ranking.html', 'recordXP'),
});
const byId = rows => Object.fromEntries(rows.map((record, index) => [`record${index}`, record]));

async function checkTotals(rows, expected) {
  const h = accountHarness({now, records:byId(rows)});
  const xp = await h.api.syncXP();
  assert.equal(xp.totalXP, expected);
  assert.equal(xp.seasonXP, expected);
  assert.equal(teacherXP(rows), expected);
  assert.equal(historyXP(rows, h.api.getSeasons().find(s => s.id === xp.seasonId)), expected);
  return xp;
}

for (const [name, mode, xpMode, subject, expected] of [
  ['英C 本文チェック', 'text', 'text', '英C', 0],
  ['論表 本文チェック', 'text', 'text', '論表', 0],
  ['英C 本文タイピング', 'text', 'textTyping', '英C', 20],
  ['論表 本文タイピング・テキスト問題復習', 'text', 'textTyping', '論表', 20],
  ['英C 本文並べ替え', 'text', 'textReorder', '英C', 10],
  ...['英C','論表'].flatMap(subject => [
    [subject+' 単語4択','vocab','vocab',subject,2],
    [subject+' 単語入力','vocab','vocabTyping',subject,14],
  ]),
]) {
  test(`XP監査 基本倍率と途中終了 ${name}`, async () => {
    const h=accountHarness({now});
    for (const [i,right] of [2,0].entries()) {
      const entry=row({mode,xpMode,subject,right});
      delete entry.createdAt;
      const options={sessionId:sessionId.slice(0,-1)+i,expectedUid:h.uid,ordinary:xpMode!=='textReorder'};
      await h.api.save(entry,options);
      await h.api.save(entry,options);
    }
    const records=await h.api.records();
    assert.equal(records.length,2);
    assert.equal((await h.api.syncXP()).totalXP,expected);
    await checkTotals(records,expected);
  });
}

test('XP監査 旧履歴を含む4回目・5回目・満点・別形式', async () => {
  const rows = Array.from({length:7}, (_, i) => row({
    mode:'vocab', xpMode:'vocab', createdAt:now+i,
    xpPolicyV2:i>1, repeatPolicyV2:i>1, right:i===5?3:2, completedSet:i===4||i===5,
  }));
  rows.push(row({mode:'vocab', xpMode:'vocabTyping', right:2, createdAt:now+8}));
  const result=await checkTotals(rows, 25);
  assert.equal(result.weeklyXP,25);
});

for (const [stage, rates] of Object.entries({
  STAGE0:{choice:1,spelling:3,reorder:10},
  STAGE1:{choice:3,spelling:6,reorder:10},
  STAGE2:{choice:3,spelling:6,reorder:10},
  STAGE3:{choice:5,spelling:8,reorder:10},
})) {
  for (const [wordbookMode, rate] of Object.entries(rates)) {
    test(`XP監査 単語帳 ${stage} ${wordbookMode}の保存・6回目・再試行`, async () => {
      const h = accountHarness({now});
      const payload = {stage,units:['Unit1'],wordbookMode,right:2,total:3,completedSet:false};
      for (let i=0;i<6;i++) await h.api.saveWordbookResult({...payload,sessionId:sessionId.slice(0,-1)+i});
      await h.api.saveWordbookResult({...payload,sessionId:sessionId.slice(0,-1)+'0'});
      const rows = await h.api.records();
      assert.equal(rows.length,6);
      assert.equal((await h.api.syncXP()).totalXP,rate*12);
      await checkTotals(rows,rate*12);
    });
  }
}

test('XP監査 英検V3両級と旧版2種を実際の保存APIから集計', async () => {
  const h = accountHarness({now});
  for (const [i, grade, flags] of [
    [0,'準2級',{xpPolicyV3:true}],[1,'2級',{xpPolicyV3:true}],
    [2,'準2級',{xpPolicyV2:true}],[3,'2級',{xpPolicyV2:true}],
    [4,'準2級',{xpPolicyV2:false}],[5,'2級',{xpPolicyV2:false}],
  ]) {
    await h.api.saveEikenResult({sessionId:sessionId.slice(0,-1)+i,grade,
      right:2,total:3,completedSet:false,...flags});
  }
  assert.equal((await h.api.syncXP()).totalXP,78);
  await checkTotals(await h.api.records(),78);
});

test('再現 XP-A 複数端末で遅い集計が新しい累計・週間・シーズン値を上書き', async () => {
  const h = accountHarness({now,records:{first:row()}});
  const write = h.sandbox.set;
  let entered, release;
  const enteredWrite = new Promise(resolve => { entered=resolve; });
  const delayWrite = new Promise(resolve => { release=resolve; });
  h.sandbox.set = async (key, record) => {
    if (key===`leaderboard/${h.uid}` && record.totalXP===20) {
      entered();await delayWrite;
    }
    return write(key,record);
  };
  const slow=h.api.syncXP();
  await enteredWrite;
  h.data.learningRecords[h.uid].second=row({xpMode:'vocabTyping',mode:'vocab'});
  const fast=await h.api.syncXP();
  assert.deepEqual([fast.totalXP,fast.weeklyXP,fast.seasonXP],[34,34,34]);
  release();await slow;
  const published=(await h.api.leaderboard())[h.uid];
  assert.deepEqual([published.totalXP,published.weeklyXP,published.seasonXP],[20,20,20]);
  assert.equal(teacherXP(await h.api.records()),34);
});

test('再現 XP-B Daily同一枠の同時完了では最後の書き込みが先着の得点を置換', async () => {
  const h = accountHarness({now});
  const slot=await h.api.startDailyAttempt({dailyDate:'2026-12-10',dailySubject:'ec',attemptNumber:1});
  const write=h.sandbox.set;
  let entered,release;
  const enteredWrite=new Promise(resolve=>{entered=resolve;});
  const delayWrite=new Promise(resolve=>{release=resolve;});
  h.sandbox.set=async (key,record)=>{
    if(key.endsWith('/'+slot)&&record.right===9){entered();await delayWrite;}
    return write(key,record);
  };
  const delayed=h.api.finishDailyAttempt(slot,{right:9,dailyScoreXP:385,dailyDeltaXP:385});
  await enteredWrite;
  assert.equal((await h.api.finishDailyAttempt(slot,{right:10,dailyScoreXP:500,dailyDeltaXP:500})).saved,true);
  release();
  assert.equal((await delayed).saved,true);
  assert.equal((await h.api.records()).length,1);
  assert.equal((await h.api.syncXP()).totalXP,385);
});

test('XP-C回帰 英C 8/2の公開済み単語・熟語は両形式で通常の保存対象', () => {
  const legacy=JSON.parse(read('vocabulary.json'));
  const published=JSON.parse(read('studio-content.json'));
  const studioContext=context();
  vm.runInContext(read('studio-practice.js'),studioContext);
  const studioGroups=studioContext.YoshiStudioPractice.collect(published);
  const part2=studioGroups.filter(g=>g.subject==='英C'&&String(g.id)==='8'&&String(g.name)==='2').flatMap(g=>g.words);
  assert.ok(part2.length>0);
  assert.ok(!legacy.some(g=>g.subject==='英C'&&String(g.id)==='8'&&String(g.name)==='2'));
  for(const selectedStudyMode of ['vocab','vocabTyping']){
    const calls=[], nodes=new Map();
    const $=id=>{if(!nodes.has(id))nodes.set(id,{value:'',classList:{add(){},remove(){}},replaceChildren(){}});return nodes.get(id);};
    const vmContext=context({
      subject:'英C',selectedLessonId:'8',selectedStudyMode,studioPractice:false,studioGroups,vocabularyGroups:legacy,
      YoshiPracticeParts:require('../practice-parts.js'),logicReviewMode:'ronpyoReview',
      unit:null,groups:[],selectedVocabulary:null,regularVocabulary:null,additionalVocabulary:null,
      $,studioWordGroups:()=>studioGroups.filter(g=>g.words.length),normalizedPart:String,show(){},
      selectVocabularySource(){vmContext.selectedVocabulary=vmContext.regularVocabulary;},document:{body:{classList:{remove(){}}}},
      lessonLabel:String,partLabel:String,vocabIdentity:{},vocabSessionRunning:true,vocabIndex:0,vocabAnswered:true,vocabDeck:part2,vocabCorrect:1,vocabBestStreak:1,
      window:{},stopVocabSpeech(){},activeTimer:{stop:()=>1},saveSoloRecord:(...args)=>calls.push(args),
    });
    const code=read('index.html');
    const choose=code.slice(code.indexOf('function chooseMode('),code.indexOf('function selectVocabularySource('));
    const finish=code.slice(code.indexOf('function finishVocabularySession('),code.indexOf('// English pronunciation dictionary:'));
    vm.runInContext(`const studioVocabularySelected=()=>$('vocabSource').value==='studio';${choose}${finish}`,vmContext);
    vm.runInContext("chooseMode('2');finishVocabularySession();",vmContext);
    assert.equal($('vocabSource').value,'regular');
    assert.equal(calls.length,1);
    assert.equal(calls[0][6],true);
    assert.equal(calls[0][1],1);
  }
});

test('再現 XP-D 本文の終了画面が今回分ではなく並行セッション込みの差分を表示', async () => {
  const code=read('index.html');
  const displays=[];
  const s=context({
    window:{YoshiAccount:{user:{uid:'fixture'},save:async()=>{},leaderboard:async()=>({fixture:{totalXP:100}}),
      syncXP:async()=>({totalXP:127})}},
    subject:'英C',selectedLessonId:'8',selectedStudyMode:'textTyping',unit:{name:'2'},
    normalizedPart:String,awaitSoloExitWrite:work=>work,yoshiLevel:()=>({level:1}),
    refreshPracticeAttemptCount(){},showXPCelebration:xp=>displays.push(xp),
  });
  vm.runInContext(code.slice(code.indexOf('let pendingSoloExit='),code.indexOf('const streakMilestones=')),s);
  assert.equal(await vm.runInContext("saveSoloRecord('text',1,1,1,10,true)",s),27);
  assert.deepEqual(displays,[27]);
  await checkTotals([row({right:1,total:1})],10);
});

test('再現 XP-E 締切後に完了したDailyが過去ランキングに入り、確定集計からは除外される', () => {
  const season=period('2026-S3');
  const records=[row({
    dailyV1:true,dailyCompleted:true,dailySubject:'ec',dailyDate:'2026-11-27',
    dailyDeltaXP:500,dailyScoreXP:500,right:10,total:10,mode:'daily',xpMode:'daily',
    createdAt:season.cutoff-1,finishedAt:season.cutoff,
  })];
  assert.equal(historyXP(records,{start:new Date(season.start).toISOString(),end:new Date(season.cutoff-1).toISOString()}),500);
  const results=rankCandidates({
    studentProfiles:{fixture:{name:'架空',classNumber:1,studentNumber:1}},
    learningRecords:{fixture:byId(records)},
  },season);
  assert.equal(results[0].seasonXp,0);
});

test('XP監査 週間ボーナスは同日2科目を1日にまとめ3・5・7日で累積', async () => {
  const h=accountHarness({now:Date.parse('2026-12-13T23:59:59+09:00')});
  const totals=[];
  for (let day=7;day<=13;day++) {
    h.advanceTo(Date.parse(`2026-12-${String(day).padStart(2,'0')}T12:00:00+09:00`),{runTimers:false});
    for (const dailySubject of ['ec','rp']) {
      const dailyDate=`2026-12-${String(day).padStart(2,'0')}`;
      const slot=await h.api.startDailyAttempt({dailyDate,dailySubject,attemptNumber:1});
      await h.api.finishDailyAttempt(slot,{right:10,dailyScoreXP:500,dailyDeltaXP:500});
    }
    totals.push((await h.api.syncXP()).weeklyXP-1000*(day-6));
  }
  assert.deepEqual(totals,[0,0,100,100,300,300,800]);
  h.advanceTo(Date.parse('2026-12-14T00:00:00+09:00'),{runTimers:false});
  const next=await h.api.syncXP();
  assert.equal(next.weeklyXP,0);
  assert.equal(next.totalXP,7800);
  assert.equal(next.seasonXP,7800);
});

test('XP-F回帰 個人プラクティスの途中終了でHistory APIを利用できる', () => {
  const source=read('index.html');
  const declaration=source.split('\n').find(line=>line.startsWith('let groups='));
  assert.ok(declaration);
  let inserted=0;
  const browserHistory={state:null,replaceState(){},pushState(){inserted++;}};
  const window={history:browserHistory,addEventListener(){}};
  const sandbox=context({
    window,history:browserHistory,document:{addEventListener(){}},crypto:{randomUUID:()=>sessionId},
  });
  vm.runInContext(read('practice-exit.js'),sandbox);
  vm.runInContext(declaration,sandbox);
  const guard=window.YoshiPracticeExit.register({snapshot:()=>({total:1,right:1,xp:10,canSave:true})});
  assert.doesNotThrow(()=>guard.arm());
  assert.equal(inserted,1);
});

test('再現 XP-G 同じ科目・単元の旧Part表記が混在すると5回目の判定キーが分かれる', async () => {
  const previous=Array.from({length:4},(_,i)=>row({
    mode:'vocab',xpMode:'vocab',part:'Part 2',createdAt:now-4+i,
  }));
  const newPartial=row({mode:'vocab',xpMode:'vocab',repeatPolicyV2:true});
  await checkTotals([...previous,newPartial],10);
  await checkTotals([...previous.map(r=>({...r,part:'2'})),newPartial],8);
});

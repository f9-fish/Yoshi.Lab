const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accountHarness,functionFromLine}=require('./helpers/app-harness.cjs');

test('only new four-choice attempts require a perfect completed set from attempt five',async()=>{
 const h=accountHarness();
 const runs=[
  ['vocab',true,[1,1,1,1,0,0,2]],
  ['vocabTyping',false,[7,7,7,7,7,7,14]],
  ['textTyping',false,[10,10,10,10,10,10,20]],
  ['textReorder',false,[5,5,5,5,5,5,10]],
  ['vocab',false,[1,1,1,1,1,0,2]],
 ];
 let combined=0;
 for(const [index,[xpMode,newVocab,expected]] of runs.entries()){
  const mode=xpMode.startsWith('vocab')?'vocab':'text';
  for(const [attempt,xp] of expected.entries()){
   const record={subject:'英C',lesson:String(index+1),part:'1',mode,xpMode,xpPolicyV2:true,
    ...(newVocab?{repeatPolicyV2:true}:index===4?{repeatPolicyV1:true}:{}),
    right:attempt===6?2:1,total:attempt===5?1:2,completedSet:attempt!==5};
   const id='01234567-0123-4123-8123-0123456789'+index+attempt;
   if(xpMode==='textReorder')await h.api.save(record,{sessionId:id});
   else {
    h.sandbox.push=path=>path+"/"+id;
    await h.api.save(record);
   }
   combined+=xp;
   assert.equal((await h.api.syncXP()).totalXP,combined,`${xpMode} attempt ${attempt+1}`);
  }
 }
 const rows=await h.api.records();
 assert.equal(functionFromLine('teacher.html','xpFromRecords')(rows),combined);
 const history=functionFromLine('ranking.html','historicalSeasonXP',{recordXP:functionFromLine('ranking.html','recordXP')});
 assert.equal(history(rows,h.api.getSeason()),combined);
});

test('four-choice attempts before the season boundary still count toward attempt five',async()=>{
 const base={subject:'英C',lesson:'1',part:'1',mode:'vocab',xpMode:'vocab',xpPolicyV2:true,right:1,total:2,completedSet:true};
 const applyAt=Date.parse('2026-11-28T00:00:00+09:00');
 const rows=[...Array.from({length:4},(_,i)=>({...base,repeatPolicyV1:true,createdAt:applyAt-10000+i})),
  {...base,repeatPolicyV2:true,createdAt:applyAt+1000}];
 const h=accountHarness({now:applyAt+1000,records:Object.fromEntries(rows.map((row,i)=>['row'+i,row]))});
 const totals=await h.api.syncXP();
 assert.equal(totals.totalXP,4);
 assert.equal(totals.seasonXP,0);
});

test('Lesson 8 Part 2 vocabulary saves and syncs both modes without reinterpreting past records',async()=>{
 const when=Date.parse('2026-12-04T00:00:00+09:00');
 const {collect}=require('../studio-practice.js');
 const published=collect(require('../studio-content.json')).find(row=>row.subject==='英C'&&row.id==='8'&&row.name==='2');
 assert.equal(published.words.length,19);
 const legacy={subject:'英C',lesson:'8',part:'1',mode:'vocab',right:2,total:2,createdAt:when-1000};
 const h=accountHarness({now:when,records:{legacy}});
 h.sandbox.push=(()=>{let id=0;return path=>path+'/run'+(++id);})();
 const choice={subject:'英C',lesson:'8',part:'2',mode:'vocab',xpMode:'vocab',xpPolicyV2:true,repeatPolicyV2:true};
 let total=2;
 const scenarios=[
  [2,3,false,2],[3,3,false,3],[1,2,false,1],[18,19,true,18],
  [18,19,true,0],[18,18,false,0],[19,19,true,19],
 ];
 for(const [right,questions,completedSet,xp] of scenarios){
  await h.api.save({...choice,right,total:questions,completedSet});
  total+=xp;
  const synced=await h.api.syncXP();
  assert.equal(synced.totalXP,total);
  assert.equal(synced.seasonXP,total);
  assert.equal((await h.api.leaderboard())[h.api.user.uid].seasonXP,total);
 }
 await h.api.save({...choice,xpMode:'vocabTyping',repeatPolicyV2:false,right:2,total:2,completedSet:false});
 total+=14;
 assert.equal((await h.api.syncXP()).totalXP,total);
 const history=await h.api.records();
 assert.equal(history.filter(row=>row.lesson==='8'&&row.part==='2'&&row.mode==='vocab').length,8);
 assert.deepEqual(history.find(row=>row.part==='1'),legacy);
});

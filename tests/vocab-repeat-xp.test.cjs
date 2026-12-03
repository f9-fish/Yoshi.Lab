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

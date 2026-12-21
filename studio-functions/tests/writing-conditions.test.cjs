'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const f=require('../ronpyo-format.js');
const core=require('../studio-core.cjs');
const writing=require('../../writing-training.js');
const {collect}=require('../../studio-practice.js');
const ctx={YoshiRonpyoFormat:f};
ctx.window=ctx;
vm.runInNewContext(fs.readFileSync(require.resolve('../../ronpyo-practice.js'),'utf8'),ctx);
const model={
 question:'彼は自信を失ったので、夢を諦めた。',
 answer:'Having lost his confidence, he gave up his dream.',
 translation:'先に起きたことに完了形の分詞構文を使います。',
 conditions:{requiredExpressions:['Having lost','give up'],grammar:'完了形の分詞構文',opening:'Having lost',
  acceptedAnswers:['Having lost his confidence, he gave up his dreams.']},
};
test('teacher and student count contractions and hyphenated compounds identically',()=>{
 assert.equal(f.wordCount("  I’m  a well-known twenty‑one-year-old. "),4);
 assert.equal(f.wordCount(model.answer),9);
 assert.equal(f.wordCount('  . '),0);
 assert.equal(f.writingKey('We live in the US.' )===f.writingKey('We live in the us.'),false);
});
test('writing constraints survive a Sheets answer round trip and require consistent alternatives',()=>{
 const item=structuredClone(model);
 core.prepareComposition(item,true);
 assert.equal(item.conditions.wordCount,9);
 assert.deepEqual(core.readSheetQuestion('composition',item.question,core.sheetAnswer(item),item.translation),item);
 assert.throws(()=>core.readSheetQuestion('composition','問','I run.\n【解答条件】{','訳'),/解答条件/);
 for(const conditions of [{wordCount:8},{requiredExpressions:['go out']},{opening:'Since'},
   {grammar:'過去完了'},{acceptedAnswers:['He gave up.']},{acceptedAnswers:['Having lost his confidence, he took up his dream.']}]){
  assert.throws(()=>f.writingConditions({...item,conditions:{...item.conditions,...conditions}}));
 }
 assert.throws(()=>f.writingConditions({...item,question:item.question+'（8語で）'}),/語数/);
 assert.throws(()=>f.writingConditions({...item,answer:item.answer.replace('lost','lose'),
  conditions:{grammar:item.conditions.grammar}}),/文法/);
 assert.equal(f.writingConditions({question:'I ( ) / ( ).',answer:'get / up',conditions:{}}).wordCount,2);
});
test('English Communication uses only published registered answers, including inflected requirements',()=>{
 const q={...model,studioQuestionId:'test-1',conditions:f.writingConditions(model)};
 const group={subject:'英C',id:'99',name:'2',publishedAt:'2026-11-01',questions:{composition:[q]}};
 assert.deepEqual(collect([{...group,publishedAt:null}]),[]);
 const [item]=writing.questions(collect([group])[0].writing);
 assert.equal(item.id,'test-1');
 for(const answer of ['having   lost his confidence, he gave up his dream!',...q.conditions.acceptedAnswers])
  assert.equal(writing.judge(item,answer).status,'correct');
 for(const change of ['gives up','gave back','never pursued','up gave']){
  const answer=q.answer.replace('gave up',change);
  assert.equal(f.wordCount(answer),9);
  assert.notEqual(writing.judge(item,answer).status,'correct');
 }
});
test('all five old Lesson 19 translations have distinct targeted choices, in shuffled positions',()=>{
 const source=require('../../studio-content.json').find(g=>g.subject==='論表'&&g.id==='19');
 const rows=source.questions.composition.filter(q=>f.isTranslation('composition',q));
 assert.equal(rows.length,5);
 for(const row of rows){
  const a=ctx.YoshiRonpyoPractice.translationChoices(row,()=>0);
  const b=ctx.YoshiRonpyoPractice.translationChoices(row,()=>0.99);
  assert.equal(a.length,3);
  assert.equal(new Set(a).size,3);
  assert.equal(b[0],row.answer);
  assert.notEqual(a[0],b[0]);
  assert.equal(a.filter(option=>rows.some(r=>r.answer===option)).length,1);
 }
 const q={question:'I run.',answer:'私は走る。',translation:'現在形',conditions:{distractors:['私は走った。','私は走らない。']}};
 const c=f.writingConditions(q);
 assert.deepEqual(Array.from(ctx.YoshiRonpyoPractice.translationChoices(q,()=>0.99)),[q.answer,...c.distractors]);
 assert.throws(()=>f.writingConditions({...q,conditions:{distractors:['私は走る','私は走らない。']}}),/誤訳/);
});

test('sheet re-publication compares conditions and preserves IDs and unrelated content',()=>{
 const {plan}=require('../sheet-republish.cjs');
 const batch='55555555-5555-4555-8555-555555555555',id=batch+':composition:1';
 const q={...model,conditions:f.writingConditions(model),studioQuestionId:id};
 const slot={subject:'論表',id:'19',name:'1'};
 const content=[{...slot,questions:Object.fromEntries(core.TYPES.map(t=>[t,t==='composition'?[q]:[]]))}];
 const row=['1',batch,id,'論表','19','1','composition',q.question,core.sheetAnswer(q),q.translation,'公開済','true','','','','','studio-content.json'];
 const run=()=>plan(content,slot,batch,[row]);
 assert.equal(run().changes.length,0);
 row[8]=core.sheetAnswer({...q,conditions:{...q.conditions,acceptedAnswers:[]}});
 const result=run();
 assert.equal(result.changes.length,1);
 const updated=result.next[0].questions.composition[0];
 assert.equal(updated.studioQuestionId,id);
 assert.deepEqual(updated.conditions.acceptedAnswers,[]);
 assert.equal(q.conditions.acceptedAnswers.length,1);
 row[8]='He ran away.';
 assert.throws(run,/指定語数/);
});

'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const practice=require('../studio-practice.js');
const writing=require('../writing-training.js');
const {additions,mergeQuestions,normalizedKey}=require('../studio-functions/studio-core.cjs');
const {prepareBatch}=require('../studio-functions/question-master.cjs');

const item=(question,answer='意味')=>({question,answer,translation:'説明'});
const questions={
 vocabulary:[item('coast')],idiom:[item('due to')],cloze:[item('It was (cold).','寒かった。')],
 qa:[item('Was it cold?','Yes, it was.')],discussion:[item('How do you feel?','I feel cold.')],trueFalse:[],
};
const published={subject:'英C',id:'Lesson 8',name:'Part 1',publishedAt:'2026-11-27T00:00:00Z',questions};

test('published formats map to existing practice and do not mix drafts, subjects or parts',()=>{
 const other={...published,subject:'論表',name:'2'};
 const [group,alternate]=practice.collect([
  {...published,publishedAt:undefined},published,{...published,id:'8',name:'1'},other,
 ]);
 assert.equal(group.id,'8');
 assert.equal(group.name,'1');
 assert.deepEqual(group.words,[{word:'coast',meaning:'意味',hint:'説明'},{word:'due to',meaning:'意味',hint:'説明'}]);
 assert.deepEqual(group.cards,[['It was (cold).','寒かった。\n説明']]);
 assert.equal(alternate.subject,'論表');
 assert.equal(alternate.name,'2');
 const [closed,open]=writing.questions(group.qa);
 assert.equal(writing.judge(closed,'YES, it was!').status,'correct');
 assert.equal(writing.judge(closed,'No, it was not.').status,'review');
 assert.equal(writing.judge(open,open.modelAnswer).status,'self-check');
 assert.equal(writing.judge(open,'I have a different opinion.').status,'self-check');
 assert.equal(writing.record(open,'A reason.',writing.judge(open,'A reason.'),[]).xp,0);
});

test('original passage is immutable and separate from the five reviewable question kinds',()=>{
 const body={batchId:'751fc4af-84a0-48b0-9981-79e998adf540',subject:'英C',lesson:'8',part:'1',count:1,
  source:'  Original passage.\r\n  Exact layout.  ',questions};
 const batch=prepareBatch(body,'teacher','2026-11-27T00:00:00Z');
 assert.equal(batch.rows.length,5);
 assert.ok(batch.rows.every(row=>row[10]==='要確認'&&row[7]!==body.source));
 assert.equal(batch.sourceRow[6],'source');
 assert.equal(batch.sourceRow[7],body.source);
 assert.notEqual(prepareBatch({...body,source:body.source.trim()},'teacher',batch.rows[0][12]).fingerprint,batch.fingerprint);
});

test('publication appends only new normalized prompts in the same slot',()=>{
 const existing={...published,questions:{...questions,vocabulary:[item('DUE TO','元の意味')],idiom:[]}};
 const incoming={...questions,idiom:[item(' due  to ','別の意味'),item('in spite of')]};
 const delta=additions(existing,incoming);
 assert.deepEqual(delta.idiom,[item('in spite of')]);
 assert.deepEqual(delta.qa,[]);
 assert.deepEqual(mergeQuestions(existing,delta).vocabulary,[item('DUE TO','元の意味'),item('coast')]);
 assert.equal(normalizedKey(published),normalizedKey({subject:'英C',lesson:'8',part:'1'}));
 assert.notEqual(normalizedKey(published),normalizedKey({subject:'論表',lesson:'8',part:'1'}));
});

test('Logic questions round-trip through the existing G:J draft fields and reject wrong blank counts',()=>{
 const logic={
  wordForm:[item('Kaito is the boy ( ) in the front row. [sit]','sitting')],
  cloze:[item('The movie was ( ), but I was ( ) with the ending.','exciting / disappointed')],
  reorder:[item('This notebook (paper, is, recycled, made of).','This notebook is made of recycled paper.')],
  composition:[item('イタリア製のバッグは一般に高価です。\nBags ( ) are generally expensive.','made in Italy'),
   item('アオイは雨の中走り続けた。','Aoi kept running in the rain.')],
 };
 const body={batchId:'751fc4af-84a0-48b0-9981-79e998adf540',subject:'論表',lesson:'8',part:'2',count:1,source:'参考問題',questions:{...Object.fromEntries(Object.keys(questions).map(type=>[type,[]])),...logic}};
 const batch=prepareBatch(body,'teacher','2026-11-27T00:00:00Z');
 assert.equal(batch.rows.length,5);
 assert.deepEqual(batch.rows.find(row=>row[6]==='wordForm').slice(6,11),['wordForm',logic.wordForm[0].question,'sitting','説明','要確認']);
 assert.throws(()=>prepareBatch({...body,subject:'英C'},'teacher','now'),/論表専用/);
 assert.throws(()=>prepareBatch({...body,questions:{...body.questions,cloze:[{...logic.cloze[0],answer:'exciting'}]}},'teacher','now'),/空欄の数/);
});

test('the existing Logic text catalog keeps IDs, and alternate blank groupings survive conversion',()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const ctx={YoshiRonpyoFormat:require('../studio-functions/ronpyo-format.js')};ctx.window=ctx;
 vm.runInNewContext(fs.readFileSync(require.resolve('../ronpyo-practice.js'),'utf8'),ctx);
 const api=ctx.YoshiRonpyoPractice,legacy=require('../ronpyo_text.json');
 const converted=api.integrate([],legacy);
 assert.equal(converted.unclassified.length,0);
 for(const group of legacy){
  const slot=converted.groups.find(g=>g.id===group.id&&g.name===group.name);
  assert.equal(Object.values(slot.questions).flat().length,group.cards.length);
 }
 const alternate=converted.groups.flatMap(g=>g.questions.cloze||[]).find(q=>q.question.includes('Tom ( ) ( ) ( ) the window'));
 assert.deepEqual(JSON.parse(JSON.stringify(alternate.legacyForms.map(form=>form.answers))),[[['denied','having','broken']],[['denied','breaking']]]);
 const real=converted.groups.flatMap(g=>g.questions.cloze||[]).find(q=>q.question.includes('plastic ( ) ( ) ( )'));
 assert.equal(api.prompt(real,'cloze').split('（　　　）').length-1,4);
 assert.deepEqual(JSON.parse(JSON.stringify(real.legacyForms[0].answers)),[['Reducing','waste','is','necessary']]);
 for(const slot of converted.groups)for(const q of slot.questions.cloze||[]){
  for(const form of q.legacyForms)for(const row of form.answers){
   assert.equal(ctx.YoshiRonpyoFormat.blankCount(form.template),row.length);
  }
 }
 const [grouped]=api.integrate([],[{subject:'論表',id:'8',name:'1',cards:[['We (went)(out) （in spite of） the rain.','雨にもかかわらず外出した。']]}]).groups;
 assert.deepEqual(JSON.parse(JSON.stringify(grouped.questions.cloze[0].legacyForms[0].answers)),[['went','out','in spite of']]);
 const known=converted.groups.find(g=>g.id.startsWith('12 '));
 const sameSlot={...published,subject:'論表',id:'12',questions:{composition:[known.questions.composition[0]]}};
 const merged=api.integrate(api.groups([sameSlot,{...sameSlot,name:'2',publishedAt:null}]),legacy);
 assert.equal(merged.groups.find(g=>g.id===known.id).questions.composition.length,known.questions.composition.length);
 assert.equal(merged.groups.some(g=>g.id==='12'||g.name==='2'),false);
});

test('Logic review interleaves formats, skips empty categories and grades an identical duplicate only once',()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const ctx={YoshiRonpyoFormat:require('../studio-functions/ronpyo-format.js')};ctx.window=ctx;
 vm.runInNewContext(fs.readFileSync(require.resolve('../ronpyo-practice.js'),'utf8'),ctx);
 const question={question:'( ) to school.',answer:'went',translation:'学校に行った。'};
 const next={...question,question:'( ) home.'};
 const composition={question:'家に帰った。',answer:'I went home.',translation:'過去形'};
 const mixed=ctx.YoshiRonpyoPractice.mixedQuestions({wordForm:[question,next],cloze:[question],reorder:[],composition:[composition]});
 assert.equal(mixed.map(row=>row.type).join(','),'wordForm,composition,wordForm');
 assert.equal(mixed[1].question,composition);
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execute,plan}=require('../sheet-republish.cjs');
const {prepareBatch}=require('../question-master.cjs');

const batchId='12345678-1234-4234-8234-123456789abc';
const otherBatch='a2345678-1234-4234-8234-123456789abc';
const id=batchId+':qa:1';
const sha='a'.repeat(40),newSha='b'.repeat(40),commit='c'.repeat(40),parent='d'.repeat(40);
const slot={subject:'英C',lesson:'8',part:'2'};
const empty={vocabulary:[],cloze:[],qa:[],trueFalse:[],discussion:[]};
const old={question:'Did Mina read the book?',answer:'Yes, she did.',translation:'ミナは本を読みましたか。'};
const edit={question:'Did Mina read the novel?',answer:'Yes, she did.',translation:'ミナは小説を読みましたか。'};
function runFixture(){
 const curated=prepareBatch({...slot,batchId,source:'Mina read the novel.',count:1,
  questions:{vocabulary:[],cloze:[],qa:[edit,{question:'Was Mina at home?',answer:'No, she was not.',translation:'ミナは家にいましたか。'}],
   trueFalse:[],discussion:[]}},'teacher','2026-12-04T00:00:00Z');
 const rows=curated.rows;
 rows[0][10]='公開済';rows[0][16]='studio-content.json';rows[0][17]='old-commit';
 rows[1][10]='承認済';
 const other={subject:'英C',id:'8',name:'1',questions:{...empty,qa:[{...old,studioQuestionId:otherBatch+':qa:1'}]}};
 const base=[other,{subject:'英C',id:'Lesson 8',name:'Part 2',publishedAt:'unchanged',
  questions:{...empty,qa:[{...old,studioQuestionId:id,label:'retain'}]}}];
 let current={sha,content:base},seenMessage,version=1,quota=0,writes=0,rejectFinish=false;
 const dependencies={
  branch:'main',file:'studio-content.json',
  currentContent:async ref=>ref===parent?{sha,content:base}:current,
  listTabs:async ids=>ids,
  readBatch:async()=>({rows:structuredClone(rows),version,async finish(ids,written){
   if(rejectFinish)throw Object.assign(Error('test write lost'),{status:502});
   assert.deepEqual(ids,[id]);rows[0][17]=written;version++;
  }}),
  quota:async()=>{quota++;},
  gh:async(method,body)=>{
   if(method==='GET')return seenMessage?[{sha:commit,commit:{message:seenMessage},parents:[{sha:parent}]}]:[];
   assert.equal(body.sha,sha);assert.equal(body.branch,'main');
   current={sha:newSha,content:JSON.parse(Buffer.from(body.content,'base64'))};
   seenMessage=body.message;writes++;return {commit:{sha:commit}};
  },
 };
 return {rows,base,dependencies,failFinish:value=>{rejectFinish=value;},counts:()=>({quota,writes}),
  current:()=>current,getVersion:()=>version};
}
async function preview(fixture){
 const draft=await execute({...slot,batchId},'preview',fixture.dependencies);
 return {draft,body:{...slot,batchId,version:draft.version,expectedSha:draft.sha,previewToken:draft.token}};
}
test('republish lists the target sheet and updates only approved existing IDs, with an idempotent retry',async()=>{
 const f=runFixture();
 assert.deepEqual(await execute(slot,'list',f.dependencies),{tabs:[batchId]});
 const {draft,body}=await preview(f);
 assert.deepEqual(draft.changes,[{id,type:'qa',rowNumber:2,before:old,after:edit}]);
 assert.deepEqual(f.counts(),{quota:0,writes:0});
 f.failFinish(true);
 await assert.rejects(execute(body,'apply',f.dependencies),/write lost/);
 assert.equal(f.getVersion(),1);
 f.failFinish(false);
 assert.deepEqual(await execute(body,'apply',f.dependencies),{commit,updated:1});
 assert.deepEqual(await execute(body,'apply',f.dependencies),{commit,updated:1});
 assert.deepEqual(f.counts(),{quota:1,writes:1});
 assert.deepEqual(f.current().content[0],f.base[0]);
 assert.deepEqual(f.current().content[1].questions.qa,[{...edit,studioQuestionId:id,label:'retain'}]);
 assert.equal(f.current().content[1].publishedAt,'unchanged');
 assert.equal((await preview(f)).draft.changes.length,0);
});

test('stale previews, deleted IDs, wrong types, unadopted rows, formulas and empty fields stop before writes',async()=>{
 for(const mutate of [
  f=>{f.rows[0][7]='Did Mina read another book?';},
  f=>{f.rows[0][2]=batchId+':qa:999';},
  f=>{f.rows[0][6]='discussion';},
  f=>{f.rows[0][10]='承認済';},
  f=>{f.rows[0][8]='=TEXT(1,"0")';},
  f=>{f.rows[0][8]='';},
  f=>{f.base[0].questions.qa[0].studioQuestionId=id;},
 ]){
  const f=runFixture(),{body}=await preview(f);
  mutate(f);
  await assert.rejects(execute(body,'apply',f.dependencies),error=>[400,409].includes(error.status));
  assert.deepEqual(f.counts(),{quota:0,writes:0});
 }
});

test('Logic word form follows its existing structured answer validation and keeps the stable ID',()=>{
 const slot={subject:'論表',lesson:'17',part:'1'};
 const logicalId=batchId+':wordForm:1';
 const before={question:'The boy ( ) there is Ken. [sit]',answer:'sitting',translation:'訳'};
 const after={...before,question:'The girl ( ) there is Mei. [sit]'};
 const prepared=prepareBatch({...slot,batchId,source:'Text',count:1,
  questions:{vocabulary:[],cloze:[],qa:[],trueFalse:[],discussion:[],wordForm:[after]}},'teacher','date');
 const row=prepared.rows[0];row[6]='語形変化';row[10]='公開済';row[16]='studio-content.json';
 const content=[{subject:'論表',id:'17',name:'1',questions:{...empty,wordForm:[{...before,studioQuestionId:logicalId}]}}];
 assert.deepEqual(plan(content,slot,batchId,[row]).next[0].questions.wordForm,[{...after,studioQuestionId:logicalId}]);
 row[8]='one / two';
 assert.throws(()=>plan(content,slot,batchId,[row]),error=>error.status===400);
});

test('all remaining supported formats can reflect a Japanese translation correction',()=>{
 for(const [type,question,answer] of [
  ['vocabulary','novel','小説'],['idiom','look up','調べる'],
  ['cloze','We (visited) the museum.','私たちは博物館を訪ねた。'],
  ['trueFalse','Mina visited the museum.','True'],
  ['discussion','What did she read?','She read a book.'],
  ['reorder','This is (new, a, book).','This is a new book.'],
  ['composition','ミナは本を読んだ。','Mina read a book.'],
 ]){
  const target={subject:['reorder','composition'].includes(type)?'論表':'英C',lesson:'8',part:'2'};
  const base={question,answer,translation:'旧訳'};
  const next={...base,translation:'新しい訳'};
  const batch=prepareBatch({...target,batchId,source:'Text',count:1,
   questions:{...empty,[type]:[next]}},'teacher','date');
  const row=batch.rows[0];row[10]='公開済';row[16]='studio-content.json';
  const content=[{subject:target.subject,id:'8',name:'2',questions:{...empty,[type]:[{...base,studioQuestionId:row[2]}]}}];
  assert.deepEqual(plan(content,target,batchId,[row]).next[0].questions[type],[{...next,studioQuestionId:row[2]}]);
 }
});

test('dual open answers occupy one row, and direct short-answer edits preserve the published ID',()=>{
 const dual={question:'Why did Mina accept the offer?',answer:'She accepted it because she respected him.',
  translation:'なぜミナは申し出を受け入れましたか。',shortAnswer:'Out of respect.'};
 const {rows}=prepareBatch({...slot,batchId,source:'Mina respected him.',count:1,
  questions:{...empty,discussion:[dual]}},'teacher','2026-12-04T00:00:00Z');
 assert.equal(rows.length,1);
 assert.equal(rows[0][8],'簡単 ver.：Out of respect.\n難しい ver.：She accepted it because she respected him.');
 const studioQuestionId=rows[0][2];
 rows[0][10]='公開済';rows[0][16]='studio-content.json';
 const content=[{subject:slot.subject,id:slot.lesson,name:slot.part,questions:{...empty,discussion:[{...dual,studioQuestionId}]}}];
 assert.deepEqual(plan(content,slot,batchId,rows).changes,[]);
 rows[0][8]=rows[0][8].replace('Out of respect.','To show respect.');
 const result=plan(content,slot,batchId,rows);
 assert.equal(result.changes.length,1);
 assert.equal(result.changes[0].before.shortAnswer,dual.shortAnswer);
 assert.deepEqual(result.next[0].questions.discussion,[{...dual,shortAnswer:'To show respect.',studioQuestionId}]);
 rows[0][8]='簡単 ver.：To show respect.';
 assert.throws(()=>plan(content,slot,batchId,rows),/難しい ver/);
});

test('missing direct-manual vocabulary does not block verified open Q&A changes across batches',async()=>{
 const f=runFixture();
 const slotContent=f.base[1];
 const missing={studioQuestionId:batchId+':inline:direct:existing',question:'visit',answer:'訪れる',translation:'動詞'};
 const missingIdiom={studioQuestionId:batchId+':inline:direct:existing-idiom',question:'visit at',answer:'訪問する',translation:'熟語'};
 slotContent.questions={...slotContent.questions,vocabulary:[missing],idiom:[missingIdiom]};
 const dual={question:'Why did Mina read the book?',answer:'She wanted to learn.',translation:'なぜ読みましたか。',shortAnswer:'To learn.'};
 const {rows:[open]}=prepareBatch({...slot,batchId,source:'Text',count:1,
  questions:{...empty,discussion:[dual]}},'teacher','date');
 open[6]=require('../studio-core.cjs').SHEET_TYPE_LABELS.discussion;open[10]='公開済';open[16]='studio-content.json';
 slotContent.questions.discussion=[{...dual,studioQuestionId:open[2],shortAnswer:'For practice.'}];
 const rows=[...f.rows,open];
 const result=plan(f.base,slot,batchId,rows);
 assert.deepEqual(result.warnings.map(warning=>[warning.reason,warning.id]),[
  ['missing',missing.studioQuestionId],['missing',missingIdiom.studioQuestionId],
 ]);
 assert.equal(result.changes[1].rowNumber,4);
 assert.equal(result.next[1].questions.discussion[0].shortAnswer,'To learn.');
 assert.deepEqual(result.next[1].questions.vocabulary,[missing]);
 assert.deepEqual(result.next[1].questions.idiom,[missingIdiom]);
 assert.deepEqual(result.next[0],f.base[0]);
 f.rows[1][10]='公開済';f.rows[1][16]='studio-content.json';
 assert.throws(()=>plan(f.base,slot,batchId,rows),/3行目.*対応する公開ID/);
});

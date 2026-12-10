const test=require('node:test');
const assert=require('node:assert/strict');
const {entries,decodeLesson,version}=require('../pair-studio-qa.js');

const question={question:'Did it rain?',answer:'Yes, it did.',translation:'雨が降りました。'};
const open={question:'What would you do?',answer:'I would stay home.',translation:'解答例の訳'};
const group={subject:'論表',id:'Lesson 2',name:'Part 3',publishedAt:'2026-11-29T00:00:00Z',questions:{qa:[question,question],discussion:[open]}};

test('published subject, lesson, part and type are independent; duplicated questions are skipped',()=>{
 const data=[group,{...group,subject:'英C',name:'Part 4',publishedAt:null}];
 const [both]=entries(data,'both');
 assert.deepEqual(decodeLesson(both.wireLesson),{subject:'論表',lesson:'2',studio:true});
 assert.deepEqual(decodeLesson('7'),{subject:'英C',lesson:'7'});
 assert.equal(both.name,'3');
 assert.deepEqual(both.rows.map(row=>row.question),[question.question,open.question]);
 assert.deepEqual(entries(data,'closed')[0].rows.map(row=>row.modelAnswer),[question.answer]);
 assert.deepEqual(entries(data,'open')[0].rows.map(row=>row.modelAnswer),[open.answer]);
});

test('a new or replaced publication changes the snapshot digest; withdrawal removes the deck',async()=>{
 const [original]=entries([group],'both');
 const [current]=entries([{...group,questions:{qa:[{...question,answer:'No, it did not.'}]}}],'both');
 assert.match(await version(original.rows),/^[a-f0-9]{64}$/);
 assert.notEqual(await version(original.rows),await version(current.rows));
 assert.deepEqual(entries([{...group,questions:{}}],'both'),[]);
 assert.deepEqual(entries({legacy:true},'both'),[]);
});

test('published open QA retains both answer variants for one pair question and self-check',()=>{
 const adapter=require('../studio-practice.js');
 const pair=require('../pair-studio-qa.js');
 const writing=require('../writing-training.js');
 const data=[{subject:'英C',id:'8',name:'2',publishedAt:'2026-12-08T00:00:00Z',questions:{
  discussion:[{question:'Why did she agree?',answer:'She agreed because she respected him.',shortAnswer:'Out of respect.',translation:'なぜ同意しましたか。'}],
  qa:[{question:'Did she agree?',answer:'Yes, she did.',translation:'同意しましたか。'}],
 }}];
 const rows=pair.entries(data,'both')[0].rows;
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0].acceptedAnswers,[]);
 assert.deepEqual(rows[1].acceptedAnswers,[]);
 assert.equal(rows[1].shortAnswer,'Out of respect.');
 assert.equal(rows[1].id,'studio-2');
 const [open]=writing.questions(adapter.collect(data)[0].qa).filter(row=>row.studioQa==='open');
 for(const answer of [open.modelAnswer,open.shortAnswer]){
  const result=writing.judge(open,answer);
  assert.equal(result.status,'self-check');
  assert.equal(result.registered,true);
  assert.equal(writing.record(open,answer,result,new Set(),null).xp,0);
 }
});

test('reviewed open Q&A suggestions preserve source identities, full answers and original feed version',async()=>{
 const pair=require('../pair-studio-qa.js');
 const legacy=require('../pair_text_qa.json');
 const published=require('../studio-content.json');
 const proposal=require('../pair-qa-simple.review.json');
 const original=entries(published,'open');
 const before=await version(original.flatMap(g=>g.rows));
 let matched=0;
 for(const group of original.filter(g=>g.subject==='英C')){
  const result=pair.simplify(group.rows,proposal,{source:'studio',lesson:group.id,part:group.name});
  for(const [i,row] of result.entries()){
   const source=group.rows[i];
   assert.equal(row.id,source.id);
   assert.equal(row.modelAnswer,source.modelAnswer);
   assert.equal(row.explanation,source.explanation);
   if(row!==source){assert.ok(row.shortAnswer);matched++;}
  }
 }
 for(const row of legacy.filter(q=>q.status==='公開')){
  const [simple]=pair.simplify([row],proposal,{...row,source:'legacy'});
  assert.equal(simple.id,row.id);
  assert.equal(simple.modelAnswer,row.modelAnswer);
  assert.equal(simple.acceptedAnswers,row.acceptedAnswers);
  if(simple!==row)matched++;
 }
 assert.equal(matched,proposal.length);
 assert.equal(await version(entries(published,'open').flatMap(g=>g.rows)),before);
});

test('a changed original, another Part, duplicate proposal and Closed Q&A all keep the original row',()=>{
 const {simplify}=require('../pair-studio-qa.js');
 const row={id:'studio-1',question:'Why did Kazu decide to accept the offer?',modelAnswer:'He wanted to show his respect for Dick.'};
 const slot={source:'studio',lesson:'8',part:'3'};
 const proposal={...slot,originalQuestion:row.question,originalAnswer:row.modelAnswer,question:'Why did Kazu accept the offer?',answer:'To show respect for Dick.'};
 assert.equal(simplify([row],[proposal],slot)[0].question,proposal.question);
 const changed={...row,modelAnswer:'He had another reason.'};
 assert.equal(simplify([changed],[proposal],slot)[0],changed);
 assert.equal(simplify([row],[proposal],{...slot,part:'4'})[0],row);
 assert.equal(simplify([row],[proposal,proposal],slot)[0],row);
 assert.equal(simplify([row],[proposal],{...slot,closedQuestions:new Set([row.question])})[0],row);
});

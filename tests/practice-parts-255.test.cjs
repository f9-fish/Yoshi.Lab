const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accountHarness,functionFromLine}=require('./helpers/app-harness.cjs');
const parts=require('../practice-parts.js');
const spark=require('../pair-qa-spark.js');
const studio=require('../pair-studio-qa.js');
const core=require('../pair-qa-spark-core.js');

const now=Date.parse('2026-12-15T10:00:00+09:00');
const record={subject:'英C',lesson:'8',part:parts.ALL,mode:'vocab',xpMode:'vocab',
 xpPolicyV2:true,repeatPolicyV2:true,repeatPartAliasesV1:true,durationSeconds:11};
const id=i=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i).padStart(12,'0');

test('all parts sort numerically and preserve source identity, skipping empty and duplicate material',()=>{
 const groups=[{name:'Part 10',rows:[{id:'c',word:'new'}]},
  {name:'Part 3',rows:[{id:'b',word:'LOOK UP'}]},{name:'2',rows:[{id:'a',word:'look up'}]},
  {name:'1',rows:[]}];
 const rows=parts.collect(groups,g=>g.rows,q=>parts.key(q.word));
 assert.deepEqual(rows.map(row=>[row.part,row.item.id]),[['2','a'],['10','c']]);
 assert.deepEqual(parts.order(rows,false),rows);
 assert.deepEqual(parts.order(rows,true,()=>0),rows.slice().reverse());
 assert.deepEqual(parts.collect(groups.slice(-1),g=>g.rows,q=>q.word),[]);
 assert.deepEqual(parts.collect(groups.slice(0,1),g=>g.rows,q=>q.word),[rows[1]]);
});

test('touched Parts save once with their own totals, and alias history enforces the fifth attempt',async()=>{
 let i=0;
 const tracker=parts.tracker(['3','1','2','1','2'],()=>id(++i));
 tracker.answer(1,true);
 tracker.answer(1,true);
 tracker.answer(2,true);
 tracker.answer(4,true);
 const planned=tracker.records(record);
 assert.deepEqual(planned.map(({entry})=>[entry.part,entry.right,entry.total,entry.completedSet,entry.durationSeconds]),
  [['1',1,1,false,4],['2',2,2,true,7]]);
 const prior=Object.fromEntries(Array.from({length:4},(_,j)=>['old'+j,{
  ...record,repeatPartAliasesV1:undefined,part:'Part 1',createdAt:now-10000+j,right:1,total:2,completedSet:false,
 }]));
 const account=accountHarness({records:prior,now});
 for(let retry=0;retry<2;retry++)for(const row of planned){
  await account.api.save(row.entry,{sessionId:row.id,expectedUid:account.uid,ordinary:true});
 }
 const synced=await account.api.syncXP({practiceSessions:planned.map(({id})=>({id,ordinary:true,xpMode:'vocab'}))});
 assert.equal(synced.earnedXP,2);
 assert.equal(synced.totalXP,6);
 const saved=await account.api.records();
 assert.equal(saved.length,6);
 assert.equal(functionFromLine('teacher.html','xpFromRecords')(saved),6);
 assert.equal(functionFromLine('ranking.html','historicalSeasonXP')(saved,account.api.getSeason()),6);
});

test('deduplication cannot turn a partial Part into a full set',()=>{
 const tracker=parts.tracker(['2'],()=>id(1),['2','2']);
 tracker.answer(0,true);
 assert.equal(tracker.records(record)[0].entry.completedSet,false);
});

test('Spark freezes all-part Q&A in one order and exposes the same provenance when authorized',async()=>{
 const sources=[{lesson:'8',part:'2',version:'a'},{lesson:'studio:英C:8',part:'4',version:'b'}];
 const request={action:'create',lesson:'8',part:parts.ALL,sources,duration:0,version:await studio.version(sources),questionOrder:'ordered'};
 const question=(id,question)=>({id,question,modelAnswer:'Yes.',explanation:'訳',acceptedAnswers:[],number:1});
 const rows=await spark.loadAllParts(request,async source=>source.part==='2'?
  [question('legacy','Did she come?')]:[question('studio-duplicate','Did she come?'),question('studio-open-4','Why did she come?')],studio);
 assert.deepEqual(rows.map(q=>[q.id,q.part]),[['legacy','2'],['studio-open-4','4']]);
 assert.deepEqual(spark.snapshotIdentity(spark.snapshotId(rows[1])),{id:'studio-open-4',part:'4'});
 await assert.rejects(spark.loadAllParts({...request,version:'bad'},async()=>rows,studio),{code:'invalid-argument'});
 const db={};
 const api={serverTimestamp:()=>1000,ref:(_,key)=>key,get:async key=>({val:()=>db[key]??null}),set:async(key,value)=>{db[key]=value;
  if(key.endsWith('/guestUid'))db[key.slice(0,-9)].guestUid=value;
  if(key.includes('/questions/'))for(const [i,row] of Object.entries(value))db[key+'/'+i]=row;
 },update:async(key,value)=>Object.assign(db[key]??(db[key]={}),value),
 runTransaction:async(key,update)=>{db[key]=update(db[key]);return {committed:true,snapshot:{val:()=>db[key]}};}};
 const adapter=uid=>spark.factory({db,api,uid,core,loadQuestions:async()=>rows,now:()=>1000,random:()=>12345});
 const A=adapter('A'),B=adapter('B'),{code}=await A.call(request);
 await B.call({code,action:'join'});
 await A.call({code,action:'rotation',rotation:'one'});
 const first=await A.call({code,action:'start'});
 assert.equal(first.questionPart,'2');
 assert.equal((await B.call({code,action:'get'})).question,undefined);
 await A.call({code,action:'answer-open',index:0});
 await A.call({code,action:'grade',index:0,ok:true});
 const revealed=await B.call({code,action:'get'});
 assert.equal(revealed.question,first.question);
 assert.equal(revealed.questionPart,'2');
 await A.call({code,action:'next',index:0});
 const second=await B.call({code,action:'get'});
 assert.equal(second.questionPart,'4');
 assert.equal(second.question,'Why did she come?');
});

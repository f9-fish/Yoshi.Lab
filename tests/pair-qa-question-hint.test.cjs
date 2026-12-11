const {test}=require('node:test'),assert=require('node:assert/strict');
const {factory,encodeQuestionHint,decodeHint}=require('../pair-qa-spark.js'),core=require('../pair-qa-spark-core.js'),server=require('../pair-qa-functions/core.cjs');
const shipped=server.parseQuestions(require('../pair_text_qa.json'));
function fixture(rows=shipped.filter(q=>q.part==='1')){
 const store={},reads=[];const read=p=>p.split('/').reduce((v,k)=>v?.[k],store)??null;
 const write=(p,v)=>{const keys=p.split('/'),last=keys.pop();let node=store;for(const k of keys)node=node[k]??={};node[last]=structuredClone(v);};
 const api=uid=>({ref:(_,path)=>path,get:async p=>{reads.push({uid,path:p});const r=read('pairQaSpark/rooms/012345');if(p.startsWith('pairQaSpark/questions/')&&r?.state.started&&!r.reveal&&uid!==(core.asker({...r,questions:Array(r.count)})==='A'?r.hostUid:r.guestUid))throw Object.assign(Error('Private answer row'),{code:'permission-denied'});if(p.startsWith('pairQaSpark/hints/')&&Number(p.split('/').at(-1))>r.hintStage)throw Object.assign(Error('Unopened hint'),{code:'permission-denied'});const value=structuredClone(read(p));return {val:()=>value};},set:async(p,v)=>write(p,v),update:async(p,v)=>{for(const [k,value]of Object.entries(v))write(p+'/'+k,value);},runTransaction:async(p,fn)=>{const value=fn(structuredClone(read(p)));if(value===undefined)return {committed:false};write(p,value);return {committed:true,snapshot:{val:()=>structuredClone(read(p))}};},serverTimestamp:()=>1000});
 const clients=Object.fromEntries(['a','b'].map(uid=>[uid,factory({db:{},uid,api:api(uid),core,loadQuestions:async()=>structuredClone(rows),now:()=>1000,random:()=>12345})]));
 const call=(uid,action,extra={})=>clients[uid].call({action,code:'012345',index:0,...extra});
 const start=async()=>{await clients.a.call({action:'create',lesson:'7',part:'1',duration:0,version:server.version(rows)});await call('b','join');await call('a','rotation',{rotation:'one'});await call('a','start');};
 return {call,start,store,reads};
}
test('Spark shows only the current asker the model answer before grading, including after a role swap',async()=>{
 const rows=shipped.filter(q=>q.lesson==='7'&&q.part==='1').slice(0,2),f=fixture(rows);
 await f.start();
 assert.equal((await f.call('a','get')).modelAnswer,rows[0].modelAnswer);
 assert.equal((await f.call('b','get')).modelAnswer,undefined);
 await f.call('a','answer-open');await f.call('a','grade',{ok:true});
 assert.equal((await f.call('b','get')).modelAnswer,rows[0].modelAnswer);
 await f.call('a','next');
 const second={index:1};
 assert.equal((await f.call('b','get',second)).modelAnswer,rows[1].modelAnswer);
 assert.equal((await f.call('a','get',second)).modelAnswer,undefined);
});
test('QA question hint: request alone hides question; asker reveals only question, without spreadsheet hints',async()=>{
 const f=fixture();await f.start();let v=await f.call('b','get');assert.equal(v.question,undefined);await f.call('b','hint-request');v=await f.call('b','get');assert.equal(v.question,undefined);assert.equal(v.hintRequested,true);await assert.rejects(f.call('b','hint-next'));await f.call('a','hint-next');v=await f.call('b','get');assert.equal(v.question,shipped[0].question);assert.equal(v.hints.length,0);assert.equal(v.hasNextHint,false);for(const key of ['modelAnswer','acceptedAnswers','explanation'])assert.equal(v[key],undefined);assert.equal(f.reads.some(r=>r.uid==='b'&&r.path.includes('/questions/')),false);await assert.rejects(f.call('a','hint-next'));assert.equal(Object.keys(f.store.pairQaSpark.hints['012345']['0']).length,1);
 await f.call('a','answer-open');await f.call('a','grade',{ok:true});await f.call('a','next');v=await f.call('a','get');assert.equal(v.question,undefined);assert.equal(v.hints.length,0);assert.equal(v.asker,'B');
});
test('QA question hint: question remains available even when optional hints are empty',async()=>{const rows=[{...shipped[0],hints:['','']}],f=fixture(rows);await f.start();assert.equal((await f.call('b','get')).hasNextHint,true);await f.call('b','hint-request');await f.call('a','hint-next');const v=await f.call('b','get');assert.equal(v.question,rows[0].question);assert.equal(v.hints.length,0);assert.equal(v.modelAnswer,undefined);assert.equal(v.hasNextHint,false);});
test('QA question hint: legacy plain hints are still displayed without reinterpreting text as HTML',async()=>{const f=fixture();await f.start();f.store.pairQaSpark.hints['012345']['0']['1']='legacy hint';await f.call('a','hint-next');const v=await f.call('b','get');assert.equal(v.hints[0].text,'legacy hint');assert.equal(v.modelAnswer,undefined);assert.equal(decodeHint('<img onerror=alert(1)>').hint,'<img onerror=alert(1)>');assert.deepEqual(decodeHint('{"kind":"different","question":"hidden"}'),{question:'',hint:'{"kind":"different","question":"hidden"}'});});
test('QA question hint: all 21 encoded first hints fit existing 4000-character string Rules and contain no answers',()=>{for(const row of shipped){const value=encodeQuestionHint(row.question,row.hints[0]||''),parsed=JSON.parse(value);assert.ok(value.length<=4000);assert.deepEqual(Object.keys(parsed).sort(),['hint','kind','question']);assert.equal(decodeHint(value).question,row.question);assert.equal(decodeHint(value).hint,row.hints[0]||'');}assert.throws(()=>encodeQuestionHint('x'.repeat(4001)));});
test('QA question hint: Functions response also keeps model answers hidden after the first hint',()=>{let r=server.createRoom({code:'012345',uid:'a',lesson:'7',part:'1',duration:0,expectedVersion:server.version(shipped.filter(q=>q.part==='1'))},shipped,1000);for(const [uid,action,data]of [['b','join',{}],['a','rotation',{rotation:'one'}],['a','start',{}],['b','hint-request',{index:0}],['a','hint-next',{index:0}]])r=server.act(r,uid,action,data,1000);const v=server.view(r,'b',1000);assert.equal(v.question,shipped[0].question);assert.equal(v.modelAnswer,undefined);assert.equal(v.acceptedAnswers,undefined);});

test('reviewed shorter wording is frozen for both roles without revealing either answer early',async()=>{
 const {simplify}=require('../pair-studio-qa.js');
 const draft=require('../pair-qa-simple.review.json');
 const rows=simplify(shipped.filter(q=>q.lesson==='7'&&q.part==='1').slice(0,2),draft,{source:'legacy',lesson:'7',part:'1'});
 assert.equal(rows[0].question,'Where did they change to a seaplane?');
 const f=fixture(rows);
 await f.start();
 const asker=await f.call('a','get');
 assert.equal(asker.question,rows[0].question);
 assert.equal(asker.shortAnswer,'At the airport.');
 assert.equal(asker.modelAnswer,shipped[0].modelAnswer);
 await f.call('b','hint-request');
 await f.call('a','hint-next');
 const hinted=await f.call('b','get');
 assert.equal(hinted.question,asker.question);
 assert.equal(hinted.shortAnswer,undefined);
 assert.equal(hinted.modelAnswer,undefined);
 await f.call('a','answer-open');
 await f.call('a','grade',{ok:true});
 const graded=await f.call('b','get');
 assert.equal(graded.question,asker.question);
 assert.equal(graded.shortAnswer,asker.shortAnswer);
 assert.equal(graded.modelAnswer,asker.modelAnswer);
 await f.call('a','next');
 assert.equal((await f.call('b','get',{index:1})).shortAnswer,rows[1].shortAnswer);
 assert.equal((await f.call('a','get',{index:1})).shortAnswer,undefined);
});

test('selectable question order keeps all IDs and freezes the same question and hint for the two partners',async()=>{
 const {questionOrder}=require('../pair-qa-spark.js');
 const rows=shipped.filter(row=>row.lesson==='7'&&row.part==='1').slice(0,3);
 assert.equal(questionOrder(rows),rows);
 const shuffled=questionOrder(rows,'random',()=>0);
 assert.notDeepEqual(shuffled.map(row=>row.id),rows.map(row=>row.id));
 assert.deepEqual(shuffled.map(row=>row.id).sort(),rows.map(row=>row.id).sort());
 assert.throws(()=>questionOrder(rows,'invalid'));
 const f=fixture(shuffled);
 await f.start();
 await f.call('b','hint-request');
 await f.call('a','hint-next');
 assert.equal((await f.call('a','get')).question,shuffled[0].question);
 assert.equal((await f.call('b','get')).question,shuffled[0].question);
});

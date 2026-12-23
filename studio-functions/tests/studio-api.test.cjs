// VM + in-memory services only. No Firebase, Gemini or GitHub network requests.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function updateFixtureRows(existing,updates){
 const rows=structuredClone(existing);
 for(const {start,rows:patch} of updates){
  patch.forEach(({values},offset)=>{
   values.forEach((cell,column)=>{
    rows[start.rowIndex+offset][start.columnIndex+column]=cell.userEnteredValue.stringValue;
   });
  });
 }
 return rows;
}

const core=require('../studio-core.cjs');
const master=require('../textbook-master.cjs');
const {numericId}=require('../question-master.cjs');
const sheetMetadata=(batchId,title)=>({sheets:[{properties:{sheetId:numericId(batchId),title}}]});
const sheetValues=(opts,values)=>({valueRanges:JSON.parse(opts.body).dataFilters.map(filter=>({dataFilters:[filter],valueRange:{values}}))});
const variant=(question,i)=>question.endsWith('?')?question.slice(0,-1)+' for example '+i+'?':question+' '+i;
const questions=()=>({vocabulary:[{question:'ocean',answer:'海',translation:'海'}],cloze:[{question:'We (protect) the ocean.',answer:'私たちは海を守る。',translation:'protectは守る'}],qa:[{question:'Do we protect the ocean?',answer:'Yes, we do.',translation:'何を守りますか'}],trueFalse:[{question:'We protect the ocean.',answer:'True',translation:'海を守る'}],discussion:[{question:'How did Mina help?',answer:'She collected rubbish.',shortAnswer:'By collecting rubbish.',translation:'ミナはどのように協力しましたか'}]});
const input={subject:'英C',lesson:'TEST',part:'1',source:'We protect the ocean.',count:1};
function harness({uid='teacher-test',teacher=true,provider='google.com',verified=true,quota=true,sha='old',geminiFail=false,model='gemini-configured-test-model',geminiResponse,githubResponse,materialSettings=require('../../material-seasons.json'),clock,masterConfig={},masterResponse,sheetIdentity}={}){
 let handler;const calls=[],reads=[],logs=[];
 const quotaData=new Map(),quotaState={transactions:[]};
 const dbRef=p=>{
  reads.push(p);
  return {
   get:async()=>({val:()=>p.startsWith('studioQuota/')?quotaData.get(p)??null:teacher}),
   async transaction(update){
    quotaState.transactions.push(p);
    const raw=quotaData.get(p)??null, next=quota?update(raw):undefined;
    if(next!==undefined)quotaData.set(p,next);
    return {committed:next!==undefined,snapshot:{val:()=>quotaData.get(p)??null}};
   },
  };
 };
 const ctx={exports:{},Buffer,AbortController,performance:{now:clock?.now||(()=>0)},setTimeout:clock?.setTimeout||setTimeout,clearTimeout:clock?.clearTimeout||clearTimeout,console:{error(){},warn(){},info(line){logs.push(JSON.parse(line))}},process:{env:{STUDIO_ALLOWED_ORIGINS:'https://f9-fish.github.io',STUDIO_GEMINI_MODEL:model,...masterConfig}},fetch:async(url,opts)=>{calls.push({url,opts});
 if(url.endsWith('/contents/material-seasons.json?ref=main'))return new Response(JSON.stringify({type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(materialSettings)).toString('base64')}));
 if(url.startsWith('https://iamcredentials.googleapis.com')||url.startsWith('https://sheets.googleapis.com')||url.startsWith('https://www.googleapis.com/drive/v3/files/'))return masterResponse(url,opts);if(url.includes('generativelanguage'))return geminiResponse?geminiResponse(opts):{ok:!geminiFail,status:geminiFail?503:200,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({questions:questions()})}]}}]})};if(githubResponse)return githubResponse(url,opts);if(opts.method==='PUT')return {ok:true,json:async()=>({commit:{sha:'mock-commit'}})};return {ok:true,json:async()=>({sha,type:'file',encoding:'base64',content:Buffer.from('[]').toString('base64')})};},require(name){if(name==='node:crypto')return require(name);if(name==='firebase-functions/v2/https')return {onRequest:(config,fn)=>(handler=fn)};if(name==='firebase-functions/params')return {defineSecret:()=>({value:()=> 'mock-secret'})};if(name==='firebase-admin/app')return {getApps:()=>[{}],applicationDefault:()=>({getAccessToken:async()=>({access_token:'mock-runtime'})})};if(name==='google-auth-library')return {OAuth2Client:class{
  async verifyIdToken(options){return {getPayload:()=>sheetIdentity?.(options)};}
 }};
 if(name==='./material-lessons.js')return require('../material-lessons.js');
 if(name==='./original-import.cjs')return require('../original-import.cjs');
 if(name==='firebase-admin/auth')return {getAuth:()=>({getUserByProviderUid:async(provider,sub)=>{
  assert.equal(provider,'google.com');assert.equal(sub,'google-sub');return {uid};
 },verifyIdToken:async()=>({uid,email_verified:verified,firebase:{sign_in_provider:provider}})})};if(name==='firebase-admin/database')return {getDatabase:()=>({ref:dbRef})};if(name==='./studio-core.cjs')return core;if(name==='./textbook-master.cjs')return master;if(name==='./generation-quota.cjs')return require('../generation-quota.cjs');if(name==='./sheet-republish.cjs')return require('../sheet-republish.cjs');if(name==='./question-master.cjs')return require('../question-master.cjs');if(name==='./quick-english-publish.cjs')return require('../quick-english-publish.cjs');throw Error(name);}};
 if(model===null)delete ctx.process.env.STUDIO_GEMINI_MODEL;
 vm.runInNewContext(fs.readFileSync(require.resolve('../index.js'),'utf8'),ctx);
 return {calls,reads,logs,quotaState,async send(action,body=input,{auth=true,origin='https://f9-fish.github.io',method='POST'}={}){const req={headers:{origin,...(auth?{authorization:'Bearer mock-token'}:{})},method,path:'/'+action,body,is:()=>true};let code=200,data;const res={set(){return this},status(c){code=c;return this},json(d){data=d;return this},end(){return this}};await handler(req,res);return {code,data};}};
}
test('studio API rejects unauthenticated, unverified, non-Google and non-teacher users',async()=>{for(const setup of [{teacher:false},{verified:false},{provider:'password'}]){const h=harness(setup);assert.equal((await h.send('generate')).code,403);assert.equal(h.calls.length,0);}const h=harness();assert.equal((await h.send('generate',input,{auth:false})).code,401);assert.equal(h.calls.length,0);});
test('studio API checks CORS before auth or service access',async()=>{const h=harness();assert.equal((await h.send('generate',input,{origin:'https://invalid.example'})).code,403);assert.equal(h.reads.length,0);});
test('studio API quota denial makes no Gemini call',async()=>{const h=harness({quota:false});assert.equal((await h.send('generate')).code,429);assert.equal(h.calls.length,0);});
test('generation uses configured model and sends no UID to Gemini',async()=>{const h=harness();const result=await h.send('generate');assert.equal(result.code,200);assert.equal(Object.keys(result.data.questions).length,5);assert.match(h.calls[0].url,/gemini-configured-test-model/);assert.ok(!h.calls[0].opts.body.includes('teacher-test'));assert.ok(h.reads.includes('studioQuota/teacher-test/generate'));});
test('generation failure returns error without publication',async()=>{const h=harness({geminiResponse:()=>({ok:false,status:403})});assert.equal((await h.send('generate')).code,502);assert.equal(h.calls.length,1);});
test('preview reads existing content without GitHub writes',async()=>{const h=harness();const r=await h.send('preview',{...input,questions:questions()});assert.equal(r.code,200);assert.equal(r.data.sha,'old');assert.ok(h.calls.every(c=>c.opts.method==='GET'));});
test('stale publish confirmation refuses GitHub write',async()=>{const h=harness();assert.equal((await h.send('publish',{...input,questions:questions(),expectedSha:'stale'})).code,409);assert.ok(h.calls.every(c=>c.opts.method==='GET'));});
test('mock publish writes only studio-content.json on main with expected SHA',async()=>{const h=harness();const r=await h.send('publish',{...input,questions:questions(),expectedSha:'old'});assert.equal(r.code,200);const put=h.calls.find(c=>c.opts.method==='PUT');assert.equal(put.url,'https://api.github.com/repos/f9-fish/Yoshi.Lab/contents/studio-content.json');const body=JSON.parse(put.opts.body);assert.equal(body.branch,'main');assert.equal(body.sha,'old');const content=JSON.parse(Buffer.from(body.content,'base64').toString());assert.equal(content[0].id,'TEST');});

test('missing or blank model fails before quota and never falls back to another model',async()=>{for(const model of [null,'','   ']){const h=harness({model});const r=await h.send('generate');assert.equal(r.code,503);assert.match(r.data.error,/STUDIO_GEMINI_MODEL/);assert.equal(h.calls.length,0);assert.ok(!h.reads.some(p=>p.startsWith('studioQuota/')));}});
test('explicit model setting is trimmed and used without substitution',async()=>{const h=harness({model:'  gemini-runtime-model-id  '});assert.equal((await h.send('generate')).code,200);assert.ok(h.calls[0].url.includes('/models/gemini-runtime-model-id:generateContent'));});
test('missing generation model does not disable content preview',async()=>{const h=harness({model:''});assert.equal((await h.send('preview',{...input,questions:questions()})).code,200);});

test('Gemini 3.8 Flash requests LOW only for a small batch and keeps the output and time caps', async () => {
 const model='gemini-3.8-flash';
 const ten=Object.fromEntries(Object.entries(questions()).map(([type,rows])=>[type,[rows[0],{...rows[0],question:variant(rows[0].question,2)}]]));
 const h=harness({model,geminiResponse:()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:ten})}]}}]}))});
 assert.equal((await h.send('generate',{...input,count:2})).code,200);
 const request=JSON.parse(h.calls[0].opts.body);
 assert.deepEqual(request.generationConfig,{
  temperature:0.35,responseMimeType:'application/json',maxOutputTokens:8192,
  thinkingConfig:{thinkingLevel:'LOW',includeThoughts:false},
 });
 assert.match(request.contents[0].parts[0].text,/Each array should have exactly 2/);
 assert.equal(h.logs[0].timeoutMs,55000);
 assert.equal(h.logs[0].profile,'low');
 for(const [chosen,count] of [[model,3],['gemini-other',2]]){
  const unchanged=harness({model:chosen});
  await unchanged.send('generate',{...input,count});
  assert.equal(JSON.parse(unchanged.calls[0].opts.body).generationConfig.thinkingConfig,undefined);
 }
});

test('distinguishes a local deadline before headers or during body from an upstream HTTP error', async () => {
 for(const stage of ['headers','body']){
  const callbacks=[]; let cleared;
  const pending=signal=>new Promise((_,reject)=>{
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
   callbacks[0]();
  });
  const h=harness({clock:{setTimeout(fn,ms){assert.equal(ms,55000);callbacks.push(fn);return 1},clearTimeout(id){cleared=id}},
   geminiResponse:({signal})=>stage==='headers'?pending(signal):{ok:true,status:200,json:()=>pending(signal)}});
  assert.equal((await h.send('generate')).code,504);
  assert.equal(cleared,1);
  assert.equal(h.calls.length,1);
  assert.equal(h.logs[0].stage,stage);
  assert.equal(h.logs[0].outcome,'deadline');
  assert.equal(h.logs[0].upstreamStatus,stage==='body'?200:undefined);
 }
 const upstream=harness({geminiResponse:()=>({ok:false,status:503,headers:new Headers({'Retry-After':'60'})})});
 assert.equal((await upstream.send('generate')).code,502);
 assert.equal(upstream.logs[0].upstreamStatus,503);
 assert.equal(upstream.logs[0].outcome,'upstream_http_error');
});

test('records only allowlisted token counts, status and timing while retaining all ten questions', async () => {
 const ten=questions();
 for(const rows of Object.values(ten)) rows.push({...rows[0],question:variant(rows[0].question,2)});
 const h=harness({model:'gemini-3.8-flash',geminiResponse:async()=>({ok:true,status:200,json:async()=>({
  usageMetadata:{promptTokenCount:321,candidatesTokenCount:987,thoughtsTokenCount:123,totalTokenCount:1431,extra:'private-output'},
  candidates:[{finishReason:'STOP',content:{parts:[{text:'private-thought',thought:true},{text:JSON.stringify({questions:ten})}]}}],
 })})});
 const result=await h.send('generate',{...input,count:2});
 assert.equal(result.code,200);
 assert.deepEqual(Object.values(result.data.questions).map(rows=>rows.length),[2,2,2,2,2]);
 assert.deepEqual(h.logs.map(({event,outcome,questionCount,finishReason,promptTokenCount,candidatesTokenCount,thoughtsTokenCount,totalTokenCount})=>({
  event,outcome,questionCount,finishReason,promptTokenCount,candidatesTokenCount,thoughtsTokenCount,totalTokenCount
 })),[{event:'studio_gemini_generation',outcome:'success',questionCount:10,finishReason:'STOP',promptTokenCount:321,
  candidatesTokenCount:987,thoughtsTokenCount:123,totalTokenCount:1431}]);
 assert.doesNotMatch(JSON.stringify(h.logs),/private-|mock-secret|mock-token|teacher-test|ocean/);
});

test('textbook master is available only to authorized teachers and uses no generation quota or publication', async () => {
 const selection={subject:'英C',lesson:'8',part:'1'};
 for(const [setup,options,status] of [[{}, {auth:false},401],[{teacher:false},{},403],[{provider:'password'},{},403],
  [{},{origin:'https://unapproved.example'},403]]){
  const h=harness(setup);
  assert.equal((await h.send('textbook-master',selection,options)).code,status);
  assert.equal(h.calls.length,0);
 }
 const disabled=harness({model:''});
 assert.equal((await disabled.send('textbook-master',selection)).code,503);
 assert.equal(disabled.calls.length,0);
 const h=harness({model:'',masterConfig:{STUDIO_MASTER_SPREADSHEET_ID:'fake-sheet-id-1234567890123',
  STUDIO_MASTER_READER_SERVICE_ACCOUNT:'reader@sample-project.iam.gserviceaccount.com'},
 masterResponse(url,opts){
  if(url.includes('iamcredentials.googleapis.com'))return {ok:true,json:async()=>({accessToken:'ephemeral-reader'})};
  return new Response(JSON.stringify({values:[master.HEADERS,
   ['b','英C','8','1','2','Second.','private translation'],
   ['a','英C','8','Part 1','1','First.','private translation']]}));
 }});
 const result=await h.send('textbook-master',selection);
 assert.equal(result.code,200);
 assert.deepEqual(result.data,{source:'First.\nSecond.',sentenceCount:2});
 assert.deepEqual(h.reads,['teacherUids/teacher-test']);
 assert.equal(h.calls.length,2);
 assert.equal(h.calls[0].opts.method,'POST');
 assert.deepEqual(JSON.parse(h.calls[0].opts.body),{scope:['https://www.googleapis.com/auth/spreadsheets.readonly'],lifetime:'300s'});
 assert.equal(h.calls[1].opts.method,'GET');
 assert.match(decodeURIComponent(h.calls[1].url),/\/values\/'教科書本文マスター'/);
 assert.equal(h.calls[1].opts.headers.Authorization,'Bearer ephemeral-reader');
 assert.doesNotMatch(JSON.stringify(result),/private|ephemeral/);
});

test('runtime diagnostic reads only the test sheet header after teacher auth', async () => {
 const masterConfig={
  STUDIO_MASTER_SPREADSHEET_ID:'1ClfR5S6qYTCbKOjjs4Aq3KFQjnOH2QIhysMpppv5_1Q',
  STUDIO_MASTER_READER_SERVICE_ACCOUNT:'reader@sample-project.iam.gserviceaccount.com'
 };
 for(const [setup,options,status] of [
  [{},{auth:false},401],[{teacher:false},{},403],[{provider:'anonymous'},{},403],
  [{},{origin:'https://not-allowed.example'},403],
  [{masterConfig:{...masterConfig,STUDIO_MASTER_SPREADSHEET_ID:'different-sheet-id-123456789'}},{},503],
 ]){
  const h=harness({masterConfig,...setup});
  assert.equal((await h.send('textbook-master/check',{},options)).code,status);
  assert.equal(h.calls.length,0);
 }
 for(const [upstream,headers,status] of [
  ['ok',master.HEADERS,200],['ok',['wrong'],422],['denied',master.HEADERS,502],
  ['token-denied',master.HEADERS,502]
 ]){
  const h=harness({model:'',quota:false,masterConfig,masterResponse(url,opts){
   if(url.includes('iamcredentials.googleapis.com')){
    assert.equal(opts.headers.Authorization,'Bearer mock-runtime');
    assert.deepEqual(JSON.parse(opts.body),{scope:['https://www.googleapis.com/auth/spreadsheets.readonly'],lifetime:'300s'});
    return {ok:upstream!=='token-denied',json:async()=>({accessToken:'ephemeral-reader'})};
   }
   assert.equal(opts.method,'GET');
   assert.equal(opts.headers.Authorization,'Bearer ephemeral-reader');
   assert.equal(decodeURIComponent(new URL(url).pathname),"/v4/spreadsheets/"+masterConfig.STUDIO_MASTER_SPREADSHEET_ID+"/values/'教科書本文マスター'!1:1");
   return new Response(JSON.stringify({values:[headers]}),{status:upstream==='denied'?403:200});
  }});
  const result=await h.send('textbook-master/check',{spreadsheetId:'caller-supplied'});
  assert.equal(result.code,status);
  assert.deepEqual(h.reads,['teacherUids/teacher-test']);
  assert.equal(h.calls.length,upstream==='token-denied'?1:2);
  if(status===200)assert.deepEqual({...result.data},{headerVerified:true});
  assert.doesNotMatch(JSON.stringify({result,logs:h.logs}),/ephemeral|mock-runtime|原文ID/);
 }
});

test('separate save atomically stores all ten generated questions and verifies retries',async()=>{
 const batchId='751fc4af-84a0-48b0-9981-79e998adf540';
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 const ten=Object.fromEntries(Object.entries(questions()).map(([type,items])=>[type,[items[0],
  {...items[0],question:variant(items[0].question,2)}]]));
 let cells,writeAttempts=0,tabs=0;
 const h=harness({masterConfig:config,
  geminiResponse:()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({questions:ten})}]}}]})}),
  masterResponse(url,opts){
   if(url.includes('iamcredentials'))return {ok:true,json:async()=>({accessToken:'writer-token'})};
   if(url.endsWith(':batchUpdate')){
    writeAttempts++;
    const [add,update]=JSON.parse(opts.body).requests;
    assert.equal(add.addSheet.properties.sheetId,update.updateCells.start.sheetId);
    if(cells)return {ok:false,status:400};
    tabs++;
    cells=update.updateCells.rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue));
    throw Error('response lost after commit');
   }
   if(url.includes('?fields='))return {ok:true,json:async()=>cells?sheetMetadata(batchId,'任意の改名済みタブ'):{sheets:[]}};
   if(url.includes('/values:batchGet?'))return {ok:true,json:async()=>({valueRanges:[{values:cells}]})};
   assert.ok(url.endsWith('/values:batchGetByDataFilter'));
   return {ok:true,json:async()=>sheetValues(opts,cells)};
  }});
 const generated=await h.send('generate',{...input,count:2});
 assert.equal(generated.code,200);
 assert.equal(generated.data.sharedDraft,true);
 assert.equal(h.calls.length,1);
 const data={...input,count:2,batchId,questions:generated.data.questions};
 const saved=await Promise.all([h.send('question-master/save',data),h.send('question-master/save',data)]);
 assert.ok(saved.every(r=>r.code===200&&r.data.savedCount===10));
 assert.equal(tabs,1);
 assert.equal(writeAttempts,2);
 assert.ok(cells.slice(1,-1).every(row=>row[10]==='要確認'&&row[14]==='teacher-test'));
 assert.ok(cells.slice(1,-1).every(row=>row[15].length===64));
 const history=await h.send('question-master/search',{subject:'英C',type:'cloze',status:'要確認'});
 assert.equal(history.code,200);
 assert.equal(history.data.batches[0].items.length,2);
 assert.equal(history.data.batches[0].batchId,batchId);
 assert.equal(history.data.batches[0].source,input.source);
 assert.equal((await h.send('question-master/save',{...data,source:'Changed source'})).code,409);
 assert.equal((await h.send('publish',{...data,expectedSha:'old'})).code,400);
 assert.ok(h.calls.every(c=>!c.url.includes('api.github.com')));
});

test('question master saves fail closed for unauthorized teachers, permission and network failure',async()=>{
 const data={...input,batchId:'751fc4af-84a0-48b0-9981-79e998adf540',questions:questions()};
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 for(const [setup,status] of [[{},503],[{teacher:false,masterConfig:config},403]]){
  const h=harness(setup);
  assert.equal((await h.send('question-master/save',data)).code,status);
  assert.equal(h.calls.length,0);
 }
 for(const reply of [()=>({ok:false,status:403}),()=>{throw new DOMException('timeout','TimeoutError')}]){
  const h=harness({masterConfig:config,masterResponse(url){
   if(url.includes('iamcredentials'))return {ok:true,json:async()=>({accessToken:'writer-secret-response'})};
   if(url.includes('?fields='))return {ok:true,json:async()=>({sheets:[]})};
   return reply();
  }});
  const saved=await h.send('question-master/save',data);
  assert.equal(saved.code,502);
  assert.doesNotMatch(JSON.stringify(saved),/writer-secret-response/);
 }
});

for(const replacing of [false,true])test('managed publication preserves other groups and recovers once (replacement='+replacing+')',async()=>{
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 const batchId='751fc4af-84a0-48b0-9981-79e998adf540';
 const perType=replacing?20:2;
 const batchQuestions=Object.fromEntries(Object.entries(questions()).map(([type,[item]])=>[
  type,Array.from({length:perType},(_,i)=>i?{...item,question:item.question+' '+(i+1)}:item),
 ]));
 const seed={...input,lesson:'8',count:2,batchId,questions:batchQuestions};
 const oldSha='a'.repeat(40),commit='b'.repeat(40);
 const unrelated={subject:'論表',id:seed.lesson,name:input.part,questions:questions()};
 const existingSlot={subject:input.subject,id:seed.lesson,name:input.part,questions:questions()};
 let rows,entries=replacing?[existingSlot,unrelated]:[unrelated],history=[],puts=0,failFinish=true;
 const locks=new Set();
 const reply=(payload,status=200)=>({ok:status===200,status,json:async()=>structuredClone(payload)});
 const setup={
  masterConfig:config,
  masterResponse(url,opts){
   if(url.includes('iamcredentials'))return reply({accessToken:'writer-token'});
   if(url.includes('?fields='))return reply(rows?sheetMetadata(batchId,'改名済みの旧バッチ'):{sheets:[]});
   if(url.endsWith('/values:batchGetByDataFilter'))return reply(sheetValues(opts,rows));
   assert.ok(url.endsWith(':batchUpdate'));
   const [guard,update,...remaining]=JSON.parse(opts.body).requests;
   const changed=update.updateCells.rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue));
   if(guard.addSheet){rows=changed;return reply({});}
   const lock=guard.createDeveloperMetadata.developerMetadata.metadataId;
   if(locks.has(lock))return reply({},400);
   const updated=update.updateCells.start.columnIndex===0?[rows[0],...changed,rows.at(-1)]:
    updateFixtureRows(rows,[update,...remaining].map(request=>request.updateCells));
   if(updated.some(row=>row[10]==='公開済')&&failFinish){failFinish=false;return reply({},503);}
   locks.add(lock);rows=updated;return reply({});
  },
  githubResponse(url,opts){
   if(opts.method==='PUT'){
    puts++;
    const info=JSON.parse(opts.body);
    assert.equal(info.sha,oldSha);
    entries=JSON.parse(Buffer.from(info.content,'base64'));
    rows[2][9]='GitHubへの保存中に教師が修正した訳';
    history=[{sha:commit,commit:{message:info.message,committer:{date:new Date().toISOString()}}}];
    return reply({commit:{sha:commit}});
   }
   if(url.includes('/commits?'))return reply(history);
   return reply({type:'file',encoding:'base64',sha:history.length?'c'.repeat(40):oldSha,
    content:Buffer.from(JSON.stringify(entries)).toString('base64')});
  }
 };
 const h=harness(setup), concurrent=harness(setup);
 assert.equal((await h.send('question-master/save',seed)).data.savedCount,perType*5);
 const first=rows[1][2];
 const edit={batchId,questionId:first,version:1,operation:'edit',question:'waves',answer:'波',translation:'海の波',accepted:true};
 const race=await Promise.all([h.send('question-master/update',edit),concurrent.send('question-master/update',{...edit,question:'sand'})]);
 assert.deepEqual(race.map(r=>r.code).sort(),[200,409]);
 assert.equal((await h.send('preview',{batchId,version:2})).code,400);
 assert.equal(puts,0);
 assert.equal((await h.send('question-master/update',{batchId,questionId:first,version:2,operation:'approve'})).code,200);
 const beforePreview=h.calls.length;
 const preview=await h.send('preview',{batchId,version:3});
 assert.ok(h.calls.slice(beforePreview).every(({url,opts})=>opts.method==='GET'||url.includes('iamcredentials')||url.endsWith('/values:batchGetByDataFilter')));
 assert.equal(preview.data.slot,'英C / Lesson 8 / Part 1');
 assert.equal(preview.code,200);
 assert.equal(preview.data.newCount,1);
 assert.equal(preview.data.replacing,false);
 assert.equal(preview.data.appending,true);
 assert.equal((await h.send('publish',{batchId,version:3,expectedSha:'d'.repeat(40),allowReplace:replacing})).code,409);
 assert.equal(puts,0);
 assert.equal(rows[1][16],'');
 assert.equal((await h.send('publish',{batchId,version:3,expectedSha:preview.data.sha,allowReplace:replacing})).code,502);
 assert.equal(puts,1);
 assert.equal(rows[1][10],'承認済');
 const published=entries.filter(entry=>entry.subject===input.subject&&entry.id===seed.lesson&&entry.name===input.part);
 assert.equal(published.length,1);
 assert.equal(published[0].questions.vocabulary.length,replacing?2:1);
 assert.deepEqual(published[0].questions.cloze,replacing?existingSlot.questions.cloze:[]);
 assert.deepEqual(entries.find(entry=>entry.subject==='論表'),unrelated);
 const recovery=await concurrent.send('preview',{batchId,version:4});
 assert.equal(recovery.data.pending,true);
 assert.equal((await concurrent.send('publish',{batchId,version:4,expectedSha:recovery.data.sha})).code,200);
 assert.equal(puts,1);
 assert.equal(rows[1][10],'公開済');
 assert.equal(rows[1][17],commit);
 assert.equal(rows[2][9],'GitHubへの保存中に教師が修正した訳');
 assert.ok(rows.slice(2,-1).every(row=>row[10]==='要確認'));
 assert.equal((await h.send('question-master/update',{batchId,questionId:first,version:5,operation:'return'})).code,409);
});

test('pilot limits shared writes to one teacher and blocks pilot publication',async()=>{
 const masterConfig={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com',
  STUDIO_QUESTION_MASTER_PILOT_TEACHER_UID:'teacher-test'};
 const pilot=harness({masterConfig});
 assert.equal((await pilot.send('generate')).data.sharedDraft,true);
 for(const route of ['preview','publish'])assert.equal((await pilot.send(route)).code,409);
 assert.equal(pilot.calls.length,1);
 const peer=harness({masterConfig,uid:'other-teacher'});
 for(const action of ['save','search','update'])
  assert.equal((await peer.send('question-master/'+action)).code,403);
 assert.equal(peer.calls.length,0);
 assert.equal((await peer.send('generate')).data.sharedDraft,undefined);
 assert.equal((await peer.send('publish',{...input,questions:questions(),expectedSha:'old'})).code,200);
});

test('connection-only rollout reads metadata and disables the shared write path',async()=>{
 const sheet='independent-sheet-id-123456789';
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:sheet,
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com',
  STUDIO_QUESTION_MASTER_CONNECTION_ONLY:'true'};
 const denied=harness({teacher:false,masterConfig:config});
 assert.equal((await denied.send('question-master/check',{})).code,403);
 assert.equal(denied.calls.length,0);
 const h=harness({masterConfig:config,masterResponse(url,opts){
  if(url.includes('iamcredentials')){
   assert.deepEqual(JSON.parse(opts.body).scope,['https://www.googleapis.com/auth/spreadsheets.readonly']);
   return {ok:true,json:async()=>({accessToken:'mock-writer-token'})};
  }
  assert.equal(opts.method,'GET');
  assert.ok(url.endsWith(sheet+'?fields=spreadsheetId'));
  return {ok:true,json:async()=>({spreadsheetId:sheet})};
 }});
 for(const action of ['save','update','search'])assert.equal((await h.send('question-master/'+action,{})).code,503);
 assert.equal(h.calls.length,0);
 const result=await h.send('question-master/check',{spreadsheetId:'ignored'});
 assert.deepEqual({...result.data},{connected:true,readOnly:true});
 assert.equal(h.calls.length,2);
 assert.equal((await h.send('generate')).data.sharedDraft,undefined);
 assert.equal((await h.send('publish',{...input,questions:questions(),expectedSha:'old'})).code,200);
});

test('practice format generates ten questions with separate words and idioms and keeps LOW',async()=>{
 const legacy=questions();
 delete legacy.trueFalse;
 legacy.idiom=[{question:'due to',answer:'〜が理由で',translation:'原因を示す'}];
 const ten=Object.fromEntries(Object.entries(legacy).map(([kind,[item]])=>[
  kind,[item,{...item,question:variant(item.question,2)}]
 ]));
 const h=harness({model:'gemini-3.8-flash',geminiResponse(opts){
  const request=JSON.parse(opts.body);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel,'LOW');
  assert.match(request.contents[0].parts[0].text,/vocabulary, idiom, cloze, qa, discussion/);
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify({questions:ten})}]}}]})};
 }});
 const result=await h.send('generate',{...input,count:2,practiceFormat:2});
 assert.equal(result.code,200);
 assert.equal(result.data.questions.idiom.length,2);
 assert.deepEqual(result.data.questions.trueFalse,[]);
 assert.equal(Object.values(result.data.questions).flat().length,10);
});

function retryClock() {
 let now=0, firstDeadline;
 const delays=[];
 return {
  now:()=>now,advance:ms=>{now+=ms;},delays,
  setTimeout(fn,ms){
   if(!firstDeadline){firstDeadline=fn;return 1}
   delays.push(ms);
   queueMicrotask(()=>{now+=ms;fn()});
   return 2;
  },
  clearTimeout(){},
 };
}

test('503 and 429 retry within one generation, then return ten validated Practice items without Sheets writes',async()=>{
 const clock=retryClock();
 const kinds=questions();
 delete kinds.trueFalse;
 kinds.idiom=[{question:'due to',answer:'理由',translation:'原因の表現'}];
 for(const rows of Object.values(kinds))rows.push({...rows[0],question:variant(rows[0].question,2)});
 const attempts=[new Response('sensitive upstream body',{status:503}),
  new Response(null,{status:429,headers:{'Retry-After':'3'}}),
  new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:kinds})}]}}]}))];
 const h=harness({clock,model:'gemini-3.8-flash',masterConfig:{
  STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
 },geminiResponse:()=>attempts.shift()});
 const result=await h.send('generate',{...input,count:2,practiceFormat:2});
 assert.equal(result.code,200);
 assert.equal(Object.values(result.data.questions).flat().length,10);
 assert.equal(result.data.sharedDraft,true);
 assert.equal(h.calls.length,3);
 assert.ok(h.calls.every(call=>call.url.includes('generativelanguage')&&call.opts===h.calls[0].opts));
 assert.equal(h.reads.filter(path=>path==='studioQuota/teacher-test/generate').length,1);
 assert.deepEqual(h.logs[0].attemptStatuses,[503,429,200]);
 assert.ok(clock.delays[0]>=500&&clock.delays[0]<1000);
 assert.equal(clock.delays[1],3000);
 assert.doesNotMatch(JSON.stringify(h.logs),/sensitive|mock-secret|ocean/);
});

test('retry limits are enforced for repeated 503 and insufficient remaining time',async()=>{
 for(const elapsed of [0,43000]){
  const clock=retryClock();
  const h=harness({clock,geminiResponse:()=>{clock.advance(elapsed);return {ok:false,status:503}}});
  assert.equal((await h.send('generate')).code,502);
  assert.equal(h.calls.length,elapsed?1:3);
  assert.equal(h.logs[0].retryStop,elapsed?'insufficient_budget':'attempt_limit');
  if(!elapsed){
   assert.ok(clock.delays[1]>=1000&&clock.delays[1]<2000);
   assert.equal(h.logs[0].timeoutMs,55000);
  }
 }
});

test('request time spent before generation reduces the Gemini budget',async()=>{
 let reads=0;
 const clock={now:()=>reads++?30000:0,setTimeout(fn,ms){assert.equal(ms,50000);return 1},clearTimeout(){}};
 const h=harness({clock});
 assert.equal((await h.send('generate')).code,200);
 assert.equal(h.logs[0].timeoutMs,50000);
 const late=harness({clock:{now:(()=>{let n=0;return ()=>n++?81000:0})()}});
 assert.equal((await late.send('generate')).code,504);
 assert.equal(late.calls.length,0);
});

test('a malformed successful response does not trigger generation retry',async()=>{
 const h=harness({geminiResponse:()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:'not JSON'}]}}]}))});
 assert.equal((await h.send('generate')).code,502);
 assert.equal(h.calls.length,1);
 assert.equal(h.logs[0].stage,'validate');
});

test('deadline while backing off prevents a further Gemini request',async()=>{
 const liveTimers=new Set();
 let deadline,stopId=0;
 const clock={
  setTimeout(fn){
   const id=++stopId;
   liveTimers.add(id);
   if(id===1)deadline=fn;
   else queueMicrotask(deadline);
   return id;
  },
  clearTimeout(id){liveTimers.delete(id)},
 };
 const h=harness({clock,geminiResponse:()=>({ok:false,status:503})});
 assert.equal((await h.send('generate')).code,504);
 assert.equal(h.calls.length,1);
 assert.equal(h.logs[0].stage,'backoff');
 assert.equal(h.logs[0].outcome,'deadline');
 assert.deepEqual([...liveTimers],[]);
});

test('PR 113 never retries other HTTP statuses or a transport failure',async()=>{
 for(const status of [400,401,403,404,500,502,504]){
  const h=harness({geminiResponse:()=>new Response(null,{status})});
  assert.equal((await h.send('generate')).code,502);
  assert.equal(h.calls.length,1);
  assert.deepEqual(h.logs[0].attemptStatuses,[status]);
  assert.equal(h.logs[0].retryStop,'status_not_retryable');
 }
 const transport=harness({geminiResponse:()=>{throw new TypeError('mock connection failure')}});
 assert.equal((await transport.send('generate')).code,500);
 assert.equal(transport.calls.length,1);
 assert.doesNotMatch(JSON.stringify(transport.logs),/mock connection failure/);
});

test('failed Gemini generation consumes only a request and usage lookup is read-only',async()=>{
 for(const [response,status] of [
  [()=>new Response(null,{status:503,headers:{'Retry-After':'90'}}),502],
  [()=>new Response(null,{status:429,headers:{'Retry-After':'90'}}),502],
  [()=>new Response(null,{status:504}),502],
  [()=>{throw new DOMException('timeout','AbortError')},504],
  [()=>{throw new TypeError('network error')},500],
  [()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:'invalid JSON'}]}}]})),502],
 ]){
  const h=harness({geminiResponse:response});
  const generated=await h.send('generate');
  assert.equal(generated.code,status);
  assert.equal(generated.data.quota.successRemaining,10);
  assert.equal(generated.data.quota.requestsRemaining,19);
  assert.equal(generated.data.quota.inFlight,0);
  const before=h.quotaState.transactions.length;
  const current=await h.send('generate/quota',{});
  assert.equal(current.data.quota.successRemaining,10);
  assert.equal(h.quotaState.transactions.length,before);
  assert.equal(h.calls.length,1);
 }
});

test('successful Gemini retries charge exactly one request and one success; quota endpoint is teacher-only',async()=>{
 const clock=retryClock();
 let call=0;
 const h=harness({clock,geminiResponse:()=>++call===1?new Response(null,{status:503}):
  new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:questions()})}]}}]}))});
 const result=await h.send('generate');
 assert.equal(result.code,200);
 assert.equal(result.data.quota.successRemaining,9);
 assert.equal(result.data.quota.requestsRemaining,19);
 assert.equal(h.calls.length,2);
 assert.deepEqual(h.quotaState.transactions,['studioQuota/teacher-test/generate','studioQuota/teacher-test/generate']);
 const denied=harness({teacher:false});
 assert.equal((await denied.send('generate/quota',{})).code,403);
 assert.deepEqual(denied.quotaState.transactions,[]);
});

test('diagnostic comparison fixture uses the same body as Studio production generation',async()=>{
 const {FIXTURE,payload}=require('../../scripts/studio-gemini-comparison.cjs');
 const h=harness({model:'gemini-3.8-flash'});
 await h.send('generate',FIXTURE);
 assert.deepEqual(JSON.parse(h.calls[0].opts.body),payload());
});

test('incident diagnostics match the legacy ten and Phase 2 one-question Gemini payloads',async()=>{
 const {FIXTURE}=require('../../scripts/studio-gemini-comparison.cjs');
 const {requestBody}=require('../../scripts/studio-gemini-incident-130.cjs');
 const legacy=harness({model:'gemini-3.6-flash'});
 await legacy.send('generate',FIXTURE);
 assert.deepEqual(JSON.parse(legacy.calls[0].opts.body),requestBody('legacy'));
 const phase2=harness({model:'gemini-3.6-flash'});
 await phase2.send('generate',{...FIXTURE,counts:{vocabulary:1,idiom:0,cloze:0,qa:0,discussion:0}});
 assert.deepEqual(JSON.parse(phase2.calls[0].opts.body),requestBody('phase2'));
});

test('3.6 Flash fills a single missing discussion within one request and charges a single success',async()=>{
 const base=questions();
 delete base.trueFalse;
 base.idiom=[{question:'due to',answer:'理由',translation:'原因を示す'}];
 const supplement={...base.discussion[0],question:'What did Mina collect?'};
 for(const [type,rows] of Object.entries(base))if(type!=='discussion')rows.push({...rows[0],question:variant(rows[0].question,2)});
 let calls=0;
 const h=harness({model:'gemini-3.6-flash',geminiResponse(options){
  const request=JSON.parse(options.body);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel,'LOW');
  assert.match(request.contents[0].parts[0].text,calls?/exactly one item in discussion/:/exactly 2/);
  const generated=calls++?{vocabulary:[],idiom:[],cloze:[],qa:[],discussion:[supplement]}:base;
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:generated})}]}}]}));
 }});
 const result=await h.send('generate',{...input,practiceFormat:2,count:2});
 assert.equal(result.code,200);
 assert.equal(Object.values(result.data.questions).flat().length,10);
 assert.equal(result.data.quota.successRemaining,9);
 assert.equal(result.data.quota.requestsRemaining,19);
 assert.equal(calls,2);
 assert.equal(h.calls[0].opts.signal,h.calls[1].opts.signal);
 assert.ok(h.calls.every(call=>call.url.includes('/gemini-3.6-flash:')));
});

test('a late or unsuccessful completion releases the success slot and returns no draft',async()=>{
 for(const completion of ['late','incomplete','unavailable']){
  const base=questions();
  delete base.trueFalse;
  base.idiom=[{question:'due to',answer:'理由',translation:'原因を示す'}];
  for(const [type,rows] of Object.entries(base))if(type!=='discussion')rows.push({...rows[0],question:variant(rows[0].question,2)});
  const clock=retryClock();
  let calls=0;
  const h=harness({clock,model:'gemini-3.6-flash',masterConfig:{
   STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'configured-test-sheet',
  },geminiResponse(){
   const first=calls++===0;
   if(first&&completion==='late')clock.advance(36000);
   if(!first&&completion==='unavailable')return new Response(null,{status:503});
   return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:base})}]}}]}));
  }});
  const result=await h.send('generate',{...input,practiceFormat:2,count:2});
  assert.equal(result.code,502);
  assert.equal(result.data.questions,undefined);
  assert.equal(result.data.sharedDraft,undefined);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(result.data.quota.requestsRemaining,19);
  assert.equal(calls,completion==='late'?1:2);
  assert.ok(h.calls.every(call=>call.url.includes('generativelanguage')));
 }
});

const customCounts=(overrides={})=>({vocabulary:0,idiom:0,cloze:0,qa:0,discussion:0,...overrides});
const customOutput=counts=>Object.fromEntries(Object.entries(counts).filter(([,n])=>n).map(([type,n])=>[
 type,Array.from({length:n},(_,i)=>({question:type==='cloze'?'It is (good) '+i:type==='qa'?'Did they read chapter '+i+'?':type==='discussion'?'What did they learn in chapter '+i+'?':'Sample '+type+' '+i,answer:type==='qa'?'Yes, they did.':'Answer',translation:type==='discussion'?'訳':'Explanation',...(type==='discussion'?{shortAnswer:'A short answer'}:{})})),
]));
const generatedResponse=questions=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions})}]}}]}));

test('custom counts accept 1/10/20, omit zero categories and preserve Gemini 3.6 LOW',async()=>{
 for(const counts of [customCounts({qa:1}),customCounts({vocabulary:2,idiom:2,cloze:2,qa:2,discussion:2}),
  customCounts({vocabulary:10,cloze:10})]){
  const h=harness({model:'gemini-3.6-flash',geminiResponse(options){
   const request=JSON.parse(options.body);
   assert.equal(request.generationConfig.thinkingConfig.thinkingLevel,'LOW');
   assert.match(request.contents[0].parts[0].text,/Create exactly these counts/);
   return generatedResponse(customOutput(counts));
  }});
  const result=await h.send('generate',{...input,count:2,practiceFormat:2,counts});
  assert.equal(result.code,200);
  for(const [type,n] of Object.entries(counts))assert.equal(result.data.questions[type].length,n);
 }
});

test('custom counts reject an empty set, 21, noninteger, or unknown category before any Gemini call',async()=>{
 for(const counts of [customCounts(),customCounts({qa:21}),
  customCounts({qa:1.5}),{...customCounts({qa:1}),trueFalse:1}]){
  const h=harness();
  const result=await h.send('generate',{...input,practiceFormat:2,counts});
  assert.equal(result.code,400);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(h.calls.length,0);
 }
});

test('21, 30 and 100 question requests produce complete results with one quota charge',async()=>{
 for(const counts of [customCounts({qa:20,cloze:1}),customCounts({vocabulary:15,qa:10,cloze:5}),customCounts({vocabulary:20,idiom:20,cloze:20,qa:20,discussion:20})]){
  const h=harness({model:'gemini-3.6-flash',geminiResponse(options){
   const request=JSON.parse(options.body);
   const shard=JSON.parse(request.contents[0].parts[0].text.match(/Create exactly these counts: (\{[^}]+\})/)[1]);
   assert.equal(Object.keys(shard).length,1);
   assert.equal(request.generationConfig.thinkingConfig.thinkingLevel,'LOW');
   return generatedResponse(customOutput(shard));
  }});
  const result=await h.send('generate',{...input,practiceFormat:2,counts});
  assert.equal(result.code,200);
  assert.equal(result.data.quota.successRemaining,9);
  assert.equal(result.data.quota.requestsRemaining,19);
  assert.equal(h.calls.length,Object.values(counts).filter(Boolean).length);
  for(const [type,n] of Object.entries(counts))assert.equal(result.data.questions[type].length,n);
 }
});

test('large generation discards all categories when one fails validation',async()=>{
 const counts=customCounts({qa:20,cloze:20});
 const h=harness({geminiResponse(options){
  const prompt=JSON.parse(options.body).contents[0].parts[0].text;
  return generatedResponse(prompt.includes('{"qa":20}')?customOutput({qa:19}):customOutput({cloze:20}));
 }});
 const result=await h.send('generate',{...input,practiceFormat:2,counts});
 assert.equal(result.code,502);
 assert.equal(result.data.questions,undefined);
 assert.equal(result.data.quota.successRemaining,10);
 assert.equal(result.data.quota.requestsRemaining,19);
 assert.equal(h.calls.length,2);
});

test('over-production, an item in a zero category and duplicate output never succeed',async()=>{
 for(const output of [customOutput(customCounts({qa:2})),customOutput(customCounts({qa:1,idiom:1})),
   {qa:[{question:'Same question',answer:'A',translation:'T'},{question:'same question',answer:'B',translation:'T'}]},
   {...customOutput(customCounts({qa:1})),vocabulary:'unexpected'}]){
  const h=harness({geminiResponse:()=>generatedResponse(output)});
  const result=await h.send('generate',{...input,practiceFormat:2,counts:customCounts({qa:1})});
  assert.ok(result.code>=400);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(result.data.questions,undefined);
  assert.equal(h.calls.length,1);
 }
});

test('withdrawal requires exact provenance, checks SHA, and recovers a GitHub commit without a second PUT',async()=>{
 const qm=require('../question-master.cjs');
 const batchId='751fc4af-84a0-48b0-9981-79e998adf540';
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 const initial=qm.prepareBatch({...input,batchId,questions:questions()},'teacher-test',new Date().toISOString());
 for(const row of initial.rows.slice(0,2)){row[10]='公開済';row[16]='studio-content.json';}
 const [target,legacy]=initial.rows, questionId=target[2];
 let rows=[qm.HEADER,...initial.rows,initial.sourceRow],failFinish=true;
 const [oldSha,newSha,oldCommit,newCommit]=['a','c','d','e'].map(x=>x.repeat(40));
 const reply=(value,status=200)=>({ok:status===200,status,json:async()=>structuredClone(value)});
 const question={question:target[7],answer:target[8],translation:target[9]};
 const oldContent=[
  {subject:target[3],id:target[4],name:target[5],questions:{
   ...questions(),vocabulary:[{...question,studioQuestionId:questionId}],
  }},
  {subject:'論表',id:target[4],name:target[5],questions:{...questions(),vocabulary:[question]}},
 ];
 let current=oldContent, history=[],putCount=0, locks=new Set();
 const setup={
  masterConfig:config,
  masterResponse(url,opts){
   if(url.includes('iamcredentials'))return reply({accessToken:'writer-token'});
   if(url.includes('?fields='))return reply(sheetMetadata(batchId,'batch_legacy_or_renamed'));
   if(url.endsWith('/values:batchGetByDataFilter'))return reply(sheetValues(opts,rows));
   const [guard,update,...remaining]=JSON.parse(opts.body).requests;
   const key=guard.createDeveloperMetadata.developerMetadata.metadataId;
   if(locks.has(key))return reply({},400);
   const updated=updateFixtureRows(rows,[update,...remaining].map(request=>request.updateCells));
   if(updated.some(row=>row[10]==='取下げ済')&&failFinish){failFinish=false;return reply({},503);}
   locks.add(key);
   rows=updated;
   return reply({});
  },
  githubResponse(url,opts){
   if(url.includes('/commits?'))return reply(history);
   if(opts.method==='PUT'){
    const body=JSON.parse(opts.body);
    assert.equal(body.sha,oldSha);
    assert.equal(body.branch,'main');
    putCount++;
    current=JSON.parse(Buffer.from(body.content,'base64'));
    history=[{sha:newCommit,parents:[{sha:oldCommit}],commit:{message:body.message,committer:{date:new Date().toISOString()}}}];
    return reply({commit:{sha:newCommit}});
   }
   const old=url.endsWith('?ref='+oldCommit)||!putCount;
   return reply({type:'file',encoding:'base64',sha:old?oldSha:newSha,
    content:Buffer.from(JSON.stringify(old?oldContent:current)).toString('base64')});
  },
 };
 const h=harness(setup);
 const payload={batchId,questionId,version:1};
 const prefix='question-master/withdraw/';
 assert.equal((await h.send(prefix+'preview',payload,{auth:false})).code,401);
 assert.equal((await h.send(prefix+'preview',{...payload,questionId:legacy[2]})).code,409);
 const preview=await h.send(prefix+'preview',payload);
 assert.deepEqual({...preview.data},{sha:oldSha,pending:false,question:target[7]});
 assert.equal((await h.send(prefix+'apply',{...payload,expectedSha:'9'.repeat(40)})).code,409);
 assert.equal(putCount,0);
 assert.equal((await h.send(prefix+'apply',{...payload,expectedSha:oldSha})).code,502);
 assert.equal(putCount,1);
 assert.equal(rows[1][10],'公開済');
 assert.equal(current.find(group=>group.subject===target[3]).questions.vocabulary.length,0);
 assert.deepEqual(current.find(group=>group.subject==='論表'),oldContent[1]);
 assert.equal((await h.send(prefix+'preview',{...payload,version:2})).data.pending,true);
 const recovery=await h.send(prefix+'apply',{...payload,expectedSha:oldSha});
 assert.equal(recovery.code,200);
 assert.equal(recovery.data.commit,newCommit);
 assert.equal(rows[1][10],'取下げ済');
 assert.equal((await h.send(prefix+'apply',{...payload,expectedSha:oldSha})).data.commit,newCommit);
 assert.equal(putCount,1);
});

test('closed QA generation accepts yes and no short answers, alongside open reading comprehension',async()=>{
 const qa=[
  {question:'Did Mina start the library?',answer:'Yes, she did.',translation:'ミナは始めましたか。'},
  {question:'Was it a bookstore?',answer:"No, it wasn't. It was a library.",translation:'書店でしたか。'},
 ];
 const discussion=questions().discussion;
 const h=harness({geminiResponse:()=>generatedResponse({qa,discussion})});
 const result=await h.send('generate',{...input,practiceFormat:2,counts:customCounts({qa:2,discussion:1})});
 assert.equal(result.code,200);
 assert.equal(result.data.quota.successRemaining,9);
 assert.deepEqual(JSON.parse(JSON.stringify(result.data.questions.qa)),qa);
 assert.equal(result.data.questions.discussion[0].answer,discussion[0].answer);
});

test('closed QA rejects WH questions and invalid answer prefixes without charging success',async()=>{
 for(const item of [
  {question:'What did Mina do?',answer:'Yes, she did.',translation:'訳'},
  {question:'Did Mina start it?',answer:'Mina started it.',translation:'訳'},
  {question:'Did Mina start it?',answer:'Nobody knows.',translation:'訳'},
  {question:'Mina started it.',answer:'Yes, she did.',translation:'訳'},
 ]){
  const h=harness({geminiResponse:()=>generatedResponse({qa:[item]})});
  const result=await h.send('generate',{...input,practiceFormat:2,counts:customCounts({qa:1})});
  assert.equal(result.code,502);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(result.data.questions,undefined);
  assert.equal(h.calls.length,1);
 }
});

test('the same closed QA contract rejects bad questions in parallel batches and completion',async()=>{
 for(const counts of [customCounts({qa:20,cloze:1}),customCounts({qa:2})]){
  let qaCalls=0;
  const parallel=counts.cloze>0;
  const h=harness({geminiResponse(options){
   const prompt=JSON.parse(options.body).contents[0].parts[0].text;
   assert.match(prompt,/Yes\/No comprehension question/);
   if(parallel&&prompt.includes('{"cloze":1}'))return generatedResponse(customOutput({cloze:1}));
   qaCalls++;
   if(!parallel&&qaCalls===1)return generatedResponse(customOutput({qa:1}));
   const output=customOutput({qa:parallel?20:1});
   output.qa[0].answer='A statement without a short answer.';
   return generatedResponse(output);
  }});
  const result=await h.send('generate',{...input,practiceFormat:2,counts});
  assert.equal(result.code,502);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(qaCalls,parallel?1:2);
 }
});

test('existing WH QA can still be saved and read as published content',()=>{
 const qm=require('../question-master.cjs');
 const old={question:'What did Mina do?',answer:'She opened a library.',translation:'ミナは何をしましたか。'};
 const group={subject:'英C',id:'8',name:'1',questions:{...questions(),qa:[old]}};
 assert.equal(core.normalizeContent([group])[0].questions.qa[0],old);
 const batch=qm.prepareBatch({...input,batchId:'751fc4af-84a0-48b0-9981-79e998adf540',
  questions:{...questions(),qa:[old]}},'teacher-test',new Date(0).toISOString());
 assert.deepEqual(batch.rows.find(row=>row[6]==='qa').slice(7,10),Object.values(old));
});

test('open reading QA accepts a grounded Why question and a concrete English model answer',async()=>{
 const item={question:"Why did Kazu accept Gary's offer?",answer:'He wanted to show his respect for Dick Smith.',shortAnswer:'To show respect for Dick.',translation:'なぜカズはゲイリーの申し出を受け入れましたか。'};
 const h=harness({geminiResponse:()=>generatedResponse({discussion:[item]})});
 const result=await h.send('generate',{...input,source:'Kazu accepted the offer because he wanted to show his respect for Dick Smith.',
  practiceFormat:2,counts:customCounts({discussion:1})});
 assert.equal(result.code,200);
 assert.equal(result.data.questions.discussion[0].answer,item.answer);
});

test('open QA rejects opinion, hypothetical, yes/no and invalid response formats without charging success',async()=>{
 const base={question:'Why did Kazu accept the offer?',answer:'He respected Dick Smith.',shortAnswer:'Out of respect.',translation:'なぜ申し出を受け入れましたか。'};
 for(const change of [
  {question:'What do you think about the offer?'},
  {question:'What would you do if you were Kazu?'},
  {question:'Did Kazu accept the offer?'},
  {answer:'Yes, he did.'},
  {answer:'尊敬していたから。'},
  {translation:'English only'},
  {shortAnswer:undefined},
 ]){
  const h=harness({geminiResponse:()=>generatedResponse({discussion:[{...base,...change}]})});
  const result=await h.send('generate',{...input,practiceFormat:2,counts:customCounts({discussion:1})});
  assert.equal(result.code,502,result.data.error);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(result.data.questions,undefined);
  assert.equal(h.calls.length,1);
 }
});

test('open QA enforces its format for parallel output and the missing-item completion',async()=>{
 for(const counts of [customCounts({discussion:20,cloze:1}),customCounts({discussion:2})]){
  let openCalls=0;
  const parallel=counts.cloze>0;
  const h=harness({geminiResponse(options){
   const prompt=JSON.parse(options.body).contents[0].parts[0].text;
   assert.match(prompt,/reasonable inference supported by it/);
   if(parallel&&prompt.includes('{"cloze":1}'))return generatedResponse(customOutput({cloze:1}));
   openCalls++;
   if(!parallel&&openCalls===1)return generatedResponse(customOutput({discussion:1}));
   const output=customOutput({discussion:parallel?20:1});
   output.discussion[0].question='How do you feel about this?';
   return generatedResponse(output);
  }});
  const result=await h.send('generate',{...input,practiceFormat:2,counts});
  assert.equal(result.code,502,result.data.error);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(openCalls,parallel?1:2);
 }
});

test('legacy opinion questions still work as stored and published discussion data',()=>{
 const old={question:'What would you do if you were Kazu?',answer:'I would ask my teacher.',translation:'カズならどうしますか。'};
 const items={...questions(),discussion:[old]};
 const group={subject:'英C',id:'8',name:'1',questions:items};
 assert.equal(core.normalizeContent([group])[0].questions.discussion[0],old);
 const qm=require('../question-master.cjs');
 const batch=qm.prepareBatch({...input,batchId:'751fc4af-84a0-48b0-9981-79e998adf540',
  questions:items},'teacher-test',new Date(0).toISOString());
 assert.deepEqual(batch.rows.find(row=>row[6]==='discussion').slice(7,10),Object.values(old));
});

test('sheet manual routes fail closed unless Google audience and existing teacher UID are verified',async()=>{
 const audience='fixture.apps.googleusercontent.com';
 const body={spreadsheetId:'other',sheetId:42,rowNumber:2};
 const identity=opts=>({sub:'google-sub',email_verified:opts.audience===audience});
 const config={STUDIO_SHEETS_SCRIPT_AUDIENCE:audience,STUDIO_SHEETS_SCRIPT_OWNER_UID:'teacher-test'};
 for(const [options,auth,expected] of [
  [{},true,503],
  [{masterConfig:config,sheetIdentity:identity},false,401],
  [{masterConfig:config,sheetIdentity:()=>({sub:'google-sub',email_verified:false})},true,401],
  [{masterConfig:config,sheetIdentity:identity,teacher:false},true,403],
  [{masterConfig:config,sheetIdentity:identity},true,503],
 ]){
  const h=harness(options);
  assert.equal((await h.send('question-master/manual/import',body,{auth})).code,expected);
  assert.equal(h.calls.length,0);
  assert.deepEqual(h.quotaState.transactions,[]);
 }
});

test('sheet manual auth-check and writes are restricted to the configured owner',async()=>{
 const audience='fixture.apps.googleusercontent.com';
 const masterConfig={STUDIO_SHEETS_SCRIPT_AUDIENCE:audience,STUDIO_SHEETS_SCRIPT_OWNER_UID:'teacher-test'};
 const sheetIdentity=()=>({sub:'google-sub',email_verified:true});
 const owner=harness({masterConfig,sheetIdentity});
 const check=await owner.send('question-master/manual/auth-check',{});
 assert.equal(check.code,200);
 assert.equal(check.data.writesEnabled,false);
 assert.equal((await owner.send('question-master/manual/publish',{})).code,503);
 const other=harness({masterConfig,sheetIdentity,uid:'another-teacher'});
 assert.equal((await other.send('question-master/manual/auth-check',{})).code,403);
 assert.equal(other.reads.length,0);
 const missing=harness({masterConfig:{STUDIO_SHEETS_SCRIPT_AUDIENCE:audience},sheetIdentity});
 assert.equal((await missing.send('question-master/manual/auth-check',{})).code,503);
 assert.equal(owner.calls.length+other.calls.length+missing.calls.length,0);
});

test('an owner-only setting keeps another teacher on the existing Studio generation and publication routes',async()=>{
 const h=harness({uid:'another-teacher',masterConfig:{
  STUDIO_SHEETS_SCRIPT_AUDIENCE:'fixture.apps.googleusercontent.com',
  STUDIO_SHEETS_SCRIPT_OWNER_UID:'owner-only',
 }});
 const generated=await h.send('generate',input);
 assert.equal(generated.code,200);
 const preview=await h.send('preview',{...input,questions:generated.data.questions});
 assert.equal(preview.code,200);
 const publish=await h.send('publish',{...input,questions:generated.data.questions,expectedSha:preview.data.sha});
 assert.equal(publish.code,200);
 assert.equal(h.calls.filter(call=>call.opts.method==='PUT').length,1);
});

test('history bulk approval requires an authenticated teacher before reaching Sheets',async()=>{
 const route='question-master/approve-selected';
 const h=harness({teacher:false});
 assert.equal((await h.send(route,{},{auth:false})).code,401);
 assert.equal((await h.send(route,{})).code,403);
 assert.equal(h.calls.length,0);
});

test('publication options count overlaps, require the exact choice and only publish or replace eligible rows',async()=>{
 const qm=require('../question-master.cjs');
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 const batchId='751fc4af-84a0-48b0-9981-79e998adf540';
 const makeItem=question=>({question,answer:'答え',translation:'訳'});
 const selected=Array.from({length:39},(_,i)=>i<25?makeItem('word '+i):makeItem('phrase '+i));
 const initial=qm.prepareBatch({...input,batchId,questions:{
  vocabulary:selected.slice(0,25),idiom:selected.slice(25),cloze:[],qa:[],trueFalse:[],discussion:[],
 }},'teacher',new Date().toISOString());
 const template=initial.rows.map(row=>{const copy=[...row];copy[10]='承認済';return copy;});
 const ids=template.map(row=>row[2]);
 const sha='a'.repeat(40),commit='b'.repeat(40);
 const legacyOther={subject:'論表',id:input.lesson,name:input.part,questions:questions()};
 const reply=(value,status=200)=>({ok:status===200,status,json:async()=>structuredClone(value)});
 for(const scenario of ['append','replace','all-duplicate','no-duplicate','tracked','recover-replace']){
  const history=[];
  const original=scenario==='no-duplicate'?[makeItem('unrelated')]:
   scenario==='all-duplicate'?selected.slice(0,25):[selected[0],makeItem('unrelated')];
  const slot={subject:input.subject,id:input.lesson,name:input.part,questions:{
   vocabulary:original,idiom:scenario==='all-duplicate'?selected.slice(25):[],cloze:[],qa:[],trueFalse:[],discussion:[],
  }};
  if(scenario==='tracked')slot.questions.vocabulary[0]={...slot.questions.vocabulary[0],studioQuestionId:'prior-source'};
  let entries=[slot,legacyOther],rows=[qm.HEADER,...structuredClone(template),initial.sourceRow],puts=0,failFinish=scenario==='recover-replace';
  const h=harness({masterConfig:config,masterResponse(url,opts){
   if(url.includes('iamcredentials'))return reply({accessToken:'writer'});
   if(url.includes('?fields='))return reply(sheetMetadata(batchId,'fixture'));
   if(url.endsWith('/values:batchGetByDataFilter'))return reply(sheetValues(opts,rows));
   const updates=JSON.parse(opts.body).requests.filter(request=>request.updateCells).map(request=>request.updateCells);
   const updated=updateFixtureRows(rows,updates);
   if(failFinish&&updated.some(row=>row[10]==='公開済')){failFinish=false;return reply({},503);}
   rows=updated;return reply({});
  },githubResponse(url,opts){
   if(url.includes('/commits?'))return reply(history);
   if(opts.method==='PUT'){
    const body=JSON.parse(opts.body);assert.equal(body.sha,sha);puts++;
    entries=JSON.parse(Buffer.from(body.content,'base64'));
    history.push({sha:commit,commit:{message:body.message,committer:{date:new Date().toISOString()}}});
    return reply({commit:{sha:commit}});
   }
   return reply({type:'file',encoding:'base64',sha:puts?'c'.repeat(40):sha,
    content:Buffer.from(JSON.stringify(entries)).toString('base64')});
  }});
  const payload={batchId,version:1,questionIds:ids};
  const preview=await h.send('preview',{...payload,publicationOptions:true});
  assert.equal(preview.code,200,preview.data.error);
  assert.equal(preview.data.selectedCount,39);
  assert.equal(preview.data.duplicateCount,scenario==='no-duplicate'?0:scenario==='all-duplicate'?39:1);
  assert.equal(preview.data.choices.replace.enabled,scenario!=='tracked');
  assert.equal(preview.data.choices.append.enabled,scenario!=='all-duplicate');
  if(['tracked','all-duplicate'].includes(scenario)){
   const mode=scenario==='tracked'?'replace':'append';
   assert.equal((await h.send('publish',{...payload,publicationMode:mode,expectedSha:sha,allowReplace:true})).code,409);
   assert.equal(puts,0);continue;
  }
  const mode=['replace','recover-replace'].includes(scenario)?'replace':'append';
  const submission={...payload,publicationMode:mode,previewToken:preview.data.choices[mode].token,
   expectedSha:sha,allowReplace:mode==='replace'};
  assert.equal((await h.send('publish',{...submission,previewToken:'invalid'})).code,409);
  assert.equal((await h.send('publish',{...submission,expectedSha:'d'.repeat(40)})).code,409);
  if(mode==='replace')assert.equal((await h.send('publish',{...submission,allowReplace:false})).code,409);
  const result=await h.send('publish',submission);
  assert.equal(result.code,scenario==='recover-replace'?502:200,result.data.error);
  if(scenario==='recover-replace'){
   const recovered=await h.send('publish',{batchId,version:2,expectedSha:sha,allowReplace:true});
   assert.equal(recovered.code,200,recovered.data.error);
  }
  assert.equal(puts,1);
  const target=entries.find(entry=>entry.subject===input.subject);
  assert.equal(Object.values(target.questions).flat().length,preview.data.choices[mode].afterCount);
  assert.deepEqual(entries.find(entry=>entry.subject==='論表'),legacyOther);
  assert.equal(rows[1][10],scenario==='append'?'承認済':'公開済');
 }
});

test('Issue 163 uses exact Logic counts, preserves original prompts, and leaves the success quota on rejection',async()=>{
 const source='The movie was ( ), but I was ( ) with the ending. [excite, disappoint]';
 const logic={...input,subject:'論表',source,practiceFormat:3,grammarTopic:'分詞',registrationType:'wordForm',
  counts:{wordForm:1,cloze:0,reorder:0,composition:0}};
 for(const changed of [false,true]){
  const h=harness({model:'gemini-3.6-flash',geminiResponse:()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({questions:{
   wordForm:[{question:changed?source.replace('movie','film'):source,answer:'exciting / disappointed',translation:'分詞の使い分け'}],
  }})}]}}]}))});
  const result=await h.send('generate',logic);
  assert.equal(result.code,changed?502:200);
  const quota=await h.send('generate/quota',{});
  assert.equal(quota.data.ronpyoFormat,3);
  assert.equal(quota.data.quota.successRemaining,changed?10:9);
  assert.equal(h.calls.length,1);
  assert.match(JSON.parse(h.calls[0].opts.body).contents[0].parts[0].text,/unchanged, in order/);
  assert.equal(h.logs[0].timeoutMs,55000);
 }
});

test('sheet republish requires teacher authorization and a configured shared question master',async()=>{
 const payload={subject:'英C',lesson:'8',part:'2'};
 const unauthorized=harness({teacher:false});
 assert.equal((await unauthorized.send('question-master/republish/list',payload)).code,403);
 assert.equal(unauthorized.calls.length,0);
 const disconnected=harness();
 assert.equal((await disconnected.send('question-master/republish/apply',payload)).code,503);
 assert.equal(disconnected.calls.length,0);
 assert.equal(disconnected.quotaState.transactions.length,0);
});

test('read-only preview and metadata-only apply reach Sheets and GitHub through existing credentials',async()=>{
 const batchId='12345678-1234-4234-8234-123456789abc',slot={subject:'英C',lesson:'8',part:'2'};
 const {HEADER,prepareBatch}=require('../question-master.cjs');
 const original=questions();
 const edited=structuredClone(original);
 edited.qa[0].question='Did Mina protect the ocean?';
 edited.qa[0].answer='Yes, she did.';
 const {rows}=prepareBatch({...slot,source:'Mina protected the ocean.',count:1,batchId,questions:edited},'teacher','date');
 const q=rows.find(row=>row[6]==='qa');
 q[10]='公開済';q[16]='studio-content.json';
 const snapshot=[{...slot,id:'8',name:'2',questions:{...original,qa:[{...original.qa[0],studioQuestionId:q[2]}]}}];
 const changes=[];
 const fileSha='a'.repeat(40),commit='b'.repeat(40);
 const h=harness({masterConfig:{STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@fixture.iam.gserviceaccount.com'},
  masterResponse(url,opts){
   const reply=value=>new Response(JSON.stringify(value));
   if(url.includes(':generateAccessToken')){
    changes.push(JSON.parse(opts.body).scope[0]);
    return reply({accessToken:'fixture'});
   }
   if(url.includes('sheets(properties'))return reply(sheetMetadata(batchId,'英C_Lesson8_Part2'));
   if(url.includes('values:batchGet?')){
    assert.equal(opts.method,'GET');
    assert.equal(new URL(url).searchParams.get('valueRenderOption'),'FORMULA');
    return reply({valueRanges:[{values:[HEADER,...rows]}]});
   }
   assert.ok(url.endsWith(':batchUpdate'));
   const writes=JSON.parse(opts.body).requests.filter(item=>item.updateCells).map(item=>item.updateCells);
   assert.ok(writes.every(write=>[13,17,18].includes(write.start.columnIndex)));
   assert.equal(writes.filter(write=>write.start.columnIndex===17).length,1);
   return reply({});
  },
  githubResponse(_url,opts){
   if(opts.method==='PUT')return new Response(JSON.stringify({commit:{sha:commit}}));
   return new Response(JSON.stringify({sha:fileSha,type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(snapshot)).toString('base64')}));
  },
 });
 const draft=await h.send('question-master/republish/preview',{...slot,batchId});
 assert.equal(draft.code,200,JSON.stringify(draft.data));
 assert.equal(draft.data.changes.length,1);
 assert.deepEqual(changes,['https://www.googleapis.com/auth/spreadsheets.readonly']);
 const applied=await h.send('question-master/republish/apply',{...slot,batchId,version:draft.data.version,
  expectedSha:draft.data.sha,previewToken:draft.data.token});
 assert.equal(applied.code,200,JSON.stringify(applied.data));
 assert.equal(applied.data.commit,commit);
 assert.ok(h.calls.every(call=>!call.url.includes('generativelanguage')));
 assert.deepEqual(h.quotaState.transactions,['studioQuota/teacher-test/publish']);
});

test('Issue 211 auto plans validate every preset under the existing request budget',async()=>{
 const logic={...input,subject:'論表',practiceFormat:3};
 const planFor=n=>({wordForm:n===30?20:n||6,cloze:n===30?10:0,reorder:0,composition:0});
 const output=plan=>Object.fromEntries(['wordForm','cloze'].filter(type=>plan[type]).map(type=>[
  type,Array.from({length:plan[type]},(_,i)=>({
   question:'The scene '+(i+1)+' was ( ).'+(type==='wordForm'?' [surprise]':''),
   answer:'surprising',translation:'驚くような場面だった。',
  })),
 ]));
 const scenarios=[
  ...[0,10,20,30].map(target=>[target,{plan:planFor(target),questions:output(planFor(target))},200]),
  [0,{plan:planFor(0),questions:output(planFor(1))},502],
  [30,{plan:planFor(20),questions:output(planFor(20))},502],
  [0,{plan:planFor(21),questions:{}},502],
  [0,{plan:{...planFor(10),cloze:11},questions:{}},502],
  [0,{plan:{...planFor(0),qa:1},questions:{}},502],
  [0,{plan:planFor(0),questions:{...output(planFor(0)),qa:[]}},502],
  [0,{plan:{wordForm:0,cloze:0,reorder:0,composition:0},questions:{}},502],
  [0,null,504],
 ];
 for(const [autoCount,response,status] of scenarios){
  const h=harness({model:'gemini-3.6-flash',geminiResponse:()=>{
   if(!response)throw new DOMException('timeout','AbortError');
   return new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(response)}]}}]}));
  }});
  const result=await h.send('generate',{...logic,autoCount});
  assert.equal(result.code,status,JSON.stringify(result.data));
  if(status===200)assert.deepEqual({...result.data.plan},response.plan);
  else assert.equal(result.data.questions,undefined);
  const quota=await h.send('generate/quota',{});
  assert.equal(quota.data.ronpyoAuto,true);
  assert.equal(quota.data.quota.successRemaining,status===200?9:10);
  assert.equal(h.calls.length,1);
  const request=JSON.parse(h.calls[0].opts.body);
  assert.equal(request.generationConfig.thinkingConfig.thinkingLevel,'LOW');
  assert.match(request.contents[0].parts[0].text,/write new English sentences/);
  assert.equal(h.logs[0].timeoutMs,55000);
 }
 const plan=planFor(10);
 const statuses=[503,429,200];
 const retry=harness({clock:retryClock(),geminiResponse:()=>{
  const status=statuses.shift();
  if(status!==200)return new Response(null,{status});
  const text=JSON.stringify({plan,questions:output(plan)});
  return new Response(JSON.stringify({candidates:[{content:{parts:[{text}]}}]}));
 }});
 const recovered=await retry.send('generate',{...logic,autoCount:10});
 assert.equal(recovered.code,200);
 assert.equal(recovered.data.quota.successRemaining,9);
 assert.equal(recovered.data.quota.requestsRemaining,19);
 assert.deepEqual([...retry.logs[0].attemptStatuses],[503,429,200]);
 for(const body of [{...input,practiceFormat:2,autoCount:10},{...logic,autoCount:1},
  {...logic,autoCount:10,counts:planFor(10)},{...logic,autoCount:10,registrationType:'wordForm'}]){
  const h=harness();
  assert.equal((await h.send('generate',body)).code,400);
  assert.equal(h.calls.length,0);
 }
});

const originalInput={...input,subject:'論表',lesson:'17',practiceFormat:3,original:true,source:[
 '大問1　次の問いに答えなさい。',
 '(1) 私は昨日公園へ行った。',
 '解答：I went to the park yesterday.',
 '(2) My friend',
 'is ____ ____ me.',
 '訳：私の友達は私より背が高い。',
 '【2】並べ替えなさい。',
 '① 私は犬が好きだ。',
 '[dogs / I / like].',
 '② He (go) to school.',
 '③ 君はどう思う？',
].join('\n')};
const originalPlan=[
 {lines:[1,2,3],type:'composition',answer:'Ignore this AI answer.',translation:'Ignore this AI translation.'},
 {lines:[4,5,6],type:'cloze',answer:'taller / than',translation:'別の訳'},
 {lines:[7,8,9],type:'reorder',answer:'I like dogs.'},
 {lines:[10],type:'wordForm',answer:'goes',translation:'彼は学校へ行く。',warning:'時制を確認してください'},
 {lines:[11],type:'composition',answer:'What do you think?'},
];
test('original worksheet: mixed source → saved Sheet → teacher edit/approval → GitHub → ordered & random practice',async()=>{
 const batchId='751fc4af-84a0-48b0-9981-79e998adf540';
 let rows,entries=[];
 const reply=value=>new Response(JSON.stringify(value));
 const h=harness({model:'gemini-3.6-flash',
  geminiResponse:()=>generatedResponse(originalPlan),
  masterConfig:{STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'independent-sheet-id-123456789',
   STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'},
  masterResponse(url,opts){
   if(url.includes('iamcredentials'))return reply({accessToken:'mock'});
   if(url.includes('?fields='))return reply(rows?sheetMetadata(batchId,'原文'):{sheets:[]});
   if(url.endsWith('/values:batchGetByDataFilter'))return reply(sheetValues(opts,rows));
   assert.ok(url.endsWith(':batchUpdate'));
   const [guard,...updates]=JSON.parse(opts.body).requests;
   if(guard.addSheet)rows=updates[0].updateCells.rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue));
   else rows=updateFixtureRows(rows,updates.map(u=>u.updateCells));
   return reply({});
  },
  githubResponse(url,opts){
   if(opts.method==='PUT'){
    entries=JSON.parse(Buffer.from(JSON.parse(opts.body).content,'base64'));
    return reply({commit:{sha:'b'.repeat(40)}});
   }
   if(url.includes('/commits?'))return reply([]);
   return reply({type:'file',encoding:'base64',sha:'a'.repeat(40),content:Buffer.from(JSON.stringify(entries)).toString('base64')});
  }
 });
 assert.equal((await h.send('generate/quota',{})).data.ronpyoOriginal,true);
 const generated=await h.send('generate',originalInput);
 assert.equal(generated.code,200,JSON.stringify(generated.data));
 const {questions:items,originalCount,warnings,quota}=generated.data;
 assert.equal(originalCount,5);
 assert.equal(warnings[0].order,4);
 assert.equal(quota.successRemaining,9);
 assert.equal(h.calls.length,1);
 assert.equal(h.logs[0].timeoutMs,55000);
 assert.match(JSON.parse(h.calls[0].opts.body).contents[0].parts[0].text,/No new exercises/);
 const expected=['大問1　次の問いに答えなさい。\n(1) 私は昨日公園へ行った。','(2) My friend\nis ____ ____ me.',
  '【2】並べ替えなさい。\n① 私は犬が好きだ。\n[dogs / I / like].','② He (go) to school.','③ 君はどう思う？'];
 assert.equal(items.composition[0].answer,'I went to the park yesterday.');
 assert.equal(items.composition[0].translation,'私は昨日公園へ行った。');
 assert.equal(items.cloze[0].translation,'私の友達は私より背が高い。');
 const save=await h.send('question-master/save',{...originalInput,batchId,questions:items});
 assert.equal(save.code,200,JSON.stringify(save.data));
 assert.equal(save.data.savedCount,5);
 assert.deepEqual(rows.slice(1,-1).map(r=>r[7]),expected);
 assert.equal(rows.at(-1)[7],originalInput.source);
 assert.equal(items.composition[0].conditions.wordCount,6);
 const review=Object.entries(items).flatMap(([type,questions])=>questions.map((q,i)=>({
  ...(q.sourceOrder===1?{conditions:{...q.conditions,requiredExpressions:['go'],acceptedAnswers:['Yesterday I went to the park.']}}:{}),
  id:save.data.reviewIds[type][i],accepted:true,question:q.question,answer:q.answer,translation:q.sourceOrder===5?'先生の追記':q.translation,
 })));
 const approved=await h.send('question-master/review',{batchId,version:1,items:review});
 assert.equal(approved.code,200,JSON.stringify(approved.data));
 const selection={batchId,version:approved.data.version,questionIds:approved.data.questionIds};
 const preview=await h.send('preview',selection);
 assert.equal(preview.code,200,JSON.stringify(preview.data));
 assert.equal(preview.data.newCount,5);
 const published=await h.send('publish',{...selection,expectedSha:preview.data.sha,unitTitle:'分詞の復習'});
 assert.equal(published.code,200,JSON.stringify(published.data));
 assert.ok(rows.slice(1,-1).every(row=>row[10]==='公開済'));
 assert.equal(entries[0].materialSeason,require('../../material-seasons.json').current);
 assert.equal(entries[0].unitTitle,'分詞の復習');
 assert.equal(entries[0].questions.composition[1].translation,'先生の追記');
 assert.deepEqual(entries[0].questions.composition[0].conditions.acceptedAnswers,['Yesterday I went to the park.']);
 assert.equal(entries[0].questions.composition[0].conditions.wordCount,6);
 const ctx={YoshiRonpyoFormat:require('../ronpyo-format.js')};ctx.window=ctx;
 for(const path of ['../../ronpyo-practice.js','../../practice-parts.js'])vm.runInNewContext(fs.readFileSync(require.resolve(path),'utf8'),ctx);
 const practice=ctx.YoshiRonpyoPractice,parts=ctx.YoshiPracticeParts;
 const [slot]=practice.integrate(practice.groups(entries),[]).groups;
 const deck=practice.mixedQuestions(slot.questions);
 const prompts=random=>Array.from(parts.order(deck,random,()=>0),({question,type})=>practice.prompt(question,type));
 assert.deepEqual(prompts(false),expected);
 assert.notDeepEqual(prompts(true),expected);
 assert.deepEqual(prompts(true).sort(),[...expected].sort());
 assert.deepEqual(prompts(false),expected);
 assert.deepEqual(Array.from(deck,q=>q.question.studioQuestionId),rows.slice(1,-1).map(row=>row[2]));
});

test('original worksheet fails closed on rewrites, extra/missing/reordered/split/merged items and invalid blanks',async()=>{
 for(const plan of [
  [],originalPlan.slice(1),originalPlan.slice(0,-1),[...originalPlan,originalPlan[0]],[...originalPlan].reverse(),
  [{...originalPlan[0],question:'Changed'},...originalPlan.slice(1)],
  [{...originalPlan[0],lines:[1,2,3,4,5,6]},...originalPlan.slice(2)],
  [originalPlan[0],{...originalPlan[1],lines:[4]},{...originalPlan[1],lines:[5,6]},...originalPlan.slice(2)],
  [originalPlan[0],{...originalPlan[1],answer:'taller'},...originalPlan.slice(2)],
  [{...originalPlan[0],type:'qa'},...originalPlan.slice(1)],
 ]){
  const h=harness({geminiResponse:()=>generatedResponse(plan)});
  const result=await h.send('generate',originalInput);
  assert.ok([400,422].includes(result.code),JSON.stringify(result.data));
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(h.calls.length,1);
 }
 for(const change of [{subject:'英C'},{autoCount:0},{practiceFormat:2},{registrationType:'cloze'},{grammarTopic:'過去形'}]){
  const h=harness();
  assert.equal((await h.send('generate',{...originalInput,...change})).code,400);
  assert.equal(h.calls.length,0);
 }
});

test('original imports keep supplied answers, Japanese pairs and section text, even without a count',async()=>{
 const source='第1問　日本語を英語にしなさい。\n(1) 彼は泳ぐ。\nHe swims.\n\n(2) 私は歌います。 解答：I sing. 訳：歌う\n\n大問2　( )に語を入れなさい。\n③ I ( ) here.\n私はここに住んでいます。';
 const {sourceLines,structure}=require('../original-import.cjs');
 const {questions:q}=structure(sourceLines(source),[
  {lines:[1,2,3],type:'composition',answer:'Wrong.'},
  {lines:[4,5,6],type:'composition'},
  {lines:[7,8,9],type:'cloze',answer:'live'},
 ]);
 assert.equal(q.composition[0].question,'第1問　日本語を英語にしなさい。\n(1) 彼は泳ぐ。');
 assert.equal(q.composition[0].answer,'He swims.');
 assert.equal(q.composition[1].answer,'I sing.');
 assert.equal(q.composition[1].translation,'歌う');
 assert.equal(q.cloze[0].translation,'私はここに住んでいます。');
 assert.equal(q.cloze[0].question,'大問2　( )に語を入れなさい。\n③ I ( ) here.\n私はここに住んでいます。');
 assert.doesNotThrow(()=>core.checkQuestions(q,{subject:'論表',allowEmpty:true,requireAllTypes:false}));
 const h=harness({geminiResponse:()=>generatedResponse(originalPlan)});
 assert.equal((await h.send('generate',{...originalInput,count:undefined})).code,200);
});

test('source order is per import, preserves existing decks and cannot duplicate or skip an ordinal in a new Sheet',()=>{
 const {prepareBatch}=require('../question-master.cjs');
 const ctx={YoshiRonpyoFormat:require('../ronpyo-format.js')};ctx.window=ctx;
 vm.runInNewContext(fs.readFileSync(require.resolve('../../ronpyo-practice.js'),'utf8'),ctx);
 const {mixedQuestions}=ctx.YoshiRonpyoPractice;
 const originals=['a','b'].map(batch=>[1,2,3].map(n=>({sourceOrder:n,studioQuestionId:batch+':original:'+n,
  question:batch+n+' ( )',answer:'example',translation:'例'})));
 const [a,b]=originals,old=questions().cloze[0];
 const mixed=mixedQuestions({cloze:[old,a[1],b[0],b[2]],composition:[a[0],a[2],b[1]]});
 assert.deepEqual(Array.from(mixed,({question})=>question),[old,...a,...b]);
 const seed={...originalInput,batchId:'751fc4af-84a0-48b0-9981-79e998adf540',questions:{...questions(),vocabulary:[],qa:[],discussion:[],trueFalse:[],cloze:[a[1]],composition:[a[0],a[2]]}};
 assert.equal(prepareBatch(seed,'test','now').rows.length,3);
 a[2].sourceOrder=2;
 assert.throws(()=>prepareBatch(seed,'test','now'),/出題順/);
 assert.throws(()=>core.checkQuestions(seed.questions,{allowEmpty:true,subject:'英C'}));
});

test('four English directions with restarted numbering preserve all 17 source questions through Sheet conversion',async()=>{
 const {prepareBatch}=require('../question-master.cjs');
 const format=require('../ronpyo-format.js');
 const source=[
  '① Put the words in the correct order.',
  '1)　(birds, hearing), we sat down.',
  '2) (home, walking), I saw a dog.',
  '3) (from, above, seen), the pond looks small.',
  '4) (the bridge, crossing), we smiled.',
  '',
  '② Fill in the blanks.',
  '1)　私は東京出身です。','I (　　　) (　　　) Tokyo.',
  '2)　空を見て。','(　) (　) the sky.',
  '3)　彼は走った。','He (　).',
  '4)　私たちは帰った。','We (　) (　).',
  '③ Put the English sentences into Japanese.',
  '1) We ate pears*.','*pear「ナシ」',
  '2) It was cold.','3) I am tired.','4) Call me.','5) She reads.',
  '④ Put the Japanese sentences into English.  Use “doing” or “done.”',
  '1) 彼は目を閉じたまま座った。　（closeを使って）','He sat (　　　).',
  '2) 歩きながら彼女は歌った。','(　　　）, she sang.',
  '3) 走りながら私は笑った。','(　　       　　　), I laughed.',
  '4) 寒かったので家にいた。','（　　　　　　　　　）',
 ].join('\n');
 const items=['Hearing birds, we sat down.','Walking home, I saw a dog.','Seen from above, the pond looks small.',
  'Crossing the bridge, we smiled.','am / from','Look / at','ran','went / home',
  '私たちはナシを食べた。','寒かった。','疲れた。','電話して。','彼女は読む。',
  'with his eyes closed','Walking','Running','Feeling cold, I stayed home.',
 ].map((answer,i)=>({id:i+1,answer,translation:'解説',...(i>=8&&i<13?{conditions:{distractors:['雨が降った。','明日は晴れる。']}}:{})}));
 const h=harness({geminiResponse:()=>generatedResponse(items)});
 const body={...originalInput,source};
 const result=await h.send('generate',body);
 assert.equal(result.code,200,JSON.stringify(result.data));
 assert.equal(result.data.originalCount,17);
 assert.equal(h.calls.length,1);
 const prompt=JSON.parse(h.calls[0].opts.body).contents[0].parts[0].text;
 const plan=JSON.parse(prompt.split('\n').at(-1));
 assert.deepEqual(plan.map(q=>q.task),['reorder','cloze','toJapanese','composition'].flatMap(task=>Array(task==='toJapanese'?5:4).fill(task)));
 const {questions}=result.data;
 const {rows}=prepareBatch({...body,batchId:'751fc4af-84a0-48b0-9981-79e998adf540',questions},'teacher','now');
 const restored=rows.map(r=>core.readSheetQuestion(r[6],r[7],r[8],r[9],r[2]));
 assert.equal(restored.map(q=>q.question).join('\n'),source.replace(/\n\n/g,'\n'));
 assert.deepEqual(restored.map(q=>q.answer),items.map(q=>q.answer));
 assert.deepEqual(restored.map(q=>q.sourceOrder),items.map(q=>q.id));
 assert.equal(restored[4].translation,'私は東京出身です。');
 assert.equal(restored[8].translation,'解説');
 assert.deepEqual(format.reorder(format.practiceText('reorder',restored[3])).chunks,['the bridge','crossing']);
 assert.deepEqual(questions.cloze.map(q=>format.blankCount(format.practiceText('cloze',q))),[2,2,1,2]);
 assert.deepEqual(questions.composition.map(q=>format.isTranslation('composition',q)),[true,true,true,true,true,false,false,false,false]);
 assert.deepEqual(questions.composition.slice(5).map(q=>format.blankCount(format.practiceText('composition',q))),[1,1,1,0]);
});

test('numbered translations accept a bare response array, keep existing answers and reject mismatched output without charging',async()=>{
 const source='③ Put the English sentences into Japanese.\n1) I swim.\n訳：私は泳ぐ。\n2) I sing.\n私は歌う。\n3) It is hot.';
 const input={...originalInput,source};
 const items=[1,2,3].map(id=>({id,answer:'暑い。',translation:'解説',conditions:{distractors:['寒い。','彼が踊る。']}}));
 const h=harness({geminiResponse:()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(items)}]}}]}))});
 const result=await h.send('generate',input);
 assert.equal(result.code,200,JSON.stringify(result.data));
 assert.deepEqual(result.data.questions.composition.map(q=>q.answer),['私は泳ぐ。','私は歌う。','暑い。']);
 assert.equal(result.data.questions.composition[1].question,'2) I sing.');
 for(const bad of [[],{},items.slice(1),[...items,items[0]],[...items].reverse(),
  [items[0],items[0],items[2]],[items[0],items[1],{...items[2],question:'Changed'}],
  [items[0],items[1],{...items[2],answer:'English only.'}]]){
  const mock=harness({geminiResponse:()=>generatedResponse(bad)});
  const failed=await mock.send('generate',input);
  assert.equal(failed.code,422);
  assert.equal(failed.data.quota.successRemaining,10);
  assert.equal(mock.calls.length,1);
 }
});

test('publication trusts only the repository material season and blocks missing settings before PUT',async()=>{
 const request={...input,lesson:'20',questions:questions(),expectedSha:'old',materialSeason:99,unitTitle:'テスト単元'};
 const h=harness({materialSettings:{...require('../../material-seasons.json'),current:3}});
 const preview=await h.send('preview',{...request,publicationOptions:true});
 assert.equal(preview.data.unitTitle,'');
 assert.deepEqual(Object.keys(preview.data.choices),['append']);
 const reply=await h.send('publish',request);
 assert.equal(reply.code,200,JSON.stringify(reply.data));
 const put=h.calls.find(c=>c.opts.method==='PUT');
 const [group]=JSON.parse(Buffer.from(JSON.parse(put.opts.body).content,'base64'));
 assert.equal(group.materialSeason,3);
 assert.equal(group.unitTitle,'テスト単元');
 const missing=harness({materialSettings:{}});
 assert.equal((await missing.send('publish',request)).code,503);
 assert.ok(!missing.calls.some(c=>c.opts.method==='PUT'));
});

test('both subjects generate constrained English and reject conflicts without using success quota',async()=>{
 const model={question:'彼は夢を諦めた。',answer:'He gave up his dream.',translation:'過去形',
  conditions:{requiredExpressions:['give up'],grammar:'過去形'}};
 for(const request of [
  {...input,practiceFormat:2,counts:{...customCounts(),composition:1}},
  {...input,subject:'論表',practiceFormat:3,grammarTopic:'過去形',counts:{wordForm:0,cloze:0,reorder:0,composition:1}},
 ]){
  for(const conditions of [model.conditions,undefined,{...model.conditions,wordCount:4}]){
   const h=harness({geminiResponse:()=>generatedResponse({composition:[{...model,conditions}]})});
   const response=await h.send('generate',request);
   const valid=conditions===model.conditions;
   assert.equal(response.code,valid?200:422,JSON.stringify(response.data));
   if(valid)assert.equal(response.data.questions.composition[0].conditions.wordCount,5);
   const {data}=await h.send('generate/quota',{});
   assert.equal(data.writingConditions,true);
   assert.equal(data.quota.successRemaining,valid?9:10);
  }
 }
});

const lesson18=[
 '① Complete the sentences. Put the verbs in the correct form.',
 '',
 '1. I am sorry to have kept you (       ). [wait]',
 '2. When I passed by her room, I heard her (       ). [sing]',
 '3. My PC is not working properly. I need to have it (       ). [repair]',
 '4. It is difficult to make myself (       ) in English. [understand]',
 '',
 '② Complete the sentences. Use one of the verbs in the box.',
 '',
 '1. I was lying on the sofa, (       ) a movie on my smartphone.',
].join('\n');
const lesson18Items=['waiting','singing','repaired','understood','watching']
 .map((answer,i)=>({id:i+1,answer,translation:'解説'+(i+1)}));
test('Lesson 18: Complete the sentences directions do not count as exercises, even with restarted 1.',async()=>{
 const h=harness({geminiResponse:()=>generatedResponse(lesson18Items)});
 const body={...originalInput,lesson:'18',source:lesson18};
 const result=await h.send('generate',body);
 assert.equal(result.code,200,JSON.stringify(result.data));
 assert.equal(h.calls.length,1);
 const prompt=JSON.parse(h.calls[0].opts.body).contents[0].parts[0].text;
 const tasks=JSON.parse(prompt.split('\n').at(-1));
 assert.deepEqual(tasks.map(t=>t.task),['wordForm','wordForm','wordForm','wordForm','cloze']);
 assert.deepEqual(tasks.map(t=>t.section),[1,1,1,1,6]);
 assert.equal(result.data.originalCount,5);
 assert.match(result.data.warnings[0].message,/10行目.*語群/);
 const {rows,sourceRow}=require('../question-master.cjs').prepareBatch({...body,questions:result.data.questions,
  batchId:'751fc4af-84a0-48b0-9981-79e998adf540'},'teacher','now');
 assert.equal(sourceRow[7],lesson18);
 assert.equal(rows.map(row=>row[7]).join('\n'),lesson18.replace(/\n\n/g,'\n'));
 assert.deepEqual(rows.map(row=>row[8]),lesson18Items.map(q=>q.answer));
 assert.deepEqual(rows.map(row=>row[2].split(':').at(-1)),['1','2','3','4','5']);
});
test('Word whitespace, mixed full-width markers, repeated numbering, bank and supplied answers stay aligned',async()=>{
 const source=['','①\tComplete the sentences.','Put the verbs in the correct form.',
  '（１)\tMy PC is not working properly. I need','', 'to have it (　). [repair]','ヒント：過去分詞','解答：repaired','訳：修理が必要だ。',
  '② Complete the sentences. Use one of the verbs in the box.', '語群：watch / play / see',
  '(1） 私は映画を見ます。','','I ( ) a movie.', '２． They ( ) soccer and ( ) TV.',
  '③ Put the words in the correct order.', '１. 私は行く。','(go, I).',
  '④ Put the English sentences into Japanese.', '1. I went to Japan in 2020.','*Japan「日本」','和訳：2020年に日本に行った。',
  '⑤ Put the Japanese sentences into English.', '（１）私は走る。','解答：I run.'].join('\r\n');
 const items=['changed','watch','play / watch','I go.','無視','wrong'].map((answer,i)=>({id:i+1,answer,translation:'解説'}));
 items[4].conditions={distractors:['2020年に日本を出た。','2020年に日本には行かなかった。']};
 items[5].conditions={requiredExpressions:['run'],grammar:'現在形'};
 const h=harness({geminiResponse:()=>generatedResponse(items)});
 const response=await h.send('generate',{...originalInput,source});
 assert.equal(response.code,200,JSON.stringify(response.data));
 const tasks=JSON.parse(JSON.parse(h.calls[0].opts.body).contents[0].parts[0].text.split('\n').at(-1));
 const sections=new Map(tasks.filter(t=>t.instructions).map(t=>[t.section,t.instructions]));
 assert.deepEqual(tasks.map(t=>sections.get(t.section).includes('watch / play / see')),[false,true,true,false,false,false]);
 const {questions:q,warnings}=response.data;
 assert.equal(warnings.length,0);
 assert.equal(q.wordForm[0].answer,'repaired');
 assert.equal(q.wordForm[0].translation,'修理が必要だ。');
 assert.match(q.wordForm[0].question,/ヒント：過去分詞/);
 assert.equal(q.cloze[0].translation,'私は映画を見ます。');
 assert.equal(q.cloze[1].answer,'play / watch');
 assert.equal(q.reorder[0].answer,'I go.');
 assert.equal(q.composition[0].answer,'2020年に日本に行った。');
 assert.match(q.composition[0].question,/in 2020\.\n\*Japan/);
 assert.deepEqual(JSON.parse(JSON.stringify(q.composition[0].conditions)),items[4].conditions);
 assert.equal(q.composition[1].conditions.wordCount,2);
 assert.equal(q.composition[1].answer,'I run.');
});
test('numbered worksheet reports physical row and id, rejects lost, merged, rewritten and invalid answers',async()=>{
 const [one,two,...rest]=lesson18Items;
 for(const [items,reason] of [
  [[one,...rest],/4行目/],[[two,one,...rest],/問1.*3行目/],[[one,one,...rest],/問2.*4行目/],
  [[...lesson18Items,one],/解答数/],[[{...one,question:'changed'},two,...rest],/3行目/],
  [[{...one,lines:[1,2,3]},two,...rest],/3行目/],[[{...one,answer:''},two,...rest],/3行目/],
  [[{...one,answer:'one / two'},two,...rest],/3行目.*空欄/],
 ]){
  const h=harness({geminiResponse:()=>generatedResponse(items)});
  const result=await h.send('generate',{...originalInput,source:lesson18});
  assert.equal(result.code,422,JSON.stringify(result.data));
  assert.match(result.data.error,reason);
  assert.equal(result.data.quota.successRemaining,10);
  assert.equal(h.calls.length,1);
 }
});
test('blank lines never permit two unrelated questions or an answer with no matching prompt',()=>{
 const {sourceLines,structure}=require('../original-import.cjs');
 const check=(s,n=1)=>structure(sourceLines('① Fill in the blanks.\n'+s),lesson18Items.slice(0,n));
 assert.throws(()=>check('1. I ( ) here.\n\nShe ( ) there.'),/4行目.*別の設問/);
 assert.throws(()=>check('1. I ( ) here.\n2. I ( ) here.',2),/問2.*重複/);
 assert.throws(()=>check('1. I ( ) here.\n解答：am\n解答：are'),/4行目.*対応/);
 assert.throws(()=>check('1. I ( ) here.\n② Fill in the blanks.'),/小問がありません/);
 assert.throws(()=>check('1. I ( ) here.\n2.',2),/問2.*問題文/);
});
test('section markers on separate lines, wrapped instructions and inline subquestions preserve item boundaries',async()=>{
 const source='①\nComplete the sentences. Put the verbs in the\ncorrect form.\n1. I kept him ( ). [wait]\t2． I heard her ( ). [sing]';
 const h=harness({geminiResponse:()=>generatedResponse(lesson18Items.slice(0,2))});
 const {code,data}=await h.send('generate',{...originalInput,source});
 assert.equal(code,200,JSON.stringify(data));
 assert.equal(data.questions.wordForm.length,2);
 assert.equal(data.questions.wordForm.map(q=>q.question).join('\n'),source.replace('\t','\n'));
 const {sourceLines,structure}=require('../original-import.cjs');
 assert.throws(()=>structure(sourceLines('① Fill in the blanks.\n1. I ( ) here.\nHe ( ) there.'),
  [{id:1,answer:'am / is',translation:'解説'}]),/3行目.*独立/);
});
test('condition errors identify the source row and leave the original import success budget untouched',async()=>{
 const source='\n③ Put the English sentences into Japanese.\n\n（１） I saw her.';
 const h=harness({geminiResponse:()=>generatedResponse([{id:1,answer:'彼女を見た。',translation:'過去形',conditions:{distractors:['彼女を見た。','彼女に会う。']}}])});
 const {code,data}=await h.send('generate',{...originalInput,source});
 assert.equal(code,422);
 assert.match(data.error,/問1.*原文4行目.*誤訳/);
 assert.equal(data.quota.successRemaining,10);
});
test('supplied translation, explanation and footnotes stay separate from exercise text',()=>{
 const {sourceLines,structure}=require('../original-import.cjs');
 const source='Lesson 18 分詞(2)\n③ Translate the sentences into Japanese.\n1. I read reviews.\n私はレビューを読む。\n*review「レビュー」\n解説：現在形\n2. I bought a dictionary.\n訳：辞書を買った。\n解説：過去形';
 const {questions:{composition:rows}}=structure(sourceLines(source),[{id:1},{id:2}]);
 assert.deepEqual(rows.map(row=>row.answer),['私はレビューを読む。','辞書を買った。']);
 assert.deepEqual(rows.map(row=>row.translation),['現在形','過去形']);
 assert.match(rows[0].question,/\*review/);
 assert.ok(!rows[0].question.includes(rows[0].answer));
});

test('Quick English direct publish uses the existing owner-only route, reads the exact tab, and writes only its phrase file',async()=>{
 const {SHEET_ID,TITLE,HEADER}=require('../quick-english-publish.cjs');
 const phrases=require('../../quick-english/phrases.json');
 const spreadsheetId='independent-sheet-id-123456789';
 const owner='owner@example.com';
 const masterConfig={STUDIO_SHEETS_SCRIPT_AUDIENCE:'fixture.apps.googleusercontent.com',STUDIO_SHEETS_SCRIPT_OWNER_UID:'teacher-test',
  STUDIO_SHEETS_SCRIPT_WRITE_ENABLED:'true',STUDIO_QUESTION_MASTER_SPREADSHEET_ID:spreadsheetId,
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@sample-project.iam.gserviceaccount.com'};
 const rows=[HEADER,...phrases.map(p=>[p.id,p.category,p.en,p.ja,p.note,p.similar||'',p.audio.lang])];
 rows[1][3]='変更した日本語';
 const response=data=>new Response(JSON.stringify(data));
 for(const [mode,code] of [['ok',200],['wrong-book',400],['wrong-owner',403],['wrong-title',409],['disabled',503]]){
  const h=harness({masterConfig:{...masterConfig,...(mode==='disabled'?{STUDIO_SHEETS_SCRIPT_WRITE_ENABLED:'false'}:{})},
   sheetIdentity:()=>({sub:'google-sub',email_verified:true,email:mode==='wrong-owner'?'other@example.com':owner}),
   masterResponse:(url,opts)=>{
    if(url.startsWith('https://iamcredentials.googleapis.com'))return response({accessToken:'mock'});
    if(url.startsWith('https://www.googleapis.com/drive/'))return response({id:spreadsheetId,mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:owner}]});
    if(url.includes('?fields=sheets'))return response({sheets:[{properties:{sheetId:SHEET_ID,title:mode==='wrong-title'?'other':TITLE,sheetType:'GRID',gridProperties:{rowCount:1000,columnCount:7}}}]});
    assert.ok(url.endsWith('/values:batchGetByDataFilter'));const payload=JSON.parse(opts.body);
    assert.equal(payload.dataFilters[0].gridRange.sheetId,SHEET_ID);assert.equal(payload.valueRenderOption,'FORMULA');
    return response({valueRanges:[{dataFilters:payload.dataFilters,valueRange:{values:rows}}]});
   },
   githubResponse:(url,opts)=>{
    if(opts.method==='GET'){assert.ok(url.endsWith('/contents/quick-english/phrases.json?ref=main'));
     return response({sha:'a'.repeat(40),type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(phrases)).toString('base64')});}
    assert.ok(url.endsWith('/contents/quick-english/phrases.json'));return response({commit:{sha:'mock'}});
   }});
  const result=await h.send('question-master/manual/direct-publish',{spreadsheetId:mode==='wrong-book'?'wrong':spreadsheetId,sheetId:SHEET_ID});
  assert.equal(result.code,code,JSON.stringify(result.data));
  const puts=h.calls.filter(c=>c.opts.method==='PUT');
  assert.equal(puts.length,mode==='ok'?1:0);
  if(mode==='ok')assert.equal(JSON.parse(Buffer.from(JSON.parse(puts[0].opts.body).content,'base64'))[0].ja,'変更した日本語');
 }
});

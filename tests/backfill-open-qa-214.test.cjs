'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {inventory,output,sheetEdits,verifySheets,applySheets,gemini,files,MASTER,LEGACY}=require('../scripts/backfill-open-qa-214.cjs');
const {HEADER,numericId}=require('../studio-functions/question-master.cjs');
const {parseQuestions,view}=require('../pair-qa-functions/core.cjs');
const [studio,pair,catalog,writing,snapshot]=files;
const batch='12345678-1234-4234-8234-123456789abc';
const id=batch+':discussion:1';
const question='Why did Mina agree?',answer='Because she respected him.',translation='ミナはなぜ同意しましたか。';
const legacy={id:'QA-001',subject:'英C',lesson:'7',part:'1',number:1,question,modelAnswer:answer,
 acceptedAnswers:['Out of respect.'],hints:['',''],explanation:translation,status:'公開'};
function fixture(){
 const q={question,answer,translation,studioQuestionId:id};
 const data={[studio]:[
  {subject:'英C',id:'8',name:'2',publishedAt:'2026-12-01T00:00:00Z',questions:{discussion:[q],qa:[{question:'Did she agree?',answer:'Yes.',translation:'訳'}]}},
  {subject:'論表',id:'8',name:'2',publishedAt:'2026-12-01T00:00:00Z',questions:{discussion:[{...q}]}},
 ],[pair]:[legacy,{...legacy,id:'QA-002',question:'Did she agree?'}],[catalog]:[],[writing]:[],[snapshot]:[legacy]};
 const values=[HEADER,['1',batch,id,'英C','8','2','discussion',question,answer,translation,'公開済','true',
  'date','date','teacher','source',studio,'commit','1','request']];
 const sheets={[MASTER]:[{sheetId:numericId(batch),title:'英C_Lesson8_Part2',values}],
  [LEGACY]:[{sheetId:9,title:'英C本文QA',values:[
   ['問題ID','科目','単元ID','Part','英語の質問','模範解答','公開状態','本文根拠・解説'],
   [legacy.id,legacy.subject,legacy.lesson,legacy.part,question,answer,'公開',translation],
  ]}]};
 const entries=inventory(data),shorts=Object.fromEntries(entries.map(e=>[e.key,'Out of respect.']));
 return {data,sheets,entries,shorts};
}
test('inventory covers both published stores and preserves every original item and ID',()=>{
 const {data,entries,shorts}=fixture();
 assert.equal(entries.length,2);
 const next=output(data,entries,shorts);
 for(const file of [studio,pair,snapshot]){
  assert.ok(JSON.stringify(next[file]).includes('Out of respect.'));
  const strip=value=>JSON.parse(JSON.stringify(value,(key,item)=>key==='shortAnswer'?undefined:item));
  assert.deepEqual(strip(next[file]),data[file]);
 }
 assert.equal(next[catalog][0].count,2);
 assert.equal(inventory(next).filter(e=>e.q.shortAnswer===undefined).length,0);
 assert.deepEqual(output(next,inventory(next),{}),next);
});
test('sheet conflicts stop and a partial apply resumes without rewriting completed cells',async()=>{
 const {sheets,entries,shorts}=fixture(),current=structuredClone(sheets),writes=[];
 const edits=sheetEdits(entries,sheets,shorts);
 let failLegacy=true;
 const api={
  tabs:async id=>current[id].map(({sheetId,title})=>({sheetId,title})),
  values:async(id,tab)=>structuredClone(current[id].find(t=>t.sheetId===tab.sheetId).values),
  apply:async(id,requests)=>{
   if(id===LEGACY&&failLegacy)throw Error('mock');
   writes.push(id);
   for(const {updateCells:{start,rows,fields}} of requests){
    assert.equal(fields,'userEnteredValue');
    current[id].find(t=>t.sheetId===start.sheetId).values[start.rowIndex][start.columnIndex]=rows[0].values[0].userEnteredValue.stringValue;
   }
  },
 };
 await assert.rejects(applySheets(api,entries,sheets,edits,()=>{}),/mock/);
 failLegacy=false;
 await applySheets(api,entries,sheets,edits,()=>{});
 await applySheets(api,entries,sheets,edits,()=>{});
 assert.deepEqual(writes,[MASTER,LEGACY]);
 current[MASTER][0].values[1][7]='Edited question';
 assert.throws(()=>verifySheets(sheets,current,edits),/変更/);
 assert.throws(()=>sheetEdits(entries,current,shorts),/一致しません/);
});
test('existing sheet short answers seed the job without overwrite; unpublished rows are rejected',()=>{
 const {sheets,entries,shorts}=fixture();
 sheets[LEGACY][0].values[1][5]='簡単 ver.：From respect.\n難しい ver.：'+answer;
 const preview=sheetEdits(entries,sheets,{});
 assert.equal(preview[1].existing,'From respect.');
 assert.equal(preview[1].after,preview[1].before);
 assert.throws(()=>sheetEdits(entries,sheets,shorts),/簡単版が一致しません/);
 sheets[MASTER][0].values[1][10]='要確認';
 assert.throws(()=>sheetEdits(entries,sheets,{}),/一致しません/);
});
test('Gemini returns only a complete set of indexed short answers',async()=>{
 const {entries}=fixture();
 const respond=answers=>async(url,request)=>{
  assert.match(url,/gemini-3.6-flash/);
  assert.equal(JSON.parse(request.body).generationConfig.thinkingConfig.thinkingLevel,'LOW');
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({answers})}]}}]});
 };
 const a={id:0,shortAnswer:'Out of respect.'},b={...a,id:1};
 assert.equal((await gemini(entries,'mock',respond([b,a])))[entries[0].key],a.shortAnswer);
 await assert.rejects(gemini(entries,'mock',respond([a,a])),/形式/);
 await assert.rejects(gemini(entries,'mock',respond([a])),/形式/);
});
test('legacy optional Functions view reveals the short answer only to the same audience as the hard answer',()=>{
 const q=parseQuestions([{...legacy,shortAnswer:'Out of respect.'}])[0];
 const room={code:'012345',hostUid:'a',guestUid:'b',rotation:'one',questions:[q],state:{index:0,started:true},
  expiresAt:1000,answerOpen:true};
 assert.equal(view(room,'a',0).shortAnswer,q.shortAnswer);
 assert.equal(view(room,'b',0).shortAnswer,undefined);
 assert.equal(view({...room,reveal:{ok:true}},'b',0).shortAnswer,q.shortAnswer);
});

test('Sheets diagnostics report stage and allowlisted reasons without echoing provider data',async()=>{
 const {sheetsClient}=require('../scripts/backfill-open-qa-214.cjs');
 for(const [reason,expected] of [
  ['ACCESS_TOKEN_SCOPE_INSUFFICIENT',/問題マスター.*タブ一覧.*403.*OAuthスコープ不足/],
  ['SERVICE_DISABLED',/問題マスター.*タブ一覧.*403.*Sheets APIが.*無効/],
  ['UNRECOGNIZED',/問題マスター.*タブ一覧.*403.*詳細理由未確認/],
 ]){
  const api=sheetsClient('mock-token',async()=>Response.json({
   error:{message:'sensitive provider payload',details:[{reason,metadata:{secret:'mock-token'}}]},
  },{status:403}));
  await assert.rejects(api.tabs(MASTER),error=>{
   assert.match(error.message,expected);
   assert.doesNotMatch(error.message,/sensitive provider payload|mock-token|UNRECOGNIZED/);
   return true;
  });
 }
});

test('explicit quota project is sent only on Sheets requests and cannot target another project',async()=>{
 const {sheetsClient}=require('../scripts/backfill-open-qa-214.cjs');
 const fetcher=async(url,options)=>{
  const requestUrl=new URL(url);
  assert.equal(requestUrl.origin,'https://sheets.googleapis.com');
  assert.equal(requestUrl.searchParams.get('fields'),'sheets(properties(sheetId,title))');
  assert.equal(options.method,'GET');
  assert.equal(options.headers['x-goog-user-project'],'yoshi-lab-db3eb');
  return Response.json({error:{details:[{reason:'USER_PROJECT_DENIED'}]}},{status:403});
 };
 await assert.rejects(sheetsClient('mock-token',fetcher,'yoshi-lab-db3eb').tabs(MASTER),/serviceusage.services.use/);
 assert.throws(()=>sheetsClient('mock-token',fetcher,'unrelated-project'),/yoshi-lab-db3eb/);
});

test('uses the exact Studio Secret reference and decodes its bytes without shell output',async()=>{
 const {studioGeminiKey}=require('../scripts/backfill-open-qa-214.cjs');
 const key='fixture-Api_Key-0123456789';
 const run=(command,args,options)=>{
  assert.equal(command,'gcloud');
  assert.ok(args.includes('studioApi'));
  assert.deepEqual(options.stdio,['ignore','pipe','pipe']);
  return JSON.stringify({serviceConfig:{secretEnvironmentVariables:[
   {key:'STUDIO_GEMINI_API_KEY',projectId:'543561154900',secret:'fixture',version:'3'},
  ]}});
 };
 const fetcher=async(url,options)=>{
  assert.equal(url,'https://secretmanager.googleapis.com/v1/projects/yoshi-lab-db3eb/secrets/fixture/versions/3:access');
  assert.equal(options.headers.Authorization,'Bearer fixture-token');
  assert.equal(options.redirect,'error');
  return Response.json({payload:{data:Buffer.from(key+'\n').toString('base64')}});
 };
 assert.equal(await studioGeminiKey('fixture-token',{run,fetcher}),key);
 await assert.rejects(studioGeminiKey('fixture-token',{run,fetcher:async()=>new Response('hidden',{status:403})}),/取得できませんでした（HTTP 403）/);
 await assert.rejects(studioGeminiKey('fixture-token',{run,fetcher:async()=>Response.json({payload:{data:'bm90LWtleQ=='}})}),/形式チェック/);
});

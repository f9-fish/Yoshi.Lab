'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const master=require('../question-master.cjs');
const {planRename,renameRequests}=require('../../scripts/studio-question-tab-migration.cjs');

const ids=Array.from({length:10},(_,i)=>'751fc4af-84a0-48b0-9981-'+String(i+1).padStart(12,'0'));
const legacy=id=>'batch_'+id.replaceAll('-','_');
const q=question=>[{question,answer:'answer',translation:'translation'}];
const questions={vocabulary:q('book'),cloze:q('It is (good).'),qa:q('What is it?'),trueFalse:[{...q('It works.')[0],answer:'True'}],discussion:q('What do you think?')};
const batch=id=>({batchId:id,subject:'英C',lesson:'Lesson 9',part:'Part 3',count:1,source:'A short passage.',questions});

function fixture(){
 const tabs=new Map();
 let writes=0,conflicting=false;
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@example-project.iam.gserviceaccount.com'};
 const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
 function install(id,title,rows){
  const sheetId=master.numericId(id);
  tabs.set(sheetId,{properties:{sheetId,title,sheetType:'GRID'},rows});
 }
 const seed=(id,title)=>{
  const data=master.prepareBatch(batch(id),'teacher','2026-11-29T00:00:00Z');
  install(id,title,[master.HEADER,...data.rows,data.sourceRow]);
 };
 async function request(path,body){
  if(path.startsWith('?fields='))return response({sheets:[...tabs.values()].map(({properties})=>({properties}))});
  if(path==='/values:batchGetByDataFilter')return response({valueRanges:body.dataFilters.map(filter=>({
   dataFilters:[filter],valueRange:{values:tabs.get(filter.gridRange.sheetId)?.rows},
  })).reverse()});
  assert.equal(path,':batchUpdate');
  writes++;
  const [create,fill]=body.requests;
  const {sheetId,title}=create.addSheet.properties;
  if(conflicting){
   conflicting=false;
   tabs.set(7,{properties:{sheetId:7,title},rows:[['Unrelated']]});
   return response({},400);
  }
  if(tabs.has(sheetId)||[...tabs.values()].some(({properties})=>properties.title===title))return response({},400);
  tabs.set(sheetId,{properties:{sheetId,title},rows:fill.updateCells.rows.map(row=>
   row.values.map(x=>x.userEnteredValue.stringValue))});
  throw new Error('lost response after commit');
 }
 const options={config,getRuntimeToken:async()=>'test-token',fetcher:(url,opts)=>url.includes('iamcredentials')?
  response({accessToken:'test-writer'}):request(url.split(config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)[1],
   opts.body?JSON.parse(opts.body):undefined)};
 return {seed,tabs,request,options,writes:()=>writes,conflict:()=>{conflicting=true;}};
}

test('duplicate titles allocate ordered suffixes, and a lost response after rename keeps one batch',async()=>{
 const f=fixture();
 f.conflict();
 await master.saveBatch(batch(ids[0]),'teacher',f.options);
 const tab=f.tabs.get(master.numericId(ids[0]));
 assert.equal(tab.properties.title,'英C_Lesson9_Part3_02');
 tab.properties.title='別の名前';
 await master.saveBatch(batch(ids[0]),'teacher',f.options);
 assert.equal(f.writes(),2);
 await master.saveBatch(batch(ids[1]),'teacher',f.options);
 assert.equal(f.tabs.get(master.numericId(ids[1])).properties.title,'英C_Lesson9_Part3_02');
 assert.equal(master.batchTitle('論表','Lesson ９ / []','Part ３'), '論表_Lesson9_Part3');
});

test('stable ID pagination ignores renamed, unrelated or mismatched tab names, and accepts a legacy cursor',async()=>{
 const f=fixture();
 for(const [i,id] of ids.entries())f.seed(id,i%2?legacy(id):'改名済み '+i);
 const wrong=f.tabs.get(master.numericId(ids[0]));
 wrong.rows[1]=[...wrong.rows[1]];
 wrong.rows[1][1]=ids[1];
 const first=await master.searchBatches({},f.options);
 assert.match(first.nextCursor,/^id:/);
 const old=ids.find(id=>'id:'+master.numericId(id)===first.nextCursor);
 const boundaryTab=f.tabs.get(master.numericId(old));
 boundaryTab.properties.title='ページ移動中に改名';
 const second=await master.searchBatches({cursor:first.nextCursor},f.options);
 const legacySecond=await master.searchBatches({cursor:legacy(old)},f.options);
 assert.deepEqual(second,legacySecond);
 const found=[...first.batches,...second.batches].map(row=>row.batchId);
 assert.equal(new Set(found).size,9);
 assert.ok(!found.includes(ids[0]));
});

test('two-tab migration uses actual stored titles and changes only the title field',async()=>{
 const f=fixture();
 f.seed(ids[0],legacy(ids[0]));
 f.seed(ids[1],legacy(ids[1]));
 const entries=await planRename(f.request);
 assert.deepEqual(entries.map(e=>e.to),['英C_Lesson9_Part3','英C_Lesson9_Part3_02']);
 assert.deepEqual(renameRequests(entries,true).map(({updateSheetProperties})=>updateSheetProperties),
  entries.map(e=>({properties:{sheetId:e.sheetId,title:e.from},fields:'title'})));
 f.tabs.get(master.numericId(ids[0])).rows[0]=['wrong header'];
 await assert.rejects(planRename(f.request),/ヘッダー/);
});

test('manual add, edit and delete preserve question IDs, source row and version conflicts',async()=>{
 const initial=master.prepareBatch(batch(ids[0]),'teacher','2026-11-29T00:00:00Z');
 const sheetId=master.numericId(ids[0]);
 let stored=[master.HEADER,...initial.rows,initial.sourceRow],capacity=stored.length;
 const options={
  config:{STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',
   STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@example-project.iam.gserviceaccount.com'},
  getRuntimeToken:async()=>'test',
  async fetcher(url,opts){
   if(url.includes('iamcredentials'))return new Response(JSON.stringify({accessToken:'writer-test'}));
   if(url.includes('?fields='))return new Response(JSON.stringify({sheets:[{properties:{sheetId,title:'改名済み',gridProperties:{rowCount:capacity}}}]}));
   const body=JSON.parse(opts.body);
   if(url.endsWith('batchGetByDataFilter'))return new Response(JSON.stringify({valueRanges:[
    {dataFilters:body.dataFilters,valueRange:{values:stored}},
   ]}));
   const [, ...requests]=body.requests;
   for(const request of requests){
    if(request.appendDimension)capacity+=request.appendDimension.length;
    if(request.updateCells){
     const values=request.updateCells.rows.map(row=>row.values.map(cell=>cell.userEnteredValue.stringValue));
     stored=request.updateCells.range?[master.HEADER,...values]:[master.HEADER,...values,stored.at(-1)];
    }
   }
   return new Response('{}');
  },
 };
 const appended=await master.updateQuestion({batchId:ids[0],version:1,operation:'add',type:'qa',
  question:'Manual?',answer:'Manual answer',translation:'Manual explanation',accepted:true},options);
 assert.match(appended.questionId,/:manual:/);
 assert.equal(stored.at(-1)[7],'A short passage.');
 assert.deepEqual(stored.slice(1,1+initial.rows.length).map(row=>row[2]),initial.rows.map(row=>row[2]));
 await assert.rejects(master.updateQuestion({batchId:ids[0],version:1,operation:'delete',questionId:appended.questionId},options),{status:409});
 await master.updateQuestion({batchId:ids[0],version:2,operation:'edit',questionId:appended.questionId,
  question:'Edited?',answer:'Manual answer',translation:'Manual explanation',accepted:true},options);
 assert.equal(stored.at(-2)[2],appended.questionId);
 await master.updateQuestion({batchId:ids[0],version:3,operation:'delete',questionId:appended.questionId},options);
 assert.equal(stored.length,initial.rows.length+2);
 assert.deepEqual(stored.at(-1),initial.sourceRow);
});

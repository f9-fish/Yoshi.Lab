'use strict';
const assert=require('node:assert/strict');
function applyCellPatch(rows,{start,rows:patch}){
 patch.forEach(({values},offset)=>{
  const row=rows[start.rowIndex+offset]??(rows[start.rowIndex+offset]=[]);
  values.forEach((cell,column)=>{row[start.columnIndex+column]=cell.userEnteredValue.stringValue;});
 });
}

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
  if(path.startsWith('/values:batchGet?')){
   const ranges=new URLSearchParams(path.split('?')[1]).getAll('ranges');
   return response({valueRanges:ranges.map(range=>{
    const match=[...tabs.values()].find(tab=>range.startsWith("'"+tab.properties.title.replaceAll("'","''")+"'!"));
    return {values:match?.rows};
   })});
  }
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
 assert.deepEqual(tab.rows.slice(1).map(row=>row[6]),['単語','穴あき問題','クローズドQ&A','T/F問題','オープンQ&A','教材本文']);
 assert.equal((await master.searchBatches({type:'vocabulary'},f.options)).batches[0].items[0].type,'vocabulary');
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
 assert.deepEqual(stored.at(-1),initial.sourceRow.map((value,i)=>i===6?'教材本文':value));
});

test('protected edit tab imports typed rows once and a concurrent Studio CAS cannot overwrite the winner',async()=>{
 const batchId=ids[0],canonical=master.numericId(batchId);
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-11-29T00:00:00Z');
 initial.rows[0][10]='承認済';
 initial.rows[1][10]='公開済';initial.rows[1][16]='studio-content.json';
 const grid=(sheetId,title)=>({sheetId,title,gridProperties:{rowCount:101,columnCount:20}});
 const sheets=new Map([[canonical,{properties:grid(canonical,legacy(batchId)),
  rows:[master.HEADER,...initial.rows,initial.sourceRow],protectedRanges:[]}]]);
 const metadata=new Map();
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@example-project.iam.gserviceaccount.com'};
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status});
 let snapshotRace;
 const options={config,getRuntimeToken:async()=>'runtime',async fetcher(url,opts){
  if(url.includes('iamcredentials'))return reply({accessToken:'writer'});
  if(url.includes('?fields='))return reply({sheets:[...sheets.values()]});
  if(url.includes('/developerMetadata/')){
   const key=Number(url.split('/').at(-1));
   return metadata.has(key)?reply(metadata.get(key)):reply({},404);
  }
  const body=JSON.parse(opts.body);
  if(url.endsWith('/values:batchGetByDataFilter'))return reply({valueRanges:body.dataFilters.map(filter=>({
   dataFilters:[filter],valueRange:{values:sheets.get(filter.gridRange.sheetId).rows},
  }))});
  assert.ok(url.endsWith(':batchUpdate'));
  const {requests}=body;
  if(snapshotRace&&requests.some(r=>r.createDeveloperMetadata?.developerMetadata.metadataKey==='studio-sheet-import')){
   const race=snapshotRace;snapshotRace=null;
   await race();
  }
  if(requests.some(r=>metadata.has(r.createDeveloperMetadata?.developerMetadata.metadataId)))return reply({},400);
  for(const request of requests){
   if(request.addSheet){
    const {properties}=request.addSheet;
    sheets.set(properties.sheetId,{properties,rows:[],protectedRanges:[]});
   }
   if(request.addProtectedRange){
    const p=request.addProtectedRange.protectedRange;
    sheets.get(p.range.sheetId).protectedRanges.push(p);
   }
   if(request.createDeveloperMetadata){
    const m=request.createDeveloperMetadata.developerMetadata;
    metadata.set(m.metadataId,m);
   }
   if(request.updateCells){
    const {start,range,rows}=request.updateCells;
    const sheet=sheets.get((start||range).sheetId);
    const rowIndex=start?.rowIndex??range.startRowIndex;
    const remove=range?range.endRowIndex-rowIndex:rows.length;
    sheet.rows.splice(rowIndex,remove,...rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue)));
   }
  }
  return reply({});
 }};
 const edit=(operation,version,extra={})=>master.sheetEditing({batchId,version,...extra},'teacher',options,operation);
 const open=await edit('open',1);
 assert.equal((await edit('open',1)).url,open.url);
 assert.equal(sheets.get(canonical).protectedRanges[0].warningOnly,false);
 const stage=sheets.get(Number(open.url.split('#gid=')[1]));
 assert.deepEqual(stage.protectedRanges[0].unprotectedRanges[0],{
  sheetId:stage.properties.sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:0,endColumnIndex:5,
 });
 stage.rows[1][1]='changed word';
 stage.rows[3][4]='削除';
 stage.rows.push(['qa','New question?','New answer','訳']);
 stage.rows[2][1]='public edit';
 await assert.rejects(edit('preview',1),/公開・取り下げ済み/);
 stage.rows[2][1]=initial.rows[1][7];
 const valid=await edit('preview',1);
 assert.deepEqual(valid.changes.map(change=>change.operation),['編集','削除','追加']);
 stage.rows.at(-1)[1]='changed after preview';
 await assert.rejects(edit('import',1,{fingerprint:valid.fingerprint}),/編集内容が変更/);
 stage.rows.at(-1)[1]='New question?';
 snapshotRace=()=>master.updateQuestion({batchId,version:1,operation:'return',questionId:initial.rows[0][2]},options);
 await assert.rejects(edit('import',1,{fingerprint:valid.fingerprint}),/更新競合/);
 assert.equal(sheets.get(canonical).rows[1][7],initial.rows[0][7]);
 const fresh=await edit('open',2);
 const nextStage=sheets.get(Number(fresh.url.split('#gid=')[1]));
 nextStage.rows[1][1]='changed word';
 nextStage.rows[3][4]='削除';
 nextStage.rows.push(['qa','New question?','New answer','訳']);
 const plan=await edit('preview',2);
 assert.equal((await edit('import',2,{fingerprint:plan.fingerprint})).version,3);
 assert.equal((await edit('import',2,{fingerprint:plan.fingerprint})).alreadyImported,true);
 const stored=sheets.get(canonical).rows;
 assert.equal(stored[1][2],initial.rows[0][2]);
 assert.deepEqual(stored[1].slice(7,11),['changed word','answer','translation','要確認']);
 assert.equal(stored[2][10],'公開済');
 assert.ok(!stored.some(row=>row[2]===initial.rows[2][2]));
 assert.match(stored.at(-2)[2],/:sheet:[a-f0-9]{24}$/);
 assert.deepEqual(stored.at(-1),initial.sourceRow.map((value,i)=>i===6?'教材本文':value));
 assert.equal(nextStage.rows.at(-1)[1],'New question?');
});

test('a 100-question batch survives Sheets save, retry and history',async()=>{
 const f=fixture(), batchId=ids[0];
 const submission={...batch(batchId),questions:Object.fromEntries(
  Object.entries({...questions,idiom:q('take care')}).map(([type,[item]])=>[type,type==='trueFalse'?[]:
   Array.from({length:20},(_,i)=>({...item,question:item.question+' '+i}))]))};
 assert.equal((await master.saveBatch(submission,'teacher',f.options)).savedCount,100);
 assert.equal((await master.saveBatch(submission,'teacher',f.options)).savedCount,100);
 assert.equal(f.writes(),1);
 const {batches:[stored]}=await master.searchBatches({batchId},f.options);
 assert.equal(stored.items.length,100);
 assert.equal(stored.source,submission.source);
 assert.equal(new Set(stored.items.map(item=>item.id)).size,100);
 const [header,...rows]=f.tabs.get(master.numericId(batchId)).rows;
 assert.deepEqual(header,master.HEADER);
 assert.equal(rows.length,101);
});

test('same-tab manual import validates the selected snapshot, appends one draft and limits publication to its ID',async()=>{
 const batchId=ids[0],sheetId=master.numericId(batchId),owner='writer@example-project.iam.gserviceaccount.com';
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-11-29T00:00:00Z');
 initial.rows[0][10]='承認済';
 let stored=[master.HEADER,...initial.rows,initial.sourceRow];
 let cells=['単語','library','図書館','語句の意味'];
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:owner};
 const info={sheetId,title:'英C_Lesson9_Part3',gridProperties:{rowCount:101,columnCount:24}};
 const range={sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:20,endColumnIndex:24};
 const response=(data,status=200)=>Response.json(data,{status});
 let writes=0;
 const options={config,getRuntimeToken:async()=>'fixture',async fetcher(url,opts){
  if(url.includes('iamcredentials'))return response({accessToken:'fixture-writer'});
  if(url.includes('protectedRanges('))return response({sheets:[{properties:info,protectedRanges:[{
   protectedRangeId:1,description:'Yoshi.Lab 問題マスター管理領域',range:{sheetId},warningOnly:false,
   editors:{users:[owner]},unprotectedRanges:[range],
  }]}]});
  if(url.includes('?fields='))return response({sheets:[{properties:info}]});
  const body=JSON.parse(opts.body);
  if(url.endsWith('/values:batchGetByDataFilter'))return response({valueRanges:body.dataFilters.map(filter=>({
   dataFilters:[filter],valueRange:{values:filter.gridRange.startColumnIndex===20?[cells]:stored},
  }))});
  writes++;
  const [guard]=body.requests;
  const update=body.requests.find(req=>req.updateCells);
  assert.ok(guard.createDeveloperMetadata);
  if(update.updateCells.start?.columnIndex>0){
   for(const request of body.requests.filter(item=>item.updateCells))applyCellPatch(stored,request.updateCells);
   return response({});
  }
  const rows=update.updateCells.rows.map(row=>row.values.map(v=>v.userEnteredValue.stringValue));
  stored=update.updateCells.range?[master.HEADER,...rows]:[master.HEADER,...rows,stored.at(-1)];
  return response({});
 }};
 const input={spreadsheetId:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,sheetId,rowNumber:2};
 const call=(operation,extra={})=>master.manualSheetQuestion({...input,...extra},'teacher',options,operation);
 const first=await call('inspect');
 assert.equal(first.status,'未取込');
 assert.equal(first.lesson,'Lesson 9');
 cells[2]='変更された答え';
 await assert.rejects(call('import',{fingerprint:first.fingerprint}),/変更されました/);
 assert.equal(writes,0);
 cells[2]='図書館';
 const imported=await call('import',{fingerprint:first.fingerprint});
 assert.equal(imported.status,'要確認');
 const after=await call('inspect');
 assert.equal(after.questionId,imported.questionId);
 await call('import',{fingerprint:after.fingerprint});
 assert.equal(writes,1);
 assert.deepEqual(stored.at(-1),initial.sourceRow.map((value,i)=>i===6?'教材本文':value));
 await call('approve',{fingerprint:after.fingerprint});
 const approved=await call('inspect');
 const plan=await master.managedPublication(approved,{...options,manualQuestionId:approved.questionId},true);
 assert.deepEqual(plan.questionIds.vocabulary,[approved.questionId]);
 assert.equal(plan.questions.vocabulary[0].question,'library');
 const selected=stored.slice(1,-1).map((row,index)=>({
  id:row[2],question:row[7],answer:index===0?'reviewed answer':row[8],translation:row[9],accepted:index===0,
 }));
 const review={batchId,version:approved.version,items:selected};
 const beforeWrites=writes;
 const reviewed=await master.reviewBatch(review,options);
 assert.deepEqual(reviewed.questionIds,[selected[0].id]);
 assert.deepEqual(await master.reviewBatch(review,options),reviewed);
 assert.equal(writes,beforeWrites+1);
 assert.deepEqual(stored[1].slice(8,12),['reviewed answer','translation','承認済','true']);
 assert.equal(stored.find(row=>row[2]===approved.questionId)[10],'要確認');
 await assert.rejects(master.reviewBatch({...review,items:selected.map((item,index)=>index===0?{...item,answer:'stale edit'}:item)},options),/版が変わりました/);
 const selectedForBulk=[approved.questionId];
 const bulkInput={batchId,version:reviewed.version,questionIds:selectedForBulk};
 const stable=structuredClone(stored[1].slice(0,18));
 const bulkApproved=await master.approveSelected(bulkInput,options);
 assert.deepEqual(bulkApproved.questionIds,selectedForBulk);
 assert.deepEqual(await master.approveSelected(bulkInput,options),bulkApproved);
 assert.deepEqual(stored[1].slice(0,18),stable);
 assert.equal(stored.find(row=>row[2]===approved.questionId)[10],'承認済');
 await assert.rejects(master.approveSelected({...bulkInput,questionIds:[selected[1].id]},options),/版が変わりました/);
 stored[1][10]='公開済';
 await assert.rejects(master.approveSelected({...bulkInput,version:bulkApproved.version,questionIds:[selected[0].id]},options),/状態が変わりました/);
 stored[1][16]='pending:2:none';
 await assert.rejects(master.approveSelected({...bulkInput,version:bulkApproved.version},options),/状態が変わりました/);


});

test('manual preparation recognizes Sheets zero starts, resumes partial state, and preserves unknown data or protection',async()=>{
 const batchId=ids[0],sheetId=master.numericId(batchId),writer='writer@example-project.iam.gserviceaccount.com';
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-11-29T00:00:00Z');
 const raw=[master.HEADER,...initial.rows,initial.sourceRow];
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:writer};
 const range={sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:20,endColumnIndex:24};
 const header=['自作：分類','自作：問題文','自作：正解','自作：日本語訳・解説'];
 const response=(data,status=200)=>Response.json(data,{status});
 for(const state of ['fresh','committed','partial','occupied','bounded','missing-editors','wrong-exception','verified-owner','other-editor','group','domain','owner-lookup-denied']){
  const info={sheetId,title:'英C_Lesson9_Part3',gridProperties:{rowCount:101,columnCount:24}};
  const lock={protectedRangeId:1,description:'Yoshi.Lab 問題マスター管理領域',requestingUserCanEdit:true,
   range:{sheetId,startRowIndex:0,startColumnIndex:0},editors:{users:[writer.toUpperCase()]}};
  const ownerCases=['verified-owner','other-editor','group','domain','owner-lookup-denied'];
  if(ownerCases.includes(state))lock.editors.users.push(state==='other-editor'?'another@example.org':'owner@example.org');
  if(state==='group')lock.editors.groups=['group@example.org'];
  if(state==='domain')lock.editors.domainUsersCanEdit=true;
  if(state==='bounded')lock.range.endColumnIndex=24;
  if(state==='missing-editors')delete lock.editors;
  if(state==='wrong-exception')lock.unprotectedRanges=[{...range,startColumnIndex:19}];
  if(state==='committed'||state==='partial')lock.unprotectedRanges=[range];
  let values=state==='committed'?[header]:state==='partial'?[[],['vocabulary','kept','保全','説明']]:
   state==='occupied'?[['existing heading']]:[];
  const marker={metadataKey:'studio-manual-area',metadataValue:batchId,location:{sheetId}};
  let recorded=['committed','partial'].includes(state);
  let writes=0,ownerReads=0;
  const options={config,getRuntimeToken:async()=>'fixture',async fetcher(url,opts){
   if(url.includes('iamcredentials')){
    const scope=JSON.parse(opts.body).scope[0];
    return response({accessToken:scope.endsWith('drive.metadata.readonly')?'fixture-drive':'fixture-writer'});
   }
   if(url.startsWith('https://www.googleapis.com/drive/v3/files/')){
    ownerReads++;
    assert.equal(opts.method,'GET');
    assert.equal(opts.headers.Authorization,'Bearer fixture-drive');
    return state==='owner-lookup-denied'?response({},403):response({
     id:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,mimeType:'application/vnd.google-apps.spreadsheet',
     owners:[{emailAddress:'OWNER@example.org'}],
    });
   }
   if(url.includes('/developerMetadata/'))return recorded?response(marker):response({},404);
   if(url.includes('protectedRanges('))return response({sheets:[{properties:info,protectedRanges:[lock]}]});
   if(url.includes('?fields='))return response({sheets:[{properties:info}]});
   const body=JSON.parse(opts.body);
   if(url.endsWith('/values:batchGetByDataFilter'))return response({valueRanges:body.dataFilters.map(filter=>({
    dataFilters:[filter],valueRange:{values:filter.gridRange.startColumnIndex===20?values:raw},
   }))});
   writes++;
   assert.ok(!body.requests.some(req=>req.deleteProtectedRange));
   for(const req of body.requests){
    if(req.createDeveloperMetadata){assert.equal(recorded,false);recorded=true;}
    if(req.updateProtectedRange){
     assert.equal(req.updateProtectedRange.fields,'unprotectedRanges');
     lock.unprotectedRanges=req.updateProtectedRange.protectedRange.unprotectedRanges;
    }
    if(req.updateCells){
     assert.equal(req.updateCells.start.columnIndex,20);
     values=[req.updateCells.rows[0].values.map(cell=>cell.userEnteredValue.stringValue),...values.slice(1)];
    }
   }
   return response({});
  }};
  const prepare=()=>master.manualSheetQuestion({spreadsheetId:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,sheetId},
   'teacher',options,'prepare');
  if(['occupied','bounded','missing-editors','wrong-exception','other-editor','group','domain','owner-lookup-denied'].includes(state)){
   await assert.rejects(prepare(),state==='owner-lookup-denied'?/Driveから/:/既存/);
   assert.equal(writes,0);
  }else{
   assert.deepEqual(await prepare(),{prepared:true});
   assert.deepEqual(await prepare(),{prepared:true});
   assert.equal(writes,state==='committed'?0:1);
   if(state==='partial')assert.equal(values[1][1],'kept');
  }
  assert.equal(ownerReads,state==='verified-owner'?2:['other-editor','owner-lookup-denied'].includes(state)?1:0);
 }
});

test('inline bulk import preserves raw rows, formulas are rejected, and approval targets selected manual IDs',async()=>{
 const batchId=ids[0],sheetId=master.numericId(batchId),writer='writer@example-project.iam.gserviceaccount.com';
 const owner='owner@example.org';
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-11-29T00:00:00Z');
 initial.rows[0][10]='承認済';
 const prefix=[master.HEADER,...initial.rows,initial.sourceRow];
 const rawRow=(name,answer)=>['','','','','','',name==='library'?'単語':'vocabulary',name,answer,'訳'];
 let rows=[...prefix,rawRow('library','図書館'),rawRow('museum','博物館')];
 let writes=0,injectConcurrentInput=false,capacity=101;
 const versionLocks=new Set();
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:writer};
 const response=(data,status=200)=>Response.json(data,{status});
 const protection={protectedRangeId:1,description:'Yoshi.Lab 問題マスター管理領域',
  range:{sheetId},warningOnly:false,requestingUserCanEdit:true,editors:{users:[writer,owner]},
  unprotectedRanges:[{sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:20,endColumnIndex:24}]};
 const options={config,editorEmail:owner,getRuntimeToken:async()=>'fixture',async fetcher(url,opts){
  if(url.includes('iamcredentials'))return response({accessToken:'fixture-writer'});
  if(url.includes('/drive/v3/files/'))return response({id:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,
   mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:owner}]});
  const info={sheetId,title:'英C_Lesson9_Part3',gridProperties:{rowCount:capacity,columnCount:24}};
  if(url.includes('?fields='))return response({sheets:[{properties:info,protectedRanges:[protection]}]});
  const body=JSON.parse(opts.body);
  if(url.endsWith('/values:batchGetByDataFilter'))return response({valueRanges:body.dataFilters.map(filter=>({
   dataFilters:[filter],valueRange:{values:rows},
  }))});
  const lock=body.requests.find(req=>req.createDeveloperMetadata)?.createDeveloperMetadata.developerMetadata.metadataId;
  if(lock!==undefined&&versionLocks.has(lock))return response({},409);
  if(lock!==undefined)versionLocks.add(lock);
  writes++;
  for(const req of body.requests){
   if(req.appendDimension)capacity+=req.appendDimension.length;
   if(req.insertRange){
    const {startRowIndex,endRowIndex,endColumnIndex}=req.insertRange.range;
    assert.equal(endColumnIndex,20);
    if(injectConcurrentInput){rows.push(rawRow('late','後から入力'));injectConcurrentInput=false;}
    rows.splice(startRowIndex,0,...Array.from({length:endRowIndex-startRowIndex},()=>[]));
   }
   if(req.updateCells){
    const {start,range,data}= {start:req.updateCells.start,range:req.updateCells.range,data:req.updateCells.rows};
    if(start?.columnIndex>0){applyCellPatch(rows,req.updateCells);continue;}
    const index=start?.rowIndex??range.startRowIndex;
    rows.splice(index,(range?.endRowIndex??index+data.length)-index,
     ...data.map(row=>row.values.map(cell=>cell.userEnteredValue.stringValue)));
   }
  }
  return response({});
 }};
 const target={spreadsheetId:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,sheetId};
 const select={...target,rowNumber:prefix.length+1,rowCount:2};
 const call=(operation,body=select,opts=options)=>master.inlineManualQuestions(body,'teacher',opts,operation);
 assert.equal((await call('prepare',target)).firstInputRow,select.rowNumber);
 await assert.rejects(call('inspect',select,{...options,editorEmail:'other@example.org'}),error=>error.status===403);
 const initialPreview=await call('inspect');
 assert.deepEqual(initialPreview.items.map(item=>item.status),['未取込','未取込']);
 rows[prefix.length][8]='=1+1';
 await assert.rejects(call('import',{...select,fingerprint:initialPreview.fingerprint}),/全行/);
 rows[prefix.length][8]='changed';
 await assert.rejects(call('import',{...select,fingerprint:initialPreview.fingerprint}),/版が変わりました/);
 rows[prefix.length][8]='図書館';
 injectConcurrentInput=true;
 await call('import',{...select,fingerprint:initialPreview.fingerprint});
 const canonical=master.managedBatch(rows,sheetId);
 assert.deepEqual(canonical.at(-1),initial.sourceRow);
 assert.deepEqual(rows.slice(-3).map(row=>row[7]),['library','museum','late']);
 assert.equal(writes,2); // One capacity extension, one atomic import.
 const addedRows={...select,rowNumber:prefix.length}; // The source stayed intact and now follows the new items.
 const review=await call('inspect',addedRows);
 assert.equal(review.items.length,2);
 assert.ok(review.items.every(item=>item.status==='要確認'));
 await call('approve',{...addedRows,fingerprint:review.fingerprint});
 const approved=await call('inspect',addedRows);
 const plan=await master.managedPublication(approved,{...options,manualQuestionIds:approved.items.map(item=>item.id)},true);
 assert.deepEqual(plan.questions.vocabulary.map(item=>item.question),['library','museum']);
 const shifted={...select,rowNumber:select.rowNumber+2};
 const retry=await call('inspect',shifted);
 await call('import',{...shifted,fingerprint:retry.fingerprint});
 assert.equal(writes,3); // Retrying the draft input did not write another batch.
 const publication=await master.managedPublication({...approved,expectedSha:'a'.repeat(40)},
  {...options,manualQuestionIds:approved.items.map(item=>item.id)},false);
 await publication.finish('b'.repeat(40));
 const final=master.managedBatch(rows,sheetId);
 assert.equal(final[0][10],'承認済');
 assert.equal(final.find(row=>row[7]==='library')[10],'公開済');
 assert.equal(final.find(row=>row[7]==='museum')[10],'公開済');
});

test('direct manual publication validates all rows and resumes only its reserved IDs',async()=>{
 const batchId=ids[0],sheetId=master.numericId(batchId),writer='writer@example-project.iam.gserviceaccount.com';
 const owner='owner@example.org';
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-11-29T00:00:00Z');
 initial.rows[0][10]='承認済';
 const prefix=[master.HEADER,...initial.rows,initial.sourceRow];
 const rawRow=(name,answer)=>['','','','','','','vocabulary',name,answer,'訳'];
 let rows=[...prefix,rawRow('library','図書館'),rawRow('museum','博物館')];
 let writes=0,capacity=101;
 const versionLocks=new Set();
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:writer};
 const response=(data,status=200)=>Response.json(data,{status});
 const protection={protectedRangeId:1,description:'Yoshi.Lab 問題マスター管理領域',
  range:{sheetId},warningOnly:false,requestingUserCanEdit:true,editors:{users:[writer,owner]},
  unprotectedRanges:[{sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:20,endColumnIndex:24}]};
 const options={config,editorEmail:owner,getRuntimeToken:async()=>'fixture',async fetcher(url,opts){
  if(url.includes('iamcredentials'))return response({accessToken:'fixture-writer'});
  if(url.includes('/drive/v3/files/'))return response({id:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,
   mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:owner}]});
  const info={sheetId,title:'英C_Lesson9_Part3',gridProperties:{rowCount:capacity,columnCount:24}};
  if(url.includes('?fields='))return response({sheets:[{properties:info,protectedRanges:[protection]}]});
  const body=JSON.parse(opts.body);
  if(url.endsWith('/values:batchGetByDataFilter'))return response({valueRanges:body.dataFilters.map(filter=>({
   dataFilters:[filter],valueRange:{values:filter.gridRange.startColumnIndex===20?
    [['自作：分類','自作：問題文','自作：正解','自作：日本語訳・解説'],['vocabulary','station','駅','訳']]:rows},
  }))});
  const lock=body.requests.find(req=>req.createDeveloperMetadata)?.createDeveloperMetadata.developerMetadata.metadataId;
  if(lock!==undefined&&versionLocks.has(lock))return response({},409);
  if(lock!==undefined)versionLocks.add(lock);
  writes++;
  for(const req of body.requests){
   if(req.appendDimension)capacity+=req.appendDimension.length;
   if(req.insertRange){
    rows[1][9]='取り込み時に教師が修正した訳';
    const {startRowIndex,endRowIndex,endColumnIndex}=req.insertRange.range;
    assert.equal(endColumnIndex,20);

    rows.splice(startRowIndex,0,...Array.from({length:endRowIndex-startRowIndex},()=>[]));
   }
   if(req.updateCells){
    const {start,range,data}= {start:req.updateCells.start,range:req.updateCells.range,data:req.updateCells.rows};
    if(start){applyCellPatch(rows,req.updateCells);continue;}
    const index=start?.rowIndex??range.startRowIndex;
    rows.splice(index,(range?.endRowIndex??index+data.length)-index,
     ...data.map(row=>row.values.map(cell=>cell.userEnteredValue.stringValue)));
   }
  }
  return response({});
 }};
 const target={spreadsheetId:config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID,sheetId};
 let checks=0;
 const stage=(opts=options)=>master.stageDirectManual(target,'teacher',opts,async(slot,items)=>{
  checks++;
  assert.equal(slot.subject,'英C');
  assert.deepEqual(items.map(item=>item.question),['library','museum','station']);
  return 'a'.repeat(40);
 });
 await assert.rejects(stage({...options,editorEmail:'other@example.org'}),error=>error.status===403);
 rows[prefix.length][8]='=1+1';
 await assert.rejects(stage(),new RegExp('G〜J '+(prefix.length+1)+'行目'));
 assert.equal(writes,0);
 assert.equal(checks,0);
 rows[prefix.length][8]='図書館';
 const reserved=await stage();
 assert.equal(reserved.version,2);
 assert.equal(reserved.ids.length,3);
 assert.equal(checks,1);
 assert.equal(writes,1);
 assert.deepEqual(await stage(),reserved);
 assert.equal(checks,1);
 const plan=await master.managedPublication(reserved,{...options,manualQuestionIds:reserved.ids},false);
 assert.deepEqual(plan.questions.vocabulary.map(item=>item.question),['library','museum','station']);
 await plan.finish('b'.repeat(40));
 const final=master.managedBatch(rows,sheetId);
 assert.equal(final[0][10],'承認済');
 assert.equal(final[0][9],'取り込み時に教師が修正した訳');
 assert.ok(final.filter(row=>reserved.ids.includes(row[2])).every(row=>row[10]==='公開済'));
 assert.deepEqual(await stage(),{ids:[]});
 assert.equal(writes,2);
});

test('history uses readonly GET, isolates invalid ranges and does not hide authorization failures',async t=>{
 const batchId=ids[0],sheetId=master.numericId(batchId);
 const initial=master.prepareBatch(batch(batchId),'teacher','2026-12-01T14:33:00.000Z');
 const raw=[master.HEADER,...initial.rows,initial.sourceRow,[],['','','','','','','vocabulary','raw','訳','説明']];
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:'mock-private-master-12345',
  STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:'writer@example-project.iam.gserviceaccount.com'};
 const tabs=[{sheetId,title:"Teacher's protected tab",gridProperties:{rowCount:207,columnCount:24}},
  {sheetId:7,title:'Unrelated',gridProperties:{rowCount:3,columnCount:2}}];
 let status=400,calls=[];
 const options={config,getRuntimeToken:async()=>'fixture',async fetcher(url,opts){
  if(url.includes('iamcredentials')){
   assert.deepEqual(JSON.parse(opts.body).scope,['https://www.googleapis.com/auth/spreadsheets.readonly']);
   return Response.json({accessToken:'fixture'});
  }
  assert.equal(opts.method,'GET');
  calls.push(decodeURIComponent(url.split(config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)[1]));
  if(url.split(config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)[1].startsWith('?fields='))return Response.json({sheets:tabs.map(properties=>({properties}))});
  if(url.includes('/values:batchGet?')){
   assert.ok(new URL(url).searchParams.getAll('ranges').includes("'Teacher''s protected tab'!A1:T203"));
   return status===200?Response.json({valueRanges:[{values:raw}]}):Response.json({error:{
    status:status===403?'PERMISSION_DENIED':'INVALID_ARGUMENT',message:'private',
    details:[{'@type':'type.googleapis.com/google.rpc.ErrorInfo',reason:'ACCESS_TOKEN_SCOPE_INSUFFICIENT',metadata:{identifier:'private'}}],
   }},{status});
  }
  if(url.includes('Teacher'))return Response.json({values:raw});
  return Response.json({},{status:404});
 }};
 const result=await master.searchBatches({},options);
 assert.equal(result.unavailableTabs,1);
 assert.equal(result.batches[0].batchId,batchId);
 assert.equal(result.batches[0].items.length,initial.rows.length);
 assert.ok(calls.includes("/values/'Teacher''s protected tab'!A1:T203?fields=values"));
 status=200;calls=[];
 const exact=await master.searchBatches({batchId},options);
 assert.equal(exact.batches.length,1);
 assert.ok(!calls.some(call=>call.startsWith('/values/')));
 const warnings=t.mock.method(console,'warn',()=>{});
 status=403;calls=[];
 await assert.rejects(master.searchBatches({},options),error=>error.status===502);
 assert.ok(!calls.some(call=>call.startsWith('/values/')));
 const [logged]=warnings.mock.calls[0].arguments;
 assert.equal(JSON.parse(logged).scopeReason,'ACCESS_TOKEN_SCOPE_INSUFFICIENT');
 assert.doesNotMatch(logged,/private|identifier|Teacher/);
});

test('direct input validates Logic question formats and reports original row numbers',()=>{
 const setup={batchId:ids[0],rows:[['1',ids[0],'ai','論表','17','1','vocabulary','old']],storedRows:1,
  raw:[master.HEADER,[],[],['','','','','','','reorder','This (is, mine).','This is mine.','私のものです。']],
  legacy:[[],['cloze','This is ( ).','mine','私のものです。']]};
 assert.deepEqual(master.directManualInputs(setup).map(({type,label})=>[type,label]),[
  ['reorder','G〜J 4行目'],['cloze','U〜X 2行目'],
 ]);
 setup.raw[3][7]='This has no word tiles.';
 setup.legacy[1][2]='';
 assert.throws(()=>master.directManualInputs(setup),/G〜J 4行目.*並べ替え[^\n]*\nU〜X 2行目/);
});

test('Japanese draft and legacy source labels normalize equally for protected edits and migration',()=>{
 const {plan,replacement,sameGrids}=require('../../scripts/translate-question-master-types-244.cjs');
 const initial=master.prepareBatch(batch(ids[0]),'teacher','2026-11-29T00:00:00Z');
 const sheetId=master.numericId(ids[0]);
 const source=[master.HEADER,...initial.rows,initial.sourceRow];
 const mixed=source.map(row=>[...row]);
 mixed[1][6]='単語';
 mixed.push(['','','','','','','idiom','look up','調べる','説明']);
 const other={sheetId:703,values:[['unrelated'],['','','','','','','vocabulary']]};
 const preview=plan([{sheetId,values:mixed},other]);
 assert.deepEqual(preview.skipped,[703]);
 assert.equal(preview.changes.length,6);
 const next=mixed.map(row=>[...row]);
 for(const change of preview.changes){
  const request=replacement(change).findReplace;
  assert.deepEqual(request.range,{sheetId,startRowIndex:change.row-1,endRowIndex:change.row,startColumnIndex:6,endColumnIndex:7});
  assert.equal(request.matchEntireCell,true);
  assert.equal(request.includeFormulas,false);
  next[change.row-1][6]=change.after;
 }
 const after=plan([{sheetId,values:next},other]);
 assert.equal(after.changes.length,0);
 assert.ok(sameGrids(after,preview,'after'));
 assert.deepEqual(master.managedBatch(next,sheetId),master.managedBatch(source,sheetId));
 next[1][7]='edited concurrently';
 assert.equal(sameGrids(plan([{sheetId,values:next},other]),preview,'after'),false);
 next[1][16]='pending:1:none';
 assert.throws(()=>plan([{sheetId,values:next}]),/公開保留/);
});

test('all question labels keep the same internal format including Logic & Expression',()=>{
 const {TYPES,SHEET_TYPE_LABELS,canonicalSheetType}=require('../studio-core.cjs');
 for(const type of [...TYPES,'source']){
  assert.ok(SHEET_TYPE_LABELS[type]);
  assert.equal(canonicalSheetType(type),type);
  assert.equal(canonicalSheetType(' '+SHEET_TYPE_LABELS[type]+' '),type);
 }
 assert.equal(canonicalSheetType('=vocabulary'),'');
});

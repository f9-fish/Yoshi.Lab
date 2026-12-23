'use strict';

const {createHash,randomUUID} = require('node:crypto');
const {TYPES,SHEET_TYPE_LABELS,canonicalSheetType,compactQuestions,checkInput,checkQuestions,questionKey,sheetAnswer,readSheetQuestion,validGeneratedClosedQa} = require('./studio-core.cjs');

const HEADER = ['schema','batchId','questionId','subject','lesson','part','type','question','answer','translation',
 'status','accepted','createdAt','updatedAt','teacherUid','sourceHash','destination','commit','version','requestHash'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail = (status,message) => Object.assign(new Error(message),{status});
const hash = data => createHash('sha256').update(data).digest('hex');
const numericId = key => parseInt(hash(key).slice(0,8),16)%2147483647+1;
const legacyTitle=/^batch_([a-f0-9_]{36})$/;
const titlePart=(value,prefix)=>value.normalize('NFKC').trim()
 .replace(new RegExp('^'+prefix+'(?=\\s|[0-9])','i'),'').trim()
 .replace(/[^\p{L}\p{N}_-]+/gu,'_').replace(/^_+|_+$/g,'')||'NA';
const batchTitle=(subject,lesson,part)=>subject+'_Lesson'+titlePart(lesson,'Lesson')+'_Part'+titlePart(part,'Part');
function availableTitle(base,titles){
 const used=new Set(titles.map(title=>title.toLowerCase()));
 for(let n=1;n<=used.size+1;n++){
  const suffix=n===1?'':'_'+String(n).padStart(2,'0');
  const candidate=base.slice(0,100-suffix.length).replace(/[\uD800-\uDBFF]$/,'')+suffix;
  if(!used.has(candidate.toLowerCase()))return candidate;
 }
 throw fail(409,'利用できるタブ名を確認できません');
}
const rowData = rows => rows.map(row=>({values:row.map(stringValue=>({userEnteredValue:{stringValue}}))}));

const sheetRows=rows=>rows.map(row=>row.map((value,index)=>index===6?SHEET_TYPE_LABELS[value]:value));

function prepareBatch(body,uid,now) {
 const {batchId} = body;
 if(typeof batchId!=='string'||!UUID.test(batchId))throw fail(400,'保存バッチIDが不正です');
 const input=checkInput(body);
 if(body.source.length>20000)throw fail(400,'本文を2万文字以内で入力してください');
 const questions=checkQuestions(body.questions,{allowEmpty:true,subject:input.subject});
 if(!Object.values(questions).some(items=>items.length))throw fail(400,'保存する問題を1問以上指定してください');
 const sourceHash=hash(body.source);
 const {subject,lesson,part}=input;
 const adopted=body.manual===true?Object.fromEntries(TYPES.map(type=>[type,questions[type].map((_,i)=>body.questions[type][i]?.accepted!==false)])):null;
 const fingerprint=hash(JSON.stringify({uid,subject,lesson,part,sourceHash,questions:compactQuestions(questions),...(adopted?{adopted:compactQuestions(adopted)}:{})}));
 // Persist the immutable ordinal in new IDs only. No new columns or changes to existing IDs.
 const ordered=Object.values(questions).flat().some(q=>q.sourceOrder);
 const entries=TYPES.flatMap(type=>questions[type].map((q,index)=>({type,q,index})));
 if(ordered){
  entries.sort((a,b)=>a.q.sourceOrder-b.q.sourceOrder);
  if(entries.some(({q},i)=>q.sourceOrder!==i+1))throw fail(400,'原文の問題数と出題順が一致しません');
 }
 const rows=entries.map(({type,q,index})=>[
  '1',batchId,batchId+':'+type+':'+(index+1)+(ordered?':original:'+q.sourceOrder:''),subject,lesson,part,type,q.question,sheetAnswer(q),q.translation,
  '要確認',String(adopted?.[type][index]??true),now,now,uid,sourceHash,'','','1',fingerprint
 ]);
 const sourceRow=['1',batchId,batchId+':source',subject,lesson,part,'source',body.source,'','',
  '', '',now,now,uid,sourceHash,'','','1',fingerprint];
 return {batchId,title:batchTitle(subject,lesson,part),fingerprint,rows,sourceRow};
}

function validSavedBatch(values,batch) {
 if(!Array.isArray(values)||JSON.stringify(values[0])!==JSON.stringify(HEADER)||!([batch.rows.length+1,batch.rows.length+2].includes(values.length)))return false;
 const source=values[batch.rows.length+1];
 if(source&&(!Array.isArray(source)||source.length!==HEADER.length||
  source.some((cell,i)=>i===12||i===13?cell!==values[1][12]:cell!==batch.sourceRow[i])))return false;
 return values.slice(1,batch.rows.length+1).every((row,i)=>Array.isArray(row)&&row.length===HEADER.length&&row.every((cell,j)=>{
  if(Number(row[18])>1&&[7,8,9,10,11,13,16,17,18].includes(j))return typeof cell==='string';
  if(j===12||j===13)return typeof cell==='string'&&Number.isFinite(Date.parse(cell))&&cell===values[1][12];
  return cell===batch.rows[i][j];
 }));
}

function sharedDraftsEnabled(config) {
 return Boolean(config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID||config.STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT);
}

function storageConfig(config) {
 const sheet=config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID;
 const writer=config.STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT;
 if(!/^[\w-]{20,100}$/.test(sheet||'')||!/^\w[\w-]*@[\w-]+\.iam\.gserviceaccount\.com$/.test(writer||'')||
   writer===config.STUDIO_MASTER_READER_SERVICE_ACCOUNT||sheet===config.STUDIO_MASTER_SPREADSHEET_ID||
   sheet===config.STUDIO_MASTER_CANDIDATE_SPREADSHEET_ID||sheet==='1QK19vwZlG5_7uURKLi33W1zutKtAin5sKo8kbULVTrU')
  return null;
 return {sheet,writer};
}

async function authenticatedSheets({config,fetcher,getRuntimeToken},readOnly=false) {
 const settings=storageConfig(config);
 if(!settings)throw fail(503,'問題マスター専用の保存設定を確認してください');
 const {sheet,writer}=settings;
 const signal=AbortSignal.timeout(18000);
 const bearer=await getRuntimeToken();
 if(!bearer)throw fail(502,'問題マスターの実行認証を確認できません');
 async function mint(scope){
  const response=await fetcher('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+encodeURIComponent(writer)+':generateAccessToken',{
   method:'POST',signal,redirect:'error',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
   body:JSON.stringify({scope:[scope],lifetime:'300s'})
  });
  if(!response.ok)throw fail(502,'問題マスターの保存用アカウントを確認してください');
  const {accessToken}=await response.json();
  if(typeof accessToken!=='string'||!accessToken)throw fail(502,'問題マスターの保存認証が取得できません');
  return accessToken;
 }
 const accessToken=await mint('https://www.googleapis.com/auth/spreadsheets'+(readOnly?'.readonly':''));
 const request=(path,body)=>fetcher('https://sheets.googleapis.com/v4/spreadsheets/'+sheet+path,{
  method:body?'POST':'GET',signal,redirect:'error',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 let owner;
 request.lookupOwner=()=>owner??= (async()=>{
  const token=await mint('https://www.googleapis.com/auth/drive.metadata.readonly');
  const response=await fetcher('https://www.googleapis.com/drive/v3/files/'+sheet+
   '?supportsAllDrives=true&fields=id,mimeType,trashed,driveId,owners(emailAddress)',{
   method:'GET',signal,redirect:'error',headers:{Authorization:'Bearer '+token},
  });
  if(!response.ok)throw fail(502,'Driveから問題マスターの所有者を確認できません。Drive APIと閲覧権限を確認してください');
  const file=await response.json();
  const email=file.owners?.[0]?.emailAddress;
  if(file.id!==sheet||file.mimeType!=='application/vnd.google-apps.spreadsheet'||file.trashed===true||
     file.driveId||file.owners?.length!==1||typeof email!=='string'||!email.includes('@'))
   throw fail(409,'問題マスターの単独所有者を確認できません');
  return email.toLowerCase();
 })();
 return request;
}

async function checkQuestionMaster(options) {
 try{
  const request=await authenticatedSheets(options,true);
  const response=await request('?fields=spreadsheetId');
  if(!response.ok)throw fail(502,'問題マスターへの閲覧アクセスを確認できません');
  const result=await response.json();
  if(result.spreadsheetId!==options.config.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)
   throw fail(502,'接続した問題マスターを確認できません');
  return {connected:true,readOnly:true};
 }catch(error){
  if(error.status)throw error;
  throw fail(502,'問題マスターの接続を確認できません');
 }
}

async function sheetProperties(request){
 const response=await request('?fields=sheets(properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount)))');
 if(!response.ok)throw fail(502,'問題マスターのタブ情報を取得できません');
 const {sheets=[]}=await response.json();
 return sheets.map(item=>item.properties).filter(sheet=>Number.isInteger(sheet?.sheetId)&&typeof sheet.title==='string');
}

async function sheetValuesError(response,method,tabCount){
 let detail;
 try{detail=(await response.json())?.error;}catch{/* Some upstream errors have no JSON body. */}
 const statuses=['INVALID_ARGUMENT','PERMISSION_DENIED','UNAUTHENTICATED','NOT_FOUND','RESOURCE_EXHAUSTED','UNAVAILABLE','INTERNAL','FAILED_PRECONDITION','DEADLINE_EXCEEDED'];
 const reasons=['ACCESS_TOKEN_SCOPE_INSUFFICIENT','SERVICE_DISABLED','IAM_PERMISSION_DENIED','USER_PROJECT_DENIED'];
 const upstreamReason=Array.isArray(detail?.details)?detail.details.find(entry=>
  entry?.['@type']==='type.googleapis.com/google.rpc.ErrorInfo'&&reasons.includes(entry.reason))?.reason:null;
 const legacyReason=Array.isArray(detail?.errors)&&detail.errors.some(entry=>entry?.reason==='insufficientPermissions')?
  'insufficientPermissions':null;
 const upstreamStatus=Number.isInteger(response.status)?response.status:null;
 console.warn(JSON.stringify({event:'studio_sheet_values_failed',method,httpStatus:upstreamStatus,
  reason:statuses.includes(detail?.status)?detail.status:null,scopeReason:upstreamReason||legacyReason,tabCount}));
 return Object.assign(fail(502,'問題マスターのバッチを取得できません'),{upstreamStatus});
}

async function valuesById(request,sheets,valueRenderOption){
 if(!sheets.length)return new Map();
 const dataFilters=sheets.map(sheet=>({gridRange:{sheetId:sheet.sheetId,
  endRowIndex:Math.min(sheet.gridProperties?.rowCount||103,203),
  endColumnIndex:Math.min(sheet.gridProperties?.columnCount||HEADER.length,HEADER.length)}}));
 const response=await request('/values:batchGetByDataFilter',{dataFilters,majorDimension:'ROWS',...(valueRenderOption?{valueRenderOption}:{})});
 if(!response.ok)throw await sheetValuesError(response,'values.batchGetByDataFilter',sheets.length);
 const {valueRanges}=await response.json();
 if(!Array.isArray(valueRanges))throw fail(502,'問題マスターの応答形式が不正です');
 const allowed=new Set(sheets.map(sheet=>sheet.sheetId)), rows=new Map();
 for(const range of valueRanges){
  const filters=range.dataFilters;
  const id=filters?.[0]?.gridRange?.sheetId;
  if(filters?.length!==1||!allowed.has(id)||rows.has(id))
   throw fail(502,'問題マスターのタブIDが応答と一致しません');
  rows.set(id,range.valueRange?.values);
 }
 return rows;
}

function managedBatch(values,sheetId){
 const input=Array.isArray(values)?values.slice(1):[];
 const firstDraft=input.findIndex(row=>row?.[0]===''||!row?.length);
 const rows=(firstDraft<0?input:input.slice(0,firstDraft)).map(row=>Array.isArray(row)?
  row.map((value,index)=>index===6?canonicalSheetType(value):value):row);
 const drafts=firstDraft<0?[]:input.slice(firstDraft);
 if(drafts.some(row=>!Array.isArray(row)||row.some((value,index)=>(index<6||index>9)&&value!=='')))return null;
 const first=rows[0], id=first?.[1];
 if(!Array.isArray(first)||rows.length>101||JSON.stringify(values[0])!==JSON.stringify(HEADER)||
    !UUID.test(id)||numericId(id)!==sheetId||!TYPES.includes(first[6])||
    !['英C','論表'].includes(first[3])||!first[4]||!first[5]||
    new Set(rows.map(row=>row?.[2])).size!==rows.length||
    rows.some((row,i)=>!Array.isArray(row)||row.length!==HEADER.length||row.some(cell=>typeof cell!=='string')||row[0]!=='1'||row[1]!==id||
     row[3]!==first[3]||row[4]!==first[4]||row[5]!==first[5]||
     !(TYPES.includes(row[6])||(i===rows.length-1&&row[6]==='source'))))
  return null;
 return rows;
}

async function saveBatch(body,uid,options) {
 const batch=prepareBatch(body,uid,new Date().toISOString());
 try{
  const request=await authenticatedSheets(options);
  const sheetId=numericId(batch.batchId);
  const rows=rowData([HEADER,...sheetRows([...batch.rows,batch.sourceRow])]);
  let sheets=await sheetProperties(request);
  for(let attempt=0;attempt<=3;attempt++){
   const found=sheets.find(sheet=>sheet.sheetId===sheetId);
   if(found){
    const values=(await valuesById(request,[found])).get(sheetId);
    const managed=managedBatch(values,sheetId);
    const modified=managed?.some(row=>row[6]!=='source'&&Number(row[18])>1);
    const matches=modified?managed.every(row=>row[1]===batch.batchId&&row[19]===batch.fingerprint):
     validSavedBatch(managed?[HEADER,...managed]:values,batch);
    if(!managed||!matches)
     throw fail(409,'同じバッチIDの保存内容が一致しません。管理者に確認してください');
    return {batchId:batch.batchId,savedCount:batch.rows.length,status:'要確認',reviewVersion:1,
     reviewIds:Object.fromEntries(TYPES.map(type=>[type,batch.rows.filter(row=>row[6]===type).map(row=>row[2])]))};
   }
   if(attempt===3)break;
   const title=availableTitle(batch.title,sheets.map(sheet=>sheet.title));
   let write;
   try{
    write=await request(':batchUpdate',{requests:[
     {addSheet:{properties:{sheetId,title,gridProperties:{rowCount:batch.rows.length+3,columnCount:HEADER.length}}}},
     {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows,fields:'userEnteredValue'}}
    ]});
   }catch{/* Verify by immutable ID if the write response was lost. */}
   if(write?.status===403)throw fail(502,'問題マスターへの編集権限を確認してください');
   sheets=await sheetProperties(request);
   if(!sheets.some(sheet=>sheet.sheetId===sheetId)&&
      !([400,409].includes(write?.status)&&sheets.some(sheet=>sheet.title.toLowerCase()===title.toLowerCase())))break;
  }
  throw fail(502,'全問の保存を確認できませんでした。同じバッチを再試行してください');
 }catch(error){
  if(error.status)throw error;
  throw fail(502,'問題マスターに接続できませんでした。同じバッチを再試行してください');
 }
}

function cursorId(cursor){
 if(!cursor)return Infinity;
 if(/^id:[0-9]{1,10}$/.test(cursor)){
  const id=Number(cursor.slice(3));
  if(id>0&&id<=2147483647)return id;
 }
 const legacy=legacyTitle.exec(cursor)?.[1].replaceAll('_','-');
 if(legacy&&UUID.test(legacy))return numericId(legacy);
 throw fail(400,'履歴の検索条件が不正です');
}

function historyRange(sheet){
 const lastRow=Math.min(sheet.gridProperties?.rowCount||103,203);
 const lastColumn=String.fromCharCode(64+Math.min(sheet.gridProperties?.columnCount||HEADER.length,HEADER.length));
 return "'"+sheet.title.replaceAll("'","''")+"'!A1:"+lastColumn+lastRow;
}

async function historyValues(request,sheets,valueRenderOption){
 if(!sheets.length)return {values:new Map(),unavailableTabs:0};
 const ranges=sheets.map(historyRange);
 const params=new URLSearchParams({majorDimension:'ROWS',fields:'valueRanges(values)',...(valueRenderOption?{valueRenderOption}:{})});
 for(const range of ranges)params.append('ranges',range);
 const response=await request('/values:batchGet?'+params);
 if(response.ok){
  const {valueRanges}=await response.json();
  // The Sheets API returns ValueRanges in the same order as the requested ranges.
  if(!Array.isArray(valueRanges)||valueRanges.length!==sheets.length)
   throw fail(502,'問題マスターの応答形式が不正です');
  return {values:new Map(sheets.map((sheet,i)=>[sheet.sheetId,valueRanges[i]?.values])),unavailableTabs:0};
 }
 const error=await sheetValuesError(response,'values.batchGet',sheets.length);
 if(![400,404].includes(error.upstreamStatus))throw error;
 const entries=await Promise.all(sheets.map(async (sheet,i)=>{
  const fallback=await request('/values/'+encodeURIComponent(ranges[i])+'?fields=values'+(valueRenderOption?'&valueRenderOption='+valueRenderOption:''));
  if(fallback.ok)return [sheet.sheetId,(await fallback.json()).values];
  const failure=await sheetValuesError(fallback,'values.get',1);
  if(![400,404].includes(failure.upstreamStatus))throw failure;
  return null;
 }));
 const values=new Map(entries.filter(Boolean));
 if(!values.size)throw error;
 return {values,unavailableTabs:sheets.length-values.size};
}

async function searchBatches(body,options) {
 const {subject='',lesson='',part='',type='',status='',date='',cursor='',batchId=''}=body;
 if([subject,lesson,part,type,status,date,cursor,batchId].some(value=>typeof value!=='string'||value.length>80)||
    (batchId&&!UUID.test(batchId))||(subject&&!['英C','論表'].includes(subject))||(type&&!TYPES.includes(type))||
    (status&&!['要確認','承認済','公開済','取下げ済'].includes(status))||(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date)))throw fail(400,'履歴の検索条件が不正です');
 const previous=cursorId(cursor);
 try{
  const request=await authenticatedSheets(options,true);
  const candidates=(await sheetProperties(request)).filter(sheet=>sheet.sheetId>0&&sheet.sheetId<previous&&(!batchId||sheet.sheetId===numericId(batchId))&&
   (!sheet.sheetType||sheet.sheetType==='GRID')).sort((a,b)=>b.sheetId-a.sheetId);
  const page=candidates.slice(0,8);
  const {values,unavailableTabs}=await historyValues(request,page);
  const batches=[];
  for(const sheet of page){
   const managed=managedBatch(values.get(sheet.sheetId),sheet.sheetId);
   if(!managed)continue;
   const rows=[HEADER,...managed];
   const [,savedBatchId,,savedSubject,savedLesson,savedPart]=rows[1];
   if(batchId&&savedBatchId!==batchId)continue;
   const createdAt=rows[1][12];
   if((subject&&subject!==savedSubject)||(lesson&&lesson!==savedLesson)||(part&&part!==savedPart)||
      (date&&date!==new Date(Date.parse(createdAt)+9*3600000).toISOString().slice(0,10)))continue;
   const source=rows.at(-1)[6]==='source'?rows.at(-1)[7]:null;
   const items=rows.slice(1).filter(row=>row[6]!=='source').filter(row=>(!type||row[6]===type)&&(!status||row[10]===status)).map(row=>({
    id:row[2],type:row[6],...readSheetQuestion(row[6],...row.slice(7,10),row[2]),status:row[10],accepted:row[11]==='true',
    updatedAt:row[13],pending:row[16].startsWith('pending:'),withdrawing:row[16].startsWith('pending:withdraw:'),destination:row[16].startsWith('pending:')?'':row[16],commit:row[17],version:Number(row[18]),
   }));
   if(items.length)batches.push({batchId:savedBatchId,subject:savedSubject,lesson:savedLesson,part:savedPart,createdAt,items,source,version:Number(rows[1][18]),pending:rows.slice(1).some(row=>row[16].startsWith('pending:'))});
  }
  return {batches,nextCursor:candidates.length>page.length?'id:'+page.at(-1).sheetId:null,...(unavailableTabs?{unavailableTabs}:{})};
 }catch(error){
  if(error.status)throw error;
  throw fail(502,'問題マスターの履歴に接続できません');
 }
}

async function approveSelected(body,options){
 const {batchId,version,questionIds}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||!Number.isSafeInteger(version)||version<1||
    !Array.isArray(questionIds)||!questionIds.length||questionIds.length>100||
    questionIds.some(id=>typeof id!=='string'||!id||id.length>100)||new Set(questionIds).size!==questionIds.length)
  throw fail(400,'承認する問題の選択を確認してください');
 const request=await authenticatedSheets(options);
 const rows=await readRows(request,batchId);
 const current=Number(rows[0][18]);
 const selected=rows.filter(row=>questionIds.includes(row[2]));
 if(selected.length!==questionIds.length||selected.some(row=>!['要確認','承認済'].includes(row[10]))||
    rows.some(row=>row[18]!==String(current)||row[16].startsWith('pending:')))
  throw fail(409,'選択した問題または公開状態が変わりました。履歴を再検索してください');
 if((current===version||current===version+1)&&selected.every(row=>row[10]==='承認済'&&row[11]==='true'))
  return {version:current,questionIds};
 if(current!==version)throw fail(409,'バッチの版が変わりました。履歴を再検索してください');
 approvedQuestions(selected);
 const now=new Date().toISOString();
 for(const row of selected){row[10]='承認済';row[11]='true';row[13]=now;}
 await writeRows(request,batchId,version,rows);
 return {version:version+1,questionIds};
}

async function reviewBatch(body,options){
 const {batchId,version,items}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||!Number.isSafeInteger(version)||version<1||
    !Array.isArray(items)||!items.length||items.length>100||
    items.some(item=>!item||typeof item.id!=='string'||item.id.length>100||typeof item.accepted!=='boolean')||
    new Set(items.map(item=>item.id)).size!==items.length||!items.some(item=>item.accepted))
  throw fail(400,'問題と採用設定を確認してください');
 const request=await authenticatedSheets(options);
 const rows=await readRows(request,batchId);
 const current=Number(rows[0][18]);
 if(rows.some(row=>row[18]!==String(current)||row[16].startsWith('pending:')||
    !['要確認','承認済'].includes(row[10]))||rows.length!==items.length)
  throw fail(409,'バッチの公開状態か問題数が変わりました。履歴で確認してください');
 const questions=new Map(items.map(item=>[item.id,item]));
 const same=rows.every(row=>{
  const item=questions.get(row[2]);
  return item&&row[10]===(item.accepted?'承認済':'要確認')&&row[11]===String(item.accepted)&&
   [item.question,sheetAnswer(item),item.translation].every((value,index)=>typeof value==='string'&&value.trim()===row[7+index]);
 });
 const questionIds=items.filter(item=>item.accepted).map(item=>item.id);
 if(same&&(current===version||current===version+1))return {version:current,questionIds};
 if(current!==version)throw fail(409,'バッチの版が変わりました。履歴で確認してください');
 const now=new Date().toISOString();
 for(const row of rows){
  const item=questions.get(row[2]);
  if(!item)throw fail(409,'保存済み問題と確認対象が一致しません');
  const previous=readSheetQuestion(row[6],...row.slice(7,10),row[2]);
  const normalized=checkQuestions({[row[6]]:[{...previous,...item}]},
   {allowEmpty:true,requireAllTypes:false,subject:row[3]})[row[6]][0];
  row.splice(7,5,normalized.question,sheetAnswer(normalized),normalized.translation,item.accepted?'承認済':'要確認',String(item.accepted));
  row[13]=now;
 }
 approvedQuestions(rows);
 await writeRows(request,batchId,current,rows);
 return {version:current+1,questionIds};
}

async function updateQuestion(body,options) {
 const {batchId,questionId,version,operation}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||(operation!=='add'&&(typeof questionId!=='string'||questionId.length>100))||
    !Number.isSafeInteger(version)||version<1||!['edit','approve','return','add','delete'].includes(operation))
  throw fail(400,'変更する問題と版番号を確認してください');
 try{
  const request=await authenticatedSheets(options);
  const batch=await readBatch(request,batchId);
  const {rows}=batch;
  if(rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
   throw fail(409,'別の教員による変更または公開処理を確認してください');
  let row=rows.find(row=>row[2]===questionId);
  if(operation==='add'){
   if(!TYPES.includes(body.type)||rows.length>=100)throw fail(400,'問題種別または教材件数を確認してください');
   row=[...rows[0]];
   row[2]=batchId+':manual:'+randomUUID();
   row[6]=body.type;
   row[12]=new Date().toISOString();
   row[16]='';row[17]='';
   rows.push(row);
  }
  if(!row)throw fail(404,'変更対象の問題が見つかりません');
  if(operation!=='add'&&['公開済','取下げ済'].includes(row[10]))throw fail(409,'公開済みの問題は変更できません');
  if(operation==='delete'){
   if(rows.length===1)throw fail(400,'教材には1問以上必要です');
   rows.splice(rows.indexOf(row),1);
   await writeRows(request,batchId,version,rows,batch);
   return {version:version+1,deleted:true};
  }
  if(operation==='edit'||operation==='add'){
   if(typeof body.accepted!=='boolean')throw fail(400,'採用設定を確認してください');
   const previous=operation==='edit'?readSheetQuestion(row[6],...row.slice(7,10),row[2]):{};
   const item=checkQuestions({[row[6]]:[{...previous,...body}]},
    {allowEmpty:true,requireAllTypes:false,subject:row[3]})[row[6]][0];
   row.splice(7,5,item.question,sheetAnswer(item),item.translation,'要確認',String(body.accepted));
  }else{
   if(operation==='approve'&&row[11]!=='true')throw fail(400,'採用した問題だけを承認できます');
   row[10]=operation==='approve'?'承認済':'要確認';
  }
  const questions=Object.fromEntries(TYPES.map(type=>[type,rows.filter(r=>r[6]===type)
   .map(r=>readSheetQuestion(r[6],...r.slice(7,10),r[2]))]));
  const normalized=checkQuestions(questions,{allowEmpty:true,subject:rows[0]?.[3]});
  if(operation==='edit'||operation==='add'){
   const index=rows.filter(r=>r[6]===row[6]).indexOf(row);
   const item=normalized[row[6]][index];
   row.splice(7,3,item.question,sheetAnswer(item),item.translation);
  }
  row[13]=new Date().toISOString();
  await writeRows(request,batchId,version,rows,operation==='add'?batch:undefined);
  return {version:version+1,status:row[10],questionId:row[2]};
 }catch(error){
  if(error.status)throw error;
  throw fail(502,'変更を確認できません。履歴を再検索してください');
 }
}

async function readBatch(request,batchId) {
 const sheetId=numericId(batchId);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 if(!sheet)throw fail(404,'変更対象のバッチを取得できません');
 const rows=managedBatch((await valuesById(request,[sheet])).get(sheetId),sheetId);
 if(!rows||rows[0][1]!==batchId)throw fail(502,'バッチの保存形式を確認できません');
 const source=rows.at(-1)[6]==='source'?rows.at(-1):null;
 return {rows:source?rows.slice(0,-1):rows,source,gridRows:sheet.gridProperties?.rowCount,storedRows:rows.length};
}
async function readRows(request,batchId){
 return (await readBatch(request,batchId)).rows;
}

async function writeRows(request,batchId,version,rows,batch,extra=[],appendOnly=false) {
  for(const r of rows)r[18]=String(version+1);
  const sheetId=numericId(batchId);
  // An explicit, unique metadata ID is a compare-and-set token for this batch version.
  // Sheets validates and applies both requests atomically, including concurrent calls.
  const content=batch?.source?[...rows,batch.source]:rows;
  const endRow=1+Math.max(content.length,batch?.storedRows||0);
  if(batch&&!Number.isInteger(batch.gridRows))throw fail(502,'タブの行数を確認できません');
  const requests=[
   {createDeveloperMetadata:{developerMetadata:{metadataId:numericId('edit:'+batchId+':'+version),
    metadataKey:'batch-version',metadataValue:batchId+':'+version,visibility:'DOCUMENT',location:{sheetId}}}},
  ];
  requests.push(...extra);
  if(batch&&content.length>batch.storedRows){
  // Make space in A:T before the draft area, including when a cell was typed after the read.
  // U:X is never shifted; previous manual-input rows keep their coordinates.
  const growth=content.length-batch.storedRows;
  const startRowIndex=batch.storedRows+1;
  requests.push({appendDimension:{sheetId,dimension:'ROWS',length:growth}});
  requests.push({insertRange:{range:{sheetId,startRowIndex,endRowIndex:startRowIndex+growth,
   startColumnIndex:0,endColumnIndex:HEADER.length},shiftDimension:'ROWS'}});
 }else if(batch&&endRow>batch.gridRows)requests.push({appendDimension:{sheetId,dimension:'ROWS',length:endRow-batch.gridRows}});
  const destination=batch?{range:{sheetId,startRowIndex:1,endRowIndex:endRow,startColumnIndex:0,endColumnIndex:HEADER.length}}:
   {start:{sheetId,rowIndex:1,columnIndex:0}};
  if(appendOnly){
   // Preserve existing G:J even if the owner edits a published row between the last read and this write.
   const existing=batch.storedRows-(batch.source?1:0);
   requests.push(
    {updateCells:{start:{sheetId,rowIndex:1,columnIndex:18},
     rows:rowData(rows.slice(0,existing).map(row=>[row[18]])),fields:'userEnteredValue'}},
    {updateCells:{start:{sheetId,rowIndex:1+existing,columnIndex:0},
     rows:rowData(sheetRows(content.slice(existing))),fields:'userEnteredValue'}},
   );
  }else requests.push({updateCells:{...destination,rows:rowData(sheetRows(content)),fields:'userEnteredValue'}});
  const result=await request(':batchUpdate',{requests});
  if([400,409].includes(result.status))throw fail(409,'更新競合または保存形式の不一致です。履歴を再検索してください');
  if(!result.ok)throw fail(502,'変更を確認できません。履歴を再検索してください');
}

const STAGE_COLUMNS=['分類','問題文','正解','日本語訳・解説','操作'];
const MANUAL_HEADER=['自作：分類','自作：問題文','自作：正解','自作：日本語訳・解説'];
const manualRange=sheetId=>({sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:20,endColumnIndex:24});
const PROTECTION='Yoshi.Lab 問題マスター管理領域';
const DIGEST=/^[a-f0-9]{64}$/;
const snapshot=batch=>hash(JSON.stringify([batch.rows,batch.source]));
const stageKey=(batchId,version,uid)=>numericId('stage:'+JSON.stringify([batchId,version,uid]));

function fullSheetRange(range,sheetId){
 // The API may explicitly return the zero starts of an otherwise unbounded GridRange.
 return range?.sheetId===sheetId&&Object.entries(range).every(([key,value])=>
  key==='sheetId'||((key==='startRowIndex'||key==='startColumnIndex')&&value===0));
}

function manualException(protection,sheetId){
 const ranges=protection.unprotectedRanges;
 if(!Array.isArray(ranges)||ranges.length!==1)return false;
 const expected=manualRange(sheetId),actual=ranges[0];
 return Object.keys(expected).length===Object.keys(actual||{}).length&&
  Object.entries(expected).every(([key,value])=>actual[key]===value);
}

async function checkProtection(request,sheetId,writer,create=false,manual=false){
 const response=await request('?fields=sheets(properties(sheetId),protectedRanges(protectedRangeId,description,range,warningOnly,requestingUserCanEdit,editors,unprotectedRanges))');
 if(!response.ok)throw fail(502,'管理領域の保護を確認できません');
 const {sheets}=await response.json();
 const sheet=sheets?.find(item=>item.properties?.sheetId===sheetId);
 if(!sheet)throw fail(404,'対象タブが見つかりません');
 const protections=sheet.protectedRanges||[];
 const writerEmail=writer.toLowerCase();
 let locked;
 for(const p of protections){
  if(p.description!==PROTECTION||p.warningOnly===true||p.requestingUserCanEdit===false||
    !fullSheetRange(p.range,sheetId)||(p.unprotectedRanges?.length&&!manualException(p,sheetId))||
    p.editors?.domainUsersCanEdit||p.editors?.groups?.length)continue;
  const raw=p.editors?.users;
  if(!Array.isArray(raw)||raw.some(user=>typeof user!=='string'))continue;
  const users=new Set(raw.map(user=>user.toLowerCase()));
  if(!users.has(writerEmail))continue;
  if(users.size===1||(users.size===2&&p.requestingUserCanEdit===true&&users.has(await request.lookupOwner()))){
   locked=p;
   break;
  }
 }
 if(locked&&(!manual||manualException(locked,sheetId)))return locked;
 if(manual&&create){
  if(!locked&&protections.length)throw fail(409,'既存の保護設定を確認してください');
  if(locked&&!Number.isInteger(locked.protectedRangeId))throw fail(409,'既存の保護IDを確認してください');
  return locked||null;
 }
 if(!create)throw fail(409,'原本タブの保護が確認できません。管理者に確認してください');
 const result=await request(':batchUpdate',{requests:[{addProtectedRange:{protectedRange:{
  description:PROTECTION,range:{sheetId},warningOnly:false,editors:{users:[writer]},
 }}}]});
 if(!result.ok)throw fail(409,'原本タブを保護できません。管理者に確認してください');
 await checkProtection(request,sheetId,writer);
}

function stageChanges(values,batch,operationKey,uid,now){
 const base=snapshot(batch);
 if(!Array.isArray(values)||values.length>101||JSON.stringify(values[0])!==JSON.stringify([...STAGE_COLUMNS,base]))
  throw fail(409,'編集タブの見出しまたは原本が変わりました。最新の履歴から作り直してください');
 const rows=[],changes=[];
 for(let i=0;i<100;i++){
  const original=batch.rows[i],raw=values[i+1]||[];
  if(!Array.isArray(raw)||raw.length>6||raw.some(value=>typeof value!=='string'||value.startsWith('='))||
     (raw[5]||'')!==(original?.[2]||''))
   throw fail(400,`編集タブの ${i+2} 行目の形式を確認してください`);
  const [type='',question='',answer='',translation='',action='']=raw;
  const cells=[canonicalSheetType(type),...([question,answer,translation].map(value=>value.trim()))];
  const editing=original&&cells.some((value,j)=>value!==original[j+6]);
  const immutable=original&&['公開済','取下げ済'].includes(original[10]);
  if(action&&(!original||action!=='削除'))throw fail(400,`${i+2} 行目の操作欄を確認してください`);
  if(immutable&&(editing||action))throw fail(409,'公開・取り下げ済みの問題は編集タブから変更できません');
  if(action==='削除'){
   changes.push({operation:'削除',before:original[7]});
   continue;
  }
  if(!original&&!type.trim()&&cells.slice(1).every(value=>!value))continue;
  if(!TYPES.includes(cells[0])||cells.slice(1).some(value=>!value))
   throw fail(400,`${i+2} 行目の分類・問題文・正解・訳を入力してください。削除は操作欄を使ってください`);
  if(original&&!editing){rows.push([...original]);continue;}
  const row=[...(original||batch.rows[0])];
  if(!original){row[2]=row[1]+':sheet:'+hash(operationKey+':'+i).slice(0,24);row[12]=now;row[11]='true';}
  row.splice(6,5,...cells,'要確認');
  row[13]=now;row[14]=uid;row[16]='';row[17]='';
  rows.push(row);
  changes.push({operation:original?'編集':'追加',before:original?.[7],type:cells[0],question:cells[1],answer:cells[2],translation:cells[3]});
 }
 if(!rows.length)throw fail(400,'バッチには1問以上必要です');
 approvedQuestions(rows);
 return {rows,changes};
}

async function sheetEditing(body,uid,options,operation){
 const {batchId,version,fingerprint}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||!Number.isSafeInteger(version)||version<1||
    (operation==='import'&&(typeof fingerprint!=='string'||!DIGEST.test(fingerprint))))
  throw fail(400,'バッチと編集プレビューを確認してください');
 const request=await authenticatedSheets(options);
 const sheetId=stageKey(batchId,version,uid);
 const canonical=numericId(batchId);
 const storage=storageConfig(options.config);
 const key=JSON.stringify([batchId,version,uid,sheetId]);
 const receiptId=operation==='import'?numericId('import:'+key+':'+fingerprint):null;
 if(receiptId){
  const receipt=await request('/developerMetadata/'+receiptId);
  if(receipt.ok){
   const {metadataKey,metadataValue,location}=await receipt.json();
   if(metadataKey==='studio-sheet-import'&&metadataValue===fingerprint&&location?.sheetId===canonical)
    return {version:version+1,alreadyImported:true};
   throw fail(409,'取込記録が別の操作と競合しています');
  }
  if(receipt.status!==404)throw fail(502,'取込記録を確認できません');
 }
 // Check the identity before protecting a tab, then read again under protection.
 const before=operation==='open'?await readBatch(request,batchId):null;
 if(before?.rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
  throw fail(409,'Studioの版が変わったか公開処理中です。履歴を更新してください');
 await checkProtection(request,canonical,storage.writer,operation==='open');
 const batch=await readBatch(request,batchId);
 if(batch.rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
  throw fail(409,'Studioの版が変わったか公開処理中です。履歴を更新してください');
 const base=snapshot(batch);
 if(before&&snapshot(before)!==base)throw fail(409,'原本の内容が変わりました。履歴を更新してください');
 const sheets=await sheetProperties(request);
 let sheet=sheets.find(item=>item.sheetId===sheetId);
 if(!sheet&&operation==='open'){
  const title=availableTitle('編集_'+batchTitle(...batch.rows[0].slice(3,6))+'_v'+version,sheets.map(s=>s.title));
  const rows=[[...STAGE_COLUMNS,base],...batch.rows.map(row=>[SHEET_TYPE_LABELS[row[6]],...row.slice(7,10),'',row[2]])];
  const grid={sheetId,startRowIndex:1,endRowIndex:101,startColumnIndex:0,endColumnIndex:5};
  const created=await request(':batchUpdate',{requests:[
   {addSheet:{properties:{sheetId,title,gridProperties:{rowCount:101,columnCount:6,frozenRowCount:1}}}},
   {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:rowData(rows),fields:'userEnteredValue'}},
   {repeatCell:{range:grid,cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}},
   ...[[0,[...TYPES.map(type=>SHEET_TYPE_LABELS[type]),...TYPES]],[4,['削除']]].map(([column,choices])=>({setDataValidation:{
    range:{...grid,startColumnIndex:column,endColumnIndex:column+1},
    rule:{condition:{type:'ONE_OF_LIST',values:choices.map(userEnteredValue=>({userEnteredValue}))},
     strict:true,showCustomUi:true},
   }})),
   {updateDimensionProperties:{range:{sheetId,dimension:'COLUMNS',startIndex:5,endIndex:6},
    properties:{hiddenByUser:true},fields:'hiddenByUser'}},
   {addProtectedRange:{protectedRange:{range:{sheetId},warningOnly:false,editors:{users:[storage.writer]},unprotectedRanges:[grid]}}},
  ]});
  if(!created.ok&&![400,409].includes(created.status))throw fail(502,'編集タブを作成できません');
  sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 }
 if(!sheet)throw fail(404,'編集タブが見つかりません');
 const values=(await valuesById(request,[sheet],'FORMULA')).get(sheetId);
 if(values?.[0]?.[5]!==base)throw fail(409,'原本の内容が変わりました。編集タブを確認してください');
 if(operation==='open')return {url:'https://docs.google.com/spreadsheets/d/'+storage.sheet+'/edit#gid='+sheetId};
 const plan=stageChanges(values,batch,key,uid,new Date().toISOString());
 const digest=hash(JSON.stringify([key,values]));
 if(operation==='preview')return {fingerprint:digest,changes:plan.changes};
 if(digest!==fingerprint||!plan.changes.length)throw fail(409,'編集内容が変更されたか、差分がありません。もう一度確認してください');
 // Import exactly the previewed snapshot. Later edits in the staging tab are never erased.
 await writeRows(request,batchId,version,plan.rows,batch,[{createDeveloperMetadata:{developerMetadata:{
  metadataId:receiptId,metadataKey:'studio-sheet-import',metadataValue:digest,visibility:'DOCUMENT',location:{sheetId:canonical},
 }}}]);
 return {version:version+1};
}

async function manualCells(request,sheetId,height,width){
 const filter={gridRange:{sheetId,startRowIndex:0,endRowIndex:height,startColumnIndex:20,endColumnIndex:width}};
 const result=await request('/values:batchGetByDataFilter',{valueRenderOption:'FORMULA',dataFilters:[filter]});
 if(!result.ok)throw fail(502,'自作欄の既存データを確認できません');
 const {valueRanges}=await result.json();
 if(valueRanges?.length!==1||valueRanges[0].dataFilters?.length!==1||
    valueRanges[0].dataFilters[0].gridRange?.sheetId!==sheetId)
  throw fail(502,'自作欄の範囲を確認できません');
 return valueRanges[0].valueRange?.values||[];
}

async function manualSheetQuestion(body,uid,options,operation){
 const {sheetId,rowNumber,spreadsheetId,fingerprint}=body;
 if(spreadsheetId!==storageConfig(options.config)?.sheet||!Number.isSafeInteger(sheetId)||sheetId<1||
    (operation!=='prepare'&&(!Number.isInteger(rowNumber)||rowNumber<2||rowNumber>101)))
  throw fail(400,'問題マスター内の対象タブ・入力行を選んでください');
 const request=await authenticatedSheets(options);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 if(!sheet)throw fail(404,'対象タブがありません');
 const stored=managedBatch((await valuesById(request,[sheet])).get(sheetId),sheetId);
 if(!stored)throw fail(400,'AI教材の管理タブを選んでください');
 const batchId=stored[0][1];
 const range=manualRange(sheetId);
 if(operation==='prepare'){
  const existing=await checkProtection(request,sheetId,storageConfig(options.config).writer,true,true);
  const dimensions=sheet.gridProperties;
  if(!Number.isInteger(dimensions?.rowCount)||!Number.isInteger(dimensions?.columnCount))
   throw fail(502,'タブの大きさを確認できません');
  const configured=existing&&manualException(existing,sheetId);
  const metadataId=numericId('manual-area:'+batchId);
  const metadata=await request('/developerMetadata/'+metadataId);
  if(!metadata.ok&&metadata.status!==404)throw fail(502,'入力欄の準備記録を読み取れません');
  if(metadata.ok){
   const saved=await metadata.json();
   if(saved.metadataKey!=='studio-manual-area'||saved.metadataValue!==batchId||saved.location?.sheetId!==sheetId)
    throw fail(409,'入力欄の準備記録が別の処理と競合しています');
  }
  let headerReady=false;
  if(dimensions.columnCount>20){
   if(!existing)throw fail(409,'列U〜Xが既存の処理で使われていないか確認してください');
   const [header=[],...inputs]=await manualCells(request,sheetId,
    Math.min(101,dimensions.rowCount),Math.min(24,dimensions.columnCount));
   headerReady=JSON.stringify(header)===JSON.stringify(MANUAL_HEADER);
   if(!headerReady&&header.some(value=>value!==''))throw fail(409,'自作欄の見出しに既存データがあります');
   if(!metadata.ok&&!configured&&inputs.some(row=>row.some(value=>value!=='')))
    throw fail(409,'列U〜Xに既存データがあります');
  }
  if(configured&&headerReady&&metadata.ok)return {prepared:true};
  const requests=metadata.ok?[]:[{createDeveloperMetadata:{developerMetadata:{
   metadataId,metadataKey:'studio-manual-area',metadataValue:batchId,
   visibility:'DOCUMENT',location:{sheetId},
  }}}];
  for(const [dimension,target,actual] of [['ROWS',101,dimensions.rowCount],['COLUMNS',24,dimensions.columnCount]]){
   if(actual<target)requests.push({appendDimension:{sheetId,dimension,length:target-actual}});
  }
  const protection={description:PROTECTION,range:{sheetId},editors:{users:[storageConfig(options.config).writer]},
   warningOnly:false,unprotectedRanges:[range]};
  if(existing&&!configured)requests.push({updateProtectedRange:{protectedRange:{protectedRangeId:existing.protectedRangeId,...protection},
   fields:'unprotectedRanges'}});
  else if(!existing)requests.push({addProtectedRange:{protectedRange:protection}});
  if(!headerReady)requests.push({updateCells:{start:{sheetId,rowIndex:0,columnIndex:20},rows:rowData([MANUAL_HEADER]),fields:'userEnteredValue'}});
  requests.push({repeatCell:{range,cell:{userEnteredFormat:{numberFormat:{type:'TEXT'}}},fields:'userEnteredFormat.numberFormat'}});
  const result=await request(':batchUpdate',{requests});
  if(!result.ok)throw fail(409,'自作欄を準備できません。保護設定を確認してください');
  await checkProtection(request,sheetId,storageConfig(options.config).writer,false,true);
  return {prepared:true};
 }
 const protection=await checkProtection(request,sheetId,storageConfig(options.config).writer);
 if(!protection.unprotectedRanges?.length)throw fail(409,'先に自作欄を準備してください');
 const gridRange={...range,startRowIndex:rowNumber-1,endRowIndex:rowNumber};
 const response=await request('/values:batchGetByDataFilter',{valueRenderOption:'FORMULA',dataFilters:[{gridRange}]});
 if(!response.ok)throw fail(502,'自作欄を読み取れません');
 const cells=(await response.json()).valueRanges?.[0]?.valueRange?.values?.[0];
 if(!Array.isArray(cells)||cells.length!==4||cells.some(value=>typeof value!=='string'||!value.trim()||value.startsWith('=')))
  throw fail(400,'分類・問題文・正解・日本語訳を文字で入力してください');
 const [label,question,answer,translation]=cells.map(value=>value.trim());
 const type=canonicalSheetType(label);
 if(!TYPES.includes(type))throw fail(400,'問題の分類を確認してください');
 const batch=await readBatch(request,batchId);
 const item=checkQuestions({[type]:[readSheetQuestion(type,question,answer,translation)]},{allowEmpty:true,requireAllTypes:false,subject:batch.rows[0][3]})[type][0];
 const version=Number(batch.rows[0][18]);
 const questionId=batchId+':sheet-manual:'+hash(type+':'+questionKey(question)).slice(0,24);
 const current=batch.rows.find(row=>row[2]===questionId);
 const digest=hash(JSON.stringify([batchId,rowNumber,version,type,item]));
 const summary={batchId,version,questionId,question,answer,translation,fingerprint:digest,
  subject:batch.rows[0][3],lesson:batch.rows[0][4],part:batch.rows[0][5],status:current?.[10]||'未取込'};
 if(current&&JSON.stringify(current.slice(7,10))!==JSON.stringify([question,answer,translation]))
  throw fail(409,'取込済みの問題と入力内容が異なります');
 if(operation==='inspect')return summary;
 if(fingerprint!==digest)throw fail(409,'行またはバッチが変更されました。内容を再確認してください');
 if(operation==='import'){
  if(current)return summary;
  if(batch.rows.length>=100||batch.rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
   throw fail(409,'教材件数、最新の版、公開保留を確認してください');
  const category=kind=>kind==='idiom'?'vocabulary':kind;
  if(batch.rows.some(row=>category(row[6])===category(type)&&questionKey(row[7])===questionKey(question)))
   throw fail(409,'同じ問題がこの教材に登録済みです');
  const now=new Date().toISOString();
  batch.rows.push(['1',batchId,questionId,...batch.rows[0].slice(3,6),type,question,answer,translation,
   '要確認','true',now,now,uid,batch.rows[0][15],'','',String(version),batch.rows[0][19]]);
  approvedQuestions(batch.rows);
  await writeRows(request,batchId,version,batch.rows,batch);
  return {...summary,version:version+1,status:'要確認'};
 }
 if(!current)throw fail(409,'先に選択行の問題を取り込んでください');
 if(operation==='approve')return updateQuestion({...summary,operation:'approve'},options);
 return summary;
}

// Only raw cells and the reserved IDs of this operation can enter direct publication.
function directManualInputs({rows,storedRows,raw,legacy,batchId}){
 const prefix=batchId+':inline:direct:';
 const category=type=>type==='idiom'?'vocabulary':type;
 const used=new Set(),items=[],errors=[];
 const inputs=[
  ...raw.slice(storedRows+1).map((cells,i)=>({label:'G〜J '+(storedRows+i+2)+'行目',fields:cells.slice(6,10)})),
  ...legacy.slice(1).map((fields,i)=>({label:'U〜X '+(i+2)+'行目',fields})),
 ];
 for(const {label,fields} of inputs){
  if(!fields.some(cell=>String(cell??'').trim()))continue;
  try{
   if(fields.length!==4||fields.some(cell=>typeof cell!=='string'||!cell.trim()||cell.trimStart().startsWith('=')))
    throw fail(400,'分類・問題文・正解・日本語訳を文字で入力してください');
   const [categoryLabel,question,answer,translation]=fields.map(cell=>cell.trim());
   const type=canonicalSheetType(categoryLabel);
   if(!TYPES.includes(type))throw fail(400,'問題の分類を確認してください');
   const [item]=checkQuestions({[type]:[readSheetQuestion(type,question,answer,translation)]},
    {subject:rows[0][3],allowEmpty:true,requireAllTypes:false})[type];
   if(type==='qa'&&!validGeneratedClosedQa([item]))throw fail(400,'クローズドQ&AはYes / Noで答えられる形式にしてください');
   const identity=category(type)+':'+questionKey(item.question);
   const id=prefix+hash(identity).slice(0,24);
   if(used.has(identity))throw fail(400,'入力範囲に同じ問題が複数あります');
   used.add(identity);
   const old=rows.find(row=>category(row[6])===category(type)&&questionKey(row[7])===questionKey(item.question));
   if(old){
    if(old[2]===id&&old[10]==='公開済'&&JSON.stringify(old.slice(6,10))===JSON.stringify([type,item.question,sheetAnswer(item),item.translation]))continue;
    throw fail(409,'同じ問題が教材に登録済みです');
   }
   items.push({id,type,label,...item});
  }catch(error){
   if(!error.status)throw error;
   errors.push(label+'：'+error.message);
  }
 }
 if(errors.length)throw fail(400,errors.join('\n'));
 return items;
}

// The phrase list is not a managed lesson batch and must never be staged as one.
async function readQuickEnglishRows({spreadsheetId,sheetId},options){
 const {SHEET_ID,TITLE}=require('./quick-english-publish.cjs');
 const settings=storageConfig(options.config);
 if(!settings||spreadsheetId!==settings.sheet||sheetId!==SHEET_ID)
  throw fail(400,'問題マスター内の一言英会話タブを開いてください');
 const request=await authenticatedSheets(options,true);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 if(!sheet||sheet.title!==TITLE||sheet.sheetType!=='GRID')throw fail(409,'一言英会話タブのID・名称を確認してください');
 if(typeof options.editorEmail!=='string'||options.editorEmail.toLowerCase()!==await request.lookupOwner())
  throw fail(403,'一言英会話の直接公開はシートの所有者だけ利用できます');
 const count=sheet.gridProperties?.rowCount;
 if(!Number.isSafeInteger(count)||count<2||count>10000||sheet.gridProperties?.columnCount<7)
  throw fail(400,'一言英会話タブの行・列数を確認してください（最大10000行）');
 const response=await request('/values:batchGetByDataFilter',{
  dataFilters:[{gridRange:{sheetId,endRowIndex:count,endColumnIndex:7}}],
  majorDimension:'ROWS',valueRenderOption:'FORMULA',
 });
 if(!response.ok)throw await sheetValuesError(response,'values.batchGetByDataFilter',1);
 const {valueRanges}=await response.json();
 const result=valueRanges?.[0],filters=result?.dataFilters;
 if(valueRanges?.length!==1||filters?.length!==1||filters[0]?.gridRange?.sheetId!==sheetId||!Array.isArray(result?.valueRange?.values))
  throw fail(502,'一言英会話タブの応答を確認できません');
 return result.valueRange.values;
}

async function stageDirectManual({spreadsheetId,sheetId},uid,options,beforeSave){
 const settings=storageConfig(options.config);
 if(!settings||spreadsheetId!==settings.sheet||!Number.isSafeInteger(sheetId)||sheetId<1)
  throw fail(400,'問題マスター内の対象タブを開いてください');
 const request=await authenticatedSheets(options);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 if(!sheet)throw fail(404,'対象タブがありません');
 if(typeof options.editorEmail!=='string'||options.editorEmail.toLowerCase()!==await request.lookupOwner())
  throw fail(403,'手動問題の直接公開はシートの所有者だけ利用できます');
 const protection=await checkProtection(request,sheetId,settings.writer,true,true);
 const read=async()=>{
  const raw=(await valuesById(request,[sheet],'FORMULA')).get(sheetId);
  const stored=managedBatch(raw,sheetId);
  if(!stored)throw fail(409,'管理列と自作入力行の形式を確認してください');
  const source=stored.at(-1)[6]==='source'?stored.at(-1):null;
  return {raw,storedRows:stored.length,rows:source?stored.slice(0,-1):stored,source,gridRows:sheet.gridProperties?.rowCount};
 };
 const batch=await read(),{rows}=batch;
 const batchId=rows[0][1],version=Number(rows[0][18]);
 if(!Number.isSafeInteger(version)||version<1||rows.some(row=>row[18]!==String(version)))
  throw fail(409,'バッチの版が一致しません');
 const pending=rows.filter(row=>row[16].startsWith('pending:'));
 if(pending.length){
  const marker=/^pending:\d+:(none|[a-f0-9]{40})$/.exec(pending[0][16]);
  if(!marker||pending.some(row=>!row[2].startsWith(batchId+':inline:direct:')||row[16]!==pending[0][16]))
   throw fail(409,'別の公開処理が保留中です。履歴で確認してください');
  return {batchId,version,expectedSha:marker[1]==='none'?null:marker[1],ids:pending.map(row=>row[2])};
 }
 const readLegacy=async()=>{
  if(!protection||!manualException(protection,sheetId))return [];
  const values=await manualCells(request,sheetId,101,24);
  if(JSON.stringify(values[0])!==JSON.stringify(MANUAL_HEADER))throw fail(409,'U〜X入力欄の見出しを確認してください');
  return values;
 };
 const legacy=await readLegacy();
 const items=directManualInputs({...batch,legacy,batchId});
 if(!items.length)return {ids:[]};
 if(rows.length+items.length>100)throw fail(400,'教材1件の上限は100問です');
 const expectedSha=await beforeSave({subject:rows[0][3],lesson:rows[0][4],part:rows[0][5]},items);
 const fresh=await read();
 if(hash(JSON.stringify([fresh.raw,await readLegacy()]))!==hash(JSON.stringify([batch.raw,legacy])))
  throw fail(409,'入力行またはバッチが変更されました。もう一度実行してください');
 const now=new Date().toISOString(),marker='pending:'+version+':'+(expectedSha||'none');
 for(const item of items)rows.push(['1',batchId,item.id,...rows[0].slice(3,6),item.type,item.question,sheetAnswer(item),item.translation,
  '承認済','true',now,now,uid,rows[0][15],marker,'',String(version),rows[0][19]]);
 const freshProtection=await checkProtection(request,sheetId,settings.writer,true,true);
 if(JSON.stringify(freshProtection)!==JSON.stringify(protection))throw fail(409,'管理領域の保護が変更されました');
 const lock=protection?[]:[{addProtectedRange:{protectedRange:{
  description:PROTECTION,range:{sheetId},warningOnly:false,editors:{users:[settings.writer]},
 }}}];
 await writeRows(request,batchId,version,rows,batch,lock,true);
 return {batchId,version:version+1,expectedSha,ids:items.map(item=>item.id)};
}

async function inlineManualQuestions(body,uid,options,operation){
 const {spreadsheetId,sheetId,rowNumber,rowCount,fingerprint}=body;
 const settings=storageConfig(options.config);
 if(!settings||spreadsheetId!==settings.sheet||!Number.isSafeInteger(sheetId)||sheetId<1||
    (operation!=='prepare'&&(!Number.isInteger(rowNumber)||rowNumber<2||
     !Number.isInteger(rowCount)||rowCount<1||rowCount>100||rowNumber+rowCount>204)))
  throw fail(400,'G〜J列の対象行を選択してください');
 const request=await authenticatedSheets(options);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===sheetId);
 if(!sheet)throw fail(404,'対象タブがありません');
 const raw=(await valuesById(request,[sheet],'FORMULA')).get(sheetId);
 const stored=managedBatch(raw,sheetId);
 if(!stored)throw fail(409,'管理列と自作入力行の形式を確認してください');
 const batchId=stored[0][1],source=stored.at(-1)[6]==='source'?stored.at(-1):null;
 const rows=source?stored.slice(0,-1):stored;
 const batch={rows,source,storedRows:stored.length,gridRows:sheet.gridProperties?.rowCount};
 const firstInputRow=stored.length+2;
 if(typeof options.editorEmail!=='string'||options.editorEmail.toLowerCase()!==await request.lookupOwner())
  throw fail(403,'G〜J列への直接追記はシートの所有者だけ利用できます');
 if(operation==='prepare'){
  if(rows.length>=100)throw fail(409,'この教材は100問に達しています');
  const existing=await checkProtection(request,sheetId,settings.writer,true,true);
  if(!existing)await checkProtection(request,sheetId,settings.writer,true);
  const requiredRows=firstInputRow+100-rows.length-1;
  const actual=sheet.gridProperties?.rowCount;
  if(!Number.isInteger(actual))throw fail(502,'タブの行数を確認できません');
  if(actual<requiredRows){
   const result=await request(':batchUpdate',{requests:[{appendDimension:{
    sheetId,dimension:'ROWS',length:requiredRows-actual,
   }}]});
   if(!result.ok)throw fail(409,'追記用の空き行を準備できません');
  }
  return {firstInputRow};
 }
 await checkProtection(request,sheetId,settings.writer);
 const version=Number(rows[0][18]);
 const category=type=>type==='idiom'?'vocabulary':type;
 const items=[];
 for(let index=rowNumber-1;index<rowNumber-1+rowCount;index++){
  const existing=rows[index-1],cells=raw[index]||[];
  if(existing&&operation!=='import'){
   if(!existing[2].startsWith(batchId+':inline:'))throw fail(409,'取込済みの自作問題の行だけを選んでください');
   items.push({id:existing[2],type:existing[6],question:existing[7],answer:existing[8],translation:existing[9],status:existing[10]});
   continue;
  }
  if(operation!=='import'&&operation!=='inspect')throw fail(409,'取込済みの自作問題の行を選んでください');
  if(index<firstInputRow-1||cells.some((value,col)=>(col<6||col>9)&&value!==''))
   throw fail(409,'取込は原本と本文の下のG〜J列から実行してください');
  const fields=cells.slice(6,10);
  if(fields.length!==4||fields.some(value=>typeof value!=='string'||!value.trim()||value.startsWith('=')))
   throw fail(400,'選択した全行に分類・問題文・正解・訳を入力してください');
  const [label,question,answer,translation]=fields.map(value=>value.trim());
  const type=canonicalSheetType(label);
  if(!TYPES.includes(type))throw fail(400,'問題の分類を確認してください');
  const id=batchId+':inline:'+hash(category(type)+':'+questionKey(question)).slice(0,24);
  const duplicate=rows.find(row=>category(row[6])===category(type)&&questionKey(row[7])===questionKey(question));
  if(duplicate&&(duplicate[2]!==id||duplicate.slice(6,10).some((value,i)=>value!==[type,question,answer,translation][i])))
   throw fail(409,'同じ問題が教材に登録済みです');
  items.push({id,type,question,answer,translation,status:duplicate?.[10]||'未取込'});
 }
 if(new Set(items.map(item=>item.id)).size!==items.length)throw fail(409,'選択範囲に重複した問題があります');
 const digest=hash(JSON.stringify([batchId,version,rowNumber,items]));
 const result={batchId,version,items,firstInputRow,fingerprint:digest,subject:rows[0][3],lesson:rows[0][4],part:rows[0][5]};
 if(operation==='inspect')return result;
 if(digest!==fingerprint)throw fail(409,'選択行または原本の版が変わりました。再確認してください');
 if(operation==='preview'||operation==='publish')return result;
 if(rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
  throw fail(409,'更新中の版または公開保留を確認してください');
 const now=new Date().toISOString();
 if(operation==='import'){
  const added=items.filter(item=>item.status==='未取込');
  if(!added.length)return result;
  for(const item of added)rows.push(['1',batchId,item.id,...rows[0].slice(3,6),item.type,item.question,item.answer,item.translation,
   '要確認','true',now,now,uid,rows[0][15],'','',String(version),rows[0][19]]);
 }else{
  for(const item of items){
   const row=rows.find(candidate=>candidate[2]===item.id);
   if(!row||!['要確認','承認済'].includes(row[10])||row[11]!=='true')
    throw fail(409,'採用した自作下書きだけ承認できます');
   row[10]='承認済';row[13]=now;
  }
 }
 approvedQuestions(rows);
 await writeRows(request,batchId,version,rows,batch);
 return {...result,version:version+1};
}

function approvedQuestions(rows) {
 return checkQuestions(Object.fromEntries(TYPES.map(type=>[type,rows.filter(r=>r[6]===type)
  .map(r=>readSheetQuestion(r[6],...r.slice(7,10),r[2]))])),{allowEmpty:true,subject:rows[0]?.[3]});
}

async function writePublicationState(request,batchId,version,rows,changed,verifyQuestions=false){
 const current=await readRows(request,batchId);
 if(current.length!==rows.length||current.some((row,index)=>row[2]!==rows[index][2]||row[18]!==String(version)||
    (verifyQuestions&&changed.includes(rows[index])&&JSON.stringify(row.slice(6,10))!==JSON.stringify(rows[index].slice(6,10)))))
  throw fail(409,'バッチの内容が変更されました。履歴を確認し直してください');
 const sheetId=numericId(batchId);
 const requests=[{createDeveloperMetadata:{developerMetadata:{
  metadataId:numericId('edit:'+batchId+':'+version),metadataKey:'batch-version',metadataValue:batchId+':'+version,
  visibility:'DOCUMENT',location:{sheetId},
 }}}];
 rows.forEach((row,index)=>{
  const columns=changed.includes(row)?[10,13,16,17,18]:[18];
  for(const columnIndex of columns){
   const value=columnIndex===18?String(version+1):row[columnIndex];
   requests.push({updateCells:{start:{sheetId,rowIndex:index+1,columnIndex},
    rows:rowData([[value]]),fields:'userEnteredValue'}});
  }
 });
 const response=await request(':batchUpdate',{requests});
 if(!response.ok)throw fail([400,409].includes(response.status)?409:502,'公開管理情報を更新できません。履歴を確認し直してください');
}

async function managedPublication(body,options,preview,selectQuestions) {
 const {batchId,version,expectedSha}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||!Number.isSafeInteger(version)||version<1||
  (!preview&&expectedSha!==null&&!(typeof expectedSha==='string'&&/^[a-f0-9]{40}$/.test(expectedSha))))
  throw fail(400,'公開するバッチ・版番号・確認済みの公開先を指定してください');
 try{
  const request=await authenticatedSheets(options);
  const rows=await readRows(request,batchId);
  const current=Number(rows[0][18]);
  if(rows.some(row=>row[18]!==String(current))||current!==version)
   throw fail(409,'バッチが変わりました。履歴を再検索してください');
  const pending=rows.filter(row=>row[16].startsWith('pending:'));
  if(pending.some(row=>row[16].startsWith('pending:withdraw:')))throw fail(409,'取り下げ処理を先に確認してください');
  let approved=pending.length?pending:rows.filter(row=>row[10]==='承認済'&&row[11]==='true');
  const selection=options.manualQuestionIds||(options.manualQuestionId?[options.manualQuestionId]:null);
  if(selection){
   if(pending.some(row=>!selection.includes(row[2])))
    throw fail(409,'別の問題の公開保留を先に解消してください');
   approved=approved.filter(row=>selection.includes(row[2]));
   if(approved.length!==selection.length)throw fail(409,'公開する全問を承認してください');
  }
  if(!approved.length)throw fail(400,'公開候補は承認済みかつ採用した問題に限ります');
  const [,id,,subject,lesson,part]=rows[0];
  if(!pending.length&&selectQuestions){
   const selected=selectQuestions(approvedQuestions(approved));
   approved=approved.filter(row=>(selected[row[6]]||[]).some(item=>item.question===row[7]));
   if(selection&&!options.allowPartialAppend&&approved.length!==selection.length)throw fail(409,'公開済みの問題と重複しています');
   if(!approved.length)throw fail(409,'すべて公開済みの問題と重複しています');
  }
  const questions=approvedQuestions(approved);
  const plan={batchId:id,subject,lesson,part,questions,version:current,
   questionIds:Object.fromEntries(TYPES.map(type=>[type,approved.filter(row=>row[6]===type).map(row=>row[2])]))};
  if(pending.length){
   const marker=approved[0][16];
   const match=/^pending:(\d+):(none|[a-f0-9]{40})(:replace)?$/.exec(marker);
   if(!match||approved.some(row=>row[16]!==marker||row[10]!=='承認済'||row[11]!=='true'))
    throw fail(502,'公開保留データの形式を確認できません');
   plan.mode=match[3]?'replace':'append';
   plan.expectedSha=match[2]==='none'?null:match[2];
   plan.operation=batchId+':'+match[1];
   plan.startedAt=approved[0][13];
   if(!preview&&expectedSha!==plan.expectedSha)throw fail(409,'保留中の公開先が一致しません');
  }else if(!preview){
   const marker='pending:'+current+':'+(expectedSha||'none')+(options.publicationMode==='replace'?':replace':'');
   plan.mode=options.publicationMode||'append';
   const startedAt=new Date().toISOString();
   for(const row of approved){row[16]=marker;row[13]=startedAt;}
   await writePublicationState(request,batchId,current,rows,approved,true);
   Object.assign(plan,{expectedSha,operation:batchId+':'+current,startedAt,version:current+1});
  }
  plan.finish=async(commit)=>{
   for(const row of approved){
    row[10]='公開済';row[16]='studio-content.json';row[17]=commit;row[13]=new Date().toISOString();
   }
   await writePublicationState(request,batchId,plan.version,rows,approved);
  };
  return plan;
 }catch(error){
  if(error.status)throw error;
  throw fail(502,'公開管理の状態を確認できません。履歴を再検索してください');
 }
}

async function withdrawal(body,options,reserve=false){
 const {batchId,questionId,version,expectedSha}=body;
 if(typeof batchId!=='string'||!UUID.test(batchId)||typeof questionId!=='string'||questionId.length>100||
    !Number.isSafeInteger(version)||version<1||(reserve&&!/^[a-f0-9]{40}$/.test(expectedSha||'')))
  throw fail(400,'取り下げる問題と確認済みの版を指定してください');
 const request=await authenticatedSheets(options);
 const {rows}=await readBatch(request,batchId);
 const item=rows.find(row=>row[2]===questionId);
 if(!item)throw fail(404,'問題が見つかりません');
 if(item[10]==='取下げ済')return {done:true,commit:item[17]};
 const current=Number(item[18]), pending=/^pending:withdraw:(\d+):([a-f0-9]{40})$/.exec(item[16]);
 if(rows.some(row=>row[18]!==String(current)||(row!==item&&row[16].startsWith('pending:')))||
    item[10]!=='公開済'||(!pending&&item[16]!=='studio-content.json')||
    (current!==version&&(!pending||Number(pending[1])!==version)))
  throw fail(409,'バッチまたは公開状態が変更されました。履歴を再検索してください');
 const plan={questionId,subject:item[3],lesson:item[4],part:item[5],type:item[6],
  ...readSheetQuestion(item[6],...item.slice(7,10),item[2]),version:current,startedAt:item[13]};
 if(pending){
  plan.operation=batchId+':'+pending[1];
  plan.expectedSha=pending[2];
  if(reserve&&expectedSha!==plan.expectedSha)throw fail(409,'確認した公開ファイルと一致しません');
 }else if(reserve){
  const startedAt=new Date().toISOString();
  item[16]='pending:withdraw:'+version+':'+expectedSha;
  item[13]=startedAt;
  await writePublicationState(request,batchId,version,rows,[item],true);
  Object.assign(plan,{operation:batchId+':'+version,expectedSha,startedAt,version:version+1});
 }
 plan.finish=async commit=>{
  item[10]='取下げ済';item[16]='';item[17]=commit;item[13]=new Date().toISOString();
  await writePublicationState(request,batchId,plan.version,rows,[item]);
 };
 return plan;
}

async function republishBatch(batchId,options,{write=false}={}){
 if(typeof batchId!=='string'||!UUID.test(batchId))throw fail(400,'公開済みのバッチを選んでください');
 const storage=storageConfig(options.config);
 const request=await authenticatedSheets(options,!write);
 const sheet=(await sheetProperties(request)).find(item=>item.sheetId===numericId(batchId));
 if(!sheet)throw fail(404,'公開元のシートを確認できません');
 const {values}=await historyValues(request,[sheet],'FORMULA');
 const raw=values.get(sheet.sheetId);
 const seen=new Set();
 for(const [index,row] of (raw||[]).slice(1).entries()){
  if(row[1]!==batchId||!row[2])continue;
  if(seen.has(row[2]))throw fail(409,(index+2)+'行目「'+row[7]+'」 IDが重複しています (ID '+row[2]+')');
  seen.add(row[2]);
 }
 const managed=managedBatch(raw,sheet.sheetId);
 if(!managed||managed[0][1]!==batchId)throw fail(409,'シートの列・ID・行を確認してください');
 const rows=managed.filter(row=>row[6]!=='source');
 const version=Number(rows[0][18]);
 if(!Number.isSafeInteger(version)||version<1||rows.some(row=>row[18]!==String(version)||row[16].startsWith('pending:')))
  throw fail(409,'バッチの版が変更されたか、別の公開処理が保留中です');
 return {rows,version,title:sheet.title,url:'https://docs.google.com/spreadsheets/d/'+storage.sheet+'/edit#gid='+sheet.sheetId,
  async finish(ids,commit){
   if(!write)throw fail(403,'この操作は読み取り専用です');
   const {sheetId}=sheet;
   const cell=(rowIndex,columnIndex,value)=>({updateCells:{
    start:{sheetId,rowIndex,columnIndex},rows:rowData([[value]]),fields:'userEnteredValue',
   }});
   const requests=[{createDeveloperMetadata:{developerMetadata:{
    metadataId:numericId('edit:'+batchId+':'+version),metadataKey:'batch-version',metadataValue:batchId+':'+version,
    visibility:'DOCUMENT',location:{sheetId},
   }}}];
   const updatedAt=new Date().toISOString();
   rows.forEach((row,i)=>{
    requests.push(cell(i+1,18,String(version+1)));
    if(ids.includes(row[2]))requests.push(cell(i+1,13,updatedAt),cell(i+1,17,commit));
   });
   const response=await request(':batchUpdate',{requests});
   if(!response.ok)throw fail(502,'公開コミットの記録に失敗しました。同じ確認画面から再試行してください');
  }};
}

async function republishTabs(batchIds,options){
 // Metadata is read using the same readonly credentials as history search.
 const request=await authenticatedSheets(options,true);
 const settings=storageConfig(options.config);
 const sheets=await sheetProperties(request);
 return batchIds.flatMap(batchId=>{
  const sheet=sheets.find(item=>item.sheetId===numericId(batchId));
  return sheet?[{batchId,title:sheet.title,url:'https://docs.google.com/spreadsheets/d/'+settings.sheet+'/edit#gid='+sheet.sheetId}]:[];
 });
}

module.exports={readQuickEnglishRows,stageDirectManual,directManualInputs,republishBatch,republishTabs,HEADER,numericId,batchTitle,availableTitle,managedBatch,sheetProperties,valuesById,checkQuestionMaster,prepareBatch,saveBatch,searchBatches,sharedDraftsEnabled,updateQuestion,managedPublication,sheetEditing,stageChanges,withdrawal,manualSheetQuestion,inlineManualQuestions,reviewBatch,approveSelected};

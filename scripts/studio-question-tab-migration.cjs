'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {availableTitle,batchTitle,managedBatch,sheetProperties,valuesById}=require('../studio-functions/question-master.cjs');
const LEGACY=/^batch_[a-f0-9_]{36}$/;

async function planRename(request){
 const sheets=await sheetProperties(request);
 const legacy=sheets.filter(sheet=>LEGACY.test(sheet.title));
 if(legacy.length!==2)throw new Error('移行対象が既知の2タブと一致しません');
 const rows=await valuesById(request,legacy);
 const names=sheets.map(sheet=>sheet.title);
 return legacy.sort((a,b)=>a.sheetId-b.sheetId).map(sheet=>{
  const managed=managedBatch(rows.get(sheet.sheetId),sheet.sheetId);
  if(!managed||'batch_'+managed[0][1].replaceAll('-','_')!==sheet.title)
   throw new Error('移行対象のヘッダー・UUID・タブIDが一致しません');
  const [, , ,subject,lesson,part]=managed[0];
  const title=availableTitle(batchTitle(subject,lesson,part),names);
  names.push(title);
  return {sheetId:sheet.sheetId,from:sheet.title,to:title};
 });
}

function renameRequests(entries,reverse=false){
 return entries.map(entry=>({updateSheetProperties:{
  properties:{sheetId:entry.sheetId,title:reverse?entry.from:entry.to},fields:'title',
 }}));
}

function checkRuntime(sheetId){
 const result=execFileSync('python3',['scripts/studio-publication-runtime-preflight.py','--issue-120','--question-master-sheet-id',sheetId],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']});
 const state=JSON.parse(result.trim());
 if(state.issue120Deployed!==true||state.merged!==true||state.trafficPercent!==100||!state.questionMasterConfigured)
  throw new Error('Issue #120 の反映済みリビジョンを確認できません');
}

async function main(){
 const {values,positionals}=parseArgs({allowPositionals:true,options:{
  'sheet-id':{type:'string'},receipt:{type:'string'},approved:{type:'boolean'},'smoke-verified':{type:'boolean'},
 }});
 const [mode]=positionals;
 if(positionals.length!==1||!['plan','apply','rollback'].includes(mode)||!values.receipt||
    !/^[A-Za-z0-9_-]{20,100}$/.test(values['sheet-id']||'')||
    (mode!=='plan'&&(!values.approved||!values['smoke-verified'])))
  throw new Error('モード、シートID、記録のパスと変更時の承認を確認してください');
 const sheetId=values['sheet-id'];
 if(process.stdin.isTTY)throw new Error('承認済みのSheets OAuthトークンを標準入力に渡してください');
 const token=fs.readFileSync(0,'utf8').trim();
 if(!/^[A-Za-z0-9._-]{20,4096}$/.test(token))throw new Error('Sheets OAuthトークンを確認してください');
 const request=(suffix,body)=>fetch('https://sheets.googleapis.com/v4/spreadsheets/'+sheetId+suffix,{
  method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})
 });
 if(mode==='plan'){
  const entries=await planRename(request);
  fs.writeFileSync(values.receipt,JSON.stringify({sheetId,entries},null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify({mode,entries}));return;
 }
 checkRuntime(sheetId);
 const receipt=JSON.parse(fs.readFileSync(values.receipt,'utf8'));
 if(receipt.sheetId!==sheetId||!Array.isArray(receipt.entries)||receipt.entries.length!==2||
   receipt.entries.some(entry=>!Number.isInteger(entry.sheetId)||!LEGACY.test(entry.from)||typeof entry.to!=='string'))
  throw new Error('移行記録が対象シートと一致しません');
 const entries=receipt.entries;
 if(mode==='apply'){
  if(JSON.stringify(await planRename(request))!==JSON.stringify(entries))throw new Error('記録後にタブ情報が変化しました');
 }else{
  const sheets=await sheetProperties(request);
  if(entries.some(entry=>sheets.find(sheet=>sheet.sheetId===entry.sheetId)?.title!==entry.to||
     sheets.some(sheet=>sheet.title.toLowerCase()===entry.from.toLowerCase())))
   throw new Error('復旧前のタブ名または衝突状態が記録と一致しません');
 }
 const response=await request(':batchUpdate',{requests:renameRequests(entries,mode==='rollback')});
 if(!response.ok)throw new Error('タブ名の更新を確認できません（HTTP '+response.status+'）');
 const updated=(await sheetProperties(request)).filter(sheet=>entries.some(entry=>entry.sheetId===sheet.sheetId));
 const rows=await valuesById(request,updated);
 if(entries.some(entry=>updated.find(sheet=>sheet.sheetId===entry.sheetId)?.title!==(mode==='rollback'?entry.from:entry.to)||
   !managedBatch(rows.get(entry.sheetId),entry.sheetId)))
  throw new Error('更新後のタブ名とIDを確認できません');
 console.log(JSON.stringify({mode,verified:true,tabs:entries.length}));
}

if(require.main===module)main().catch(error=>{
 console.error(error instanceof TypeError?'タブ操作の応答を確認できません。読み取り専用で状態を確認してください':error.message);
 process.exitCode=1;
});
module.exports={planRename,renameRequests};

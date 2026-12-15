'use strict';

const {readFileSync,writeFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {HEADER,managedBatch,numericId}=require('../studio-functions/question-master.cjs');
const {canonicalSheetType,readSheetQuestion,SHEET_TYPE_LABELS,normalizedKey}=require('../studio-functions/studio-core.cjs');
const {diagnose,batchOf}=require('../studio-functions/sheet-republish.cjs');

const master='1DKj_xwaCfnebXQYtpkGu1GT1SizB0HnEKfXyu5Y_ic8';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const slotOf=row=>({subject:row[3],lesson:row[4],part:row[5]});
const questions=rows=>rows.filter(row=>row[6]!=='source');
const publishedBatches=content=>new Map(content.flatMap(group=>Object.values(group.questions).flatMap(items=>items.flatMap(item=>{
 const batchId=batchOf(item.studioQuestionId);
 return batchId?[[batchId,{subject:group.subject,lesson:group.id,part:group.name}]]:[];
}))));

function audit(content,tabs){
 const batches=publishedBatches(content), results=[], seen=new Set();
 for(const {sheetId,title,values} of tabs){
  const published=[...batches.keys()].filter(id=>numericId(id)===sheetId);
  if(!same(values[0],HEADER)&&!published.length)continue;
  const managed=managedBatch(values,sheetId);
  const batchId=managed?.[0][1]??published[0];
  if(batchId)seen.add(batchId);
  const slot=batches.get(batchId)??(managed&&slotOf(managed[0]));
  // Malformed tables are reported too. Diagnose their identifiable rows without assigning guessed IDs.
  const rows=(managed??values.slice(1)).filter(row=>row[1]===batchId&&row[6]!=='source');
  const issues=slot?diagnose(content,slot,batchId,rows).issues:[];
  if(managed&&slot&&normalizedKey(slotOf(managed[0]))!==normalizedKey(slot))issues.push({reason:'slot'});
  if(!managed)issues.push({reason:'table-format'});
  results.push({sheetId,title,batchId,slot,issues});
 }
 for(const [batchId,slot] of batches){
  if(!seen.has(batchId))results.push({batchId,slot,sheetId:numericId(batchId),
   issues:[{reason:'missing-tab'},...diagnose(content,slot,batchId,[]).issues]});
 }
 return results;
}

function repair(content,tab,evidence){
 const {sheetId,values}=tab;
 const current=managedBatch(values,sheetId), original=managedBatch(evidence.values,sheetId);
 const ids=evidence.ids;
 if(evidence.sheetId!==sheetId||!current||!original||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)
  throw Error('現行タブと履歴バックアップの管理形式を確認してください');
 const batchId=current[0][1],slot=slotOf(current[0]),live=questions(current);
 const version=Number(live[0][18]);
 const receipt=diagnose(content,slot,batchId,live);
 if(!receipt.published.length||!Number.isSafeInteger(version)||version<1||
    live.some(row=>row[18]!==String(version)||row[16].startsWith('pending:'))||
    receipt.issues.some(issue=>issue.reason!=='missing'))
  throw Error('版・公開保留・ID・公開状態を先に確認してください');
 const restored=[];
 for(const id of ids){
  const source=questions(original).find(row=>row[2]===id);
  const published=receipt.published.find(({item})=>item.studioQuestionId===id);
  if(!source||!published||source[1]!==batchId||!same(source.slice(3,6),live[0].slice(3,6))||
    !same(source.slice(14,16),live[0].slice(14,16))||source[6]!==published.type||
    source[10]!=='公開済'||source[11]!=='true'||source[16]!=='studio-content.json'||!/^[a-f0-9]{40}$/.test(source[17])||
    source.slice(7,10).some(cell=>cell.trimStart().startsWith('='))||
    Object.entries(readSheetQuestion(source[6],...source.slice(7,10))).some(([key,value])=>published.item[key]!==value))
   throw Error('履歴と現在の公開内容を照合できません (ID '+id+')');
  if(live.some(row=>row[2]===id))continue;
  const row=[...source];
  row[6]=SHEET_TYPE_LABELS[canonicalSheetType(row[6])];
  row[18]=String(version+1);
  restored.push(row);
 }
 if(live.length+restored.length>100)throw Error('復元後の問題数が100問を超えます');
 return {batchId,version,restored,insertAt:live.length+1};
}

function repairPayload(tab,plan){
 const {sheetId}=tab,{batchId,version,restored,insertAt}=plan;
 if(!restored.length)return null;
 const cellRows=rows=>rows.map(row=>({values:row.map(stringValue=>({userEnteredValue:{stringValue}}))}));
 return {requests:[
  {createDeveloperMetadata:{developerMetadata:{metadataId:numericId('edit:'+batchId+':'+version),
   metadataKey:'batch-version',metadataValue:batchId+':'+version,visibility:'DOCUMENT',location:{sheetId}}}},
  {appendDimension:{sheetId,dimension:'ROWS',length:restored.length}},
  {insertRange:{range:{sheetId,startRowIndex:insertAt,endRowIndex:insertAt+restored.length,
   startColumnIndex:0,endColumnIndex:20},shiftDimension:'ROWS'}},
  {updateCells:{start:{sheetId,rowIndex:insertAt,columnIndex:0},rows:cellRows(restored),fields:'userEnteredValue'}},
  {updateCells:{start:{sheetId,rowIndex:1,columnIndex:18},rows:cellRows(
   Array.from({length:insertAt-1},()=>[String(version+1)])),fields:'userEnteredValue'}},
 ]};
}

async function applyRepair({tab,evidence,published,approved,approval},{readPublished,readTab,write}){
 if(digest(approved)!==approval||approved.master!==master||approved.sha!==published.sha||
    approved.snapshot.sheetId!==tab.sheetId||approved.evidenceHash!==digest(evidence))
  throw Error('控えと承認SHA、公開JSON、または履歴が一致しません');
 const plan=repair(published.content,tab,evidence);
 const expected=structuredClone(approved.snapshot.values);
 expected.splice(approved.plan.insertAt,0,...approved.plan.restored);
 for(let i=1;i<approved.plan.insertAt;i++)expected[i][18]=String(approved.plan.version+1);
 if(!plan.restored.length&&approved.plan.restored.length&&same(tab.values,expected))
  return {alreadyRestored:true,sheetWrites:false};
 const receipt=repairReceipt(tab,evidence,published,plan);
 if(digest(receipt)!==approval)throw Error('控え作成後にタブが変更されました');
 if(!plan.restored.length)return {restored:0,sheetWrites:false};
 if((await readPublished()).sha!==published.sha||!same(await readTab(),tab))
  throw Error('承認後に公開JSONまたはタブが変更されました');
 await write(repairPayload(tab,plan));
 const after=await readTab();
 if(!same(after?.values,expected))throw Error('書き込み後の差分に予期しない変化があります。控えと照合してください');
 return {restored:plan.restored.length,sheetWrites:true,verified:true};
}

const repairReceipt=(tab,evidence,published,plan=repair(published.content,tab,evidence))=>
 ({master,sha:published.sha,snapshot:tab,evidenceHash:digest(evidence),plan});

async function main(){
 const {values:args}=parseArgs({options:{audit:{type:'boolean'},evidence:{type:'string'},receipt:{type:'string'},approve:{type:'string'}},allowPositionals:false});
 if(Boolean(args.audit)===Boolean(args.evidence)||(!args.audit&&!args.receipt)||(args.audit&&args.approve))throw Error('--audit または --evidence FILE --receipt FILE を指定してください');
 const token=execFileSync('gcloud',['auth','print-access-token','--quiet'],{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
 async function get(url,options={}){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(60000),redirect:'error'});
  if(!response.ok)throw Error(new URL(url).hostname+' の処理に失敗しました（HTTP '+response.status+'）');
  return response.json();
 }
 const api=(suffix,body)=>get('https://sheets.googleapis.com/v4/spreadsheets/'+master+suffix,{
  headers:{Authorization:'Bearer '+token,'x-goog-user-project':'yoshi-lab-db3eb','Content-Type':'application/json'},
  ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
 });
 const readPublished=async()=>{
  const {sha,content,encoding}=await get('https://api.github.com/repos/f9-fish/Yoshi.Lab/contents/studio-content.json?ref=main');
  if(encoding!=='base64'||!/^[a-f0-9]{40}$/.test(sha)||typeof content!=='string')throw Error('公開JSONを確認できません');
  return {sha,content:JSON.parse(Buffer.from(content,'base64').toString('utf8'))};
 };
 async function scan(sheetId){
  const meta=await api('?fields=sheets(properties(sheetId,title,sheetType,gridProperties(columnCount)))');
  const sheets=meta.sheets.map(entry=>entry.properties).filter(p=>p.sheetType==='GRID'&&(sheetId===undefined||p.sheetId===sheetId));
  const tabs=[];
  for(let start=0;start<sheets.length;start+=12){
   const page=sheets.slice(start,start+12);
   const query=new URLSearchParams({valueRenderOption:'FORMULA',fields:'valueRanges(values)'});
   for(const p of page)query.append('ranges',"'"+p.title.replaceAll("'","''")+"'!A:"+String.fromCharCode(64+Math.min(20,p.gridProperties.columnCount)));
   const {valueRanges}=await api('/values:batchGet?'+query);
   if(valueRanges?.length!==page.length)throw Error('タブ範囲を確認できません');
   for(const [i,p] of page.entries())tabs.push({...p,values:valueRanges[i].values||[]});
  }
  return tabs;
 }
 const save=value=>writeFileSync(args.receipt,JSON.stringify(value,null,2)+'\n',{mode:0o600,flag:'wx'});
 const published=await readPublished();
 if(args.audit){
  const tabs=await scan();
  const report={sha:published.sha,scannedTabs:tabs.length,tabs:audit(published.content,tabs),sheetWrites:false};
  if(args.receipt){
   save(report);
   const issueCounts={};
   for(const entry of report.tabs)for(const {reason} of entry.issues)issueCounts[reason]=(issueCounts[reason]||0)+1;
   console.log(JSON.stringify({sha:report.sha,scannedTabs:tabs.length,targetTabs:report.tabs.length,issueCounts,sheetWrites:false}));
  }else console.log(JSON.stringify(report,null,2));
  return;
 }
 const evidence=JSON.parse(readFileSync(args.evidence,'utf8'));
 if(!Number.isInteger(evidence.sheetId)||evidence.sheetId<0)throw Error('履歴のタブIDを確認してください');
 const [tab]=await scan(evidence.sheetId);
 if(!tab)throw Error('修復対象タブを確認できません');
 const plan=repair(published.content,tab,evidence);
 const receipt=repairReceipt(tab,evidence,published,plan);
 if(!args.approve){
  save(receipt);
  console.log(JSON.stringify({approve:digest(receipt),sheetId:tab.sheetId,restoredIds:plan.restored.map(row=>row[2]),sheetWrites:false}));
  return;
 }
 const approved=JSON.parse(readFileSync(args.receipt,'utf8'));
 const result=await applyRepair({tab,evidence,published,approved,approval:args.approve},{
  readPublished,readTab:async()=> (await scan(evidence.sheetId))[0],
  write:body=>api(':batchUpdate',body),
 });
 console.log(JSON.stringify(result));

}

if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={audit,repair,repairPayload,repairReceipt,applyRepair,digest};

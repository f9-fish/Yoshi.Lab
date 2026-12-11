'use strict';
const {createHash}=require('node:crypto');
const {checkInput,checkQuestions,normalizeContent,normalizedKey,questionKey,validGeneratedClosedQa,canonicalSheetType,readSheetQuestion}=require('./studio-core.cjs');
const fail=(status,message)=>Object.assign(new Error(message),{status});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fields=['question','answer','translation','shortAnswer'];
const shaPattern=/^[a-f0-9]{40}$/;
const tokenPattern=/^[a-f0-9]{64}$/;

function slotInput(body){
 const {subject,lesson,part}=checkInput({...body,source:'sheet',count:1});
 return {subject,lesson,part};
}
const entries=group=>Object.entries(group.questions).flatMap(([type,items])=>
 (Array.isArray(items)?items:[]).map(item=>({type,item})));
const batchOf=id=>typeof id==='string'&&id.includes(':')&&uuid.test(id.split(':')[0])?id.split(':')[0]:null;
function candidateBatches(content,slot){
 return [...new Set(content.filter(group=>normalizedKey(group)===normalizedKey(slot))
  .flatMap(entries).map(({item})=>batchOf(item.studioQuestionId)).filter(Boolean))];
}
function plan(content,slot,batchId,rows){
 const groups=content.filter(group=>normalizedKey(group)===normalizedKey(slot));
 if(groups.length!==1||rows.some(row=>row[1]!==batchId||normalizedKey({subject:row[3],lesson:row[4],part:row[5]})!==normalizedKey(slot)))
  throw fail(409,'指定した単元と公開元のシートが一致しません');
 const group=groups[0], byId=new Map(rows.map(row=>[row[2],row]));
 const published=entries(group).filter(({item})=>batchOf(item.studioQuestionId)===batchId);
 if(!published.length)throw fail(409,'現在の公開教材にこのバッチがありません');
 const counts=new Map();
 for(const {item} of content.flatMap(entries))counts.set(item.studioQuestionId,(counts.get(item.studioQuestionId)||0)+1);
 const changes=[];
 for(const {type,item} of published){
  const id=item.studioQuestionId,row=byId.get(id);
  if(counts.get(id)!==1||!row||canonicalSheetType(row[6])!==type||row[10]!=='公開済'||row[11]!=='true'||row[16]!=='studio-content.json')
   throw fail(409,'公開済み問題のID・形式・状態を確認できません。削除や形式変更は反映できません');
  const before=Object.fromEntries(fields.filter(key=>item[key]!==undefined).map(key=>[key,item[key]]));
  const requested=readSheetQuestion(type,...row.slice(7,10));
  if(fields.every(key=>before[key]===requested[key]))continue;
  if(Object.values(requested).some(value=>value.trimStart().startsWith('=')))throw fail(400,'問題・解答・訳には数式を使用できません');
  const [after]=checkQuestions({[type]:[requested]},{subject:slot.subject,requireAllTypes:false,allowEmpty:true})[type];
  if(type==='qa'&&!validGeneratedClosedQa([after]))throw fail(400,'クローズドQ&AはYes / Noで答えられる形式にしてください');
  if(fields.some(key=>before[key]!==after[key]))changes.push({id,type,before,after});
 }
 const replacement=new Map(changes.map(row=>[row.id,row.after]));
 const questions=Object.fromEntries(Object.entries(group.questions).map(([type,items])=>[type,items.map(item=>{
  if(!replacement.has(item.studioQuestionId))return item;
  const updated={...item,...replacement.get(item.studioQuestionId)};
  if(replacement.get(item.studioQuestionId).shortAnswer===undefined)delete updated.shortAnswer;
  return updated;
 })]));
 for(const {id,type,after} of changes){
  const identity=questionKey(after.question);
  const types=['vocabulary','idiom'].includes(type)?['vocabulary','idiom']:[type];
  if(types.some(key=>(questions[key]||[]).some(item=>item.studioQuestionId!==id&&questionKey(item.question)===identity)))
   throw fail(409,'反映すると既存の公開問題と重複します');
 }
 const next=content.map(entry=>entry===group?{...entry,questions}:entry);
 normalizeContent(next.slice());
 return {changes,next};
}
const tokenFor=(slot,batchId,version,sha,rows,result)=>createHash('sha256').update(JSON.stringify([
 normalizedKey(slot),batchId,version,sha,rows.map(row=>row.slice(0,13).concat(row[16],row[19])),result.changes,
])).digest('hex');

async function execute(body,operation,{currentContent,gh,readBatch,listTabs,quota,branch,file}){
 const slot=slotInput(body);
 const current=await currentContent();
 const batchIds=candidateBatches(current.content,slot);
 if(operation==='list')return {tabs:batchIds.length?await listTabs(batchIds):[]};
 const {batchId,version,expectedSha,previewToken}=body;
 if(typeof batchId!=='string'||!batchIds.includes(batchId))throw fail(409,'対象単元の公開元シートを選んでください');
 const apply=operation==='apply';
 if(apply&&(!Number.isSafeInteger(version)||version<1||!shaPattern.test(expectedSha||'')||!tokenPattern.test(previewToken||'')))
  throw fail(400,'公開前の差分確認が必要です');
 const sheet=await readBatch(batchId,apply);
 if(!apply){
  const candidate=plan(current.content,slot,batchId,sheet.rows);
  return {changes:candidate.changes,version:sheet.version,sha:current.sha,
   token:tokenFor(slot,batchId,sheet.version,current.sha,sheet.rows,candidate)};
 }
 const message='content: reflect published Studio sheet edits '+previewToken;
 let base=current,commit;
 if(current.sha!==expectedSha){
  const history=await gh('GET',undefined,'/commits?sha='+branch+'&path='+file+'&per_page=100');
  const prior=Array.isArray(history)&&history.find(entry=>entry.commit?.message===message);
  if(!prior||!shaPattern.test(prior.sha||'')||!shaPattern.test(prior.parents?.[0]?.sha||''))
   throw fail(409,'公開ファイルが変更されました。差分を確認し直してください');
  commit=prior.sha;
  base=await currentContent(prior.parents[0].sha);
 }
 if(base.sha!==expectedSha)throw fail(409,'確認した公開ファイルと一致しません');
 const candidate=plan(base.content,slot,batchId,sheet.rows);
 const ids=candidate.changes.map(change=>change.id);
 if(!ids.length||tokenFor(slot,batchId,version,base.sha,sheet.rows,candidate)!==previewToken)
  throw fail(409,'シートの内容が変更されました。差分を確認し直してください');
 if(commit){
  const written=await currentContent(commit);
  if(JSON.stringify(written.content)!==JSON.stringify(candidate.next))
   throw fail(409,'過去の公開内容と確認した差分が一致しません');
  if(sheet.rows.filter(row=>ids.includes(row[2])).every(row=>row[17]===commit))
   return {commit,updated:ids.length};
 }
 if(sheet.version!==version)throw fail(409,'シートの版が変更されました。差分を確認し直してください');
 // Recheck immediately before publication, including owner edits that don't advance the Studio version.
 const fresh=await readBatch(batchId,true);
 if(fresh.version!==version||tokenFor(slot,batchId,version,base.sha,fresh.rows,plan(base.content,slot,batchId,fresh.rows))!==previewToken)
  throw fail(409,'シートが変更されました。差分を確認し直してください');
 if(!commit){
  await quota();
  const saved=await gh('PUT',{message,branch,sha:expectedSha,content:Buffer.from(JSON.stringify(candidate.next,null,2)+'\n').toString('base64')});
  commit=saved.commit?.sha;
  if(!shaPattern.test(commit||''))throw fail(502,'公開コミットを確認できません。同じ確認画面から再試行してください');
 }
 // Sheets lacks atomic cell-value compare-and-set for edits from its own UI.
 // Never write H:J. Studio mutations contend on the existing version token.
 const latest=await readBatch(batchId,true);
 if(latest.version!==version||tokenFor(slot,batchId,version,base.sha,latest.rows,plan(base.content,slot,batchId,latest.rows))!==previewToken)
  throw fail(409,'GitHubへの差分保存後にシートが変更されました。履歴を確認し、新しい差分を確認してください');
 await latest.finish(ids,commit);
 return {commit,updated:ids.length};
}
module.exports={execute,plan};

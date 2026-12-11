'use strict';

const {readFileSync,writeFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {parseArgs}=require('node:util');
const {HEADER,managedBatch}=require('../studio-functions/question-master.cjs');
const {canonicalSheetType,SHEET_TYPE_LABELS}=require('../studio-functions/studio-core.cjs');

const master='1DKj_xwaCfnebXQYtpkGu1GT1SizB0HnEKfXyu5Y_ic8';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function plan(tabs){
 const changes=[],grids=[],skipped=[];
 for(const {sheetId,values} of tabs){
  if(JSON.stringify(values[0])!==JSON.stringify(HEADER)){skipped.push(sheetId);continue;}
  if(values.length===1){grids.push({sheetId,before:digest(values),after:digest(values)});continue;}
  const managed=managedBatch(values,sheetId);
  if(!managed)throw Error('管理形式を確認できないタブがあります。タブID '+sheetId);
  if(managed.some(row=>row[16].startsWith('pending:')))throw Error('公開保留中のタブがあります。タブID '+sheetId);
  const updated=values.map((row,index)=>{
   if(index===0||row[6]===undefined||row[6]==='')return row;
   const label=SHEET_TYPE_LABELS[canonicalSheetType(row[6])];
   // Draft rows may be incomplete. Unknown labels must be reviewed by the owner.
   if(!label)throw Error('分類を確認してください。タブID '+sheetId+' G'+(index+1));
   if(label===row[6])return row;
   changes.push({sheetId,row:index+1,before:row[6],after:label});
   const replacement=[...row];
   replacement[6]=label;
   return replacement;
  });
  grids.push({sheetId,before:digest(values),after:digest(updated)});
 }
 if(!grids.length)throw Error('対象の管理タブを確認できません');
 return {master,grids,skipped,changes};
}

function sameGrids(current,expected,field){
 return digest(current.skipped)===digest(expected.skipped)&&current.grids.length===expected.grids.length&&
  current.grids.every((grid,index)=>grid.sheetId===expected.grids[index].sheetId&&grid.before===expected.grids[index][field]);
}

function replacement({sheetId,row,before,after}){
 return {findReplace:{find:before,replacement:after,matchCase:true,matchEntireCell:true,includeFormulas:false,
  range:{sheetId,startRowIndex:row-1,endRowIndex:row,startColumnIndex:6,endColumnIndex:7}}};
}

async function main(){
 const {values:args}=parseArgs({options:{receipt:{type:'string'},approve:{type:'string'},rollback:{type:'boolean'}},allowPositionals:false});
 if(!args.receipt)throw Error('--receipt で新しい控えファイルを指定してください');
 if(args.rollback&&!args.approve)throw Error('復旧には元の控えと承認SHAが必要です');
 const approved=args.approve?JSON.parse(readFileSync(args.receipt,'utf8')):null;
 if(approved&&(!/^[a-f0-9]{64}$/.test(args.approve)||digest(approved)!==args.approve||approved.master!==master))
  throw Error('控えと承認SHAが一致しません');
 const token=execFileSync('gcloud',['auth','print-access-token','--quiet'],{encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
 if(!token)throw Error('Cloud Shellの認証を確認してください');
 async function api(suffix,body){
  const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets/'+master+suffix,{
   ...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(60000),redirect:'error',
   headers:{Authorization:'Bearer '+token,'x-goog-user-project':'yoshi-lab-db3eb','Content-Type':'application/json'},
  });
  if(!response.ok)throw Error('Sheets APIの処理を確認できません（HTTP '+response.status+'）');
  return response.json();
 }
 async function scan(){
  const meta=await api('?fields=sheets(properties(sheetId,title,sheetType,gridProperties(columnCount)))');
  if(!Array.isArray(meta.sheets))throw Error('タブ一覧を確認できません');
  const sheets=meta.sheets.map(row=>row.properties).filter(p=>p.sheetType==='GRID').sort((a,b)=>a.sheetId-b.sheetId);
  const tabs=[];
  for(let start=0;start<sheets.length;start+=12){
   const page=sheets.slice(start,start+12);
   const query=new URLSearchParams({valueRenderOption:'FORMULA'});
   for(const p of page){
    const columns=p.gridProperties?.columnCount;
    if(!Number.isInteger(columns)||columns<1)throw Error('列数を確認できません');
    const last=String.fromCharCode(64+Math.min(columns,20));
    query.append('ranges',"'"+p.title.replaceAll("'","''")+"'!A:"+last);
   }
   const {valueRanges}=await api('/values:batchGet?'+query);
   if(valueRanges?.length!==page.length||valueRanges.some(v=>typeof v.range!=='string'))throw Error('タブ範囲を確認できません');
   for(const [i,p] of page.entries())tabs.push({sheetId:p.sheetId,values:valueRanges[i].values||[]});
  }
  return plan(tabs);
 }
 const fresh=await scan();
 if(!approved){
  writeFileSync(args.receipt,JSON.stringify(fresh,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({approve:digest(fresh),affectedCells:fresh.changes.length,
   managedTabs:fresh.grids.length,unmanagedTabs:fresh.skipped.length,sheetWrites:false}));
  return;
 }
 const matches=args.rollback?sameGrids(fresh,approved,'after'):digest(fresh)===args.approve;
 if(!matches)throw Error('控えの作成後にタブまたは内容が変更されました。事前確認をやり直してください');
 const changes=args.rollback?approved.changes.map(change=>({...change,before:change.after,after:change.before})):fresh.changes;
 if(!changes.length){console.log(JSON.stringify({affectedCells:0,sheetWrites:false}));return;}
 const result=await api(':batchUpdate',{requests:changes.map(replacement)});
 const after=await scan();
 if(!sameGrids(after,approved,args.rollback?'before':'after')||
    result.replies?.length!==changes.length||result.replies.some(reply=>reply.findReplace?.occurrencesChanged!==1))
  throw Error('一部のセルまたは他列に変化がありました。控えと再確認結果を照合してください');
 console.log(JSON.stringify({affectedCells:changes.length,sheetWrites:true,verified:true,rollback:!!args.rollback}));
}

if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={plan,replacement,sameGrids};

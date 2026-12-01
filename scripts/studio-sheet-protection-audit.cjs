'use strict';
const fs=require('node:fs');

async function audit({sheet,tab,writer,token,fetcher=fetch}){
 if(!/^[\w-]{20,100}$/.test(sheet||'')||!/^\d{1,10}$/.test(tab||'')||
   !/^[\w-]+@[\w-]+\.iam\.gserviceaccount\.com$/.test(writer||'')||!token)
  throw Error('invalid_input');
 const get=(base,fields)=>fetcher(base+'?'+new URLSearchParams(fields),{
  method:'GET',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token},
 });
 const [sheets,drive]=await Promise.all([
  get('https://sheets.googleapis.com/v4/spreadsheets/'+sheet,{fields:
   'sheets(properties(sheetId),protectedRanges(description,range,warningOnly,requestingUserCanEdit,editors,unprotectedRanges))'}),
  get('https://www.googleapis.com/drive/v3/files/'+sheet,{supportsAllDrives:'true',fields:'id,driveId,owners(emailAddress)'}),
 ]);
 const file=drive.ok?await drive.json():null;
 const owner=file?.id===sheet&&!file.driveId&&file.owners?.length===1&&typeof file.owners[0].emailAddress==='string'?
  file.owners[0].emailAddress.toLowerCase():null;
 const target=sheets.ok?(await sheets.json()).sheets?.find(item=>item.properties?.sheetId===Number(tab)):null;
 return {sheetsHttp:sheets.status,driveHttp:drive.status,ownerVerified:Boolean(owner),tabFound:Boolean(target),
  protections:target?.protectedRanges?.map(p=>{
   const users=p.editors?.users?.map(user=>user.toLowerCase())||[];
   const rangeShape=range=>Object.fromEntries(Object.entries(range||{}).filter(([key])=>key!=='sheetId'));
   return {managedName:p.description==='Yoshi.Lab 問題マスター管理領域',
    warningOnly:p.warningOnly===true,requestingUserCanEdit:p.requestingUserCanEdit??null,
    range:rangeShape(p.range),exceptions:(p.unprotectedRanges||[]).map(rangeShape),
    editorFieldPresent:Boolean(p.editors),userCount:users.length,writerListed:users.includes(writer.toLowerCase()),
    ownerListed:owner?users.includes(owner):null,
    otherUserCount:owner?users.filter(user=>user!==owner&&user!==writer.toLowerCase()).length:null,
    groupCount:p.editors?.groups?.length||0,domainUsersCanEdit:p.editors?.domainUsersCanEdit===true};
  })||[]};
}
if(require.main===module){
 const [sheet,tab,writer]=process.argv.slice(2);
 const token=fs.readFileSync(0,'utf8').trim();
 audit({sheet,tab,writer,token}).then(result=>{
  console.log(JSON.stringify(result));
  if(!result.tabFound||!result.ownerVerified)process.exitCode=1;
 }).catch(()=>{console.error('保護情報を取得できません');process.exitCode=1;});
}
module.exports={audit};

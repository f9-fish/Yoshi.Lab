'use strict';

const assert=require('node:assert/strict');
const {createHash,randomUUID}=require('node:crypto');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const dir=path.resolve(__dirname,'../studio-functions');
const {numericId}=require(path.join(dir,'question-master.cjs'));
const marker='YOSHILAB_ISSUE124_SANDBOX';
const knownProductionSheets=[
 '1DKj_xwaCfnebXQYtpkGu1GT1SizB0HnEKfXyu5Y_ic8',
 '1QK19vwZlG5_7uURKLi33W1zutKtAin5sKo8kbULVTrU',
 '1ClfR5S6qYTCbKOjjs4Aq3KFQjnOH2QIhysMpppv5_1Q',
];
const digest=value=>createHash('sha1').update(value).digest('hex');

function sandboxId(sheet,liveSheet){
 if(![sheet,liveSheet].every(id=>typeof id==='string'&&/^[\w-]{20,100}$/.test(id))||
    sheet===liveSheet||knownProductionSheets.includes(sheet))throw Error('sandbox-target');
 return sheet;
}

function publicationMock(){
 // This adapter never contacts GitHub, even when running against live Sheets.
 let entries=[];
 const sha=()=>digest(JSON.stringify(entries));
 const history=[],versions=new Map();
 const content=(items,blob)=>Response.json({type:'file',encoding:'base64',sha:blob,
  content:Buffer.from(JSON.stringify(items)).toString('base64')});
 return {
  async fetch(url,options){
   if(url.pathname==='/repos/f9-fish/Yoshi.Lab/commits'&&options.method==='GET')return Response.json(history);
   assert.equal(url.pathname,'/repos/f9-fish/Yoshi.Lab/contents/studio-content.json');
   if(options.method==='GET'){
    const ref=url.searchParams.get('ref');
    return ref?content(versions.get(ref).items,versions.get(ref).sha):content(entries,sha());
   }
   assert.equal(options.method,'PUT');
   const body=JSON.parse(options.body);
   if(body.sha!==sha())return Response.json({},{status:409});
   entries=JSON.parse(Buffer.from(body.content,'base64'));
   const commit=digest(body.message+sha());
   versions.set(commit,{items:entries,sha:sha()});
   history.unshift({sha:commit,commit:{message:body.message,committer:{date:new Date().toISOString()}}});
   return Response.json({commit:{sha:commit}});
  },
  entries:()=>entries,
 };
}

function localApi(config,route){
 let handler;
 const quota=new Map();
 const adapters={
  'firebase-functions/v2/https':{onRequest:(_,fn)=>{handler=fn;}},
  'firebase-functions/params':{defineSecret:()=>({value:()=> 'local-only'})},
  'firebase-admin/app':{getApps:()=>[{}],applicationDefault:()=>({getAccessToken:async()=>({access_token:'local-only'})})},
  'firebase-admin/auth':{getAuth:()=>({verifyIdToken:async()=>({
   uid:'issue124-sandbox',email_verified:true,firebase:{sign_in_provider:'google.com'},
  })})},
  'firebase-admin/database':{getDatabase:()=>({ref:key=>({
   get:async()=>({val:()=>key==='teacherUids/issue124-sandbox'}),
   transaction:async update=>{quota.set(key,update(quota.get(key)));return {committed:true};},
  })})},
 };
 vm.runInNewContext(fs.readFileSync(path.join(dir,'index.js'),'utf8'),{
  exports:{},Buffer,AbortController,performance,setTimeout,clearTimeout,
  console:{error(){},warn(){},info(){}},process:{env:config},fetch:route,
  require(name){
   if(Object.hasOwn(adapters,name))return adapters[name];
   if(/^\.\/[\w-]+\.cjs$/.test(name))return require(path.join(dir,name));
   throw Error('blocked-module');
  },
 });
 return async(action,body,expected=200)=>{
  let code,payload;
  const response={set(){return this;},status(value){code=value;return this;},json(value){payload=value;}};
  await handler({headers:{authorization:'Bearer local-only'},method:'POST',path:'/'+action,body,is:()=>true},response);
  if(code!==expected)throw Error(action+' HTTP '+code);
  return payload;
 };
}

// Substitute only the protected-range editor identity in the isolated test adapter.
async function maintainerRequest(request,suffix,token,options,writer,maintainer){
 if(!maintainer)return request(suffix,token,options);
 if(suffix===':batchUpdate'&&options.body){
  const body=JSON.parse(options.body);
  for(const operation of body.requests){
   const editors=operation.addProtectedRange?.protectedRange?.editors;
   if(editors?.users?.length===1&&editors.users[0]===writer)editors.users=[maintainer];
  }
  return request(suffix,token,{...options,body:JSON.stringify(body)});
 }
 const result=await request(suffix,token,options);
 if(!result.ok||!suffix.includes('protectedRanges('))return result;
 const metadata=await result.json();
 for(const sheet of metadata.sheets||[]){
  for(const range of sheet.protectedRanges||[]){
   const users=range.editors?.users;
   if(users?.length===1&&users[0]===maintainer)range.editors.users=[writer];
  }
 }
 return Response.json(metadata,{status:result.status});
}

async function run({sheet,liveSheet,writer,writerToken,editorToken,maintainer,fetcher=fetch,report=console.log}){
 sandboxId(sheet,liveSheet);
 if(maintainer){
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(maintainer)||maintainer.endsWith('.gserviceaccount.com'))throw Error('maintainer identity');
  const identity=await fetcher('https://openidconnect.googleapis.com/v1/userinfo',{
   redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+writerToken},
  });
  if(!identity.ok)throw Error('maintainer identity');
  const user=await identity.json();
  if(user.email_verified!==true||user.email!==maintainer)throw Error('maintainer identity');
  report('MODE: test Google account as writer stand-in; production service account untested');
 }
 const config={STUDIO_QUESTION_MASTER_SPREADSHEET_ID:sheet,STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT:writer};
 const root='https://sheets.googleapis.com/v4/spreadsheets/'+sheet;
 const request=(suffix,token,options={})=>fetcher(root+suffix,{
  ...options,redirect:'error',signal:AbortSignal.timeout(15000),
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
 });
 const info=await request('?fields=sheets(properties(sheetId,title))',editorToken);
 if(!info.ok)throw Error('editor metadata HTTP '+info.status);
 const {sheets}=await info.json();
 if(sheets?.length!==1)throw Error('sandbox must have exactly one tab');
 const title=sheets[0].properties.title;
 const first=await request('/values/'+encodeURIComponent("'"+title.replaceAll("'","''")+"'!A1"),editorToken);
 if(!first.ok|| (await first.json()).values?.[0]?.[0]!==marker)throw Error('sandbox marker');
 const publication=publicationMock();
 const send=localApi(config,(target,options)=>{
  const url=new URL(target);
  if(url.origin==='https://iamcredentials.googleapis.com'&&
      url.pathname.endsWith('/'+encodeURIComponent(writer)+':generateAccessToken'))
   return Response.json({accessToken:writerToken});
  if(url.origin==='https://api.github.com')return publication.fetch(url,options);
  if(target.startsWith(root+'?')||target.startsWith(root+'/')||target===root+':batchUpdate')
   return maintainerRequest(request,target.slice(root.length),writerToken,options,writer,maintainer);
  throw Error('blocked-network-destination');
 });
 const batchId=randomUUID(),base={batchId,subject:'英C',lesson:'SANDBOX-'+batchId.slice(0,8),part:'1',
  source:'Mina found a key and borrowed a book.',count:2};
 const batch={batchId};
 const question=(question,answer,translation)=>({question,answer,translation});
 const key=question('key','鍵','鍵の意味'),book=question('book','本','本の意味');
 const seed={vocabulary:[key,book],cloze:[],qa:[],trueFalse:[],discussion:[]};
 await send('question-master/save',{...base,questions:seed});
 const history=async()=> (await send('question-master/search',batch)).batches[0];
 const original=await history();
 const keyId=original.items.find(item=>item.question==='key').id;
 const bookId=original.items.find(item=>item.question==='book').id;
 await send('question-master/update',{...batch,version:original.version,operation:'approve',questionId:keyId});
 const {version}=await history();
 const {url}=await send('question-master/sheet/open',{...batch,version});
 const staged=Number(new URL(url).hash.slice(5));
 const canonical=numericId(batchId);
 assert.ok(Number.isSafeInteger(staged)&&staged>0&&staged!==canonical);
 report('PASS: writer creates draft, approves it, and opens protected editing tab');

 const update=(sheetId,rowIndex,columnIndex,values)=>request(':batchUpdate',editorToken,{
  method:'POST',body:JSON.stringify({requests:[{updateCells:{start:{sheetId,rowIndex,columnIndex},
   rows:[{values:values.map(stringValue=>({userEnteredValue:{stringValue}}))}],fields:'userEnteredValue'}}]}),
 });
 async function denied(sheetId,row,column){
  const response=await update(sheetId,row,column,['SYNTHETIC_FORBIDDEN_EDIT']);
  if(![400,403].includes(response.status))throw Error('protected write returned HTTP '+response.status);
  const error=await response.json();
  if(!/protect|保護/i.test(error?.error?.message||''))throw Error('protected-range denial not established');
 }
 await denied(canonical,1,7);
 await denied(staged,1,5);
 await denied(staged,0,0);
 const newItem=question('What did Mina borrow?','She borrowed a book.','ミナは何を借りましたか。');
 for(const response of [
  await update(staged,1,2,['鍵・キー']),
  await update(staged,2,4,['削除']),
  await update(staged,3,0,['discussion',...Object.values(newItem)]),
 ])if(!response.ok)throw Error('editable range HTTP '+response.status);
 report('PASS: editor writes A:E and is denied on canonical rows, header, and hidden ID');

 const stage={...batch,version};
 const preview=await send('question-master/sheet/preview',stage);
 assert.deepEqual(Array.from(preview.changes,r=>r.operation),['編集','削除','追加']);
 const confirmation={...stage,fingerprint:preview.fingerprint};
 await send('question-master/sheet/import',confirmation);
 assert.equal((await send('question-master/sheet/import',confirmation)).alreadyImported,true);
 const imported=await history();
 const edited=imported.items.find(item=>item.id===keyId);
 const added=imported.items.find(item=>item.question===newItem.question);
 assert.equal(imported.source,base.source);
 assert.equal(edited.answer,'鍵・キー');
 assert.equal(edited.status,'要確認');
 assert.equal(added.status,'要確認');
 assert.match(added.id,/:sheet:/);
 assert.ok(!imported.items.some(item=>item.id===bookId));
 await send('preview',{...batch,version:imported.version},400);
 await send('question-master/update',{...batch,version:imported.version,operation:'approve',questionId:keyId});
 report('PASS: diff, import, retry, stable ID, source, deletion, and reapproval');

 const publicationVersion=(await history()).version;
 const publishPreview=await send('preview',{...batch,version:publicationVersion});
 assert.equal(publishPreview.newCount,1);
 await send('publish',{...batch,version:publicationVersion,expectedSha:publishPreview.sha});
 assert.equal(publication.entries()[0].questions.vocabulary[0].studioQuestionId,keyId);
 const removal={...batch,version:(await history()).version,questionId:keyId};
 const withdraw=await send('question-master/withdraw/preview',removal);
 await send('question-master/withdraw/apply',{...removal,expectedSha:withdraw.sha});
 assert.equal(publication.entries().length,0);
 assert.equal((await history()).items.find(item=>item.id===keyId).status,'取下げ済');
 report('PASS: publication and withdrawal via local GitHub adapter; Sheets statuses written by the selected test writer');
}

if(require.main===module){
 const [sheet,liveSheet,writer,maintainer]=process.argv.slice(2);
 const [writerToken,editorToken,extra]=fs.readFileSync(0,'utf8').trimEnd().split('\n');
 if(!writerToken||!editorToken||extra!==undefined||writerToken===editorToken||
    ![writerToken,editorToken].every(token=>/^[A-Za-z0-9._~+\/=-]+$/.test(token))||
    !/^[\w-]+@[\w-]+\.iam\.gserviceaccount\.com$/.test(writer||'')){
  console.error('STOP: two distinct OAuth tokens and the writer service account are required');
  process.exitCode=1;
 }else run({sheet,liveSheet,writer,writerToken,editorToken,maintainer}).catch(error=>{
  const value=String(error.message);
  const safe=/^(?:maintainer identity|sandbox-target|sandbox marker|sandbox must have exactly one tab|protected-range denial not established|(?:question-master\/[a-z/-]+|editor metadata|protected write returned|editable range|preview|publish) HTTP \d{3})$/.test(value);
  console.error('STOP: '+(safe?value:'sandbox assertion or transport failure'));
  process.exitCode=1;
 });
}
module.exports={run,sandboxId,publicationMock,maintainerRequest};

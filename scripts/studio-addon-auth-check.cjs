'use strict';

const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const runtime=path.resolve(__dirname,'../studio-functions');
const requireRuntime=require('node:module').createRequire(path.join(runtime,'package.json'));
const projectId='yoshi-lab-db3eb';
const audiencePattern=/^[\w.-]+\.apps\.googleusercontent\.com$/;
const tokenPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function verifyRoles({testAudience,distributionAudience,teacher,nonTeacher,load=requireRuntime}){
 if(!audiencePattern.test(testAudience||'')||testAudience!==distributionAudience)
  throw Error('テストと配布予定のOAuthクライアントIDが一致しません');
 if(teacher===nonTeacher||![teacher,nonTeacher].every(token=>tokenPattern.test(token||'')))
  throw Error('別々の学校アカウントのIDトークンを非表示入力してください');

 const {initializeApp,applicationDefault,deleteApp}=load('firebase-admin/app');
 const app=initializeApp({credential:applicationDefault(),projectId,
  databaseURL:'https://'+projectId+'-default-rtdb.firebaseio.com'},'studio-addon-readonly-check');
 const audits=[];
 let handler,reads=0;
 const environment={STUDIO_SHEETS_SCRIPT_AUDIENCE:distributionAudience,STUDIO_QUESTION_MASTER_CONNECTION_ONLY:'true'};
 const blocked=()=>{throw Error('Unexpected operation blocked');};
 const adapters={
  'firebase-functions/v2/https':{onRequest:(_,fn)=>{handler=fn;}},
  'firebase-functions/params':{defineSecret:()=>({value:blocked})},
  'firebase-admin/app':{getApps:()=>[app],applicationDefault:blocked},
  'firebase-admin/auth':{getAuth:()=>({
   getUserByProviderUid:async(provider,sub)=>load('firebase-admin/auth').getAuth(app).getUserByProviderUid(provider,sub),
  })},
  'firebase-admin/database':{getDatabase:()=>({ref(key){
   if(!/^teacherUids\/[^/]+$/.test(key))return blocked();
   return {async get(){reads++;return load('firebase-admin/database').getDatabase(app).ref(key).get();}};
  }})},
 };
 try{
  vm.runInNewContext(fs.readFileSync(path.join(runtime,'index.js'),'utf8'),{
   exports:{},process:{env:environment},performance,fetch:blocked,
   console:{error(){},warn(){},info(){}},
   require(name){return adapters[name]||load(name);},
  });
  for(const [label,token,expected,message] of [
   ['teacher',teacher,503,'問題マスターの共有公開設定を確認してください'],
   ['registeredNonTeacher',nonTeacher,403,'教員権限がありません'],
   ['wrongAudience',teacher,401,'登録済みの教員Googleアカウントで認証してください'],
  ]){
   if(label==='wrongAudience')environment.STUDIO_SHEETS_SCRIPT_AUDIENCE=
    distributionAudience==='0.apps.googleusercontent.com'?'1.apps.googleusercontent.com':'0.apps.googleusercontent.com';
   const readsBefore=reads;
   let code,payload;
   const response={set(){return this;},status(value){code=value;return this;},json(value){payload=value;}};
   await handler({headers:{authorization:'Bearer '+token},method:'POST',
    path:'/question-master/manual/inspect',body:{},is:()=>true},response);
   const roleReads=reads-readsBefore;
   const passed=code===expected&&payload?.error===message&&(label==='wrongAudience'?roleReads===0:roleReads===1);
   audits.push({check:label,httpStatus:code,passed});
  }
 }finally{
  await deleteApp(app);
 }
 return {audienceMatches:true,checks:audits,passed:audits.every(item=>item.passed),
  productionEndpointInvoked:false};
}

if(require.main===module){
 const [testAudience,distributionAudience]=process.argv.slice(2);
 const [teacher,nonTeacher,extra]=fs.readFileSync(0,'utf8').trimEnd().split('\n');
 (extra===undefined?verifyRoles({testAudience,distributionAudience,teacher,nonTeacher}):
  Promise.reject(Error('入力形式を確認してください'))).then(result=>{
  console.log(JSON.stringify(result));
  if(!result.passed)process.exitCode=1;
 }).catch(()=>{
  console.error('照合できません。2件のOAuthクライアントID、2アカウントのIDトークン、既存のFirebase読み取り権限を確認してください');
  process.exitCode=1;
 });
}
module.exports={verifyRoles};

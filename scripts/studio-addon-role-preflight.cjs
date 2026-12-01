'use strict';
const fs=require('node:fs');
const path=require('node:path');
const loadRuntime=require('node:module').createRequire(path.resolve(__dirname,'../studio-functions/package.json'));
const audiencePattern=/^[\w.-]+\.apps\.googleusercontent\.com$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function checkRoles({testAudience,distributionAudience,emails,load=loadRuntime}){
 if(!audiencePattern.test(testAudience||'')||testAudience!==distributionAudience)
  throw Error('テスト版と配布予定版のOAuthクライアントIDを確認してください');
 if(emails.length!==2||emails.some(value=>!emailPattern.test(value))||emails[0].toLowerCase()===emails[1].toLowerCase())
  throw Error('異なる学校アカウント2件が必要です');
 if(process.env.FIREBASE_AUTH_EMULATOR_HOST||process.env.FIREBASE_DATABASE_EMULATOR_HOST)
  throw Error('エミュレーター設定のない読み取り環境を使用してください');
 const {initializeApp,applicationDefault,deleteApp}=load('firebase-admin/app');
 const app=initializeApp({projectId:'yoshi-lab-db3eb',credential:applicationDefault(),
  databaseURL:'https://yoshi-lab-db3eb-default-rtdb.firebaseio.com'},'studio-addon-role-preflight');
 const auth=load('firebase-admin/auth').getAuth(app), db=load('firebase-admin/database').getDatabase(app);
 try{
  const checks=[];
  for(const [index,email] of emails.entries()){
   const check={role:index===0?'teacher':'nonTeacher',authRead:false,databaseRead:false,passed:false};
   try{
    const user=await auth.getUserByEmail(email);
    check.authRead=true;
    const linked=user.emailVerified&&!user.disabled&&user.providerData.some(item=>item.providerId==='google.com'&&item.uid);
    const snapshot=await db.ref('teacherUids').child(user.uid).get();
    check.databaseRead=true;
    check.passed=Boolean(linked)&&(snapshot.val()===true)===(index===0);
   }catch(error){
    check.failure=error.code==='auth/user-not-found'?'account_not_found':
     check.authRead?'database_read_failed':'auth_read_failed';
   }
   checks.push(check);
  }
  return {audienceMatches:true,checks,passed:checks.every(check=>check.passed),runtimeTokenVerified:false};
 }finally{await deleteApp(app);}
}

if(require.main===module){
 const [testAudience,distributionAudience]=process.argv.slice(2);
 const emails=fs.readFileSync(0,'utf8').trimEnd().split('\n');
 checkRoles({testAudience,distributionAudience,emails}).then(result=>{
  console.log(JSON.stringify(result));
  if(!result.passed)process.exitCode=1;
 }).catch(()=>{console.error('照合できません。クライアントID・対象アカウント・既存のADC設定を確認してください');process.exitCode=1;});
}
module.exports={checkRoles};

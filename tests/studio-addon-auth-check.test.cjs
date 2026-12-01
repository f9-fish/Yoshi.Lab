'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyRoles}=require('../scripts/studio-addon-auth-check.cjs');
const audience='fixture.apps.googleusercontent.com';
const data={testAudience:audience,distributionAudience:audience,teacher:'aaa.bbb.ccc',nonTeacher:'ddd.eee.fff'};
const real=require('node:module').createRequire(require('node:path').resolve(__dirname,'../studio-functions/package.json'));

test('role probe accepts only an authorized teacher and rejects mismatched audience without reading roles',async()=>{
 const paths=[];
 const app={};
 const load=name=>{
  if(name==='firebase-admin/app')return {initializeApp:()=>app,applicationDefault:()=>({}),deleteApp:async()=>{}};
  if(name==='firebase-admin/auth')return {getAuth:()=>({getUserByProviderUid:async(provider,uid)=>{
   assert.equal(provider,'google.com');return {uid};
  }})};
  if(name==='firebase-admin/database')return {getDatabase:()=>({ref(key){
   paths.push(key);return {get:async()=>({val:()=>key==='teacherUids/teacher'})};
  }})};
  if(name==='google-auth-library')return {OAuth2Client:class{
   async verifyIdToken({idToken,audience:received}){
    if(received!==audience)throw Error('wrong audience');
    return {getPayload:()=>({email_verified:true,sub:idToken===data.teacher?'teacher':'student'})};
   }
  }};
  return real(name);
 };
 const result=await verifyRoles({...data,load});
 assert.equal(result.passed,true);
 assert.deepEqual(result.checks.map(item=>item.httpStatus),[503,403,401]);
 assert.deepEqual(paths,['teacherUids/teacher','teacherUids/student']);
 assert.doesNotMatch(JSON.stringify(result),/aaa|ddd|student/);
});

test('different client IDs stop before Firebase initialization',async()=>{
 await assert.rejects(verifyRoles({...data,distributionAudience:'other.apps.googleusercontent.com',
  load:()=>assert.fail('unexpected network setup')}),/一致しません/);
});

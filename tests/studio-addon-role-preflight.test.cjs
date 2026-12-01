'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {checkRoles}=require('../scripts/studio-addon-role-preflight.cjs');
const audience='school.apps.googleusercontent.com';
const emails=['teacher@example.edu','student@example.edu'];

test('checks existing roles without tokens or changes and emits no account identifiers',async()=>{
 const reads=[];
 const load=name=>{
  if(name==='firebase-admin/app')return {initializeApp:()=>({}),applicationDefault:()=>({}),deleteApp:async()=>{}};
  if(name==='firebase-admin/auth')return {getAuth:()=>({async getUserByEmail(email){
   return {uid:email===emails[0]?'1':'2',emailVerified:true,providerData:[{providerId:'google.com',uid:'google-id'}]};
  }})};
  return {getDatabase:()=>({ref(key){
   assert.equal(key,'teacherUids');
   return {child(uid){reads.push(uid);return {async get(){return {val:()=>uid==='1'?true:null};}};}};
  }})};
 };
 const result=await checkRoles({testAudience:audience,distributionAudience:audience,emails,load});
 assert.equal(result.passed,true);
 assert.equal(result.runtimeTokenVerified,false);
 assert.deepEqual(reads,['1','2']);
 assert.doesNotMatch(JSON.stringify(result),/example.edu|google-id/);
});

test('rejects unequal audiences before opening Firebase',async()=>{
 await assert.rejects(checkRoles({testAudience:audience,distributionAudience:'other.apps.googleusercontent.com',
  emails,load:()=>assert.fail('unexpected access')}),/クライアントID/);
});

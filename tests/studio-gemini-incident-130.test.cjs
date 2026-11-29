'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {diagnose,probe,reserveOnce}=require('../scripts/studio-gemini-incident-130.cjs');
const lookup=async model=>({model,generateContent:true,outputTokenLimit:8192});

test('metadata only and already reserved: no generateContent calls',async()=>{
 for(const metadataOnly of [true,false]){
  const report=[];
  await diagnose('private-test-key',{metadataOnly,lookup,report:row=>report.push(row),
   send:()=>assert.fail('unexpected POST'),reserve:()=>false});
  assert.equal(report.length,metadataOnly?1:2);
 }
});

test('one diagnosis has at most four POSTs and stops on rate limit',async()=>{
 for(const rateLimited of [false,true]){
  const sent=[];
  await diagnose('private-test-key',{lookup,report:()=>{},reserve:()=>true,async send(model,key,profile){
   sent.push([model,profile]);
   return {httpStatus:rateLimited?429:503};
  }});
  assert.deepEqual(sent,[
   ['gemini-3.6-flash','minimal'],
   ...rateLimited?[]:[['gemini-3.6-flash','legacy'],['gemini-3.6-flash','phase2'],['gemini-3.8-flash','minimal']],
  ]);
 }
});

test('uses the 2.5 Flash control when 3.8 Flash lacks generation access',async()=>{
 const sent=[];
 await diagnose('private-test-key',{report:()=>{},reserve:()=>true,
  lookup:async model=>({...await lookup(model),generateContent:model==='gemini-2.5-flash'}),
  async send(model,key,profile){sent.push([model,profile]);return {httpStatus:200};},
 });
 assert.deepEqual(sent,[['gemini-2.5-flash','minimal']]);
});

test('logs sanitized errors, validates one question and detects header timeout',async()=>{
 const target='gemini-3.6-flash',key='private-test-key';
 const failure=await probe(target,key,'minimal',{async fetcher(url,options){
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent');
  assert.equal(options.headers['x-goog-api-key'],key);
  return Response.json({error:{status:'UNAVAILABLE',message:key}},{status:503});
 }});
 assert.equal(failure.httpStatus,503);
 assert.equal(failure.providerStatus,'UNAVAILABLE');
 assert.doesNotMatch(JSON.stringify(failure),/private-test-key/);
 const success=await probe(target,key,'phase2',{async fetcher(){
  return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({
   questions:{vocabulary:[{question:'seed',answer:'種',translation:'植物の種'}]},
  })}]}}]});
 }});
 assert.equal(success.outcome,'success');
 assert.equal(success.counts.vocabulary,1);
 assert.doesNotMatch(JSON.stringify(success),/seed/);
 const timeout=await probe(target,key,'minimal',{async fetcher(){throw new DOMException('timeout','TimeoutError');}});
 assert.equal(timeout.outcome,'timeout');
 assert.equal(timeout.stage,'headers');
 assert.equal(timeout.httpStatus,null);
});

test('reservation file is created only once',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-130-'));
 try{
  const file=path.join(dir,'reservation');
  assert.equal(reserveOnce(file),true);
  assert.equal(reserveOnce(file),false);
  assert.equal(fs.readFileSync(file,'utf8'),'reserved\n');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

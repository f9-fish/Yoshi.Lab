'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {MODELS,payload,getModel,parseApiKey,sample,reserveRounds,summary}=require('../scripts/studio-gemini-comparison.cjs');
const row=(question)=>({question,answer:'Answer',translation:'Explanation'});
const items={
 vocabulary:['seed','library'],idiom:['due to','put aside'],cloze:['They (put aside) seeds.','Mina (started) a library.'],
 qa:['Did Mina start it?','Did they bring books?'],discussion:['Why did Mina start the library?','What did the neighbors share?'],
};
const questions=Object.fromEntries(Object.entries(items).map(([key,values])=>[key,values.map((question,i)=>key==='qa'?{...row(question),answer:i===0?'Yes, she did.':"No, they didn't."}:key==='discussion'?{...row(question),translation:'日本語訳'}:row(question))]));
function response(questions){
 return new Response(JSON.stringify({usageMetadata:{promptTokenCount:100,candidatesTokenCount:200,thoughtsTokenCount:30},
  candidates:[{content:{parts:[{thought:true,text:'hidden thought'},{text:JSON.stringify({questions})}]}}]}));
}

test('accepts an opaque printable key and rejects empty input or header injection',()=>{
 const key='A'.repeat(50)+'+/=';
 assert.equal(key.length,53);
 assert.equal(parseApiKey(key),key);
 assert.equal(parseApiKey(key+'\r\n'),key);
 for(const input of ['', '   ', 'abc\nxyz', 'abc\rxyz', 'abc\0xyz'])
  assert.throws(()=>parseApiKey(input),/ヘッダー/);
});

test('metadata only uses GET semantics and verifies model identity and generation support',async()=>{
 for(const model of MODELS){
  const actual=await getModel(model,'private-key',async(url,options)=>{
   assert.match(url,new RegExp('/'+model+'$'));
   assert.equal(options.method,undefined);
   return new Response(JSON.stringify({name:'models/'+model,supportedGenerationMethods:['generateContent'],outputTokenLimit:8192}));
  });
  assert.equal(actual.generateContent,true);
  assert.equal(actual.modelNameMatches,true);
  assert.equal(actual.supportsGenerateContent,true);
 }
 const missing=await getModel(MODELS[1],'private-key',async()=>new Response('private error',{status:404}));
 assert.deepEqual(missing,{model:MODELS[1],httpStatus:404,generateContent:false});
});

test('same JSON, LOW and one attempt per model, metrics exclude private contents and estimate usage',async()=>{
 const captured=[];
 for(const model of MODELS){
  const result=await sample(model,'private-key',{rate:{input:1,output:2},fetcher:async(_url,options)=>{
   captured.push(options.body);return response(questions);
  }});
  assert.equal(result.outcome,'success');
  assert.deepEqual(Object.values(result.quality.counts),[2,2,2,2,2]);
  assert.equal(result.quality.groundedTerms,4);
  assert.equal(result.estimatedUsd,0.00056);
  assert.doesNotMatch(JSON.stringify(result),/private-key|hidden thought|bring|started/);
 }
 assert.equal(captured.length,2);
 assert.equal(captured[0],captured[1]);
 assert.deepEqual(payload().generationConfig.thinkingConfig,{thinkingLevel:'LOW',includeThoughts:false});
});

test('timeouts, upstream errors and incomplete output are separate outcomes without retry',async()=>{
 let attempts=0;
 const checks=[
  [()=>{throw new DOMException('hidden','TimeoutError')},'timeout',null,'headers'],
  [()=>new Response('hidden error',{status:503}),'http_error',503,'headers'],
  [()=>response({...questions,qa:[row('One question?')]}),'validation_error',200,'validation'],
 ];
 const trials=[];
 for(const [send,outcome,httpStatus,stage] of checks){
  const result=await sample(MODELS[0],'private-key',{fetcher:async()=>{attempts++;return send()}});
  assert.equal(result.outcome,outcome);assert.equal(result.httpStatus,httpStatus);assert.equal(result.stage,stage);
  assert.equal(result.estimatedUsd,null);
  trials.push(result);
 }
 assert.equal(attempts,3);
 const [stats]=summary(trials);
 assert.equal(stats.successRate,0);
 assert.equal(stats.estimatesMissing,3);
 assert.equal(stats.timeouts,1);
});

test('atomic local ledger caps aggregate reservations even on repeated invocation',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-comparison-test-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 assert.throws(()=>reserveRounds(dir,4));
 assert.deepEqual(reserveRounds(dir,2),[1,2]);
 assert.deepEqual(reserveRounds(dir,2),[3]);
 assert.deepEqual(reserveRounds(dir,1),[]);
});

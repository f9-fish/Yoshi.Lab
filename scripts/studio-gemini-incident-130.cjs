'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {payload,getModel,parseApiKey}=require('./studio-gemini-comparison.cjs');
const {checkQuestions,PRACTICE_TYPES,OPEN_QA_PROMPT}=require('../studio-functions/studio-core.cjs');

const model='gemini-3.6-flash';
const alternatives=['gemini-3.8-flash','gemini-2.5-flash'];
const endpoint='https://generativelanguage.googleapis.com/v1beta/models/';
const statusLabels=new Set(['UNAVAILABLE','RESOURCE_EXHAUSTED','INVALID_ARGUMENT','UNAUTHENTICATED','PERMISSION_DENIED','NOT_FOUND','INTERNAL','DEADLINE_EXCEEDED']);

function requestBody(profile){
 if(profile==='minimal')return {
  contents:[{role:'user',parts:[{text:'Reply with the single English word OK.'}]}],
  generationConfig:{maxOutputTokens:128},
 };
 const body=payload();
 if(profile==='phase2'){
  const part=body.contents[0].parts[0];
  const lines=part.text.split('\n');
  lines[1]='Return ONLY a JSON object with property "questions", containing arrays named vocabulary.';
  lines[2]='Create exactly these counts: {"vocabulary":1}. Omit unrequested categories. Each item must be EXACTLY {question:string,answer:string,translation:string}. No markdown.';
  lines[7]=OPEN_QA_PROMPT;
  part.text=lines.join('\n');
 }
 return body;
}

async function probe(target,key,profile,{fetcher=fetch,signal=AbortSignal.timeout(55000),now=()=>performance.now()}={}){
 const start=now(), elapsed=()=>Math.round(now()-start);
 const result={model:target,profile,httpStatus:null,headersMs:null,stage:'headers'};
 try{
  const response=await fetcher(endpoint+target+':generateContent',{
   method:'POST',redirect:'error',signal,
   headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify(requestBody(profile)),
  });
  result.httpStatus=response.status;
  result.headersMs=elapsed();
  result.stage='body';
  const data=await response.json();
  if(!response.ok){
   if(statusLabels.has(data?.error?.status))result.providerStatus=data.error.status;
   result.outcome='http_error';
   return result;
  }
  result.stage='validation';
  const reply=data.candidates?.[0]?.content?.parts?.filter(part=>part.thought!==true).map(part=>part.text||'').join('').trim();
  if(profile==='minimal'){
   result.outcome=/^OK[.!]?$/i.test(reply||'')?'success':'unexpected_reply';
   return result;
  }
  const questions=checkQuestions(JSON.parse(reply)?.questions,{
   allowEmpty:profile==='phase2',generationTypes:profile==='phase2'?['vocabulary']:PRACTICE_TYPES,
  });
  result.counts=Object.fromEntries(Object.entries(questions).map(([type,items])=>[type,items.length]));
  result.outcome=Object.entries(result.counts).every(([type,n])=>
   n===(profile==='phase2'?Number(type==='vocabulary'):PRACTICE_TYPES.includes(type)?2:0))?'success':'count_mismatch';
 }catch(error){
  result.outcome=signal.aborted||['AbortError','TimeoutError'].includes(error.name)?'timeout':
   result.httpStatus>=400?'http_error':result.stage==='validation'||error instanceof SyntaxError?'invalid_response':'transport_error';
 }finally{result.elapsedMs=elapsed();}
 return result;
}

async function diagnose(key,{metadataOnly,report,lookup=getModel,send=probe,reserve}){
 const metadata=await Promise.all([model,...alternatives].map(target=>lookup(target,key)));
 report({stage:'model-metadata',models:metadata});
 if(metadataOnly)return;
 const tests=[];
 if(metadata[0].generateContent){
  tests.push([model,'minimal']);
  if(metadata[0].outputTokenLimit>=8192)tests.push([model,'legacy'],[model,'phase2']);
 }
 const alternative=metadata.slice(1).find(info=>info.generateContent);
 if(alternative)tests.push([alternative.model,'minimal']);
 if(!tests.length||!reserve()){
  report({stage:'skipped',reason:tests.length?'already_reserved':'no_supported_model'});
  return;
 }
 for(const [target,profile] of tests){
  const result=await send(target,key,profile);
  report(result);
  if([401,403,429].includes(result.httpStatus))break;
 }
}

function reserveOnce(file){
 try{fs.writeFileSync(file,'reserved\n',{flag:'wx',mode:0o600});return true;}
 catch(error){if(error.code==='EEXIST')return false;throw error;}
}

if(require.main===module){
 (async()=>{
  const mode=process.argv.slice(2).join(' ');
  if(!['models','probe --approved'].includes(mode)||process.stdin.isTTY)throw Error();
  const key=parseApiKey(fs.readFileSync(0,'utf8'));
  await diagnose(key,{
   metadataOnly:mode==='models',report:result=>console.log(JSON.stringify(result)),
   reserve:()=>reserveOnce(path.join(os.homedir(),'.yoshilab-gemini-incident-130')),
  });
 })().catch(()=>{
  console.error('診断を完了できません。models または probe --approved を指定し、診断用キーを標準入力に渡してください。');
  process.exitCode=1;
 });
}
module.exports={requestBody,probe,diagnose,reserveOnce};

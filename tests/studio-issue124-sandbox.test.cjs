'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {run,sandboxId,publicationMock}=require('../scripts/studio-issue124-sandbox.cjs');
const sheet='synthetic-test-spreadsheet-12345';
const liveSheet='current-production-spreadsheet';
const editorToken='editor-fixture';

test('sandbox refuses known and configured production IDs before contacting an API',async()=>{
 for(const target of [liveSheet,'1DKj_xwaCfnebXQYtpkGu1GT1SizB0HnEKfXyu5Y_ic8','short']){
  await assert.rejects(run({sheet:target,liveSheet,fetcher:()=>assert.fail('network called')}),/sandbox-target/);
 }
 assert.equal(sandboxId(sheet,liveSheet),sheet);
});

test('sandbox requires the editor to see the explicit marker before any write',async()=>{
 const paths=[];
 await assert.rejects(run({sheet,liveSheet,editorToken,fetcher:async(url,options)=>{
  paths.push(url);
  assert.equal(options.headers.Authorization,'Bearer '+editorToken);
  assert.equal(options.method,undefined);
  return Response.json(paths.length===1?{sheets:[{properties:{title:'sandbox',sheetId:0}}]}:{values:[['other']]});
 }}),/sandbox marker/);
 assert.equal(paths.length,2);
 assert.ok(paths.every(url=>url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/'+sheet)));
});

test('the publication adapter is local and enforces the expected file SHA',async()=>{
 const adapter=publicationMock();
 const file=new URL('https://api.github.com/repos/f9-fish/Yoshi.Lab/contents/studio-content.json');
 const before=await (await adapter.fetch(file,{method:'GET'})).json();
 const entries=[{subject:'英C',questions:{vocabulary:[{studioQuestionId:'fixture'}]}}];
 const body=JSON.stringify({message:'publish fixture',sha:before.sha,content:Buffer.from(JSON.stringify(entries)).toString('base64')});
 assert.equal((await adapter.fetch(file,{method:'PUT',body})).status,200);
 assert.deepEqual(adapter.entries(),entries);
 assert.equal((await adapter.fetch(file,{method:'PUT',body})).status,409);
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {audit}=require('../scripts/studio-sheet-protection-audit.cjs');
test('two read-only Google responses establish owner inclusion without printing identities',async()=>{
 const sheet='dummy-test-spreadsheet-098765',writer='writer@example-project.iam.gserviceaccount.com';
 const owner='owner@example.org';
 let requests=0;
 const result=await audit({sheet,tab:'42',writer,token:'fixture',fetcher:async(url,options)=>{
  requests++;
  assert.equal(options.method,'GET');
  if(url.includes('/drive/'))return Response.json({id:sheet,owners:[{emailAddress:owner}]});
  return Response.json({sheets:[{properties:{sheetId:42},protectedRanges:[{
   range:{sheetId:42,startRowIndex:0},editors:{users:[writer,owner]},requestingUserCanEdit:true,
  }]}]});
 }});
 assert.equal(requests,2);
 assert.equal(result.protections[0].ownerListed,true);
 assert.equal(result.protections[0].otherUserCount,0);
 assert.doesNotMatch(JSON.stringify(result),/owner@example|fixture|spreadsheet-098765/);
});

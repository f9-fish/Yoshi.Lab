'use strict';
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const source=readFileSync(require('node:path').join(__dirname,'../apps-script/studio-manual/Code.gs'),'utf8');

test('sheet menu publishes only after confirmation, using the same selected row and SHA',()=>{
 for(const accepted of [false,true]){
  const calls=[];
  const ui={ButtonSet:{OK_CANCEL:0},Button:{OK:1},alert:()=>accepted?1:0};
  const sheet={getSheetId:()=>42,getActiveRange:()=>({getNumRows:()=>1,getColumn:()=>21,getLastColumn:()=>24,getRow:()=>7})};
  const context=vm.createContext({
   SpreadsheetApp:{getUi:()=>ui,getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet})},
   ScriptApp:{getIdentityToken:()=> 'fixture-token'},
   UrlFetchApp:{fetch(url,options){
    assert.equal(options.headers.Authorization,'Bearer fixture-token');
    assert.equal(options.followRedirects,false);
    const action=url.split('/').at(-1);
    calls.push([action,JSON.parse(options.payload)]);
    return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({fingerprint:'fixture-fingerprint',sha:'fixture-sha'})};
   }},
  });
  vm.runInContext(source+'\npublishStudioManual();',context);
  const selection={spreadsheetId:'fixture-sheet',sheetId:42,rowNumber:7};
  assert.deepEqual(calls,[
   ['inspect',selection],
   ['preview',{...selection,fingerprint:'fixture-fingerprint'}],
   ...(accepted?[['publish',{...selection,fingerprint:'fixture-fingerprint',expectedSha:'fixture-sha'}]]:[]),
  ]);
 }
});

test('a multi-row G:J selection goes through inline preview and one confirmed publication',()=>{
 const calls=[];
 const ui={ButtonSet:{OK_CANCEL:0},Button:{OK:1},alert:()=>1};
 const sheet={getSheetId:()=>42,getActiveRange:()=>({getNumRows:()=>2,getColumn:()=>7,getLastColumn:()=>10,getRow:()=>12})};
 const context=vm.createContext({
  SpreadsheetApp:{getUi:()=>ui,getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet})},
  ScriptApp:{getIdentityToken:()=> 'fixture-token'},
  UrlFetchApp:{fetch(url,options){
   calls.push([url.split('/').at(-1),JSON.parse(options.payload)]);
   return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({
    fingerprint:'fixture',sha:'fixture-sha',items:[{question:'one'},{question:'two'}],commit:'mock',
   })};
  }},
 });
 vm.runInContext(source+'\npublishStudioManual();',context);
 assert.deepEqual(calls.map(([action])=>action),['inline-inspect','inline-preview','inline-publish']);
 assert.ok(calls.every(([,body])=>body.rowCount===2&&body.rowNumber===12));
 assert.equal(calls[2][1].expectedSha,'fixture-sha');
});

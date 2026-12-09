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
   SpreadsheetApp:{getUi:()=>ui,getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet,getActiveRangeList:()=>null})},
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
  SpreadsheetApp:{getUi:()=>ui,getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet,getActiveRangeList:()=>null})},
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

test('whole rows reach inline import, approval and publication with the original row span',()=>{
 for(const count of [1,4]){
  for(const [functionName,action] of [['importStudioManual','import'],['approveStudioManual','approve'],['publishStudioManual','publish']]){
   const calls=[];
   const ui={ButtonSet:{OK_CANCEL:0},Button:{OK:1},alert:()=>1};
   const active={getNumRows:()=>count,getColumn:()=>1,getLastColumn:()=>32,getRow:()=>12};
   const sheet={getSheetId:()=>42,getMaxColumns:()=>32,getActiveRange:()=>active};
   const context=vm.createContext({
    SpreadsheetApp:{getUi:()=>ui,getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet,
     getActiveRangeList:()=>({getRanges:()=>[active]})})},
    ScriptApp:{getIdentityToken:()=> 'fixture-token'},
    UrlFetchApp:{fetch(url,options){
     calls.push([url.split('/').at(-1),JSON.parse(options.payload)]);
     return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({
      fingerprint:'fixture',sha:'fixture-sha',items:[{question:'example'}],
     })};
    }},
   });
   vm.runInContext(source+'\n'+functionName+'();',context);
   assert.deepEqual(calls.map(([name])=>name),['inline-inspect',...(action==='publish'?['inline-preview']:[]),'inline-'+action]);
   assert.ok(calls.every(([,body])=>body.rowCount===count&&body.rowNumber===12));
   assert.equal(calls.at(-1)[1].fingerprint,'fixture');
   if(action==='publish')assert.equal(calls.at(-1)[1].expectedSha,'fixture-sha');
  }
 }
});

test('partial-width, multiple legacy rows and noncontiguous selections stop before API access',()=>{
 for(const [first,last,count,areas] of [[1,31,1,1],[6,10,1,1],[21,24,2,1],[1,32,2,2]]){
  const alerts=[];
  const active={getNumRows:()=>count,getColumn:()=>first,getLastColumn:()=>last,getRow:()=>12};
  const sheet={getSheetId:()=>42,getMaxColumns:()=>32,getActiveRange:()=>active};
  const context=vm.createContext({
   SpreadsheetApp:{getUi:()=>({alert:message=>alerts.push(message)}),getActiveSpreadsheet:()=>({
    getId:()=> 'fixture-sheet',getActiveSheet:()=>sheet,getActiveRangeList:()=>({getRanges:()=>Array(areas).fill(active)}),
   })},
   ScriptApp:{getIdentityToken:()=>assert.fail('unexpected auth')},
  });
  vm.runInContext(source+'\nimportStudioManual();',context);
  assert.match(alerts[0],/選んでください/);
 }
});

test('direct publish makes one request for the active tab and shows only errors',()=>{
 for(const status of [200,400]){
  const calls=[],alerts=[];
  const context=vm.createContext({
   SpreadsheetApp:{getUi:()=>({alert:message=>alerts.push(message)}),
    getActiveSpreadsheet:()=>({getId:()=> 'fixture-sheet',getActiveSheet:()=>({getSheetId:()=>42})})},
   ScriptApp:{getIdentityToken:()=> 'fixture-token'},
   UrlFetchApp:{fetch(url,options){
    calls.push([url.split('/').at(-1),JSON.parse(options.payload)]);
    return {getResponseCode:()=>status,getContentText:()=>JSON.stringify({error:'G〜J 8行目：分類を確認してください'})};
   }},
  });
  vm.runInContext(source+'\npublishStudioDirect();',context);
  assert.deepEqual(calls,[['direct-publish',{spreadsheetId:'fixture-sheet',sheetId:42}]]);
  assert.deepEqual(alerts,status===200?[]:['G〜J 8行目：分類を確認してください']);
 }
});

test('Editor lists only the two current actions and retains the recovery handlers',()=>{
 const items=[];
 let added=0;
 const menu={addItem(label,handler){items.push([label,handler]);return this;},addToUi(){added++;}};
 const context=vm.createContext({SpreadsheetApp:{getUi:()=>({createAddonMenu:()=>menu})}});
 vm.runInContext(source+'\nonOpen();',context);
 assert.deepEqual(items,[['手動問題を直接公開','publishStudioDirect'],['問題の追記位置を確認','prepareStudioInline']]);
 assert.equal(added,1);
 for(const handler of ['prepareStudioManual','importStudioManual','approveStudioManual','publishStudioManual',
  'showStudioManualAudience','checkStudioManualOwner'])assert.equal(typeof context[handler],'function');
});

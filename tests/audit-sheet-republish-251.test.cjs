'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {audit,repair,repairPayload}=require('../scripts/audit-sheet-republish-251.cjs');
const {HEADER,prepareBatch,numericId}=require('../studio-functions/question-master.cjs');

function fixture(){
 const batchId='12345678-1234-4234-8234-123456789abc';
 const slot={subject:'英C',lesson:'8',part:'4',source:'Text',count:1,batchId};
 const vocabulary={question:'visit',answer:'訪れる',translation:'動詞'};
 const discussion={question:'Why did she come?',answer:'She came to learn.',translation:'なぜ来ましたか。',shortAnswer:'To learn.'};
 const batch=prepareBatch({...slot,questions:{vocabulary:[vocabulary],cloze:[],qa:[],trueFalse:[],discussion:[discussion]}},'teacher','date');
 const [word,open]=batch.rows;
 for(const row of batch.rows){
  row[10]='公開済';row[16]='studio-content.json';row[17]='a'.repeat(40);
 }
 word[2]=batchId+':inline:direct:fixture';
 word[6]='単語';
 const content=[{subject:'英C',id:'8',name:'4',questions:{
  vocabulary:[{...vocabulary,studioQuestionId:word[2]}],discussion:[{...discussion,studioQuestionId:open[2]}],
 }}];
 const sheetId=numericId(batchId);
 const evidence={sheetId,ids:[word[2]],values:[HEADER,word,structuredClone(open),batch.sourceRow]};
 open[9]='教師が修正した訳';
 const tab={sheetId,title:'改名されたタブ',values:[HEADER,open,batch.sourceRow,Array(7).fill('').concat('手入力下書き')]};
 return {tab,evidence,content};
}

test('read-only audit distinguishes missing, duplicated, wrong type, status and destination',()=>{
 const {content,tab,evidence}=fixture();
 assert.deepEqual(audit(content,[tab])[0].issues.map(issue=>issue.reason),['missing']);
 const broken=structuredClone(tab);
 const row=broken.values[1];
 row[6]='単語';row[10]='要確認';row[16]='失効';
 broken.values.splice(2,0,[...row]);
 const [report]=audit(content,[broken]);
 assert.deepEqual(report.issues.map(issue=>issue.reason),['duplicate','missing','type','status','destination','table-format']);
 assert.equal(report.issues[0].rowNumber,3);
 assert.deepEqual(audit(content,[])[0].issues.map(issue=>issue.reason),['missing-tab','missing','missing']);
 assert.equal(audit(content,[{sheetId:1,values:[['無関係']]},tab]).length,1);
 assert.equal(evidence.values[2][9],'なぜ来ましたか。');
});

test('repair requires exact historical provenance and writes only new rows and version cells',()=>{
 const {content,tab,evidence}=fixture();
 const copy=structuredClone(tab);
 const plan=repair(content,tab,evidence);
 assert.equal(plan.insertAt,2);
 assert.equal(plan.restored[0][2],evidence.ids[0]);
 assert.equal(plan.restored[0][6],'単語');
 assert.deepEqual(tab,copy);
 const {requests}=repairPayload(tab,plan);
 assert.deepEqual(requests[2].insertRange.range,{sheetId:tab.sheetId,startRowIndex:2,endRowIndex:3,startColumnIndex:0,endColumnIndex:20});
 assert.deepEqual(requests[4].updateCells.start,{sheetId:tab.sheetId,rowIndex:1,columnIndex:18});
 const restored=structuredClone(tab);
 restored.values.splice(2,0,...plan.restored);
 restored.values[1][18]='2';
 assert.equal(restored.values[1][9],'教師が修正した訳');
 assert.equal(restored.values.at(-1)[7],'手入力下書き');
 assert.equal(repairPayload(restored,repair(content,restored,evidence)),null);
 const stale=structuredClone(evidence);
 stale.values[1][8]='別の訳';
 assert.throws(()=>repair(content,tab,stale),/照合できません/);
 tab.values[1][16]='pending:1:none';
 assert.throws(()=>repair(content,tab,evidence),/公開保留/);
});

test('approved repair rechecks live data, verifies the result and never reapplies the same receipt',async()=>{
 const {applyRepair,repairReceipt,digest}=require('../scripts/audit-sheet-republish-251.cjs');
 const {content,tab,evidence}=fixture();
 const published={sha:'b'.repeat(40),content};
 const approved=repairReceipt(tab,evidence,published);
 const approval=digest(approved);
 const input={tab,evidence,published,approved,approval};
 let writes=0,live=structuredClone(tab);
 const io={readPublished:async()=>published,readTab:async()=>structuredClone(live),write:async()=>{
  writes++;
  live.values.splice(2,0,...approved.plan.restored);
  live.values[1][18]='2';
 }};
 await assert.rejects(applyRepair({...input,approval:'x'},io),/承認SHA/);
 live.values[1][9]='プレビュー後に入った変更';
 await assert.rejects(applyRepair(input,io),/承認後に.*変更/);
 assert.equal(writes,0);
 live=structuredClone(tab);
 assert.deepEqual(await applyRepair(input,io),{restored:1,sheetWrites:true,verified:true});
 assert.deepEqual(await applyRepair({...input,tab:live},io),{alreadyRestored:true,sheetWrites:false});
 assert.equal(writes,1);
});

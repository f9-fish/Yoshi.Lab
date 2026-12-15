const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {read,context}=require('./helpers/app-harness.cjs');

test('new rooms are untimed across Q&A, True or False, vocabulary and text',async()=>{
 const pair=read('pair.html');
 const start=pair.indexOf('async function qaPartRequest(');
 const code=pair.slice(start,pair.indexOf("$('join').onclick",start));
 const entry={subject:'英C',id:'8',name:'2',count:1,version:'fixture',text:[['one','一']],questions:[{}]};
 const rows=[];
 const selection={subject:'英C',lesson:'8',part:'2',questionOrder:'random'};
 const sandbox=context({
  selection,YoshiPracticeParts:require('../practice-parts.js'),pairCards:()=>entry.text,availableParts:()=>[entry],busy:false,uid:'host',side:'',db:{},app:{},auth:{},browserSessionPersistence:{},
  ref:(_,path)=>path,set:async(path,row)=>rows.push(row),watch(){},
  err:error=>{throw error;},currentEntry:()=>entry,qaEntries:()=>[entry],qaWatch(){},setPersistence:async()=>{},
  blank:()=>true,vocabCards:()=>entry.text,YoshiPairReadingTF:{cards:()=>entry.text},
  window:{YoshiPairQAConfig:{backend:'spark'},YoshiPairQA:{call:async(_,row)=>rows.push(row)}},
 });
 vm.runInContext(code.replace(/function watch\(c\)\{[^\n]*\}\n/,''),sandbox);
 for(const mode of ['textQA','textTF','vocabChoice','vocabTyping','cloze','clozeTyping','normal']){
  selection.mode=mode;
  await vm.runInContext('createRoom(10)',sandbox);
 }
 assert.deepEqual(rows.map(row=>row.duration),[0,0,0,0,0,0,0]);
 assert.equal(rows[0].questionOrder,'random');
 assert.doesNotMatch(pair,/制限時間を選ぼう|createRoom\(seconds\)/);
});

test('solo practice has no countdown or automatic timeout while tracking study duration',()=>{
 const html=read('index.html');
 assert.doesNotMatch(html,/id="duration"|id="textClozeTimerStat"|時間切れ|function updateClock\(/);
 assert.match(html,/activeTimer.start\(\)/);
 assert.match(html,/saveSoloRecord\('text',[^\n]+activeTimer.stop\(\)/);
});

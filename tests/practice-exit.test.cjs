const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {read,context,accountHarness} = require('./helpers/app-harness.cjs');

function setup({canSave=true, save=async()=>{}}={}){
 const events = {}, fields = Array.from({length:3},()=>({}));
 const buttons = Object.fromEntries(['[data-save]','[data-stay]','[data-discard]','p'].map(key=>[key,{
  click(){if(!this.disabled)return this.onclick?.();},focus(){}
 }]));
 const dialog = {showModal(){this.open=true;},close(){this.open=false;},setAttribute(){},
  querySelector:key=>buttons[key],querySelectorAll:()=>fields};
 const history = {state:{yoshiScreen:'practice'},pushes:0,backCount:0,forwardCount:0,
  replaceState(state){this.state=state;},pushState(state){this.state=state;this.pushes++;},
  back(){this.backCount++;},forward(){this.forwardCount++;}};
 const window = {addEventListener:(name,fn)=>{events[name]=fn;}};
 const document = {addEventListener:(name,fn)=>{events[name]=fn;},createElement:()=>dialog,body:{append(){}}};
 vm.runInContext(read('practice-exit.js'),context({window,document,history,crypto:{randomUUID:()=> 'test-session'}}));
 let active=true;
 const guard = window.YoshiPracticeExit.register({
  snapshot:()=>active?{total:4,right:3,xp:canSave?21:0,canSave,note:canSave?'':'途中保存の対象外'}:null,
  save:async result=>{await save(result);active=false;},discard:()=>{active=false;}
 });
 function pop(state){history.state=state;events.popstate({state,stopImmediatePropagation(){}});}
 return {guard,dialog,history,buttons,fields,pop,events};
}

test('browser Back can be cancelled repeatedly without adding history entries',()=>{
 const h=setup();
 h.guard.arm();
 const {history,buttons,pop}=h;
 const guardState=history.state,base={...guardState,yoshiPracticeExit:null};
 for(let i=0;i<3;i++){
  pop(base);
  assert.equal(h.dialog.open,true);
  h.guard.arm(); // A dialog click must not add a history entry while Back is pending.
  buttons['[data-stay]'].click();
  assert.equal(h.dialog.open,false);
  pop(guardState);
 }
 assert.equal(history.pushes,1);
 assert.equal(history.forwardCount,3);
 pop(base);
 buttons['[data-discard]'].click();
 assert.equal(history.backCount,1);
 const event={preventDefault(){assert.fail('discarded attempt still protected');}};
 h.events.beforeunload(event);
});

test('save failure holds the destination, retry succeeds once despite a double tap',async()=>{
 let attempts=0,finish,leaves=0;
 const h=setup({save:async result=>{
  assert.equal(result.right,3);
  if(++attempts===1)throw Error('offline');
  await new Promise(resolve=>{finish=resolve;});
 }});
 h.guard.request(()=>{leaves++;});
 assert.deepEqual(h.fields.map(f=>f.textContent),['4問','3問','21 XP']);
 const save=h.buttons['[data-save]'];
 await save.click();
 assert.equal(leaves,0);
 assert.match(h.buttons.p.textContent,/再試行/);
 const retry=save.click();
 save.click();
 assert.equal(attempts,2);
 assert.equal(leaves,0);
 finish();
 await retry;
 assert.equal(leaves,1);
});

test('a non-saving mode exposes the reason, zero XP and an explicit discard',()=>{
 const h=setup({canSave:false});
 let leaves=0;
 h.guard.request(()=>{leaves++;});
 assert.equal(h.buttons['[data-save]'].disabled,true);
 assert.match(h.buttons.p.textContent,/対象外/);
 assert.equal(h.fields[2].textContent,'0 XP');
 h.buttons['[data-discard]'].click();
 assert.equal(leaves,1);
});

test('the same partial solo set is committed once and another account cannot claim it',async()=>{
 const h=accountHarness();
 const row={subject:'英C',lesson:'8',part:'2',mode:'vocab',xpMode:'vocab',right:3,total:4,xpPolicyV2:true,
  repeatPolicyV2:true,completedSet:false,bestStreak:2,durationSeconds:40};
 const opts={sessionId:'aabbccdd-0000-4000-8000-001122334455',ordinary:true,expectedUid:h.uid};
 await Promise.all([h.api.save(row,opts),h.api.save(row,opts)]);
 assert.equal((await h.api.records()).length,1);
 assert.equal((await h.api.syncXP()).totalXP,3);
 await assert.rejects(h.api.save(row,{...opts,expectedUid:'other-account'}),/開始時/);
 await assert.rejects(h.api.save({...row,right:4},opts),/異なる記録/);
 assert.equal((await h.api.records()).length,1);
});

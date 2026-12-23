const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=fs.readFileSync(path.join(__dirname,'../practice-setup.js'),'utf8');
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));

class Node {
 constructor(){this.dataset={};this.children=[];this.hidden=false;this.disabled=false;this.attrs={};}
 get nextSibling(){return this.parentNode?.children[this.parentNode.children.indexOf(this)+1]||null;}
 get firstElementChild(){return this.children[0];}
 remove(){if(this.parentNode){const p=this.parentNode;p.children.splice(p.children.indexOf(this),1);this.parentNode=null;}}
 insertBefore(node,next){node.remove();this.children.splice(next?this.children.indexOf(next):this.children.length,0,node);node.parentNode=this;}
 append(node){this.insertBefore(node,null);}
 prepend(node){this.insertBefore(node,this.children[0]);}
 setAttribute(k,v){this.attrs[k]=v;}
 click(){if(!this.disabled)this.onclick?.();}
}
function harness(){
 const window={scrollTo(){}};
 let buttons,orders,slots;
 const document={createElement(){
  const wrapper=new Node();
  Object.defineProperty(wrapper,'innerHTML',{set(markup){
   assert.match(markup,/id="practiceSetup"/);
   const setup=new Node();
   slots=Object.fromEntries(['.cloze-setup-eyebrow','#practiceSetupTitle span','#practiceSetupTitle em','#practiceSetupLesson','#practiceSetupBack','.practice-setup-order-fields','#practiceSetupStart','.practice-setup-start','.practice-setup-status','.practice-setup-extra'].map(k=>[k,new Node()]));
   for(const node of Object.values(slots))setup.append(node);
   buttons=['alpine','forest','city','sunset','random'].map(v=>Object.assign(new Node(),{dataset:{clozeThemeChoice:v}}));
   orders=['ordered','random'].map(v=>Object.assign(new Node(),{dataset:{clozeOrder:v}}));
   setup.querySelector=k=>slots[k];
   setup.querySelectorAll=k=>k==='[data-cloze-order]'?orders:buttons;
   wrapper.append(setup);
  }});
  return wrapper;
 }};
 vm.runInNewContext(source,{window,document,Math:Object.assign(Object.create(Math),{random:()=>.99})});
 return {api:window.YoshiPracticeSetup,btn:i=>buttons[i],order:i=>orders[i],slot:k=>slots[k]};
}
const options={eyebrow:'本文並べ替え',title:'TEXT',accent:'REORDER',subtitle:'Lesson 8',backLabel:'戻る'};
test('selecting order and background does not start; start retains selected background; leaving clears attributes',()=>{
 const h=harness(),root=new Node();let starts=[],backs=0;
 h.api.open(root,{...options,onStart:r=>{starts.push(r);h.api.begin(root);},onBack:()=>backs++});
 assert.equal(root.dataset.practiceStage,'setup');assert.equal(root.dataset.practiceTheme,'forest');
 h.slot('#practiceSetupBack').click();assert.equal(backs,1);
 h.order(1).click();h.btn(4).click();
 assert.equal(h.order(1).attrs['aria-pressed'],'true');assert.equal(h.order(0).attrs['aria-pressed'],'false');
 assert.equal(root.dataset.practiceTheme,'sunset');assert.deepEqual(starts,[]);
 h.slot('#practiceSetupStart').click();
 assert.deepEqual(starts,[true]);assert.equal(root.dataset.practiceStage,'session');assert.equal(root.dataset.practiceTheme,'sunset');assert.equal(root.children.length,0);
 h.api.clear(new Node());assert.equal(root.dataset.practiceStage,'session');
 h.api.clear(root);assert.equal(root.dataset.practiceStage,undefined);assert.equal(root.dataset.practiceTheme,undefined);
});
test('Eiken preserves real status, reload, auth and enabled start controls and restores them on reload/start/back',()=>{
 const h=harness(),ready=new Node(),quiz=new Node(),actions=new Node(),start=new Node(),reload=new Node(),back=new Node(),intro=new Node(),account=new Node(),status=new Node();
 ready.append(status);ready.append(actions);actions.append(start);actions.append(reload);actions.append(back);intro.append(account);
 let starts=0;start.disabled=true;start.onclick=()=>{starts++;h.api.begin(quiz);};
 const config={...options,order:false,startElement:start,statusElement:status,extraElements:[reload,account]};
 h.api.open(ready,config);
 assert.equal(h.slot('.practice-setup-order-fields').hidden,true);
 assert.equal(start.parentNode,h.slot('.practice-setup-start'));
 start.click();assert.equal(starts,0);
 h.btn(2).click();h.api.open(ready,config);
 assert.equal(ready.dataset.practiceTheme,'city');assert.equal(h.btn(2).attrs['aria-pressed'],'true');
 start.disabled=false;start.click();assert.equal(starts,1);
 assert.equal(quiz.dataset.practiceTheme,'city');assert.equal(quiz.dataset.practiceStage,'session');
 assert.deepEqual(ready.children,[status,actions]);assert.deepEqual(actions.children,[start,reload,back]);assert.deepEqual(intro.children,[account]);
 h.api.clear();h.api.open(ready,config);h.api.clear();
 assert.deepEqual(actions.children,[start,reload,back]);assert.equal(quiz.dataset.practiceTheme,undefined);
});
function modeHarness(){
 const nodes={},get=id=>nodes[id]??={classList:{contains(){return false;}},scrollIntoView(){},click(){this.onclick?.();}};
 let opened=null,question=0,trackerArgs=null;
 const context=vm.createContext({
  $:get,show(){},window:{YoshiPracticeSetup:{open(root,opts){opened=opts;},begin(){}}},
  YoshiTextReorder:{questions:()=>[]},YoshiPracticeParts:{ALL:'全パート',order:(rows,random)=>random?[...rows].reverse():rows,tracker:(...args)=>(trackerArgs=args,{})},
  textReorderSession:null,logicSession:null,logicGroups:[],logicReviewMode:'ronpyoReview',logicQueue:[],logicIndex:0,selectedLessonId:'8',
  lessonLabel:id=>'Lesson '+id,partLabel:p=>p,normalizedPart:p=>p,
  newPracticeIdentity:()=>({identity:'fixture'}),offerAllPartsOrder(){},
  showTextReorderQuestion(){question++;},showLogicQuestion(){question++;},
  naturalCompare:(a,b)=>a.localeCompare(b),YoshiRonpyoPractice:{mixedQuestions:q=>q}
 });
 context.YoshiPracticeParts.collect=(parts,build)=>parts.flatMap(part=>build(part).map(item=>({part:part.name,item})));
 vm.runInContext(extract('function openTextReorder(group){','function showTextReorderQuestion(){')+extract('function openLogicLesson(id){','function finishLogicSession(){'),context);
 return {context,get,opened:()=>opened,questions:()=>question,tracker:()=>trackerArgs};
}
test('reorder single/all-Part sessions begin only on start and preserve XP mode and all-Part tracker',()=>{
 for(const part of ['1','全パート']){
  const h=modeHarness(),q=[{part:'1',model:'A'},{part:'2',model:'B'}];
  h.context.group={name:part,questions:q,requiredParts:['1','2']};
  vm.runInContext('openTextReorder(group)',h.context);
  assert.equal(h.context.textReorderSession,null);assert.equal(h.questions(),0);
  h.opened().onStart(true);h.opened().onStart(false);
  assert.equal(h.questions(),1);assert.equal(h.context.textReorderSession.xpMode,'textReorder');
  assert.equal(h.context.textReorderSession.questions[0].model,'B');
  if(part==='全パート')assert.equal(h.tracker()[0].join(','),'2,1');else assert.equal(h.tracker(),null);
 }
});
test('Logic session waits for start and uses existing mixed question queue and all-Part tracker',()=>{
 const h=modeHarness();
 h.context.logicGroups=[{subject:'論表',id:'18',name:'1',questions:[{question:{question:'q1',answer:'a1'}}]},{subject:'論表',id:'18',name:'2',questions:[{question:{question:'q2',answer:'a2'}}]}];
 vm.runInContext("openLogicLesson('18')",h.context);
 assert.equal(h.questions(),0);assert.equal(h.context.logicSession,null);
 h.opened().onStart(true);h.opened().onStart(false);
 assert.equal(h.questions(),1);assert.equal(h.context.logicQueue[0].question.question,'q2');
 assert.equal(h.context.logicSession.lesson,'18');assert.equal(h.tracker()[0].join(','),'2,1');
});

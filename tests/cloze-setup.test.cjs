const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'cloze-setup.css'),'utf8');
const extract=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));

function harness(){
 const elements={};
 const get=id=>elements[id]??=( {
  dataset:{},value:'',hidden:false,disabled:false,textContent:'',
  setAttribute(name,value){this[name]=value;},
  click(){if(!this.disabled)this.onclick?.();},
  appendChild(){},replaceChildren(){}
 });
 const orders=['ordered','random'].map(order=>({...get('order-'+order),dataset:{clozeOrder:order}}));
 const themes=['alpine','forest','city','sunset','random'].map(theme=>({...get('theme-'+theme),dataset:{clozeThemeChoice:theme}}));
 get('clozeSetup').querySelectorAll=selector=>selector==='[data-cloze-order]'?orders:themes;
 const context=vm.createContext({
  $:get,document:{querySelector:()=>get('settings-controls'),body:{classList:{add(){}}}},
  window:{scrollTo(){}},Math:Object.assign(Object.create(Math),{random:()=>0}),
  YoshiPracticeParts:{tracker:()=>({})},newPracticeIdentity:()=>({}),selectedStudyMode:'textTyping',
  subject:'英C',studioPractice:false,lessonHasPartPicker:true,lessonLabel:id=>'Lesson '+id,partLabel:name=>name,
  unit:null,terms:[],availableIndices:[],deck:[],seen:0,round:0,last:-1,
  running:false,paused:false,active:'A',stats:{},soloHistory:[],soloStreak:{},soloBestStreak:0,soloSaved:false,soloIdentity:null,
  activeTimer:{start(){context.starts++}},starts:0,soloAnsweredIndices:new Set(),
  clearStreakCelebration(){},display(){},
  show(id,yes){get(id).hidden=!yes;},
  reset(){context.running=false;},
  lockSettings(){},
  next(){vm.runInContext('shuffle()',context);context.first=context.deck.pop();},
  offerAllPartsOrder(){},
 });
 vm.runInContext(extract('function shuffle(){','function renderHighlightedParentheses'),context);
 vm.runInContext(extract('function start(){','function finish(){'),context);
 vm.runInContext(extract("const clozeThemes=",'function leaveUnit(){'),context);
 return {context,get,orders,themes,choose:(g)=>{context.g=g;vm.runInContext('chooseUnit(g)',context);}};
}
const group={id:'8',name:'1',cards:[['He (left).','去った。'],['I (walked) home.','歩いて帰った。']]};

test('single and all-Part typing wait for the start button, default to sheet order, and retain the selected theme',()=>{
 for(const all of [false,true]){
  const h=harness();
  h.choose(all?{...group,name:'全パート',parts:['1','2'],sourceCards:group.cards.map((card,i)=>({part:String(i+1),card}))}:group);
  assert.equal(h.context.starts,0);
  assert.equal(h.get('clozeSetup').hidden,false);
  assert.equal(h.get('practice').dataset.clozeStage,'setup');
  assert.equal(h.get('order').value,'ordered');
  assert.equal(h.get('practice').dataset.clozeTheme,'forest');
  h.themes[3].click();
  assert.equal(h.themes[3]['aria-pressed'],'true');
  assert.equal(h.themes[1]['aria-pressed'],'false');
  assert.equal(h.get('practice').dataset.clozeTheme,'sunset');
  h.get('clozeSetupStart').click();
  assert.equal(h.context.starts,1);
  assert.equal(h.context.first,0);
  assert.equal(h.get('clozeSetup').hidden,true);
  assert.equal(h.get('practice').dataset.clozeStage,'session');
  assert.equal(h.get('practice').dataset.clozeTheme,'sunset');
 }
});

test('random order uses existing shuffle and random background resolves to one of the existing themes',()=>{
 const h=harness();h.choose(group);
 h.orders[1].click();h.themes[4].click();
 assert.equal(h.get('order').value,'random');
 assert.equal(h.orders[0]['aria-pressed'],'false');
 assert.equal(h.orders[1]['aria-pressed'],'true');
 assert.equal(h.get('practice').dataset.clozeTheme,'alpine');
 h.get('clozeSetupStart').click();
 assert.equal(h.context.first,1);
 assert.equal(h.get('practice').dataset.clozeTheme,'alpine');
});

test('empty set cannot start and check mode removes all typing-specific theme state',()=>{
 const h=harness();h.choose({...group,cards:[]});
 assert.equal(h.get('clozeSetupStart').disabled,true);
 assert.equal(h.get('clozeSetupEmpty').hidden,false);
 h.get('clozeSetupStart').click();
 assert.equal(h.context.starts,0);
 h.context.selectedStudyMode='text';h.choose(group);
 assert.equal(h.get('clozeSetup').hidden,true);
 assert.equal(h.get('practice').dataset.clozeStage,undefined);
 assert.equal(h.get('practice').dataset.clozeTheme,undefined);
 assert.equal(h.get('soloSessionSettings').hidden,false);
});

test('all four thumbnails share exact existing assets and full-screen theme rules are scoped to visible practice',()=>{
 for(const name of ['alpine','forest','city','sunset']){
  assert.ok(fs.existsSync(path.join(root,'quick-english',name+'.webp')));
  assert.ok(css.includes('url("./quick-english/'+name+'.webp")'));
 }
 assert.match(css,/body:has\(#practice\[data-cloze-stage\]:not\(\.hidden\)\)::before/);
 assert.match(css,/#practice\[data-cloze-stage=setup\]>:not\(#clozeSetup\)/);
 assert.match(html,/controls:'#goHomeLink,#clozeSetupStart,#start/);
});

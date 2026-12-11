const test=require('node:test');
const assert=require('node:assert/strict');
const {segments,forAsker,create}=require('../pair-qa-reading.js');
const data=require('../pair-qa-reading-data.js');
const pair=require('../pair-studio-qa.js');

test('every curated question preserves the exact source, punctuation and contiguous speech offsets',()=>{
 for(const [question,annotation] of Object.entries(data)){
  const result=segments(question,data);
  assert.equal(result.length,annotation.length,question);
  assert.equal(result.map(row=>row.text).join(' '),question);
  for(const row of result){
   assert.equal(question.slice(row.start,row.end),row.text,question);
   assert.match(row.kana,/^[ァ-ヿ・ ]+$/u,question);
  }
 }
 // Reference cases for shorter prompts, names, and tight noun groups.
 const parts=text=>segments(text,data).map(row=>row.text);
 assert.deepEqual(parts('Where was Kazu Hiro born?'),['Where was Kazu Hiro born?']);
 assert.deepEqual(parts('Did Kazu get a chance to work on Men in Black in 1995?'),[
  'Did Kazu get a chance','to work on Men in Black','in 1995?'
 ]);
 for(const source of [
  require('../pair_text_qa.json').filter(row=>row.status==='公開').map(row=>row.question),
  pair.entries(require('../studio-content.json'),'both').flatMap(group=>group.rows.map(row=>row.question)),
  require('../pair-qa-simple.review.json').map(row=>row.question),
 ]) assert.ok(source.some(question=>segments(question,data).length>1));
 assert.ok(Object.keys(data).length>=98);
});

test('unreviewed edits and damaged annotations keep a whole question without guessing a reading',()=>{
 for(const question of ['Where is Dr. Newname?', 'Where was Kazu Hiro born?!']){
  assert.deepEqual(segments(question,data),[{text:question,kana:'',start:0,end:question.length}]);
 }
 assert.equal(segments('Can it fly?',{'Can it fly?':[['Can it','カン イット'],['go?','ゴウ']]})[0].kana,'');
});

const room={code:'012345',count:3,state:{started:true,index:0},guestJoined:true,asker:'A',side:'A',
 question:'Did Kazu win an Academy Award in 2018?'};
test('only the current asker in a live round can use the reading panel, including after reconnect and role rotation',()=>{
 assert.deepEqual(forAsker(room),forAsker({...room}));
 for(const partial of [{side:'B'},{guestJoined:false},{reveal:{}},{ended:true},{state:{started:false,index:0}},{state:{started:true,index:3}}]){
  assert.equal(forAsker({...room,...partial}),null);
 }
 assert.ok(forAsker({...room,asker:'B',side:'B'}));
});

function fixture(withVoice=true){
 const sounds=[],cancels=[];
 function node(){
  const classes=new Set();
  return {children:[],dataset:{},attributes:{},classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),
   toggle:(k,v)=>v?classes.add(k):classes.delete(k),contains:k=>classes.has(k)},append(...kids){this.children.push(...kids);},
   replaceChildren(){this.children=[];},setAttribute(key,value){this.attributes[key]=value;},
   addEventListener(_,cb){this.click=cb;}};
 }
 const question=node(),plain=node(),reading=node(),status=node(),buttons=[node(),node()];
 for(const [i,button] of buttons.entries())button.dataset={rate:i?'0.75':'1',label:i?'ゆっくり聞く':'お手本を聞く'};
 question.ownerDocument={createElement:node,createTextNode:text=>text};
 const controls={querySelectorAll:()=>buttons,querySelector:key=>({'[data-plain]':plain,'[data-reading]':reading,'[role=status]':status})[key]};
 const voice=withVoice?{getVoices:()=>[{lang:'ja-JP',localService:true},{lang:'en-GB',localService:true}],
  speak(speech){sounds.push(speech);},cancel(){cancels.push(true);}}:null;
 const controller=create({questionNode:question,controls,voice,Utterance:function(text){this.text=text;},data});
 const marks=()=>question.children.filter(n=>n.className==='pair-reading-chunk');
 return {plain,reading,status,buttons,sounds,cancels,controller,controls,marks,question};
}

test('normal and slow speech use the original text; word events highlight, silence never fakes alignment',()=>{
 const f=fixture();
 f.controller.set(forAsker(room));
 assert.equal(f.sounds.length,0);
 assert.equal(f.reading.attributes['aria-pressed'],'false');
 f.reading.click();
 assert.ok(f.marks()[0].children.some(n=>n.className==='pair-reading-kana'));
 f.reading.click();
 assert.equal(f.marks()[0].children.length,1);
 f.plain.click();
 assert.equal(f.question.children.some(n=>n.className==='pair-reading-slash'),false);
 f.plain.click();
 assert.equal(f.question.children.some(n=>n.className==='pair-reading-slash'),true);
 f.buttons[0].click();
 const first=f.sounds[0];
 assert.equal(first.text,room.question);
 assert.equal(first.lang,'en-GB');
 assert.equal(first.rate,1);
 assert.equal(f.marks().some(n=>n.classList.contains('is-speaking')),false);
 first.onboundary({name:'sentence',charIndex:0});
 assert.equal(f.marks().some(n=>n.classList.contains('is-speaking')),false);
 first.onboundary({name:'word',charIndex:room.question.indexOf('in 2018')});
 assert.ok(f.marks()[1].classList.contains('is-speaking'));
 assert.equal(f.controller.set(forAsker({...room})),true);
 assert.equal(f.cancels.length,0);
 f.buttons[1].click();
 assert.equal(f.sounds[1].rate,.75);
 first.onboundary({name:'word',charIndex:0});
 assert.equal(f.marks().some(n=>n.classList.contains('is-speaking')),false);
 f.buttons[1].click();
 assert.equal(f.cancels.length,2);
 assert.equal(f.buttons[1].textContent,'ゆっくり聞く');
 f.buttons[0].click();
 f.controller.set(forAsker({...room,state:{started:true,index:1}}));
 assert.equal(f.cancels.length,3);
 f.buttons[0].click();
 f.controller.set(forAsker({...room,side:'B'}));
 assert.equal(f.cancels.length,4);
 assert.equal(f.controls.hidden,true);
});

test('audio unavailable and errors preserve visible text and retry controls',()=>{
 const unavailable=fixture(false);
 unavailable.controller.set(forAsker(room));
 assert.equal(unavailable.controls.hidden,false);
 assert.ok(unavailable.buttons.every(button=>button.hidden));
 assert.match(unavailable.status.textContent,/利用できません/);
 assert.equal(unavailable.marks().length,2);
 const f=fixture();
 f.controller.set(forAsker(room));
 f.buttons[0].click();
 f.sounds[0].onerror();
 assert.match(f.status.textContent,/再生できません/);
 f.buttons[0].click();
 assert.equal(f.sounds.length,2);
});

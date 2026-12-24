const {test}=require('node:test');
const assert=require('node:assert/strict');
const {accountHarness,functionFromLine,NOW}=require('./helpers/app-harness.cjs');
require('../answer-variants.js');
require('../text-reorder.js');
const reorder=globalThis.YoshiTextReorder;

test('textbook cards remain one exercise each, including adjacent blanks and multiple sentences',()=>{
 const groups=require('../lessons.json').filter(group=>group.subject==='英C');
 for(const {cards} of groups)assert.equal(reorder.questions(cards).length,cards.length);
 const [q]=reorder.questions([["(I)(can't) use a self-driving car, I said. It is 3.5 km away.",'（自動運転車）']]);
 assert.equal(q.model,"I can't use a self-driving car, I said. It is 3.5 km away.");
 assert.equal(q.translation,'自動運転車');
 assert.deepEqual(q.words,["i","can't","use","a","self-driving","car","i","said","it","is","3.5","km","away"]);
 const tiles=reorder.shuffle(q.words,()=>.999);
 assert.equal(new Set(tiles.map(tile=>tile.id)).size,q.words.length);
 assert.equal(tiles.filter(tile=>tile.label==='i').length,2);
 assert.equal(reorder.matches(q,tiles),false);
 assert.equal(reorder.matches(q,tiles.sort((a,b)=>a.id-b.id)),true);
});

test('registered alternatives using the offered words are accepted without adding questions',()=>{
 const [q]=reorder.questions([['Yesterday I (met) Ken.\nI met Ken yesterday.\nI saw Ken yesterday.','昨日ケンに会った。']]);
 const tiles=words=>words.split(' ').map(label=>({label}));
 assert.equal(reorder.matches(q,tiles('i met ken yesterday')),true);
 assert.equal(reorder.matches(q,tiles('yesterday i met ken')),true);
 assert.equal(reorder.matches(q,tiles('i ken met yesterday')),false);
 assert.equal(reorder.matches(q,tiles('i met ken')),false);
});

test('reorder session saves once and awards 5 XP in live, weekly, teacher and season totals',async()=>{
 const id='01234567-0123-4123-8123-0123456789ab';
 const base={subject:'英C',lesson:'8',part:'2',mode:'text',xpMode:'textReorder',
  right:2,total:2,xpPolicyV2:true,repeatPolicyV1:true,completedSet:false};
 const h=accountHarness({records:Object.fromEntries(Array.from({length:4},(_,i)=>['old'+i,{...base,createdAt:NOW-10000+i}]))});
 await Promise.all([h.api.save(base,{sessionId:id}),h.api.save(base,{sessionId:id})]);
 assert.equal((await h.api.records()).length,5);
 await assert.rejects(h.api.save({...base,right:1},{sessionId:id}),/異なる記録/);
 assert.equal((await h.api.syncXP({textReorderSessionId:id})).earnedXP,0);
 const completeId=id.slice(0,-1)+'c';
 await h.api.save({...base,completedSet:true},{sessionId:completeId});
 const synced=await h.api.syncXP({textReorderSessionId:completeId});
 assert.equal(synced.earnedXP,10);
 assert.equal(synced.totalXP,50);
 assert.equal(synced.weeklyXP,50);
 assert.equal(synced.seasonXP,50);
 const rows=await h.api.records();
 assert.equal(functionFromLine('teacher.html','xpFromRecords')(rows),50);
 const history=functionFromLine('ranking.html','historicalSeasonXP',{recordXP:functionFromLine('ranking.html','recordXP')});
 assert.equal(history(rows,h.api.getSeason()),50);
});

test('Lesson 8 screenshot: both complete orders are accepted and the comma travels with its tile',()=>{
 const model='In his high school days, he watched many sci-fi movies.';
 const alternative='He watched many sci-fi movies in his high school days.';
 const [q]=reorder.questions([[model,'高校時代に、彼は多くのSF映画を見ました。']]);
 assert.equal(q.model,model);
 assert.equal(q.words.length,10);
 assert.deepEqual(q.labels,['in','his','high','school','days,','he','watched','many','sci-fi','movies']);
 const tiles=reorder.shuffle(q.words,()=>.9,q.labels);
 assert.equal(tiles.find(t=>t.word==='days').label,'days,');
 const pick=text=>text.split(' ').map(word=>tiles.find(tile=>tile.word===word));
 assert.equal(reorder.acceptedAnswer(q,pick('in his high school days he watched many sci-fi movies')),model);
 assert.equal(reorder.acceptedAnswer(q,pick('he watched many sci-fi movies in his high school days')),alternative);
 assert.equal(reorder.labels(alternative).at(-1),'days');
 for(const wrong of ['he many watched sci-fi movies in his high school days','in high his school days he watched many sci-fi movies','he watched many sci-fi movies his in high school days','he watched many sci-fi movies in his school days']){
  assert.equal(reorder.matches(q,wrong.split(' ').map(label=>({label}))),false,wrong);
 }
});

test('commas are attached to the preceding word, including a number, and never become separate tiles',()=>{
 const [q]=reorder.questions([['In 1991, about 1,200 people came, and we stayed.','例']]);
 assert.deepEqual(q.words,['in','1991','about','1,200','people','came','and','we','stayed']);
 assert.deepEqual(q.labels,['in','1991,','about','1,200','people','came,','and','we','stayed']);
 assert.deepEqual(reorder.labels('He said "yes", then he left.'),['he','said','yes,','then','he','left']);
 assert.deepEqual(reorder.labels('There were 1,200, not 200.'),['there','were','1,200,','not','200']);
 assert.equal(reorder.matches(q,q.labels.map(label=>({label}))),true);
});

test('reviewed time and modifier movements work, but no arbitrary rotations or synonyms are inferred',()=>{
 const fixtures=[
  ['Since childhood, Kazu has been full of curiosity and creativity.','Kazu has been full of curiosity and creativity since childhood.'],
  ['Kazu Hiro was born in Kyoto in 1969.','In 1969, Kazu Hiro was born in Kyoto.'],
  ['When you are pursuing your dream, you may lose confidence and want to give up.','You may lose confidence and want to give up when you are pursuing your dream.'],
  ['In 2012, he moved to the field of modern art.','He moved to the field of modern art in 2012.'],
 ];
 for(const [model,alt] of fixtures){
  const [q]=reorder.questions([[model,'例']]);
  assert.equal(reorder.acceptedAnswer(q,reorder.labels(alt).map(label=>({label}))),alt);
 }
 const [unknown]=reorder.questions([['In her high school days, she watched many sci-fi movies.','例']]);
 assert.equal(reorder.matches(unknown,reorder.labels('She watched many sci-fi movies in her high school days.').map(label=>({label}))),false);
 const [registered]=reorder.questions([['In her high school days, she watched many sci-fi movies.\nShe watched many sci-fi movies in her high school days.','例']]);
 assert.equal(reorder.acceptedAnswer(registered,reorder.labels('She watched many sci-fi movies in her high school days.').map(label=>({label}))),'She watched many sci-fi movies in her high school days.');
});

test('every reviewed alternative in the English catalog is a complete permutation of the offered words',()=>{
 const groups=require('../lessons.json').filter(group=>group.subject==='英C');
 let count=0;
 for(const group of groups){
  for(const q of reorder.questions(group.cards)){
   for(const answer of q.answers){
    const words=JSON.parse(answer);
    assert.deepEqual(words.slice().sort(),q.words.slice().sort());
    assert.equal(reorder.acceptedAnswer(q,words.map(label=>({label}))),q.answerTexts[answer]);
    if(q.answerTexts[answer]!==q.model)count++;
   }
  }
 }
 assert.ok(count > 0);
});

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

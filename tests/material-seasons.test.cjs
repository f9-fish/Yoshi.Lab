const test=require('node:test');
const assert=require('node:assert/strict');
const {dailyHarness,accountHarness,NOW}=require('./helpers/app-harness.cjs');
const {metadata,catalog,publish,published}=require('../studio-functions/material-lessons.js');
const {project}=require('../scripts/audit-material-seasons.cjs');
const settings={...require('../material-seasons.json'),current:2};
const next={...settings,current:3};
const group=(id,name='1',subject='論表')=>({subject,id,name,publishedAt:'2026-12-10T00:00:00Z',
 questions:{vocabulary:[{question:'test',answer:'テスト',translation:'例'}]}});
test('migration changes only verified metadata, never guesses and is idempotent',()=>{
 const legacy=[group('17'),group('19','分詞(3)'),group('8','1','英C'),group('99','不明')];
 const {result,changes,unclassified}=project(legacy);
 assert.equal(changes.length,3);
 assert.deepEqual(unclassified.map(x=>x.id),['99']);
 assert.deepEqual(result.map(g=>g.materialSeason),[2,2,2,undefined]);
 assert.deepEqual(result.map(g=>g.unitTitle),['分詞(1)','分詞(3)',undefined,undefined]);
 assert.deepEqual(result.map(({materialSeason,unitTitle,...g})=>g),legacy);
 assert.deepEqual(project(result).changes,[]);
 assert.deepEqual(metadata(next,legacy,group('99','2')),{});
 assert.equal(catalog(next,result)('論表','12 不定詞(1)').season,1);
});
test('first publication, new Part, replacement, withdrawal and rename retain season, IDs and XP',async()=>{
 for(const subject of ['英C','論表']){
  const entry=group('24','1',subject);
  const first=publish(settings,[],entry,'元の名前');
  const second=publish(next,first,group('24','2',subject));
  const renamed=publish(next,second,entry,'新しい単元名',second[0]);
  assert.deepEqual(renamed.map(g=>g.materialSeason),[2,2]);
  assert.deepEqual(renamed.map(g=>g.unitTitle),['新しい単元名','新しい単元名']);
  assert.deepEqual(renamed[1],{...first[0],unitTitle:'新しい単元名'});
  const record=g=>({subject,lesson:g.id,part:g.name,xpMode:'vocab',right:1,total:2,
    repeatPolicyV2:true,xpPolicyV2:true,completedSet:false});
  const records=Object.fromEntries([...Array(5)].map((_,i)=>[i,{...record(i===4?renamed[1]:first[0]),createdAt:NOW+i}]));
  assert.equal((await accountHarness({records}).api.syncXP()).totalXP,4);
  const marker={...first[0],questions:{},publishedAt:undefined,materialOnly:true};
  assert.ok(!published(marker));
  assert.deepEqual(publish(next,[marker],entry),first);
  assert.equal(metadata(next,second,group('25','1',subject)).materialSeason,3);
  assert.throws(()=>metadata(next,[...second,{...entry,materialSeason:3}],entry),/一致しません/);
  assert.throws(()=>metadata(next,second,entry,'<script>'),/単元名/);
 }
});
test('Daily season switch uses only published eligible Studio material, including cloze',async()=>{
 const fresh={...group('22','1','英C'),materialSeason:3,questions:{
  vocabulary:['apple','pear','grape','melon','peach','orange'].map(question=>({question,answer:question+'の訳',translation:'果物'})),
  cloze:['jump','eat','swim','sleep'].map(verb=>({question:'I ('+verb+').',answer:'訳',translation:'説明'}))
 }};
 const invalid={...group('23','1','英C'),materialSeason:3};
 const data=[fresh,{...invalid,publishedAt:undefined},{...invalid,status:'下書き'},{...invalid,id:'24',materialSeason:2}];
 const h=dailyHarness({useProductionDailyCatalog:true,dailySources:{'material-seasons.json':next,'studio-content.json':data}});
 await h.ready();
 assert.match(h.elements.get('status').textContent,/SEASON 3/);
 assert.equal(h.evaluate('words.length'),6);
 assert.equal(h.evaluate('sentences.length'),4);
 assert.equal(h.evaluate('[...words,...sentences].every(q=>q.sourceGroup==="22")'),true);
 assert.equal(h.evaluate('YoshiLessonSeasons.partsInSeason("英C",3,"8","2")'),false);
 await h.evaluate('start()');
 assert.equal(h.evaluate('deck.length'),10);
});
test('no season policy disables Daily without consuming an attempt',async()=>{
 const h=dailyHarness({useProductionDailyCatalog:true,dailySources:{'material-seasons.json':{}}});
 await h.ready();
 assert.equal(h.elements.get('start').disabled,true);
 await h.evaluate('start()');
 assert.equal((await h.api.records()).length,0);
});

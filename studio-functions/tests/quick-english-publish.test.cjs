// In-memory Sheets/GitHub only; no production calls.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {HEADER,parseRows,publish}=require('../quick-english-publish.cjs');
const existing=require('../../quick-english/phrases.json');
const rows=existing.map(p=>[p.id,p.category,p.en,p.ja,p.note,p.similar||'',p.audio.lang]);
const book=()=>[HEADER.slice(),...structuredClone(rows)];
const sha='a'.repeat(40);
function fixture(input=book(),second=input){
 let reads=0,writes=[],quota=0;
 const deps={
  readRows:async()=>++reads===1?input:second,
  gh:async(method,body,path)=>{
   if(method==='GET'){assert.equal(path,'/contents/quick-english/phrases.json?ref=main');return {sha,type:'file',encoding:'base64',content:Buffer.from(JSON.stringify(existing)).toString('base64')}}
   assert.equal(path,'/contents/quick-english/phrases.json');writes.push(body);return {commit:{sha:'mock'}};
  },quota:async()=>{quota++}
 };
 return {deps,writes,get quota(){return quota}};
}
test('all 300 shipped phrases round-trip with stable IDs; blank rows do not publish',async()=>{
 const input=book();input.push([],['','','','','','','']);
 assert.deepEqual(parseRows(input),existing);
 const f=fixture(input);assert.deepEqual(await publish(f.deps),{published:0,unchanged:true});
 assert.equal(f.writes.length,0);assert.equal(f.quota,0);
});
test('edits, append and reorder publish only the phrase JSON with existing SHA',async()=>{
 const input=book();input[1][3]='本気？';
 input.push(['qe-daily-999','daily','I am almost there.','もうすぐ着くよ。','待ち合わせに。']);
 [input[2],input[3]]=[input[3],input[2]];
 const f=fixture(input);assert.equal((await publish(f.deps)).published,301);
 const body=f.writes[0];assert.equal(body.sha,sha);assert.equal(body.branch,'main');
 const updated=JSON.parse(Buffer.from(body.content,'base64'));
 assert.equal(updated[0].id,existing[0].id);assert.equal(updated[0].ja,'本気？');
 assert.equal(updated.at(-1).audio.lang,'en-US');assert.equal(f.quota,1);
});
test('incomplete, duplicate, formula, invalid categories, IDs and audio stop every write',async()=>{
 for(const row of [
  ['','daily','See ya.','またね','別れ際'],
  ['qe-daily-999','bad','See ya.','またね','別れ際'],
  ['qe-daily-999','daily','=IMPORTDATA("x")','またね','別れ際'],
  ['qe-daily-999','daily','See ya.','','別れ際'],
  ['qe-daily-999','daily','See ya.','またね',''],
  ['qe-daily-999','daily','See ya.','またね','別れ際','','ja-JP'],
  ['qe-daily-999','daily',existing[0].en,'またね','別れ際'],
  [existing[0].id,'daily','See ya.','またね','別れ際'],
 ]){
  const input=book();input.push(row);const f=fixture(input);
  await assert.rejects(publish(f.deps),{status:400});assert.equal(f.writes.length,0);assert.equal(f.quota,0);
 }
});
test('accidental deletion or concurrent sheet change stops publication',async()=>{
 const removed=book();removed.pop();const f=fixture(removed);
 await assert.rejects(publish(f.deps),{status:409});assert.equal(f.writes.length,0);
 const input=book();input[1][3]='変更';const other=structuredClone(input);other[1][3]='別の変更';
 const g=fixture(input,other);await assert.rejects(publish(g.deps),{status:409});assert.equal(g.writes.length,0);assert.equal(g.quota,0);
});
test('quota denial or GitHub SHA conflict never reports publication success',async()=>{
 const input=book();input[1][3]='変更';const f=fixture(input);
 f.deps.quota=async()=>{throw Object.assign(Error('quota'),{status:429})};
 await assert.rejects(publish(f.deps),{status:429});assert.equal(f.writes.length,0);
 const g=fixture(input),gh=g.deps.gh;g.deps.gh=async(method,...args)=>{
  if(method==='PUT')throw Object.assign(Error('conflict'),{status:409});return gh(method,...args);
 };
 await assert.rejects(publish(g.deps),{status:409});
});

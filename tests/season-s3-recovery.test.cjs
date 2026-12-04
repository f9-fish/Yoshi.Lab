'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepare,applyRecovery}=require('../scripts/recover-season-s3-badges.cjs');
const {cutoff,buildSnapshot}=require('../scripts/season-achievements.cjs');
const {project}=require('../scripts/publish-season-badge-details.cjs');

const now=Date.parse('2026-12-03T12:00:00+09:00');
const key='synthetic-private-uid';
const name='架空の生徒';
const daily=(day,xp)=>({createdAt:Date.parse('2026-11-'+day+'T09:00:00+09:00'),dailyDate:'2026-11-'+day,
  dailySubject:'ec',dailyV1:true,dailyCompleted:true,total:10,right:xp?3:0,dailyDeltaXP:xp});
const fixture=()=>{
 const before={studentProfiles:{[key]:{name}},learningRecords:{[key]:{d25:daily(25,0),d26:daily(26,0)}}};
 const after=structuredClone(before);
 Object.assign(after.learningRecords[key],{
   d27:daily(27,15),
   xp:{createdAt:cutoff-1,xpPolicyV2:true,subject:'英C',lesson:'1',part:'1',mode:'textTyping',right:1380,total:1380},
   ignored:{createdAt:cutoff,xpPolicyV2:true,mode:'textTyping',right:1000,total:1000},
 });
 return {before,after, result:prepare(JSON.stringify(before),JSON.stringify(after),now)};
};

test('13,915 XP fixture has a reconciled private-free decomposition and excludes S2',()=>{
 const {result,after}=fixture();
 assert.equal(result.summary.report.differences.candidates.maxAbsoluteXpDelta,13915);
 assert.deepEqual(result.summary.maxDeltaBreakdowns,[
  {ordinaryXp:13800,dailyXp:15,weeklyBonusXp:100,xpCapAdjustment:0,samePayloadExtras:0,seasonXp:13915}
 ]);
 assert.equal(result.students[key].seasonXp,13915);
 assert.equal(result.students[key].badgeLabel,'TOP 10 RADIANT #1');
 assert.equal(result.students[key].recovered,true);
 assert.equal(result.metadata.cutoffProven,false);
 assert.equal(result.ranking.recovered,true);
 assert.equal(result.summary.matchesReportedAudit,false);
 assert.ok(!JSON.stringify(result.summary).includes(key));
 assert.ok(!JSON.stringify(result.summary).includes(name));
 assert.notEqual(prepare(JSON.stringify(after),JSON.stringify(after),now).summary.approvalSha256,result.summary.approvalSha256);
 assert.throws(()=>project(result,'2026-S3',now),/確定済み/);
 assert.throws(()=>buildSnapshot(after,{now,sourceHash:result.metadata.sourceHash}),/エクスポート/);
});

function fakeDatabase(){
 const state=new Map([['leaderboard',{seasonId:'2026-S4',seasonXP:500}],['learningRecords',{keep:true}],
  ['seasonAchievements/2026-S4',{keep:true}]]);
 const touched=[];
 return {state,touched,failProjection:false,ref(path){
  const database=this;
  assert.ok(['seasonAchievements/2026-S3','seasonBadgeDetails/2026-S3'].includes(path));
  const read=()=>({val:()=>state.get(path)??null});
  return {get:async()=>read(),transaction:async change=>{
   if(database.failProjection&&path.startsWith('seasonBadgeDetails'))throw Error('temporary failure');
   const result=change(read().val());
   if(result!==undefined){
    const json=JSON.parse(JSON.stringify(result));
    if(json.ranking?.top10)json.ranking.top10=[null,...Object.values(json.ranking.top10)];
    state.set(path,json);touched.push(path);
   }
   return {committed:result!==undefined,snapshot:read()};
  }};
 }};
}

test('approval, collisions and interrupted projection protect existing state and retry idempotently',async()=>{
 const {result}=fixture();
 const hash=result.summary.approvalSha256;
 const db=fakeDatabase();
 await assert.rejects(applyRecovery(db,result,hash,now),/実測値/);
 assert.deepEqual(db.touched,[]);
 const approved={...result,summary:{...result.summary,matchesReportedAudit:true}};
 await assert.rejects(applyRecovery(db,approved,'incorrect',now),/承認/);
 db.state.set('seasonBadgeDetails/2026-S3',{legacy:true});
 await assert.rejects(applyRecovery(db,approved,hash,now),/公開詳細/);
 assert.deepEqual(db.touched,[]);
 db.state.delete('seasonBadgeDetails/2026-S3');
 db.state.set('seasonAchievements/2026-S3',{metadata:{schemaVersion:1}});
 await assert.rejects(applyRecovery(db,approved,hash,now),/既存のS1実績/);
 assert.deepEqual(db.touched,[]);
 db.state.delete('seasonAchievements/2026-S3');
 db.failProjection=true;
 await assert.rejects(applyRecovery(db,approved,hash,now),/temporary failure/);
 const first=db.state.get('seasonAchievements/2026-S3');
 db.failProjection=false;
 assert.deepEqual(await applyRecovery(db,approved,hash,now+1000),{
  status:'already-recovered',detailStatus:'published',season:'2026-S3',
 });
 assert.equal(db.state.get('seasonAchievements/2026-S3'),first);
 assert.equal((await applyRecovery(db,approved,hash,now+2000)).detailStatus,'already-published');
 assert.deepEqual(db.touched,['seasonAchievements/2026-S3','seasonBadgeDetails/2026-S3']);
 assert.deepEqual(db.state.get('leaderboard'),{seasonId:'2026-S4',seasonXP:500});
 assert.deepEqual(db.state.get('learningRecords'),{keep:true});
});

test('reported 123 in-season additions and 48 post-cutoff additions pass separately',()=>{
 const {reportedAuditMismatches}=require('../scripts/recover-season-s3-badges.cjs');
 const bucket=added=>({added,removed:0,modified:0});
 const report={
  before:{existingSeasonPath:false},
  after:{existingSeasonPath:false,records:{inSeason:11964,afterCutoff:48}},
  differences:{
   profiles:{unchanged:186,added:0,removed:0,modified:0},
   candidates:{maxAbsoluteXpDelta:13915},
   records:{byRecordedPeriod:{beforeSeason:bucket(0),inSeason:bucket(123),afterCutoff:bucket(48),unknown:bucket(0)}},
  },
  candidates:{laterBackupWithTimestampCutoff:{
   students:186,sumSeasonXp:1371986,
   rankTiers:{Radiant:10,Master:26,Diamond:18,Platinum:26,Gold:32,Silver:29,Bronze:45},
  }},
 };
 assert.deepEqual(reportedAuditMismatches(report),[]);
 for(const [period,wrong] of Object.entries({beforeSeason:1,inSeason:122,afterCutoff:49,unknown:1})){
  const changed=structuredClone(report);
  changed.differences.records.byRecordedPeriod[period].added=wrong;
  assert.deepEqual(reportedAuditMismatches(changed),['differences.records.'+period+'.added']);
 }
 report.differences.records.byRecordedPeriod.inSeason.removed=1;
 report.after.existingSeasonPath=true;
 assert.deepEqual(reportedAuditMismatches(report),['differences.records.removedOrModified','existingSeasonPath']);
});

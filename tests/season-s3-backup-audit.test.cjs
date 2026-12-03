'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {audit,saveCandidates}=require('../scripts/audit-season-s3-backups.cjs');
const {buildSnapshot,cutoff,sourceHash}=require('../scripts/season-achievements.cjs');

const time={beforeTime:Date.parse('2026-11-27T11:58:13+09:00'),afterTime:Date.parse('2026-11-28T11:13:15+09:00')};
const member='test-student-sensitive-uid';
const name='Fixture Student Sensitive Name';
const profile={name,createdAt:cutoff-100000000};
const row=(createdAt,extra={})=>({createdAt,subject:'英C',lesson:'1',part:'1',mode:'textTyping',right:5,total:5,...extra});
const daily=(day,extra={})=>{
 const createdAt=Date.parse('2026-11-'+day+'T10:00:00+09:00');
 return row(createdAt,{mode:'daily',dailyV1:true,dailyCompleted:true,dailySubject:'ec',dailyDate:'2026-11-'+day,
  finishedAt:createdAt+60000,dailyDeltaXP:20,right:7,total:10,...extra});
};
function fixture(){
 const before={studentProfiles:{[member]:profile,deletion:{name:'Deleted Student'}},learningRecords:{
  [member]:{legacy:row(time.beforeTime-1000),removed:row(time.beforeTime-2000),
   dateEdited:row(time.beforeTime-3000),day25:daily(25),day26:daily(26),day27:daily(27,{dailyCompleted:false,total:0,finishedAt:null})},
  deletion:{old:row(time.beforeTime-1000)},
 },leaderboard:{[member]:{seasonXp:999999}}};
 const after=structuredClone(before);
 delete after.studentProfiles.deletion;
 delete after.learningRecords.deletion;
 delete after.learningRecords[member].removed;
 after.studentProfiles[member].name=name+' Edited';
 after.studentProfiles.new={name:'Later profile',createdAt:cutoff};
 Object.assign(after.learningRecords[member],{
  joined:row(cutoff-1,{right:1200,total:1200,xpPolicyV2:true}),
  after:row(cutoff,{xpPolicyV2:true}),
  dateEdited:row(cutoff+1000),
  day27:daily(27,{finishedAt:cutoff+1}),
  unknown:row(undefined),
  future:row(time.afterTime+5000),
 });
 return {before,after};
}

test('differences are classified around the cutoff without leaking identities in the summary',()=>{
 const {before,after}=fixture();
 const inspected=audit(before,after,time);
 const {report,beforeRows,afterRows}=inspected;
 assert.equal(report.cutoffProven,false);
 assert.equal(report.status,'candidate-only');
 assert.deepEqual(report.differences.profiles,{added:1,removed:1,modified:1,unchanged:0});
 assert.equal(report.differences.records.changedTimestamp,1);
 assert.equal(report.differences.records.byRecordedPeriod.inSeason.removed,2);
 assert.equal(report.differences.records.preCutoffDailyCompletedBetweenBackups,1);
 assert.equal(report.after.records.unknown,1);
 assert.equal(report.after.records.afterCapture,1);
 assert.equal(report.after.daily.completedAtOrAfterCutoff,1);
 assert.equal(beforeRows[0].seasonXp,130);
 assert.equal(afterRows[0].seasonXp,12070);
 assert.equal(afterRows[0].badgeLabel,'TOP 10 RADIANT #1');
 assert.equal(afterRows[0].weeklyBonusXp,0);
 assert.equal(afterRows.length,1);
 assert.ok(!JSON.stringify(report).includes(member));
 assert.ok(!JSON.stringify(report).includes(name));
 assert.ok(!JSON.stringify(report).includes('999999'));
});

test('uses the same XP, tie order and badge logic as finalization, including weekly bonuses',()=>{
 const earlier={studentProfiles:{one:{name:'A'},two:{name:'B'}},
  learningRecords:{one:[daily(23),daily(24),daily(25)],two:[daily(23),daily(24),daily(25)]}};
 const {report,beforeRows,afterRows}=audit(earlier,earlier,time);
 const verifiedFixture={...earlier,asOf:cutoff};
 const expected=buildSnapshot(verifiedFixture,{now:cutoff,sourceHash:sourceHash(JSON.stringify(verifiedFixture))});
 assert.deepEqual(afterRows,beforeRows);
 assert.equal(report.cutoffProven,false);
 assert.equal(report.candidates.earlierBackup.sumWeeklyBonusXp,200);
 for(const candidate of afterRows){
  for(const key of ['seasonXp','finalPosition','finalRankTier','badgeLabel'])
   assert.equal(candidate[key],expected.students[candidate.id][key]);
 }
 assert.equal(report.differences.candidates.seasonXpChanged,0);
 assert.throws(()=>audit(earlier,earlier,{beforeTime:time.afterTime,afterTime:time.beforeTime}),/締切を挟む/);
});

test('CLI is summary-only by default, preserves input files and rejects unsafe output',t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'yoshi-s3-audit-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const {before,after}=fixture();
 const one=path.join(directory,'before.json'),two=path.join(directory,'after.json');
 fs.writeFileSync(one,JSON.stringify(before));fs.writeFileSync(two,JSON.stringify(after));
 const script=path.resolve(__dirname,'../scripts/audit-season-s3-backups.cjs');
 const args=[script,'--before',one,'--after',two,'--before-time','2026-11-27T11:58:13+09:00','--after-time','2026-11-28T11:13:15+09:00'];
 const run=extra=>spawnSync(process.execPath,[...args,...extra],{encoding:'utf8',env:{LANG:'ja_JP.UTF-8',LC_ALL:'ja_JP.UTF-8'}});
 const only=run([]);
 assert.equal(only.status,0,only.stderr);
 assert.equal(JSON.parse(only.stdout).privateCandidateFileWritten,false);
 assert.equal(only.stdout.includes(member),false);
 assert.equal(only.stdout.includes(name),false);
 const world=path.join(directory,'wide');
 fs.mkdirSync(world,{mode:0o755});fs.chmodSync(world,0o755);
 assert.throws(()=>saveCandidates(world,audit(before,after,time)),/所有者限定/);
 const gitDir=path.join(directory,'repo'),nested=path.join(gitDir,'output');
 fs.mkdirSync(path.join(gitDir,'.git'),{recursive:true});
 fs.writeFileSync(path.join(gitDir,'.git','HEAD'),'ref: refs/heads/main');
 fs.mkdirSync(nested,{mode:0o700});
 assert.throws(()=>saveCandidates(nested,audit(before,after,time)),/Git/);
 const options=['--output-dir',directory];
 const saved=run(options);
 assert.equal(saved.status,0,saved.stderr);
 const candidate=path.join(directory,'season-s3-audit-candidates.json');
 assert.equal(fs.statSync(candidate).mode&0o777,0o600);
 const bytes=fs.readFileSync(candidate,'utf8');
 assert.ok(bytes.includes(member));
 assert.ok(!bytes.includes(name));
 assert.equal(JSON.parse(bytes).asOf,undefined);
 assert.notEqual(run(options).status,0);
 assert.equal(fs.readFileSync(candidate,'utf8'),bytes);
 assert.equal(fs.readFileSync(one,'utf8'),JSON.stringify(before));
 assert.equal(fs.readFileSync(two,'utf8'),JSON.stringify(after));
});
